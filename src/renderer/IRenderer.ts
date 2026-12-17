import type { Camera } from '../core/Camera';
import type { RendererBackend, SimulationState } from '../core/SimulationState';

export interface IRenderer {
  readonly backend: RendererBackend;
  init(canvas: HTMLCanvasElement): Promise<void>;
  resize(width: number, height: number): void;
  render(state: SimulationState, camera: Camera): void;
  resetHistory(): void;
  dispose(): void;
}
