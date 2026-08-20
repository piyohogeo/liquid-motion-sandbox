import { describe, expect, it } from "vitest";

import { evaluateCapillaryForce } from "./capillary-force";
import type { PhaseFieldGrid } from "./conservative-allen-cahn";

const grid: PhaseFieldGrid = {
  width: 64,
  height: 64,
  cellWidth: 1,
  cellHeight: 1,
};

describe("phase-field capillary force candidate", () => {
  it("produces zero force in a uniform field", () => {
    const phase = new Float64Array(grid.width * grid.height).fill(0.4);
    const result = evaluateCapillaryForce(phase, grid, {
      surfaceTension: 0.02,
    });
    expect(maximumMagnitude(result.forceX, result.forceY)).toBe(0);
  });

  it("points inward on the right edge of a diffuse droplet", () => {
    const result = evaluateCapillaryForce(createDroplet(), grid, {
      surfaceTension: 0.02,
    });
    const edge = 32 * grid.width + 44;
    expect(result.curvature[edge]).toBeGreaterThan(0);
    expect(result.forceX[edge]).toBeLessThan(0);
    expect(Math.abs(result.forceY[edge] ?? 0)).toBeLessThan(1e-12);
  });

  it("has negligible net force for a centered periodic droplet", () => {
    const result = evaluateCapillaryForce(createDroplet(), grid, {
      surfaceTension: 0.02,
    });
    expect(sum(result.forceX)).toBeCloseTo(0, 12);
    expect(sum(result.forceY)).toBeCloseTo(0, 12);
  });

  it("scales linearly with surface tension", () => {
    const phase = createDroplet();
    const low = evaluateCapillaryForce(phase, grid, {
      surfaceTension: 0.01,
    });
    const high = evaluateCapillaryForce(phase, grid, {
      surfaceTension: 0.03,
    });
    expect(maximumMagnitude(high.forceX, high.forceY)).toBeCloseTo(
      3 * maximumMagnitude(low.forceX, low.forceY),
      12,
    );
  });

  it("rejects negative tension and non-finite phase", () => {
    const phase = createDroplet();
    expect(() =>
      evaluateCapillaryForce(phase, grid, { surfaceTension: -1 }),
    ).toThrow("valid");
    phase[3] = Number.NaN;
    expect(() =>
      evaluateCapillaryForce(phase, grid, { surfaceTension: 0.02 }),
    ).toThrow("non-finite");
  });
});

const createDroplet = (): Float64Array => {
  const phase = new Float64Array(grid.width * grid.height);
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const signedDistance = 12 - Math.hypot(x - 32, y - 32);
      phase[y * grid.width + x] =
        0.5 * (1 + Math.tanh((2 * signedDistance) / 6));
    }
  }
  return phase;
};

const sum = (values: Float64Array): number =>
  values.reduce((total, value) => total + value, 0);

const maximumMagnitude = (
  forceX: Float64Array,
  forceY: Float64Array,
): number => {
  let maximum = 0;
  for (let index = 0; index < forceX.length; index += 1) {
    maximum = Math.max(
      maximum,
      Math.hypot(forceX[index] ?? 0, forceY[index] ?? 0),
    );
  }
  return maximum;
};
