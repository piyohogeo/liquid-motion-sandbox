import { describe, expect, it } from "vitest";

import {
  advancePeriodicUpwindTransport,
  evaluateTransportStability,
  type PeriodicTransportGrid,
  type TransportStep,
} from "./upwind-advection-diffusion-candidate";

const grid: PeriodicTransportGrid = {
  width: 64,
  height: 4,
  cellWidth: 1 / 64,
  cellHeight: 1,
};
const step: TransportStep = {
  timestep: 0.002,
  thermalDiffusivity: 0.001,
};

describe("periodic upwind advection-diffusion candidate", () => {
  it("preserves a uniform field under constant velocity", () => {
    const cellCount = grid.width * grid.height;
    const source = new Float64Array(cellCount).fill(0.42);
    const velocityX = new Float64Array(cellCount).fill(0.1);
    const velocityY = new Float64Array(cellCount).fill(-0.03);
    const result = advancePeriodicUpwindTransport(
      source,
      velocityX,
      velocityY,
      grid,
      step,
    );

    expect([...result]).toEqual([...source]);
  });

  it("conserves mean temperature in flux form", () => {
    const source = createSineField();
    const velocityX = new Float64Array(source.length);
    const velocityY = new Float64Array(source.length);
    for (let cell = 0; cell < source.length; cell += 1) {
      velocityX[cell] = 0.04 * Math.sin((2 * Math.PI * cell) / source.length);
      velocityY[cell] = 0.02 * Math.cos((2 * Math.PI * cell) / source.length);
    }
    const initialMean = mean(source);
    const result = advancePeriodicUpwindTransport(
      source,
      velocityX,
      velocityY,
      grid,
      step,
    );

    expect(mean(result)).toBeCloseTo(initialMean, 15);
  });

  it("tracks periodic translation and analytic diffusion decay", () => {
    const velocity = 0.1;
    let temperature = createSineField();
    const velocityX = new Float64Array(temperature.length).fill(velocity);
    const velocityY = new Float64Array(temperature.length);
    const steps = 100;
    for (let iteration = 0; iteration < steps; iteration += 1) {
      temperature = advancePeriodicUpwindTransport(
        temperature,
        velocityX,
        velocityY,
        grid,
        step,
      );
    }

    const elapsedTime = steps * step.timestep;
    const waveNumber = 2 * Math.PI;
    const decayedAmplitude =
      0.25 *
      Math.exp(
        -step.thermalDiffusivity * waveNumber * waveNumber * elapsedTime,
      );
    let squaredError = 0;
    let squaredReference = 0;
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const expected =
          0.4 +
          decayedAmplitude *
            Math.sin(
              waveNumber * (x * grid.cellWidth - velocity * elapsedTime),
            );
        const difference = (temperature[y * grid.width + x] ?? 0) - expected;
        squaredError += difference * difference;
        squaredReference += (expected - 0.4) * (expected - 0.4);
      }
    }

    expect(Math.sqrt(squaredError / squaredReference)).toBeLessThan(0.02);
    expect(mean(temperature)).toBeCloseTo(0.4, 14);
  });

  it("reports and rejects a combined unstable timestep", () => {
    const cellCount = grid.width * grid.height;
    const velocityX = new Float64Array(cellCount).fill(10);
    const velocityY = new Float64Array(cellCount);
    const stability = evaluateTransportStability(
      velocityX,
      velocityY,
      grid,
      step,
    );
    expect(stability.stable).toBe(false);
    expect(() =>
      advancePeriodicUpwindTransport(
        createSineField(),
        velocityX,
        velocityY,
        grid,
        step,
      ),
    ).toThrow("exceeds 1");
  });

  it("rejects in-place and non-finite fields", () => {
    const source = createSineField();
    const velocityX = new Float64Array(source.length);
    const velocityY = new Float64Array(source.length);
    expect(() =>
      advancePeriodicUpwindTransport(
        source,
        velocityX,
        velocityY,
        grid,
        step,
        source,
      ),
    ).toThrow("distinct");
    velocityX[3] = Number.NaN;
    expect(() =>
      advancePeriodicUpwindTransport(source, velocityX, velocityY, grid, step),
    ).toThrow("non-finite");
  });
});

const createSineField = (): Float64Array => {
  const field = new Float64Array(grid.width * grid.height);
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      field[y * grid.width + x] =
        0.4 + 0.25 * Math.sin(2 * Math.PI * x * grid.cellWidth);
    }
  }
  return field;
};

const mean = (values: Float64Array<ArrayBufferLike>): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
