import { describe, expect, it } from "vitest";

import {
  boundaryTemperatureAt,
  DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
  validateLiquidMotionThermalBoundary,
} from "./liquid-motion-boundary";

describe("liquid-motion thermal boundary", () => {
  it("cools the top and side walls", () => {
    const boundary = DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY;
    expect(boundaryTemperatureAt(5, 0, 11, 21, boundary)).toBe(0);
    expect(boundaryTemperatureAt(0, 10, 11, 21, boundary)).toBe(0.05);
    expect(boundaryTemperatureAt(10, 10, 11, 21, boundary)).toBe(0.05);
  });

  it("heats only the configured bottom segment", () => {
    const boundary = DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY;
    expect(boundaryTemperatureAt(5, 20, 11, 21, boundary)).toBe(1);
    expect(boundaryTemperatureAt(0, 20, 11, 21, boundary)).toBe(0.05);
    expect(boundaryTemperatureAt(10, 20, 11, 21, boundary)).toBe(0.05);
    expect(boundaryTemperatureAt(5, 10, 11, 21, boundary)).toBeNull();
  });

  it("moves and narrows the heater without changing wall cooling", () => {
    const boundary = {
      ...DEFAULT_LIQUID_MOTION_THERMAL_BOUNDARY,
      heaterCenterX: 0.2,
      heaterWidth: 0.2,
    };
    expect(boundaryTemperatureAt(2, 20, 11, 21, boundary)).toBe(1);
    expect(boundaryTemperatureAt(5, 20, 11, 21, boundary)).toBe(0.05);
  });

  it("rejects unsafe boundary values and coordinates", () => {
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
  });
});
