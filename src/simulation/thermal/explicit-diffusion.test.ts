import { describe, expect, it } from "vitest";

import { periodicThermalModeTemperature } from "../reference/thermal-diffusion";
import {
  advancePeriodicDiffusion,
  advancePeriodicPhaseDependentDiffusion,
  evaluateDiffusionStability,
  type ExplicitDiffusionGrid,
  type ExplicitDiffusionStep,
} from "./explicit-diffusion";

const grid: ExplicitDiffusionGrid = {
  width: 64,
  height: 4,
  cellWidth: 2 / 64,
  cellHeight: 1,
};
const step: ExplicitDiffusionStep = {
  thermalDiffusivity: 0.015,
  timestep: 0.001,
};

describe("explicit periodic thermal diffusion candidate", () => {
  it("preserves a uniform rest field", () => {
    const source = new Float64Array(grid.width * grid.height).fill(0.375);
    const result = advancePeriodicDiffusion(source, grid, step);

    expect([...result]).toEqual([...source]);
  });

  it("preserves mean temperature while diffusing", () => {
    const source = createSineField();
    const initialMean = mean(source);
    let current = source;
    for (let iteration = 0; iteration < 100; iteration += 1) {
      current = advancePeriodicDiffusion(current, grid, step);
    }

    expect(mean(current)).toBeCloseTo(initialMean, 14);
  });

  it("tracks the analytic sinusoidal decay", () => {
    let current = createSineField();
    for (let iteration = 0; iteration < 100; iteration += 1) {
      current = advancePeriodicDiffusion(current, grid, step);
    }

    const elapsedTime = 100 * step.timestep;
    let squaredError = 0;
    let squaredReference = 0;
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const position = x * grid.cellWidth;
        const expected = periodicThermalModeTemperature(position, elapsedTime, {
          meanTemperature: 0.4,
          amplitude: 0.25,
          thermalDiffusivity: step.thermalDiffusivity,
          wavelength: 2,
        });
        const difference = (current[y * grid.width + x] ?? 0) - expected;
        squaredError += difference * difference;
        squaredReference += (expected - 0.4) * (expected - 0.4);
      }
    }

    expect(Math.sqrt(squaredError / squaredReference)).toBeLessThan(0.0002);
  });

  it("reports and rejects an unstable timestep", () => {
    const unstableStep = { ...step, timestep: 1 };
    expect(evaluateDiffusionStability(grid, unstableStep).stable).toBe(false);
    expect(() =>
      advancePeriodicDiffusion(createSineField(), grid, unstableStep),
    ).toThrow("exceeds 0.5");
  });

  it("rejects in-place updates and non-finite fields", () => {
    const source = createSineField();
    expect(() => advancePeriodicDiffusion(source, grid, step, source)).toThrow(
      "distinct",
    );
    source[3] = Number.NaN;
    expect(() => advancePeriodicDiffusion(source, grid, step)).toThrow(
      "non-finite",
    );
  });
});

describe("phase-dependent periodic thermal diffusion", () => {
  it("matches constant diffusion for either uniform phase", () => {
    const source = createSineField();
    const expected = advancePeriodicDiffusion(source, grid, step);
    for (const phaseValue of [0, 1]) {
      const phase = new Float64Array(source.length).fill(phaseValue);
      const result = advancePeriodicPhaseDependentDiffusion(
        source,
        phase,
        grid,
        {
          carrierThermalDiffusivity: step.thermalDiffusivity,
          waxThermalDiffusivity: step.thermalDiffusivity,
          timestep: step.timestep,
        },
      );
      expect([...result]).toEqual([...expected]);
    }
  });

  it("preserves mean temperature across a discontinuous phase field", () => {
    const phase = new Float64Array(grid.width * grid.height);
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        phase[y * grid.width + x] = x < grid.width / 2 ? 0 : 1;
      }
    }
    const initial = createSineField();
    const initialMean = mean(initial);
    let current = initial;
    for (let iteration = 0; iteration < 100; iteration += 1) {
      current = advancePeriodicPhaseDependentDiffusion(current, phase, grid, {
        carrierThermalDiffusivity: 0.01,
        waxThermalDiffusivity: 0.02,
        timestep: step.timestep,
      });
    }

    expect(mean(current)).toBeCloseTo(initialMean, 14);
    expect(Math.max(...current) - Math.min(...current)).toBeLessThan(
      Math.max(...initial) - Math.min(...initial),
    );
  });

  it("validates phase values and stability using the faster material", () => {
    const source = createSineField();
    const phase = new Float64Array(source.length);
    phase[3] = Number.NaN;
    expect(() =>
      advancePeriodicPhaseDependentDiffusion(source, phase, grid, {
        carrierThermalDiffusivity: 0.01,
        waxThermalDiffusivity: 0.02,
        timestep: step.timestep,
      }),
    ).toThrow("Phase field");

    expect(() =>
      advancePeriodicPhaseDependentDiffusion(
        source,
        new Float64Array(source.length),
        grid,
        {
          carrierThermalDiffusivity: 0.01,
          waxThermalDiffusivity: 0.2,
          timestep: 1,
        },
      ),
    ).toThrow("exceeds 0.5");
  });
});

const createSineField = (): Float64Array => {
  const field = new Float64Array(grid.width * grid.height);
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      field[y * grid.width + x] = periodicThermalModeTemperature(
        x * grid.cellWidth,
        0,
        {
          meanTemperature: 0.4,
          amplitude: 0.25,
          thermalDiffusivity: step.thermalDiffusivity,
          wavelength: 2,
        },
      );
    }
  }
  return field;
};

const mean = (values: Float64Array): number =>
  values.reduce((sum, value) => sum + value, 0) / values.length;
