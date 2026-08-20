import { describe, expect, it } from "vitest";

import { BenchmarkRecorder, summarize } from "./benchmark-report";

describe("summarize", () => {
  it("reports deterministic mean and nearest-rank percentiles", () => {
    expect(summarize([5, 1, 4, 2, 3])).toEqual({
      mean: 3,
      p50: 3,
      p95: 5,
      minimum: 1,
      maximum: 5,
    });
  });

  it("requires at least one sample", () => {
    expect(() => summarize([])).toThrow("At least one");
  });
});

describe("BenchmarkRecorder", () => {
  it("does not create an empty report", () => {
    const recorder = new BenchmarkRecorder();
    expect(
      recorder.createReport({
        now: new Date("2026-08-20T00:00:00.000Z"),
        userAgent: "test-browser",
        info: {
          adapter: { Device: "test-gpu" },
          timestampQueries: true,
          fieldMemoryBytes: 16,
        },
        gridWidth: 2,
        gridHeight: 4,
        passesPerStep: 8,
        workgroupSize: 8,
        canvasWidth: 100,
        canvasHeight: 200,
      }),
    ).toBeNull();
  });

  it("separates submitted throughput from GPU capacity", () => {
    const recorder = new BenchmarkRecorder();
    recorder.record({
      displayFps: 60,
      submittedStepsPerSecond: 60,
      submittedDispatchesPerSecond: 480,
      gpuStepMilliseconds: 4,
      gpuCapacityStepsPerSecond: 250,
    });
    const report = recorder.createReport({
      now: new Date("2026-08-20T00:00:00.000Z"),
      userAgent: "test-browser",
      info: {
        adapter: { Device: "test-gpu" },
        timestampQueries: true,
        fieldMemoryBytes: 16,
      },
      gridWidth: 2,
      gridHeight: 4,
      passesPerStep: 8,
      workgroupSize: 8,
      canvasWidth: 100,
      canvasHeight: 200,
    });

    expect(report?.measurements.submittedStepsPerSecond.mean).toBe(60);
    expect(report?.measurements.gpuCapacityStepsPerSecond?.mean).toBe(250);
  });
});
