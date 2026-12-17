import { Muxer as Mp4Muxer, ArrayBufferTarget as Mp4Target } from 'mp4-muxer';
import { Muxer as WebmMuxer, ArrayBufferTarget as WebmTarget } from 'webm-muxer';
import type { Camera } from '../core/Camera';
import type { SimulationState } from '../core/SimulationState';
import type { IRenderer } from '../renderer/IRenderer';

export type ExportResolution = '1080p' | '9:16' | '720p' | '4k';

export interface ExportOptions {
  resolution: ExportResolution;
  durationSec: number;
  fps: number;
  bitrateMbps: number;
  onProgress: (frame: number, totalFrames: number, status: string) => void;
}

export function getExportDimensions(res: ExportResolution): [number, number] {
  switch (res) {
    case '4k':
      return [3840, 2160];
    case '9:16':
      return [1080, 1920];
    case '720p':
      return [1280, 720];
    case '1080p':
    default:
      return [1920, 1080];
  }
}

export class VideoExporter {
  private aborted = false;

  public abort(): void {
    this.aborted = true;
  }

  public async exportOffline60FPS(
    canvas: HTMLCanvasElement,
    renderer: IRenderer,
    state: SimulationState,
    camera: Camera,
    options: ExportOptions,
  ): Promise<void> {
    this.aborted = false;
    const [targetW, targetH] = getExportDimensions(options.resolution);
    const totalFrames = Math.max(1, Math.round(options.durationSec * options.fps));
    const dt = 1 / options.fps;

    const prevW = canvas.width;
    const prevH = canvas.height;
    const prevExporting = state.isExporting;

    state.isExporting = true;
    canvas.width = targetW;
    canvas.height = targetH;
    renderer.resize(targetW, targetH);
    renderer.resetHistory();
    camera.historyDirty = true;

    try {
      if (typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined') {
        await this.encodeWithWebCodecs(
          canvas,
          renderer,
          state,
          camera,
          targetW,
          targetH,
          totalFrames,
          dt,
          options,
        );
      } else {
        await this.encodeWithMediaRecorderFallback(
          canvas,
          renderer,
          state,
          camera,
          targetW,
          targetH,
          totalFrames,
          dt,
          options,
        );
      }
    } finally {
      state.isExporting = prevExporting;
      canvas.width = prevW;
      canvas.height = prevH;
      renderer.resize(prevW, prevH);
      renderer.resetHistory();
      camera.historyDirty = true;
    }
  }

  private async encodeWithWebCodecs(
    canvas: HTMLCanvasElement,
    renderer: IRenderer,
    state: SimulationState,
    camera: Camera,
    width: number,
    height: number,
    totalFrames: number,
    dt: number,
    options: ExportOptions,
  ): Promise<void> {
    const bitrate = options.bitrateMbps * 1_000_000;
    const avcCandidates = ['avc1.640033', 'avc1.4d002a', 'avc1.42001f'];
    let supportedAvc: string | null = null;

    for (const codec of avcCandidates) {
      const support = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: options.fps,
      });
      if (support.supported) {
        supportedAvc = codec;
        break;
      }
    }

    if (supportedAvc) {
      const target = new Mp4Target();
      const muxer = new Mp4Muxer({
        target,
        video: { codec: 'avc', width, height },
        fastStart: 'in-memory',
      });

      const encoder = new VideoEncoder({
        output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
        error: (err) => {
          throw err;
        },
      });

      encoder.configure({
        codec: supportedAvc,
        width,
        height,
        bitrate,
        framerate: options.fps,
        avc: { format: 'avc' },
      });

      await this.stepAndEncodeFrames(
        canvas,
        renderer,
        state,
        camera,
        width,
        height,
        totalFrames,
        dt,
        options,
        encoder,
      );

      await encoder.flush();
      encoder.close();
      muxer.finalize();

      if (!this.aborted) {
        this.downloadBlob(
          new Blob([target.buffer], { type: 'video/mp4' }),
          `singularity-${options.resolution}-${options.fps}fps.mp4`,
        );
      }
      return;
    }

    // VP9 WebM via WebCodecs fallback
    const vp9Codec = 'vp09.00.10.08';
    const target = new WebmTarget();
    const muxer = new WebmMuxer({
      target,
      video: { codec: 'V_VP9', width, height, frameRate: options.fps },
    });

    const encoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        throw err;
      },
    });

    encoder.configure({
      codec: vp9Codec,
      width,
      height,
      bitrate,
      framerate: options.fps,
    });

    await this.stepAndEncodeFrames(
      canvas,
      renderer,
      state,
      camera,
      width,
      height,
      totalFrames,
      dt,
      options,
      encoder,
    );

    await encoder.flush();
    encoder.close();
    muxer.finalize();

    if (!this.aborted) {
      this.downloadBlob(
        new Blob([target.buffer], { type: 'video/webm' }),
        `singularity-${options.resolution}-${options.fps}fps.webm`,
      );
    }
  }

  private async stepAndEncodeFrames(
    canvas: HTMLCanvasElement,
    renderer: IRenderer,
    state: SimulationState,
    camera: Camera,
    width: number,
    height: number,
    totalFrames: number,
    dt: number,
    options: ExportOptions,
    encoder: VideoEncoder,
  ): Promise<void> {
    const aspect = width / height;
    const timestampStepUs = Math.round(1_000_000 / options.fps);

    for (let i = 0; i < totalFrames; i++) {
      if (this.aborted) break;

      state.time += dt * state.physics.timeScale;
      state.frameIndex++;
      camera.update(
        dt,
        aspect,
        state.frameIndex,
        state.physics.taaEnabled,
        state.physics.autoOrbit,
        state.audio.bass * state.physics.audioReactivity,
      );
      renderer.render(state, camera);

      const frame = new VideoFrame(canvas, {
        timestamp: i * timestampStepUs,
        duration: timestampStepUs,
      });
      encoder.encode(frame, { keyFrame: i % options.fps === 0 });
      frame.close();

      options.onProgress(i + 1, totalFrames, `Kare işleniyor (${i + 1}/${totalFrames})`);

      if (encoder.encodeQueueSize > 8) {
        await new Promise((r) => setTimeout(r, 4));
      } else if (i % 2 === 0) {
        await new Promise((r) => setTimeout(r, 0));
      }
    }
  }

  private async encodeWithMediaRecorderFallback(
    canvas: HTMLCanvasElement,
    renderer: IRenderer,
    state: SimulationState,
    camera: Camera,
    width: number,
    height: number,
    totalFrames: number,
    dt: number,
    options: ExportOptions,
  ): Promise<void> {
    const stream = canvas.captureStream(options.fps);
    const recorder = new MediaRecorder(stream, {
      mimeType: 'video/webm;codecs=vp9',
      videoBitsPerSecond: options.bitrateMbps * 1_000_000,
    });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunks.push(e.data);
    };

    const done = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });
    recorder.start();

    const aspect = width / height;
    for (let i = 0; i < totalFrames; i++) {
      if (this.aborted) break;
      state.time += dt * state.physics.timeScale;
      state.frameIndex++;
      camera.update(
        dt,
        aspect,
        state.frameIndex,
        state.physics.taaEnabled,
        state.physics.autoOrbit,
        0,
      );
      renderer.render(state, camera);
      options.onProgress(i + 1, totalFrames, `WebM kaydediliyor (${i + 1}/${totalFrames})`);
      await new Promise((r) => setTimeout(r, 16));
    }

    recorder.stop();
    await done;

    if (!this.aborted) {
      this.downloadBlob(
        new Blob(chunks, { type: 'video/webm' }),
        `singularity-${options.resolution}-${options.fps}fps.webm`,
      );
    }
  }

  private downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
}
