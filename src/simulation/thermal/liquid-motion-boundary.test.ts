import { describe, expect, it } from "vitest";

import {
  boundaryTemperatureAt,
  boundaryCouplingForTimestep,
  DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
  relaxBoundaryTemperature,
  validateLiquidMotionThermalBoundary,
} from "./liquid-motion-boundary";

describe("liquid-motion thermal boundary", () => {
  it("uses the provisional Phase 3 geometry and temperatures", () => {
    expect(DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY).toMatchObject({
      heaterCenterX: 0.5,
      heaterWidth: 0.7,
      heaterTemperature: 1,
      heaterResponseTime: 0,
      sideTemperature: 0.4,
      coolingResponseTime: 0,
    });
  });

  it("cools the top and side walls", () => {
    const boundary = DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY;
    expect(boundaryTemperatureAt(5, 0, 11, 21, boundary)).toBe(0);
    expect(boundaryTemperatureAt(0, 10, 11, 21, boundary)).toBe(0.4);
    expect(boundaryTemperatureAt(10, 10, 11, 21, boundary)).toBe(0.4);
  });

  it("heats only the configured bottom segment", () => {
    const boundary = DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY;
    expect(boundaryTemperatureAt(5, 20, 11, 21, boundary)).toBe(1);
    expect(boundaryTemperatureAt(0, 20, 11, 21, boundary)).toBe(0.4);
    expect(boundaryTemperatureAt(10, 20, 11, 21, boundary)).toBe(0.4);
    expect(boundaryTemperatureAt(5, 10, 11, 21, boundary)).toBeNull();
  });

  it("moves and narrows the heater without changing wall cooling", () => {
    const boundary = {
      ...DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
      heaterCenterX: 0.2,
      heaterWidth: 0.2,
    };
    expect(boundaryTemperatureAt(2, 20, 11, 21, boundary)).toBe(1);
    expect(boundaryTemperatureAt(5, 20, 11, 21, boundary)).toBe(0.4);
  });

  it("derives timestep-independent relaxation from response time", () => {
    expect(boundaryCouplingForTimestep(1, 0)).toBe(1);
    expect(boundaryCouplingForTimestep(1, 20)).toBeCloseTo(
      1 - Math.exp(-1 / 20),
      14,
    );
    expect(boundaryCouplingForTimestep(0.5, 20)).toBeCloseTo(
      1 - Math.exp(-0.5 / 20),
      14,
    );
    expect(relaxBoundaryTemperature(0.4, 1, 1, 0)).toBe(1);
    expect(relaxBoundaryTemperature(0.4, 1, 1, 20)).toBeCloseTo(
      0.4 + (1 - Math.exp(-1 / 20)) * 0.6,
      14,
    );
    expect(() => boundaryCouplingForTimestep(1, -0.01)).toThrow("bounded");
  });

  it("rejects unsafe boundary values and coordinates", () => {
    expect(() =>
      validateLiquidMotionThermalBoundary({
        ...DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
        sideTemperature: 0.6,
      }),
    ).not.toThrow();
    expect(() =>
      validateLiquidMotionThermalBoundary({
        ...DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
        sideTemperature: 0.61,
      }),
    ).toThrow("bounded");
    expect(() =>
      validateLiquidMotionThermalBoundary({
        ...DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
        heaterWidth: 1.1,
      }),
    ).toThrow("bounded");
    expect(() =>
      boundaryTemperatureAt(
        -1,
        0,
        11,
        21,
        DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
      ),
    ).toThrow("inside");
    expect(() =>
      validateLiquidMotionThermalBoundary({
        ...DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
        coolingResponseTime: 601,
      }),
    ).toThrow("bounded");
  });
});
