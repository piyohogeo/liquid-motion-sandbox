import type { ProbeCallbacks, ProbeMetrics } from "../../gpu/webgpu-probe";
import { FixedStepClock } from "../fixed-step-clock";
import {
  SubmissionGovernor,
  estimateStepMillisecondsFromCompletion,
} from "./submission-governor";
import { RequestedRateMonitor } from "../requested-rate-monitor";
import {
  DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
  validateDerivedLiquidMotionCycleParameters,
  validateLiquidMotionCycleParameters,
  type LiquidMotionCycleParameters,
} from "../phase-field/liquid-motion-parameters";
import {
  deriveRetimedParameters,
  validateRetimingMultiplier,
  type RetimedParameters,
  type RetimingBaseParameters,
  type RetimingMultiplier,
} from "../phase-field/parameter-retiming";
import {
  createHorizontalWaxLayer,
  DEFAULT_HORIZONTAL_WAX_LAYER,
  validateHorizontalWaxLayerParameters,
  type HorizontalWaxLayerParameters,
} from "../phase-field/horizontal-layer";
import {
  createSeededThermalTemperature,
  DEFAULT_SEEDED_THERMAL_CONFIG,
  validateSeededThermalConfig,
  type SeededThermalConfig,
} from "../phase-field/seeded-thermal";
import { analyzeCompactInterfaceRows } from "../phase-field/interface-diagnostics";
import {
  RETIMED_DIAGNOSTIC_STEP_INTERVAL,
  finiteRangeOrNull,
  shouldSamplePhaseFieldDiagnostics,
} from "../phase-field/phase-field-diagnostics";
import {
  createPhaseFieldUniformData,
  resolvePhaseFieldGpuParameters,
  type PhaseFieldGpuParameters,
} from "../phase-field/phase-field-gpu-parameters";
import {
  temperatureTransportSettingsFromRecipe,
  type Phase3Recipe,
} from "../phase-field/phase3-recipe";
import {
  DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS,
  decodeTemperatureCflStatistics,
  effectiveTemperatureSubsteps,
  finalTemperatureBufferIndex,
  semiLagrangianAutoSubsteps,
  semiLagrangianManualDiffusionExceedsTarget,
  temperatureSubstepSourceIndices,
  validateTemperatureTransportSettings,
  type ManualTemperatureSubsteps,
  type TemperatureCflDiagnostics,
  type TemperatureTransportScheme,
  type TemperatureTransportSettings,
} from "../thermal/temperature-substeps";
import {
  bottomContactAngleCotangent,
  bottomWallEnergyCoefficient,
  DEFAULT_BOTTOM_WETTING_BOUNDARY,
  isBottomFilmModel,
  usesPeriodicMassProjection,
  validateBottomWettingBoundary,
  type BottomWettingBoundary,
  type BottomWettingModel,
} from "../phase-field/bottom-wetting-boundary";
import { bottomFilmTargetMass } from "../phase-field/bottom-film";
import { LOW_BOTTOM_FILM_PINNED_CORE_CELLS } from "../phase-field/quality-tier";
import {
  computeBasePassesPerStep,
  nextInstabilityLatch,
  shouldDispatchThermalCflPrepass,
} from "../phase-field/simulation-controls";
import {
  DEFAULT_WAX_MASS_PROJECTION_INTERVAL,
  isWaxMassProjectionEnabled,
  projectionDueAtStep,
  validateWaxMassProjectionInterval,
  WAX_MASS_PROJECTION_WEIGHT_EPSILON,
  waxMassProjectionStepCount,
  type WaxMassProjectionInterval,
} from "../phase-field/wax-mass-projection";
import {
  DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
  validateLiquidMotionThermalBoundary,
  type LiquidMotionThermalBoundary,
} from "../thermal/liquid-motion-boundary";
import {
  phaseDependentCollisionShader,
  phaseFieldDiagnosticsShader,
  phaseFieldOperationalDiagnosticsShader,
  phaseFieldRenderShader,
  phaseFieldUpdateShader,
  phaseSemiLagrangianTemperatureShader,
  phaseTemperatureTransportShader,
  temperatureAdvectionCflPrepassShader,
  temperatureInteractionShader,
  waxMassProjectionCorrectionShader,
  waxMassProjectionPartialShader,
  waxMassProjectionReduceShader,
} from "./phase-field-shaders";
import { streamingShader } from "./single-phase-shaders";
import {
  distributionStorageWgsl,
  encodeDistributionStorage,
  type DistributionPrecision,
} from "./distribution-precision";
import {
  DEFAULT_VISUAL_SETTINGS,
  normalizeVisualSettings,
  srgbToLinear,
  type VisualSettings,
} from "../../recipe/visual-settings";
import {
  PHASE_FIELD_CFL_STATISTICS_BYTES as CFL_STATISTICS_BYTES,
  PHASE_FIELD_DIAGNOSTIC_BYTES as DIAGNOSTIC_BYTES,
  PHASE_FIELD_FLOW_UNIFORM_BYTES as FLOW_UNIFORM_BYTES,
  PHASE_FIELD_MATERIAL_UNIFORM_BYTES as MATERIAL_UNIFORM_BYTES,
  PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES as PROJECTION_DIAGNOSTIC_BYTES,
  PHASE_FIELD_PROJECTION_REDUCE_UNIFORM_BYTES as PROJECTION_REDUCE_UNIFORM_BYTES,
  PHASE_FIELD_PROJECTION_UNIFORM_BYTES as PROJECTION_UNIFORM_BYTES,
  PHASE_FIELD_RENDER_UNIFORM_BYTES as RENDER_UNIFORM_BYTES,
  PHASE_FIELD_ROW_DIAGNOSTIC_BYTES as ROW_DIAGNOSTIC_BYTES,
  PHASE_FIELD_TEMPERATURE_CFL_UNIFORM_BYTES as TEMPERATURE_CFL_UNIFORM_BYTES,
  PHASE_FIELD_TEMPERATURE_INTERACTION_UNIFORM_BYTES as TEMPERATURE_INTERACTION_UNIFORM_BYTES,
  PHASE_FIELD_UNIFORM_BYTES as PHASE_FIELD_UNIFORM_BYTES,
  computeFieldMemoryBytes,
  type FieldMemoryAccounting,
} from "./phase-field-memory";

export const PHASE_FIELD_WIDTH = 256;
export const PHASE_FIELD_HEIGHT = 512;
export const PHASE_FIELD_PASSES_PER_STEP = 4;
export const PHASE_FIELD_WORKGROUP_SIZE = 8;
export const PHASE_FIELD_FIXED_TIMESTEP_SECONDS = 1 / 60;
export const PHASE3_MAX_STEPS_PER_FRAME = 256;
/** Upper bound on unresolved frame submissions before compute is skipped. */
const MAX_IN_FLIGHT_SUBMISSIONS = 2;
/** Initial per-frame step budget; the governor ramps this upward. */
const STARTUP_STEP_BUDGET = 8;
/**
 * Product default GPU responsiveness budget per presentation frame, in
 * milliseconds. A coarse upper bound to keep controls usable on a slow
 * adapter, not a 60 FPS guarantee. Validation can override this at runtime.
 */
const INTERACTIVE_GPU_BUDGET_MILLISECONDS = 50;
/** Presentation frames rendered before the first automatic simulation batch. */
const INITIAL_RENDER_ONLY_FRAMES = 2;
/** Budget growth factor when the queue is drained and within budget. */
const GOVERNOR_GROW_MULTIPLIER = 2;
const PROJECTION_REDUCE_WORKGROUP_SIZE = 64;
export const DEFAULT_PHASE_FIELD_MOBILITY = 0.1;

interface ProjectionLevels {
  levelSizes: number[];
  offsets: number[];
  finalOffset: number;
  totalEntries: number;
}

const computeProjectionLevels = (
  grid: PhaseFieldGridSize,
): ProjectionLevels => {
  const workgroupsX = Math.ceil(grid.width / PHASE_FIELD_WORKGROUP_SIZE);
  const workgroupsY = Math.ceil(grid.height / PHASE_FIELD_WORKGROUP_SIZE);
  const levelSizes = [workgroupsX * workgroupsY];
  while ((levelSizes[levelSizes.length - 1] ?? 1) > 1) {
    levelSizes.push(Math.ceil((levelSizes[levelSizes.length - 1] ?? 1) / 64));
  }
  const offsets: number[] = [0];
  for (let i = 1; i < levelSizes.length; i += 1) {
    offsets.push((offsets[i - 1] ?? 0) + (levelSizes[i - 1] ?? 0));
  }
  const finalOffset = offsets[offsets.length - 1] ?? 0;
  const totalEntries = finalOffset + (levelSizes[levelSizes.length - 1] ?? 1);
  return { levelSizes, offsets, finalOffset, totalEntries };
};

export type PhaseFieldScenario =
  | "droplet-relaxation"
  | "uniform-rest"
  | "controlled-advection"
  | "wall-no-flux"
  | "thermal-flow-advection"
  | "capillary-droplet"
  | "coalescence"
  | "laplace-droplet"
  | "controlled-rise"
  | "controlled-fall"
  | "sessile-droplet"
  | "liquid-motion";

export interface PhaseFieldDiagnostics {
  nonFiniteCellCount: number | null;
  minimumPhase: number | null;
  maximumPhase: number | null;
  phaseMass: number | null;
  initialPhaseMass: number;
  phaseCenterX: number | null;
  initialPhaseCenterX: number;
  maximumSpeed: number | null;
  phaseCenterY: number | null;
  initialPhaseCenterY: number;
  pressureJump: number | null;
  midpointPhase: number | null;
  phaseAverageTemperature: number | null;
  maximumInterfaceHeight: number | null;
  neckWidthFraction: number | null;
  separationRowY: number | null;
  detachedWaxMass: number | null;
  coherentElevatedWaxMass: number;
  coherentElevatedWaxHeightFraction: number | null;
  measuredBottomContactAngleDegrees: number | null;
  bottomWaxMass: number | null;
  minimumTemperature: number | null;
  maximumTemperature: number | null;
  nonFiniteByField: {
    phase: number;
    temperature: number;
    distributions: number;
    derivedSpeed: number;
  } | null;
  finiteSampleCount: number | null;
  finiteSamplesByField: {
    phase: number;
    temperature: number;
    distributions: number;
    derivedSpeed: number;
  } | null;
  thermalCfl: TemperatureCflDiagnostics;
  simulationStep: number;
  projection: {
    enabled: boolean;
    interval: WaxMassProjectionInterval;
    targetWaxMass: number;
    latestPreProjectionMass: number | null;
    latestPreProjectionMassError: number | null;
    latestRequestedCorrection: number | null;
    projectionCount: number;
    maximumAbsolutePreProjectionError: number | null;
    maximumCorrectionApplied: number | null;
    cumulativeBottomRefillApplied: number | null;
    cumulativeInterfaceTransferPositive: number | null;
    cumulativeInterfaceTransferNegative: number | null;
    lastProjectionSimulationStep: number | null;
    reductionDispatchesPerProjection: number;
    correctionDispatchesPerProjection: number;
    averageAdditionalDispatchesPerStep: number;
    bottomFilm: {
      enabled: boolean;
      pinnedCoreCells: number;
      transitionCells: number;
      minimumFilmTargetMass: number;
      bottomDeficitBeforeProjection: number | null;
      bottomRefillRequested: number | null;
      bottomRefillApplied: number | null;
      interfaceMassTransfer: number | null;
      unappliedProjectionResidual: number | null;
      bottomFilmMinimumPhi: number | null;
      bottomFilmCoverageRatio: number | null;
    };
  };
}

export interface PhaseFieldInstabilityReport {
  firstAbnormalDiagnostics: PhaseFieldDiagnostics;
  lastHealthyDiagnostics: PhaseFieldDiagnostics | null;
  gpuParameters: PhaseFieldGpuParameters;
}

export interface PhaseFieldCallbacks extends ProbeCallbacks {
  onPhaseDiagnostics(diagnostics: PhaseFieldDiagnostics): void;
  onPhaseInstability(report: PhaseFieldInstabilityReport): void;
}

export interface PhaseFieldGridSize {
  width: number;
  height: number;
}

/**
 * Selects which diagnostics a solver allocates and executes. Physics is
 * identical under both profiles: the profile only controls which diagnostic
 * work (buffers, dispatches, copies, maps, CPU analysis) is performed.
 *
 * - `product` keeps hard-failure detection (non-finite counts + automatic
 *   pause) and performance pacing only. It does not allocate or run the
 *   diagnostic-only row/image data, Thermal CFL observation prepass, or
 *   display-only projection readback.
 * - `validation` retains the full Phase 3 diagnostics surface.
 */
export type DiagnosticsProfile = "product" | "validation";

/**
 * Optional solver configuration for experimental quality tiers. The defaults
 * reproduce the canonical Low behavior exactly.
 */
export interface PhaseFieldSolverOptions {
  /** Assisted bottom-film pinned Wax core cells (Low: 2, Very Low: 1). */
  bottomFilmPinnedCoreCells?: number;
  /** Base Allen-Cahn mobility before parameter retiming (Very Low uses r^2 M). */
  mobilityBase?: number;
  /** Diagnostics execution profile. Defaults to `validation`. */
  diagnosticsProfile?: DiagnosticsProfile;
  /**
   * Per-frame GPU responsiveness budget in milliseconds, or `null` for
   * maximum throughput. Defaults to the Product 50 ms budget. Ephemeral
   * execution state; never serialized in a recipe.
   */
  interactiveGpuBudgetMilliseconds?: number | null;
  /** Deterministic initial-temperature asymmetry (off by default). */
  seededThermal?: SeededThermalConfig;
  /**
   * Compute FNV-1a fingerprints of the initial phase/temperature fields for
   * tests. Defaults to off; also enabled automatically under the `validation`
   * diagnostics profile. Production Product keeps this off so resets do not
   * scan multi-MiB field buffers on the CPU.
   */
  computeInitialChecksums?: boolean;
}

export class PhaseFieldSolver {
  private readonly context: GPUCanvasContext;
  private readonly updatePipeline: GPUComputePipeline;
  private readonly projectionPartialPipeline: GPUComputePipeline;
  private readonly projectionReducePipeline: GPUComputePipeline;
  private readonly projectionCorrectionPipeline: GPUComputePipeline;
  private readonly temperaturePipeline: GPUComputePipeline;
  private readonly semiLagrangianTemperaturePipeline: GPUComputePipeline;
  private readonly temperatureCflPipeline: GPUComputePipeline | null;
  private readonly collisionPipeline: GPUComputePipeline;
  private readonly streamingPipeline: GPUComputePipeline;
  private readonly diagnosticsPipeline: GPUComputePipeline | null;
  private readonly operationalDiagnosticsPipeline: GPUComputePipeline | null;
  private readonly temperatureInteractionPipeline: GPUComputePipeline;
  private readonly renderPipeline: GPURenderPipeline;
  private readonly phaseBuffers: [GPUBuffer, GPUBuffer];
  private readonly phaseCompensationBuffer: GPUBuffer;
  private readonly projectionPartialBuffer: GPUBuffer;
  private readonly projectionDiagnosticsBuffer: GPUBuffer;
  private readonly projectionUniformBuffer: GPUBuffer;
  private readonly projectionReduceUniformBuffers: GPUBuffer[];
  private readonly temperatureBuffers: [GPUBuffer, GPUBuffer];
  private readonly distributionBuffers: [GPUBuffer, GPUBuffer];
  private readonly phaseUniformBuffer: GPUBuffer;
  private readonly flowUniformBuffer: GPUBuffer;
  private readonly materialUniformBuffer: GPUBuffer;
  private readonly renderUniformBuffer: GPUBuffer;
  private readonly diagnosticBuffer: GPUBuffer;
  private readonly rowDiagnosticBuffer: GPUBuffer | null;
  private readonly temperatureInteractionUniformBuffer: GPUBuffer;
  private readonly temperatureCflUniformBuffer: GPUBuffer;
  private readonly temperatureCflStatisticsBuffer: GPUBuffer | null;
  private readonly updateBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly projectionPartialBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly projectionReduceBindGroups: GPUBindGroup[];
  private readonly projectionCorrectionBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly temperatureBindGroups: [
    [GPUBindGroup, GPUBindGroup],
    [GPUBindGroup, GPUBindGroup],
  ];
  private readonly temperatureCflBindGroups:
    [[GPUBindGroup, GPUBindGroup], [GPUBindGroup, GPUBindGroup]] | null;
  private readonly collisionBindGroups: [
    [GPUBindGroup, GPUBindGroup],
    [GPUBindGroup, GPUBindGroup],
  ];
  private readonly streamingBindGroup: GPUBindGroup;
  private readonly diagnosticBindGroups:
    [[GPUBindGroup, GPUBindGroup], [GPUBindGroup, GPUBindGroup]] | null;
  private readonly operationalDiagnosticBindGroups:
    [[GPUBindGroup, GPUBindGroup], [GPUBindGroup, GPUBindGroup]] | null;
  private readonly renderBindGroups: [GPUBindGroup, GPUBindGroup];
  private readonly temperatureInteractionBindGroups: [
    GPUBindGroup,
    GPUBindGroup,
  ];
  private readonly timestampQuerySet: GPUQuerySet | null;
  private readonly timestampResolveBuffer: GPUBuffer | null;
  private readonly clock: FixedStepClock;
  private readonly governor: SubmissionGovernor;
  private readonly diagnosticsProfile: DiagnosticsProfile;
  private readonly computeInitialChecksums: boolean;
  private phaseSourceIndex: 0 | 1 = 0;
  private temperatureSourceIndex: 0 | 1 = 0;
  private animationFrame = 0;
  private running = false;
  private metricsStartedAt = performance.now();
  private framesSinceMetrics = 0;
  private stepsSinceMetrics = 0;
  private simulationStep = 0;
  private stateGeneration = 0;
  private gpuStepMilliseconds: number | null = null;
  private lastSubmittedBatchSize = 0;
  /**
   * Conservative per-step estimate derived from queue-completion latency, used
   * when timestamp queries are unavailable. Never fed by CPU encoding time.
   */
  private queueCompletionStepMilliseconds: number | null = null;
  private timestampReadPending = false;
  private diagnosticReadPending = false;
  private initialPhaseMass = 0;
  private initialPhaseCenterX = 0;
  private initialPhaseCenterY = 0;
  private thermalBoundary: LiquidMotionThermalBoundary = {
    ...DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
  };
  private paused = false;
  private pendingSingleStep = false;
  private readonly requestedRateMonitor = new RequestedRateMonitor();
  private cycleParameters: LiquidMotionCycleParameters = {
    ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
  };
  private bottomFilmPinnedCoreCells = LOW_BOTTOM_FILM_PINNED_CORE_CELLS;
  private mobilityBase = DEFAULT_PHASE_FIELD_MOBILITY;
  private seededThermal: SeededThermalConfig = {
    ...DEFAULT_SEEDED_THERMAL_CONFIG,
  };
  /** FNV-1a over the initial temperature field (Validation/test diagnostics). */
  private initialTemperatureChecksum: number | null = null;
  /** FNV-1a over the initial phase field (Validation/test diagnostics). */
  private initialPhaseChecksum: number | null = null;
  private bottomWettingBoundary: BottomWettingBoundary = {
    ...DEFAULT_BOTTOM_WETTING_BOUNDARY,
  };
  private retimingMultiplier: RetimingMultiplier = 1;
  private instabilityReported = false;
  private lastDiagnosticSimulationStep = 0;
  private lastHealthyDiagnostics: PhaseFieldDiagnostics | null = null;
  private visualSettings: VisualSettings = { ...DEFAULT_VISUAL_SETTINGS };
  private waxMassProjectionInterval: WaxMassProjectionInterval =
    DEFAULT_WAX_MASS_PROJECTION_INTERVAL;
  private targetWaxMass = 0;
  private lastKnownPhaseMass: number | null = null;
  private stepsSinceProjection = 0;
  private projectionCount = 0;
  private lastProjectionSimulationStep: number | null = null;
  private readonly projectionLevels: ProjectionLevels;
  private temperatureTransportSettings: TemperatureTransportSettings = {
    ...DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS,
  };
  private maxBacktraceDistanceLifetime = 0;
  /** Set before an intentional destroy so the lost handler stays silent. */
  private destroyedIntentionally = false;

  private constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly adapter: GPUAdapter,
    private readonly device: GPUDevice,
    private readonly callbacks: PhaseFieldCallbacks,
    private readonly scenario: PhaseFieldScenario,
    private readonly grid: PhaseFieldGridSize,
    private readonly liquidMotionInitialization: HorizontalWaxLayerParameters,
    private readonly distributionPrecision: DistributionPrecision,
    options: PhaseFieldSolverOptions = {},
  ) {
    if (options.bottomFilmPinnedCoreCells !== undefined) {
      if (
        !Number.isInteger(options.bottomFilmPinnedCoreCells) ||
        options.bottomFilmPinnedCoreCells <= 0
      ) {
        throw new Error(
          "Bottom-film pinned core cells must be a positive integer.",
        );
      }
      this.bottomFilmPinnedCoreCells = options.bottomFilmPinnedCoreCells;
    }
    if (options.mobilityBase !== undefined) {
      if (!Number.isFinite(options.mobilityBase) || options.mobilityBase <= 0) {
        throw new Error("Base mobility must be finite and positive.");
      }
      this.mobilityBase = options.mobilityBase;
    }
    if (options.seededThermal !== undefined) {
      validateSeededThermalConfig(
        options.seededThermal,
        this.liquidMotionInitialization.initialTemperature,
      );
      this.seededThermal = { ...options.seededThermal };
    }
    this.diagnosticsProfile = options.diagnosticsProfile ?? "validation";
    this.computeInitialChecksums =
      options.computeInitialChecksums === true ||
      this.diagnosticsProfile === "validation";
    const maxStepsPerFrame =
      scenario === "liquid-motion" || scenario === "sessile-droplet"
        ? PHASE3_MAX_STEPS_PER_FRAME
        : 3;
    this.clock = new FixedStepClock({
      timestepSeconds: PHASE_FIELD_FIXED_TIMESTEP_SECONDS,
      maxStepsPerFrame,
      maxFrameDeltaSeconds: 0.1,
    });
    this.governor = new SubmissionGovernor({
      maxInFlightSubmissions: MAX_IN_FLIGHT_SUBMISSIONS,
      startupStepBudget: Math.min(STARTUP_STEP_BUDGET, maxStepsPerFrame),
      maxStepsPerFrame,
      interactiveGpuBudgetMilliseconds:
        options.interactiveGpuBudgetMilliseconds !== undefined
          ? options.interactiveGpuBudgetMilliseconds
          : INTERACTIVE_GPU_BUDGET_MILLISECONDS,
      initialRenderOnlyFrames: INITIAL_RENDER_ONLY_FRAMES,
      growMultiplier: GOVERNOR_GROW_MULTIPLIER,
    });
    this.projectionLevels = computeProjectionLevels(this.grid);
    const context = canvas.getContext("webgpu");
    if (!context) throw new Error("Could not create a WebGPU canvas context.");
    this.context = context;
    const format = navigator.gpu.getPreferredCanvasFormat();
    context.configure({ device, format, alphaMode: "opaque" });

    const fieldBytes = grid.width * grid.height * 4;
    const createField = (label: string): GPUBuffer =>
      device.createBuffer({
        label,
        size: fieldBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    this.phaseBuffers = [createField("Phase A"), createField("Phase B")];
    this.phaseCompensationBuffer = createField("Phase update compensation");
    this.projectionPartialBuffer = device.createBuffer({
      label: "Wax mass projection partial sums",
      size: this.projectionLevels.totalEntries * 28,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.projectionDiagnosticsBuffer = device.createBuffer({
      label: "Wax mass projection diagnostics",
      size: PROJECTION_DIAGNOSTIC_BYTES,
      usage:
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_SRC |
        GPUBufferUsage.COPY_DST,
    });
    this.projectionUniformBuffer = device.createBuffer({
      label: "Wax mass projection uniforms",
      size: PROJECTION_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.projectionReduceUniformBuffers = [];
    for (
      let level = 0;
      level < this.projectionLevels.levelSizes.length - 1;
      level += 1
    ) {
      this.projectionReduceUniformBuffers.push(
        device.createBuffer({
          label: `Wax mass projection reduce uniforms ${level}`,
          size: PROJECTION_REDUCE_UNIFORM_BYTES,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
      );
    }
    for (
      let level = 0;
      level < this.projectionLevels.levelSizes.length - 1;
      level += 1
    ) {
      const uniformBuffer = this.projectionReduceUniformBuffers[level];
      if (!uniformBuffer) {
        throw new Error("Missing projection reduce uniform buffer.");
      }
      device.queue.writeBuffer(
        uniformBuffer,
        0,
        this.createProjectionUniformData(
          0,
          0,
          this.projectionLevels.offsets[level] ?? 0,
          this.projectionLevels.levelSizes[level] ?? 0,
          this.projectionLevels.offsets[level + 1] ?? 0,
        ),
      );
    }
    this.temperatureBuffers = [
      createField("Phase 2 temperature A"),
      createField("Phase 2 temperature B"),
    ];
    const distributionBytesPerValue = distributionStorageWgsl(
      this.distributionPrecision,
    ).bytesPerValue;
    const createDistributions = (label: string): GPUBuffer =>
      device.createBuffer({
        label,
        size: grid.width * grid.height * 9 * distributionBytesPerValue,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
    this.distributionBuffers = [
      createDistributions("Phase 2 D2Q9 current"),
      createDistributions("Phase 2 D2Q9 post-collision"),
    ];
    this.phaseUniformBuffer = device.createBuffer({
      label: "Phase-field uniforms",
      size: PHASE_FIELD_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.flowUniformBuffer = device.createBuffer({
      label: "Phase 2 flow uniforms",
      size: FLOW_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.materialUniformBuffer = device.createBuffer({
      label: "Phase 2 material uniforms",
      size: MATERIAL_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.renderUniformBuffer = device.createBuffer({
      label: "Phase-field render uniforms",
      size: RENDER_UNIFORM_BYTES,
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
    if (this.diagnosticsProfile === "validation") {
      this.rowDiagnosticBuffer = device.createBuffer({
        label: "Phase-field compact row diagnostics",
        size: grid.height * ROW_DIAGNOSTIC_BYTES,
        usage:
          GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_SRC |
          GPUBufferUsage.COPY_DST,
      });
    } else {
      this.rowDiagnosticBuffer = null;
    }
    this.temperatureInteractionUniformBuffer = device.createBuffer({
      label: "Temperature interaction uniforms",
      size: TEMPERATURE_INTERACTION_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.temperatureCflUniformBuffer = device.createBuffer({
      label: "Temperature transport uniforms",
      size: TEMPERATURE_CFL_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    if (this.diagnosticsProfile === "validation") {
      this.temperatureCflStatisticsBuffer = device.createBuffer({
        label: "Temperature advection CFL compact statistics",
        size: CFL_STATISTICS_BYTES,
        usage:
          GPUBufferUsage.STORAGE |
          GPUBufferUsage.COPY_SRC |
          GPUBufferUsage.COPY_DST,
      });
    } else {
      this.temperatureCflStatisticsBuffer = null;
    }

    this.updatePipeline = device.createComputePipeline({
      label: "Conservative Allen-Cahn update",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: phaseFieldUpdateShader(this.distributionPrecision),
        }),
      },
    });
    this.projectionPartialPipeline = device.createComputePipeline({
      label: "Wax mass projection partial reduction",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: waxMassProjectionPartialShader,
        }),
      },
    });
    this.projectionReducePipeline = device.createComputePipeline({
      label: "Wax mass projection hierarchical reduction",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: waxMassProjectionReduceShader,
        }),
      },
    });
    this.projectionCorrectionPipeline = device.createComputePipeline({
      label: "Wax mass projection interface correction",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: waxMassProjectionCorrectionShader,
        }),
      },
    });
    if (this.diagnosticsProfile === "validation") {
      this.temperatureCflPipeline = device.createComputePipeline({
        label: "Temperature CFL observation prepass",
        layout: "auto",
        compute: {
          module: device.createShaderModule({
            code: temperatureAdvectionCflPrepassShader(
              this.distributionPrecision,
            ),
          }),
        },
      });
    } else {
      this.temperatureCflPipeline = null;
    }
    const temperatureBindGroupLayout = device.createBindGroupLayout({
      label: "Temperature transport bind group layout",
      entries: [
        {
          binding: 0,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "read-only-storage" },
        },
        {
          binding: 1,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "storage" },
        },
        {
          binding: 2,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "read-only-storage" },
        },
        {
          binding: 3,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
        {
          binding: 4,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "read-only-storage" },
        },
        {
          binding: 5,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
        {
          binding: 6,
          visibility: GPUShaderStage.COMPUTE,
          buffer: { type: "uniform" },
        },
      ],
    });
    const temperaturePipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [temperatureBindGroupLayout],
    });
    this.temperaturePipeline = device.createComputePipeline({
      label: "Phase 2 temperature transport",
      layout: temperaturePipelineLayout,
      compute: {
        module: device.createShaderModule({
          code: phaseTemperatureTransportShader(this.distributionPrecision),
        }),
      },
    });
    this.semiLagrangianTemperaturePipeline = device.createComputePipeline({
      label: "Semi-Lagrangian temperature transport",
      layout: temperaturePipelineLayout,
      compute: {
        module: device.createShaderModule({
          code: phaseSemiLagrangianTemperatureShader(
            this.distributionPrecision,
          ),
        }),
      },
    });
    this.collisionPipeline = device.createComputePipeline({
      label: "Phase 2 D2Q9 collision",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: phaseDependentCollisionShader(this.distributionPrecision),
        }),
      },
    });
    this.streamingPipeline = device.createComputePipeline({
      label: "Phase 2 D2Q9 streaming",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: streamingShader(this.distributionPrecision),
        }),
      },
    });
    if (this.diagnosticsProfile === "validation") {
      this.diagnosticsPipeline = device.createComputePipeline({
        label: "Phase-field diagnostics",
        layout: "auto",
        compute: {
          module: device.createShaderModule({
            code: phaseFieldDiagnosticsShader(this.distributionPrecision),
          }),
        },
      });
      this.operationalDiagnosticsPipeline = null;
    } else {
      this.diagnosticsPipeline = null;
      this.operationalDiagnosticsPipeline = device.createComputePipeline({
        label: "Phase-field operational diagnostics",
        layout: "auto",
        compute: {
          module: device.createShaderModule({
            code: phaseFieldOperationalDiagnosticsShader(
              this.distributionPrecision,
            ),
          }),
        },
      });
    }
    this.temperatureInteractionPipeline = device.createComputePipeline({
      label: "Temperature pointer interaction",
      layout: "auto",
      compute: {
        module: device.createShaderModule({
          code: temperatureInteractionShader,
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
          { binding: 3, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 4, resource: { buffer: this.phaseCompensationBuffer } },
        ],
      });
    this.projectionPartialBindGroups = [
      device.createBindGroup({
        layout: this.projectionPartialPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.phaseBuffers[0] } },
          { binding: 1, resource: { buffer: this.projectionUniformBuffer } },
          { binding: 2, resource: { buffer: this.projectionPartialBuffer } },
        ],
      }),
      device.createBindGroup({
        layout: this.projectionPartialPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.phaseBuffers[1] } },
          { binding: 1, resource: { buffer: this.projectionUniformBuffer } },
          { binding: 2, resource: { buffer: this.projectionPartialBuffer } },
        ],
      }),
    ];
    this.projectionReduceBindGroups = this.projectionReduceUniformBuffers.map(
      (uniformBuffer) =>
        device.createBindGroup({
          layout: this.projectionReducePipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: this.projectionPartialBuffer } },
            { binding: 1, resource: { buffer: uniformBuffer } },
          ],
        }),
    );
    this.projectionCorrectionBindGroups = [
      device.createBindGroup({
        layout: this.projectionCorrectionPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.phaseBuffers[0] } },
          { binding: 1, resource: { buffer: this.phaseCompensationBuffer } },
          { binding: 2, resource: { buffer: this.projectionUniformBuffer } },
          { binding: 3, resource: { buffer: this.projectionPartialBuffer } },
          {
            binding: 4,
            resource: { buffer: this.projectionDiagnosticsBuffer },
          },
        ],
      }),
      device.createBindGroup({
        layout: this.projectionCorrectionPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.phaseBuffers[1] } },
          { binding: 1, resource: { buffer: this.phaseCompensationBuffer } },
          { binding: 2, resource: { buffer: this.projectionUniformBuffer } },
          { binding: 3, resource: { buffer: this.projectionPartialBuffer } },
          {
            binding: 4,
            resource: { buffer: this.projectionDiagnosticsBuffer },
          },
        ],
      }),
    ];
    const diagnosticGroup = (
      phaseSource: 0 | 1,
      temperatureSource: 0 | 1,
    ): GPUBindGroup =>
      device.createBindGroup({
        layout: this.diagnosticsPipeline!.getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: { buffer: this.phaseBuffers[phaseSource] },
          },
          { binding: 1, resource: { buffer: this.diagnosticBuffer } },
          { binding: 2, resource: { buffer: this.phaseUniformBuffer } },
          { binding: 3, resource: { buffer: this.distributionBuffers[0] } },
          {
            binding: 4,
            resource: { buffer: this.temperatureBuffers[temperatureSource] },
          },
          { binding: 5, resource: { buffer: this.rowDiagnosticBuffer! } },
        ],
      });
    const operationalDiagnosticGroup = (
      phaseSource: 0 | 1,
      temperatureSource: 0 | 1,
    ): GPUBindGroup =>
      device.createBindGroup({
        layout: this.operationalDiagnosticsPipeline!.getBindGroupLayout(0),
        entries: [
          {
            binding: 0,
            resource: { buffer: this.phaseBuffers[phaseSource] },
          },
          { binding: 1, resource: { buffer: this.diagnosticBuffer } },
          { binding: 2, resource: { buffer: this.phaseUniformBuffer } },
          { binding: 3, resource: { buffer: this.distributionBuffers[0] } },
          {
            binding: 4,
            resource: { buffer: this.temperatureBuffers[temperatureSource] },
          },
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
    const temperatureGroup = (source: 0 | 1, phase: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: temperatureBindGroupLayout,
        entries: [
          { binding: 0, resource: { buffer: this.temperatureBuffers[source] } },
          {
            binding: 1,
            resource: { buffer: this.temperatureBuffers[source === 0 ? 1 : 0] },
          },
          { binding: 2, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 3, resource: { buffer: this.flowUniformBuffer } },
          { binding: 4, resource: { buffer: this.phaseBuffers[phase] } },
          { binding: 5, resource: { buffer: this.materialUniformBuffer } },
          {
            binding: 6,
            resource: { buffer: this.temperatureCflUniformBuffer },
          },
        ],
      });
    const temperatureCflGroup = (
      temperature: 0 | 1,
      phase: 0 | 1,
    ): GPUBindGroup =>
      device.createBindGroup({
        layout: this.temperatureCflPipeline!.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 1, resource: { buffer: this.phaseBuffers[phase] } },
          { binding: 2, resource: { buffer: this.flowUniformBuffer } },
          { binding: 3, resource: { buffer: this.materialUniformBuffer } },
          {
            binding: 4,
            resource: { buffer: this.temperatureCflUniformBuffer },
          },
          {
            binding: 5,
            resource: { buffer: this.temperatureCflStatisticsBuffer! },
          },
          {
            binding: 6,
            resource: { buffer: this.temperatureBuffers[temperature] },
          },
        ],
      });
    const collisionGroup = (temperature: 0 | 1, phase: 0 | 1): GPUBindGroup =>
      device.createBindGroup({
        layout: this.collisionPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.distributionBuffers[0] } },
          { binding: 1, resource: { buffer: this.distributionBuffers[1] } },
          {
            binding: 2,
            resource: { buffer: this.temperatureBuffers[temperature] },
          },
          { binding: 3, resource: { buffer: this.flowUniformBuffer } },
          { binding: 4, resource: { buffer: this.phaseBuffers[phase] } },
          { binding: 5, resource: { buffer: this.materialUniformBuffer } },
        ],
      });
    this.temperatureBindGroups = [
      [temperatureGroup(0, 0), temperatureGroup(0, 1)],
      [temperatureGroup(1, 0), temperatureGroup(1, 1)],
    ];
    this.temperatureCflBindGroups =
      this.diagnosticsProfile === "validation"
        ? [
            [temperatureCflGroup(0, 0), temperatureCflGroup(0, 1)],
            [temperatureCflGroup(1, 0), temperatureCflGroup(1, 1)],
          ]
        : null;
    this.collisionBindGroups = [
      [collisionGroup(0, 0), collisionGroup(0, 1)],
      [collisionGroup(1, 0), collisionGroup(1, 1)],
    ];
    this.streamingBindGroup = device.createBindGroup({
      layout: this.streamingPipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: { buffer: this.distributionBuffers[1] } },
        { binding: 1, resource: { buffer: this.distributionBuffers[0] } },
        { binding: 2, resource: { buffer: this.flowUniformBuffer } },
      ],
    });
    this.diagnosticBindGroups =
      this.diagnosticsProfile === "validation"
        ? [
            [diagnosticGroup(0, 0), diagnosticGroup(0, 1)],
            [diagnosticGroup(1, 0), diagnosticGroup(1, 1)],
          ]
        : null;
    this.operationalDiagnosticBindGroups =
      this.diagnosticsProfile === "product"
        ? [
            [
              operationalDiagnosticGroup(0, 0),
              operationalDiagnosticGroup(0, 1),
            ],
            [
              operationalDiagnosticGroup(1, 0),
              operationalDiagnosticGroup(1, 1),
            ],
          ]
        : null;
    this.renderBindGroups = [renderGroup(0), renderGroup(1)];
    this.temperatureInteractionBindGroups = this.temperatureBuffers.map(
      (buffer) =>
        device.createBindGroup({
          layout: this.temperatureInteractionPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer } },
            {
              binding: 1,
              resource: { buffer: this.temperatureInteractionUniformBuffer },
            },
          ],
        }),
    ) as [GPUBindGroup, GPUBindGroup];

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
    scenario: PhaseFieldScenario = "droplet-relaxation",
    grid: PhaseFieldGridSize = {
      width: PHASE_FIELD_WIDTH,
      height: PHASE_FIELD_HEIGHT,
    },
    liquidMotionInitialization: HorizontalWaxLayerParameters = DEFAULT_HORIZONTAL_WAX_LAYER,
    distributionPrecision: DistributionPrecision = "f32",
    options: PhaseFieldSolverOptions = {},
  ): Promise<PhaseFieldSolver> {
    validateGridSize(grid);
    validateHorizontalWaxLayerParameters(liquidMotionInitialization);
    const adapter = await navigator.gpu.requestAdapter({
      powerPreference: "high-performance",
    });
    if (!adapter) throw new Error("No compatible WebGPU adapter was found.");
    const supportsShaderF16 = adapter.features.has("shader-f16");
    const effectivePrecision: DistributionPrecision =
      distributionPrecision === "f16" && supportsShaderF16 ? "f16" : "f32";
    const requiredFeatures: GPUFeatureName[] = [];
    if (adapter.features.has("timestamp-query")) {
      requiredFeatures.push("timestamp-query");
    }
    if (effectivePrecision === "f16") {
      requiredFeatures.push("shader-f16");
    }
    const device = await adapter.requestDevice({ requiredFeatures });
    device.pushErrorScope("validation");
    const solver = new PhaseFieldSolver(
      canvas,
      adapter,
      device,
      callbacks,
      scenario,
      grid,
      liquidMotionInitialization,
      effectivePrecision,
      options,
    );
    const error = await device.popErrorScope();
    if (error) {
      solver.destroy();
      throw new Error(`WebGPU validation failed: ${error.message}`);
    }
    device.lost.then((info) => {
      solver.stop();
      if (!solver.destroyedIntentionally) {
        callbacks.onDeviceLost(info.message || info.reason);
      }
    });
    solver.initialize();
    return solver;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.resizeCanvas();
    this.metricsStartedAt = performance.now();
    this.clock.reset(this.metricsStartedAt);
    this.governor.reset();
    this.clock.setMaxStepsPerFrame(this.governor.stepBudget);
    this.animationFrame = requestAnimationFrame(this.frame);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.animationFrame);
    this.animationFrame = 0;
  }

  resetState(): void {
    this.stateGeneration += 1;
    this.phaseSourceIndex = 0;
    this.temperatureSourceIndex = 0;
    this.simulationStep = 0;
    this.framesSinceMetrics = 0;
    this.stepsSinceMetrics = 0;
    this.gpuStepMilliseconds = null;
    this.queueCompletionStepMilliseconds = null;
    // Re-arm the startup render-only phase and the startup step budget so the
    // new state never begins with a batch sized from the previous pass
    // composition (e.g. a different retiming/substeps configuration).
    this.governor.reset();
    this.lastSubmittedBatchSize = 0;
    this.initialPhaseMass = 0;
    this.initialPhaseCenterX = 0;
    this.initialPhaseCenterY = 0;
    this.maxBacktraceDistanceLifetime = 0;
    this.pendingSingleStep = false;
    this.instabilityReported = nextInstabilityLatch({
      reported: this.instabilityReported,
      action: "reset",
      profile: this.diagnosticsProfile,
    });
    this.lastDiagnosticSimulationStep =
      this.retimingMultiplier >= 2 ? -RETIMED_DIAGNOSTIC_STEP_INTERVAL : 0;
    this.lastHealthyDiagnostics = null;
    this.initialize();
    this.metricsStartedAt = performance.now();
    this.clock.reset(this.metricsStartedAt);
    this.requestedRateMonitor.reset();
  }

  setThermalBoundary(update: Partial<LiquidMotionThermalBoundary>): void {
    const next = { ...this.thermalBoundary, ...update };
    validateLiquidMotionThermalBoundary(next);
    this.thermalBoundary = next;
    this.writeFlowUniforms();
  }

  setCycleParameters(
    update: Partial<LiquidMotionCycleParameters>,
    options?: { validateBounds?: boolean },
  ): void {
    const next = { ...this.cycleParameters, ...update };
    if (options?.validateBounds === false) {
      validateDerivedLiquidMotionCycleParameters(next);
    } else {
      validateLiquidMotionCycleParameters(next);
    }
    this.cycleParameters = next;
    this.writeFlowUniforms();
    this.writeMaterialUniforms();
  }

  setMobilityBase(mobility: number): void {
    if (!Number.isFinite(mobility) || mobility <= 0) {
      throw new Error("Base mobility must be finite and positive.");
    }
    this.mobilityBase = mobility;
    this.writePhaseUniforms();
  }

  getMobilityBase(): number {
    return this.mobilityBase;
  }

  setBottomFilmPinnedCoreCells(cells: number): void {
    if (!Number.isInteger(cells) || cells <= 0) {
      throw new Error(
        "Bottom-film pinned core cells must be a positive integer.",
      );
    }
    this.bottomFilmPinnedCoreCells = cells;
    this.writeProjectionUniforms();
    this.writePhaseUniforms();
  }

  /** Raw configured pinned-core cell count, independent of the active model. */
  getConfiguredBottomFilmPinnedCoreCells(): number {
    return this.bottomFilmPinnedCoreCells;
  }

  setBottomContactAngle(contactAngleDegrees: number): void {
    const next = { ...this.bottomWettingBoundary, contactAngleDegrees };
    validateBottomWettingBoundary(next);
    this.bottomWettingBoundary = next;
    this.writePhaseUniforms();
    this.writeMaterialUniforms();
  }

  setBottomWettingModel(model: BottomWettingModel): void {
    const previousModel = this.bottomWettingBoundary.model;
    const next = { ...this.bottomWettingBoundary, model };
    validateBottomWettingBoundary(next);
    this.bottomWettingBoundary = next;
    if (
      this.scenario === "liquid-motion" &&
      usesPeriodicMassProjection(model) &&
      !usesPeriodicMassProjection(previousModel)
    ) {
      this.targetWaxMass = this.lastKnownPhaseMass ?? this.initialPhaseMass;
    }
    this.stepsSinceProjection = 0;
    this.writePhaseUniforms();
    this.writeMaterialUniforms();
    this.writeProjectionUniforms();
  }

  getBottomWettingModel(): BottomWettingModel {
    return this.bottomWettingBoundary.model;
  }

  /** Currently committed bottom contact angle in degrees. */
  getBottomContactAngle(): number {
    return this.bottomWettingBoundary.contactAngleDegrees;
  }

  /** Currently committed cycle parameters (base or Very Low derived). */
  getCycleParameters(): LiquidMotionCycleParameters {
    return { ...this.cycleParameters };
  }

  setWaxMassProjectionInterval(interval: WaxMassProjectionInterval): void {
    validateWaxMassProjectionInterval(interval);
    this.waxMassProjectionInterval = interval;
    this.stepsSinceProjection = 0;
    this.writeProjectionUniforms();
  }

  getWaxMassProjectionInterval(): WaxMassProjectionInterval {
    return this.waxMassProjectionInterval;
  }

  setTimeScale(timeScale: number): void {
    this.clock.setTimeScale(timeScale, performance.now());
    this.requestedRateMonitor.reset();
  }

  /**
   * Changes the deterministic initial-temperature asymmetry. Takes effect on
   * the next `resetState()` (which re-runs initialization); it never mutates a
   * running field directly.
   */
  setSeededThermal(config: SeededThermalConfig): void {
    // Validate before replacing: a rejected config must leave the current
    // committed configuration untouched (atomic setter).
    validateSeededThermalConfig(
      config,
      this.liquidMotionInitialization.initialTemperature,
    );
    this.seededThermal = { ...config };
  }

  /**
   * Changes the per-frame GPU responsiveness budget at runtime. `null`
   * selects maximum throughput. Ephemeral execution pacing only; it never
   * changes the fixed timestep, recipe physics, retiming, or quality tier.
   */
  setInteractiveGpuBudgetMilliseconds(milliseconds: number | null): void {
    this.governor.setInteractiveGpuBudgetMilliseconds(milliseconds);
  }

  setTemperatureTransportSettings(
    update: Readonly<TemperatureTransportSettings>,
  ): void {
    validateTemperatureTransportSettings(update);
    this.temperatureTransportSettings = { ...update };
    this.writeTemperatureCflUniforms();
    if (this.temperatureCflStatisticsBuffer !== null) {
      this.device.queue.writeBuffer(
        this.temperatureCflStatisticsBuffer,
        0,
        new Uint32Array(CFL_STATISTICS_BYTES / 4),
      );
    }
  }

  getTemperatureTransportSettings(): TemperatureTransportSettings {
    return { ...this.temperatureTransportSettings };
  }

  getEffectiveTemperatureSubsteps(): ManualTemperatureSubsteps {
    if (
      this.temperatureTransportSettings.scheme === "semi-lagrangian" &&
      this.temperatureTransportSettings.substepsMode === "auto"
    ) {
      return semiLagrangianAutoSubsteps({
        maximumDiffusivity: this.getMaximumDerivedDiffusivity(),
        target: this.temperatureTransportSettings.cflTarget,
      });
    }
    return effectiveTemperatureSubsteps(
      this.temperatureTransportSettings.substepsMode,
      this.temperatureTransportSettings.manualSubsteps,
      this.retimingMultiplier,
    );
  }

  private getMaximumDerivedDiffusivity(): number {
    const retimed = this.getRetimedParameters();
    return Math.max(
      retimed.carrierThermalDiffusivity,
      retimed.waxThermalDiffusivity,
    );
  }

  getSemiLagrangianManualDiffusionExceedsTarget(): boolean {
    return semiLagrangianManualDiffusionExceedsTarget({
      maximumDiffusivity: this.getMaximumDerivedDiffusivity(),
      target: this.temperatureTransportSettings.cflTarget,
      substeps: this.temperatureTransportSettings.manualSubsteps,
    });
  }

  private getTemperatureTransportPipeline(): GPUComputePipeline {
    return this.temperatureTransportSettings.scheme === "semi-lagrangian"
      ? this.semiLagrangianTemperaturePipeline
      : this.temperaturePipeline;
  }

  getTemperatureTransportScheme(): TemperatureTransportScheme {
    return this.temperatureTransportSettings.scheme;
  }

  getDistributionPrecision(): DistributionPrecision {
    return this.distributionPrecision;
  }

  getRetimingMultiplier(): RetimingMultiplier {
    return this.retimingMultiplier;
  }

  getBasePassesPerStep(): number {
    return computeBasePassesPerStep({
      temperatureSubsteps: this.getEffectiveTemperatureSubsteps(),
      dispatchThermalCflPrepass: shouldDispatchThermalCflPrepass({
        diagnosticsProfile: this.diagnosticsProfile,
        diagnosticsEnabled:
          this.temperatureTransportSettings.diagnosticsEnabled,
      }),
    });
  }

  getProjectionEnabled(): boolean {
    return (
      this.usesMassProjection() &&
      isWaxMassProjectionEnabled(this.waxMassProjectionInterval)
    );
  }

  getProjectionReductionDispatchesPerProjection(): number {
    return this.projectionLevels.levelSizes.length;
  }

  getAverageAdditionalDispatchesPerStep(): number {
    if (!this.getProjectionEnabled()) return 0;
    const interval = waxMassProjectionStepCount(this.waxMassProjectionInterval);
    if (interval === null || interval <= 0) return 0;
    return (
      (this.getProjectionReductionDispatchesPerProjection() + 1) / interval
    );
  }

  getPassesPerStep(): number {
    return this.getBasePassesPerStep();
  }

  getAveragePassesPerStep(): number {
    return (
      this.getBasePassesPerStep() + this.getAverageAdditionalDispatchesPerStep()
    );
  }

  getPhase3Recipe(): Phase3Recipe {
    return {
      version: 9,
      bottomWettingModel: this.bottomWettingBoundary.model,
      thermalCflDiagnosticsEnabled:
        this.temperatureTransportSettings.diagnosticsEnabled,
      thermalCflTarget: this.temperatureTransportSettings.cflTarget,
      temperatureSubstepsMode: this.temperatureTransportSettings.substepsMode,
      manualTemperatureSubsteps:
        this.temperatureTransportSettings.manualSubsteps,
      temperatureTransportScheme: this.temperatureTransportSettings.scheme,
      waxMassProjectionInterval: this.waxMassProjectionInterval,
      qualityTier: "low",
      veryLowPreset: null,
      veryLowInterfaceWidthCells: null,
      bottomFilmPinnedCoreCells: this.getConfiguredBottomFilmPinnedCoreCells(),
      bottomFilmTransitionCells: null,
    };
  }

  applyPhase3Recipe(recipe: Readonly<Phase3Recipe>): void {
    this.setBottomWettingModel(recipe.bottomWettingModel);
    this.setWaxMassProjectionInterval(recipe.waxMassProjectionInterval);
    this.setTemperatureTransportSettings(
      temperatureTransportSettingsFromRecipe(recipe),
    );
    if (recipe.qualityTier === "low") {
      this.setBottomFilmPinnedCoreCells(recipe.bottomFilmPinnedCoreCells);
    }
  }

  applyParameterRetimingAndReset(multiplier: number): RetimedParameters {
    validateRetimingMultiplier(multiplier);
    const derived = deriveRetimedParameters(
      this.getRetimingBaseParameters(),
      multiplier,
    );
    this.retimingMultiplier = multiplier;
    this.writeTemperatureCflUniforms();
    this.resetState();
    return derived;
  }

  getRetimedParameters(): RetimedParameters {
    return deriveRetimedParameters(
      this.getRetimingBaseParameters(),
      this.retimingMultiplier,
    );
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (!paused) {
      this.pendingSingleStep = false;
      // Re-arm non-finite detection on an explicit resume so a subsequent
      // non-finite sample can auto-pause again (Validation investigation
      // flow). Product never resumes from a fatal instability, so this keeps
      // the Product latch intact by construction.
      this.instabilityReported = nextInstabilityLatch({
        reported: this.instabilityReported,
        action: "resume",
        profile: this.diagnosticsProfile,
      });
    }
    this.clock.setPaused(paused, performance.now());
    this.requestedRateMonitor.reset();
  }

  stepOnce(): void {
    if (this.paused) this.pendingSingleStep = true;
  }

  applyTemperatureTool(
    normalizedX: number,
    normalizedY: number,
    tool: "heat" | "cool",
  ): void {
    if (
      !Number.isFinite(normalizedX) ||
      normalizedX < 0 ||
      normalizedX > 1 ||
      !Number.isFinite(normalizedY) ||
      normalizedY < 0 ||
      normalizedY > 1
    ) {
      throw new Error("Temperature tool position must be normalized.");
    }
    const data = new ArrayBuffer(32);
    const view = new DataView(data);
    view.setUint32(0, this.grid.width, true);
    view.setUint32(4, this.grid.height, true);
    view.setFloat32(8, normalizedX, true);
    view.setFloat32(12, normalizedY, true);
    view.setFloat32(16, 0.06, true);
    view.setFloat32(20, tool === "heat" ? 1 : 0, true);
    this.device.queue.writeBuffer(
      this.temperatureInteractionUniformBuffer,
      0,
      data,
    );
    const encoder = this.device.createCommandEncoder({
      label: `Pointer ${tool} interaction`,
    });
    const pass = encoder.beginComputePass();
    pass.setPipeline(this.temperatureInteractionPipeline);
    for (const bindGroup of this.temperatureInteractionBindGroups) {
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(
        Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
        Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
      );
    }
    pass.end();
    this.device.queue.submit([encoder.finish()]);
  }

  private initialize(): void {
    const phase =
      this.scenario === "liquid-motion"
        ? createHorizontalWaxLayer(
            this.grid.width,
            this.grid.height,
            this.liquidMotionInitialization,
          ).phase
        : new Float32Array(this.grid.width * this.grid.height);
    const scaleX = this.grid.width / PHASE_FIELD_WIDTH;
    const scaleY = this.grid.height / PHASE_FIELD_HEIGHT;
    const radiusScale = Math.min(scaleX, scaleY);
    let phaseMomentX = 0;
    let phaseMomentY = 0;
    for (let y = 0; y < this.grid.height; y += 1) {
      for (let x = 0; x < this.grid.width; x += 1) {
        if (this.scenario === "liquid-motion") {
          const value = phase[y * this.grid.width + x] ?? 0;
          this.initialPhaseMass += value;
          phaseMomentX += value * x;
          phaseMomentY += value * y;
          continue;
        }
        const centerX = (this.scenario === "wall-no-flux" ? 26 : 128) * scaleX;
        const centerY =
          this.scenario === "sessile-droplet"
            ? this.grid.height - 1
            : this.scenario === "controlled-rise" ||
                this.scenario === "controlled-fall"
              ? 300 * scaleY
              : 256 * scaleY;
        const dx = x - centerX;
        const dy = y - centerY;
        const angle = Math.atan2(dy, dx);
        const radius =
          this.scenario === "wall-no-flux"
            ? 42 * radiusScale
            : 76 * radiusScale * (1 + 0.12 * Math.cos(3 * angle));
        const baseRadius =
          this.scenario === "laplace-droplet" ||
          this.scenario === "sessile-droplet" ||
          this.scenario === "controlled-rise" ||
          this.scenario === "controlled-fall"
            ? 60 * radiusScale
            : radius;
        const signedDistance = baseRadius - Math.hypot(dx, dy);
        let value =
          this.scenario === "uniform-rest"
            ? 0.37
            : 0.5 * (1 + Math.tanh((2 * signedDistance) / 6));
        if (this.scenario === "coalescence") {
          const leftDistance =
            46 * radiusScale - Math.hypot(x - 82 * scaleX, y - 256 * scaleY);
          const rightDistance =
            46 * radiusScale - Math.hypot(x - 174 * scaleX, y - 256 * scaleY);
          value = Math.max(
            0.5 * (1 + Math.tanh((2 * leftDistance) / 6)),
            0.5 * (1 + Math.tanh((2 * rightDistance) / 6)),
          );
        }
        phase[y * this.grid.width + x] = value;
        this.initialPhaseMass += value;
        phaseMomentX += value * x;
        phaseMomentY += value * y;
      }
    }
    this.initialPhaseCenterX = phaseMomentX / this.initialPhaseMass;
    this.initialPhaseCenterY = phaseMomentY / this.initialPhaseMass;
    for (const buffer of this.phaseBuffers)
      this.device.queue.writeBuffer(buffer, 0, phase);
    this.device.queue.writeBuffer(
      this.phaseCompensationBuffer,
      0,
      new Float32Array(phase.length),
    );
    this.device.queue.writeBuffer(
      this.projectionPartialBuffer,
      0,
      new Uint32Array(this.projectionLevels.totalEntries * 7),
    );
    this.device.queue.writeBuffer(
      this.projectionDiagnosticsBuffer,
      0,
      new Uint32Array(PROJECTION_DIAGNOSTIC_BYTES / 4),
    );
    this.targetWaxMass = this.initialPhaseMass;
    this.lastKnownPhaseMass = null;
    this.stepsSinceProjection = 0;
    this.projectionCount = 0;
    this.lastProjectionSimulationStep = null;
    this.writeProjectionUniforms();

    const controlledVelocityX =
      this.scenario === "controlled-advection" ? 0.08 : 0;
    const distributions = createEquilibriumDistributions(
      phase.length,
      controlledVelocityX,
      0,
    );
    const distributionWrite = encodeDistributionStorage(
      distributions,
      this.distributionPrecision,
    );
    for (const buffer of this.distributionBuffers) {
      this.device.queue.writeBuffer(buffer, 0, distributionWrite);
    }
    const seededTemperature =
      this.scenario === "liquid-motion" &&
      this.seededThermal.mode === "seeded-thermal"
        ? createSeededThermalTemperature(
            this.grid.width,
            this.grid.height,
            this.liquidMotionInitialization.initialTemperature,
            this.seededThermal,
          )
        : null;
    const temperature = new Float32Array(phase.length);
    for (let y = 0; y < this.grid.height; y += 1) {
      const vertical = y / (this.grid.height - 1);
      for (let x = 0; x < this.grid.width; x += 1) {
        const cell = y * this.grid.width + x;
        temperature[cell] =
          this.scenario === "controlled-rise"
            ? 0.5 + 0.25 * (phase[cell] ?? 0)
            : this.scenario === "controlled-fall"
              ? 0.5 - 0.1 * (phase[cell] ?? 0)
              : this.scenario === "liquid-motion"
                ? (seededTemperature?.[cell] ??
                  this.liquidMotionInitialization.initialTemperature)
                : this.scenario === "thermal-flow-advection"
                  ? Math.min(
                      1,
                      Math.max(
                        0,
                        vertical +
                          0.06 *
                            Math.sin((2 * Math.PI * x) / this.grid.width) *
                            Math.sin(Math.PI * vertical),
                      ),
                    )
                  : 0.5;
      }
    }
    for (const buffer of this.temperatureBuffers) {
      this.device.queue.writeBuffer(buffer, 0, temperature);
    }
    if (this.computeInitialChecksums) {
      // FNV-1a over the f32 bytes: a cheap deterministic fingerprint of the
      // initial temperature field for Validation/tests. Test-only diagnostics.
      let checksum = 0x811c9dc5;
      const temperatureBytes = new Uint8Array(temperature.buffer);
      for (const byte of temperatureBytes) {
        checksum ^= byte;
        checksum = Math.imul(checksum, 0x01000193);
      }
      this.initialTemperatureChecksum = checksum >>> 0;

      let phaseChecksum = 0x811c9dc5;
      const phaseBytes = new Uint8Array(phase.buffer);
      for (const byte of phaseBytes) {
        phaseChecksum ^= byte;
        phaseChecksum = Math.imul(phaseChecksum, 0x01000193);
      }
      this.initialPhaseChecksum = phaseChecksum >>> 0;
    } else {
      this.initialTemperatureChecksum = null;
      this.initialPhaseChecksum = null;
    }
    if (this.temperatureCflStatisticsBuffer !== null) {
      this.device.queue.writeBuffer(
        this.temperatureCflStatisticsBuffer,
        0,
        new Uint32Array(CFL_STATISTICS_BYTES / 4),
      );
    }
    this.writeTemperatureCflUniforms();
    this.writePhaseUniforms();
    this.writeFlowUniforms();
    this.writeMaterialUniforms();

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
      distributionPrecision: this.distributionPrecision,
      fieldMemoryBytes: this.getFieldMemory().fieldMemoryBytes,
    });
  }

  /**
   * Resident and temporary GPU buffer memory for this solver, summed from the
   * known allocation sizes (no GPU readback). The resident total is the primary
   * field-memory figure; the temporary total is the per-sample diagnostic
   * staging buffer.
   */
  getFieldMemory(): FieldMemoryAccounting {
    return computeFieldMemoryBytes({
      width: this.grid.width,
      height: this.grid.height,
      distributionBytesPerValue: distributionStorageWgsl(
        this.distributionPrecision,
      ).bytesPerValue,
      projectionTotalEntries: this.projectionLevels.totalEntries,
      projectionReduceLevelCount: this.projectionLevels.levelSizes.length - 1,
      includeDiagnosticRowAndCfl: this.diagnosticsProfile === "validation",
    });
  }

  /** Current visual settings (sRGB, as selected by the user). */
  getVisualSettings(): VisualSettings {
    return { ...this.visualSettings };
  }

  /**
   * Applies visual settings. Colors are converted from sRGB to linear RGB here
   * so the render shader works in linear space. Visual settings never mutate
   * solver state or physical/numerical coefficients.
   */
  setVisualSettings(settings: VisualSettings): void {
    this.visualSettings = normalizeVisualSettings(settings);
    this.device.queue.writeBuffer(
      this.renderUniformBuffer,
      0,
      this.renderUniformData(),
    );
  }

  /**
   * Packs grid/viewport, linear material colors, and visual knobs into the
   * render uniform buffer. Field order matches RenderUniforms in the shader:
   * grid, viewport, carrierColor, waxColor, backgroundColor, interfaceColor,
   * contourOpacity, contourWidthPx, visualEdge, temperatureTint.
   */
  private renderUniformData(): ArrayBuffer {
    const data = new ArrayBuffer(RENDER_UNIFORM_BYTES);
    const u32 = new Uint32Array(data, 0, 4);
    const f32 = new Float32Array(data);
    u32[0] = this.grid.width;
    u32[1] = this.grid.height;
    u32[2] = this.canvas.width;
    u32[3] = this.canvas.height;
    const carrier = srgbToLinear(this.visualSettings.carrierColor);
    const wax = srgbToLinear(this.visualSettings.waxColor);
    const background = srgbToLinear(this.visualSettings.backgroundColor);
    const interfaceColor = srgbToLinear(this.visualSettings.interfaceColor);
    // vec3 fields start at 16-byte offsets; index 4 = byte 16.
    f32[4] = carrier.r;
    f32[5] = carrier.g;
    f32[6] = carrier.b;
    f32[8] = wax.r;
    f32[9] = wax.g;
    f32[10] = wax.b;
    f32[12] = background.r;
    f32[13] = background.g;
    f32[14] = background.b;
    f32[16] = interfaceColor.r;
    f32[17] = interfaceColor.g;
    f32[18] = interfaceColor.b;
    f32[19] = this.visualSettings.contourOpacity;
    f32[20] = this.visualSettings.contourWidthPx;
    f32[21] = this.visualSettings.visualEdge;
    f32[22] = this.visualSettings.temperatureTint;
    return data;
  }

  /**
   * Per-step GPU time estimate: timestamp-query measurements when available,
   * otherwise the conservative queue-completion fallback.
   */
  private get estimatedGpuStepMilliseconds(): number | null {
    return this.gpuStepMilliseconds ?? this.queueCompletionStepMilliseconds;
  }

  private readonly frame = (now: number): void => {
    this.resizeCanvas();
    // Set the clock cap to the governor's current budget before advancing, so
    // the clock never over-requests or over-discards catch-up debt.
    this.clock.setMaxStepsPerFrame(this.governor.stepBudget);

    const singleStep = this.paused && this.pendingSingleStep;
    let requested = 0;
    if (this.governor.consumeStartupFrame()) {
      // Render-only startup frame: reset the clock so the startup wait is not
      // converted into catch-up debt.
      this.clock.reset(now);
    } else {
      requested = singleStep
        ? this.clock.singleStep()
        : this.clock.advance(now);
    }

    const decision = this.governor.decide(
      requested,
      this.estimatedGpuStepMilliseconds,
    );
    if (decision.submit) {
      this.simulationStep += decision.steps;
      this.encodeFrame(decision.steps);
      if (singleStep && decision.steps > 0) {
        this.pendingSingleStep = false;
      }
    }
    this.framesSinceMetrics += 1;
    this.stepsSinceMetrics += decision.steps;
    this.reportMetrics(now);
    this.animationFrame = requestAnimationFrame(this.frame);
  };

  private encodeFrame(stepCount: number): void {
    const sampleTimestamp =
      this.timestampQuerySet !== null &&
      !this.timestampReadPending &&
      stepCount > 0 &&
      (this.gpuStepMilliseconds === null || this.framesSinceMetrics % 30 === 0);
    const sampleDiagnostics = shouldSamplePhaseFieldDiagnostics({
      retimingMultiplier: this.retimingMultiplier,
      simulationStep: this.simulationStep,
      lastDiagnosticSimulationStep: this.lastDiagnosticSimulationStep,
      framesSinceMetrics: this.framesSinceMetrics,
      readPending: this.diagnosticReadPending,
    });
    if (sampleDiagnostics) {
      this.lastDiagnosticSimulationStep = this.simulationStep;
    }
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
      const frameStartStep = this.simulationStep - stepCount;
      for (let step = 0; step < stepCount; step += 1) {
        const absoluteStep = frameStartStep + step + 1;
        if (
          shouldDispatchThermalCflPrepass({
            diagnosticsProfile: this.diagnosticsProfile,
            diagnosticsEnabled:
              this.temperatureTransportSettings.diagnosticsEnabled,
          })
        ) {
          pass.setPipeline(this.temperatureCflPipeline!);
          pass.setBindGroup(
            0,
            this.temperatureCflBindGroups![this.temperatureSourceIndex][
              this.phaseSourceIndex
            ]!,
          );
          pass.dispatchWorkgroups(
            Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
            Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
          );
        }
        const temperatureSubsteps = this.getEffectiveTemperatureSubsteps();
        const initialTemperatureSource = this.temperatureSourceIndex;
        const temperaturePipeline = this.getTemperatureTransportPipeline();
        for (const temperatureSource of temperatureSubstepSourceIndices(
          initialTemperatureSource,
          temperatureSubsteps,
        )) {
          pass.setPipeline(temperaturePipeline);
          pass.setBindGroup(
            0,
            this.temperatureBindGroups[temperatureSource][
              this.phaseSourceIndex
            ],
          );
          pass.dispatchWorkgroups(
            Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
            Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
          );
        }
        this.temperatureSourceIndex = finalTemperatureBufferIndex(
          initialTemperatureSource,
          temperatureSubsteps,
        );
        pass.setPipeline(this.collisionPipeline);
        pass.setBindGroup(
          0,
          this.collisionBindGroups[this.temperatureSourceIndex][
            this.phaseSourceIndex
          ],
        );
        pass.dispatchWorkgroups(
          Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
          Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
        );
        pass.setPipeline(this.streamingPipeline);
        pass.setBindGroup(0, this.streamingBindGroup);
        pass.dispatchWorkgroups(
          Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
          Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
        );
        pass.setPipeline(this.updatePipeline);
        pass.setBindGroup(0, this.updateBindGroups[this.phaseSourceIndex]);
        pass.dispatchWorkgroups(
          Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
          Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
        );
        this.stepsSinceProjection += 1;
        const projectNow =
          this.getProjectionEnabled() &&
          projectionDueAtStep(
            this.waxMassProjectionInterval,
            this.stepsSinceProjection,
          );
        if (projectNow) {
          this.encodeWaxMassProjection(
            pass,
            this.phaseSourceIndex === 0 ? 1 : 0,
          );
          this.stepsSinceProjection = 0;
          this.projectionCount += 1;
          this.lastProjectionSimulationStep = absoluteStep;
        }
        this.phaseSourceIndex = this.phaseSourceIndex === 0 ? 1 : 0;
      }
      pass.end();
    }
    if (sampleDiagnostics) {
      const pass = encoder.beginComputePass();
      if (this.diagnosticsProfile === "product") {
        pass.setPipeline(this.operationalDiagnosticsPipeline!);
        pass.setBindGroup(
          0,
          this.operationalDiagnosticBindGroups![this.phaseSourceIndex][
            this.temperatureSourceIndex
          ]!,
        );
      } else {
        pass.setPipeline(this.diagnosticsPipeline!);
        pass.setBindGroup(
          0,
          this.diagnosticBindGroups![this.phaseSourceIndex][
            this.temperatureSourceIndex
          ]!,
        );
      }
      pass.dispatchWorkgroups(
        Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
        Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
      );
      pass.end();
    }

    const renderData = this.renderUniformData();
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
      if (this.diagnosticsProfile === "product") {
        // Product reads only the compact hard-failure scalars. Diagnostic-only
        // row data, Thermal CFL statistics, and display-only projection
        // statistics are neither copied nor mapped.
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
      } else {
        const projectionOffset =
          DIAGNOSTIC_BYTES +
          this.grid.height * ROW_DIAGNOSTIC_BYTES +
          CFL_STATISTICS_BYTES;
        const readBytes = projectionOffset + PROJECTION_DIAGNOSTIC_BYTES;
        diagnosticRead = this.device.createBuffer({
          size: readBytes,
          usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
        });
        encoder.copyBufferToBuffer(
          this.diagnosticBuffer,
          0,
          diagnosticRead,
          0,
          DIAGNOSTIC_BYTES,
        );
        encoder.copyBufferToBuffer(
          this.rowDiagnosticBuffer!,
          0,
          diagnosticRead,
          DIAGNOSTIC_BYTES,
          this.grid.height * ROW_DIAGNOSTIC_BYTES,
        );
        encoder.copyBufferToBuffer(
          this.temperatureCflStatisticsBuffer!,
          0,
          diagnosticRead,
          DIAGNOSTIC_BYTES + this.grid.height * ROW_DIAGNOSTIC_BYTES,
          CFL_STATISTICS_BYTES,
        );
        encoder.copyBufferToBuffer(
          this.projectionDiagnosticsBuffer,
          0,
          diagnosticRead,
          projectionOffset,
          PROJECTION_DIAGNOSTIC_BYTES,
        );
        encoder.clearBuffer(this.temperatureCflStatisticsBuffer!);
      }
      this.diagnosticReadPending = true;
    }
    this.device.queue.submit([encoder.finish()]);
    this.lastSubmittedBatchSize = stepCount;
    this.governor.onSubmitted();
    const submittedAtMilliseconds = performance.now();
    const stateGenerationAtSubmit = this.stateGeneration;
    // Both settle paths must release the slot so a device loss or a rejected
    // promise can never strand the in-flight counter. The resolve path also
    // records a conservative queue-completion per-step estimate for adapters
    // without timestamp queries (never CPU encoding time); the estimate is
    // discarded if the state was reset while the submission was in flight.
    void this.device.queue.onSubmittedWorkDone().then(
      () => {
        this.recordQueueCompletionFallback(
          stepCount,
          submittedAtMilliseconds,
          stateGenerationAtSubmit,
        );
        this.governor.onSubmissionFinished();
      },
      () => this.governor.onSubmissionFinished(),
    );
    if (timestampRead)
      void this.readTimestamp(
        timestampRead,
        stepCount,
        stateGenerationAtSubmit,
      );
    if (diagnosticRead)
      void this.readDiagnostics(
        diagnosticRead,
        this.simulationStep,
        this.stateGeneration,
      );
  }

  /**
   * Records the conservative per-step estimate from a submission's queue
   * completion latency. The latency spans from after `queue.submit` (CPU
   * encoding already finished) until the GPU signals completion, so it bounds
   * the GPU work per step from above rather than measuring CPU encoding time.
   * A stale completion (the state was reset while this submission was in
   * flight) is discarded so an old pass composition never sizes a new batch.
   */
  private recordQueueCompletionFallback(
    stepCount: number,
    submittedAtMilliseconds: number,
    stateGeneration: number,
  ): void {
    if (stateGeneration !== this.stateGeneration) return;
    const estimate = estimateStepMillisecondsFromCompletion(
      performance.now() - submittedAtMilliseconds,
      stepCount,
    );
    if (estimate !== null) this.queueCompletionStepMilliseconds = estimate;
  }

  private async readTimestamp(
    buffer: GPUBuffer,
    stepCount: number,
    stateGeneration: number,
  ): Promise<void> {
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      if (stateGeneration !== this.stateGeneration) {
        buffer.unmap();
        return;
      }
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
    stateGeneration: number,
  ): Promise<void> {
    try {
      await buffer.mapAsync(GPUMapMode.READ);
      if (stateGeneration !== this.stateGeneration) {
        buffer.unmap();
        return;
      }
      const values = new Uint32Array(buffer.getMappedRange());
      if (this.diagnosticsProfile === "product") {
        this.handleDiagnostics(
          this.decodeOperationalDiagnostics(values, simulationStep),
        );
        buffer.unmap();
        return;
      }
      const decodedPhaseMass = this.bitsToFloat(values[3] ?? 0);
      const phaseMomentX = this.bitsToFloat(values[4] ?? 0);
      const rowStart = DIAGNOSTIC_BYTES / 4;
      const rowEnd = rowStart + this.grid.height * (ROW_DIAGNOSTIC_BYTES / 4);
      const rowDiagnostics = values.subarray(rowStart, rowEnd);
      const cflEnd = rowEnd + CFL_STATISTICS_BYTES / 4;
      const cflValues = values.subarray(rowEnd, cflEnd);
      const projectionValues = values.subarray(cflEnd);
      const projectionDiagnostics =
        this.decodeProjectionDiagnostics(projectionValues);
      const interfaceDiagnostics = analyzeCompactInterfaceRows(
        rowDiagnostics,
        this.grid.width,
        this.grid.height,
      );
      const finiteSampleCount = values[22] ?? 0;
      const finiteSamplesByField = {
        phase: values[23] ?? 0,
        temperature: values[24] ?? 0,
        distributions: values[25] ?? 0,
        derivedSpeed: values[26] ?? 0,
      };
      const phaseMass =
        finiteSamplesByField.phase === 0 ? null : decodedPhaseMass;
      const phaseRange = finiteRangeOrNull(
        finiteSamplesByField.phase,
        this.orderedBitsToFloat(values[1] ?? 0),
        this.orderedBitsToFloat(values[2] ?? 0),
      );
      const temperatureRange = finiteRangeOrNull(
        finiteSamplesByField.temperature,
        this.orderedBitsToFloat(values[16] ?? 0),
        this.orderedBitsToFloat(values[17] ?? 0),
      );
      const thermalCfl = decodeTemperatureCflStatistics({
        values: cflValues,
        settings: this.temperatureTransportSettings,
        effectiveSubsteps: this.getEffectiveTemperatureSubsteps(),
      });
      if (thermalCfl.maximumBacktraceDistance !== null) {
        this.maxBacktraceDistanceLifetime = Math.max(
          this.maxBacktraceDistanceLifetime,
          thermalCfl.maximumBacktraceDistance,
        );
      }
      thermalCfl.lifetimeMaximumBacktraceDistance =
        this.maxBacktraceDistanceLifetime;
      const diagnostics: PhaseFieldDiagnostics = {
        nonFiniteCellCount: values[0] ?? 0,
        minimumPhase: phaseRange?.[0] ?? null,
        maximumPhase: phaseRange?.[1] ?? null,
        phaseMass,
        initialPhaseMass: this.initialPhaseMass,
        phaseCenterX:
          phaseMass === null || phaseMass === 0
            ? null
            : phaseMomentX / phaseMass,
        initialPhaseCenterX: this.initialPhaseCenterX,
        maximumSpeed:
          finiteSamplesByField.derivedSpeed === 0
            ? null
            : this.bitsToFloat(values[5] ?? 0),
        phaseCenterY:
          phaseMass === null || phaseMass === 0
            ? null
            : this.bitsToFloat(values[6] ?? 0) / phaseMass,
        initialPhaseCenterY: this.initialPhaseCenterY,
        pressureJump: this.pressureJump(values),
        midpointPhase: this.bitsToFloat(values[11] ?? 0),
        phaseAverageTemperature:
          phaseMass === null || phaseMass === 0
            ? null
            : this.bitsToFloat(values[12] ?? 0) / phaseMass,
        measuredBottomContactAngleDegrees:
          (values[14] ?? 0) === 0
            ? null
            : (values[13] ?? 0) / (values[14] ?? 1) / 1000,
        bottomWaxMass: (values[15] ?? 0) / 65535,
        minimumTemperature: temperatureRange?.[0] ?? null,
        maximumTemperature: temperatureRange?.[1] ?? null,
        nonFiniteByField: {
          phase: values[18] ?? 0,
          temperature: values[19] ?? 0,
          distributions: values[20] ?? 0,
          derivedSpeed: values[21] ?? 0,
        },
        finiteSampleCount,
        finiteSamplesByField,
        thermalCfl,
        ...interfaceDiagnostics,
        projection: projectionDiagnostics,
        simulationStep,
      };
      if (diagnostics.phaseMass !== null) {
        this.lastKnownPhaseMass = diagnostics.phaseMass;
      }
      this.handleDiagnostics(diagnostics);
      buffer.unmap();
    } catch {
      this.callbacks.onPhaseDiagnostics(
        this.emptyPhaseFieldDiagnostics(simulationStep),
      );
    } finally {
      buffer.destroy();
      this.diagnosticReadPending = false;
    }
  }

  /**
   * Builds the minimal Product-profile diagnostics from the compact buffer.
   * Only hard-failure (non-finite) scalars are populated; every
   * validation-only field keeps its "unavailable" empty value.
   */
  private decodeOperationalDiagnostics(
    values: Uint32Array,
    simulationStep: number,
  ): PhaseFieldDiagnostics {
    return {
      ...this.emptyPhaseFieldDiagnostics(simulationStep),
      nonFiniteCellCount: values[0] ?? 0,
      nonFiniteByField: {
        phase: values[18] ?? 0,
        temperature: values[19] ?? 0,
        distributions: values[20] ?? 0,
        derivedSpeed: values[21] ?? 0,
      },
      finiteSampleCount: values[22] ?? 0,
      finiteSamplesByField: {
        phase: values[23] ?? 0,
        temperature: values[24] ?? 0,
        distributions: values[25] ?? 0,
        derivedSpeed: values[26] ?? 0,
      },
    };
  }

  private emptyPhaseFieldDiagnostics(
    simulationStep: number,
  ): PhaseFieldDiagnostics {
    return {
      nonFiniteCellCount: null,
      minimumPhase: null,
      maximumPhase: null,
      phaseMass: null,
      initialPhaseMass: this.initialPhaseMass,
      phaseCenterX: null,
      initialPhaseCenterX: this.initialPhaseCenterX,
      maximumSpeed: null,
      phaseCenterY: null,
      initialPhaseCenterY: this.initialPhaseCenterY,
      pressureJump: null,
      midpointPhase: null,
      phaseAverageTemperature: null,
      maximumInterfaceHeight: null,
      neckWidthFraction: null,
      separationRowY: null,
      detachedWaxMass: null,
      coherentElevatedWaxMass: 0,
      coherentElevatedWaxHeightFraction: null,
      measuredBottomContactAngleDegrees: null,
      bottomWaxMass: null,
      minimumTemperature: null,
      maximumTemperature: null,
      nonFiniteByField: null,
      finiteSampleCount: null,
      finiteSamplesByField: null,
      thermalCfl: this.emptyTemperatureCflDiagnostics(),
      projection: this.emptyProjectionDiagnostics(),
      simulationStep,
    };
  }

  /**
   * Delivers diagnostics and enforces hard-failure protection. Non-finite
   * detection auto-pauses regardless of the retiming multiplier: it is a
   * safety guarantee, not a stability observation.
   */
  private handleDiagnostics(diagnostics: PhaseFieldDiagnostics): void {
    this.callbacks.onPhaseDiagnostics(diagnostics);
    if (diagnostics.nonFiniteCellCount === 0) {
      this.lastHealthyDiagnostics = diagnostics;
    }
    if (
      diagnostics.nonFiniteCellCount !== null &&
      diagnostics.nonFiniteCellCount > 0 &&
      !this.instabilityReported
    ) {
      this.instabilityReported = true;
      this.setPaused(true);
      this.callbacks.onPhaseInstability({
        firstAbnormalDiagnostics: diagnostics,
        lastHealthyDiagnostics: this.lastHealthyDiagnostics,
        gpuParameters: this.getGpuParameters(),
      });
    }
  }

  private resetDiagnostics(): void {
    const reset = new Uint32Array(DIAGNOSTIC_BYTES / 4);
    reset[1] = this.orderedFloatBits(3e38);
    reset[2] = this.orderedFloatBits(-3e38);
    reset[16] = this.orderedFloatBits(3e38);
    reset[17] = this.orderedFloatBits(-3e38);
    this.device.queue.writeBuffer(this.diagnosticBuffer, 0, reset);
    if (this.rowDiagnosticBuffer !== null) {
      this.device.queue.writeBuffer(
        this.rowDiagnosticBuffer,
        0,
        new Uint32Array(this.grid.height * (ROW_DIAGNOSTIC_BYTES / 4)),
      );
    }
  }

  private reportMetrics(now: number): void {
    const elapsed = now - this.metricsStartedAt;
    if (elapsed < 500) return;
    const scale = 1000 / elapsed;
    const submittedStepsPerSecond = this.stepsSinceMetrics * scale;
    const targetPhysicalStepsPerSecond =
      this.clock.timeScale / PHASE_FIELD_FIXED_TIMESTEP_SECONDS;
    const requestedSpeedSustained = this.requestedRateMonitor.sample(
      submittedStepsPerSecond,
      targetPhysicalStepsPerSecond,
      this.paused,
    );
    const gpuStepMilliseconds = this.gpuStepMilliseconds;
    const metrics: ProbeMetrics = {
      displayFps: this.framesSinceMetrics * scale,
      submittedStepsPerSecond,
      submittedDispatchesPerSecond:
        submittedStepsPerSecond * this.getAveragePassesPerStep(),
      gpuStepMilliseconds,
      gpuCapacityStepsPerSecond:
        gpuStepMilliseconds === null ? null : 1000 / gpuStepMilliseconds,
      timeScale: this.clock.timeScale,
      targetPhysicalStepsPerSecond,
      requestedSpeedSustained,
      governor: {
        mode:
          this.governor.interactiveGpuBudgetMilliseconds === null
            ? "maximum-throughput"
            : "budgeted",
        budgetMilliseconds: this.governor.interactiveGpuBudgetMilliseconds,
        submittedBatchSize: this.lastSubmittedBatchSize,
        inFlightSubmissions: this.governor.inFlightCount,
        maxInFlightSubmissions: MAX_IN_FLIGHT_SUBMISSIONS,
      },
    };
    this.callbacks.onMetrics(metrics);
    this.metricsStartedAt = now;
    this.framesSinceMetrics = 0;
    this.stepsSinceMetrics = 0;
  }

  private writeFlowUniforms(): void {
    this.device.queue.writeBuffer(
      this.flowUniformBuffer,
      0,
      this.createUniformData().flow,
    );
  }

  private writeMaterialUniforms(): void {
    this.device.queue.writeBuffer(
      this.materialUniformBuffer,
      0,
      this.createUniformData().material,
    );
  }

  private writePhaseUniforms(): void {
    this.device.queue.writeBuffer(
      this.phaseUniformBuffer,
      0,
      this.createUniformData().phase,
    );
  }

  private writeTemperatureCflUniforms(): void {
    const data = new ArrayBuffer(32);
    const view = new DataView(data);
    const substeps = this.getEffectiveTemperatureSubsteps();
    view.setUint32(
      0,
      this.temperatureTransportSettings.diagnosticsEnabled ? 1 : 0,
      true,
    );
    view.setFloat32(4, this.temperatureTransportSettings.cflTarget, true);
    view.setFloat32(8, 1, true);
    view.setFloat32(12, 1 / substeps, true);
    view.setUint32(16, substeps, true);
    view.setUint32(
      20,
      this.temperatureTransportSettings.scheme === "semi-lagrangian" ? 1 : 0,
      true,
    );
    this.device.queue.writeBuffer(this.temperatureCflUniformBuffer, 0, data);
  }

  private emptyTemperatureCflDiagnostics(): TemperatureCflDiagnostics {
    return {
      enabled: this.temperatureTransportSettings.diagnosticsEnabled,
      scheme: this.temperatureTransportSettings.scheme,
      target: this.temperatureTransportSettings.cflTarget,
      effectiveSubsteps: this.getEffectiveTemperatureSubsteps(),
      evaluatedCellUpdates: 0,
      maximumRawDiffusionCfl: null,
      maximumRawAdvectionCfl: null,
      maximumRawTotalCfl: null,
      maximumEffectiveSubstepCfl: null,
      cellsExceedingTargetBeforeSubsteps: 0,
      cellsExceedingTargetAfterSubsteps: 0,
      observedRequiredSubsteps: null,
      diffusionRequiredSubsteps: null,
      intervalMinimumTemperature: null,
      intervalMaximumTemperature: null,
      nonFiniteTemperatureCellUpdates: 0,
      cflNonFiniteInputCount: 0,
      maximumBacktraceDistance: null,
      lifetimeMaximumBacktraceDistance: null,
      wallClippedDepartureCount: 0,
      periodicWrappedDepartureCount: 0,
      nonFiniteVelocityCount: 0,
    };
  }

  private emptyProjectionDiagnostics(): PhaseFieldDiagnostics["projection"] {
    return {
      enabled: this.getProjectionEnabled(),
      interval: this.waxMassProjectionInterval,
      targetWaxMass: this.targetWaxMass,
      latestPreProjectionMass: null,
      latestPreProjectionMassError: null,
      latestRequestedCorrection: null,
      projectionCount: this.projectionCount,
      maximumAbsolutePreProjectionError: null,
      maximumCorrectionApplied: null,
      cumulativeBottomRefillApplied: null,
      cumulativeInterfaceTransferPositive: null,
      cumulativeInterfaceTransferNegative: null,
      lastProjectionSimulationStep: this.lastProjectionSimulationStep,
      reductionDispatchesPerProjection:
        this.getProjectionReductionDispatchesPerProjection(),
      correctionDispatchesPerProjection: 1,
      averageAdditionalDispatchesPerStep:
        this.getAverageAdditionalDispatchesPerStep(),
      bottomFilm: this.emptyBottomFilmDiagnostics(),
    };
  }

  private emptyBottomFilmDiagnostics(): PhaseFieldDiagnostics["projection"]["bottomFilm"] {
    const pinnedCoreCells = this.getBottomFilmPinnedCoreCells();
    const interfaceWidthCells = this.getBottomFilmInterfaceWidthCells();
    return {
      enabled: pinnedCoreCells > 0,
      pinnedCoreCells,
      transitionCells: interfaceWidthCells,
      minimumFilmTargetMass:
        pinnedCoreCells > 0
          ? bottomFilmTargetMass(
              this.grid.width,
              this.grid.height,
              pinnedCoreCells,
              interfaceWidthCells,
            )
          : 0,
      bottomDeficitBeforeProjection: null,
      bottomRefillRequested: null,
      bottomRefillApplied: null,
      interfaceMassTransfer: null,
      unappliedProjectionResidual: null,
      bottomFilmMinimumPhi: null,
      bottomFilmCoverageRatio: null,
    };
  }

  private decodeProjectionDiagnostics(
    values: Uint32Array,
  ): PhaseFieldDiagnostics["projection"] {
    const projected = this.projectionCount > 0;
    const filmEnabled = this.getBottomFilmPinnedCoreCells() > 0;
    const bottomDeficit = projected ? this.bitsToFloat(values[4] ?? 0) : null;
    const bottomMinimumPhiRaw = projected
      ? this.bitsToFloat(values[8] ?? 0)
      : null;
    const bottomCoverage = projected ? this.bitsToFloat(values[9] ?? 0) : null;
    const coreCellCount = this.getBottomFilmPinnedCoreCells() * this.grid.width;
    return {
      ...this.emptyProjectionDiagnostics(),
      latestPreProjectionMass: projected
        ? this.bitsToFloat(values[0] ?? 0)
        : null,
      latestPreProjectionMassError: projected
        ? this.bitsToFloat(values[1] ?? 0)
        : null,
      latestRequestedCorrection: projected
        ? this.bitsToFloat(values[2] ?? 0)
        : null,
      maximumAbsolutePreProjectionError: projected
        ? this.bitsToFloat(values[3] ?? 0)
        : null,
      maximumCorrectionApplied: projected
        ? this.bitsToFloat(values[10] ?? 0)
        : null,
      cumulativeBottomRefillApplied:
        filmEnabled && projected ? this.bitsToFloat(values[11] ?? 0) : null,
      cumulativeInterfaceTransferPositive:
        filmEnabled && projected ? this.bitsToFloat(values[12] ?? 0) : null,
      cumulativeInterfaceTransferNegative:
        filmEnabled && projected ? this.bitsToFloat(values[13] ?? 0) : null,
      bottomFilm: {
        ...this.emptyBottomFilmDiagnostics(),
        bottomDeficitBeforeProjection: filmEnabled ? bottomDeficit : null,
        bottomRefillRequested: filmEnabled ? bottomDeficit : null,
        bottomRefillApplied:
          filmEnabled && projected ? this.bitsToFloat(values[5] ?? 0) : null,
        interfaceMassTransfer:
          filmEnabled && projected ? this.bitsToFloat(values[6] ?? 0) : null,
        unappliedProjectionResidual:
          filmEnabled && projected ? this.bitsToFloat(values[7] ?? 0) : null,
        bottomFilmMinimumPhi:
          filmEnabled &&
          bottomMinimumPhiRaw !== null &&
          bottomMinimumPhiRaw < 3e37
            ? bottomMinimumPhiRaw
            : null,
        bottomFilmCoverageRatio:
          filmEnabled &&
          coreCellCount > 0 &&
          bottomCoverage !== null &&
          bottomCoverage < 3e37
            ? bottomCoverage / coreCellCount
            : null,
      },
    };
  }

  private createProjectionUniformData(
    targetWaxMass: number,
    enabled: number,
    reduceInputOffset: number,
    reduceInputCount: number,
    reduceOutputOffset: number,
  ): ArrayBuffer {
    const data = new ArrayBuffer(48);
    const view = new DataView(data);
    view.setFloat32(0, targetWaxMass, true);
    view.setFloat32(4, WAX_MASS_PROJECTION_WEIGHT_EPSILON, true);
    view.setUint32(8, enabled, true);
    view.setUint32(12, this.grid.width, true);
    view.setUint32(16, this.grid.height, true);
    view.setUint32(20, reduceInputOffset, true);
    view.setUint32(24, reduceInputCount, true);
    view.setUint32(28, reduceOutputOffset, true);
    view.setUint32(32, this.projectionLevels.finalOffset, true);
    view.setUint32(36, this.getBottomFilmPinnedCoreCells(), true);
    view.setFloat32(40, this.getBottomFilmInterfaceWidthCells(), true);
    return data;
  }

  private writeProjectionUniforms(): void {
    this.device.queue.writeBuffer(
      this.projectionUniformBuffer,
      0,
      this.createProjectionUniformData(
        this.targetWaxMass,
        this.getProjectionEnabled() ? 1 : 0,
        0,
        0,
        0,
      ),
    );
  }

  private encodeWaxMassProjection(
    pass: GPUComputePassEncoder,
    destination: 0 | 1,
  ): void {
    pass.setPipeline(this.projectionPartialPipeline);
    pass.setBindGroup(0, this.projectionPartialBindGroups[destination]);
    pass.dispatchWorkgroups(
      Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
      Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
    );
    for (
      let level = 0;
      level < this.projectionLevels.levelSizes.length - 1;
      level += 1
    ) {
      pass.setPipeline(this.projectionReducePipeline);
      const bindGroup = this.projectionReduceBindGroups[level];
      if (!bindGroup) {
        throw new Error("Missing projection reduce bind group.");
      }
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(
        Math.ceil(
          (this.projectionLevels.levelSizes[level] ?? 0) /
            PROJECTION_REDUCE_WORKGROUP_SIZE,
        ),
      );
    }
    pass.setPipeline(this.projectionCorrectionPipeline);
    pass.setBindGroup(0, this.projectionCorrectionBindGroups[destination]);
    pass.dispatchWorkgroups(
      Math.ceil(this.grid.width / PHASE_FIELD_WORKGROUP_SIZE),
      Math.ceil(this.grid.height / PHASE_FIELD_WORKGROUP_SIZE),
    );
  }

  private createUniformData() {
    return createPhaseFieldUniformData({
      scenario: this.scenario,
      gridWidth: this.grid.width,
      gridHeight: this.grid.height,
      retimed: this.getRetimedParameters(),
      heaterTemperature: this.thermalBoundary.heaterTemperature,
      topTemperature: this.thermalBoundary.topTemperature,
      heaterCenterX: this.thermalBoundary.heaterCenterX,
      heaterWidth: this.thermalBoundary.heaterWidth,
      sideTemperature: this.thermalBoundary.sideTemperature,
      bottomWettingCoefficient:
        this.scenario === "sessile-droplet" ||
        this.bottomWettingBoundary.model === "wall-free-energy"
          ? bottomWallEnergyCoefficient(
              this.bottomWettingBoundary.contactAngleDegrees,
              this.scenario === "liquid-motion"
                ? this.liquidMotionInitialization
                    .diffuseInterfaceWidthFraction * this.grid.height
                : 6,
            )
          : bottomContactAngleCotangent(
              this.bottomWettingBoundary.contactAngleDegrees,
            ),
      bottomWettingModel: this.bottomWettingBoundary.model,
      interfaceWidthCells: this.getBottomFilmInterfaceWidthCells(),
      bottomFilmPinnedCoreCells: this.getBottomFilmPinnedCoreCells(),
    });
  }

  private getBottomFilmPinnedCoreCells(): number {
    return this.scenario === "liquid-motion" &&
      isBottomFilmModel(this.bottomWettingBoundary.model)
      ? this.bottomFilmPinnedCoreCells
      : 0;
  }

  private getBottomFilmInterfaceWidthCells(): number {
    return this.scenario === "liquid-motion"
      ? this.liquidMotionInitialization.diffuseInterfaceWidthFraction *
          this.grid.height
      : 6;
  }

  getGrid(): PhaseFieldGridSize {
    return { width: this.grid.width, height: this.grid.height };
  }

  /** FNV-1a fingerprint of the most recent initial temperature field. */
  getInitialTemperatureChecksum(): number | null {
    return this.initialTemperatureChecksum;
  }

  /** FNV-1a fingerprint of the most recent initial phase field. */
  getInitialPhaseChecksum(): number | null {
    return this.initialPhaseChecksum;
  }

  /** Diagnostic snapshot of the submission governor and step accounting. */
  getSubmissionGovernorInfo(): {
    inFlightSubmissions: number;
    maxInFlightSubmissions: number;
    stepBudget: number;
    interactiveGpuBudgetMilliseconds: number | null;
    lastSubmittedBatchSize: number;
    simulationStep: number;
    paused: boolean;
    pendingSingleStep: boolean;
    running: boolean;
    gpuStepMilliseconds: number | null;
  } {
    return {
      inFlightSubmissions: this.governor.inFlightCount,
      maxInFlightSubmissions: MAX_IN_FLIGHT_SUBMISSIONS,
      stepBudget: this.governor.stepBudget,
      interactiveGpuBudgetMilliseconds:
        this.governor.interactiveGpuBudgetMilliseconds,
      lastSubmittedBatchSize: this.lastSubmittedBatchSize,
      simulationStep: this.simulationStep,
      paused: this.paused,
      pendingSingleStep: this.pendingSingleStep,
      running: this.running,
      gpuStepMilliseconds: this.gpuStepMilliseconds,
    };
  }

  getBottomFilmTransitionCells(): number {
    return this.getBottomFilmInterfaceWidthCells();
  }

  private getGpuParameters(): PhaseFieldGpuParameters {
    return resolvePhaseFieldGpuParameters(
      this.scenario,
      this.getRetimedParameters(),
    );
  }

  private getRetimingBaseParameters(): RetimingBaseParameters {
    return {
      carrierRelaxationTime: this.cycleParameters.carrierRelaxationTime,
      waxRelaxationTime: this.cycleParameters.waxRelaxationTime,
      carrierThermalDiffusivity: this.cycleParameters.thermalDiffusivity,
      waxThermalDiffusivity: this.cycleParameters.waxThermalDiffusivity,
      buoyancyStrength: this.cycleParameters.buoyancyStrength,
      surfaceTension: this.cycleParameters.surfaceTension,
      mobility: this.mobilityBase,
      heaterResponseTime: this.thermalBoundary.heaterResponseTime,
      coolingResponseTime: this.thermalBoundary.coolingResponseTime,
    };
  }

  private pressureJump(values: Uint32Array): number | null {
    const insideCount = values[9] ?? 0;
    const outsideCount = values[10] ?? 0;
    if (insideCount === 0 || outsideCount === 0) return null;
    const insideDensity = this.bitsToFloat(values[7] ?? 0) / insideCount;
    const outsideDensity = this.bitsToFloat(values[8] ?? 0) / outsideCount;
    return (insideDensity - outsideDensity) / 3;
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

  private usesMassProjection(): boolean {
    return (
      this.scenario === "sessile-droplet" ||
      (this.scenario === "liquid-motion" &&
        usesPeriodicMassProjection(this.bottomWettingBoundary.model))
    );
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

  /**
   * Releases all GPU resources. The solver is not usable afterwards. Public so
   * that a quality-tier / grid change can fully release the previous solver.
   */
  destroy(): void {
    this.destroyedIntentionally = true;
    this.stop();
    for (const buffer of [
      ...this.phaseBuffers,
      this.phaseCompensationBuffer,
      this.projectionPartialBuffer,
      this.projectionDiagnosticsBuffer,
      this.projectionUniformBuffer,
      ...this.projectionReduceUniformBuffers,
      ...this.temperatureBuffers,
      ...this.distributionBuffers,
      this.phaseUniformBuffer,
      this.flowUniformBuffer,
      this.materialUniformBuffer,
      this.renderUniformBuffer,
      this.diagnosticBuffer,
      this.rowDiagnosticBuffer,
      this.temperatureInteractionUniformBuffer,
      this.temperatureCflUniformBuffer,
      this.temperatureCflStatisticsBuffer,
      this.timestampResolveBuffer,
    ])
      buffer?.destroy();
    this.timestampQuerySet?.destroy();
    this.device.destroy();
  }
}

const createEquilibriumDistributions = (
  cellCount: number,
  velocityX: number,
  velocityY: number,
): Float32Array<ArrayBuffer> => {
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
  const directions = [
    [0, 0],
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ] as const;
  const velocitySquared = velocityX * velocityX + velocityY * velocityY;
  const distributions = new Float32Array(cellCount * 9);
  for (let cell = 0; cell < cellCount; cell += 1) {
    for (let direction = 0; direction < 9; direction += 1) {
      const latticeVelocity = directions[direction] ?? [0, 0];
      const projection =
        latticeVelocity[0] * velocityX + latticeVelocity[1] * velocityY;
      distributions[cell * 9 + direction] =
        (weights[direction] ?? 0) *
        (1 +
          3 * projection +
          4.5 * projection * projection -
          1.5 * velocitySquared);
    }
  }
  return distributions;
};

const validateGridSize = (grid: PhaseFieldGridSize): void => {
  if (
    !Number.isInteger(grid.width) ||
    !Number.isInteger(grid.height) ||
    grid.width < PHASE_FIELD_WORKGROUP_SIZE ||
    grid.height < PHASE_FIELD_WORKGROUP_SIZE ||
    grid.width > 16_384 ||
    grid.height > 16_384
  ) {
    throw new Error("Phase-field grid dimensions must be bounded integers.");
  }
};
