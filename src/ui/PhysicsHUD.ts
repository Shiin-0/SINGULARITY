import type { AudioEngine } from '../audio/AudioEngine';
import type { Camera } from '../core/Camera';
import { kerrISCO } from '../core/Math';
import {
  SIMULATION_PRESETS,
  type AspectPreset,
  type RendererBackend,
  type SimulationState,
} from '../core/SimulationState';
import type { ExportResolution, VideoExporter } from '../export/VideoExporter';

export interface HUDCallbacks {
  onAspectChange: (preset: AspectPreset) => void;
  onBackendChange: (backend: RendererBackend) => void;
  onResetHistory: () => void;
  onStartExport: (res: ExportResolution, durationSec: number) => void;
  onAbortExport: () => void;
}

export class PhysicsHUD {
  private root: HTMLElement;
  private state: SimulationState;
  private camera: Camera;
  private audio: AudioEngine;
  private callbacks: HUDCallbacks;

  private fpsEl!: HTMLElement;
  private iscoEl!: HTMLElement;
  private backendBadgeEl!: HTMLElement;
  private bassBar!: HTMLElement;
  private midBar!: HTMLElement;
  private highBar!: HTMLElement;
  private trackLabel!: HTMLElement;
  private progressWrap!: HTMLElement;
  private progressFill!: HTMLElement;
  private progressText!: HTMLElement;

  private hidden = false;
  private activeTab: 'physics' | 'audio' | 'studio' = 'physics';

  constructor(
    root: HTMLElement,
    state: SimulationState,
    camera: Camera,
    audio: AudioEngine,
    _exporter: VideoExporter,
    callbacks: HUDCallbacks,
  ) {
    this.root = root;
    this.state = state;
    this.camera = camera;
    this.audio = audio;
    this.callbacks = callbacks;

    this.renderDOM();
    this.bindKeyboardShortcut();
  }

  public updateTelemetry(fps: number): void {
    this.fpsEl.textContent = `${Math.round(fps)} FPS`;
    this.iscoEl.textContent = `ISCO ${kerrISCO(this.state.physics.spin).toFixed(2)} rg`;
    this.backendBadgeEl.textContent = this.state.backend.toUpperCase();

    this.bassBar.style.width = `${Math.min(100, this.state.audio.bass * 120)}%`;
    this.midBar.style.width = `${Math.min(100, this.state.audio.mid * 120)}%`;
    this.highBar.style.width = `${Math.min(100, this.state.audio.high * 120)}%`;
  }

  public setExportProgress(active: boolean, frame = 0, total = 1, text = ''): void {
    this.progressWrap.classList.toggle('active', active);
    const pct = total > 0 ? Math.round((frame / total) * 100) : 0;
    this.progressFill.style.width = `${pct}%`;
    this.progressText.textContent = text;
  }

  private toggleHidden(): void {
    this.hidden = !this.hidden;
    this.root.classList.toggle('hud-hidden', this.hidden);
  }

  private bindKeyboardShortcut(): void {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'h' || e.key === 'H') {
        this.toggleHidden();
      } else if (e.key === 'r' || e.key === 'R') {
        this.camera.reset();
      }
    });
  }

  private renderDOM(): void {
    const webgpuAvailable = typeof navigator !== 'undefined' && 'gpu' in navigator;

    this.root.innerHTML = `
      <div class="hud-top-bar">
        <div class="hud-brand">
          <div class="hud-brand-title">
            SINGULARITY <span class="hud-badge" id="hud-backend-badge">${this.state.backend.toUpperCase()}</span>
          </div>
          <div class="hud-telemetry">
            <span id="hud-fps">60 FPS</span>
            <span id="hud-isco">ISCO 2.02 rg</span>
          </div>
        </div>
        <div class="hud-actions">
          <button class="hud-icon-btn" id="btn-reset-cam" title="Kamerayı Sıfırla (R)">Kamera</button>
          <button class="hud-icon-btn" id="btn-toggle-hud" title="Paneli Gizle/Göster (H)">HUD (H)</button>
        </div>
      </div>

      <aside class="hud-panel">
        <div class="hud-tabs">
          <button class="hud-tab active" data-tab="physics">Fizik</button>
          <button class="hud-tab" data-tab="audio">Ses & FFT</button>
          <button class="hud-tab" data-tab="studio">Stüdyo & Çıktı</button>
        </div>
        <div class="hud-body" id="hud-tab-body"></div>
      </aside>
    `;

    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.iscoEl = this.root.querySelector('#hud-isco')!;
    this.backendBadgeEl = this.root.querySelector('#hud-backend-badge')!;

    this.root.querySelector('#btn-toggle-hud')!.addEventListener('click', () => this.toggleHidden());
    this.root.querySelector('#btn-reset-cam')!.addEventListener('click', () => this.camera.reset());

    const tabs = this.root.querySelectorAll<HTMLButtonElement>('.hud-tab');
    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        tabs.forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        this.activeTab = tab.dataset.tab as 'physics' | 'audio' | 'studio';
        this.renderTabBody(webgpuAvailable);
      });
    });

    this.renderTabBody(webgpuAvailable);
  }

  private renderTabBody(webgpuAvailable: boolean): void {
    const body = this.root.querySelector('#hud-tab-body')!;
    const p = this.state.physics;

    if (this.activeTab === 'physics') {
      body.innerHTML = `
        <div class="hud-section-title">Astrofizik Önayarları</div>
        <div class="preset-grid">
          ${SIMULATION_PRESETS.map(
            (pr) => `<button class="preset-btn" data-preset="${pr.id}">${pr.name}</button>`,
          ).join('')}
        </div>

        <div class="hud-section-title">Kerr & Yığılma Diski</div>
        ${this.sliderHTML('mass', 'Kütle (M☉)', 0.5, 2.5, 0.05, p.mass, '')}
        ${this.sliderHTML('spin', 'Kerr Spin (a*)', -0.99, 0.99, 0.01, p.spin, '')}
        ${this.sliderHTML('diskTemp', 'Disk Sıcaklığı', 2000, 15000, 100, p.diskTemp, ' K')}
        ${this.sliderHTML('dopplerStrength', 'Doppler Kayması', 0, 2, 0.05, p.dopplerStrength, 'x')}
        ${this.sliderHTML('jetIntensity', 'Plazma Jetleri', 0, 2.5, 0.05, p.jetIntensity, '')}
        ${this.sliderHTML('timeScale', 'Zaman Akışı', 0, 3.5, 0.05, p.timeScale, 'x')}

        <div class="hud-section-title">Görüntü Kalitesi</div>
        ${this.sliderHTML('bloomStrength', 'Bloom Şiddeti', 0, 2.2, 0.05, p.bloomStrength, '')}
        ${this.sliderHTML('stepCount', 'Raymarch Adımı', 48, 160, 8, p.stepCount, '')}
        <label class="toggle-row">
          <span>Temporal Anti-Aliasing (TAA)</span>
          <input type="checkbox" id="chk-taa" ${p.taaEnabled ? 'checked' : ''} />
        </label>
        <label class="toggle-row">
          <span>Otomatik Yörünge</span>
          <input type="checkbox" id="chk-orbit" ${p.autoOrbit ? 'checked' : ''} />
        </label>
      `;

      body.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          const preset = SIMULATION_PRESETS.find((x) => x.id === btn.dataset.preset);
          if (!preset) return;
          Object.assign(this.state.physics, preset.params);
          if (preset.camera) {
            this.camera.setPreset(preset.camera.theta, preset.camera.phi, preset.camera.radius);
          }
          this.callbacks.onResetHistory();
          this.renderTabBody(webgpuAvailable);
        });
      });

      this.bindSlider(body, 'mass', (v) => (p.mass = v));
      this.bindSlider(body, 'spin', (v) => (p.spin = v));
      this.bindSlider(body, 'diskTemp', (v) => (p.diskTemp = v), ' K');
      this.bindSlider(body, 'dopplerStrength', (v) => (p.dopplerStrength = v), 'x');
      this.bindSlider(body, 'jetIntensity', (v) => (p.jetIntensity = v));
      this.bindSlider(body, 'timeScale', (v) => (p.timeScale = v), 'x');
      this.bindSlider(body, 'bloomStrength', (v) => (p.bloomStrength = v));
      this.bindSlider(body, 'stepCount', (v) => (p.stepCount = Math.round(v)));

      body.querySelector<HTMLInputElement>('#chk-taa')!.addEventListener('change', (e) => {
        p.taaEnabled = (e.target as HTMLInputElement).checked;
        this.callbacks.onResetHistory();
      });
      body.querySelector<HTMLInputElement>('#chk-orbit')!.addEventListener('change', (e) => {
        p.autoOrbit = (e.target as HTMLInputElement).checked;
      });
    } else if (this.activeTab === 'audio') {
      body.innerHTML = `
        <div class="hud-section-title">Ses Kaynağı</div>
        <div style="display:flex; gap:8px;">
          <button class="btn-primary" id="btn-proc-audio" style="flex:1;">Prosedürel Uzay</button>
          <button class="btn-secondary" id="btn-toggle-audio">${this.audio.isPlaying ? 'Duraklat' : 'Oynat'}</button>
        </div>

        <label class="drop-zone" id="audio-drop-zone">
          <input type="file" id="audio-file-input" accept="audio/*" style="display:none;" />
          <div id="audio-track-label">${this.audio.trackName || 'MP3 / WAV / OGG sürükle veya tıkla'}</div>
        </label>

        ${this.sliderHTML('audioReactivity', 'Ses Tepkime Gücü', 0, 2.5, 0.05, p.audioReactivity, 'x')}

        <div class="hud-section-title">Canlı FFT Spektrumu</div>
        <div class="fft-meters">
          <div class="fft-bar-wrap">
            <span>BAS</span>
            <div class="fft-bar-track"><div class="fft-bar-fill" id="fft-bass"></div></div>
          </div>
          <div class="fft-bar-wrap">
            <span>ORTA</span>
            <div class="fft-bar-track"><div class="fft-bar-fill" id="fft-mid"></div></div>
          </div>
          <div class="fft-bar-wrap">
            <span>TİZ</span>
            <div class="fft-bar-track"><div class="fft-bar-fill" id="fft-high"></div></div>
          </div>
        </div>
      `;

      this.trackLabel = body.querySelector('#audio-track-label')!;
      this.bassBar = body.querySelector('#fft-bass')!;
      this.midBar = body.querySelector('#fft-mid')!;
      this.highBar = body.querySelector('#fft-high')!;

      body.querySelector('#btn-proc-audio')!.addEventListener('click', () => {
        this.audio.startProcedural();
        this.trackLabel.textContent = this.audio.trackName;
      });
      body.querySelector('#btn-toggle-audio')!.addEventListener('click', () => {
        this.audio.togglePlayPause();
        this.renderTabBody(webgpuAvailable);
      });

      const fileInput = body.querySelector<HTMLInputElement>('#audio-file-input')!;
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (file) {
          await this.audio.loadExternalFile(file);
          this.trackLabel.textContent = this.audio.trackName;
        }
      });

      this.bindSlider(body, 'audioReactivity', (v) => (p.audioReactivity = v), 'x');
    } else {
      body.innerHTML = `
        <div class="hud-section-title">Çerçeve Oranı & Motor</div>
        <div class="control-row">
          <div class="control-header"><span>Ekran Oranı</span></div>
          <select class="select-input" id="sel-aspect">
            <option value="free" ${this.state.aspectPreset === 'free' ? 'selected' : ''}>Serbest (Tam Ekran)</option>
            <option value="16:9" ${this.state.aspectPreset === '16:9' ? 'selected' : ''}>16:9 Sinematik</option>
            <option value="9:16" ${this.state.aspectPreset === '9:16' ? 'selected' : ''}>9:16 Dikey (Reels/Shorts)</option>
          </select>
        </div>

        <div class="control-row">
          <div class="control-header"><span>Render Motoru</span></div>
          <select class="select-input" id="sel-backend">
            <option value="webgl2" ${this.state.backend === 'webgl2' ? 'selected' : ''}>WebGL2 (GLSL 300 es)</option>
            <option value="webgpu" ${this.state.backend === 'webgpu' ? 'selected' : ''} ${!webgpuAvailable ? 'disabled' : ''}>
              WebGPU Compute ${webgpuAvailable ? '(WGSL)' : '(Desteklenmiyor)'}
            </option>
          </select>
        </div>

        <div class="hud-section-title">Offline Sabit 60 FPS Video Render</div>
        <div class="control-row">
          <div class="control-header"><span>Çözünürlük</span></div>
          <select class="select-input" id="sel-export-res">
            <option value="1080p">1080p Full HD (1920×1080)</option>
            <option value="9:16">9:16 Reels / Shorts (1080×1920)</option>
            <option value="720p">720p HD (1280×720)</option>
            <option value="4k">4K UHD (3840×2160)</option>
          </select>
        </div>
        <div class="control-row">
          <div class="control-header"><span>Süre (60 FPS)</span></div>
          <select class="select-input" id="sel-export-dur">
            <option value="3">3 Saniye (180 kare)</option>
            <option value="5" selected>5 Saniye (300 kare)</option>
            <option value="10">10 Saniye (600 kare)</option>
          </select>
        </div>

        <button class="btn-primary" id="btn-export-video">60 FPS Video Dışa Aktar</button>

        <div class="progress-wrap" id="export-progress-wrap">
          <div style="display:flex; justify-content:space-between; font-size:11px;">
            <span id="export-progress-text">Hazırlanıyor...</span>
            <button class="btn-secondary" id="btn-abort-export" style="padding:2px 8px; font-size:10px;">İptal</button>
          </div>
          <div class="progress-bar"><div class="progress-fill" id="export-progress-fill"></div></div>
        </div>
      `;

      this.progressWrap = body.querySelector('#export-progress-wrap')!;
      this.progressFill = body.querySelector('#export-progress-fill')!;
      this.progressText = body.querySelector('#export-progress-text')!;

      body.querySelector<HTMLSelectElement>('#sel-aspect')!.addEventListener('change', (e) => {
        this.callbacks.onAspectChange((e.target as HTMLSelectElement).value as AspectPreset);
      });
      body.querySelector<HTMLSelectElement>('#sel-backend')!.addEventListener('change', (e) => {
        this.callbacks.onBackendChange((e.target as HTMLSelectElement).value as RendererBackend);
      });

      body.querySelector('#btn-export-video')!.addEventListener('click', () => {
        const res = body.querySelector<HTMLSelectElement>('#sel-export-res')!.value as ExportResolution;
        const dur = Number(body.querySelector<HTMLSelectElement>('#sel-export-dur')!.value);
        this.callbacks.onStartExport(res, dur);
      });

      body.querySelector('#btn-abort-export')!.addEventListener('click', () => {
        this.callbacks.onAbortExport();
      });
    }

    // Ensure FFT bar references remain valid even when another tab is active
    if (!this.bassBar) this.bassBar = document.createElement('div');
    if (!this.midBar) this.midBar = document.createElement('div');
    if (!this.highBar) this.highBar = document.createElement('div');
    if (!this.progressWrap) this.progressWrap = document.createElement('div');
    if (!this.progressFill) this.progressFill = document.createElement('div');
    if (!this.progressText) this.progressText = document.createElement('div');
  }

  private sliderHTML(
    id: string,
    label: string,
    min: number,
    max: number,
    step: number,
    value: number,
    suffix: string,
  ): string {
    return `
      <div class="control-row">
        <div class="control-header">
          <span>${label}</span>
          <span class="control-value" id="val-${id}">${Number(value).toFixed(step >= 1 ? 0 : 2)}${suffix}</span>
        </div>
        <input type="range" id="rng-${id}" min="${min}" max="${max}" step="${step}" value="${value}" />
      </div>
    `;
  }

  private bindSlider(
    container: Element,
    id: string,
    onChange: (val: number) => void,
    suffix = '',
  ): void {
    const input = container.querySelector<HTMLInputElement>(`#rng-${id}`);
    const valEl = container.querySelector<HTMLElement>(`#val-${id}`);
    if (!input || !valEl) return;
    input.addEventListener('input', () => {
      const v = Number(input.value);
      const step = Number(input.step || '0.01');
      valEl.textContent = `${v.toFixed(step >= 1 ? 0 : 2)}${suffix}`;
      onChange(v);
    });
  }
}
