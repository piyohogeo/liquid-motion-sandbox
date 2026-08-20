import { readFile } from "node:fs/promises";
import path from "node:path";

const reportPath = path.resolve(
  process.argv[2] ?? "test-results/playwright/phase2-stability.json",
);
const report = JSON.parse(await readFile(reportPath, "utf8"));
const samples = Array.isArray(report.samples) ? report.samples : [];
if (samples.length === 0) throw new Error("Phase 2 report has no samples.");

const requiredSampleKeys = [
  "elapsedMilliseconds",
  "nonFiniteCellCount",
  "phaseMassDrift",
  "minimumTemperature",
  "maximumTemperature",
  "maximumSpeed",
  "displayFps",
  "submittedStepsPerSecond",
  "gpuStepMilliseconds",
];
const finiteValues = (key) =>
  samples.map((sample) => sample[key]).filter(Number.isFinite);
const minimum = (key) => Math.min(...finiteValues(key));
const maximum = (key) => Math.max(...finiteValues(key));
const mean = (key) => {
  const values = finiteValues(key);
  return values.reduce((total, value) => total + value, 0) / values.length;
};
const maximumGapMilliseconds = samples
  .slice(1)
  .reduce(
    (largest, sample, index) =>
      Math.max(
        largest,
        sample.elapsedMilliseconds - samples[index].elapsedMilliseconds,
      ),
    0,
  );

const limits = {
  durationMilliseconds: 30 * 60 * 1000,
  relativeMassDrift: 2e-4,
  phaseMinimum: -5e-4,
  phaseMaximum: 1 + 5e-4,
  nonFiniteCellCount: 0,
  minimumDisplayFps: 55,
  minimumStepsPerSecond: 55,
  maximumSampleGapMilliseconds: 2500,
};
const finalSample = samples.at(-1);
const coverageMilliseconds =
  finalSample.elapsedMilliseconds - samples[0].elapsedMilliseconds;
const checks = {
  dataCompleteness: requiredSampleKeys.every(
    (key) => finiteValues(key).length === samples.length,
  ),
  duration:
    report.durationMilliseconds >= limits.durationMilliseconds &&
    finalSample.elapsedMilliseconds >= limits.durationMilliseconds,
  sampleContinuity:
    maximumGapMilliseconds <= limits.maximumSampleGapMilliseconds,
  finite: maximum("nonFiniteCellCount") === limits.nonFiniteCellCount,
  mass:
    Math.max(
      Math.abs(minimum("phaseMassDrift")),
      Math.abs(maximum("phaseMassDrift")),
    ) <= limits.relativeMassDrift,
  phaseRange:
    minimum("minimumTemperature") >= limits.phaseMinimum &&
    maximum("maximumTemperature") <= limits.phaseMaximum,
  display: minimum("displayFps") >= limits.minimumDisplayFps,
  simulation:
    minimum("submittedStepsPerSecond") >= limits.minimumStepsPerSecond,
  browserErrors:
    (report.consoleErrors?.length ?? 0) === 0 &&
    (report.pageErrors?.length ?? 0) === 0 &&
    (report.failedRequests?.length ?? 0) === 0,
};

const summary = {
  reportPath,
  accepted: Object.values(checks).every(Boolean),
  checks,
  samples: samples.length,
  coverageMilliseconds,
  maximumGapMilliseconds,
  phaseMassDrift: {
    minimum: minimum("phaseMassDrift"),
    maximum: maximum("phaseMassDrift"),
    final: finalSample.phaseMassDrift,
  },
  phaseRange: {
    minimum: minimum("minimumTemperature"),
    maximum: maximum("maximumTemperature"),
  },
  maximumSpeed: maximum("maximumSpeed"),
  displayFps: { minimum: minimum("displayFps"), mean: mean("displayFps") },
  stepsPerSecond: {
    minimum: minimum("submittedStepsPerSecond"),
    mean: mean("submittedStepsPerSecond"),
  },
  gpuStepMilliseconds: {
    mean: mean("gpuStepMilliseconds"),
    maximum: maximum("gpuStepMilliseconds"),
  },
};
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
if (!summary.accepted) process.exitCode = 1;
