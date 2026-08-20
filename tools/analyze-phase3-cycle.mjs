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
const crossoverTemperature = 0.597561;
const highestShift = minimum("verticalShift");
const highestIndex = samples.findIndex(
  (sample) => sample.verticalShift === highestShift,
);
const finalSample = samples.at(-1);
let downwardIntervals = 0;
let longestDownwardRun = 0;
let currentDownwardRun = 0;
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
}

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
    minimum("phaseAverageTemperature") < crossoverTemperature,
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

const summary = {
  reportPath,
  firstReversalAccepted: Object.values(checks).every(Boolean),
  sustainedCycleAccepted: false,
  checks,
  samples: samples.length,
  crossoverTemperature,
  highestShift,
  highestAtMilliseconds: samples[highestIndex]?.elapsedMilliseconds ?? null,
  finalShift: finalSample.verticalShift,
  downwardRecovery: finalSample.verticalShift - highestShift,
  downwardIntervals,
  longestDownwardRun,
  phaseTemperature: {
    minimum: minimum("phaseAverageTemperature"),
    final: finalSample.phaseAverageTemperature,
  },
  maximumSpeed: maximum("maximumSpeed"),
  worstAbsoluteMassDrift: Math.max(...values("phaseMassDrift").map(Math.abs)),
};
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
if (!summary.firstReversalAccepted) process.exitCode = 1;
