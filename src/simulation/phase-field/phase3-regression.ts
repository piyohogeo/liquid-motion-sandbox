/**
 * Phase 3 provisional regression baseline.
 *
 * The baseline is a versioned, machine-readable envelope derived from several
 * normal canonical runs. It is a regression detector, not a proof of physical
 * accuracy or general solver stability: a run that stays inside the envelope
 * only shows that it did not regress relative to the current playable
 * implementation.
 */
import type { DistributionPrecision } from "../gpu/distribution-precision";
import type { BottomWettingModel } from "./bottom-wetting-boundary";
import type {
  RetimingMultiplier,
  RetimedParameters,
} from "./parameter-retiming";
import type { TemperatureTransportScheme } from "../thermal/temperature-substeps";
import type { WaxMassProjectionInterval } from "./wax-mass-projection";
import { isValidPerturbationAmplitude } from "./seeded-thermal";
import type {
  Phase3QualityTier,
  VeryLowDerivedParameters,
  VeryLowPreset,
} from "./quality-tier";

export const PHASE3_REGRESSION_SCHEMA_VERSION = 2;

export type SeparationMotionPhase =
  "rising" | "near-apex" | "descending" | "unknown";

export type RegressionVerdict = "Pass" | "Warning" | "Fail" | "Unavailable";

export const REGRESSION_VERDICT_RANK: Record<RegressionVerdict, number> = {
  Pass: 0,
  Warning: 1,
  Unavailable: 2,
  Fail: 3,
};

export const worstRegressionVerdict = (
  ...verdicts: readonly RegressionVerdict[]
): RegressionVerdict =>
  verdicts.reduce<RegressionVerdict>(
    (worst, verdict) =>
      REGRESSION_VERDICT_RANK[verdict] > REGRESSION_VERDICT_RANK[worst]
        ? verdict
        : worst,
    "Pass",
  );

/** Canonical Phase 3 regression configuration. */
export interface CanonicalPhase3RegressionConfig {
  gridWidth: number;
  gridHeight: number;
  temperatureTransportScheme: TemperatureTransportScheme;
  distributionPrecision: DistributionPrecision;
  parameterRetimingMultiplier: RetimingMultiplier;
  timeScale: number;
  bottomWettingModel: BottomWettingModel;
  waxMassProjectionInterval: WaxMassProjectionInterval;
  fixedTimestepSeconds: number;
  /** Canonical initial-temperature asymmetry mode is `off`. */
  initialPerturbationMode: "off" | "seeded-thermal";
}

export const CANONICAL_PHASE3_REGRESSION_CONFIG: CanonicalPhase3RegressionConfig =
  {
    gridWidth: 256,
    gridHeight: 512,
    temperatureTransportScheme: "upwind",
    distributionPrecision: "f32",
    parameterRetimingMultiplier: 1,
    timeScale: 64,
    bottomWettingModel: "legacy-projection-bottom-film",
    waxMassProjectionInterval: 16,
    fixedTimestepSeconds: 1 / 60,
    initialPerturbationMode: "off",
  };

export interface Phase3RegressionConfigMismatch {
  key: string;
  expected: string | number;
  actual: string | number;
}

export const phase3RegressionConfigMismatches = (
  runtime: Readonly<CanonicalPhase3RegressionConfig>,
): Phase3RegressionConfigMismatch[] => {
  const canonical = CANONICAL_PHASE3_REGRESSION_CONFIG;
  const entries: Array<[keyof CanonicalPhase3RegressionConfig, string]> = [
    ["gridWidth", "grid width"],
    ["gridHeight", "grid height"],
    ["temperatureTransportScheme", "temperature transport scheme"],
    ["distributionPrecision", "distribution precision"],
    ["parameterRetimingMultiplier", "parameter retiming multiplier"],
    ["timeScale", "time scale"],
    ["bottomWettingModel", "bottom wetting model"],
    ["waxMassProjectionInterval", "wax mass projection interval"],
    ["fixedTimestepSeconds", "fixed timestep"],
    ["initialPerturbationMode", "initial perturbation mode"],
  ];
  return entries
    .filter(([key]) => runtime[key] !== canonical[key])
    .map(([key, label]) => ({
      key,
      label,
      expected: String(canonical[key]),
      actual: String(runtime[key]),
    }));
};

export const matchesCanonicalPhase3RegressionConfig = (
  runtime: Readonly<CanonicalPhase3RegressionConfig>,
): boolean => phase3RegressionConfigMismatches(runtime).length === 0;

/** Provisional numeric thresholds. Regression envelopes, not physics bounds. */
export interface Phase3RegressionThresholds {
  phaseMassDrift: { warning: number; fail: number };
  phaseMinimum: { warning: number; fail: number };
  phaseMaximum: { warning: number; fail: number };
  temperatureMinimum: { warning: number; fail: number };
  temperatureMaximum: { warning: number; fail: number };
  maximumSpeed: { warning: number; fail: number };
  massProjection: {
    warningMultiplier: number;
    failMultiplier: number;
    absoluteFloors: {
      maximumPreProjectionError: number;
      maximumCorrectionApplied: number;
      cumulativeBottomRefill: number;
      cumulativeInterfaceTransfer: number;
    };
  };
  eventStepTolerance: { passFraction: number; warningFraction: number };
  performance: { warningFraction: number; failFraction: number };
}

export const DEFAULT_PHASE3_REGRESSION_THRESHOLDS: Phase3RegressionThresholds =
  {
    phaseMassDrift: { warning: 5e-3, fail: 1e-2 },
    phaseMinimum: { warning: -0.01, fail: -0.05 },
    phaseMaximum: { warning: 1.01, fail: 1.05 },
    temperatureMinimum: { warning: -0.01, fail: -0.1 },
    temperatureMaximum: { warning: 1.01, fail: 1.1 },
    maximumSpeed: { warning: 0.15, fail: 0.3 },
    massProjection: {
      warningMultiplier: 2,
      failMultiplier: 4,
      absoluteFloors: {
        maximumPreProjectionError: 1e-6,
        maximumCorrectionApplied: 1e-6,
        cumulativeBottomRefill: 1e-4,
        cumulativeInterfaceTransfer: 1e-4,
      },
    },
    eventStepTolerance: { passFraction: 0.2, warningFraction: 0.4 },
    performance: { warningFraction: 0.1, failFraction: 0.2 },
  };

export interface Phase3RegressionMetricBand {
  sampleCount: number;
  minimum: number;
  median: number;
  maximum: number;
  p05: number;
  p95: number;
}

export interface Phase3RegressionRecipeParameters {
  heaterCenterX: number;
  heaterWidth: number;
  heaterTemperature: number;
  sideTemperature: number;
  carrierThermalDiffusivity: number;
  waxThermalDiffusivity: number;
  buoyancyStrength: number;
  surfaceTension: number;
  carrierRelaxationTime: number;
  waxRelaxationTime: number;
  bottomContactAngleDegrees: number;
  waxLayerHeightFraction: number;
  initialTemperature: number;
}

export interface Phase3RegressionProvenance {
  schemaVersion: number;
  createdAt: string;
  commitHash: string | null;
  browser: { userAgent: string };
  gpu: {
    vendor: string;
    architecture: string;
    device: string;
    description: string;
  };
  grid: { width: number; height: number };
  recipe: Phase3RegressionRecipeParameters;
  temperatureTransportScheme: TemperatureTransportScheme;
  distributionPrecision: DistributionPrecision;
  parameterRetimingMultiplier: RetimingMultiplier;
  timeScale: number;
  fixedTimestepSeconds: number;
  bottomWettingModel: BottomWettingModel;
  waxMassProjectionInterval: WaxMassProjectionInterval;
  passesPerStep: number;
  /** Quality tier (Low canonical or Very Low experimental). */
  qualityTier?: Phase3QualityTier;
  /** Very Low preset; absent or null on Low. */
  veryLowPreset?: VeryLowPreset | null;
  /** Spatial ratio r used by the Very Low similarity mapping. */
  spatialRatio?: number | null;
  /** Very Low derived coefficients; null on Low. */
  veryLowDerived?: VeryLowDerivedParameters | null;
  /** Resolved coefficients actually submitted to the GPU (after retiming). */
  retimedResolved?: RetimedParameters | null;
  /** Diffuse-interface width in cells. */
  interfaceWidthCells?: number;
  /** Diffuse-interface width as a domain-height fraction. */
  interfaceWidthFraction?: number;
  /** Assisted bottom-film pinned core cells. */
  bottomFilmPinnedCoreCells?: number;
  /** Assisted bottom-film transition cells. */
  bottomFilmTransitionCells?: number | null;
  /** Recipe seed (unsigned 32-bit). */
  seed?: number;
  /** Initial-temperature asymmetry mode. */
  initialPerturbationMode?: "off" | "seeded-thermal" | null;
  /** Initial-temperature asymmetry amplitude. */
  initialPerturbationAmplitude?: number | null;
}

/**
 * Human perceptual evaluation, stored separately from raw numerical
 * diagnostics. It never rewrites raw diagnostics and can never override a hard
 * numerical failure. Unreviewed fields remain null and are never auto-true.
 */
export interface Phase3HumanVerification {
  reviewed: boolean;
  reviewedAt: string | null;
  observedCoherentUpwardExcursion: boolean | null;
  observedNeckFormation: boolean | null;
  observedCompleteSeparation: boolean | null;
  separationMotionPhase: SeparationMotionPhase | null;
  excessiveFragmentation: boolean | null;
  abnormalWaxLoss: boolean | null;
  notes: string | null;
}

export const DEFAULT_PHASE3_HUMAN_VERIFICATION: Phase3HumanVerification = {
  reviewed: false,
  reviewedAt: null,
  observedCoherentUpwardExcursion: null,
  observedNeckFormation: null,
  observedCompleteSeparation: null,
  separationMotionPhase: null,
  excessiveFragmentation: null,
  abnormalWaxLoss: null,
  notes: null,
};

/**
 * Event detector thresholds. Defined once and stored in the report provenance
 * so comparisons can be reproduced; never hardcoded inside solver shaders.
 */
export interface Phase3EventDetectorConfig {
  /** Minimum coherent elevated Wax mass as a fraction of the reset-time mass. */
  coherentMassFraction: number;
  /** Minimum coherent-cap upward excursion, in grid cells. */
  upwardExcursionCells: number;
  /** Dead band around the apex, in grid cells, for near-apex classification. */
  apexDeadBandCells: number;
  /** Consecutive samples required to confirm a motion-direction change. */
  directionConfirmationSamples: number;
  /** Samples immediately before separation used for motion-phase classification. */
  motionPhaseWindowSamples: number;
  /** Absolute floor (cells) for the upward-excursion comparison. */
  upwardExcursionFloorCells: number;
  /** Absolute floor (fraction of reset-time mass) for the coherent-mass comparison. */
  coherentMassFloorFraction: number;
}

export const DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG: Phase3EventDetectorConfig = {
  coherentMassFraction: 0.05,
  upwardExcursionCells: 4,
  apexDeadBandCells: 2,
  directionConfirmationSamples: 2,
  motionPhaseWindowSamples: 5,
  upwardExcursionFloorCells: 1,
  coherentMassFloorFraction: 0.01,
};

export interface Phase3RegressionEvents {
  bulgeStep: number | null;
  neckStep: number | null;
  separationStep: number | null;
  /** Deprecated alias for `postSeparationRiseStep`; retained for compatibility. */
  riseStep: number | null;
  /** First post-separation rise of the detached Wax; optional, never mandatory. */
  postSeparationRiseStep: number | null;
  fallStep: number | null;
  reconnectionStep: number | null;
  cycleStep: number | null;
  maximumInterfaceHeight: number | null;
  verticalShift: number | null;
  detachedWaxMass: number | null;
  carrierSeparationState: "separated" | "connected" | "unknown";
  /** First step of a substantial coherent upward excursion. */
  firstUpwardExcursionStep: number | null;
  /** Maximum pre-separation coherent-cap upward excursion, in cells. */
  maximumPreSeparationUpwardExcursionCells: number | null;
  /** Same excursion as a domain-height fraction. */
  maximumPreSeparationUpwardExcursionFraction: number | null;
  /** Apex (peak coherent-cap height) step before separation. */
  preSeparationApexStep: number | null;
  /** First clearly-descending step after the apex, before separation. */
  descentStartStep: number | null;
  /** Maximum coherent elevated Wax mass before separation. */
  coherentElevatedWaxMass: number | null;
  /** Same mass as a fraction of the reset-time Wax mass. */
  coherentElevatedWaxMassFraction: number | null;
  /** Minimum neck width (fraction of domain width) before separation. */
  minimumNeckWidthBeforeSeparation: number | null;
  /** Motion phase around separation. */
  separationMotionPhase: SeparationMotionPhase;
  /** Diagnostic sample steps used for the motion-phase classification. */
  motionPhaseEvidenceSteps: number[];
}

export interface Phase3RegressionMassProjection {
  targetWaxMass: number | null;
  latestPreProjectionMassError: number | null;
  maximumPreProjectionError: number | null;
  maximumCorrectionApplied: number | null;
  cumulativeBottomRefillApplied: number | null;
  cumulativeInterfaceTransferPositive: number | null;
  cumulativeInterfaceTransferNegative: number | null;
  projectionCount: number;
  lastProjectionStep: number | null;
  averageAdditionalDispatchesPerStep: number;
}

export interface Phase3RegressionNumericSnapshot {
  phaseMassDrift: number | null;
  minimumPhase: number | null;
  maximumPhase: number | null;
  minimumTemperature: number | null;
  maximumTemperature: number | null;
  maximumSpeed: number | null;
  nonFiniteCellCount: number | null;
  finiteSampleCount: number | null;
  gpuStepMilliseconds: number | null;
  gpuCapacityStepsPerSecond: number | null;
  physicalStepsPerSecond: number | null;
  /** Requested physical steps/s (time scale / fixed timestep). */
  targetStepsPerSecond?: number | null;
  displayFps: number | null;
  fieldMemoryBytes: number | null;
  /**
   * Active submission-governor pacing state. Optional for backward
   * compatibility with reports that predate the Phase 4 governor.
   */
  governorMode?: "budgeted" | "maximum-throughput" | null;
  governorBudgetMilliseconds?: number | null;
  submittedBatchSize?: number | null;
  inFlightSubmissions?: number | null;
  maxInFlightSubmissions?: number | null;
  /**
   * Resident GPU field/diagnostic memory (same as `fieldMemoryBytes`, named
   * explicitly). Optional for backward compatibility with reports that predate
   * field-memory accounting.
   */
  residentFieldMemoryBytes?: number | null;
  /**
   * Per-sample diagnostic staging buffer, in bytes. Optional for backward
   * compatibility with reports that predate field-memory accounting.
   */
  temporaryDiagnosticMemoryBytes?: number | null;
}

export type Phase3RegressionCheckpointLabel =
  | "step-10000"
  | "step-50000"
  | "first-separation"
  | "first-rise"
  | "first-fall-or-reconnect"
  | "cycle-end"
  | "test-end";

export interface Phase3RegressionCheckpoint {
  label: Phase3RegressionCheckpointLabel;
  simulationStep: number | null;
  snapshot: Phase3RegressionNumericSnapshot;
}

export interface Phase3RegressionReport {
  schemaVersion: number;
  kind: "phase3-regression-report";
  provenance: Phase3RegressionProvenance;
  canonicalMatch: boolean;
  canonicalMismatches: Phase3RegressionConfigMismatch[];
  errors: {
    webGpuValidationErrors: number;
    browserErrors: number;
    deviceLost: boolean;
  };
  final: Phase3RegressionNumericSnapshot;
  checkpoints: Phase3RegressionCheckpoint[];
  events: Phase3RegressionEvents;
  massProjection: Phase3RegressionMassProjection;
  /** Human perceptual evaluation; never rewrites raw diagnostics. */
  humanVerification: Phase3HumanVerification;
  /** Event detector thresholds used to produce `events`. */
  eventDetector: Phase3EventDetectorConfig;
}

export interface Phase3RegressionBaseline {
  schemaVersion: number;
  kind: "phase3-regression-baseline";
  generatedAt: string;
  provenance: Phase3RegressionProvenance;
  runCount: number;
  humanVerified: boolean;
  thresholds: Phase3RegressionThresholds;
  eventDetector: Phase3EventDetectorConfig;
  numeric: {
    phaseMassDrift: Phase3RegressionMetricBand;
    phaseMinimum: Phase3RegressionMetricBand;
    phaseMaximum: Phase3RegressionMetricBand;
    temperatureMinimum: Phase3RegressionMetricBand;
    temperatureMaximum: Phase3RegressionMetricBand;
    maximumSpeed: Phase3RegressionMetricBand;
    gpuStepMilliseconds: Phase3RegressionMetricBand | null;
    gpuCapacityStepsPerSecond: Phase3RegressionMetricBand | null;
    physicalStepsPerSecond: Phase3RegressionMetricBand;
    displayFps: Phase3RegressionMetricBand;
    fieldMemoryBytes: Phase3RegressionMetricBand | null;
  };
  massProjection: {
    targetWaxMass: Phase3RegressionMetricBand;
    maximumPreProjectionError: Phase3RegressionMetricBand;
    maximumCorrectionApplied: Phase3RegressionMetricBand;
    cumulativeBottomRefillApplied: Phase3RegressionMetricBand;
    cumulativeInterfaceTransferPositive: Phase3RegressionMetricBand;
    cumulativeInterfaceTransferNegative: Phase3RegressionMetricBand;
    projectionCount: Phase3RegressionMetricBand;
  };
  events: {
    separationStep: Phase3RegressionMetricBand | null;
    riseStep: Phase3RegressionMetricBand | null;
    maximumPreSeparationUpwardExcursionCells: Phase3RegressionMetricBand | null;
    coherentElevatedWaxMassFraction: Phase3RegressionMetricBand | null;
    neckStep: Phase3RegressionMetricBand | null;
    minimumNeckWidthBeforeSeparation: Phase3RegressionMetricBand | null;
    separationMotionPhase: Record<SeparationMotionPhase, number>;
  };
}

export interface Phase3RegressionCheck {
  key: string;
  status: RegressionVerdict;
  observed: string;
  expected: string;
}

export interface Phase3RegressionSection {
  status: RegressionVerdict;
  checks: Phase3RegressionCheck[];
}

export interface Phase3RegressionVerdict {
  comparable: boolean;
  nonComparableReasons: string[];
  overall: RegressionVerdict;
  numerical: Phase3RegressionSection;
  massProjection: Phase3RegressionSection;
  events: Phase3RegressionSection;
  human: Phase3RegressionSection;
  performance: Phase3RegressionSection;
  followUp: Phase3RegressionSection;
}

// ---------------------------------------------------------------------------
// Timeline events (machine-detected from compact diagnostics only).
// ---------------------------------------------------------------------------

export interface Phase3RegressionTimelineSample {
  simulationStep: number;
  maximumInterfaceHeight: number | null;
  neckWidthFraction: number | null;
  separationRowY: number | null;
  detachedWaxMass: number | null;
  coherentElevatedWaxMass: number;
  coherentElevatedWaxHeightFraction: number | null;
  phaseCenterY: number | null;
  initialPhaseCenterY: number | null;
}

const isFinite = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && Number.isFinite(value);

const coherentHeightCells = (
  sample: Phase3RegressionTimelineSample | undefined,
  gridHeight: number,
): number | null =>
  sample === undefined || !isFinite(sample.coherentElevatedWaxHeightFraction)
    ? null
    : sample.coherentElevatedWaxHeightFraction * gridHeight;

export const detectPhase3RegressionEvents = (
  samples: readonly Phase3RegressionTimelineSample[],
  gridHeight: number,
  config: Phase3EventDetectorConfig = DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG,
  initialWaxMass: number = Number.NaN,
): Phase3RegressionEvents => {
  const empty = (): Phase3RegressionEvents => ({
    bulgeStep: null,
    neckStep: null,
    separationStep: null,
    riseStep: null,
    postSeparationRiseStep: null,
    fallStep: null,
    reconnectionStep: null,
    cycleStep: null,
    maximumInterfaceHeight: null,
    verticalShift: null,
    detachedWaxMass: null,
    carrierSeparationState: "unknown",
    firstUpwardExcursionStep: null,
    maximumPreSeparationUpwardExcursionCells: null,
    maximumPreSeparationUpwardExcursionFraction: null,
    preSeparationApexStep: null,
    descentStartStep: null,
    coherentElevatedWaxMass: null,
    coherentElevatedWaxMassFraction: null,
    minimumNeckWidthBeforeSeparation: null,
    separationMotionPhase: "unknown",
    motionPhaseEvidenceSteps: [],
  });
  if (
    samples.length === 0 ||
    !Number.isInteger(gridHeight) ||
    gridHeight <= 0
  ) {
    return empty();
  }
  const first = samples[0];
  const bulgeThreshold = isFinite(first?.maximumInterfaceHeight)
    ? (first?.maximumInterfaceHeight ?? 0) + Math.max(2 / gridHeight, 0.002)
    : Number.POSITIVE_INFINITY;
  const bulgeIndex = samples.findIndex(
    (sample) =>
      isFinite(sample.maximumInterfaceHeight) &&
      (sample.maximumInterfaceHeight ?? 0) >= bulgeThreshold,
  );
  const neckIndex = samples.findIndex(
    (sample) =>
      isFinite(sample.neckWidthFraction) &&
      (sample.neckWidthFraction ?? 1) < 0.95,
  );

  // Complete separation: three consecutive samples with a carrier-dominant gap
  // and positive detached Wax mass.
  let separationIndex = -1;
  let currentRun = 0;
  let runStart = -1;
  let currentlySeparated = false;
  let hasSeparated = false;
  let reconnectionIndex = -1;
  for (let index = 0; index < samples.length; index += 1) {
    const sample = samples[index];
    const candidate =
      isFinite(sample?.separationRowY) &&
      isFinite(sample?.detachedWaxMass) &&
      (sample?.detachedWaxMass ?? 0) > 0;
    if (candidate) {
      if (currentRun === 0) runStart = index;
      currentRun += 1;
      if (currentRun >= 3 && !currentlySeparated) {
        if (separationIndex < 0) separationIndex = runStart;
        currentlySeparated = true;
        hasSeparated = true;
      }
    } else {
      if (currentlySeparated && reconnectionIndex < 0) {
        reconnectionIndex = index;
      }
      currentRun = 0;
      runStart = -1;
      currentlySeparated = false;
    }
  }

  const separationSample = samples[separationIndex];
  const separationStep =
    separationIndex >= 0
      ? (samples[separationIndex]?.simulationStep ?? null)
      : null;
  const riseIndex =
    separationIndex < 0
      ? -1
      : samples.findIndex(
          (sample, index) =>
            index > separationIndex &&
            isFinite(sample.maximumInterfaceHeight) &&
            isFinite(separationSample?.maximumInterfaceHeight) &&
            (sample.maximumInterfaceHeight ?? 0) >=
              (separationSample?.maximumInterfaceHeight ?? 0) + 1 / gridHeight,
        );
  const postSeparationRiseStep =
    riseIndex >= 0 ? (samples[riseIndex]?.simulationStep ?? null) : null;
  const reconnectionStep =
    reconnectionIndex >= 0
      ? (samples[reconnectionIndex]?.simulationStep ?? null)
      : null;

  // Pre-separation history of the coherent elevated cap.
  const preSeparationEnd =
    separationIndex >= 0 ? separationIndex : samples.length;
  const preSeparation = samples.slice(0, preSeparationEnd);
  const coherentMassThreshold = initialWaxMass * config.coherentMassFraction;

  let firstUpwardExcursionStep: number | null = null;
  let maximumExcursionCells: number | null = null;
  let runningMinHeightCells: number | null = null;
  let coherentElevatedWaxMass: number | null = null;
  let minimumNeckWidth: number | null = null;

  for (const sample of preSeparation) {
    const height = coherentHeightCells(sample, gridHeight);
    if (isFinite(height)) {
      runningMinHeightCells =
        runningMinHeightCells === null
          ? height
          : Math.min(runningMinHeightCells, height);
      const excursionCells = height - runningMinHeightCells;
      if (excursionCells > (maximumExcursionCells ?? -Infinity)) {
        maximumExcursionCells = excursionCells;
      }
      if (
        firstUpwardExcursionStep === null &&
        excursionCells >= config.upwardExcursionCells &&
        sample.coherentElevatedWaxMass >= coherentMassThreshold
      ) {
        firstUpwardExcursionStep = sample.simulationStep;
      }
    }
    if (
      sample.coherentElevatedWaxMass > (coherentElevatedWaxMass ?? -Infinity)
    ) {
      coherentElevatedWaxMass = sample.coherentElevatedWaxMass;
    }
    if (isFinite(sample.neckWidthFraction) && sample.neckWidthFraction < 1) {
      minimumNeckWidth =
        minimumNeckWidth === null
          ? sample.neckWidthFraction
          : Math.min(minimumNeckWidth, sample.neckWidthFraction);
    }
  }

  // Apex and descent start from the coherent-cap height trend. Grid y grows
  // downward, so a rising cap means a decreasing y (increasing height from the
  // bottom). We track the height-from-bottom, so "rising" means height grows.
  let preSeparationApexStep: number | null = null;
  let descentStartStep: number | null = null;
  {
    let apexHeightCells: number | null = null;
    let apexIndex = -1;
    for (let index = 0; index < preSeparation.length; index += 1) {
      const height = coherentHeightCells(preSeparation[index], gridHeight);
      if (
        isFinite(height) &&
        (apexHeightCells === null || height > apexHeightCells)
      ) {
        apexHeightCells = height;
        apexIndex = index;
      }
    }
    if (apexIndex >= 0) {
      preSeparationApexStep = preSeparation[apexIndex]?.simulationStep ?? null;
      const apexCells = apexHeightCells ?? 0;
      let descendingRun = 0;
      for (
        let index = apexIndex + 1;
        index < preSeparation.length;
        index += 1
      ) {
        const height = coherentHeightCells(preSeparation[index], gridHeight);
        if (
          isFinite(height) &&
          height <= apexCells - config.apexDeadBandCells
        ) {
          descendingRun += 1;
          if (
            descendingRun >= config.directionConfirmationSamples &&
            descentStartStep === null
          ) {
            descentStartStep = preSeparation[index]?.simulationStep ?? null;
          }
        } else {
          descendingRun = 0;
        }
      }
    }
  }

  // Motion phase around separation from the coherent-cap height trend.
  let separationMotionPhase: SeparationMotionPhase = "unknown";
  const motionPhaseEvidenceSteps: number[] = [];
  {
    const windowStart = Math.max(
      0,
      separationIndex >= 0
        ? separationIndex - config.motionPhaseWindowSamples
        : preSeparation.length - config.motionPhaseWindowSamples,
    );
    const window = samples.slice(windowStart, Math.max(preSeparationEnd, 1));
    const heights = window
      .map((sample) => coherentHeightCells(sample, gridHeight))
      .filter((value): value is number => isFinite(value));
    motionPhaseEvidenceSteps.push(
      ...window
        .filter((sample) => isFinite(coherentHeightCells(sample, gridHeight)))
        .map((sample) => sample.simulationStep),
    );
    if (heights.length >= 2) {
      const earliest = heights[0] ?? 0;
      const latest = heights[heights.length - 1] ?? 0;
      const deltaCells = latest - earliest;
      if (deltaCells > config.apexDeadBandCells) {
        separationMotionPhase = "rising";
      } else if (deltaCells < -config.apexDeadBandCells) {
        separationMotionPhase = "descending";
      } else {
        separationMotionPhase = "near-apex";
      }
    }
  }

  const last = samples.at(-1);
  const verticalShift =
    isFinite(last?.phaseCenterY) && isFinite(last?.initialPhaseCenterY)
      ? (last?.phaseCenterY ?? 0) - (last?.initialPhaseCenterY ?? 0)
      : null;

  let maximumInterfaceHeight: number | null = null;
  let detachedWaxMass: number | null = null;
  for (const sample of samples) {
    if (isFinite(sample.maximumInterfaceHeight)) {
      maximumInterfaceHeight = Math.max(
        maximumInterfaceHeight ?? -Infinity,
        sample.maximumInterfaceHeight ?? 0,
      );
    }
    if (isFinite(sample.detachedWaxMass)) {
      detachedWaxMass = Math.max(
        detachedWaxMass ?? -Infinity,
        sample.detachedWaxMass ?? 0,
      );
    }
  }
  if (maximumInterfaceHeight === -Infinity) maximumInterfaceHeight = null;
  if (detachedWaxMass === -Infinity) detachedWaxMass = null;

  return {
    bulgeStep:
      bulgeIndex >= 0 ? (samples[bulgeIndex]?.simulationStep ?? null) : null,
    neckStep:
      neckIndex >= 0 ? (samples[neckIndex]?.simulationStep ?? null) : null,
    separationStep,
    riseStep: postSeparationRiseStep,
    postSeparationRiseStep,
    fallStep: null,
    reconnectionStep,
    cycleStep: null,
    maximumInterfaceHeight,
    verticalShift,
    detachedWaxMass,
    carrierSeparationState: hasSeparated
      ? currentlySeparated
        ? "separated"
        : "connected"
      : "unknown",
    firstUpwardExcursionStep,
    maximumPreSeparationUpwardExcursionCells: maximumExcursionCells,
    maximumPreSeparationUpwardExcursionFraction:
      maximumExcursionCells === null
        ? null
        : maximumExcursionCells / gridHeight,
    preSeparationApexStep,
    descentStartStep,
    coherentElevatedWaxMass,
    coherentElevatedWaxMassFraction:
      coherentElevatedWaxMass === null ||
      !Number.isFinite(initialWaxMass) ||
      initialWaxMass <= 0
        ? null
        : coherentElevatedWaxMass / initialWaxMass,
    minimumNeckWidthBeforeSeparation: minimumNeckWidth,
    separationMotionPhase,
    motionPhaseEvidenceSteps,
  };
};

// ---------------------------------------------------------------------------
// Metric bands and aggregation.
// ---------------------------------------------------------------------------

export const percentileOf = (
  sorted: readonly number[],
  fraction: number,
): number => {
  if (sorted.length === 0) return 0;
  const position = (sorted.length - 1) * fraction;
  const lower = sorted[Math.floor(position)] ?? 0;
  const upper = sorted[Math.ceil(position)] ?? lower;
  return lower + (upper - lower) * (position - Math.floor(position));
};

export const buildMetricBand = (
  values: readonly number[],
): Phase3RegressionMetricBand => {
  const finiteValues = values.filter(Number.isFinite);
  const sorted = [...finiteValues].sort((left, right) => left - right);
  return {
    sampleCount: sorted.length,
    minimum: sorted[0] ?? Number.NaN,
    median: percentileOf(sorted, 0.5),
    maximum: sorted.at(-1) ?? Number.NaN,
    p05: percentileOf(sorted, 0.05),
    p95: percentileOf(sorted, 0.95),
  };
};

const nullableBand = (
  reports: readonly Phase3RegressionReport[],
  read: (report: Phase3RegressionReport) => number | null,
): Phase3RegressionMetricBand | null => {
  const values = reports
    .map(read)
    .filter((value): value is number => isFinite(value));
  return values.length === 0 ? null : buildMetricBand(values);
};

const band = (
  reports: readonly Phase3RegressionReport[],
  read: (report: Phase3RegressionReport) => number | null,
): Phase3RegressionMetricBand => {
  const values = reports
    .map(read)
    .filter((value): value is number => isFinite(value));
  if (values.length === 0) {
    throw new Error("Baseline aggregation requires at least one finite value.");
  }
  return buildMetricBand(values);
};

const eventBand = (
  reports: readonly Phase3RegressionReport[],
  read: (report: Phase3RegressionReport) => number | null,
): Phase3RegressionMetricBand | null => {
  const values = reports
    .map(read)
    .filter((value): value is number => isFinite(value));
  return values.length === 0 ? null : buildMetricBand(values);
};

const countMotionPhases = (
  reports: readonly Phase3RegressionReport[],
): Record<SeparationMotionPhase, number> => ({
  rising: reports.filter(
    (report) => report.events.separationMotionPhase === "rising",
  ).length,
  "near-apex": reports.filter(
    (report) => report.events.separationMotionPhase === "near-apex",
  ).length,
  descending: reports.filter(
    (report) => report.events.separationMotionPhase === "descending",
  ).length,
  unknown: reports.filter(
    (report) => report.events.separationMotionPhase === "unknown",
  ).length,
});

export const aggregatePhase3RegressionBaseline = (input: {
  reports: readonly Phase3RegressionReport[];
  provenance: Phase3RegressionProvenance;
  humanVerified?: boolean;
  thresholds?: Phase3RegressionThresholds;
  generatedAt?: string;
}): Phase3RegressionBaseline => {
  const { reports, provenance, thresholds, generatedAt } = input;
  if (reports.length === 0) {
    throw new Error("At least one report is required to build a baseline.");
  }
  return {
    schemaVersion: PHASE3_REGRESSION_SCHEMA_VERSION,
    kind: "phase3-regression-baseline",
    generatedAt: generatedAt ?? new Date().toISOString(),
    provenance,
    runCount: reports.length,
    humanVerified: input.humanVerified ?? false,
    thresholds: thresholds ?? DEFAULT_PHASE3_REGRESSION_THRESHOLDS,
    eventDetector:
      reports[0]?.eventDetector ?? DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG,
    numeric: {
      phaseMassDrift: band(reports, (r) => r.final.phaseMassDrift),
      phaseMinimum: band(reports, (r) => r.final.minimumPhase),
      phaseMaximum: band(reports, (r) => r.final.maximumPhase),
      temperatureMinimum: band(reports, (r) => r.final.minimumTemperature),
      temperatureMaximum: band(reports, (r) => r.final.maximumTemperature),
      maximumSpeed: band(reports, (r) => r.final.maximumSpeed),
      gpuStepMilliseconds: nullableBand(
        reports,
        (r) => r.final.gpuStepMilliseconds,
      ),
      gpuCapacityStepsPerSecond: nullableBand(
        reports,
        (r) => r.final.gpuCapacityStepsPerSecond,
      ),
      physicalStepsPerSecond: band(
        reports,
        (r) => r.final.physicalStepsPerSecond,
      ),
      displayFps: band(reports, (r) => r.final.displayFps),
      fieldMemoryBytes: nullableBand(reports, (r) => r.final.fieldMemoryBytes),
    },
    massProjection: {
      targetWaxMass: band(reports, (r) => r.massProjection.targetWaxMass),
      maximumPreProjectionError: band(
        reports,
        (r) => r.massProjection.maximumPreProjectionError,
      ),
      maximumCorrectionApplied: band(
        reports,
        (r) => r.massProjection.maximumCorrectionApplied,
      ),
      cumulativeBottomRefillApplied: band(
        reports,
        (r) => r.massProjection.cumulativeBottomRefillApplied,
      ),
      cumulativeInterfaceTransferPositive: band(
        reports,
        (r) => r.massProjection.cumulativeInterfaceTransferPositive,
      ),
      cumulativeInterfaceTransferNegative: band(
        reports,
        (r) => r.massProjection.cumulativeInterfaceTransferNegative,
      ),
      projectionCount: band(reports, (r) => r.massProjection.projectionCount),
    },
    events: {
      separationStep: eventBand(reports, (r) => r.events.separationStep),
      riseStep: eventBand(reports, (r) => r.events.riseStep),
      maximumPreSeparationUpwardExcursionCells: eventBand(
        reports,
        (r) => r.events.maximumPreSeparationUpwardExcursionCells,
      ),
      coherentElevatedWaxMassFraction: eventBand(
        reports,
        (r) => r.events.coherentElevatedWaxMassFraction,
      ),
      neckStep: eventBand(reports, (r) => r.events.neckStep),
      minimumNeckWidthBeforeSeparation: eventBand(
        reports,
        (r) => r.events.minimumNeckWidthBeforeSeparation,
      ),
      separationMotionPhase: countMotionPhases(reports),
    },
  };
};

// ---------------------------------------------------------------------------
// Comparison.
// ---------------------------------------------------------------------------

const relativeWorse = (
  observed: number,
  baseline: number,
  fraction: number,
): boolean => {
  if (!Number.isFinite(baseline) || baseline === 0) return false;
  return observed >= baseline * (1 + fraction);
};

const eventVerdict = (
  observed: number | null,
  baseline: Phase3RegressionMetricBand | null,
  thresholds: Phase3RegressionThresholds,
  required: boolean,
): RegressionVerdict => {
  if (!isFinite(observed)) {
    return required ? "Fail" : "Unavailable";
  }
  if (baseline === null) return "Unavailable";
  if (baseline.median <= 0) return "Unavailable";
  const deviation = Math.abs(observed - baseline.median) / baseline.median;
  if (deviation <= thresholds.eventStepTolerance.passFraction) return "Pass";
  if (deviation <= thresholds.eventStepTolerance.warningFraction) {
    return "Warning";
  }
  return "Fail";
};

/**
 * Upward-excursion comparison. A v1 report (no excursion fields) is
 * Unavailable; a v2 report with no detected excursion is a Fail (separation
 * without meaningful coherent rise is a numerical split). Detected excursions
 * are compared against the baseline minimum with an absolute floor.
 */
const excursionVerdict = (
  excursionCells: number | null,
  baseline: Phase3RegressionMetricBand | null,
  floorCells: number,
  firstExcursionStep: number | null,
  schemaVersion: number,
): RegressionVerdict => {
  if (schemaVersion < 2) return "Unavailable";
  if (!isFinite(excursionCells) || firstExcursionStep === null) return "Fail";
  if (baseline === null) return "Unavailable";
  const reference = Math.max(baseline.minimum, floorCells);
  if (reference <= 0) return "Unavailable";
  if (excursionCells < reference * 0.6) return "Fail";
  if (excursionCells < reference * 0.8) return "Warning";
  return "Pass";
};

/**
 * Coherent elevated-mass comparison, mirroring the excursion envelope with an
 * absolute floor to avoid absurd relative judgments near zero.
 */
const massFractionVerdict = (
  massFraction: number | null,
  baseline: Phase3RegressionMetricBand | null,
  floorFraction: number,
  coherentMass: number | null,
  schemaVersion: number,
): RegressionVerdict => {
  if (schemaVersion < 2) return "Unavailable";
  if (!isFinite(massFraction) || !isFinite(coherentMass) || coherentMass <= 0) {
    return "Fail";
  }
  if (baseline === null) return "Unavailable";
  const reference = Math.max(baseline.minimum, floorFraction);
  if (reference <= 0) return "Unavailable";
  if (massFraction < reference * 0.6) return "Fail";
  if (massFraction < reference * 0.8) return "Warning";
  return "Pass";
};

const booleanReviewVerdict = (
  observed: boolean | null,
  reviewed: boolean,
): RegressionVerdict => {
  if (observed === false) return "Fail";
  if (observed === true) return "Pass";
  return reviewed ? "Unavailable" : "Unavailable";
};

const format = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value)
    ? "Unavailable"
    : value.toExponential(3);

const thresholdCheck = (
  key: string,
  observed: number | null,
  warning: number,
  fail: number,
  direction: "upper" | "lower",
): Phase3RegressionCheck => {
  if (!isFinite(observed)) {
    return {
      key,
      status: "Fail",
      observed: "non-finite / missing",
      expected: `within [${warning}, ${fail}]`,
    };
  }
  const exceeds = (limit: number): boolean =>
    direction === "upper" ? observed > limit : observed < limit;
  const status = exceeds(fail) ? "Fail" : exceeds(warning) ? "Warning" : "Pass";
  return {
    key,
    status,
    observed: format(observed),
    expected: `${direction === "upper" ? "≤" : "≥"} ${warning} (warn), ${
      direction === "upper" ? "≤" : "≥"
    } ${fail} (fail)`,
  };
};

export const comparePhase3Regression = (input: {
  report: Phase3RegressionReport;
  baseline: Phase3RegressionBaseline;
}): Phase3RegressionVerdict => {
  const { report, baseline } = input;
  const thresholds = baseline.thresholds;

  // Non-comparable configuration guards.
  const nonComparableReasons: string[] = [];
  if (
    report.provenance.grid.width !== baseline.provenance.grid.width ||
    report.provenance.grid.height !== baseline.provenance.grid.height
  ) {
    nonComparableReasons.push("grid dimensions differ");
  }
  if (
    (report.provenance.qualityTier ?? "low") !==
    (baseline.provenance.qualityTier ?? "low")
  ) {
    nonComparableReasons.push("quality tier differs");
  }
  if (
    (report.provenance.veryLowPreset ?? null) !==
    (baseline.provenance.veryLowPreset ?? null)
  ) {
    nonComparableReasons.push("Very Low preset differs");
  }
  if (
    report.provenance.temperatureTransportScheme !==
    baseline.provenance.temperatureTransportScheme
  ) {
    nonComparableReasons.push("temperature transport scheme differs");
  }
  if (
    report.provenance.distributionPrecision !==
    baseline.provenance.distributionPrecision
  ) {
    nonComparableReasons.push("distribution precision differs");
  }
  if (
    report.provenance.parameterRetimingMultiplier !==
    baseline.provenance.parameterRetimingMultiplier
  ) {
    nonComparableReasons.push("parameter retiming multiplier differs");
  }
  if (
    report.provenance.bottomWettingModel !==
    baseline.provenance.bottomWettingModel
  ) {
    nonComparableReasons.push("bottom wetting model differs");
  }
  if (
    report.provenance.waxMassProjectionInterval !==
    baseline.provenance.waxMassProjectionInterval
  ) {
    nonComparableReasons.push("mass projection interval differs");
  }

  // Seeded thermal asymmetry changes the initial temperature field, so a run
  // is only comparable to a baseline with the same mode. For two seeded runs,
  // amplitude and seed must both be present and valid (a missing or invalid
  // field is never defaulted) and must match; a multi-seed evaluation is a
  // separate, explicit evaluation type.
  const reportPerturbationMode =
    report.provenance.initialPerturbationMode ?? "off";
  const baselinePerturbationMode =
    baseline.provenance.initialPerturbationMode ?? "off";
  if (reportPerturbationMode !== baselinePerturbationMode) {
    nonComparableReasons.push("initial perturbation mode differs");
  } else if (reportPerturbationMode === "seeded-thermal") {
    const reportAmplitude = report.provenance.initialPerturbationAmplitude;
    const baselineAmplitude = baseline.provenance.initialPerturbationAmplitude;
    const reportSeed = report.provenance.seed;
    const baselineSeed = baseline.provenance.seed;
    const validSeed = (value: unknown): value is number =>
      typeof value === "number" &&
      Number.isInteger(value) &&
      value >= 0 &&
      value <= 0xffffffff;
    if (
      !isValidPerturbationAmplitude(reportAmplitude) ||
      !isValidPerturbationAmplitude(baselineAmplitude) ||
      !validSeed(reportSeed) ||
      !validSeed(baselineSeed)
    ) {
      nonComparableReasons.push("seeded perturbation provenance is incomplete");
    } else {
      if (reportAmplitude !== baselineAmplitude) {
        nonComparableReasons.push("initial perturbation amplitude differs");
      }
      if (reportSeed !== baselineSeed) {
        nonComparableReasons.push("initial perturbation seed differs");
      }
    }
  }

  // Unconditional failures independent of the envelope.
  const unconditional: Phase3RegressionCheck[] = [];
  if ((report.errors.webGpuValidationErrors ?? 0) > 0) {
    unconditional.push({
      key: "webgpu-validation-error",
      status: "Fail",
      observed: String(report.errors.webGpuValidationErrors),
      expected: "0",
    });
  }
  if (report.errors.deviceLost) {
    unconditional.push({
      key: "device-lost",
      status: "Fail",
      observed: "true",
      expected: "false",
    });
  }
  if ((report.final.nonFiniteCellCount ?? 1) > 0) {
    unconditional.push({
      key: "non-finite-cells",
      status: "Fail",
      observed: String(report.final.nonFiniteCellCount ?? "missing"),
      expected: "0",
    });
  }
  if (
    report.final.finiteSampleCount !== null &&
    report.final.finiteSampleCount !== undefined &&
    report.final.finiteSampleCount <= 0
  ) {
    unconditional.push({
      key: "finite-sample-count",
      status: "Fail",
      observed: "0",
      expected: "> 0",
    });
  }

  const numericChecks: Phase3RegressionCheck[] = [
    thresholdCheck(
      "|phaseMassDrift|",
      report.final.phaseMassDrift === null
        ? null
        : Math.abs(report.final.phaseMassDrift),
      thresholds.phaseMassDrift.warning,
      thresholds.phaseMassDrift.fail,
      "upper",
    ),
    thresholdCheck(
      "phase minimum",
      report.final.minimumPhase,
      thresholds.phaseMinimum.warning,
      thresholds.phaseMinimum.fail,
      "lower",
    ),
    thresholdCheck(
      "phase maximum",
      report.final.maximumPhase,
      thresholds.phaseMaximum.warning,
      thresholds.phaseMaximum.fail,
      "upper",
    ),
    thresholdCheck(
      "temperature minimum",
      report.final.minimumTemperature,
      thresholds.temperatureMinimum.warning,
      thresholds.temperatureMinimum.fail,
      "lower",
    ),
    thresholdCheck(
      "temperature maximum",
      report.final.maximumTemperature,
      thresholds.temperatureMaximum.warning,
      thresholds.temperatureMaximum.fail,
      "upper",
    ),
    thresholdCheck(
      "maximum speed",
      report.final.maximumSpeed,
      thresholds.maximumSpeed.warning,
      thresholds.maximumSpeed.fail,
      "upper",
    ),
  ];

  const massProjectionChecks: Phase3RegressionCheck[] = [
    multiplierCheck(
      "max pre-projection error",
      report.massProjection.maximumPreProjectionError,
      baseline.massProjection.maximumPreProjectionError,
      thresholds.massProjection,
      thresholds.massProjection.absoluteFloors.maximumPreProjectionError,
    ),
    multiplierCheck(
      "max correction applied",
      report.massProjection.maximumCorrectionApplied,
      baseline.massProjection.maximumCorrectionApplied,
      thresholds.massProjection,
      thresholds.massProjection.absoluteFloors.maximumCorrectionApplied,
    ),
    multiplierCheck(
      "cumulative bottom refill",
      report.massProjection.cumulativeBottomRefillApplied,
      baseline.massProjection.cumulativeBottomRefillApplied,
      thresholds.massProjection,
      thresholds.massProjection.absoluteFloors.cumulativeBottomRefill,
    ),
    multiplierCheck(
      "cumulative interface transfer (+)",
      report.massProjection.cumulativeInterfaceTransferPositive,
      baseline.massProjection.cumulativeInterfaceTransferPositive,
      thresholds.massProjection,
      thresholds.massProjection.absoluteFloors.cumulativeInterfaceTransfer,
    ),
    multiplierCheck(
      "cumulative interface transfer (−)",
      report.massProjection.cumulativeInterfaceTransferNegative,
      baseline.massProjection.cumulativeInterfaceTransferNegative,
      thresholds.massProjection,
      thresholds.massProjection.absoluteFloors.cumulativeInterfaceTransfer,
    ),
  ];

  const detector = baseline.eventDetector;

  const events: Phase3RegressionCheck[] = [
    {
      key: "complete separation (3 consecutive samples)",
      status: eventVerdict(
        report.events.separationStep,
        baseline.events.separationStep,
        thresholds,
        true,
      ),
      observed: String(report.events.separationStep ?? "not observed"),
      expected: baseline.events.separationStep
        ? `median ${baseline.events.separationStep.median} ±20%`
        : "no baseline",
    },
    {
      key: "coherent upward excursion",
      status: excursionVerdict(
        report.events.maximumPreSeparationUpwardExcursionCells,
        baseline.events.maximumPreSeparationUpwardExcursionCells,
        detector.upwardExcursionFloorCells,
        report.events.firstUpwardExcursionStep,
        report.schemaVersion,
      ),
      observed: String(
        report.events.maximumPreSeparationUpwardExcursionCells ?? "none",
      ),
      expected: "≥ 80% of baseline minimum (warn) / ≥ 60% (fail), with floor",
    },
    {
      key: "coherent elevated Wax mass",
      status: massFractionVerdict(
        report.events.coherentElevatedWaxMassFraction,
        baseline.events.coherentElevatedWaxMassFraction,
        detector.coherentMassFloorFraction,
        report.events.coherentElevatedWaxMass,
        report.schemaVersion,
      ),
      observed: String(report.events.coherentElevatedWaxMassFraction ?? "none"),
      expected: "≥ 80% of baseline minimum (warn) / ≥ 60% (fail), with floor",
    },
    {
      key: "neck formation before separation",
      status: report.events.neckStep === null ? "Fail" : "Pass",
      observed: String(report.events.neckStep ?? "not observed"),
      expected: "observed before separation",
    },
    {
      key: "separation motion phase",
      status:
        report.events.separationMotionPhase === "unknown"
          ? "Unavailable"
          : "Pass",
      observed: report.events.separationMotionPhase,
      expected: "rising, near-apex, or descending",
    },
  ];

  const followUpChecks: Phase3RegressionCheck[] = [
    {
      key: "post-separation rise",
      status:
        report.events.postSeparationRiseStep === null ? "Unavailable" : "Pass",
      observed: String(report.events.postSeparationRiseStep ?? "not observed"),
      expected: "optional — never fails the baseline",
    },
    {
      key: "fall / reconnection / cycle",
      status: report.events.reconnectionStep === null ? "Unavailable" : "Pass",
      observed: String(report.events.reconnectionStep ?? "not observed"),
      expected: "optional — follow-up outcome",
    },
  ];

  const humanChecks: Phase3RegressionCheck[] = [
    {
      key: "human review completed",
      status: report.humanVerification.reviewed ? "Pass" : "Unavailable",
      observed: report.humanVerification.reviewed ? "reviewed" : "not reviewed",
      expected: "explicit human review required",
    },
    {
      key: "coherent upward excursion observed",
      status: booleanReviewVerdict(
        report.humanVerification.observedCoherentUpwardExcursion,
        report.humanVerification.reviewed,
      ),
      observed: String(
        report.humanVerification.observedCoherentUpwardExcursion ?? "unset",
      ),
      expected: "true (false fails)",
    },
    {
      key: "neck formation observed",
      status: booleanReviewVerdict(
        report.humanVerification.observedNeckFormation,
        report.humanVerification.reviewed,
      ),
      observed: String(
        report.humanVerification.observedNeckFormation ?? "unset",
      ),
      expected: "true (false fails)",
    },
    {
      key: "complete separation observed",
      status: booleanReviewVerdict(
        report.humanVerification.observedCompleteSeparation,
        report.humanVerification.reviewed,
      ),
      observed: String(
        report.humanVerification.observedCompleteSeparation ?? "unset",
      ),
      expected: "true (false fails)",
    },
  ];

  const performanceChecks: Phase3RegressionCheck[] = [];
  const gpuFingerprintMismatch =
    report.provenance.gpu.vendor !== baseline.provenance.gpu.vendor ||
    report.provenance.gpu.architecture !== baseline.provenance.gpu.architecture;
  if (gpuFingerprintMismatch) {
    performanceChecks.push({
      key: "adapter fingerprint",
      status: "Unavailable",
      observed: `${report.provenance.gpu.vendor} / ${report.provenance.gpu.architecture}`,
      expected: `${baseline.provenance.gpu.vendor} / ${baseline.provenance.gpu.architecture}`,
    });
  } else if (baseline.numeric.gpuStepMilliseconds !== null) {
    const observed = report.final.gpuStepMilliseconds;
    if (isFinite(observed)) {
      const base = baseline.numeric.gpuStepMilliseconds.median;
      const status = relativeWorse(
        observed,
        base,
        thresholds.performance.failFraction,
      )
        ? "Fail"
        : relativeWorse(observed, base, thresholds.performance.warningFraction)
          ? "Warning"
          : "Pass";
      performanceChecks.push({
        key: "GPU step time",
        status,
        observed: format(observed),
        expected: `≤ ${base.toExponential(3)} +10% (warn) / +20% (fail)`,
      });
    }
  } else {
    performanceChecks.push({
      key: "GPU step time",
      status: "Unavailable",
      observed: "no timestamp queries",
      expected: "baseline unavailable",
    });
  }
  if (baseline.numeric.gpuCapacityStepsPerSecond !== null) {
    const observed = report.final.gpuCapacityStepsPerSecond;
    if (isFinite(observed)) {
      const base = baseline.numeric.gpuCapacityStepsPerSecond.median;
      const status =
        observed <= base * (1 - thresholds.performance.failFraction)
          ? "Fail"
          : observed <= base * (1 - thresholds.performance.warningFraction)
            ? "Warning"
            : "Pass";
      performanceChecks.push({
        key: "GPU capacity",
        status,
        observed: format(observed),
        expected: `≥ ${base.toExponential(3)} −10% (warn) / −20% (fail)`,
      });
    }
  }
  if (baseline.numeric.physicalStepsPerSecond !== null) {
    const observed = report.final.physicalStepsPerSecond;
    if (isFinite(observed)) {
      const base = baseline.numeric.physicalStepsPerSecond.median;
      const status =
        observed <= base * (1 - thresholds.performance.failFraction)
          ? "Fail"
          : observed <= base * (1 - thresholds.performance.warningFraction)
            ? "Warning"
            : "Pass";
      performanceChecks.push({
        key: "physical steps/s",
        status,
        observed: format(observed),
        expected: `≥ ${base.toExponential(3)} −10% (warn) / −20% (fail)`,
      });
    }
  }
  // Field memory is judged in the performance section so a missing value never
  // fails the numerical verdict. A baseline without field memory is
  // Unavailable rather than a pass.
  if (baseline.numeric.fieldMemoryBytes === null) {
    performanceChecks.push({
      key: "field memory",
      status: "Unavailable",
      observed: isFinite(report.final.fieldMemoryBytes)
        ? format(report.final.fieldMemoryBytes)
        : "not recorded",
      expected: "baseline unavailable",
    });
  } else {
    const observed = report.final.fieldMemoryBytes;
    if (isFinite(observed)) {
      const base = baseline.numeric.fieldMemoryBytes.median;
      const status = relativeWorse(
        observed,
        base,
        thresholds.performance.failFraction,
      )
        ? "Fail"
        : relativeWorse(observed, base, thresholds.performance.warningFraction)
          ? "Warning"
          : "Pass";
      performanceChecks.push({
        key: "field memory",
        status,
        observed: format(observed),
        expected: `≤ ${base.toExponential(3)} +10% (warn) / +20% (fail)`,
      });
    } else {
      performanceChecks.push({
        key: "field memory",
        status: "Unavailable",
        observed: "not recorded",
        expected: "finite resident field memory",
      });
    }
  }

  const sectionStatus = (checks: Phase3RegressionCheck[]): RegressionVerdict =>
    worstRegressionVerdict(...checks.map((check) => check.status));

  const comparable = nonComparableReasons.length === 0;
  const numerical = sectionStatus([...unconditional, ...numericChecks]);
  const massProjection = sectionStatus(massProjectionChecks);
  const eventSection = sectionStatus(events);
  const human = sectionStatus(humanChecks);
  const performance = sectionStatus(performanceChecks);
  const followUp = sectionStatus(followUpChecks);

  return {
    comparable,
    nonComparableReasons,
    // Performance and optional follow-up outcomes are judged in their own
    // sections and never fail the numerical/event verdict. A different adapter
    // must never fail the numerical verdict either.
    overall: comparable
      ? worstRegressionVerdict(numerical, massProjection, eventSection, human)
      : "Unavailable",
    numerical: {
      status: numerical,
      checks: [...unconditional, ...numericChecks],
    },
    massProjection: { status: massProjection, checks: massProjectionChecks },
    events: { status: eventSection, checks: events },
    human: { status: human, checks: humanChecks },
    performance: { status: performance, checks: performanceChecks },
    followUp: { status: followUp, checks: followUpChecks },
  };
};

const multiplierCheck = (
  key: string,
  observed: number | null,
  baseline: Phase3RegressionMetricBand,
  thresholds: Phase3RegressionThresholds["massProjection"],
  floor: number,
): Phase3RegressionCheck => {
  if (!isFinite(observed)) {
    return {
      key,
      status: "Fail",
      observed: "non-finite / missing",
      expected: "finite",
    };
  }
  const reference = Math.max(baseline.median, floor);
  const warningLimit = reference * thresholds.warningMultiplier;
  const failLimit = reference * thresholds.failMultiplier;
  const status =
    observed > failLimit
      ? "Fail"
      : observed > warningLimit
        ? "Warning"
        : "Pass";
  return {
    key,
    status,
    observed: format(observed),
    expected: `≤ max(2× median, 2× floor) warn / max(4× median, 4× floor) fail`,
  };
};

// ---------------------------------------------------------------------------
// Encoding / validation / migration.
// ---------------------------------------------------------------------------

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const migrateReportV1 = (
  parsed: Record<string, unknown>,
): Phase3RegressionReport => {
  const legacyEvents = (parsed.events ?? {}) as Record<string, unknown>;
  const riseStep =
    typeof legacyEvents.riseStep === "number" ? legacyEvents.riseStep : null;
  return {
    schemaVersion: 2,
    kind: "phase3-regression-report",
    provenance: parsed.provenance as Phase3RegressionProvenance,
    canonicalMatch: parsed.canonicalMatch === true,
    canonicalMismatches:
      (parsed.canonicalMismatches as Phase3RegressionConfigMismatch[]) ?? [],
    errors: parsed.errors as Phase3RegressionReport["errors"],
    final: {
      ...(parsed.final as Record<string, unknown>),
      residentFieldMemoryBytes: null,
      temporaryDiagnosticMemoryBytes: null,
    } as Phase3RegressionNumericSnapshot,
    checkpoints: (parsed.checkpoints ?? []) as Phase3RegressionCheckpoint[],
    events: {
      bulgeStep:
        legacyEvents.bulgeStep === null
          ? null
          : ((legacyEvents.bulgeStep as number | null) ?? null),
      neckStep: legacyEvents.neckStep as number | null,
      separationStep: legacyEvents.separationStep as number | null,
      riseStep,
      postSeparationRiseStep: riseStep,
      fallStep: legacyEvents.fallStep as number | null,
      reconnectionStep: legacyEvents.reconnectionStep as number | null,
      cycleStep: legacyEvents.cycleStep as number | null,
      maximumInterfaceHeight: legacyEvents.maximumInterfaceHeight as
        number | null,
      verticalShift: legacyEvents.verticalShift as number | null,
      detachedWaxMass: legacyEvents.detachedWaxMass as number | null,
      carrierSeparationState:
        (legacyEvents.carrierSeparationState as
          "separated" | "connected" | "unknown") ?? "unknown",
      firstUpwardExcursionStep: null,
      maximumPreSeparationUpwardExcursionCells: null,
      maximumPreSeparationUpwardExcursionFraction: null,
      preSeparationApexStep: null,
      descentStartStep: null,
      coherentElevatedWaxMass: null,
      coherentElevatedWaxMassFraction: null,
      minimumNeckWidthBeforeSeparation: null,
      separationMotionPhase: "unknown",
      motionPhaseEvidenceSteps: [],
    },
    massProjection: parsed.massProjection as Phase3RegressionMassProjection,
    humanVerification: { ...DEFAULT_PHASE3_HUMAN_VERIFICATION },
    eventDetector: { ...DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG },
  };
};

const migrateBaselineV1 = (
  parsed: Record<string, unknown>,
): Phase3RegressionBaseline => {
  const legacyEvents = (parsed.events ?? {}) as Record<string, unknown>;
  const runCount = typeof parsed.runCount === "number" ? parsed.runCount : 1;
  return {
    schemaVersion: 2,
    kind: "phase3-regression-baseline",
    generatedAt: String(parsed.generatedAt ?? new Date().toISOString()),
    provenance: parsed.provenance as Phase3RegressionProvenance,
    runCount,
    humanVerified: parsed.humanVerified === true,
    thresholds:
      (parsed.thresholds as Phase3RegressionThresholds) ??
      DEFAULT_PHASE3_REGRESSION_THRESHOLDS,
    eventDetector: { ...DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG },
    numeric: parsed.numeric as Phase3RegressionBaseline["numeric"],
    massProjection:
      parsed.massProjection as Phase3RegressionBaseline["massProjection"],
    events: {
      separationStep:
        (legacyEvents.separationStep as Phase3RegressionMetricBand | null) ??
        null,
      riseStep:
        (legacyEvents.riseStep as Phase3RegressionMetricBand | null) ?? null,
      maximumPreSeparationUpwardExcursionCells: null,
      coherentElevatedWaxMassFraction: null,
      neckStep: null,
      minimumNeckWidthBeforeSeparation: null,
      separationMotionPhase: {
        rising: 0,
        "near-apex": 0,
        descending: 0,
        unknown: runCount,
      },
    },
  };
};

export function validatePhase3RegressionReport(
  value: unknown,
): asserts value is Phase3RegressionReport {
  if (!isRecord(value)) {
    throw new Error("Regression report must be an object.");
  }
  if (value.schemaVersion !== PHASE3_REGRESSION_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported regression report schema version: ${String(value.schemaVersion)}.`,
    );
  }
  if (value.kind !== "phase3-regression-report") {
    throw new Error("Not a Phase 3 regression report.");
  }
  const provenance = value.provenance;
  if (!isRecord(provenance)) {
    throw new Error("Regression report provenance is missing.");
  }
}

export const encodePhase3RegressionReport = (
  report: Phase3RegressionReport,
): string => JSON.stringify(report, null, 2);

export const decodePhase3RegressionReport = (
  encoded: string,
): Phase3RegressionReport => {
  const parsed: unknown = JSON.parse(encoded);
  if (!isRecord(parsed))
    throw new Error("Regression report must be an object.");
  if (parsed.schemaVersion === 1) return migrateReportV1(parsed);
  validatePhase3RegressionReport(parsed);
  return parsed as Phase3RegressionReport;
};

export function validatePhase3RegressionBaseline(
  value: unknown,
): asserts value is Phase3RegressionBaseline {
  if (!isRecord(value)) {
    throw new Error("Regression baseline must be an object.");
  }
  if (value.schemaVersion !== PHASE3_REGRESSION_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported regression baseline schema version: ${String(value.schemaVersion)}.`,
    );
  }
  if (value.kind !== "phase3-regression-baseline") {
    throw new Error("Not a Phase 3 regression baseline.");
  }
  if (!Number.isInteger(value.runCount) || (value.runCount as number) < 1) {
    throw new Error("Regression baseline runCount must be a positive integer.");
  }
}

export const encodePhase3RegressionBaseline = (
  baseline: Phase3RegressionBaseline,
): string => JSON.stringify(baseline, null, 2);

export const decodePhase3RegressionBaseline = (
  encoded: string,
): Phase3RegressionBaseline => {
  const parsed: unknown = JSON.parse(encoded);
  if (!isRecord(parsed))
    throw new Error("Regression baseline must be an object.");
  if (parsed.schemaVersion === 1) return migrateBaselineV1(parsed);
  validatePhase3RegressionBaseline(parsed);
  return parsed as Phase3RegressionBaseline;
};
