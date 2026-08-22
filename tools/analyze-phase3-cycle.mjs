import { readFile } from "node:fs/promises";
import path from "node:path";

import { analyzePhase3Events } from "./phase3-event-analysis.mjs";

const reportPath = path.resolve(
  process.argv[2] ?? "test-results/playwright/phase3-completion.json",
);
const comparisonPath = process.argv[3] ? path.resolve(process.argv[3]) : null;
const operationPath = process.argv[4] ? path.resolve(process.argv[4]) : null;
const report = JSON.parse(await readFile(reportPath, "utf8"));
const samples = Array.isArray(report.samples) ? report.samples : [];
if (samples.length < 2) {
  throw new Error("Phase 3 report needs two or more samples.");
}

const finiteSamples = samples.filter((sample) =>
  Number.isFinite(sample.simulationStep),
);
if (finiteSamples.length < 2) {
  throw new Error("Phase 3 report has no simulation-step timeline.");
}

const values = (key) =>
  finiteSamples.map((sample) => sample[key]).filter(Number.isFinite);
const minimum = (key) => Math.min(...values(key));
const maximum = (key) => Math.max(...values(key));
const percentile = (key, fraction) => {
  const sorted = [...values(key)].sort((left, right) => left - right);
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * fraction;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = sorted[lowerIndex];
  const upper = sorted[upperIndex];
  return lower + (upper - lower) * (position - lowerIndex);
};
const event = (sample) =>
  sample === undefined
    ? null
    : {
        elapsedMilliseconds: sample.elapsedMilliseconds,
        simulationStep: sample.simulationStep,
        phaseAverageTemperature: sample.phaseAverageTemperature,
        verticalShift: sample.verticalShift,
        maximumInterfaceHeight: sample.maximumInterfaceHeight,
        neckWidthFraction: sample.neckWidthFraction,
        separationRowY: sample.separationRowY,
        detachedWaxMass: sample.detachedWaxMass,
        phaseMassDrift: sample.phaseMassDrift,
        bottomWaxMass: sample.bottomWaxMass,
        maximumSpeed: sample.maximumSpeed,
      };

const gridHeight = Number(
  report.phase3CompletionConfiguration?.grid
    ?.replaceAll(",", "")
    .match(/×\s*(\d+)/)?.[1] ?? 0,
);
const {
  bulgeIndex,
  neckIndex,
  detachedIndex,
  riseIndex,
  longestDetachedRun,
  reconnectionCount,
  redetachmentCount,
  reconnectionIndexes,
  redetachmentIndexes,
} = analyzePhase3Events(finiteSamples, gridHeight);
const detachedSample = finiteSamples[detachedIndex];
const finiteThroughRise = finiteSamples
  .slice(0, riseIndex < 0 ? detachedIndex + 1 : riseIndex + 1)
  .every((sample) => sample.nonFiniteCellCount === 0);
const browserErrors =
  (report.consoleErrors?.length ?? 0) +
  (report.pageErrors?.length ?? 0) +
  (report.failedRequests?.length ?? 0);
const configuration = report.phase3CompletionConfiguration ?? {};
const defaultRecipeConfirmed =
  configuration.waxLayerHeight?.startsWith("16.0%") &&
  configuration.initialTemperature === "0.550" &&
  configuration.heaterPosition === "0.5" &&
  configuration.heaterWidth === "0.7" &&
  configuration.heat === "1" &&
  configuration.sideCooling === "0.4" &&
  configuration.carrierThermalDiffusivity === "0.02" &&
  configuration.waxThermalDiffusivity === "0.1" &&
  configuration.buoyancyStrength === "0.0015" &&
  configuration.surfaceTension === "0.02" &&
  configuration.bottomContactAngle === "15" &&
  configuration.carrierRelaxationTime === "1" &&
  configuration.waxRelaxationTime === "1.5";

const nearestSample = (timeline, targetStep) =>
  timeline.reduce((best, sample) =>
    Math.abs(sample.simulationStep - targetStep) <
    Math.abs(best.simulationStep - targetStep)
      ? sample
      : best,
  );
let x1Comparison = null;
let x1CompatibilityConfirmed = false;
if (comparisonPath !== null) {
  const comparisonReport = JSON.parse(await readFile(comparisonPath, "utf8"));
  const comparisonSamples = comparisonReport.samples.filter((sample) =>
    Number.isFinite(sample.simulationStep),
  );
  const commonStep = Math.min(
    finiteSamples.at(-1).simulationStep,
    comparisonSamples.at(-1).simulationStep,
  );
  const accelerated = nearestSample(finiteSamples, commonStep);
  const realtime = nearestSample(comparisonSamples, commonStep);
  const comparisonConfiguration =
    comparisonReport.phase3CompletionConfiguration ?? {};
  const comparisonPercentile = (key, fraction) => {
    const sorted = comparisonSamples
      .map((sample) => sample[key])
      .filter(Number.isFinite)
      .sort((left, right) => left - right);
    const index = Math.floor((sorted.length - 1) * fraction);
    return sorted[index];
  };
  const x1DisplayP05 = comparisonPercentile("displayFps", 0.05);
  const x1StepsP05 = comparisonPercentile("submittedStepsPerSecond", 0.05);
  x1CompatibilityConfirmed =
    comparisonConfiguration.grid?.replaceAll(",", "") === "512 × 1024" &&
    comparisonConfiguration.parameterRetiming === "1" &&
    comparisonConfiguration.timeScale === "1" &&
    comparisonSamples.every((sample) => sample.nonFiniteCellCount === 0) &&
    x1DisplayP05 >= 55 &&
    x1StepsP05 >= 55 &&
    (comparisonReport.consoleErrors?.length ?? 0) === 0 &&
    (comparisonReport.pageErrors?.length ?? 0) === 0 &&
    (comparisonReport.failedRequests?.length ?? 0) === 0;
  x1Comparison = {
    confirmed: x1CompatibilityConfirmed,
    displayFpsMinimum: Math.min(
      ...comparisonSamples.map((sample) => sample.displayFps),
    ),
    displayFpsP05: x1DisplayP05,
    physicalStepsPerSecondMinimum: Math.min(
      ...comparisonSamples.map((sample) => sample.submittedStepsPerSecond),
    ),
    physicalStepsPerSecondP05: x1StepsP05,
    commonStep,
    accelerated: event(accelerated),
    realtime: event(realtime),
    stepDifference: accelerated.simulationStep - realtime.simulationStep,
    interfaceHeightDifference:
      accelerated.maximumInterfaceHeight - realtime.maximumInterfaceHeight,
    neckWidthDifference:
      accelerated.neckWidthFraction - realtime.neckWidthFraction,
    phaseTemperatureDifference:
      accelerated.phaseAverageTemperature - realtime.phaseAverageTemperature,
    maximumSpeedDifference: accelerated.maximumSpeed - realtime.maximumSpeed,
    phaseMassDriftDifference:
      accelerated.phaseMassDrift - realtime.phaseMassDrift,
  };
}

let operationsConfirmed = false;
let operationResults = null;
if (operationPath !== null) {
  const operationReport = JSON.parse(await readFile(operationPath, "utf8"));
  operationResults = operationReport.phase3OperationResults;
  operationsConfirmed =
    operationResults?.pauseHeld &&
    operationResults?.singleStepAdvancedExactlyOne &&
    operationResults?.resumeAdvanced &&
    operationResults?.timeScaleChangedWithoutReset &&
    operationResults?.pointerHeatApplied &&
    operationResults?.pointerCoolApplied &&
    operationResults?.stateResetReturnedToStepZero &&
    operationResults?.stateResetPreservedParameters &&
    operationResults?.fullResetRestoredDefaults;
}

const naturalDetachmentAccepted =
  bulgeIndex >= 0 && neckIndex >= 0 && detachedIndex >= 0;
const naturalRiseAccepted = riseIndex >= 0;
const playableCheckpoint =
  defaultRecipeConfirmed &&
  configuration.grid?.replaceAll(",", "") === "512 × 1024" &&
  configuration.parameterRetiming === "1" &&
  naturalDetachmentAccepted &&
  naturalRiseAccepted &&
  finiteThroughRise &&
  x1CompatibilityConfirmed &&
  operationsConfirmed &&
  browserErrors === 0;
const numericalMassAcceptanceDefined = false;
const phase3Complete = playableCheckpoint && numericalMassAcceptanceDefined;

const final = finiteSamples.at(-1);
const summary = {
  reportPath,
  comparisonPath,
  operationPath,
  verdict: phase3Complete
    ? "Complete"
    : playableCheckpoint
      ? "Playable Phase 3 checkpoint"
      : "Phase 3 exit criteria not met",
  phase3Complete,
  playableCheckpoint,
  numericalMassAcceptanceDefined,
  defaultRecipeConfirmed,
  configuration,
  run: {
    requestedDurationMilliseconds: report.requestedDurationMilliseconds,
    durationMilliseconds: report.durationMilliseconds,
    samplingStopReason: report.samplingStopReason,
    finalSimulationStep: final.simulationStep,
    sampleCount: finiteSamples.length,
    fixedTimestep: true,
    parameterRetiming: configuration.parameterRetiming,
    timeScale: configuration.timeScale,
    automaticStop: report.automaticStop,
  },
  acceptance: {
    bulgeObserved: bulgeIndex >= 0,
    neckObserved: neckIndex >= 0,
    threeSampleDetachmentObserved: detachedIndex >= 0,
    riseAfterDetachmentObserved: riseIndex >= 0,
    finiteThroughRise,
    browserErrors,
    x1CompatibilityConfirmed,
    operationsConfirmed,
  },
  events: {
    bulgeStarted: event(finiteSamples[bulgeIndex]),
    neckFormed: event(finiteSamples[neckIndex]),
    completeDetachment: event(detachedSample),
    riseAfterDetachment: event(finiteSamples[riseIndex]),
    firstReconnection: event(finiteSamples[reconnectionIndexes[0]]),
    firstRedetachment: event(finiteSamples[redetachmentIndexes[0]]),
  },
  cycles: {
    longestDetachedSampleRun: longestDetachedRun,
    reconnectionCount,
    redetachmentCount,
  },
  performance: {
    displayFps: {
      minimum: minimum("displayFps"),
      p05: percentile("displayFps", 0.05),
    },
    physicalStepsPerSecond: {
      minimum: minimum("submittedStepsPerSecond"),
      p05: percentile("submittedStepsPerSecond", 0.05),
      maximum: maximum("submittedStepsPerSecond"),
    },
    gpuStepMilliseconds: {
      minimum: minimum("gpuStepMilliseconds"),
      p95: percentile("gpuStepMilliseconds", 0.95),
      maximum: maximum("gpuStepMilliseconds"),
    },
  },
  numerical: {
    phaseMassDrift: {
      final: final.phaseMassDrift,
      minimum: minimum("phaseMassDrift"),
      maximum: maximum("phaseMassDrift"),
      worstAbsolute: Math.max(...values("phaseMassDrift").map(Math.abs)),
      acceptance: "not defined",
    },
    phaseRange: {
      minimum: minimum("minimumPhase"),
      maximum: maximum("maximumPhase"),
    },
    temperatureRange: {
      minimum: minimum("minimumTemperature"),
      maximum: maximum("maximumTemperature"),
    },
    maximumSpeed: maximum("maximumSpeed"),
    maximumDetachedWaxMass: maximum("detachedWaxMass"),
    bottomWaxMass: {
      minimum: minimum("bottomWaxMass"),
      final: final.bottomWaxMass,
    },
    nonFiniteMaximum: maximum("nonFiniteCellCount"),
  },
  x1Comparison,
  operationResults,
};

process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
if (!playableCheckpoint) process.exitCode = 1;
