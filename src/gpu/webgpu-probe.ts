import { computeShader, renderShader } from "./shaders";
import { FixedStepClock } from "../simulation/fixed-step-clock";

export const PROBE_WIDTH = 512;
export const PROBE_HEIGHT = 1024;
export const PASSES_PER_STEP = 8;
export const WORKGROUP_SIZE = 8;
export const FIXED_TIMESTEP_SECONDS = 1 / 60;
export const MAX_STEPS_PER_FRAME = 3;
const MAX_FRAME_DELTA_SECONDS = 0.1;
const METRICS_INTERVAL_MS = 500;
const TIMESTAMP_SAMPLE_INTERVAL = 30;

export interface ProbeMetrics {
  displayFps: number;
  submittedStepsPerSecond: number;
  submittedDispatchesPerSecond: number;
  gpuStepMilliseconds: number | null;
  gpuCapacityStepsPerSecond: number | null;
  timeScale?: number;
  targetPhysicalStepsPerSecond?: number;
  requestedSpeedSustained?: boolean | null;
  /** Submission-governor snapshot; absent for workloads without a governor. */
  governor?: {
    mode: "budgeted" | "maximum-throughput";
    budgetMilliseconds: number | null;
    submittedBatchSize: number;
    inFlightSubmissions: number;
    maxInFlightSubmissions: number;
  };
}

export interface ProbeInfo {
  adapter: Record<string, string>;
  timestampQueries: boolean;
  fieldMemoryBytes: number;
  distributionPrecision?: "f32" | "f16";
}

export interface ProbeCallbacks {
  onReady(info: ProbeInfo): void;
  onMetrics(metrics: ProbeMetrics): void;
  onDeviceLost(message: string): void;
}

export class WebGpuProbe {
  private readonly context: GPUCanvasContext;
  private readonly format: GPUTextureFormat;
  private readonly computePipeline: GPUComputePipeline;
  private readonly renderPipeline: GPURenderPipeline;
  private readonly computeBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly renderBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly computeUniformBuffer: GPUBuffer;
  private readonly renderUniformBuffer: GPUBuffer;
  private readonly fieldBuffers: [GPUBuffer, GPUBuffer];
  private readonly timestampQuerySet: GPUQuerySet | null;
  private readonly timestampResolveBuffer: GPUBuffer | null;
  private animationFrame = 0;
  private sourceIndex: 0 | 1 = 0;
  private metricsStartedAt = performance.now();
  private framesSinceMetrics = 0;
  private stepsSinceMetrics = 0;
  private gpuStepMilliseconds: number | null = null;
  private timestampReadPending = false;
  private readonly stepClock = new FixedStepClock({
    timestepSeconds: FIXED_TIMESTEP_SECONDS,
    maxStepsPerFrame: MAX_STEPS_PER_FRAME,
    maxFrameDeltaSeconds: MAX_FRAME_DELTA_SECONDS,
  });

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly adapter: GPUAdapter,
    private readonly device: GPUDevice,
    private readonly callbacks: ProbeCallbacks,
  ) {
    const context = canvas.getContext("webgpu");
    if (!context) {
      throw new Error("Could not create a WebGPU canvas context.");
    }
    this.context = context;
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({
      device,
      format: this.format,
      alphaMode: "opaque",
    });

    const fieldByteLength =
      PROBE_WIDTH * PROBE_HEIGHT * 4 * Float32Array.BYTES_PER_ELEMENT;
    const createFieldBuffer = (): GPUBuffer =>
      device.createBuffer({
        label: "Probe field",
        size: fieldByteLength,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    this.fieldBuffers = [createFieldBuffer(), createFieldBuffer()];
    this.computeUniformBuffer = device.createBuffer({
      label: "Probe compute uniforms",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.renderUniformBuffer = device.createBuffer({
      label: "Probe render uniforms",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    const computeModule = device.createShaderModule({ code: computeShader });
    this.computePipeline = device.createComputePipeline({
      label: "Representative stencil pipeline",
      layout: "auto",
      compute: { module: computeModule },
    });
    const createComputeBindGroup = (
      source: GPUBuffer,
      destination: GPUBuffer,
    ): GPUBindGroup =>
      device.createBindGroup({
        layout: this.computePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: source } },
          { binding: 1, resource: { buffer: destination } },
          { binding: 2, resource: { buffer: this.computeUniformBuffer } },
        ],
      });
    this.computeBindGroups = [
      createComputeBindGroup(this.fieldBuffers[0], this.fieldBuffers[1]),
      createComputeBindGroup(this.fieldBuffers[1], this.fieldBuffers[0]),
    ];

    const renderModule = device.createShaderModule({ code: renderShader });
    this.renderPipeline = device.createRenderPipeline({
      label: "Probe full-screen renderer",
      layout: "auto",
      vertex: { module: renderModule, entryPoint: "vertexMain" },
      fragment: {
        module: renderModule,
        entryPoint: "fragmentMain",
        targets: [{ format: this.format }],
      },
      primitive: { topology: "triangle-list" },
    });
    const createRenderBindGroup = (field: GPUBuffer): GPUBindGroup =>
      device.createBindGroup({
        layout: this.renderPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: field } },
          { binding: 1, resource: { buffer: this.renderUniformBuffer } },
        ],
      });
    this.renderBindGroups = [
      createRenderBindGroup(this.fieldBuffers[0]),
      createRenderBindGroup(this.fieldBuffers[1]),
    ];

    if (device.features.has("timestamp-query")) {
      this.timestampQuerySet = device.createQuerySet({
        type: "timestamp",
        count: 2,
      });
      this.timestampResolveBuffer = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
    } else {
      this.timestampQuerySet = null;
      this.timestampResolveBuffer = null;
    }
  }

  static async create(
    canvas: HTMLCanvasElement,
    callbacks: ProbeCallbacks,
  ): Promise<WebGpuProbe> {
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) {
      throw new Error("No compatible WebGPU adapter was found.");
    }
    const optionalFeatures: GPUFeatureName[] = adapter.features.has(
      "timestamp-query",
    )
      ? ["timestamp-query"]
      : [];
    const device = await adapter.requestDevice({
      requiredFeatures: optionalFeatures,
    });

    device.pushErrorScope("validation");
    const probe = new WebGpuProbe(canvas, adapter, device, callbacks);
    const validationError = await device.popErrorScope();
    if (validationError) {
      probe.destroy();
      throw new Error(`WebGPU validation failed: ${validationError.message}`);
    }

    device.lost.then((info) => {
      probe.stop();
      callbacks.onDeviceLost(info.message || info.reason);
    });
    await probe.initialize();
    return probe;
  }

  private async initialize(): Promise<void> {
    const initial = new Float32Array(PROBE_WIDTH * PROBE_HEIGHT * 4);
    for (let y = 0; y < PROBE_HEIGHT; y += 1) {
      for (let x = 0; x < PROBE_WIDTH; x += 1) {
        const offset = (y * PROBE_WIDTH + x) * 4;
        const nx = x / PROBE_WIDTH - 0.5;
        const ny = y / PROBE_HEIGHT - 0.5;
        const rings = Math.sin(Math.hypot(nx * 1.8, ny) * 48);
        initial[offset] = Math.sin(ny * 18 + rings) * 0.18;
        initial[offset + 1] = Math.cos(nx * 16 - rings) * 0.18;
        initial[offset + 2] = rings * 0.32;
        initial[offset + 3] = 1;
      }
    }
    for (const field of this.fieldBuffers) {
      this.device.queue.writeBuffer(field, 0, initial);
    }

    const adapterInfo = this.adapter.info;
    this.callbacks.onReady({
      adapter: {
        Vendor: adapterInfo.vendor || "Not reported",
        Architecture: adapterInfo.architecture || "Not reported",
        Device: adapterInfo.device || "Not reported",
        Description: adapterInfo.description || "Not reported",
        "Max buffer": this.formatBytes(this.device.limits.maxBufferSize),
        "Max workgroups":
          this.device.limits.maxComputeWorkgroupsPerDimension.toLocaleString(),
      },
      timestampQueries: this.timestampQuerySet !== null,
      fieldMemoryBytes: initial.byteLength * 2,
    });
  }

  start(): void {
    this.resizeCanvas();
    this.metricsStartedAt = performance.now();
    this.stepClock.reset(this.metricsStartedAt);
    this.animationFrame = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.animationFrame);
  }

  resetState(): void {
    this.sourceIndex = 0;
    this.framesSinceMetrics = 0;
    this.stepsSinceMetrics = 0;
    this.gpuStepMilliseconds = null;
    void this.initialize();
    this.metricsStartedAt = performance.now();
    this.stepClock.reset(this.metricsStartedAt);
  }

  private destroy(): void {
    this.stop();
    for (const field of this.fieldBuffers) {
      field.destroy();
    }
    this.computeUniformBuffer.destroy();
    this.renderUniformBuffer.destroy();
    this.timestampQuerySet?.destroy();
    this.timestampResolveBuffer?.destroy();
    this.device.destroy();
  }

  private readonly frame = (now: number): void => {
    this.resizeCanvas();
    const stepCount = this.stepClock.advance(now);

    this.writeUniforms(now);
    this.encodeFrame(stepCount);
    this.framesSinceMetrics += 1;
    this.stepsSinceMetrics += stepCount;
    this.reportMetrics(now);
    this.animationFrame = requestAnimationFrame(this.frame);
  };

  private encodeFrame(stepCount: number): void {
    const sampleTimestamp =
      this.timestampQuerySet !== null &&
      !this.timestampReadPending &&
      this.framesSinceMetrics % TIMESTAMP_SAMPLE_INTERVAL === 0 &&
      stepCount > 0;
    const encoder = this.device.createCommandEncoder();

    if (stepCount > 0) {
      const computePass = encoder.beginComputePass(
        sampleTimestamp && this.timestampQuerySet
          ? {
              timestampWrites: {
                querySet: this.timestampQuerySet,
                beginningOfPassWriteIndex: 0,
                endOfPassWriteIndex: 1,
              },
            }
          : undefined,
      );
      computePass.setPipeline(this.computePipeline);
      for (let step = 0; step < stepCount; step += 1) {
        for (let pass = 0; pass < PASSES_PER_STEP; pass += 1) {
          computePass.setBindGroup(0, this.computeBindGroups[this.sourceIndex]);
          computePass.dispatchWorkgroups(
            Math.ceil(PROBE_WIDTH / WORKGROUP_SIZE),
            Math.ceil(PROBE_HEIGHT / WORKGROUP_SIZE),
          );
          this.sourceIndex = this.sourceIndex === 0 ? 1 : 0;
        }
      }
      computePass.end();
    }

    const renderPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: 0.02, g: 0.01, b: 0.05, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    renderPass.setPipeline(this.renderPipeline);
    renderPass.setBindGroup(0, this.renderBindGroups[this.sourceIndex]);
    renderPass.draw(3);
    renderPass.end();

    let readBuffer: GPUBuffer | null = null;
    if (
      sampleTimestamp &&
      this.timestampQuerySet &&
      this.timestampResolveBuffer
    ) {
      encoder.resolveQuerySet(
        this.timestampQuerySet,
        0,
        2,
        this.timestampResolveBuffer,
        0,
      );
      readBuffer = this.device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      encoder.copyBufferToBuffer(
        this.timestampResolveBuffer,
        0,
        readBuffer,
        0,
        16,
      );
      this.timestampReadPending = true;
    }

    this.device.queue.submit([encoder.finish()]);
    if (readBuffer) {
      void this.readTimestamp(readBuffer, stepCount);
    }
  }

  private async readTimestamp(
    buffer: GPUBuffer,
    stepCount: number,
  ): Promise<void> {
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      const timestamps = new BigUint64Array(buffer.getMappedRange());
      const start = timestamps[0];
      const end = timestamps[1];
      if (start !== undefined && end !== undefined && end > start) {
        this.gpuStepMilliseconds = Number(end - start) / 1_000_000 / stepCount;
      }
      buffer.unmap();
    } catch {
      this.gpuStepMilliseconds = null;
    } finally {
      buffer.destroy();
      this.timestampReadPending = false;
    }
  }

  private writeUniforms(now: number): void {
    const computeData = new ArrayBuffer(16);
    const computeView = new DataView(computeData);
    computeView.setUint32(0, PROBE_WIDTH, true);
    computeView.setUint32(4, PROBE_HEIGHT, true);
    computeView.setFloat32(8, now / 1000, true);
    computeView.setFloat32(12, FIXED_TIMESTEP_SECONDS, true);
    this.device.queue.writeBuffer(this.computeUniformBuffer, 0, computeData);

    const renderData = new Uint32Array([
      PROBE_WIDTH,
      PROBE_HEIGHT,
      this.canvas.width,
      this.canvas.height,
    ]);
    this.device.queue.writeBuffer(this.renderUniformBuffer, 0, renderData);
  }

  private reportMetrics(now: number): void {
    const elapsedMilliseconds = now - this.metricsStartedAt;
    if (elapsedMilliseconds < METRICS_INTERVAL_MS) {
      return;
    }
    const scale = 1000 / elapsedMilliseconds;
    const submittedStepsPerSecond = this.stepsSinceMetrics * scale;
    this.callbacks.onMetrics({
      displayFps: this.framesSinceMetrics * scale,
      submittedStepsPerSecond,
      submittedDispatchesPerSecond: submittedStepsPerSecond * PASSES_PER_STEP,
      gpuStepMilliseconds: this.gpuStepMilliseconds,
      gpuCapacityStepsPerSecond:
        this.gpuStepMilliseconds === null
          ? null
          : 1000 / this.gpuStepMilliseconds,
    });
    this.metricsStartedAt = now;
    this.framesSinceMetrics = 0;
    this.stepsSinceMetrics = 0;
  }

  private resizeCanvas(): void {
    const pixelRatio = Math.min(window.devicePixelRatio, 2);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * pixelRatio));
    const height = Math.max(
      1,
      Math.floor(this.canvas.clientHeight * pixelRatio),
    );
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private formatBytes(bytes: number): string {
    return `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;
  }
}
