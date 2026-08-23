import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Aggregates several Phase 3 regression reports into a versioned baseline.
 * Usage:
 *   node tools/phase3-regression-baseline.mjs run1.json run2.json run3.json \
 *     [--human-verified] [--out baseline.json]
 *
 * This mirrors `aggregatePhase3RegressionBaseline` in
 * src/simulation/phase-field/phase3-regression.ts; it is a small JS reimplementation
 * so the reproducible CLI step does not require a build.
 */

const args = process.argv.slice(2);
const humanVerified = args.includes("--human-verified");
const outIndex = args.indexOf("--out");
const outPath =
  outIndex >= 0
    ? path.resolve(args[outIndex + 1])
    : "test-results/playwright/phase3-regression-baseline.json";
const reportPaths = args
  .filter(
    (arg, index) =>
      arg !== "--human-verified" &&
      !(outIndex >= 0 && (index === outIndex || index === outIndex + 1)),
  )
  .map((arg) => path.resolve(arg));
if (reportPaths.length === 0) {
  throw new Error("Provide at least one regression report path.");
}

const reports = await Promise.all(
  reportPaths.map(async (reportPath) =>
    JSON.parse(await readFile(reportPath, "utf8")),
  ),
);
for (const report of reports) {
  if (report.kind !== "phase3-regression-report") {
    throw new Error("One of the inputs is not a Phase 3 regression report.");
  }
}

const percentile = (sorted, fraction) => {
  if (sorted.length === 0) return Number.NaN;
  const position = (sorted.length - 1) * fraction;
  const lower = sorted[Math.floor(position)];
  const upper = sorted[Math.ceil(position)];
  return lower + (upper - lower) * (position - Math.floor(position));
};
const band = (values) => {
  const sorted = values
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  return {
    sampleCount: sorted.length,
    minimum: sorted[0],
    median: percentile(sorted, 0.5),
    maximum: sorted.at(-1),
    p05: percentile(sorted, 0.05),
    p95: percentile(sorted, 0.95),
  };
};
const requiredBand = (read) => {
  const values = reports.map(read).filter(Number.isFinite);
  if (values.length === 0) {
    throw new Error("A required metric has no finite samples.");
  }
  return band(values);
};
const optionalBand = (read) => {
  const values = reports.map(read).filter(Number.isFinite);
  return values.length === 0 ? null : band(values);
};

const DEFAULT_THRESHOLDS = {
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

const DEFAULT_EVENT_DETECTOR = {
  coherentMassFraction: 0.05,
  upwardExcursionCells: 4,
  apexDeadBandCells: 2,
  directionConfirmationSamples: 2,
  motionPhaseWindowSamples: 5,
  upwardExcursionFloorCells: 1,
  coherentMassFloorFraction: 0.01,
};

const countMotionPhases = () => ({
  rising: reports.filter((r) => r.events.separationMotionPhase === "rising")
    .length,
  "near-apex": reports.filter(
    (r) => r.events.separationMotionPhase === "near-apex",
  ).length,
  descending: reports.filter(
    (r) => r.events.separationMotionPhase === "descending",
  ).length,
  unknown: reports.filter((r) => r.events.separationMotionPhase === "unknown")
    .length,
});

const baseline = {
  schemaVersion: 2,
  kind: "phase3-regression-baseline",
  generatedAt: new Date().toISOString(),
  provenance: reports[0].provenance,
  runCount: reports.length,
  humanVerified,
  thresholds: DEFAULT_THRESHOLDS,
  eventDetector: reports[0].eventDetector ?? DEFAULT_EVENT_DETECTOR,
  numeric: {
    phaseMassDrift: requiredBand((r) => r.final.phaseMassDrift),
    phaseMinimum: requiredBand((r) => r.final.minimumPhase),
    phaseMaximum: requiredBand((r) => r.final.maximumPhase),
    temperatureMinimum: requiredBand((r) => r.final.minimumTemperature),
    temperatureMaximum: requiredBand((r) => r.final.maximumTemperature),
    maximumSpeed: requiredBand((r) => r.final.maximumSpeed),
    gpuStepMilliseconds: optionalBand((r) => r.final.gpuStepMilliseconds),
    gpuCapacityStepsPerSecond: optionalBand(
      (r) => r.final.gpuCapacityStepsPerSecond,
    ),
    physicalStepsPerSecond: requiredBand((r) => r.final.physicalStepsPerSecond),
    displayFps: requiredBand((r) => r.final.displayFps),
    fieldMemoryBytes: optionalBand((r) => r.final.fieldMemoryBytes),
  },
  massProjection: {
    targetWaxMass: requiredBand((r) => r.massProjection.targetWaxMass),
    maximumPreProjectionError: requiredBand(
      (r) => r.massProjection.maximumPreProjectionError,
    ),
    maximumCorrectionApplied: requiredBand(
      (r) => r.massProjection.maximumCorrectionApplied,
    ),
    cumulativeBottomRefillApplied: requiredBand(
      (r) => r.massProjection.cumulativeBottomRefillApplied,
    ),
    cumulativeInterfaceTransferPositive: requiredBand(
      (r) => r.massProjection.cumulativeInterfaceTransferPositive,
    ),
    cumulativeInterfaceTransferNegative: requiredBand(
      (r) => r.massProjection.cumulativeInterfaceTransferNegative,
    ),
    projectionCount: requiredBand((r) => r.massProjection.projectionCount),
  },
  events: {
    separationStep: optionalBand((r) => r.events.separationStep),
    riseStep: optionalBand((r) => r.events.riseStep),
    maximumPreSeparationUpwardExcursionCells: optionalBand(
      (r) => r.events.maximumPreSeparationUpwardExcursionCells,
    ),
    coherentElevatedWaxMassFraction: optionalBand(
      (r) => r.events.coherentElevatedWaxMassFraction,
    ),
    neckStep: optionalBand((r) => r.events.neckStep),
    minimumNeckWidthBeforeSeparation: optionalBand(
      (r) => r.events.minimumNeckWidthBeforeSeparation,
    ),
    separationMotionPhase: countMotionPhases(),
  },
};

await writeFile(outPath, `${JSON.stringify(baseline, null, 2)}\n`, "utf8");
process.stdout.write(
  `${JSON.stringify({ outPath, runCount: reports.length, humanVerified }, null, 2)}\n`,
);
