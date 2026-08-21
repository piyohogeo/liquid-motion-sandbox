import { describe, expect, it } from "vitest";

import {
  DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
  validateLiquidMotionCycleParameters,
} from "./liquid-motion-parameters";

describe("liquid-motion cycle parameters", () => {
  it("uses the provisional Phase 3 defaults", () => {
    expect(DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS).toEqual({
      thermalDiffusivity: 0.02,
      waxThermalDiffusivity: 0.1,
      buoyancyStrength: 0.0015,
      surfaceTension: 0.02,
      carrierRelaxationTime: 1,
      waxRelaxationTime: 1.5,
    });
  });

  it("accepts the default and bounded exploration candidates", () => {
    expect(() =>
      validateLiquidMotionCycleParameters(
        DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
      ),
    ).not.toThrow();
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        surfaceTension: 0,
        carrierRelaxationTime: 0.51,
        waxRelaxationTime: 0.51,
      }),
    ).not.toThrow();
    expect(() =>
      validateLiquidMotionCycleParameters({
        thermalDiffusivity: 0.2,
        waxThermalDiffusivity: 0.2,
        buoyancyStrength: 0.005,
        surfaceTension: 0.02,
        carrierRelaxationTime: 2,
        waxRelaxationTime: 2,
      }),
    ).not.toThrow();
  });

  it("rejects unstable diffusion and buoyancy values", () => {
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        thermalDiffusivity: 0.201,
      }),
    ).toThrow("stability bounds");
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        waxThermalDiffusivity: 0.201,
      }),
    ).toThrow("stability bounds");
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        carrierRelaxationTime: 0.509,
      }),
    ).toThrow("stability bounds");
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        waxRelaxationTime: 0.509,
      }),
    ).toThrow("stability bounds");
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        buoyancyStrength: 0.0051,
      }),
    ).toThrow("stability bounds");
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        surfaceTension: 0.0201,
      }),
    ).toThrow("stability bounds");
    expect(() =>
      validateLiquidMotionCycleParameters({
        ...DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS,
        buoyancyStrength: -1e-4,
      }),
    ).toThrow("stability bounds");
  });
});
