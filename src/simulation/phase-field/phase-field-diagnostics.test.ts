import { describe, expect, it } from "vitest";

import {
  classifyDiagnosticCell,
  finiteRangeOrNull,
  shouldSamplePhaseFieldDiagnostics,
} from "./phase-field-diagnostics";

describe("phase-field diagnostic classification", () => {
  it("counts non-finite fields independently", () => {
    const result = classifyDiagnosticCell({
      phase: Number.NaN,
      temperature: 0.5,
      distributions: [0.1, Infinity, 0.2],
      derivedSpeed: Number.NaN,
    });
    expect(result.anyNonFinite).toBe(true);
    expect(result.nonFinite).toEqual({
      phase: 1,
      temperature: 0,
      distributions: 1,
      derivedSpeed: 1,
    });
    expect(result.finite).toEqual({
      fullyFinite: 0,
      phase: 0,
      temperature: 1,
      distributions: 0,
      derivedSpeed: 0,
    });
  });

  it("recognizes a completely finite sample", () => {
    expect(
      classifyDiagnosticCell({
        phase: 0.5,
        temperature: 0.25,
        distributions: [0.1, 0.2],
        derivedSpeed: 0.01,
      }),
    ).toMatchObject({
      anyNonFinite: false,
      nonFinite: {
        phase: 0,
        temperature: 0,
        distributions: 0,
        derivedSpeed: 0,
      },
    });
  });

  it("returns null instead of sentinel ranges when no finite samples exist", () => {
    expect(finiteRangeOrNull(0, 3e38, -3e38)).toBeNull();
    expect(finiteRangeOrNull(4, -0.1, 1.1)).toEqual([-0.1, 1.1]);
  });

  it("uses simulation steps for retimed experiments without changing 1x cadence", () => {
    const base = {
      simulationStep: 63,
      lastDiagnosticSimulationStep: 0,
      framesSinceMetrics: 30,
      readPending: false,
    };
    expect(
      shouldSamplePhaseFieldDiagnostics({ ...base, retimingMultiplier: 2 }),
    ).toBe(false);
    expect(
      shouldSamplePhaseFieldDiagnostics({
        ...base,
        simulationStep: 64,
        framesSinceMetrics: 1,
        retimingMultiplier: 2,
      }),
    ).toBe(true);
    expect(
      shouldSamplePhaseFieldDiagnostics({ ...base, retimingMultiplier: 1 }),
    ).toBe(true);
    expect(
      shouldSamplePhaseFieldDiagnostics({
        ...base,
        simulationStep: 128,
        retimingMultiplier: 2,
        readPending: true,
      }),
    ).toBe(false);
    expect(
      shouldSamplePhaseFieldDiagnostics({
        ...base,
        simulationStep: 0,
        lastDiagnosticSimulationStep: -64,
        framesSinceMetrics: 1,
        retimingMultiplier: 2,
      }),
    ).toBe(true);
  });
});
