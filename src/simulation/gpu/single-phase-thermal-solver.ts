import type {
  ProbeCallbacks,
  ProbeInfo,
  ProbeMetrics,
} from "../../gpu/webgpu-probe";
import { FixedStepClock } from "../fixed-step-clock";
import {
  collisionShader,
  singlePhaseDiagnosticsShader,
  singlePhaseRenderShader,
  streamingShader,
  temperatureTransportShader,
} from "./single-phase-shaders";

export const SINGLE_PHASE_WIDTH = 256;
export const SINGLE_PHASE_HEIGHT = 512;
export const SINGLE_PHASE_PASSES_PER_STEP = 3;
export const SINGLE_PHASE_WORKGROUP_SIZE = 8;
const FIXED_TIMESTEP_SECONDS = 1 / 60;
const MAX_STEPS_PER_FRAME = 3;
const METRICS_INTERVAL_MS = 500;
const TIMESTAMP_SAMPLE_INTERVAL = 30;
const DIAGNOSTIC_SAMPLE_INTERVAL = 30;
const DIAGNOSTIC_BYTE_LENGTH = 48;

export type SinglePhaseViewMode = "temperature" | "velocity";
export type SinglePhaseScenario =
  | "thermal-convection"
  | "uniform-rest"
  | "thermal-diffusion"
  | "controlled-buoyancy"
  | "wall-bounceback";

export interface SinglePhaseDiagnostics {
  maximumSpeed: number | null;
  nonFiniteCellCount: number | null;
  minimumTemperature: number | null;
  maximumTemperature: number | null;
  averageDensity: number | null;
  totalMomentumX: number | null;
  totalMomentumY: number | null;
  wallReflectedPopulation: number | null;
  wallIncomingPopulation: number | null;
  simulationStep: number;
}

export interface SinglePhaseCallbacks extends ProbeCallbacks {
  onDiagnostics(diagnostics: SinglePhaseDiagnostics): void;
}

export class SinglePhaseThermalSolver {
  private readonly context: GPUCanvasContext;
  private readonly format: GPUTextureFormat;
  private readonly temperaturePipeline: GPUComputePipeline;
  private readonly collisionPipeline: GPUComputePipeline;
  private readonly streamingPipeline: GPUComputePipeline;
  private readonly diagnosticsPipeline: GPUComputePipeline;
  private readonly renderPipeline: GPURenderPipeline;
  private readonly temperatureBuffers: [GPUBuffer, GPUBuffer];
  private readonly distributionBuffers: [GPUBuffer, GPUBuffer];
  private readonly simulationUniformBuffer: GPUBuffer;
  private readonly renderUniformBuffer: GPUBuffer;
  private readonly temperatureBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly collisionBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly streamingBindGroup: GPUBindGroup;
  private readonly diagnosticsBuffer: GPUBuffer;
  private readonly diagnosticsBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly renderBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly timestampQuerySet: GPUQuerySet | null;
  private readonly timestampResolveBuffer: GPUBuffer | null;
  private readonly stepClock = new FixedStepClock({
    timestepSeconds: FIXED_TIMESTEP_SECONDS,
    maxStepsPerFrame: MAX_STEPS_PER_FRAME,
    maxFrameDeltaSeconds: 0.1,
  });
  private temperatureSourceIndex: 0 | 1 = 0;
  private viewMode: SinglePhaseViewMode = "temperature";
  private animationFrame = 0;
  private metricsStartedAt = performance.now();
  private framesSinceMetrics = 0;
  private stepsSinceMetrics = 0;
  private gpuStepMilliseconds: number | null = null;
  private timestampReadPending = false;
  private diagnosticReadPending = false;
  private simulationStep = 0;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly adapter: GPUAdapter,
    private readonly device: GPUDevice,
    private readonly callbacks: SinglePhaseCallbacks,
    private readonly scenario: SinglePhaseScenario,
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

    const cellCount = SINGLE_PHASE_WIDTH * SINGLE_PHASE_HEIGHT;
    const temperatureByteLength = cellCount * Float32Array.BYTES_PER_ELEMENT;
    const distributionByteLength =
      cellCount * 9 * Float32Array.BYTES_PER_ELEMENT;
    const createStorageBuffer = (label: string, size: number): GPUBuffer =>
      device.createBuffer({
        label,
        size,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    this.temperatureBuffers = [
      createStorageBuffer("Temperature A", temperatureByteLength),
      createStorageBuffer("Temperature B", temperatureByteLength),
    ];
    this.distributionBuffers = [
      createStorageBuffer("D2Q9 current", distributionByteLength),
      createStorageBuffer("D2Q9 post-collision", distributionByteLength),
    ];
    this.simulationUniformBuffer = device.createBuffer({
      label: "Single-phase simulation uniforms",
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.renderUniformBuffer = device.createBuffer({
      label: "Single-phase render uniforms",
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.diagnosticsBuffer = device.createBuffer({
      label: "Single-phase compact diagnostics",
      size: DIAGNOSTIC_BYTE_LENGTH,
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_SRC |
        GPUBufferUsage.COPY_DST,
    });

    this.temperaturePipeline = device.createComputePipeline({
      label: "Temperature advection-diffusion",
      layout: "auto",
      compute: {
        module: device.createShaderModule({ code: temperatureTransportShader }),
      },
    });
    this.collisionPipeline = device.createComputePipeline({
      label: "D2Q9 BGK Guo collision",
      layout: "auto",
      compute: { module: device.createShaderModule({ code: collisionShader }) },
    });
    this.streamingPipeline = device.createComputePipeline({
      label: "D2Q9 link bounce-back streaming",
      layout: "auto",
      compute: {
        module: device.createShaderModule({ code: streamingShader() }),
      },
    });
    this.diagnosticsPipeline = device.createComputePipeline({
      label: "Single-phase diagnostics reduction",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: singlePhaseDiagnosticsShader,
        }),
      },
    });
    this.renderPipeline = device.createRenderPipeline({
      label: "Single-phase diagnostic renderer",
      layout: "auto",
      vertex: {
        module: device.createShaderModule({ code: singlePhaseRenderShader }),
        entryPoint: "vertexMain",
      },
      fragment: {
        module: device.createShaderModule({ code: singlePhaseRenderShader }),
        entryPoint: "fragmentMain",
        targets: [{ format: this.format }],
      },
      primitive: { topology: "triangle-list" },
    });

    const createTemperatureBindGroup = (sourceIndex: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: this.temperaturePipeline.getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: { buffer: this.temperatureBuffers[sourceIndex] },
          },
          {
            binding: 1,
            resource: {
              buffer: this.temperatureBuffers[sourceIndex === 0 ? 1 : 0],
            },
          },
          { binding: 2, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 3, resource: { buffer: this.simulationUniformBuffer } },
        ],
      });
    this.temperatureBindGroups = [
      createTemperatureBindGroup(0),
      createTemperatureBindGroup(1),
    ];
    const createCollisionBindGroup = (temperatureIndex: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: this.collisionPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 1, resource: { buffer: this.distributionBuffers[1] } },
          {
            binding: 2,
            resource: { buffer: this.temperatureBuffers[temperatureIndex] },
          },
          { binding: 3, resource: { buffer: this.simulationUniformBuffer } },
        ],
      });
    this.collisionBindGroups = [
      createCollisionBindGroup(0),
      createCollisionBindGroup(1),
    ];
    this.streamingBindGroup = device.createBindGroup({
      layout: this.streamingPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.distributionBuffers[1] } },
        { binding: 1, resource: { buffer: this.distributionBuffers[0] } },
        { binding: 2, resource: { buffer: this.simulationUniformBuffer } },
      ],
    });
    const createDiagnosticsBindGroup = (
      temperatureIndex: 0 | 1,
    ): GPUBindGroup =>
      device.createBindGroup({
        layout: this.diagnosticsPipeline.getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: { buffer: this.temperatureBuffers[temperatureIndex] },
          },
          { binding: 1, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 2, resource: { buffer: this.diagnosticsBuffer } },
          { binding: 3, resource: { buffer: this.simulationUniformBuffer } },
        ],
      });
    this.diagnosticsBindGroups = [
      createDiagnosticsBindGroup(0),
      createDiagnosticsBindGroup(1),
    ];
    const createRenderBindGroup = (temperatureIndex: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: this.renderPipeline.getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: { buffer: this.temperatureBuffers[temperatureIndex] },
          },
          { binding: 1, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 2, resource: { buffer: this.renderUniformBuffer } },
        ],
      });
    this.renderBindGroups = [
      createRenderBindGroup(0),
      createRenderBindGroup(1),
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
    callbacks: SinglePhaseCallbacks,
    scenario: SinglePhaseScenario = "thermal-convection",
  ): Promise<SinglePhaseThermalSolver> {
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) {
      throw new Error("No compatible WebGPU adapter was found.");
    }
    const requiredFeatures: GPUFeatureName[] = adapter.features.has(
      "timestamp-query",
    )
      ? ["timestamp-query"]
      : [];
    const device = await adapter.requestDevice({ requiredFeatures });
    device.pushErrorScope("validation");
    const solver = new SinglePhaseThermalSolver(
      canvas,
      adapter,
      device,
      callbacks,
      scenario,
    );
    const validationError = await device.popErrorScope();
    if (validationError) {
      solver.destroy();
      throw new Error(`WebGPU validation failed: ${validationError.message}`);
    }
    device.lost.then((info) => {
      solver.stop();
      callbacks.onDeviceLost(info.message || info.reason);
    });
    solver.initialize();
    return solver;
  }

  setViewMode(viewMode: SinglePhaseViewMode): void {
    this.viewMode = viewMode;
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
    this.temperatureSourceIndex = 0;
    this.simulationStep = 0;
    this.framesSinceMetrics = 0;
    this.stepsSinceMetrics = 0;
    this.gpuStepMilliseconds = null;
    this.initialize();
    this.metricsStartedAt = performance.now();
    this.stepClock.reset(this.metricsStartedAt);
  }

  private initialize(): void {
    const cellCount = SINGLE_PHASE_WIDTH * SINGLE_PHASE_HEIGHT;
    const temperature = new Float32Array(cellCount);
    for (let y = 0; y < SINGLE_PHASE_HEIGHT; y += 1) {
      const vertical = y / (SINGLE_PHASE_HEIGHT - 1);
      for (let x = 0; x < SINGLE_PHASE_WIDTH; x += 1) {
        if (this.scenario === "uniform-rest") {
          temperature[y * SINGLE_PHASE_WIDTH + x] = 0.5;
        } else if (this.scenario === "thermal-diffusion") {
          temperature[y * SINGLE_PHASE_WIDTH + x] =
            0.4 + 0.25 * Math.sin((2 * Math.PI * x) / SINGLE_PHASE_WIDTH);
        } else if (this.scenario === "controlled-buoyancy") {
          temperature[y * SINGLE_PHASE_WIDTH + x] = 0.75;
        } else if (this.scenario === "wall-bounceback") {
          temperature[y * SINGLE_PHASE_WIDTH + x] = 0.5;
        } else {
          const perturbation =
            0.06 *
            Math.sin((2 * Math.PI * x) / SINGLE_PHASE_WIDTH) *
            Math.sin(Math.PI * vertical);
          temperature[y * SINGLE_PHASE_WIDTH + x] = Math.min(
            1,
            Math.max(0, vertical + perturbation),
          );
        }
      }
    }
    for (const buffer of this.temperatureBuffers) {
      this.device.queue.writeBuffer(buffer, 0, temperature);
    }

    const weights = [
      4 / 9,
      1 / 9,
      1 / 9,
      1 / 9,
      1 / 9,
      1 / 36,
      1 / 36,
      1 / 36,
      1 / 36,
    ];
    const distributions = new Float32Array(cellCount * 9);
    for (let cell = 0; cell < cellCount; cell += 1) {
      for (let direction = 0; direction < 9; direction += 1) {
        distributions[cell * 9 + direction] = weights[direction] ?? 0;
      }
    }
    if (this.scenario === "wall-bounceback") {
      const wallCell = Math.floor(SINGLE_PHASE_HEIGHT / 2) * SINGLE_PHASE_WIDTH;
      distributions[wallCell * 9 + 3] = 1 / 9 + 0.01;
    }
    this.device.queue.writeBuffer(
      this.distributionBuffers[0],
      0,
      distributions,
    );
    this.device.queue.writeBuffer(
      this.distributionBuffers[1],
      0,
      distributions,
    );

    const adapterInfo = this.adapter.info;
    const info: ProbeInfo = {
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
      fieldMemoryBytes:
        this.temperatureBuffers.length * temperature.byteLength +
        this.distributionBuffers.length * distributions.byteLength,
    };
    this.callbacks.onReady(info);
  }

  private readonly frame = (now: number): void => {
    this.resizeCanvas();
    const requestedSteps = this.stepClock.advance(now);
    const stepCount =
      this.scenario === "wall-bounceback"
        ? Math.min(requestedSteps, Math.max(0, 1 - this.simulationStep))
        : requestedSteps;
    this.simulationStep += stepCount;
    this.writeSimulationUniforms(now);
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
    const sampleDiagnostics =
      !this.diagnosticReadPending &&
      this.framesSinceMetrics % DIAGNOSTIC_SAMPLE_INTERVAL === 0 &&
      (stepCount > 0 ||
        (this.scenario === "wall-bounceback" && this.simulationStep === 1));
    const encoder = this.device.createCommandEncoder();
    if (sampleDiagnostics) {
      this.resetDiagnostics();
    }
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
        pass.setPipeline(this.temperaturePipeline);
        pass.setBindGroup(
          0,
          this.temperatureBindGroups[this.temperatureSourceIndex],
        );
        pass.dispatchWorkgroups(
          Math.ceil(SINGLE_PHASE_WIDTH / SINGLE_PHASE_WORKGROUP_SIZE),
          Math.ceil(SINGLE_PHASE_HEIGHT / SINGLE_PHASE_WORKGROUP_SIZE),
        );
        this.temperatureSourceIndex = this.temperatureSourceIndex === 0 ? 1 : 0;
        pass.setPipeline(this.collisionPipeline);
        pass.setBindGroup(
          0,
          this.collisionBindGroups[this.temperatureSourceIndex],
        );
        pass.dispatchWorkgroups(
          Math.ceil(SINGLE_PHASE_WIDTH / SINGLE_PHASE_WORKGROUP_SIZE),
          Math.ceil(SINGLE_PHASE_HEIGHT / SINGLE_PHASE_WORKGROUP_SIZE),
        );
        pass.setPipeline(this.streamingPipeline);
        pass.setBindGroup(0, this.streamingBindGroup);
        pass.dispatchWorkgroups(
          Math.ceil(SINGLE_PHASE_WIDTH / SINGLE_PHASE_WORKGROUP_SIZE),
          Math.ceil(SINGLE_PHASE_HEIGHT / SINGLE_PHASE_WORKGROUP_SIZE),
        );
      }
      pass.end();
    }

    if (sampleDiagnostics) {
      const diagnosticPass = encoder.beginComputePass();
      diagnosticPass.setPipeline(this.diagnosticsPipeline);
      diagnosticPass.setBindGroup(
        0,
        this.diagnosticsBindGroups[this.temperatureSourceIndex],
      );
      diagnosticPass.dispatchWorkgroups(
        Math.ceil(SINGLE_PHASE_WIDTH / SINGLE_PHASE_WORKGROUP_SIZE),
        Math.ceil(SINGLE_PHASE_HEIGHT / SINGLE_PHASE_WORKGROUP_SIZE),
      );
      diagnosticPass.end();
    }

    this.writeRenderUniforms();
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
    renderPass.setBindGroup(
      0,
      this.renderBindGroups[this.temperatureSourceIndex],
    );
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
    let diagnosticReadBuffer: GPUBuffer | null = null;
    if (sampleDiagnostics) {
      diagnosticReadBuffer = this.device.createBuffer({
        label: "Single-phase diagnostic readback",
        size: DIAGNOSTIC_BYTE_LENGTH,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      encoder.copyBufferToBuffer(
        this.diagnosticsBuffer,
        0,
        diagnosticReadBuffer,
        0,
        DIAGNOSTIC_BYTE_LENGTH,
      );
      this.diagnosticReadPending = true;
    }
    this.device.queue.submit([encoder.finish()]);
    if (readBuffer) {
      void this.readTimestamp(readBuffer, stepCount);
    }
    if (diagnosticReadBuffer) {
      void this.readDiagnostics(diagnosticReadBuffer, this.simulationStep);
    }
  }

  private writeSimulationUniforms(now: number): void {
    const data = new ArrayBuffer(64);
    const view = new DataView(data);
    view.setUint32(0, SINGLE_PHASE_WIDTH, true);
    view.setUint32(4, SINGLE_PHASE_HEIGHT, true);
    view.setFloat32(8, 1, true);
    view.setFloat32(12, 0.02, true);
    view.setFloat32(16, 0.8, true);
    view.setFloat32(20, 0.5, true);
    view.setFloat32(24, 0.18, true);
    view.setFloat32(
      28,
      this.scenario === "thermal-convection" ||
        this.scenario === "controlled-buoyancy"
        ? 0.0002
        : 0,
      true,
    );
    const boundaryTemperature =
      this.scenario === "uniform-rest"
        ? 0.5
        : this.scenario === "wall-bounceback"
          ? 0.5
          : this.scenario === "controlled-buoyancy"
            ? 0.75
            : 0.4;
    view.setFloat32(
      32,
      this.scenario === "thermal-convection" ? 1 : boundaryTemperature,
      true,
    );
    view.setFloat32(
      36,
      this.scenario === "thermal-convection" ? 0 : boundaryTemperature,
      true,
    );
    view.setFloat32(40, now / 1000, true);
    view.setUint32(
      44,
      this.scenario === "thermal-diffusion"
        ? 2
        : this.scenario === "controlled-buoyancy"
          ? 3
          : this.scenario === "wall-bounceback"
            ? 4
            : this.scenario === "uniform-rest"
              ? 1
              : 0,
      true,
    );
    this.device.queue.writeBuffer(this.simulationUniformBuffer, 0, data);
  }

  private writeRenderUniforms(): void {
    const data = new Uint32Array([
      SINGLE_PHASE_WIDTH,
      SINGLE_PHASE_HEIGHT,
      this.canvas.width,
      this.canvas.height,
      this.viewMode === "velocity" ? 1 : 0,
      0,
      0,
      0,
    ]);
    this.device.queue.writeBuffer(this.renderUniformBuffer, 0, data);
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

  private async readDiagnostics(
    buffer: GPUBuffer,
    simulationStep: number,
  ): Promise<void> {
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      const values = new Uint32Array(buffer.getMappedRange());
      const nonFiniteCellCount = values[0] ?? 0;
      const maximumSpeedBits = values[1] ?? 0;
      const validCellCount = values[7] ?? 0;
      const maximumSpeed = this.bitsToFloat(maximumSpeedBits);
      const densitySum = this.bitsToFloat(values[4] ?? 0);
      this.callbacks.onDiagnostics({
        maximumSpeed,
        nonFiniteCellCount,
        minimumTemperature: this.orderedBitsToFloat(values[2] ?? 0),
        maximumTemperature: this.orderedBitsToFloat(values[3] ?? 0),
        averageDensity:
          validCellCount === 0 ? null : densitySum / validCellCount,
        totalMomentumX: this.bitsToFloat(values[5] ?? 0),
        totalMomentumY: this.bitsToFloat(values[6] ?? 0),
        wallReflectedPopulation: this.bitsToFloat(values[8] ?? 0),
        wallIncomingPopulation: this.bitsToFloat(values[9] ?? 0),
        simulationStep,
      });
      buffer.unmap();
    } catch {
      this.callbacks.onDiagnostics({
        maximumSpeed: null,
        nonFiniteCellCount: null,
        minimumTemperature: null,
        maximumTemperature: null,
        averageDensity: null,
        totalMomentumX: null,
        totalMomentumY: null,
        wallReflectedPopulation: null,
        wallIncomingPopulation: null,
        simulationStep,
      });
    } finally {
      buffer.destroy();
      this.diagnosticReadPending = false;
    }
  }

  private resetDiagnostics(): void {
    const reset = new Uint32Array(DIAGNOSTIC_BYTE_LENGTH / 4);
    reset[2] = this.orderedFloatBits(3e38);
    reset[3] = this.orderedFloatBits(-3e38);
    this.device.queue.writeBuffer(this.diagnosticsBuffer, 0, reset);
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

  private reportMetrics(now: number): void {
    const elapsedMilliseconds = now - this.metricsStartedAt;
    if (elapsedMilliseconds < METRICS_INTERVAL_MS) {
      return;
    }
    const scale = 1000 / elapsedMilliseconds;
    const submittedStepsPerSecond = this.stepsSinceMetrics * scale;
    const metrics: ProbeMetrics = {
      displayFps: this.framesSinceMetrics * scale,
      submittedStepsPerSecond,
      submittedDispatchesPerSecond:
        submittedStepsPerSecond * SINGLE_PHASE_PASSES_PER_STEP,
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

  private destroy(): void {
    this.stop();
    for (const buffer of [
      ...this.temperatureBuffers,
      ...this.distributionBuffers,
      this.simulationUniformBuffer,
      this.renderUniformBuffer,
      this.diagnosticsBuffer,
      this.timestampResolveBuffer,
    ]) {
      buffer?.destroy();
    }
    this.timestampQuerySet?.destroy();
    this.device.destroy();
  }

  private formatBytes(bytes: number): string {
    return `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;
  }
}
