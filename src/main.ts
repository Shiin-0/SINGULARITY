import './ui/styles.css';
import { AudioEngine } from './audio/AudioEngine';
import { Camera } from './core/Camera';
import {
  createInitialSimulationState,
  type AspectPreset,
  type RendererBackend,
} from './core/SimulationState';
import { TouchControls } from './core/TouchControls';
import { VideoExporter, type ExportResolution } from './export/VideoExporter';
import type { IRenderer } from './renderer/IRenderer';
import { WebGL2Renderer } from './renderer/webgl2/WebGL2Renderer';
import { WebGPURenderer } from './renderer/webgpu/WebGPURenderer';
import { PhysicsHUD } from './ui/PhysicsHUD';

async function bootstrap(): Promise<void> {
  const viewportFrame = document.getElementById('viewport-frame')!;
  const canvas = document.getElementById('sim-canvas') as HTMLCanvasElement;
  const hudRoot = document.getElementById('hud-root')!;

  const state = createInitialSimulationState();
  const camera = new Camera();
  const audio = new AudioEngine();
  const exporter = new VideoExporter();

  let renderer: IRenderer = new WebGL2Renderer();
  await renderer.init(canvas);

  const syncCanvasSize = (): void => {
    if (state.isExporting) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = viewportFrame.getBoundingClientRect();
    const w = Math.max(2, Math.floor(rect.width * dpr));
    const h = Math.max(2, Math.floor(rect.height * dpr));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      state.width = w;
      state.height = h;
      renderer.resize(w, h);
      renderer.resetHistory();
      camera.historyDirty = true;
    }
  };

  const applyAspectPreset = (preset: AspectPreset): void => {
    state.aspectPreset = preset;
    viewportFrame.classList.remove('ratio-16-9', 'ratio-9-16');
    if (preset === '16:9') viewportFrame.classList.add('ratio-16-9');
    if (preset === '9:16') viewportFrame.classList.add('ratio-9-16');
    requestAnimationFrame(syncCanvasSize);
  };

  const switchBackend = async (backend: RendererBackend): Promise<void> => {
    if (backend === state.backend) return;
    const prev = renderer;
    try {
      const next: IRenderer =
        backend === 'webgpu' ? new WebGPURenderer() : new WebGL2Renderer();
      await next.init(canvas);
      prev.dispose();
      renderer = next;
      state.backend = backend;
      syncCanvasSize();
    } catch (err) {
      console.warn('Motor geçişi başarısız, WebGL2 ile devam ediliyor:', err);
      state.backend = 'webgl2';
    }
  };

  const hud = new PhysicsHUD(hudRoot, state, camera, audio, exporter, {
    onAspectChange: applyAspectPreset,
    onBackendChange: (b) => void switchBackend(b),
    onResetHistory: () => {
      renderer.resetHistory();
      camera.historyDirty = true;
    },
    onStartExport: async (res: ExportResolution, durationSec: number) => {
      hud.setExportProgress(true, 0, durationSec * 60, 'Başlatılıyor...');
      try {
        await exporter.exportOffline60FPS(canvas, renderer, state, camera, {
          resolution: res,
          durationSec,
          fps: 60,
          bitrateMbps: 25,
          onProgress: (frame, total, status) => {
            hud.setExportProgress(true, frame, total, status);
          },
        });
      } finally {
        hud.setExportProgress(false);
        syncCanvasSize();
      }
    },
    onAbortExport: () => exporter.abort(),
  });

  new TouchControls(canvas, camera, (file) => {
    void audio.loadExternalFile(file);
  });

  window.addEventListener('resize', syncCanvasSize);
  syncCanvasSize();

  let lastTime = performance.now();
  let fpsAccum = 0;
  let fpsFrames = 0;
  let currentFps = 60;

  const tick = (now: number): void => {
    requestAnimationFrame(tick);
    if (state.isExporting) return;

    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    fpsAccum += dt;
    fpsFrames++;
    if (fpsAccum >= 0.4) {
      currentFps = fpsFrames / fpsAccum;
      fpsAccum = 0;
      fpsFrames = 0;
    }

    state.audio = audio.update(state.physics.spin);
    state.time += dt * state.physics.timeScale;
    state.frameIndex++;

    const aspect = canvas.width / Math.max(canvas.height, 1);
    camera.update(
      dt,
      aspect,
      state.frameIndex,
      state.physics.taaEnabled,
      state.physics.autoOrbit,
      state.audio.bass * state.physics.audioReactivity,
    );

    renderer.render(state, camera);
    hud.updateTelemetry(currentFps);
  };

  requestAnimationFrame(tick);
}

void bootstrap();
