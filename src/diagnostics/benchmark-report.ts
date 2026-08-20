import type { ProbeInfo, ProbeMetrics } from "../gpu/webgpu-probe";

export const BENCHMARK_REPORT_VERSION = 1;
const MAX_RETAINED_SAMPLES = 240;

export interface MetricSummary {
  mean: number;
  p50: number;
  p95: number;
  minimum: number;
  maximum: number;
}

export interface BenchmarkReport {
  schemaVersion: number;
  generatedAt: string;
  application: "Liquid Motion Sandbox";
  phase: 0;
  environment: {
    userAgent: string;
    adapter: Record<string, string>;
    timestampQueries: boolean;
    powerLimit: "not available to WebGPU";
  };
  workload: {
    gridWidth: number;
    gridHeight: number;
    passesPerStep: number;
    workgroupSize: number;
    fieldMemoryBytes: number;
    canvasWidth: number;
    canvasHeight: number;
    captureActive: false;
    overlay: "phase-0-field-probe";
  };
  measurements: {
    sampleCount: number;
    displayFps: MetricSummary;
    submittedStepsPerSecond: MetricSummary;
    submittedDispatchesPerSecond: MetricSummary;
    gpuStepMilliseconds: MetricSummary | null;
    gpuCapacityStepsPerSecond: MetricSummary | null;
  };
}

export class BenchmarkRecorder {
  private readonly samples: ProbeMetrics[] = [];

  get sampleCount(): number {
    return this.samples.length;
  }

  record(metrics: ProbeMetrics): void {
    this.samples.push(metrics);
    if (this.samples.length > MAX_RETAINED_SAMPLES) {
      this.samples.shift();
    }
  }

  createReport(options: {
    now: Date;
    userAgent: string;
    info: ProbeInfo;
    gridWidth: number;
    gridHeight: number;
    passesPerStep: number;
    workgroupSize: number;
    canvasWidth: number;
    canvasHeight: number;
  }): BenchmarkReport | null {
    if (this.samples.length === 0) {
      return null;
    }

    const gpuStepSamples = this.samples.flatMap((sample) =>
      sample.gpuStepMilliseconds === null ? [] : [sample.gpuStepMilliseconds],
    );
    const gpuCapacitySamples = this.samples.flatMap((sample) =>
      sample.gpuCapacityStepsPerSecond === null
        ? []
        : [sample.gpuCapacityStepsPerSecond],
    );

    return {
      schemaVersion: BENCHMARK_REPORT_VERSION,
      generatedAt: options.now.toISOString(),
      application: "Liquid Motion Sandbox",
      phase: 0,
      environment: {
        userAgent: options.userAgent,
        adapter: options.info.adapter,
        timestampQueries: options.info.timestampQueries,
        powerLimit: "not available to WebGPU",
      },
      workload: {
        gridWidth: options.gridWidth,
        gridHeight: options.gridHeight,
        passesPerStep: options.passesPerStep,
        workgroupSize: options.workgroupSize,
        fieldMemoryBytes: options.info.fieldMemoryBytes,
        canvasWidth: options.canvasWidth,
        canvasHeight: options.canvasHeight,
        captureActive: false,
        overlay: "phase-0-field-probe",
      },
      measurements: {
        sampleCount: this.samples.length,
        displayFps: summarize(this.samples.map((sample) => sample.displayFps)),
        submittedStepsPerSecond: summarize(
          this.samples.map((sample) => sample.submittedStepsPerSecond),
        ),
        submittedDispatchesPerSecond: summarize(
          this.samples.map((sample) => sample.submittedDispatchesPerSecond),
        ),
        gpuStepMilliseconds:
          gpuStepSamples.length === 0 ? null : summarize(gpuStepSamples),
        gpuCapacityStepsPerSecond:
          gpuCapacitySamples.length === 0
            ? null
            : summarize(gpuCapacitySamples),
      },
    };
  }
}

export const summarize = (values: readonly number[]): MetricSummary => {
  if (values.length === 0) {
    throw new Error("At least one metric value is required.");
  }
  const sorted = [...values].sort((left, right) => left - right);
  const total = sorted.reduce((sum, value) => sum + value, 0);
  return {
    mean: total / sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
    minimum: sorted[0] ?? 0,
    maximum: sorted.at(-1) ?? 0,
  };
};

const percentile = (
  sortedValues: readonly number[],
  fraction: number,
): number => {
  const index = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil(sortedValues.length * fraction) - 1),
  );
  return sortedValues[index] ?? 0;
};
