// WebGPU renderer: attributes in storage buffers, splats sorted by a radix sort in compute shaders.
import { WGSL_RENDER, WGSL_SORT } from "./shaders.js";

const PASSES = [0, 1, 2, 3]; // four 4-bit digits of a 16-bit key
const BLOCK = 128;
const MAX_SPLATS = BLOCK * 65535; // workgroups per dimension; also below the capacity of the scan

export class WebGPURenderer {
  static name = "WebGPU";

  static async create(canvas) {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
    if (!adapter) return null;
    const { maxBufferSize, maxStorageBufferBindingSize } = adapter.limits;
    const device = await adapter.requestDevice({ requiredLimits: { maxBufferSize, maxStorageBufferBindingSize } });
    const r = new WebGPURenderer(canvas, device);
    await r.#buildPipelines();
    return r;
  }

  constructor(canvas, device) {
    this.canvas = canvas;
    this.device = device;
    this.context = canvas.getContext("webgpu");
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format: this.format, alphaMode: "premultiplied" });
    this.buffers = {};
    this.count = 0;
    device.addEventListener("uncapturederror", (e) => console.error("WebGPU:", e.error.message));
  }

  async #buildPipelines() {
    const d = this.device;
    const sort = d.createShaderModule({ code: WGSL_SORT });
    const render = d.createShaderModule({ code: WGSL_RENDER });
    const scan = d.createBindGroupLayout({
      entries: ["uniform", "storage", "storage"].map((type, binding) => ({
        binding,
        visibility: GPUShaderStage.COMPUTE,
        buffer: { type },
      })),
    });
    const scanLayout = d.createPipelineLayout({ bindGroupLayouts: [scan] });
    const compute = (entryPoint, layout = "auto") =>
      d.createComputePipelineAsync({ layout, compute: { module: sort, entryPoint } });
    const blend = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
    const [depth, histogram, scanBlocks, scanSums, addSums, scatter, draw] = await Promise.all([
      compute("cs_depth"),
      compute("cs_hist"),
      compute("cs_scan_blocks", scanLayout),
      compute("cs_scan_part", scanLayout),
      compute("cs_add_part", scanLayout),
      compute("cs_scatter"),
      d.createRenderPipelineAsync({
        layout: "auto",
        vertex: { module: render, entryPoint: "vs_splat" },
        fragment: {
          module: render,
          entryPoint: "fs_splat",
          targets: [{ format: this.format, blend: { color: blend, alpha: blend } }],
        },
        primitive: { topology: "triangle-strip" },
      }),
    ]);
    this.pipelines = { depth, histogram, scanBlocks, scanSums, addSums, scatter, draw };
    const uniform = (size) => d.createBuffer({ size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.uniforms = { depth: uniform(80), render: uniform(112), passes: PASSES.map(() => uniform(32)) };
  }

  allocate(header) {
    const d = this.device;
    const n = header.splats;
    this.hasSh = header.shDegree > 0;
    const largest = n * (this.hasSh ? 48 : 16);
    if (n > MAX_SPLATS || largest > Math.min(d.limits.maxBufferSize, d.limits.maxStorageBufferBindingSize)) {
      throw new Error(`too many splats for WebGPU on this device (${n})`);
    }
    Object.values(this.buffers).forEach((b) => b.destroy());
    const blocks = Math.ceil(n / BLOCK);
    const buffer = (size, usage = 0) =>
      d.createBuffer({ size: Math.max(size, 64), usage: GPUBufferUsage.STORAGE | usage });
    const b = (this.buffers = {
      posOpacity: buffer(n * 16, GPUBufferUsage.COPY_DST),
      scaleRed: buffer(n * 16, GPUBufferUsage.COPY_DST),
      rotation: buffer(n * 16, GPUBufferUsage.COPY_DST),
      greenBlue: buffer(n * 16, GPUBufferUsage.COPY_DST),
      sh: buffer(this.hasSh ? n * 48 : 0, GPUBufferUsage.COPY_DST),
      keysA: buffer(n * 4),
      keysB: buffer(n * 4),
      valuesA: buffer(n * 4),
      valuesB: buffer(n * 4),
      histograms: buffer(16 * blocks * 4),
      sums: buffer(Math.ceil((16 * blocks) / 1024) * 4),
    });

    const p = this.pipelines;
    const bind = (pipeline, ...resources) =>
      d.createBindGroup({
        layout: pipeline.getBindGroupLayout(0),
        entries: resources.map((buffer, binding) => ({ binding, resource: { buffer } })),
      });
    const u = this.uniforms;
    // Even passes read A and write B, odd passes the reverse; the result ends up in A.
    const io = (i) => (i % 2 ? [b.keysB, b.valuesB, b.keysA, b.valuesA] : [b.keysA, b.valuesA, b.keysB, b.valuesB]);
    this.groups = {
      depth: bind(p.depth, u.depth, b.posOpacity, b.keysA, b.valuesA),
      histogram: PASSES.map((i) => bind(p.histogram, u.passes[i], io(i)[0], b.histograms)),
      scan: PASSES.map((i) => bind(p.scanBlocks, u.passes[i], b.histograms, b.sums)),
      scatter: PASSES.map((i) => {
        const [keysIn, valuesIn, keysOut, valuesOut] = io(i);
        return bind(p.scatter, u.passes[i], keysIn, valuesIn, b.histograms, keysOut, valuesOut);
      }),
      draw: bind(p.draw, u.render, b.valuesA, b.posOpacity, b.scaleRed, b.rotation, b.greenBlue, b.sh),
    };
    this.count = 0;
  }

  upload(chunk) {
    const q = this.device.queue;
    const at = this.count;
    for (const name of ["posOpacity", "scaleRed", "rotation", "greenBlue"]) {
      q.writeBuffer(this.buffers[name], at * 16, chunk[name], 0, chunk.splats * 4);
    }
    if (chunk.sh.length) {
      // From one image per group of four coefficients to twelve words per splat.
      const from = new Uint32Array(chunk.sh.buffer);
      const words = new Uint32Array(chunk.splats * 12);
      for (let layer = 0; layer < 12; layer++) {
        for (let i = 0; i < chunk.splats; i++) words[i * 12 + layer] = from[layer * chunk.texels + i];
      }
      q.writeBuffer(this.buffers.sh, at * 48, words);
    }
    this.count += chunk.splats;
  }

  #sort(encoder, view, first, n) {
    const { queue } = this.device;
    const { pipelines: p, groups: g, uniforms: u } = this;
    const blocks = Math.ceil(n / BLOCK);
    const bins = 16 * blocks;
    const scans = Math.ceil(bins / 1024);
    const depth = new ArrayBuffer(80);
    new Float32Array(depth, 0, 16).set(view);
    new Uint32Array(depth, 64, 2).set([n, first]);
    queue.writeBuffer(u.depth, 0, depth);
    PASSES.forEach((i) => queue.writeBuffer(u.passes[i], 0, new Uint32Array([n, blocks, i * 4, bins, scans, 0, 0, 0])));

    const pass = encoder.beginComputePass();
    const run = (pipeline, group, groups) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(groups);
    };
    run(p.depth, g.depth, blocks);
    for (const i of PASSES) {
      run(p.histogram, g.histogram[i], blocks);
      run(p.scanBlocks, g.scan[i], scans);
      if (scans > 1) {
        run(p.scanSums, g.scan[i], 1);
        run(p.addSums, g.scan[i], scans);
      }
      run(p.scatter, g.scatter[i], blocks);
    }
    pass.end();
  }

  render({ view, eye, focal, shDegree, first, count, moved }) {
    const { device, canvas } = this;
    const encoder = device.createCommandEncoder();
    if (count) {
      if (moved) this.#sort(encoder, view, first, count);
      const data = new ArrayBuffer(112);
      const f = new Float32Array(data);
      f.set(view);
      f.set([...eye, 1, focal, focal, canvas.width, canvas.height], 16);
      new Uint32Array(data, 96, 2).set([shDegree, this.hasSh ? 1 : 0]);
      device.queue.writeBuffer(this.uniforms.render, 0, data);
    }
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        { view: this.context.getCurrentTexture().createView(), clearValue: [0, 0, 0, 0], loadOp: "clear", storeOp: "store" },
      ],
    });
    if (count) {
      pass.setPipeline(this.pipelines.draw);
      pass.setBindGroup(0, this.groups.draw);
      pass.draw(4, count);
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }
}
