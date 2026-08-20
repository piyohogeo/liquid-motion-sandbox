import { describe, expect, it } from "vitest";

import {
  createEquilibriumGrid,
  D2Q9_DISTRIBUTION_COUNT,
  recoverGridCell,
} from "./bgk-candidate";
import { streamWithLinkBounceBack } from "./link-bounce-back-candidate";

describe("D2Q9 link bounce-back streaming candidate", () => {
  it("reflects a population at an outer wall", () => {
    const source = new Float64Array(D2Q9_DISTRIBUTION_COUNT);
    source[1] = 0.25;
    const result = streamWithLinkBounceBack(source, 1, 1, new Uint8Array(1));

    expect(result[1]).toBe(0);
    expect(result[3]).toBe(0.25);
  });

  it("reflects a population from a fluid-solid link", () => {
    const width = 2;
    const source = new Float64Array(width * D2Q9_DISTRIBUTION_COUNT);
    source[1] = 0.4;
    const result = streamWithLinkBounceBack(
      source,
      width,
      1,
      new Uint8Array([0, 1]),
    );

    expect(result[3]).toBe(0.4);
    expect(result[D2Q9_DISTRIBUTION_COUNT + 1]).toBe(0);
  });

  it("wraps only the axes explicitly configured as periodic", () => {
    const width = 3;
    const height = 2;
    const source = new Float64Array(width * height * D2Q9_DISTRIBUTION_COUNT);
    source[3] = 0.2;
    source[4] = 0.3;
    const result = streamWithLinkBounceBack(
      source,
      width,
      height,
      new Uint8Array(width * height),
      undefined,
      { x: "periodic", y: "wall" },
    );

    const wrappedCellOffset = (width - 1) * D2Q9_DISTRIBUTION_COUNT;
    expect(result[wrappedCellOffset + 3]).toBe(0.2);
    expect(result[2]).toBe(0.3);
  });

  it("keeps a uniform rest field macroscopically at rest", () => {
    const width = 5;
    const height = 4;
    const source = createEquilibriumGrid(width, height, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const result = streamWithLinkBounceBack(
      source,
      width,
      height,
      new Uint8Array(width * height),
    );

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const state = recoverGridCell(result, width, height, x, y);
        expect(state.density).toBeCloseTo(1, 14);
        expect(state.velocityX).toBe(0);
        expect(state.velocityY).toBe(0);
      }
    }
  });

  it("preserves total fluid population with an internal obstacle", () => {
    const width = 5;
    const height = 5;
    const solidMask = new Uint8Array(width * height);
    const obstacleCell = 2 * width + 2;
    solidMask[obstacleCell] = 1;
    const source = createEquilibriumGrid(width, height, (x, y) => ({
      density: 0.95 + 0.002 * (x + y),
      velocityX: 0.01,
      velocityY: -0.005,
    }));
    source.fill(
      0,
      obstacleCell * D2Q9_DISTRIBUTION_COUNT,
      (obstacleCell + 1) * D2Q9_DISTRIBUTION_COUNT,
    );
    const result = streamWithLinkBounceBack(source, width, height, solidMask);

    expect(sum(result)).toBeCloseTo(sum(source), 14);
    expect(
      sum(
        result.subarray(
          obstacleCell * D2Q9_DISTRIBUTION_COUNT,
          (obstacleCell + 1) * D2Q9_DISTRIBUTION_COUNT,
        ),
      ),
    ).toBe(0);
  });

  it("rejects occupied solid cells, invalid masks, and in-place streaming", () => {
    const occupiedSolid = new Float64Array(D2Q9_DISTRIBUTION_COUNT);
    occupiedSolid[0] = 1;
    const solidMask = new Uint8Array([1]);
    expect(() =>
      streamWithLinkBounceBack(occupiedSolid, 1, 1, solidMask),
    ).toThrow("must contain zero");

    const invalidMask = new Float64Array([Number.NaN]);
    expect(() =>
      streamWithLinkBounceBack(
        new Float64Array(D2Q9_DISTRIBUTION_COUNT),
        1,
        1,
        invalidMask,
      ),
    ).toThrow("invalid value");

    const source = new Float64Array(D2Q9_DISTRIBUTION_COUNT);
    expect(() =>
      streamWithLinkBounceBack(source, 1, 1, new Uint8Array(1), source),
    ).toThrow("distinct");
  });
});

const sum = (values: Float64Array<ArrayBufferLike>): number =>
  values.reduce((total, value) => total + value, 0);
