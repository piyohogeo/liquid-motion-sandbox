import { describe, expect, it } from "vitest";

import {
  CANONICAL_PHASE3_REGRESSION_CONFIG,
  DEFAULT_PHASE3_REGRESSION_THRESHOLDS,
  aggregatePhase3RegressionBaseline,
  comparePhase3Regression,
  decodePhase3RegressionBaseline,
  decodePhase3RegressionReport,
  detectPhase3RegressionEvents,
  encodePhase3RegressionBaseline,
  encodePhase3RegressionReport,
  matchesCanonicalPhase3RegressionConfig,
  phase3RegressionConfigMismatches,
  worstRegressionVerdict,
  type Phase3RegressionProvenance,
  type Phase3RegressionReport,
} from "./phase3-regression";

const PROVENANCE: Phase3RegressionProvenance = {
  schemaVersion: 1,
  createdAt: "2026-08-23T00:00:00.000Z",
  commitHash: "abc1234",
  browser: { userAgent: "Chrome/130 test" },
  gpu: {
    vendor: "nvidia",
    architecture: "ampere",
    device: "test",
    description: "test adapter",
  },
  grid: { width: 256, height: 512 },
  recipe: {
    heaterCenterX: 0.5,
    heaterWidth: 0.7,
    heaterTemperature: 1,
    sideTemperature: 0.4,
    carrierThermalDiffusivity: 0.02,
    waxThermalDiffusivity: 0.1,
    buoyancyStrength: 1.5e-3,
    surfaceTension: 2e-2,
    carrierRelaxationTime: 1,
    waxRelaxationTime: 1.5,
    bottomContactAngleDegrees: 15,
    waxLayerHeightFraction: 0.16,
    initialTemperature: 0.55,
  },
  temperatureTransportScheme: "upwind",
  distributionPrecision: "f32",
  parameterRetimingMultiplier: 1,
  timeScale: 64,
  fixedTimestepSeconds: 1 / 60,
  bottomWettingModel: "legacy-projection-bottom-film",
  waxMassProjectionInterval: 16,
  passesPerStep: 4,
};

const healthyReport = (
  overrides: Partial<Phase3RegressionReport> = {},
): Phase3RegressionReport => ({
  schemaVersion: 1,
  kind: "phase3-regression-report",
  provenance: PROVENANCE,
  canonicalMatch: true,
  canonicalMismatches: [],
  errors: { webGpuValidationErrors: 0, browserErrors: 0, deviceLost: false },
  final: {
    phaseMassDrift: -3e-5,
    minimumPhase: 0,
    maximumPhase: 1.0002,
    minimumTemperature: 0,
    maximumTemperature: 1,
    maximumSpeed: 0.04,
    nonFiniteCellCount: 0,
    finiteSampleCount: 128,
    gpuStepMilliseconds: 0.23,
    gpuCapacityStepsPerSecond: 4300,
    physicalStepsPerSecond: 3840,
    displayFps: 59.9,
    fieldMemoryBytes: 12 * 1024 * 1024,
  },
  checkpoints: [],
  events: {
    bulgeStep: 8000,
    neckStep: 12000,
    separationStep: 50000,
    riseStep: 52000,
    fallStep: null,
    reconnectionStep: null,
    cycleStep: null,
    maximumInterfaceHeight: 0.2,
    verticalShift: -5,
    detachedWaxMass: 1.2,
    carrierSeparationState: "separated",
  },
  massProjection: {
    targetWaxMass: 20971.52,
    latestPreProjectionMassError: -1e-4,
    maximumPreProjectionError: 5e-4,
    maximumCorrectionApplied: 5e-4,
    cumulativeBottomRefillApplied: 2.0,
    cumulativeInterfaceTransferPositive: 1.0,
    cumulativeInterfaceTransferNegative: 0.5,
    projectionCount: 3125,
    lastProjectionStep: 50000,
    averageAdditionalDispatchesPerStep: 0.125,
  },
  ...overrides,
});

describe("Phase 3 regression canonical configuration", () => {
  it("accepts the canonical configuration", () => {
    expect(
      matchesCanonicalPhase3RegressionConfig(
        CANONICAL_PHASE3_REGRESSION_CONFIG,
      ),
    ).toBe(true);
  });

  it("lists every mismatch for a non-canonical configuration", () => {
    const mismatches = phase3RegressionConfigMismatches({
      ...CANONICAL_PHASE3_REGRESSION_CONFIG,
      distributionPrecision: "f16",
      temperatureTransportScheme: "semi-lagrangian",
    });
    expect(mismatches.map((m) => m.key)).toEqual([
      "temperatureTransportScheme",
      "distributionPrecision",
    ]);
  });
});

describe("Phase 3 regression report/baseline encoding", () => {
  it("round-trips a report", () => {
    const report = healthyReport();
    expect(
      decodePhase3RegressionReport(encodePhase3RegressionReport(report)),
    ).toEqual(report);
  });

  it("round-trips a baseline", () => {
    const baseline = aggregatePhase3RegressionBaseline({
      reports: [healthyReport(), healthyReport(), healthyReport()],
      provenance: PROVENANCE,
      humanVerified: true,
    });
    expect(
      decodePhase3RegressionBaseline(encodePhase3RegressionBaseline(baseline)),
    ).toEqual(baseline);
  });

  it("rejects an unsupported schema version", () => {
    const report = healthyReport({ schemaVersion: 99 });
    expect(() => decodePhase3RegressionReport(JSON.stringify(report))).toThrow(
      "schema version",
    );
  });

  it("rejects a non-report kind", () => {
    expect(() =>
      decodePhase3RegressionReport(
        JSON.stringify({ schemaVersion: 1, kind: "other" }),
      ),
    ).toThrow("Not a Phase 3 regression report");
  });

  it("rejects a baseline with zero runs", () => {
    const baseline = aggregatePhase3RegressionBaseline({
      reports: [healthyReport()],
      provenance: PROVENANCE,
    });
    const invalid = { ...baseline, runCount: 0 };
    expect(() =>
      decodePhase3RegressionBaseline(JSON.stringify(invalid)),
    ).toThrow("runCount");
  });
});

describe("Phase 3 regression event detection", () => {
  const base = {
    simulationStep: 0,
    maximumInterfaceHeight: 0.16,
    neckWidthFraction: 1,
    separationRowY: null as number | null,
    detachedWaxMass: 0,
    phaseCenterY: 0,
    initialPhaseCenterY: 0,
  };

  it("requires three consecutive carrier-dominant rows for separation", () => {
    const samples = [
      { ...base, simulationStep: 0 },
      { ...base, simulationStep: 100, separationRowY: 0.3, detachedWaxMass: 1 },
      { ...base, simulationStep: 200, separationRowY: 0.3, detachedWaxMass: 1 },
      { ...base, simulationStep: 300, separationRowY: 0.3, detachedWaxMass: 1 },
    ];
    const events = detectPhase3RegressionEvents(samples, 512);
    expect(events.separationStep).toBe(100);
    expect(events.carrierSeparationState).toBe("separated");
  });

  it("does not report separation from two samples", () => {
    const samples = [
      { ...base, simulationStep: 0 },
      { ...base, simulationStep: 100, separationRowY: 0.3, detachedWaxMass: 1 },
      { ...base, simulationStep: 200, separationRowY: 0.3, detachedWaxMass: 1 },
      { ...base, simulationStep: 300 },
    ];
    const events = detectPhase3RegressionEvents(samples, 512);
    expect(events.separationStep).toBeNull();
  });

  it("detects rise after separation from interface height", () => {
    const samples = [
      { ...base, simulationStep: 0 },
      { ...base, simulationStep: 100, separationRowY: 0.3, detachedWaxMass: 1 },
      { ...base, simulationStep: 200, separationRowY: 0.3, detachedWaxMass: 1 },
      { ...base, simulationStep: 300, separationRowY: 0.3, detachedWaxMass: 1 },
      { ...base, simulationStep: 400, maximumInterfaceHeight: 0.2 },
    ];
    const events = detectPhase3RegressionEvents(samples, 512);
    expect(events.separationStep).toBe(100);
    expect(events.riseStep).toBe(400);
  });
});

describe("Phase 3 regression verdict", () => {
  const baseline = aggregatePhase3RegressionBaseline({
    reports: [healthyReport(), healthyReport(), healthyReport()],
    provenance: PROVENANCE,
  });

  it("passes a healthy report", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport(),
      baseline,
    });
    expect(verdict.comparable).toBe(true);
    expect(verdict.overall).toBe("Pass");
  });

  it("fails unconditionally on non-finite cells", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport({
        final: { ...healthyReport().final, nonFiniteCellCount: 1 },
      }),
      baseline,
    });
    expect(verdict.numerical.status).toBe("Fail");
    expect(verdict.overall).toBe("Fail");
  });

  it("fails unconditionally on a WebGPU validation error", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport({
        errors: {
          webGpuValidationErrors: 1,
          browserErrors: 0,
          deviceLost: false,
        },
      }),
      baseline,
    });
    expect(verdict.numerical.status).toBe("Fail");
  });

  it("warns and fails on the phase mass drift boundaries", () => {
    const warning = comparePhase3Regression({
      report: healthyReport({
        final: { ...healthyReport().final, phaseMassDrift: 7e-3 },
      }),
      baseline,
    });
    expect(warning.numerical.status).toBe("Warning");

    const fail = comparePhase3Regression({
      report: healthyReport({
        final: { ...healthyReport().final, phaseMassDrift: 2e-2 },
      }),
      baseline,
    });
    expect(fail.numerical.status).toBe("Fail");
  });

  it("rejects comparison when the configuration differs", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport({
        provenance: { ...PROVENANCE, distributionPrecision: "f16" },
      }),
      baseline,
    });
    expect(verdict.comparable).toBe(false);
    expect(verdict.overall).toBe("Unavailable");
  });

  it("marks performance unavailable on a different adapter", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport({
        provenance: {
          ...PROVENANCE,
          gpu: { ...PROVENANCE.gpu, vendor: "amd", architecture: "rdna3" },
        },
      }),
      baseline,
    });
    expect(verdict.performance.status).toBe("Unavailable");
    expect(verdict.overall).toBe("Pass");
  });

  it("applies the absolute floor for zero-baseline mass projection metrics", () => {
    const zeroProjectionReport = healthyReport({
      massProjection: {
        ...healthyReport().massProjection,
        maximumPreProjectionError: 0,
        maximumCorrectionApplied: 0,
        cumulativeBottomRefillApplied: 0,
        cumulativeInterfaceTransferPositive: 0,
        cumulativeInterfaceTransferNegative: 0,
      },
    });
    const zeroBaseline = aggregatePhase3RegressionBaseline({
      reports: [
        zeroProjectionReport,
        zeroProjectionReport,
        zeroProjectionReport,
      ],
      provenance: PROVENANCE,
    });
    // The maximumCorrectionApplied floor is 1e-6, so warning = 2e-6 and
    // fail = 4e-6. A value between them warns instead of silently passing.
    const warning = healthyReport({
      massProjection: {
        ...healthyReport().massProjection,
        maximumCorrectionApplied: 3e-6,
      },
    });
    const warningVerdict = comparePhase3Regression({
      report: warning,
      baseline: zeroBaseline,
    });
    expect(
      warningVerdict.massProjection.checks.find(
        (c) => c.key === "max correction applied",
      )?.status,
    ).toBe("Warning");

    const fail = healthyReport({
      massProjection: {
        ...healthyReport().massProjection,
        maximumCorrectionApplied: 5e-6,
      },
    });
    const failVerdict = comparePhase3Regression({
      report: fail,
      baseline: zeroBaseline,
    });
    expect(
      failVerdict.massProjection.checks.find(
        (c) => c.key === "max correction applied",
      )?.status,
    ).toBe("Fail");
  });

  it("fails the mandatory separation event when it is not observed", () => {
    const report = healthyReport({
      events: {
        ...healthyReport().events,
        separationStep: null,
      },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.events.status).toBe("Fail");
  });

  it("does not fail when the optional rise event is not observed", () => {
    const report = healthyReport({
      events: { ...healthyReport().events, riseStep: null },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.events.status).toBe("Pass");
    expect(verdict.overall).toBe("Pass");
  });

  it("marks an optional event that is not observed as unavailable", () => {
    const report = healthyReport({
      events: { ...healthyReport().events, reconnectionStep: null },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(
      verdict.events.checks.every(
        (c) =>
          c.status !== "Unavailable" || c.key !== "first complete separation",
      ),
    ).toBe(true);
  });
});

describe("Phase 3 regression verdict ranking", () => {
  it("orders Pass < Warning < Unavailable < Fail", () => {
    expect(worstRegressionVerdict("Pass", "Pass")).toBe("Pass");
    expect(worstRegressionVerdict("Pass", "Warning")).toBe("Warning");
    expect(worstRegressionVerdict("Warning", "Unavailable")).toBe(
      "Unavailable",
    );
    expect(worstRegressionVerdict("Unavailable", "Fail")).toBe("Fail");
  });
});

describe("Phase 3 regression thresholds", () => {
  it("keeps the provisional defaults stable", () => {
    expect(DEFAULT_PHASE3_REGRESSION_THRESHOLDS.phaseMassDrift.warning).toBe(
      5e-3,
    );
    expect(DEFAULT_PHASE3_REGRESSION_THRESHOLDS.phaseMassDrift.fail).toBe(1e-2);
    expect(DEFAULT_PHASE3_REGRESSION_THRESHOLDS.maximumSpeed.fail).toBe(0.3);
  });
});
