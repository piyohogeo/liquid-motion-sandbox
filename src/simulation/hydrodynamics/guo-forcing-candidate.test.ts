import { describe, expect, it } from "vitest";

import {
  collideBgk,
  createEquilibriumGrid,
  totalGridMomentum,
} from "./bgk-candidate";
import {
  advancePeriodicBgkWithGuoForce,
  collideBgkWithGuoForce,
} from "./guo-forcing-candidate";

describe("D2Q9 BGK Guo forcing candidate", () => {
  it("matches unforced BGK when the force field is zero", () => {
    const width = 4;
    const height = 3;
    const source = createEquilibriumGrid(width, height, (x, y) => ({
      density: 0.98 + 0.002 * (x + y),
      velocityX: 0.01 * y,
      velocityY: -0.005 * x,
    }));
    const zero = new Float64Array(width * height);
    const relaxationTime = 0.82;
    const expected = collideBgk(source, width, height, relaxationTime);
    const actual = collideBgkWithGuoForce(
      source,
      width,
      height,
      relaxationTime,
      zero,
      zero,
    );

    expect(maximumAbsoluteDifference(actual, expected)).toBeLessThan(2e-16);
  });

  it("adds the expected impulse while preserving mass", () => {
    const width = 4;
    const height = 3;
    const cellCount = width * height;
    const forcePerCellX = 1e-5;
    const forcePerCellY = -2e-6;
    const forceX = new Float64Array(cellCount).fill(forcePerCellX);
    const forceY = new Float64Array(cellCount).fill(forcePerCellY);
    let distributions = createEquilibriumGrid(width, height, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const initial = totalGridMomentum(distributions, width, height);

    const steps = 50;
    for (let step = 0; step < steps; step += 1) {
      distributions = advancePeriodicBgkWithGuoForce(
        distributions,
        width,
        height,
        0.8,
        forceX,
        forceY,
      );
    }
    const final = totalGridMomentum(distributions, width, height);

    expect(final.mass).toBeCloseTo(initial.mass, 12);
    expect(final.momentumX).toBeCloseTo(cellCount * forcePerCellX * steps, 12);
    expect(final.momentumY).toBeCloseTo(cellCount * forcePerCellY * steps, 12);
  });

  it("preserves global momentum for a zero-net-force field", () => {
    const width = 6;
    const height = 4;
    const cellCount = width * height;
    const forceX = new Float64Array(cellCount);
    const forceY = new Float64Array(cellCount);
    for (let cell = 0; cell < cellCount; cell += 1) {
      forceX[cell] = cell % 2 === 0 ? 2e-5 : -2e-5;
    }
    const source = createEquilibriumGrid(width, height, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const result = advancePeriodicBgkWithGuoForce(
      source,
      width,
      height,
      0.9,
      forceX,
      forceY,
    );
    const momentum = totalGridMomentum(result, width, height);

    expect(momentum.mass).toBeCloseTo(cellCount, 13);
    expect(momentum.momentumX).toBeCloseTo(0, 14);
    expect(momentum.momentumY).toBeCloseTo(0, 14);
  });

  it("rejects malformed or non-finite force state", () => {
    const source = createEquilibriumGrid(2, 2, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const forceX = new Float64Array(4);
    const forceY = new Float64Array(4);
    forceX[2] = Number.NaN;
    expect(() =>
      collideBgkWithGuoForce(source, 2, 2, 0.8, forceX, forceY),
    ).toThrow("non-finite");
    expect(() =>
      collideBgkWithGuoForce(source, 2, 2, 0.5, new Float64Array(4), forceY),
    ).toThrow("exceed 0.5");
  });
});

const maximumAbsoluteDifference = (
  left: Float64Array<ArrayBufferLike>,
  right: Float64Array<ArrayBufferLike>,
): number => {
  let maximum = 0;
  for (let index = 0; index < left.length; index += 1) {
    maximum = Math.max(
      maximum,
      Math.abs((left[index] ?? 0) - (right[index] ?? 0)),
    );
  }
  return maximum;
};
