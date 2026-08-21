import { describe, expect, it } from "vitest";

import {
  RETIMING_MULTIPLIERS,
  deriveRetimedParameters,
  retimingWarnings,
  validateRetimingMultiplier,
  type RetimingBaseParameters,
} from "./parameter-retiming";

const base: RetimingBaseParameters = {
  carrierRelaxationTime: 2,
  waxRelaxationTime: 1,
  carrierThermalDiffusivity: 0.015,
  waxThermalDiffusivity: 0.1,
  buoyancyStrength: 0.001,
  surfaceTension: 0.005,
  mobility: 0.1,
  heaterResponseTime: 80,
  coolingResponseTime: 0,
};

describe("experimental parameter retiming", () => {
  it("is an identity transform at 1x", () => {
    expect(deriveRetimedParameters(base, 1)).toEqual({
      ...base,
      multiplier: 1,
    });
  });

  it.each(RETIMING_MULTIPLIERS)("applies every transform at %sx", (n) => {
    const result = deriveRetimedParameters(base, n);
    expect(result.carrierRelaxationTime).toBe(0.5 + n * 1.5);
    expect(result.waxRelaxationTime).toBe(0.5 + n * 0.5);
    expect(result.carrierThermalDiffusivity).toBeCloseTo(n * 0.015, 12);
    expect(result.waxThermalDiffusivity).toBeCloseTo(n * 0.1, 12);
    expect(result.mobility).toBeCloseTo(n * 0.1, 12);
    expect(result.buoyancyStrength).toBeCloseTo(n * n * 0.001, 12);
    expect(result.surfaceTension).toBeCloseTo(n * n * 0.005, 12);
    expect(result.heaterResponseTime).toBeCloseTo(80 / n, 12);
    expect(result.coolingResponseTime).toBe(0);
  });

  it("always derives from an unchanged base and returns exactly to 1x", () => {
    const snapshot = { ...base };
    deriveRetimedParameters(base, 2);
    deriveRetimedParameters(base, 64);
    expect(base).toEqual(snapshot);
    expect(deriveRetimedParameters(base, 1)).toEqual({
      ...snapshot,
      multiplier: 1,
    });
  });

  it("rejects unsupported and non-finite inputs", () => {
    expect(() => validateRetimingMultiplier(3)).toThrow("Unsupported");
    expect(() =>
      deriveRetimedParameters({ ...base, mobility: Number.NaN }, 2),
    ).toThrow("finite");
    expect(() =>
      deriveRetimedParameters({ ...base, buoyancyStrength: Infinity }, 2),
    ).toThrow("finite");
    expect(() =>
      deriveRetimedParameters({ ...base, surfaceTension: 1e38 }, 64),
    ).toThrow("float32");
  });

  it("warns about ordinary stability bounds without clamping", () => {
    const result = deriveRetimedParameters(base, 64);
    expect(result.carrierRelaxationTime).toBe(96.5);
    expect(result.waxThermalDiffusivity).toBeCloseTo(6.4, 12);
    expect(result.buoyancyStrength).toBeCloseTo(4.096, 12);
    expect(result.surfaceTension).toBeCloseTo(20.48, 12);
    expect(retimingWarnings(result)).toEqual([
      "thermal-diffusion",
      "phase-field-mobility",
      "lbm-relaxation",
      "buoyancy",
      "surface-tension",
    ]);
  });

  it("keeps LBM, buoyancy, and surface-tension warnings for the current x2 recipe", () => {
    const current = deriveRetimedParameters(
      {
        carrierRelaxationTime: 1,
        waxRelaxationTime: 1.5,
        carrierThermalDiffusivity: 0.02,
        waxThermalDiffusivity: 0.1,
        buoyancyStrength: 0.0015,
        surfaceTension: 0.02,
        mobility: 0.1,
        heaterResponseTime: 0,
        coolingResponseTime: 0,
      },
      2,
    );
    expect(current).toMatchObject({
      carrierRelaxationTime: 1.5,
      waxRelaxationTime: 2.5,
      carrierThermalDiffusivity: 0.04,
      waxThermalDiffusivity: 0.2,
      buoyancyStrength: 0.006,
      surfaceTension: 0.08,
      mobility: 0.2,
    });
    expect(retimingWarnings(current)).toEqual([
      "lbm-relaxation",
      "buoyancy",
      "surface-tension",
    ]);
  });
});
