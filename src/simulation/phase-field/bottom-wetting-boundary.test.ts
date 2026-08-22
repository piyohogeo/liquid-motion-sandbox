import { describe, expect, it } from "vitest";

import {
  bottomWallEnergyCoefficient,
  bottomWallFreeEnergyDensity,
  bottomWallFreeEnergyNormalGradient,
  bottomWallNormalAdvectivePhaseFlux,
  conservativeVolumeDistributionWeight,
  DEFAULT_BOTTOM_WETTING_BOUNDARY,
  isBottomFilmModel,
  isImpermeablePhaseBoundaryMode,
  isWallFreeEnergyModel,
  PHASE_BOUNDARY_MODE,
  samplePhaseWithBottomWetting,
  usesPeriodicMassProjection,
  validateBottomWettingBoundary,
} from "./bottom-wetting-boundary";

const grid = { width: 5, height: 4 };
const ramp = new Float64Array([
  0, 0.25, 0.5, 0.75, 1, 0, 0.25, 0.5, 0.75, 1, 0, 0.25, 0.5, 0.75, 1, 0, 0.25,
  0.5, 0.75, 1,
]);

describe("bottom Wax wetting boundary", () => {
  it("uses the provisional 15 degree Phase 3 default", () => {
    expect(DEFAULT_BOTTOM_WETTING_BOUNDARY.contactAngleDegrees).toBe(15);
    expect(DEFAULT_BOTTOM_WETTING_BOUNDARY.model).toBe(
      "legacy-projection-bottom-film",
    );
  });

  it("defines neutral and wall-free-energy modes as impermeable", () => {
    expect(isImpermeablePhaseBoundaryMode(PHASE_BOUNDARY_MODE.periodic)).toBe(
      false,
    );
    expect(
      isImpermeablePhaseBoundaryMode(PHASE_BOUNDARY_MODE.neutralNoFlux),
    ).toBe(true);
    expect(
      isImpermeablePhaseBoundaryMode(PHASE_BOUNDARY_MODE.bottomWettingLegacy),
    ).toBe(false);
    expect(
      isImpermeablePhaseBoundaryMode(PHASE_BOUNDARY_MODE.bottomWallFreeEnergy),
    ).toBe(true);
  });

  it("reproduces neutral clamped ghost sampling exactly at 90 degrees", () => {
    expect(bottomWallEnergyCoefficient(90, 6)).toBe(0);
    expect(
      samplePhaseWithBottomWetting(ramp, grid, 2, 4, 90, 6, "wall-free-energy"),
    ).toBe(ramp[3 * grid.width + 2]);
  });

  it("points the wall gradient toward Wax wetting at 45 degrees", () => {
    expect(bottomWallFreeEnergyNormalGradient(0.5, 45, 6)).toBeLessThan(0);
    expect(
      samplePhaseWithBottomWetting(ramp, grid, 2, 4, 45, 6, "wall-free-energy"),
    ).toBeLessThan(ramp[3 * grid.width + 2]!);
  });

  it("reverses the wall gradient for Wax non-wetting at 135 degrees", () => {
    expect(bottomWallFreeEnergyNormalGradient(0.5, 135, 6)).toBeGreaterThan(0);
    expect(
      samplePhaseWithBottomWetting(
        ramp,
        grid,
        2,
        4,
        135,
        6,
        "wall-free-energy",
      ),
    ).toBeGreaterThan(ramp[3 * grid.width + 2]!);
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
      const gradient = bottomWallFreeEnergyNormalGradient(0.5, angle, 6);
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

  it("keeps normal phase advection through the bottom wall at zero", () => {
    expect(bottomWallNormalAdvectivePhaseFlux()).toBe(0);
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
      expect(
        bottomWallFreeEnergyNormalGradient(0.5, 45, interfaceWidth),
      ).toBeLessThan(0);
      expect(
        bottomWallFreeEnergyNormalGradient(0.5, 135, interfaceWidth),
      ).toBeGreaterThan(0);
    }
  });

  it("uses the diffuse profile derivative at the interface center", () => {
    expect(bottomWallFreeEnergyNormalGradient(0.5, 60, 6)).toBeCloseTo(
      -Math.cos(Math.PI / 3) / 6,
    );
    expect(Math.abs(bottomWallFreeEnergyNormalGradient(0, 45, 6))).toBe(0);
    expect(Math.abs(bottomWallFreeEnergyNormalGradient(1, 45, 6))).toBe(0);
  });

  it("matches the derivative of the cubic wall free-energy density", () => {
    const phase = 0.42;
    const delta = 1e-6;
    const numericalDerivative =
      (bottomWallFreeEnergyDensity(phase + delta, 45, 6) -
        bottomWallFreeEnergyDensity(phase - delta, 45, 6)) /
      (2 * delta);
    expect(numericalDerivative).toBeCloseTo(
      bottomWallFreeEnergyNormalGradient(phase, 45, 6),
      8,
    );
  });

  it("uses a bounded conservative volume-distribution weight", () => {
    expect(conservativeVolumeDistributionWeight(0)).toBe(0);
    expect(conservativeVolumeDistributionWeight(0.5)).toBe(1);
    expect(conservativeVolumeDistributionWeight(1)).toBe(0);
    expect(conservativeVolumeDistributionWeight(-0.01)).toBe(0);
    expect(conservativeVolumeDistributionWeight(1.01)).toBe(0);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 0, 4.9, 165.1, 180])(
    "rejects invalid contact angle %s",
    (contactAngleDegrees) => {
      expect(() =>
        validateBottomWettingBoundary({
          contactAngleDegrees,
          model: "legacy",
        }),
      ).toThrow("Bottom contact angle");
    },
  );

  it("accepts the 5 degree lower bound", () => {
    expect(() =>
      validateBottomWettingBoundary({
        contactAngleDegrees: 5,
        model: "legacy",
      }),
    ).not.toThrow();
  });

  it("rejects an unknown boundary model", () => {
    expect(() =>
      validateBottomWettingBoundary({
        contactAngleDegrees: 45,
        model: "adhesion" as never,
      }),
    ).toThrow("Unsupported bottom wetting model");
  });

  it("treats legacy-projection as the legacy ghost but projection-enabled", () => {
    const ghostY = grid.height;
    const legacy = samplePhaseWithBottomWetting(
      ramp,
      grid,
      2,
      ghostY,
      45,
      6,
      "legacy",
    );
    const projected = samplePhaseWithBottomWetting(
      ramp,
      grid,
      2,
      ghostY,
      45,
      6,
      "legacy-projection",
    );
    expect(projected).toBe(legacy);
    expect(isWallFreeEnergyModel("legacy-projection")).toBe(false);
    expect(isWallFreeEnergyModel("wall-free-energy")).toBe(true);
    expect(usesPeriodicMassProjection("legacy")).toBe(false);
    expect(usesPeriodicMassProjection("legacy-projection")).toBe(true);
    expect(usesPeriodicMassProjection("wall-free-energy")).toBe(true);
  });

  it("treats the bottom-film model as legacy ghost, projection-enabled, and film-enabled", () => {
    const ghostY = grid.height;
    const legacy = samplePhaseWithBottomWetting(
      ramp,
      grid,
      2,
      ghostY,
      45,
      6,
      "legacy",
    );
    const film = samplePhaseWithBottomWetting(
      ramp,
      grid,
      2,
      ghostY,
      45,
      6,
      "legacy-projection-bottom-film",
    );
    expect(film).toBe(legacy);
    expect(isWallFreeEnergyModel("legacy-projection-bottom-film")).toBe(false);
    expect(usesPeriodicMassProjection("legacy-projection-bottom-film")).toBe(
      true,
    );
    expect(isBottomFilmModel("legacy-projection-bottom-film")).toBe(true);
    expect(isBottomFilmModel("legacy-projection")).toBe(false);
  });
});
