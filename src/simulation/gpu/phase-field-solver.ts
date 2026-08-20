import type { ProbeCallbacks, ProbeMetrics } from "../../gpu/webgpu-probe";
import { FixedStepClock } from "../fixed-step-clock";
import {
  phaseFieldDiagnosticsShader,
  phaseFieldRenderShader,
  phaseFieldUpdateShader,
} from "./phase-field-shaders";

export const PHASE_FIELD_WIDTH = 256;
export const PHASE_FIELD_HEIGHT = 512;
export const PHASE_FIELD_PASSES_PER_STEP = 1;
export const PHASE_FIELD_WORKGROUP_SIZE = 8;
const DIAGNOSTIC_BYTES = 16;

export interface PhaseFieldDiagnostics {
  nonFiniteCellCount: number | null;
  minimumPhase: number | null;
  maximumPhase: number | null;
  phaseMass: number | null;
  initialPhaseMass: number;
  simulationStep: number;
}

export interface PhaseFieldCallbacks extends ProbeCallbacks {
  onPhaseDiagnostics(diagnostics: PhaseFieldDiagnostics): void;
}

export class PhaseFieldSolver {
  private readonly context: GPUCanvasContext;
  private readonly updatePipeline: GPUComputePipeline;
  private readonly diagnosticsPipeline: GPUComputePipeline;
  private readonly renderPipeline: GPURenderPipeline;
  private readonly phaseBuffers: [GPUBuffer, GPUBuffer];
  private readonly phaseUniformBuffer: GPUBuffer;
  private readonly renderUniformBuffer: GPUBuffer;
  private readonly diagnosticBuffer: GPUBuffer;
  private readonly updateBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly diagnosticBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly renderBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly timestampQuerySet: GPUQuerySet | null;
  private readonly timestampResolveBuffer: GPUBuffer | null;
  private readonly clock = new FixedStepClock({
    timestepSeconds: 1 / 60,
    maxStepsPerFrame: 3,
    maxFrameDeltaSeconds: 0.1,
  });
  private phaseSourceIndex: 0 | 1 = 0;
  private animationFrame = 0;
  private metricsStartedAt = performance.now();
  private framesSinceMetrics = 0;
  private stepsSinceMetrics = 0;
  private simulationStep = 0;
  private gpuStepMilliseconds: number | null = null;
  private timestampReadPending = false;
  private diagnosticReadPending = false;
  private initialPhaseMass = 0;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly adapter: GPUAdapter,
    private readonly device: GPUDevice,
    private readonly callbacks: PhaseFieldCallbacks,
  ) {
    const context = canvas.getContext("webgpu");
    if (!context) throw new Error("Could not create a WebGPU canvas context.");
    this.context = context;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: "opaque" });

    const fieldBytes = PHASE_FIELD_WIDTH * PHASE_FIELD_HEIGHT * 4;
    const createField = (label: string): GPUBuffer =>
      device.createBuffer({
        label,
        size: fieldBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    this.phaseBuffers = [createField("Phase A"), createField("Phase B")];
    this.phaseUniformBuffer = device.createBuffer({
      label: "Phase-field uniforms",
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.renderUniformBuffer = device.createBuffer({
      label: "Phase-field render uniforms",
      size: 16,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.diagnosticBuffer = device.createBuffer({
      label: "Phase-field compact diagnostics",
      size: DIAGNOSTIC_BYTES,
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_SRC |
        GPUBufferUsage.COPY_DST,
    });

    this.updatePipeline = device.createComputePipeline({
      label: "Conservative Allen-Cahn update",
      layout: "auto",
      compute: {
        module: device.createShaderModule({ code: phaseFieldUpdateShader }),
      },
    });
    this.diagnosticsPipeline = device.createComputePipeline({
      label: "Phase-field diagnostics",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: phaseFieldDiagnosticsShader,
        }),
      },
    });
    const renderModule = device.createShaderModule({
      code: phaseFieldRenderShader,
    });
    this.renderPipeline = device.createRenderPipeline({
      label: "Phase-field renderer",
      layout: "auto",
      vertex: { module: renderModule, entryPoint: "vertexMain" },
      fragment: {
        module: renderModule,
        entryPoint: "fragmentMain",
        targets: [{ format }],
      },
      primitive: { topology: "triangle-list" },
    });

    const updateGroup = (source: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: this.updatePipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.phaseBuffers[source] } },
          {
            binding: 1,
            resource: { buffer: this.phaseBuffers[source === 0 ? 1 : 0] },
          },
          { binding: 2, resource: { buffer: this.phaseUniformBuffer } },
        ],
      });
    const diagnosticGroup = (source: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: this.diagnosticsPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.phaseBuffers[source] } },
          { binding: 1, resource: { buffer: this.diagnosticBuffer } },
          { binding: 2, resource: { buffer: this.phaseUniformBuffer } },
        ],
      });
    const renderGroup = (source: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: this.renderPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.phaseBuffers[source] } },
          { binding: 1, resource: { buffer: this.renderUniformBuffer } },
        ],
      });
    this.updateBindGroups = [updateGroup(0), updateGroup(1)];
    this.diagnosticBindGroups = [diagnosticGroup(0), diagnosticGroup(1)];
    this.renderBindGroups = [renderGroup(0), renderGroup(1)];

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
    callbacks: PhaseFieldCallbacks,
  ): Promise<PhaseFieldSolver> {
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) throw new Error("No compatible WebGPU adapter was found.");
    const requiredFeatures: GPUFeatureName[] = adapter.features.has(
      "timestamp-query",
    )
      ? ["timestamp-query"]
      : [];
    const device = await adapter.requestDevice({ requiredFeatures });
    device.pushErrorScope("validation");
    const solver = new PhaseFieldSolver(canvas, adapter, device, callbacks);
    const error = await device.popErrorScope();
    if (error) {
      solver.destroy();
      throw new Error(`WebGPU validation failed: ${error.message}`);
    }
    device.lost.then((info) => {
      solver.stop();
      callbacks.onDeviceLost(info.message || info.reason);
    });
    solver.initialize();
    return solver;
  }

  start(): void {
    this.resizeCanvas();
    this.metricsStartedAt = performance.now();
    this.clock.reset(this.metricsStartedAt);
    this.animationFrame = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.animationFrame);
  }

  private initialize(): void {
    const phase = new Float32Array(PHASE_FIELD_WIDTH * PHASE_FIELD_HEIGHT);
    for (let y = 0; y < PHASE_FIELD_HEIGHT; y += 1) {
      for (let x = 0; x < PHASE_FIELD_WIDTH; x += 1) {
        const dx = x - PHASE_FIELD_WIDTH * 0.5;
        const dy = y - PHASE_FIELD_HEIGHT * 0.5;
        const angle = Math.atan2(dy, dx);
        const radius = 76 * (1 + 0.12 * Math.cos(3 * angle));
        const signedDistance = radius - Math.hypot(dx, dy);
        const value = 0.5 * (1 + Math.tanh((2 * signedDistance) / 6));
        phase[y * PHASE_FIELD_WIDTH + x] = value;
        this.initialPhaseMass += value;
      }
    }
    for (const buffer of this.phaseBuffers)
      this.device.queue.writeBuffer(buffer, 0, phase);
    const uniforms = new ArrayBuffer(32);
    const view = new DataView(uniforms);
    view.setUint32(0, PHASE_FIELD_WIDTH, true);
    view.setUint32(4, PHASE_FIELD_HEIGHT, true);
    view.setFloat32(8, 0.05, true);
    view.setFloat32(12, 0.1, true);
    view.setFloat32(16, 6, true);
    view.setFloat32(20, 1e-6, true);
    this.device.queue.writeBuffer(this.phaseUniformBuffer, 0, uniforms);

    const info = this.adapter.info;
    this.callbacks.onReady({
      adapter: {
        Vendor: info.vendor || "Not reported",
        Architecture: info.architecture || "Not reported",
        Device: info.device || "Not reported",
        Description: info.description || "Not reported",
        "Max buffer": this.formatBytes(this.device.limits.maxBufferSize),
        "Max workgroups":
          this.device.limits.maxComputeWorkgroupsPerDimension.toLocaleString(),
      },
      timestampQueries: this.timestampQuerySet !== null,
      fieldMemoryBytes: phase.byteLength * 2,
    });
  }

  private readonly frame = (now: number): void => {
    this.resizeCanvas();
    const stepCount = this.clock.advance(now);
    this.simulationStep += stepCount;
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
      this.framesSinceMetrics % 30 === 0 &&
      stepCount > 0;
    const sampleDiagnostics =
      !this.diagnosticReadPending && this.framesSinceMetrics % 30 === 0;
    if (sampleDiagnostics) this.resetDiagnostics();
    const encoder = this.device.createCommandEncoder();
    if (stepCount > 0) {
      const pass = encoder.beginComputePass(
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
      for (let step = 0; step < stepCount; step += 1) {
        pass.setPipeline(this.updatePipeline);
        pass.setBindGroup(0, this.updateBindGroups[this.phaseSourceIndex]);
        pass.dispatchWorkgroups(
          PHASE_FIELD_WIDTH / PHASE_FIELD_WORKGROUP_SIZE,
          PHASE_FIELD_HEIGHT / PHASE_FIELD_WORKGROUP_SIZE,
        );
        this.phaseSourceIndex = this.phaseSourceIndex === 0 ? 1 : 0;
      }
      pass.end();
    }
    if (sampleDiagnostics) {
      const pass = encoder.beginComputePass();
      pass.setPipeline(this.diagnosticsPipeline);
      pass.setBindGroup(0, this.diagnosticBindGroups[this.phaseSourceIndex]);
      pass.dispatchWorkgroups(
        PHASE_FIELD_WIDTH / PHASE_FIELD_WORKGROUP_SIZE,
        PHASE_FIELD_HEIGHT / PHASE_FIELD_WORKGROUP_SIZE,
      );
      pass.end();
    }

    const renderData = new Uint32Array([
      PHASE_FIELD_WIDTH,
      PHASE_FIELD_HEIGHT,
      this.canvas.width,
      this.canvas.height,
    ]);
    this.device.queue.writeBuffer(this.renderUniformBuffer, 0, renderData);
    const renderPass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          clearValue: { r: 0.01, g: 0.01, b: 0.04, a: 1 },
          loadOp: "clear",
          storeOp: "store",
        },
      ],
    });
    renderPass.setPipeline(this.renderPipeline);
    renderPass.setBindGroup(0, this.renderBindGroups[this.phaseSourceIndex]);
    renderPass.draw(3);
    renderPass.end();

    let timestampRead: GPUBuffer | null = null;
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
      timestampRead = this.device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      encoder.copyBufferToBuffer(
        this.timestampResolveBuffer,
        0,
        timestampRead,
        0,
        16,
      );
      this.timestampReadPending = true;
    }
    let diagnosticRead: GPUBuffer | null = null;
    if (sampleDiagnostics) {
      diagnosticRead = this.device.createBuffer({
        size: DIAGNOSTIC_BYTES,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      encoder.copyBufferToBuffer(
        this.diagnosticBuffer,
        0,
        diagnosticRead,
        0,
        DIAGNOSTIC_BYTES,
      );
      this.diagnosticReadPending = true;
    }
    this.device.queue.submit([encoder.finish()]);
    if (timestampRead) void this.readTimestamp(timestampRead, stepCount);
    if (diagnosticRead)
      void this.readDiagnostics(diagnosticRead, this.simulationStep);
  }

  private async readTimestamp(
    buffer: GPUBuffer,
    stepCount: number,
  ): Promise<void> {
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      const values = new BigUint64Array(buffer.getMappedRange());
      const start = values[0];
      const end = values[1];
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

  private async readDiagnostics(
    buffer: GPUBuffer,
    simulationStep: number,
  ): Promise<void> {
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      const values = new Uint32Array(buffer.getMappedRange());
      this.callbacks.onPhaseDiagnostics({
        nonFiniteCellCount: values[0] ?? 0,
        minimumPhase: this.orderedBitsToFloat(values[1] ?? 0),
        maximumPhase: this.orderedBitsToFloat(values[2] ?? 0),
        phaseMass: this.bitsToFloat(values[3] ?? 0),
        initialPhaseMass: this.initialPhaseMass,
        simulationStep,
      });
      buffer.unmap();
    } catch {
      this.callbacks.onPhaseDiagnostics({
        nonFiniteCellCount: null,
        minimumPhase: null,
        maximumPhase: null,
        phaseMass: null,
        initialPhaseMass: this.initialPhaseMass,
        simulationStep,
      });
    } finally {
      buffer.destroy();
      this.diagnosticReadPending = false;
    }
  }

  private resetDiagnostics(): void {
    const reset = new Uint32Array(4);
    reset[1] = this.orderedFloatBits(3e38);
    reset[2] = this.orderedFloatBits(-3e38);
    this.device.queue.writeBuffer(this.diagnosticBuffer, 0, reset);
  }

  private reportMetrics(now: number): void {
    const elapsed = now - this.metricsStartedAt;
    if (elapsed < 500) return;
    const scale = 1000 / elapsed;
    const submittedStepsPerSecond = this.stepsSinceMetrics * scale;
    const metrics: ProbeMetrics = {
      displayFps: this.framesSinceMetrics * scale,
      submittedStepsPerSecond,
      submittedDispatchesPerSecond: submittedStepsPerSecond,
      gpuStepMilliseconds: this.gpuStepMilliseconds,
      gpuCapacityStepsPerSecond:
        this.gpuStepMilliseconds === null
          ? null
          : 1000 / this.gpuStepMilliseconds,
    };
    this.callbacks.onMetrics(metrics);
    this.metricsStartedAt = now;
    this.framesSinceMetrics = 0;
    this.stepsSinceMetrics = 0;
  }

  private resizeCanvas(): void {
    const ratio = Math.min(window.devicePixelRatio, 2);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * ratio));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * ratio));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
  }

  private bitsToFloat(bits: number): number {
    return new Float32Array(new Uint32Array([bits]).buffer)[0] ?? 0;
  }

  private orderedFloatBits(value: number): number {
    const bits = new Uint32Array(new Float32Array([value]).buffer)[0] ?? 0;
    return (bits & 0x80000000) === 0 ? bits | 0x80000000 : ~bits >>> 0;
  }

  private orderedBitsToFloat(ordered: number): number {
    const bits =
      (ordered & 0x80000000) === 0 ? ~ordered >>> 0 : ordered & 0x7fffffff;
    return this.bitsToFloat(bits);
  }

  private formatBytes(bytes: number): string {
    return `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;
  }

  private destroy(): void {
    this.stop();
    for (const buffer of [
      ...this.phaseBuffers,
      this.phaseUniformBuffer,
      this.renderUniformBuffer,
      this.diagnosticBuffer,
      this.timestampResolveBuffer,
    ])
      buffer?.destroy();
    this.timestampQuerySet?.destroy();
    this.device.destroy();
  }
}
