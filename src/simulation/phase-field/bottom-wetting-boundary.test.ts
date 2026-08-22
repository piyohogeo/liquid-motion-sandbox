import { describe, expect, it } from "vitest";

import {
  bottomContactAngleCotangent,
  bottomWallNormalGradient,
  DEFAULT_BOTTOM_WETTING_BOUNDARY,
  isImpermeablePhaseBoundaryMode,
  PHASE_BOUNDARY_MODE,
  samplePhaseWithBottomWetting,
  validateBottomWettingBoundary,
  wallNormalConservativePhaseFlux,
} from "./bottom-wetting-boundary";

const grid = { width: 5, height: 4 };
const ramp = new Float64Array([
  0, 0.25, 0.5, 0.75, 1, 0, 0.25, 0.5, 0.75, 1, 0, 0.25, 0.5, 0.75, 1, 0, 0.25,
  0.5, 0.75, 1,
]);

describe("bottom Wax wetting boundary", () => {
  it("uses the provisional 15 degree Phase 3 default", () => {
    expect(DEFAULT_BOTTOM_WETTING_BOUNDARY.contactAngleDegrees).toBe(15);
  });

  it("defines only neutral mode as strict no-flux during the legacy rollback", () => {
    expect(isImpermeablePhaseBoundaryMode(PHASE_BOUNDARY_MODE.periodic)).toBe(
      false,
    );
    expect(
      isImpermeablePhaseBoundaryMode(PHASE_BOUNDARY_MODE.neutralNoFlux),
    ).toBe(true);
    expect(
      isImpermeablePhaseBoundaryMode(PHASE_BOUNDARY_MODE.bottomWetting),
    ).toBe(false);
  });

  it("reproduces neutral clamped ghost sampling exactly at 90 degrees", () => {
    expect(bottomContactAngleCotangent(90)).toBe(0);
    expect(samplePhaseWithBottomWetting(ramp, grid, 2, 4, 90)).toBe(
      ramp[3 * grid.width + 2],
    );
  });

  it("points the wall gradient toward Wax wetting at 45 degrees", () => {
    expect(bottomWallNormalGradient(0.25, 45)).toBeLessThan(0);
    expect(samplePhaseWithBottomWetting(ramp, grid, 2, 4, 45)).toBeLessThan(
      ramp[3 * grid.width + 2]!,
    );
  });

  it("reverses the wall gradient for Wax non-wetting at 135 degrees", () => {
    expect(bottomWallNormalGradient(0.25, 135)).toBeGreaterThan(0);
    expect(samplePhaseWithBottomWetting(ramp, grid, 2, 4, 135)).toBeGreaterThan(
      ramp[3 * grid.width + 2]!,
    );
  });

  it.each([
    [5, -1],
    [15, -1],
    [45, -1],
    [90, 0],
    [135, 1],
    [165, 1],
  ] as const)(
    "keeps the %s degree wall-gradient sign convention",
    (angle, sign) => {
      const gradient = bottomWallNormalGradient(0.25, angle);
      if (sign === 0) expect(gradient === 0).toBe(true);
      else expect(Math.sign(gradient)).toBe(sign);
    },
  );

  it("leaves top and side ghost sampling neutral", () => {
    expect(samplePhaseWithBottomWetting(ramp, grid, 2, -1, 45)).toBe(ramp[2]);
    expect(samplePhaseWithBottomWetting(ramp, grid, -1, 2, 45)).toBe(
      ramp[2 * grid.width],
    );
    expect(samplePhaseWithBottomWetting(ramp, grid, 5, 2, 45)).toBe(
      ramp[3 * grid.width - 1],
    );
  });

  it.each([0, 1])("keeps uniform phi=%s unchanged", (value) => {
    const uniform = new Float64Array(grid.width * grid.height).fill(value);
    for (const angle of [45, 90, 135])
      expect(samplePhaseWithBottomWetting(uniform, grid, 2, 4, angle)).toBe(
        value,
      );
  });

  it("keeps conservative phase flux through the bottom wall at zero", () => {
    expect(wallNormalConservativePhaseFlux()).toBe(0);
  });

  it("does not mutate or add phase mass when the angle changes", () => {
    const before = Array.from(ramp).reduce((sum, value) => sum + value, 0);
    for (const angle of [30, 45, 60, 90, 135])
      samplePhaseWithBottomWetting(ramp, grid, 2, 4, angle);
    expect(Array.from(ramp).reduce((sum, value) => sum + value, 0)).toBe(
      before,
    );
  });

  it("keeps the wetting sign independent of diffuse-interface width", () => {
    for (const interfaceWidth of [3, 6, 12]) {
      const tangentialGradient = 1 / interfaceWidth;
      expect(bottomWallNormalGradient(tangentialGradient, 45)).toBeLessThan(0);
      expect(bottomWallNormalGradient(tangentialGradient, 135)).toBeGreaterThan(
        0,
      );
    }
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, 4.9, 165.1, 180])(
    "rejects invalid contact angle %s",
    (contactAngleDegrees) => {
      expect(() =>
        validateBottomWettingBoundary({ contactAngleDegrees }),
      ).toThrow("Bottom contact angle");
    },
  );

  it("accepts the 5 degree lower bound", () => {
    expect(() =>
      validateBottomWettingBoundary({ contactAngleDegrees: 5 }),
    ).not.toThrow();
  });
});
