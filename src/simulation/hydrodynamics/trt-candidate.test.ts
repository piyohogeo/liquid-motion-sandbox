import { describe, expect, it } from "vitest";

import {
  collideBgk,
  createEquilibriumGrid,
  recoverGridCell,
  relaxationTimeFromViscosity,
  totalGridMomentum,
} from "./bgk-candidate";
import {
  advancePeriodicTrt,
  collideTrt,
  DEFAULT_TRT_MAGIC_PARAMETER,
  oddRelaxationTimeFromMagicParameter,
} from "./trt-candidate";

describe("D2Q9 TRT hydrodynamics candidate", () => {
  it("matches BGK when the even and odd relaxation times are equal", () => {
    const width = 4;
    const height = 5;
    const source = createPerturbedGrid(width, height);
    const relaxationTime = 0.86;
    const bgk = collideBgk(source, width, height, relaxationTime);
    const trt = collideTrt(
      source,
      width,
      height,
      relaxationTime,
      relaxationTime,
    );

    expect(maximumAbsoluteDifference(bgk, trt)).toBeLessThan(2e-16);
  });

  it("preserves mass and momentum with independently relaxed modes", () => {
    const width = 5;
    const height = 6;
    const source = createPerturbedGrid(width, height);
    const evenRelaxationTime = 0.8;
    const oddRelaxationTime =
      oddRelaxationTimeFromMagicParameter(evenRelaxationTime);
    const before = totalGridMomentum(source, width, height);
    const after = totalGridMomentum(
      collideTrt(source, width, height, evenRelaxationTime, oddRelaxationTime),
      width,
      height,
    );

    expect(after.mass).toBeCloseTo(before.mass, 13);
    expect(after.momentumX).toBeCloseTo(before.momentumX, 13);
    expect(after.momentumY).toBeCloseTo(before.momentumY, 13);
  });

  it("leaves uniform rest macroscopically unchanged", () => {
    const width = 6;
    const height = 4;
    const source = createEquilibriumGrid(width, height, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const evenRelaxationTime = 0.8;
    const result = advancePeriodicTrt(
      source,
      width,
      height,
      evenRelaxationTime,
      oddRelaxationTimeFromMagicParameter(evenRelaxationTime),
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

  it("reproduces shear-wave decay using the even relaxation viscosity", () => {
    const width = 4;
    const height = 64;
    const amplitude = 0.01;
    const viscosity = 0.1;
    const evenRelaxationTime = relaxationTimeFromViscosity(viscosity);
    const oddRelaxationTime =
      oddRelaxationTimeFromMagicParameter(evenRelaxationTime);
    let distributions = createEquilibriumGrid(width, height, (_x, y) => ({
      density: 1,
      velocityX: amplitude * Math.sin((2 * Math.PI * y) / height),
      velocityY: 0,
    }));

    const steps = 120;
    for (let step = 0; step < steps; step += 1) {
      distributions = advancePeriodicTrt(
        distributions,
        width,
        height,
        evenRelaxationTime,
        oddRelaxationTime,
      );
    }

    let projectedAmplitude = 0;
    for (let y = 0; y < height; y += 1) {
      let rowVelocity = 0;
      for (let x = 0; x < width; x += 1) {
        rowVelocity += recoverGridCell(
          distributions,
          width,
          height,
          x,
          y,
        ).velocityX;
      }
      projectedAmplitude +=
        (rowVelocity / width) * Math.sin((2 * Math.PI * y) / height);
    }
    projectedAmplitude *= 2 / height;

    const waveNumber = (2 * Math.PI) / height;
    const analyticAmplitude =
      amplitude * Math.exp(-viscosity * waveNumber * waveNumber * steps);
    const relativeError =
      Math.abs(projectedAmplitude - analyticAmplitude) / analyticAmplitude;
    expect(relativeError).toBeLessThan(0.001);
  });

  it("constructs and validates the odd relaxation time", () => {
    const evenRelaxationTime = 0.8;
    const oddRelaxationTime =
      oddRelaxationTimeFromMagicParameter(evenRelaxationTime);
    expect((evenRelaxationTime - 0.5) * (oddRelaxationTime - 0.5)).toBeCloseTo(
      DEFAULT_TRT_MAGIC_PARAMETER,
      15,
    );
    expect(() => oddRelaxationTimeFromMagicParameter(0.5)).toThrow(
      "greater than 0.5",
    );
    expect(() => oddRelaxationTimeFromMagicParameter(0.8, 0)).toThrow(
      "positive",
    );
  });
});

const createPerturbedGrid = (width: number, height: number): Float64Array => {
  const distributions = createEquilibriumGrid(width, height, (x, y) => ({
    density: 0.98 + 0.002 * (x + y),
    velocityX: 0.015 * Math.sin((2 * Math.PI * y) / height),
    velocityY: 0.01 * Math.cos((2 * Math.PI * x) / width),
  }));
  for (let cell = 0; cell < width * height; cell += 1) {
    const offset = cell * 9;
    distributions[offset + 1] = (distributions[offset + 1] ?? 0) + 0.0001;
    distributions[offset + 3] = (distributions[offset + 3] ?? 0) - 0.0001;
  }
  return distributions;
};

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
