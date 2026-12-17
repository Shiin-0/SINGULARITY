import type { Camera } from '../../core/Camera';
import { kelvinToRGB, kerrISCO } from '../../core/Math';
import type { RendererBackend, SimulationState } from '../../core/SimulationState';
import fullscreenVert from '../../shaders/webgl2/fullscreen.vert?raw';
import blackholeFrag from '../../shaders/webgl2/blackhole.frag?raw';
import taaFrag from '../../shaders/webgl2/taa.frag?raw';
import bloomFrag from '../../shaders/webgl2/bloom.frag?raw';
import compositeFrag from '../../shaders/webgl2/composite.frag?raw';
import type { IRenderer } from '../IRenderer';

interface RenderTarget {
  fbo: WebGLFramebuffer;
  tex: WebGLTexture;
  width: number;
  height: number;
}

export class WebGL2Renderer implements IRenderer {
  public readonly backend: RendererBackend = 'webgl2';

  private gl: WebGL2RenderingContext | null = null;
  private vao: WebGLVertexArrayObject | null = null;

  private raymarchProg: WebGLProgram | null = null;
  private taaProg: WebGLProgram | null = null;
  private bloomProg: WebGLProgram | null = null;
  private compositeProg: WebGLProgram | null = null;

  private rayTarget: RenderTarget | null = null;
  private taaTargets: [RenderTarget, RenderTarget] | null = null;
  private taaWriteIndex = 0;
  private bloomTargets: [RenderTarget, RenderTarget] | null = null;

  private width = 1280;
  private height = 720;
  private useHalfFloat = true;

  public async init(canvas: HTMLCanvasElement): Promise<void> {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('WebGL2 desteklenmiyor.');
    }
    this.gl = gl;

    const floatExt = gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('OES_texture_float_linear');
    this.useHalfFloat = Boolean(floatExt);

    this.vao = gl.createVertexArray();
    this.raymarchProg = this.createProgram(fullscreenVert, blackholeFrag);
    this.taaProg = this.createProgram(fullscreenVert, taaFrag);
    this.bloomProg = this.createProgram(fullscreenVert, bloomFrag);
    this.compositeProg = this.createProgram(fullscreenVert, compositeFrag);

    this.resize(canvas.width || 1280, canvas.height || 720);
  }

  public resize(width: number, height: number): void {
    const gl = this.gl;
    if (!gl) return;
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (this.rayTarget && this.width === w && this.height === h) return;

    this.width = w;
    this.height = h;
    this.destroyTargets();

    this.rayTarget = this.createRenderTarget(w, h);
    this.taaTargets = [this.createRenderTarget(w, h), this.createRenderTarget(w, h)];
    const bw = Math.max(1, Math.floor(w / 2));
    const bh = Math.max(1, Math.floor(h / 2));
    this.bloomTargets = [this.createRenderTarget(bw, bh), this.createRenderTarget(bw, bh)];
    this.taaWriteIndex = 0;
  }

  public resetHistory(): void {
    const gl = this.gl;
    if (!gl || !this.taaTargets) return;
    for (const target of this.taaTargets) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  public render(state: SimulationState, camera: Camera): void {
    const gl = this.gl;
    if (
      !gl ||
      !this.vao ||
      !this.raymarchProg ||
      !this.taaProg ||
      !this.bloomProg ||
      !this.compositeProg ||
      !this.rayTarget ||
      !this.taaTargets ||
      !this.bloomTargets
    ) {
      return;
    }

    gl.bindVertexArray(this.vao);

    // 1. Raymarch Pass -> rayTarget
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rayTarget.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.raymarchProg);

    const diskRgb = kelvinToRGB(state.physics.diskTemp);
    const isco = kerrISCO(state.physics.spin);
    const react = state.physics.audioReactivity;

    this.setVec2(this.raymarchProg, 'uResolution', this.width, this.height);
    this.setFloat(this.raymarchProg, 'uTime', state.time);
    this.setVec3(this.raymarchProg, 'uCamPos', camera.position[0], camera.position[1], camera.position[2]);
    this.setMat4(this.raymarchProg, 'uInvViewProj', camera.invViewProj);
    this.setVec2(this.raymarchProg, 'uJitter', camera.jitter[0], camera.jitter[1]);

    this.setFloat(this.raymarchProg, 'uMass', state.physics.mass);
    this.setFloat(this.raymarchProg, 'uSpin', state.physics.spin);
    this.setFloat(this.raymarchProg, 'uIscoRadius', isco);
    this.setVec3(this.raymarchProg, 'uDiskColor', diskRgb[0], diskRgb[1], diskRgb[2]);
    this.setFloat(this.raymarchProg, 'uDopplerStrength', state.physics.dopplerStrength);
    this.setFloat(this.raymarchProg, 'uJetIntensity', state.physics.jetIntensity);
    this.setInt(this.raymarchProg, 'uStepCount', state.physics.stepCount);

    this.setFloat(this.raymarchProg, 'uAudioBass', state.audio.bass * react);
    this.setFloat(this.raymarchProg, 'uAudioMid', state.audio.mid * react);
    this.setFloat(this.raymarchProg, 'uAudioHigh', state.audio.high * react);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 2. TAA Resolve Pass -> taaTargets[taaWriteIndex]
    const readIdx = 1 - this.taaWriteIndex;
    const taaRead = this.taaTargets[readIdx];
    const taaWrite = this.taaTargets[this.taaWriteIndex];

    gl.bindFramebuffer(gl.FRAMEBUFFER, taaWrite.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.taaProg);

    this.bindTex(this.taaProg, 'uCurrentTex', this.rayTarget.tex, 0);
    this.bindTex(this.taaProg, 'uHistoryTex', taaRead.tex, 1);
    this.setVec2(this.taaProg, 'uResolution', this.width, this.height);
    this.setMat4(this.taaProg, 'uInvViewProj', camera.invViewProj);
    this.setMat4(this.taaProg, 'uPrevViewProj', camera.prevViewProj);
    this.setFloat(this.taaProg, 'uBlendFactor', state.physics.taaBlend);
    this.setInt(this.taaProg, 'uTaaEnabled', state.physics.taaEnabled ? 1 : 0);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 3. Bloom Passes (Bright -> H Blur -> V Blur)
    const [bloomA, bloomB] = this.bloomTargets;
    gl.useProgram(this.bloomProg);
    gl.viewport(0, 0, bloomA.width, bloomA.height);

    // Bright pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fbo);
    this.bindTex(this.bloomProg, 'uSourceTex', taaWrite.tex, 0);
    this.setVec2(this.bloomProg, 'uTexelSize', 1 / bloomA.width, 1 / bloomA.height);
    this.setInt(this.bloomProg, 'uMode', 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Horizontal blur
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomB.fbo);
    this.bindTex(this.bloomProg, 'uSourceTex', bloomA.tex, 0);
    this.setInt(this.bloomProg, 'uMode', 1);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Vertical blur
    gl.bindFramebuffer(gl.FRAMEBUFFER, bloomA.fbo);
    this.bindTex(this.bloomProg, 'uSourceTex', bloomB.tex, 0);
    this.setInt(this.bloomProg, 'uMode', 2);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 4. Composite & ACES ToneMap -> Screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.useProgram(this.compositeProg);

    this.bindTex(this.compositeProg, 'uSceneTex', taaWrite.tex, 0);
    this.bindTex(this.compositeProg, 'uBloomTex', bloomA.tex, 1);
    this.setFloat(this.compositeProg, 'uBloomStrength', state.physics.bloomStrength);
    this.setFloat(this.compositeProg, 'uAudioHigh', state.audio.high * react);

    gl.drawArrays(gl.TRIANGLES, 0, 3);

    this.taaWriteIndex = readIdx;
    gl.bindVertexArray(null);
  }

  public dispose(): void {
    const gl = this.gl;
    if (!gl) return;
    this.destroyTargets();
    if (this.raymarchProg) gl.deleteProgram(this.raymarchProg);
    if (this.taaProg) gl.deleteProgram(this.taaProg);
    if (this.bloomProg) gl.deleteProgram(this.bloomProg);
    if (this.compositeProg) gl.deleteProgram(this.compositeProg);
    if (this.vao) gl.deleteVertexArray(this.vao);
    this.gl = null;
  }

  private createRenderTarget(width: number, height: number): RenderTarget {
    const gl = this.gl!;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internalFormat = this.useHalfFloat ? gl.RGBA16F : gl.RGBA8;
    const type = this.useHalfFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    return { fbo, tex, width, height };
  }

  private destroyTargets(): void {
    const gl = this.gl;
    if (!gl) return;
    const targets: (RenderTarget | null)[] = [
      this.rayTarget,
      ...(this.taaTargets ?? []),
      ...(this.bloomTargets ?? []),
    ];
    for (const t of targets) {
      if (!t) continue;
      gl.deleteFramebuffer(t.fbo);
      gl.deleteTexture(t.tex);
    }
    this.rayTarget = null;
    this.taaTargets = null;
    this.bloomTargets = null;
  }

  private createProgram(vertSrc: string, fragSrc: string): WebGLProgram {
    const gl = this.gl!;
    const vs = this.compileShader(gl.VERTEX_SHADER, vertSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fragSrc);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(prog);
      gl.deleteProgram(prog);
      throw new Error(`Shader link hatası: ${log}`);
    }
    return prog;
  }

  private compileShader(type: number, src: string): WebGLShader {
    const gl = this.gl!;
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader derleme hatası: ${log}`);
    }
    return shader;
  }

  private bindTex(prog: WebGLProgram, name: string, tex: WebGLTexture, unit: number): void {
    const gl = this.gl!;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const loc = gl.getUniformLocation(prog, name);
    if (loc) gl.uniform1i(loc, unit);
  }

  private setFloat(prog: WebGLProgram, name: string, v: number): void {
    const loc = this.gl!.getUniformLocation(prog, name);
    if (loc) this.gl!.uniform1f(loc, v);
  }

  private setInt(prog: WebGLProgram, name: string, v: number): void {
    const loc = this.gl!.getUniformLocation(prog, name);
    if (loc) this.gl!.uniform1i(loc, v);
  }

  private setVec2(prog: WebGLProgram, name: string, x: number, y: number): void {
    const loc = this.gl!.getUniformLocation(prog, name);
    if (loc) this.gl!.uniform2f(loc, x, y);
  }

  private setVec3(prog: WebGLProgram, name: string, x: number, y: number, z: number): void {
    const loc = this.gl!.getUniformLocation(prog, name);
    if (loc) this.gl!.uniform3f(loc, x, y, z);
  }

  private setMat4(prog: WebGLProgram, name: string, m: Float32Array): void {
    const loc = this.gl!.getUniformLocation(prog, name);
    if (loc) this.gl!.uniformMatrix4fv(loc, false, m);
  }
}
