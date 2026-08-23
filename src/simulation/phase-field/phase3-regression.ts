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
import type {
  Phase3QualityTier,
  VeryLowDerivedParameters,
  VeryLowPreset,
} from "./quality-tier";

export const PHASE3_REGRESSION_SCHEMA_VERSION = 1;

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
}

export interface Phase3RegressionEvents {
  bulgeStep: number | null;
  neckStep: number | null;
  separationStep: number | null;
  riseStep: number | null;
  fallStep: number | null;
  reconnectionStep: number | null;
  cycleStep: number | null;
  maximumInterfaceHeight: number | null;
  verticalShift: number | null;
  detachedWaxMass: number | null;
  carrierSeparationState: "separated" | "connected" | "unknown";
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
  displayFps: number | null;
  fieldMemoryBytes: number | null;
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
}

export interface Phase3RegressionBaseline {
  schemaVersion: number;
  kind: "phase3-regression-baseline";
  generatedAt: string;
  provenance: Phase3RegressionProvenance;
  runCount: number;
  humanVerified: boolean;
  thresholds: Phase3RegressionThresholds;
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
    fieldMemoryBytes: Phase3RegressionMetricBand;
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
  performance: Phase3RegressionSection;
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
  phaseCenterY: number | null;
  initialPhaseCenterY: number | null;
}

const isFinite = (value: number | null | undefined): value is number =>
  value !== null && value !== undefined && Number.isFinite(value);

export const detectPhase3RegressionEvents = (
  samples: readonly Phase3RegressionTimelineSample[],
  gridHeight: number,
): Phase3RegressionEvents => {
  if (
    samples.length === 0 ||
    !Number.isInteger(gridHeight) ||
    gridHeight <= 0
  ) {
    return {
      bulgeStep: null,
      neckStep: null,
      separationStep: null,
      riseStep: null,
      fallStep: null,
      reconnectionStep: null,
      cycleStep: null,
      maximumInterfaceHeight: null,
      verticalShift: null,
      detachedWaxMass: null,
      carrierSeparationState: "unknown",
    };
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
  const riseStep =
    riseIndex >= 0 ? (samples[riseIndex]?.simulationStep ?? null) : null;
  const reconnectionStep =
    reconnectionIndex >= 0
      ? (samples[reconnectionIndex]?.simulationStep ?? null)
      : null;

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
    riseStep,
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
      fieldMemoryBytes: band(reports, (r) => r.final.fieldMemoryBytes),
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

  const events: Phase3RegressionCheck[] = [
    {
      key: "first complete separation",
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

  const sectionStatus = (checks: Phase3RegressionCheck[]): RegressionVerdict =>
    worstRegressionVerdict(...checks.map((check) => check.status));

  const comparable = nonComparableReasons.length === 0;
  const numerical = sectionStatus([...unconditional, ...numericChecks]);
  const massProjection = sectionStatus(massProjectionChecks);
  const eventSection = sectionStatus(events);
  const performance = sectionStatus(performanceChecks);

  return {
    comparable,
    nonComparableReasons,
    // Performance is judged in its own section; a different adapter must never
    // fail the numerical verdict.
    overall: comparable
      ? worstRegressionVerdict(numerical, massProjection, eventSection)
      : "Unavailable",
    numerical: {
      status: numerical,
      checks: [...unconditional, ...numericChecks],
    },
    massProjection: { status: massProjection, checks: massProjectionChecks },
    events: { status: eventSection, checks: events },
    performance: { status: performance, checks: performanceChecks },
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
// Encoding / validation.
// ---------------------------------------------------------------------------

export function validatePhase3RegressionReport(
  value: unknown,
): asserts value is Phase3RegressionReport {
  if (typeof value !== "object" || value === null) {
    throw new Error("Regression report must be an object.");
  }
  const report = value as Record<string, unknown>;
  if (report.schemaVersion !== PHASE3_REGRESSION_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported regression report schema version: ${String(report.schemaVersion)}.`,
    );
  }
  if (report.kind !== "phase3-regression-report") {
    throw new Error("Not a Phase 3 regression report.");
  }
  const provenance = report.provenance;
  if (typeof provenance !== "object" || provenance === null) {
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
  validatePhase3RegressionReport(parsed);
  return parsed as Phase3RegressionReport;
};

export function validatePhase3RegressionBaseline(
  value: unknown,
): asserts value is Phase3RegressionBaseline {
  if (typeof value !== "object" || value === null) {
    throw new Error("Regression baseline must be an object.");
  }
  const baseline = value as Record<string, unknown>;
  if (baseline.schemaVersion !== PHASE3_REGRESSION_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported regression baseline schema version: ${String(baseline.schemaVersion)}.`,
    );
  }
  if (baseline.kind !== "phase3-regression-baseline") {
    throw new Error("Not a Phase 3 regression baseline.");
  }
  if (
    !Number.isInteger(baseline.runCount) ||
    (baseline.runCount as number) < 1
  ) {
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
  validatePhase3RegressionBaseline(parsed);
  return parsed as Phase3RegressionBaseline;
};
