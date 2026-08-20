import { describe, expect, it } from "vitest";

import { createEquilibriumGrid, totalGridMomentum } from "./bgk-candidate";
import {
  advanceBgkGuoChannel,
  analyticPoiseuilleVelocity,
  recoverGuoPhysicalVelocity,
} from "./poiseuille-channel-candidate";

describe("BGK Guo Poiseuille channel validation", () => {
  it("converges to the wall-bounded analytic profile", () => {
    const width = 4;
    const height = 8;
    const cellCount = width * height;
    const density = 1;
    const forceDensityX = 1e-6;
    const relaxationTime = 1.1;
    const forceX = new Float64Array(cellCount).fill(forceDensityX);
    const forceY = new Float64Array(cellCount);
    const solidMask = new Uint8Array(cellCount);
    let distributions = createEquilibriumGrid(width, height, () => ({
      density,
      velocityX: 0,
      velocityY: 0,
    }));
    const initialMass = totalGridMomentum(distributions, width, height).mass;

    for (let step = 0; step < 4_000; step += 1) {
      distributions = advanceBgkGuoChannel(
        distributions,
        width,
        height,
        relaxationTime,
        forceX,
        forceY,
        solidMask,
      );
    }

    const measuredRows: number[] = [];
    const analyticRows: number[] = [];
    let maximumTransverseVelocity = 0;
    for (let y = 0; y < height; y += 1) {
      let rowVelocity = 0;
      for (let x = 0; x < width; x += 1) {
        const velocity = recoverGuoPhysicalVelocity(
          distributions,
          width,
          height,
          x,
          y,
          forceDensityX,
          0,
        );
        rowVelocity += velocity.x;
        maximumTransverseVelocity = Math.max(
          maximumTransverseVelocity,
          Math.abs(velocity.y),
        );
      }
      measuredRows.push(rowVelocity / width);
      analyticRows.push(
        analyticPoiseuilleVelocity(
          y,
          height,
          forceDensityX,
          density,
          relaxationTime,
        ),
      );
    }

    let squaredError = 0;
    let squaredReference = 0;
    for (let row = 0; row < height; row += 1) {
      const measured = measuredRows[row] ?? 0;
      const expected = analyticRows[row] ?? 0;
      squaredError += (measured - expected) * (measured - expected);
      squaredReference += expected * expected;
      expect(measuredRows[row]).toBeCloseTo(
        measuredRows[height - 1 - row] ?? 0,
        12,
      );
    }

    expect(Math.sqrt(squaredError / squaredReference)).toBeLessThan(0.02);
    expect(maximumTransverseVelocity).toBeLessThan(1e-14);
    expect(totalGridMomentum(distributions, width, height).mass).toBeCloseTo(
      initialMass,
      10,
    );
  });

  it("validates analytic profile coordinates", () => {
    expect(() => analyticPoiseuilleVelocity(-1, 8, 1e-6, 1, 1)).toThrow(
      "valid range",
    );
    expect(() => analyticPoiseuilleVelocity(8, 8, 1e-6, 1, 1)).toThrow(
      "valid range",
    );
  });
});
