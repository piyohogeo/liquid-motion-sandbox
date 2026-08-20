import { describe, expect, it } from "vitest";

import { createEquilibriumGrid } from "../simulation/hydrodynamics/bgk-candidate";
import { analyzeD2Q9Field } from "./d2q9-diagnostics";

describe("D2Q9 field diagnostics", () => {
  it("reports a uniform rest field", () => {
    const width = 3;
    const height = 2;
    const field = createEquilibriumGrid(width, height, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const diagnostics = analyzeD2Q9Field(field, width, height);

    expect(diagnostics.cellCount).toBe(6);
    expect(diagnostics.validCellCount).toBe(6);
    expect(diagnostics.invalidCellCount).toBe(0);
    expect(diagnostics.totalMass).toBeCloseTo(6, 14);
    expect(diagnostics.totalMomentumX).toBe(0);
    expect(diagnostics.totalMomentumY).toBe(0);
    expect(diagnostics.minimumDensity).toBeCloseTo(1, 14);
    expect(diagnostics.maximumDensity).toBeCloseTo(1, 14);
    expect(diagnostics.maximumLatticeSpeed).toBe(0);
    expect(diagnostics.maximumMach).toBe(0);
    expect(diagnostics.hasInstability).toBe(false);
  });

  it("finds the maximum lattice speed and Mach number", () => {
    const width = 2;
    const height = 2;
    const field = createEquilibriumGrid(width, height, (x, y) => ({
      density: 1,
      velocityX: x === 1 && y === 1 ? 0.03 : 0,
      velocityY: x === 1 && y === 1 ? 0.04 : 0,
    }));
    const diagnostics = analyzeD2Q9Field(field, width, height);

    expect(diagnostics.maximumLatticeSpeed).toBeCloseTo(0.05, 14);
    expect(diagnostics.maximumMach).toBeCloseTo(0.05 * Math.sqrt(3), 14);
  });

  it("flags non-finite distributions without reporting partial totals", () => {
    const field = createEquilibriumGrid(2, 2, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    field[0] = Number.NaN;
    field[1] = Number.POSITIVE_INFINITY;
    const diagnostics = analyzeD2Q9Field(field, 2, 2);

    expect(diagnostics.nonFiniteDistributionCount).toBe(2);
    expect(diagnostics.invalidCellCount).toBe(1);
    expect(diagnostics.validCellCount).toBe(3);
    expect(diagnostics.totalMass).toBeNull();
    expect(diagnostics.totalMomentumX).toBeNull();
    expect(diagnostics.totalMomentumY).toBeNull();
    expect(diagnostics.hasInstability).toBe(true);
  });

  it("flags non-positive recovered density", () => {
    const field = new Float64Array(9);
    field[0] = -1;
    const diagnostics = analyzeD2Q9Field(field, 1, 1);

    expect(diagnostics.nonPositiveDensityCellCount).toBe(1);
    expect(diagnostics.invalidCellCount).toBe(1);
    expect(diagnostics.validCellCount).toBe(0);
    expect(diagnostics.totalMass).toBe(-1);
    expect(diagnostics.minimumDensity).toBe(-1);
    expect(diagnostics.maximumDensity).toBe(-1);
    expect(diagnostics.maximumLatticeSpeed).toBeNull();
    expect(diagnostics.maximumMach).toBeNull();
    expect(diagnostics.hasInstability).toBe(true);
  });

  it("rejects mismatched dimensions", () => {
    expect(() => analyzeD2Q9Field(new Float64Array(9), 2, 2)).toThrow(
      "does not match",
    );
    expect(() => analyzeD2Q9Field(new Float64Array(0), 0, 1)).toThrow(
      "positive integers",
    );
  });
});
