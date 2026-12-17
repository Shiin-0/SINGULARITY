export type AspectPreset = 'free' | '16:9' | '9:16';
export type RendererBackend = 'webgl2' | 'webgpu';

export interface PhysicsParams {
  mass: number;
  spin: number;
  diskTemp: number;
  timeScale: number;
  dopplerStrength: number;
  jetIntensity: number;
  bloomStrength: number;
  taaEnabled: boolean;
  taaBlend: number;
  audioReactivity: number;
  stepCount: number;
  autoOrbit: boolean;
}

export interface AudioReactiveState {
  bass: number;
  mid: number;
  high: number;
  onset: number;
  energy: number;
}

export interface SimulationPreset {
  id: string;
  name: string;
  subtitle: string;
  params: Partial<PhysicsParams>;
  camera?: {
    theta: number;
    phi: number;
    radius: number;
  };
}

export const SIMULATION_PRESETS: SimulationPreset[] = [
  {
    id: 'gargantua',
    name: 'Gargantua',
    subtitle: 'Interstellar — Yüksek Spin & İnce Disk',
    params: {
      mass: 1.15,
      spin: 0.94,
      diskTemp: 4600,
      timeScale: 1.0,
      dopplerStrength: 1.0,
      jetIntensity: 0.35,
      bloomStrength: 1.05,
    },
    camera: { theta: 0.35, phi: 1.44, radius: 13.5 },
  },
  {
    id: 'm87',
    name: 'M87*',
    subtitle: 'EHT — Güçlü Plazma Jeti & Sıcak Korona',
    params: {
      mass: 1.45,
      spin: 0.88,
      diskTemp: 3400,
      timeScale: 0.85,
      dopplerStrength: 1.35,
      jetIntensity: 1.85,
      bloomStrength: 1.25,
    },
    camera: { theta: -0.6, phi: 1.22, radius: 15.0 },
  },
  {
    id: 'sgr-a',
    name: 'Sagittarius A*',
    subtitle: 'Samanyolu Merkezi — Türbülanslı Disk',
    params: {
      mass: 1.0,
      spin: 0.52,
      diskTemp: 6200,
      timeScale: 1.35,
      dopplerStrength: 0.9,
      jetIntensity: 0.55,
      bloomStrength: 0.95,
    },
    camera: { theta: 0.8, phi: 1.12, radius: 12.0 },
  },
  {
    id: 'quasar',
    name: 'Kuazar 3C 273',
    subtitle: 'Ekstrem Relativistik Jet & Mavi Disk',
    params: {
      mass: 1.3,
      spin: 0.99,
      diskTemp: 11200,
      timeScale: 1.5,
      dopplerStrength: 1.5,
      jetIntensity: 2.3,
      bloomStrength: 1.45,
    },
    camera: { theta: 0.2, phi: 1.32, radius: 16.5 },
  },
];

export interface SimulationState {
  time: number;
  frameIndex: number;
  width: number;
  height: number;
  aspectPreset: AspectPreset;
  backend: RendererBackend;
  isExporting: boolean;
  physics: PhysicsParams;
  audio: AudioReactiveState;
}

export function createInitialSimulationState(): SimulationState {
  return {
    time: 0,
    frameIndex: 0,
    width: 1280,
    height: 720,
    aspectPreset: 'free',
    backend: 'webgl2',
    isExporting: false,
    physics: {
      mass: 1.15,
      spin: 0.94,
      diskTemp: 4600,
      timeScale: 1.0,
      dopplerStrength: 1.0,
      jetIntensity: 0.45,
      bloomStrength: 1.05,
      taaEnabled: true,
      taaBlend: 0.9,
      audioReactivity: 1.0,
      stepCount: 96,
      autoOrbit: true,
    },
    audio: {
      bass: 0,
      mid: 0,
      high: 0,
      onset: 0,
      energy: 0,
    },
  };
}
