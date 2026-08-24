import { describe, expect, it } from "vitest";

import {
  CANONICAL_PHASE3_REGRESSION_CONFIG,
  DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG,
  DEFAULT_PHASE3_HUMAN_VERIFICATION,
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
  type Phase3RegressionTimelineSample,
} from "./phase3-regression";

const PROVENANCE: Phase3RegressionProvenance = {
  schemaVersion: 2,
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
  schemaVersion: 2,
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
    residentFieldMemoryBytes: 12 * 1024 * 1024,
    temporaryDiagnosticMemoryBytes: 4328,
  },
  checkpoints: [],
  events: {
    bulgeStep: 8000,
    neckStep: 12000,
    separationStep: 50000,
    riseStep: 52000,
    postSeparationRiseStep: 52000,
    fallStep: null,
    reconnectionStep: null,
    cycleStep: null,
    maximumInterfaceHeight: 0.2,
    verticalShift: -5,
    detachedWaxMass: 1.2,
    carrierSeparationState: "separated",
    firstUpwardExcursionStep: 8000,
    maximumPreSeparationUpwardExcursionCells: 8,
    maximumPreSeparationUpwardExcursionFraction: 8 / 512,
    preSeparationApexStep: 20000,
    descentStartStep: 30000,
    coherentElevatedWaxMass: 1000,
    coherentElevatedWaxMassFraction: 0.05,
    minimumNeckWidthBeforeSeparation: 0.1,
    separationMotionPhase: "rising",
    motionPhaseEvidenceSteps: [49000, 49500, 50000],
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
  humanVerification: {
    reviewed: true,
    reviewedAt: "2026-08-23T00:00:00.000Z",
    observedCoherentUpwardExcursion: true,
    observedNeckFormation: true,
    observedCompleteSeparation: true,
    separationMotionPhase: "rising",
    excessiveFragmentation: false,
    abnormalWaxLoss: false,
    notes: null,
  },
  eventDetector: { ...DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG },
  ...overrides,
});

const makeBaseline = (
  reports: Phase3RegressionReport[] = [
    healthyReport(),
    healthyReport(),
    healthyReport(),
  ],
) =>
  aggregatePhase3RegressionBaseline({
    reports,
    provenance: PROVENANCE,
    humanVerified: true,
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

  it("lists the perturbation mode as a mismatch for a seeded-thermal run", () => {
    const mismatches = phase3RegressionConfigMismatches({
      ...CANONICAL_PHASE3_REGRESSION_CONFIG,
      initialPerturbationMode: "seeded-thermal",
    });
    expect(mismatches.map((m) => m.key)).toEqual(["initialPerturbationMode"]);
    expect(
      matchesCanonicalPhase3RegressionConfig({
        ...CANONICAL_PHASE3_REGRESSION_CONFIG,
        initialPerturbationMode: "seeded-thermal",
      }),
    ).toBe(false);
  });
});

describe("Phase 3 regression report/baseline encoding", () => {
  it("round-trips a version 2 report", () => {
    const report = healthyReport();
    expect(
      decodePhase3RegressionReport(encodePhase3RegressionReport(report)),
    ).toEqual(report);
  });

  it("round-trips a version 2 baseline", () => {
    const baseline = makeBaseline();
    expect(
      decodePhase3RegressionBaseline(encodePhase3RegressionBaseline(baseline)),
    ).toEqual(baseline);
  });

  it("migrates a version 1 report with null post-separation rise", () => {
    const v1 = {
      schemaVersion: 1,
      kind: "phase3-regression-report",
      provenance: PROVENANCE,
      canonicalMatch: true,
      canonicalMismatches: [],
      errors: {
        webGpuValidationErrors: 0,
        browserErrors: 0,
        deviceLost: false,
      },
      final: healthyReport().final,
      checkpoints: [],
      events: {
        bulgeStep: 8000,
        neckStep: 12000,
        separationStep: 50000,
        riseStep: null,
        fallStep: null,
        reconnectionStep: null,
        cycleStep: null,
        maximumInterfaceHeight: 0.2,
        verticalShift: -5,
        detachedWaxMass: 1.2,
        carrierSeparationState: "separated",
      },
      massProjection: healthyReport().massProjection,
    };
    const migrated = decodePhase3RegressionReport(JSON.stringify(v1));
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.events.separationStep).toBe(50000);
    expect(migrated.events.riseStep).toBeNull();
    expect(migrated.events.postSeparationRiseStep).toBeNull();
    expect(migrated.events.separationMotionPhase).toBe("unknown");
    expect(migrated.humanVerification.reviewed).toBe(false);
    expect(migrated.humanVerification.observedCompleteSeparation).toBeNull();
    expect(migrated.eventDetector).toEqual(
      DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG,
    );
  });

  it("round-trips a version 1 baseline", () => {
    const baseline = makeBaseline();
    const v1 = {
      ...baseline,
      schemaVersion: 1,
      events: {
        separationStep: baseline.events.separationStep,
        riseStep: baseline.events.riseStep,
      },
    };
    const migrated = decodePhase3RegressionBaseline(JSON.stringify(v1));
    expect(migrated.schemaVersion).toBe(2);
    expect(migrated.events.separationStep).toEqual(
      baseline.events.separationStep,
    );
    expect(migrated.eventDetector).toEqual(
      DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG,
    );
    expect(migrated.events.separationMotionPhase.unknown).toBe(3);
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
        JSON.stringify({ schemaVersion: 2, kind: "other" }),
      ),
    ).toThrow("Not a Phase 3 regression report");
  });

  it("rejects a baseline with zero runs", () => {
    const baseline = makeBaseline([healthyReport()]);
    const invalid = { ...baseline, runCount: 0 };
    expect(() =>
      decodePhase3RegressionBaseline(JSON.stringify(invalid)),
    ).toThrow("runCount");
  });
});

describe("Phase 3 regression event detection", () => {
  const sample = (
    overrides: Partial<Phase3RegressionTimelineSample> = {},
  ): Phase3RegressionTimelineSample => ({
    simulationStep: 0,
    maximumInterfaceHeight: 0.2,
    neckWidthFraction: 1,
    separationRowY: null,
    detachedWaxMass: 0,
    coherentElevatedWaxMass: 1000,
    coherentElevatedWaxHeightFraction: 0.2,
    phaseCenterY: 0,
    initialPhaseCenterY: 0,
    ...overrides,
  });

  const config = DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG;

  it("requires three consecutive carrier-dominant rows for separation", () => {
    const samples = [
      sample({ simulationStep: 0 }),
      sample({ simulationStep: 100, separationRowY: 0.3, detachedWaxMass: 1 }),
      sample({ simulationStep: 200, separationRowY: 0.3, detachedWaxMass: 1 }),
      sample({ simulationStep: 300, separationRowY: 0.3, detachedWaxMass: 1 }),
    ];
    const events = detectPhase3RegressionEvents(samples, 512, config, 1000);
    expect(events.separationStep).toBe(100);
    expect(events.carrierSeparationState).toBe("separated");
  });

  it("does not report separation from two samples", () => {
    const samples = [
      sample({ simulationStep: 0 }),
      sample({ simulationStep: 100, separationRowY: 0.3, detachedWaxMass: 1 }),
      sample({ simulationStep: 200, separationRowY: 0.3, detachedWaxMass: 1 }),
      sample({ simulationStep: 300 }),
    ];
    const events = detectPhase3RegressionEvents(samples, 512, config, 1000);
    expect(events.separationStep).toBeNull();
  });

  it("classifies separation while rising", () => {
    const samples = [
      sample({ simulationStep: 0, coherentElevatedWaxHeightFraction: 0.2 }),
      sample({
        simulationStep: 100,
        coherentElevatedWaxHeightFraction: 0.22,
        neckWidthFraction: 0.5,
      }),
      sample({
        simulationStep: 200,
        coherentElevatedWaxHeightFraction: 0.24,
        neckWidthFraction: 0.3,
      }),
      sample({
        simulationStep: 300,
        coherentElevatedWaxHeightFraction: 0.25,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 400,
        coherentElevatedWaxHeightFraction: 0.26,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 500,
        coherentElevatedWaxHeightFraction: 0.27,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
    ];
    const events = detectPhase3RegressionEvents(samples, 512, config, 1000);
    expect(events.separationStep).toBe(300);
    expect(events.firstUpwardExcursionStep).toBe(100);
    expect(events.separationMotionPhase).toBe("rising");
    expect(events.neckStep).toBe(100);
  });

  it("classifies separation near the apex", () => {
    const samples = [
      sample({ simulationStep: 0, coherentElevatedWaxHeightFraction: 0.2 }),
      sample({ simulationStep: 100, coherentElevatedWaxHeightFraction: 0.22 }),
      sample({
        simulationStep: 200,
        coherentElevatedWaxHeightFraction: 0.24,
        neckWidthFraction: 0.5,
      }),
      sample({
        simulationStep: 300,
        coherentElevatedWaxHeightFraction: 0.24,
        neckWidthFraction: 0.3,
      }),
      sample({ simulationStep: 400, coherentElevatedWaxHeightFraction: 0.241 }),
      sample({ simulationStep: 500, coherentElevatedWaxHeightFraction: 0.241 }),
      sample({ simulationStep: 600, coherentElevatedWaxHeightFraction: 0.24 }),
      sample({
        simulationStep: 700,
        coherentElevatedWaxHeightFraction: 0.24,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 800,
        coherentElevatedWaxHeightFraction: 0.24,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 900,
        coherentElevatedWaxHeightFraction: 0.24,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
    ];
    const events = detectPhase3RegressionEvents(samples, 512, config, 1000);
    expect(events.separationStep).toBe(700);
    expect(events.separationMotionPhase).toBe("near-apex");
  });

  it("classifies separation after descent begins", () => {
    const samples = [
      sample({ simulationStep: 0, coherentElevatedWaxHeightFraction: 0.2 }),
      sample({ simulationStep: 100, coherentElevatedWaxHeightFraction: 0.24 }),
      sample({
        simulationStep: 200,
        coherentElevatedWaxHeightFraction: 0.28,
        neckWidthFraction: 0.5,
      }),
      sample({
        simulationStep: 300,
        coherentElevatedWaxHeightFraction: 0.3,
        neckWidthFraction: 0.3,
      }),
      sample({ simulationStep: 400, coherentElevatedWaxHeightFraction: 0.28 }),
      sample({ simulationStep: 500, coherentElevatedWaxHeightFraction: 0.26 }),
      sample({ simulationStep: 600, coherentElevatedWaxHeightFraction: 0.24 }),
      sample({ simulationStep: 700, coherentElevatedWaxHeightFraction: 0.22 }),
      sample({
        simulationStep: 800,
        coherentElevatedWaxHeightFraction: 0.21,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 900,
        coherentElevatedWaxHeightFraction: 0.21,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 1000,
        coherentElevatedWaxHeightFraction: 0.21,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
    ];
    const events = detectPhase3RegressionEvents(samples, 512, config, 1000);
    expect(events.separationStep).toBe(800);
    expect(events.separationMotionPhase).toBe("descending");
    expect(events.preSeparationApexStep).toBe(300);
    expect(events.descentStartStep).toBe(500);
  });

  it("does not count a tiny leading fragment as a coherent excursion", () => {
    const samples = [
      sample({
        simulationStep: 0,
        coherentElevatedWaxMass: 1000,
        coherentElevatedWaxHeightFraction: 0.2,
      }),
      sample({
        simulationStep: 100,
        coherentElevatedWaxMass: 10,
        coherentElevatedWaxHeightFraction: 0.3,
      }),
      sample({
        simulationStep: 200,
        coherentElevatedWaxMass: 10,
        coherentElevatedWaxHeightFraction: 0.31,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 300,
        coherentElevatedWaxMass: 10,
        coherentElevatedWaxHeightFraction: 0.31,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
      sample({
        simulationStep: 400,
        coherentElevatedWaxMass: 10,
        coherentElevatedWaxHeightFraction: 0.31,
        separationRowY: 0.5,
        detachedWaxMass: 1,
      }),
    ];
    const events = detectPhase3RegressionEvents(samples, 512, config, 1000);
    // initialWaxMass 1000 * 0.05 = 50 threshold; mass 10 is not coherent.
    expect(events.firstUpwardExcursionStep).toBeNull();
    expect(events.coherentElevatedWaxMass).toBe(1000);
  });

  it("reports post-separation rise only when the interface rises after separation", () => {
    const samples = [
      sample({ simulationStep: 0 }),
      sample({ simulationStep: 100, separationRowY: 0.3, detachedWaxMass: 1 }),
      sample({ simulationStep: 200, separationRowY: 0.3, detachedWaxMass: 1 }),
      sample({ simulationStep: 300, separationRowY: 0.3, detachedWaxMass: 1 }),
      sample({ simulationStep: 400, maximumInterfaceHeight: 0.21 }),
    ];
    const events = detectPhase3RegressionEvents(samples, 512, config, 1000);
    expect(events.separationStep).toBe(100);
    expect(events.postSeparationRiseStep).toBe(400);
  });
});

describe("Phase 3 regression verdict", () => {
  const baseline = makeBaseline();

  it("passes a healthy reviewed report", () => {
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

  it("marks a seeded-thermal report non-comparable against an Off baseline", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport({
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal",
          initialPerturbationAmplitude: 0.002,
          seed: 7,
        },
      }),
      baseline,
    });
    expect(verdict.comparable).toBe(false);
    expect(verdict.overall).toBe("Unavailable");
    expect(verdict.nonComparableReasons).toContain(
      "initial perturbation mode differs",
    );
  });

  it("requires matching amplitude for seeded-thermal comparison", () => {
    const seededBaseline = aggregatePhase3RegressionBaseline({
      reports: [healthyReport(), healthyReport(), healthyReport()],
      provenance: {
        ...PROVENANCE,
        initialPerturbationMode: "seeded-thermal",
        initialPerturbationAmplitude: 0.002,
        seed: 7,
      },
      humanVerified: true,
    });
    const verdict = comparePhase3Regression({
      report: healthyReport({
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal",
          initialPerturbationAmplitude: 0.004,
          seed: 7,
        },
      }),
      baseline: seededBaseline,
    });
    expect(verdict.comparable).toBe(false);
    expect(verdict.nonComparableReasons).toContain(
      "initial perturbation amplitude differs",
    );
  });

  it("requires matching seed for seeded-thermal comparison", () => {
    const seededBaseline = aggregatePhase3RegressionBaseline({
      reports: [healthyReport(), healthyReport(), healthyReport()],
      provenance: {
        ...PROVENANCE,
        initialPerturbationMode: "seeded-thermal",
        initialPerturbationAmplitude: 0.002,
        seed: 7,
      },
      humanVerified: true,
    });
    const verdict = comparePhase3Regression({
      report: healthyReport({
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal",
          initialPerturbationAmplitude: 0.002,
          seed: 8,
        },
      }),
      baseline: seededBaseline,
    });
    expect(verdict.comparable).toBe(false);
    expect(verdict.nonComparableReasons).toContain(
      "initial perturbation seed differs",
    );
  });

  it("compares a matching seeded-thermal report against a seeded baseline", () => {
    const seededBaseline = aggregatePhase3RegressionBaseline({
      reports: [healthyReport(), healthyReport(), healthyReport()],
      provenance: {
        ...PROVENANCE,
        initialPerturbationMode: "seeded-thermal",
        initialPerturbationAmplitude: 0.002,
        seed: 7,
      },
      humanVerified: true,
    });
    const verdict = comparePhase3Regression({
      report: healthyReport({
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal",
          initialPerturbationAmplitude: 0.002,
          seed: 7,
        },
      }),
      baseline: seededBaseline,
    });
    expect(verdict.comparable).toBe(true);
  });

  it("rejects an incomplete seeded provenance (missing amplitude or seed)", () => {
    const seededBaseline = aggregatePhase3RegressionBaseline({
      reports: [healthyReport(), healthyReport(), healthyReport()],
      provenance: {
        ...PROVENANCE,
        initialPerturbationMode: "seeded-thermal",
        initialPerturbationAmplitude: 0.002,
        seed: 7,
      },
      humanVerified: true,
    });
    const cases = [
      // Report amplitude missing.
      {
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal" as const,
          seed: 7,
        },
      },
      // Report seed missing.
      {
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal" as const,
          initialPerturbationAmplitude: 0.002,
        },
      },
      // Report amplitude not a supported candidate.
      {
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal" as const,
          initialPerturbationAmplitude: 0.003,
          seed: 7,
        },
      },
      // Report seed not an unsigned 32-bit integer.
      {
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal" as const,
          initialPerturbationAmplitude: 0.002,
          seed: -1,
        },
      },
    ];
    for (const { provenance } of cases) {
      const verdict = comparePhase3Regression({
        report: healthyReport({ provenance }),
        baseline: seededBaseline,
      });
      expect(verdict.comparable).toBe(false);
      expect(verdict.nonComparableReasons).toContain(
        "seeded perturbation provenance is incomplete",
      );
    }
  });

  it("rejects an incomplete seeded baseline provenance", () => {
    const incompleteBaseline = aggregatePhase3RegressionBaseline({
      reports: [healthyReport(), healthyReport(), healthyReport()],
      provenance: {
        ...PROVENANCE,
        initialPerturbationMode: "seeded-thermal",
        initialPerturbationAmplitude: 0.002,
        // seed intentionally omitted
      },
      humanVerified: true,
    });
    const verdict = comparePhase3Regression({
      report: healthyReport({
        provenance: {
          ...PROVENANCE,
          initialPerturbationMode: "seeded-thermal",
          initialPerturbationAmplitude: 0.002,
          seed: 7,
        },
      }),
      baseline: incompleteBaseline,
    });
    expect(verdict.comparable).toBe(false);
    expect(verdict.nonComparableReasons).toContain(
      "seeded perturbation provenance is incomplete",
    );
  });

  it("marks performance unavailable on a different adapter without failing overall", () => {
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

  it("does not fail when post-separation rise is not observed", () => {
    const report = healthyReport({
      events: {
        ...healthyReport().events,
        riseStep: null,
        postSeparationRiseStep: null,
      },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.events.status).toBe("Pass");
    expect(verdict.followUp.status).toBe("Unavailable");
    expect(verdict.overall).toBe("Pass");
  });

  it("fails when complete separation is not observed", () => {
    const report = healthyReport({
      events: { ...healthyReport().events, separationStep: null },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.events.status).toBe("Fail");
  });

  it("fails when the coherent upward excursion is absent", () => {
    const report = healthyReport({
      events: {
        ...healthyReport().events,
        firstUpwardExcursionStep: null,
        maximumPreSeparationUpwardExcursionCells: null,
        maximumPreSeparationUpwardExcursionFraction: null,
      },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.events.status).toBe("Fail");
  });

  it("does not auto-fail an unknown separation motion phase", () => {
    const report = healthyReport({
      events: {
        ...healthyReport().events,
        separationMotionPhase: "unknown",
      },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.events.status).toBe("Unavailable");
    expect(verdict.overall).toBe("Unavailable");
  });

  it("requires human review when the report is unreviewed", () => {
    const report = healthyReport({
      humanVerification: { ...DEFAULT_PHASE3_HUMAN_VERIFICATION },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.human.status).toBe("Unavailable");
    expect(verdict.overall).toBe("Unavailable");
  });

  it("fails when human review denies complete separation", () => {
    const report = healthyReport({
      humanVerification: {
        ...healthyReport().humanVerification,
        observedCompleteSeparation: false,
      },
    });
    const verdict = comparePhase3Regression({ report, baseline });
    expect(verdict.human.status).toBe("Fail");
    expect(verdict.overall).toBe("Fail");
  });

  it("human review cannot override a hard numerical failure", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport({
        final: { ...healthyReport().final, nonFiniteCellCount: 1 },
        humanVerification: {
          ...healthyReport().humanVerification,
          observedCompleteSeparation: true,
        },
      }),
      baseline,
    });
    expect(verdict.numerical.status).toBe("Fail");
    expect(verdict.overall).toBe("Fail");
  });

  it("does not fail merely for a missing duration", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport(),
      baseline,
    });
    expect(verdict.overall).toBe("Pass");
  });
});

describe("Phase 3 regression field memory", () => {
  const nullMemoryFinal = {
    ...healthyReport().final,
    fieldMemoryBytes: null,
    residentFieldMemoryBytes: null,
    temporaryDiagnosticMemoryBytes: null,
  };

  it("records field memory in a new report round trip", () => {
    const decoded = decodePhase3RegressionReport(
      encodePhase3RegressionReport(healthyReport()),
    );
    expect(decoded.final.fieldMemoryBytes).toBe(12 * 1024 * 1024);
    expect(decoded.final.residentFieldMemoryBytes).toBe(12 * 1024 * 1024);
    expect(decoded.final.temporaryDiagnosticMemoryBytes).toBe(4328);
  });

  it("migrates a version 1 report with null field memory", () => {
    const v1 = {
      schemaVersion: 1,
      kind: "phase3-regression-report",
      provenance: PROVENANCE,
      canonicalMatch: true,
      canonicalMismatches: [],
      errors: {
        webGpuValidationErrors: 0,
        browserErrors: 0,
        deviceLost: false,
      },
      final: { ...healthyReport().final, fieldMemoryBytes: null },
      checkpoints: [],
      events: {
        bulgeStep: 8000,
        neckStep: 12000,
        separationStep: 50000,
        riseStep: null,
        fallStep: null,
        reconnectionStep: null,
        cycleStep: null,
        maximumInterfaceHeight: 0.2,
        verticalShift: -5,
        detachedWaxMass: 1.2,
        carrierSeparationState: "separated",
      },
      massProjection: healthyReport().massProjection,
    };
    const migrated = decodePhase3RegressionReport(JSON.stringify(v1));
    expect(migrated.final.fieldMemoryBytes).toBeNull();
    expect(migrated.final.residentFieldMemoryBytes).toBeNull();
    expect(migrated.final.temporaryDiagnosticMemoryBytes).toBeNull();
  });

  it("marks field memory Unavailable when the baseline has no field memory", () => {
    const nullMemoryBaseline = aggregatePhase3RegressionBaseline({
      reports: [
        healthyReport({ final: nullMemoryFinal }),
        healthyReport({ final: nullMemoryFinal }),
        healthyReport({ final: nullMemoryFinal }),
      ],
      provenance: PROVENANCE,
    });
    expect(nullMemoryBaseline.numeric.fieldMemoryBytes).toBeNull();
    const verdict = comparePhase3Regression({
      report: healthyReport(),
      baseline: nullMemoryBaseline,
    });
    expect(
      verdict.performance.checks.find((c) => c.key === "field memory")?.status,
    ).toBe("Unavailable");
    expect(verdict.overall).toBe("Pass");
  });

  it("does not fail when the field memory value is missing", () => {
    const verdict = comparePhase3Regression({
      report: healthyReport({ final: nullMemoryFinal }),
      baseline: makeBaseline(),
    });
    expect(
      verdict.performance.checks.find((c) => c.key === "field memory")?.status,
    ).toBe("Unavailable");
    // Performance is excluded from the overall verdict, so a missing field
    // memory value alone can never fail Phase 3.
    expect(verdict.overall).toBe("Pass");
  });

  it("warns and fails when field memory grows past the baseline", () => {
    const warning = comparePhase3Regression({
      report: healthyReport({
        final: {
          ...healthyReport().final,
          fieldMemoryBytes: 14 * 1024 * 1024,
        },
      }),
      baseline: makeBaseline(),
    });
    expect(
      warning.performance.checks.find((c) => c.key === "field memory")?.status,
    ).toBe("Warning");

    const fail = comparePhase3Regression({
      report: healthyReport({
        final: {
          ...healthyReport().final,
          fieldMemoryBytes: 15.5 * 1024 * 1024,
        },
      }),
      baseline: makeBaseline(),
    });
    expect(
      fail.performance.checks.find((c) => c.key === "field memory")?.status,
    ).toBe("Fail");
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
