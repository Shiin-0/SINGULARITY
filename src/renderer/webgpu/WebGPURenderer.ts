import type { Camera } from '../../core/Camera';
import { kelvinToRGB, kerrISCO } from '../../core/Math';
import type { RendererBackend, SimulationState } from '../../core/SimulationState';
import blackholeWgsl from '../../shaders/webgpu/blackhole.wgsl?raw';
import type { IRenderer } from '../IRenderer';

const BLIT_WGSL = `
@group(0) @binding(0) var srcTex: texture_2d<f32>;
@group(0) @binding(1) var srcSampler: sampler;

struct VSOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex
fn vs(@builtin(vertex_index) idx: u32) -> VSOut {
  var out: VSOut;
  let x = f32((idx << 1u) & 2u);
  let y = f32(idx & 2u);
  out.pos = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
  out.uv = vec2<f32>(x, y);
  return out;
}

@fragment
fn fs(in: VSOut) -> @location(0) vec4<f32> {
  return textureSample(srcTex, srcSampler, in.uv);
}
`;

export class WebGPURenderer implements IRenderer {
  public readonly backend: RendererBackend = 'webgpu';

  private device: GPUDevice | null = null;
  private context: GPUCanvasContext | null = null;
  private format: GPUTextureFormat = 'bgra8unorm';

  private computePipeline: GPUComputePipeline | null = null;
  private blitPipeline: GPURenderPipeline | null = null;
  private uniformBuffer: GPUBuffer | null = null;
  private storageTex: GPUTexture | null = null;
  private sampler: GPUSampler | null = null;
  private computeBindGroup: GPUBindGroup | null = null;
  private blitBindGroup: GPUBindGroup | null = null;

  private width = 1280;
  private height = 720;

  public async init(canvas: HTMLCanvasElement): Promise<void> {
    if (!('gpu' in navigator)) {
      throw new Error('WebGPU bu tarayıcıda desteklenmiyor.');
    }
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) {
      throw new Error('WebGPU adaptörü bulunamadı.');
    }
    this.device = await adapter.requestDevice();
    this.context = canvas.getContext('webgpu') as GPUCanvasContext | null;
    if (!this.context) {
      throw new Error('WebGPU canvas bağlamı alınamadı.');
    }
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({
      device: this.device,
      format: this.format,
      alphaMode: 'opaque',
    });

    this.uniformBuffer = this.device.createBuffer({
      size: 128,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const computeModule = this.device.createShaderModule({ code: blackholeWgsl });
    this.computePipeline = this.device.createComputePipeline({
      layout: 'auto',
      compute: { module: computeModule, entryPoint: 'main' },
    });

    const blitModule = this.device.createShaderModule({ code: BLIT_WGSL });
    this.blitPipeline = this.device.createRenderPipeline({
      layout: 'auto',
      vertex: { module: blitModule, entryPoint: 'vs' },
      fragment: {
        module: blitModule,
        entryPoint: 'fs',
        targets: [{ format: this.format }],
      },
      primitive: { topology: 'triangle-list' },
    });

    this.sampler = this.device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
    this.resize(canvas.width || 1280, canvas.height || 720);
  }

  public resize(width: number, height: number): void {
    if (!this.device || !this.computePipeline || !this.blitPipeline || !this.uniformBuffer || !this.sampler) {
      return;
    }
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    if (this.storageTex && this.width === w && this.height === h) return;

    this.width = w;
    this.height = h;
    this.storageTex?.destroy();
    this.storageTex = this.device.createTexture({
      size: [w, h],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });

    const view = this.storageTex.createView();
    this.computeBindGroup = this.device.createBindGroup({
      layout: this.computePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.uniformBuffer } },
        { binding: 1, resource: view },
      ],
    });

    this.blitBindGroup = this.device.createBindGroup({
      layout: this.blitPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: view },
        { binding: 1, resource: this.sampler },
      ],
    });
  }

  public resetHistory(): void {
    // Compute shader stateless per-frame
  }

  public render(state: SimulationState, camera: Camera): void {
    if (
      !this.device ||
      !this.context ||
      !this.computePipeline ||
      !this.blitPipeline ||
      !this.uniformBuffer ||
      !this.computeBindGroup ||
      !this.blitBindGroup
    ) {
      return;
    }

    const buf = new ArrayBuffer(128);
    const f32 = new Float32Array(buf);
    const u32 = new Uint32Array(buf);
    f32.set(camera.invViewProj, 0); // 0..15
    f32[16] = camera.position[0];
    f32[17] = camera.position[1];
    f32[18] = camera.position[2];
    f32[19] = state.time;
    f32[20] = this.width;
    f32[21] = this.height;
    f32[22] = state.physics.mass;
    f32[23] = state.physics.spin;
    f32[24] = kerrISCO(state.physics.spin);
    f32[25] = state.physics.dopplerStrength;
    f32[26] = state.physics.jetIntensity;
    f32[27] = state.audio.bass * state.physics.audioReactivity;
    const rgb = kelvinToRGB(state.physics.diskTemp);
    f32[28] = rgb[0];
    f32[29] = rgb[1];
    f32[30] = rgb[2];
    u32[31] = state.physics.stepCount;

    this.device.queue.writeBuffer(this.uniformBuffer, 0, buf);

    const encoder = this.device.createCommandEncoder();
    const computePass = encoder.beginComputePass();
    computePass.setPipeline(this.computePipeline);
    computePass.setBindGroup(0, this.computeBindGroup);
    computePass.dispatchWorkgroups(Math.ceil(this.width / 8), Math.ceil(this.height / 8));
    computePass.end();

    const renderPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        },
      ],
    });
    renderPass.setPipeline(this.blitPipeline);
    renderPass.setBindGroup(0, this.blitBindGroup);
    renderPass.draw(3);
    renderPass.end();

    this.device.queue.submit([encoder.finish()]);
  }

  public dispose(): void {
    this.storageTex?.destroy();
    this.uniformBuffer?.destroy();
    this.device = null;
  }
}
