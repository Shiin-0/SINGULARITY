import {
  clamp,
  halton,
  lerp,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
} from './Math';

export class Camera {
  public theta = 0.35;
  public phi = 1.44;
  public radius = 13.5;

  public targetTheta = 0.35;
  public targetPhi = 1.44;
  public targetRadius = 13.5;

  public fovRad = (48 * Math.PI) / 180;
  public near = 0.1;
  public far = 250.0;

  public position: [number, number, number] = [0, 0, 13.5];
  public viewProj: Float32Array = new Float32Array(16);
  public invViewProj: Float32Array = new Float32Array(16);
  public prevViewProj: Float32Array = new Float32Array(16);
  public jitter: [number, number] = [0, 0];
  public historyDirty = true;

  private shakePhase = 0;

  public orbit(deltaTheta: number, deltaPhi: number): void {
    this.targetTheta += deltaTheta;
    this.targetPhi = clamp(this.targetPhi + deltaPhi, 0.08, Math.PI - 0.08);
  }

  public zoom(delta: number): void {
    this.targetRadius = clamp(this.targetRadius * (1 + delta), 4.2, 42.0);
  }

  public setPreset(theta: number, phi: number, radius: number): void {
    this.targetTheta = theta;
    this.targetPhi = clamp(phi, 0.08, Math.PI - 0.08);
    this.targetRadius = clamp(radius, 4.2, 42.0);
  }

  public reset(): void {
    this.setPreset(0.35, 1.44, 13.5);
  }

  public update(
    dt: number,
    aspect: number,
    frameIndex: number,
    taaEnabled: boolean,
    autoOrbit: boolean,
    bassShake: number,
  ): void {
    if (this.viewProj[0] !== 0 || this.viewProj[5] !== 0) {
      this.prevViewProj.set(this.viewProj);
    }

    if (autoOrbit) {
      this.targetTheta += dt * 0.08;
    }

    const damping = 1 - Math.exp(-10 * Math.min(dt, 0.1));
    this.theta = lerp(this.theta, this.targetTheta, damping);
    this.phi = lerp(this.phi, this.targetPhi, damping);
    this.radius = lerp(this.radius, this.targetRadius, damping);

    this.shakePhase += dt * 42.0;
    const shakeAmp = bassShake * 0.045;
    const sx = Math.sin(this.shakePhase * 1.3) * shakeAmp;
    const sy = Math.cos(this.shakePhase * 1.9) * shakeAmp;

    const sinPhi = Math.sin(this.phi);
    this.position = [
      this.radius * sinPhi * Math.sin(this.theta) + sx,
      this.radius * Math.cos(this.phi) + sy,
      this.radius * sinPhi * Math.cos(this.theta),
    ];

    const view = mat4LookAt(this.position, [0, 0, 0], [0, 1, 0]);
    const proj = mat4Perspective(this.fovRad, Math.max(aspect, 0.1), this.near, this.far);
    this.viewProj = mat4Multiply(proj, view);
    this.invViewProj = mat4Invert(this.viewProj);

    if (this.historyDirty) {
      this.prevViewProj.set(this.viewProj);
      this.historyDirty = false;
    }

    if (taaEnabled) {
      const sampleIdx = (frameIndex % 16) + 1;
      this.jitter = [halton(sampleIdx, 2) - 0.5, halton(sampleIdx, 3) - 0.5];
    } else {
      this.jitter = [0, 0];
    }
  }
}
