import { readFile } from "node:fs/promises";
import path from "node:path";

const reportPath = path.resolve(
  process.argv[2] ?? "test-results/playwright/phase3-stability.json",
);
const report = JSON.parse(await readFile(reportPath, "utf8"));
const samples = Array.isArray(report.samples) ? report.samples : [];
if (samples.length < 2)
  throw new Error("Phase 3 report needs two or more samples.");

const finite = (key) => samples.every((sample) => Number.isFinite(sample[key]));
const values = (key) => samples.map((sample) => sample[key]);
const minimum = (key) => Math.min(...values(key));
const maximum = (key) => Math.max(...values(key));
const percentile = (key, fraction) => {
  const sorted = [...values(key)].sort((left, right) => left - right);
  const position = (sorted.length - 1) * fraction;
  const lowerIndex = Math.floor(position);
  const upperIndex = Math.ceil(position);
  const lower = sorted[lowerIndex];
  const upper = sorted[upperIndex];
  return lower + (upper - lower) * (position - lowerIndex);
};
const crossoverTemperature = 0.597561;
const crossingIndex = (startIndex, direction) => {
  for (
    let index = Math.max(1, startIndex);
    index < samples.length;
    index += 1
  ) {
    const before = samples[index - 1].phaseAverageTemperature;
    const after = samples[index].phaseAverageTemperature;
    if (
      (direction === "up" &&
        before < crossoverTemperature &&
        after >= crossoverTemperature) ||
      (direction === "down" &&
        before >= crossoverTemperature &&
        after < crossoverTemperature)
    ) {
      return index;
    }
  }
  return -1;
};
const firstHeatingIndex = crossingIndex(1, "up");
const firstCoolingIndex =
  firstHeatingIndex < 0 ? -1 : crossingIndex(firstHeatingIndex + 1, "down");
const secondHeatingIndex =
  firstCoolingIndex < 0 ? -1 : crossingIndex(firstCoolingIndex + 1, "up");
const highestShift = minimum("verticalShift");
const highestIndex = samples.findIndex(
  (sample) => sample.verticalShift === highestShift,
);
const finalSample = samples.at(-1);
let downwardIntervals = 0;
let longestDownwardRun = 0;
let currentDownwardRun = 0;
let longestSecondRiseRun = 0;
let currentSecondRiseRun = 0;
let longestDetachedRun = 0;
let currentDetachedRun = 0;
for (let index = 1; index < samples.length; index += 1) {
  const change =
    samples[index].verticalShift - samples[index - 1].verticalShift;
  if (change > 0.01) {
    downwardIntervals += 1;
    currentDownwardRun += 1;
    longestDownwardRun = Math.max(longestDownwardRun, currentDownwardRun);
  } else {
    currentDownwardRun = 0;
  }
  if (secondHeatingIndex >= 0 && index > secondHeatingIndex && change < -0.01) {
    currentSecondRiseRun += 1;
    longestSecondRiseRun = Math.max(longestSecondRiseRun, currentSecondRiseRun);
  } else {
    currentSecondRiseRun = 0;
  }
  if (
    Number.isFinite(samples[index].separationRowY) &&
    samples[index].detachedWaxMass > 0
  ) {
    currentDetachedRun += 1;
    longestDetachedRun = Math.max(longestDetachedRun, currentDetachedRun);
  } else {
    currentDetachedRun = 0;
  }
}

const afterSecondHeating =
  secondHeatingIndex < 0 ? [] : samples.slice(secondHeatingIndex);
const secondCycleLowestShift =
  afterSecondHeating.length === 0
    ? null
    : Math.max(...afterSecondHeating.map((sample) => sample.verticalShift));
const secondCycleRise =
  secondCycleLowestShift === null
    ? null
    : secondCycleLowestShift -
      Math.min(...afterSecondHeating.map((sample) => sample.verticalShift));

const requiredKeys = [
  "elapsedMilliseconds",
  "displayFps",
  "submittedStepsPerSecond",
  "maximumSpeed",
  "nonFiniteCellCount",
  "phaseMassDrift",
  "minimumTemperature",
  "maximumTemperature",
  "verticalShift",
  "phaseAverageTemperature",
  "maximumInterfaceHeight",
  "neckWidthFraction",
  "detachedWaxMass",
];
const checks = {
  complete: requiredKeys.every(finite),
  finite: maximum("nonFiniteCellCount") === 0,
  mass: Math.max(...values("phaseMassDrift").map(Math.abs)) <= 2e-4,
  phaseRange:
    minimum("minimumTemperature") >= -5e-4 &&
    maximum("maximumTemperature") <= 1.0005,
  performance:
    minimum("displayFps") >= 55 && minimum("submittedStepsPerSecond") >= 55,
  cooledThroughCrossover:
    firstHeatingIndex >= 0 && firstCoolingIndex > firstHeatingIndex,
  meaningfulRise: highestShift <= -5,
  downwardReversal:
    highestIndex >= 0 &&
    finalSample.verticalShift - highestShift >= 0.5 &&
    longestDownwardRun >= 10,
  browserErrors:
    (report.consoleErrors?.length ?? 0) === 0 &&
    (report.pageErrors?.length ?? 0) === 0 &&
    (report.failedRequests?.length ?? 0) === 0,
};

const firstReversalAccepted = Object.values(checks).every(Boolean);
const sustainedChecks = {
  firstReversal: firstReversalAccepted,
  reheatedThroughCrossover: secondHeatingIndex > firstCoolingIndex,
  secondMeaningfulRise:
    secondCycleRise !== null &&
    secondCycleRise >= 0.5 &&
    longestSecondRiseRun >= 10,
};

const initialInterfaceHeight = samples[0].maximumInterfaceHeight;
const bulgeIndex = samples.findIndex(
  (sample) => sample.maximumInterfaceHeight >= initialInterfaceHeight + 0.01,
);
const neckIndex = samples.findIndex(
  (sample) => sample.neckWidthFraction < 0.05,
);
const detachedIndex = samples.findIndex(
  (sample) =>
    Number.isFinite(sample.separationRowY) && sample.detachedWaxMass > 0,
);
const naturalDetachmentAccepted =
  bulgeIndex >= 0 &&
  neckIndex >= 0 &&
  detachedIndex >= 0 &&
  longestDetachedRun >= 3;

const event = (index) =>
  index < 0
    ? null
    : {
        elapsedMilliseconds: samples[index].elapsedMilliseconds,
        phaseAverageTemperature: samples[index].phaseAverageTemperature,
        verticalShift: samples[index].verticalShift,
        maximumInterfaceHeight: samples[index].maximumInterfaceHeight,
        neckWidthFraction: samples[index].neckWidthFraction,
        separationRowY: samples[index].separationRowY,
        detachedWaxMass: samples[index].detachedWaxMass,
      };
const maximumTemperature = maximum("phaseAverageTemperature");
const maximumTemperatureIndex = samples.findIndex(
  (sample) => sample.phaseAverageTemperature === maximumTemperature,
);

const summary = {
  reportPath,
  firstReversalAccepted,
  sustainedCycleAccepted: Object.values(sustainedChecks).every(Boolean),
  naturalDetachmentAccepted,
  checks,
  sustainedChecks,
  samples: samples.length,
  crossoverTemperature,
  highestShift,
  highestAtMilliseconds: samples[highestIndex]?.elapsedMilliseconds ?? null,
  finalShift: finalSample.verticalShift,
  downwardRecovery: finalSample.verticalShift - highestShift,
  downwardIntervals,
  longestDownwardRun,
  longestSecondRiseRun,
  longestDetachedRun,
  secondCycleRise,
  events: {
    bulgeStarted: event(bulgeIndex),
    neckFormed: event(neckIndex),
    completeDetachment: event(detachedIndex),
    firstHeatingCrossover: event(firstHeatingIndex),
    maximumTemperature: event(maximumTemperatureIndex),
    firstCoolingCrossover: event(firstCoolingIndex),
    secondHeatingCrossover: event(secondHeatingIndex),
  },
  phaseTemperature: {
    minimum: minimum("phaseAverageTemperature"),
    final: finalSample.phaseAverageTemperature,
  },
  performance: {
    displayFps: {
      minimum: minimum("displayFps"),
      p01: percentile("displayFps", 0.01),
      p05: percentile("displayFps", 0.05),
      below55Samples: samples.filter((sample) => sample.displayFps < 55).length,
    },
    submittedStepsPerSecond: {
      minimum: minimum("submittedStepsPerSecond"),
      p01: percentile("submittedStepsPerSecond", 0.01),
      p05: percentile("submittedStepsPerSecond", 0.05),
      below55Samples: samples.filter(
        (sample) => sample.submittedStepsPerSecond < 55,
      ).length,
    },
  },
  maximumSpeed: maximum("maximumSpeed"),
  interface: {
    initialHeight: initialInterfaceHeight,
    maximumHeight: maximum("maximumInterfaceHeight"),
    minimumNeckWidthFraction: minimum("neckWidthFraction"),
    maximumDetachedWaxMass: maximum("detachedWaxMass"),
  },
  worstAbsoluteMassDrift: Math.max(...values("phaseMassDrift").map(Math.abs)),
};
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
if (!summary.firstReversalAccepted) process.exitCode = 1;
