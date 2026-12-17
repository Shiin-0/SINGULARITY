import { clamp } from '../core/Math';
import type { AudioReactiveState } from '../core/SimulationState';

export type AudioMode = 'off' | 'procedural' | 'external';

/**
 * Pure 3-band FFT analyzer + onset detector (testable without browser AudioContext).
 */
export function analyzeFFTBuffer(
  bins: Uint8Array,
  sampleRate: number,
  fftSize: number,
  prevBass: number,
): AudioReactiveState {
  if (bins.length === 0 || sampleRate <= 0 || fftSize <= 0) {
    return { bass: 0, mid: 0, high: 0, onset: 0, energy: 0 };
  }

  const binHz = sampleRate / fftSize;
  const bandAvg = (minHz: number, maxHz: number): number => {
    const start = clamp(Math.floor(minHz / binHz), 0, bins.length - 1);
    const end = clamp(Math.ceil(maxHz / binHz), start, bins.length - 1);
    let sum = 0;
    let count = 0;
    for (let i = start; i <= end; i++) {
      sum += bins[i] / 255;
      count++;
    }
    return count > 0 ? sum / count : 0;
  };

  const bass = bandAvg(20, 120);
  const mid = bandAvg(120, 2000);
  const high = bandAvg(2000, 12000);
  const onset = clamp((bass - prevBass) * 3.5, 0, 1);
  const energy = clamp(bass * 0.5 + mid * 0.35 + high * 0.15, 0, 1);

  return { bass, mid, high, onset, energy };
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private fftData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(1024));

  // Procedural nodes
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private lfo: OscillatorNode | null = null;
  private noiseSource: AudioBufferSourceNode | null = null;
  private procFilter: BiquadFilterNode | null = null;
  private procGain: GainNode | null = null;

  // External audio nodes
  private audioEl: HTMLAudioElement | null = null;
  private mediaSrc: MediaElementAudioSourceNode | null = null;
  private objectUrl: string | null = null;

  public mode: AudioMode = 'off';
  public trackName = '';
  public isPlaying = false;
  private prevBass = 0;

  private ensureContext(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.82;
    this.fftData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.72;

    this.analyser.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);
  }

  public startProcedural(): void {
    this.stopExternal();
    this.ensureContext();
    if (!this.ctx || !this.analyser) return;
    if (this.mode === 'procedural' && this.isPlaying) return;

    this.stopProceduralNodes();

    const ctx = this.ctx;
    this.procFilter = ctx.createBiquadFilter();
    this.procFilter.type = 'lowpass';
    this.procFilter.frequency.value = 145;
    this.procFilter.Q.value = 4.2;

    this.procGain = ctx.createGain();
    this.procGain.gain.value = 0.35;

    this.osc1 = ctx.createOscillator();
    this.osc1.type = 'sawtooth';
    this.osc1.frequency.value = 36.71; // D1

    this.osc2 = ctx.createOscillator();
    this.osc2.type = 'triangle';
    this.osc2.frequency.value = 55.0; // A1

    this.lfo = ctx.createOscillator();
    this.lfo.type = 'sine';
    this.lfo.frequency.value = 0.14;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 65;
    this.lfo.connect(lfoGain);
    lfoGain.connect(this.procFilter.frequency);

    // Cosmic accretion plasma hiss
    const bufferSize = ctx.sampleRate * 3;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * 0.25;
    }
    this.noiseSource = ctx.createBufferSource();
    this.noiseSource.buffer = noiseBuffer;
    this.noiseSource.loop = true;

    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 420;
    noiseFilter.Q.value = 1.4;

    this.osc1.connect(this.procFilter);
    this.osc2.connect(this.procFilter);
    this.noiseSource.connect(noiseFilter);
    noiseFilter.connect(this.procFilter);
    this.procFilter.connect(this.procGain);
    this.procGain.connect(this.analyser);

    this.osc1.start();
    this.osc2.start();
    this.lfo.start();
    this.noiseSource.start();

    this.mode = 'procedural';
    this.isPlaying = true;
    this.trackName = 'Prosedürel Uzay Ambiyansı';
  }

  public async loadExternalFile(file: File): Promise<void> {
    this.stopProceduralNodes();
    this.stopExternal();
    this.ensureContext();
    if (!this.ctx || !this.analyser) return;

    this.objectUrl = URL.createObjectURL(file);
    this.audioEl = new Audio(this.objectUrl);
    this.audioEl.loop = true;
    this.audioEl.crossOrigin = 'anonymous';

    this.mediaSrc = this.ctx.createMediaElementSource(this.audioEl);
    this.mediaSrc.connect(this.analyser);

    await this.audioEl.play();
    this.mode = 'external';
    this.isPlaying = true;
    this.trackName = file.name;
  }

  public togglePlayPause(): void {
    if (this.mode === 'off') {
      this.startProcedural();
      return;
    }
    if (this.mode === 'external' && this.audioEl) {
      if (this.audioEl.paused) {
        void this.audioEl.play();
        this.isPlaying = true;
      } else {
        this.audioEl.pause();
        this.isPlaying = false;
      }
      return;
    }
    if (this.mode === 'procedural') {
      if (this.isPlaying) {
        this.stopAll();
      } else {
        this.startProcedural();
      }
    }
  }

  public stopAll(): void {
    this.stopProceduralNodes();
    this.stopExternal();
    this.mode = 'off';
    this.isPlaying = false;
    this.trackName = '';
  }

  public update(spin: number): AudioReactiveState {
    if (!this.ctx || !this.analyser || !this.isPlaying || this.mode === 'off') {
      this.prevBass *= 0.85;
      return { bass: 0, mid: 0, high: 0, onset: 0, energy: 0 };
    }

    if (this.mode === 'procedural' && this.procFilter) {
      this.procFilter.frequency.setTargetAtTime(
        110 + Math.abs(spin) * 140,
        this.ctx.currentTime,
        0.08,
      );
    }

    this.analyser.getByteFrequencyData(this.fftData);
    const result = analyzeFFTBuffer(
      this.fftData,
      this.ctx.sampleRate,
      this.analyser.fftSize,
      this.prevBass,
    );
    this.prevBass = result.bass;
    return result;
  }

  private stopProceduralNodes(): void {
    try { this.osc1?.stop(); } catch { /* ignore */ }
    try { this.osc2?.stop(); } catch { /* ignore */ }
    try { this.lfo?.stop(); } catch { /* ignore */ }
    try { this.noiseSource?.stop(); } catch { /* ignore */ }
    this.osc1?.disconnect();
    this.osc2?.disconnect();
    this.lfo?.disconnect();
    this.noiseSource?.disconnect();
    this.procFilter?.disconnect();
    this.procGain?.disconnect();
    this.osc1 = null;
    this.osc2 = null;
    this.lfo = null;
    this.noiseSource = null;
    this.procFilter = null;
    this.procGain = null;
  }

  private stopExternal(): void {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
    }
    this.mediaSrc?.disconnect();
    if (this.objectUrl) {
      URL.revokeObjectURL(this.objectUrl);
    }
    this.audioEl = null;
    this.mediaSrc = null;
    this.objectUrl = null;
  }

  public dispose(): void {
    this.stopAll();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
