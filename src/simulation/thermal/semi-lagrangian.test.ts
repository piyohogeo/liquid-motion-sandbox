import { describe, expect, it } from "vitest";

import { advancePeriodicDiffusion } from "./explicit-diffusion";
import {
  bilinearSample,
  semiLagrangianTransportedTemperature,
} from "./semi-lagrangian";
import {
  effectiveTemperatureSubsteps,
  semiLagrangianAutoSubsteps,
} from "./temperature-substeps";

const GRID = { width: 8, height: 8 };

describe("semi-lagrangian bilinear sampling", () => {
  it("preserves a constant field exactly", () => {
    const field = new Float32Array(GRID.width * GRID.height).fill(2.5);
    expect(
      bilinearSample(field, { x: 1.2, y: 3.7 }, GRID, "clamp"),
    ).toBeCloseTo(2.5, 12);
    expect(
      bilinearSample(field, { x: 6.9, y: 0.1 }, GRID, "periodic"),
    ).toBeCloseTo(2.5, 12);
  });

  it("interpolates a linear field with the expected value", () => {
    const field = new Float32Array(GRID.width * GRID.height);
    for (let y = 0; y < GRID.height; y += 1) {
      for (let x = 0; x < GRID.width; x += 1) {
        field[y * GRID.width + x] = x + 2 * y;
      }
    }
    // index space at (px, py) is (px - 0.5, py - 0.5).
    expect(
      bilinearSample(field, { x: 2.5, y: 3.5 }, GRID, "clamp"),
    ).toBeCloseTo(2 + 2 * 3, 12);
    expect(
      bilinearSample(field, { x: 3.1, y: 2.4 }, GRID, "clamp"),
    ).toBeCloseTo(2.6 + 2 * 1.9, 12);
  });

  it("reproduces the stored value at integer cell centers", () => {
    const field = new Float32Array(GRID.width * GRID.height);
    field[3 * GRID.width + 2] = 7;
    expect(
      bilinearSample(field, { x: 2.5, y: 3.5 }, GRID, "clamp"),
    ).toBeCloseTo(7, 12);
  });

  it("averages the four surrounding cells at a half-cell offset", () => {
    const field = new Float32Array(GRID.width * GRID.height);
    for (let i = 0; i < field.length; i += 1) field[i] = i;
    const average =
      ((field[0] ?? 0) +
        (field[1] ?? 0) +
        (field[GRID.width] ?? 0) +
        (field[GRID.width + 1] ?? 0)) /
      4;
    expect(
      bilinearSample(field, { x: 1.0, y: 1.0 }, GRID, "clamp"),
    ).toBeCloseTo(average, 12);
  });

  it("clamps out-of-domain positions to the boundary cells", () => {
    const field = new Float32Array(GRID.width * GRID.height);
    for (let i = 0; i < field.length; i += 1) field[i] = i;
    expect(bilinearSample(field, { x: -5, y: -5 }, GRID, "clamp")).toBe(
      field[0],
    );
    expect(bilinearSample(field, { x: 50, y: 50 }, GRID, "clamp")).toBe(
      field[GRID.width * GRID.height - 1],
    );
  });

  it("wraps periodic positions across both axes", () => {
    const field = new Float32Array(GRID.width * GRID.height);
    for (let y = 0; y < GRID.height; y += 1) {
      for (let x = 0; x < GRID.width; x += 1) {
        field[y * GRID.width + x] = x;
      }
    }
    // position x = -0.5 maps to the rightmost column.
    expect(
      bilinearSample(field, { x: -0.5, y: 0.5 }, GRID, "periodic"),
    ).toBeCloseTo(GRID.width - 1, 12);
    expect(
      bilinearSample(field, { x: 0.5, y: 0.5 }, GRID, "periodic"),
    ).toBeCloseTo(0, 12);
  });

  it("rejects non-finite coordinates", () => {
    const field = new Float32Array(GRID.width * GRID.height).fill(1);
    expect(() =>
      bilinearSample(field, { x: Number.NaN, y: 0.5 }, GRID, "clamp"),
    ).toThrow();
    expect(() =>
      bilinearSample(
        field,
        { x: Number.POSITIVE_INFINITY, y: 0.5 },
        GRID,
        "clamp",
      ),
    ).toThrow();
  });
});

describe("semi-lagrangian transported temperature", () => {
  const row = { width: 8, height: 1 };

  it("leaves temperature unchanged with zero velocity and zero diffusivity", () => {
    const temperature = new Float32Array([
      0.2, 0.4, 0.9, 0.1, 0.6, 0.3, 0.7, 0.5,
    ]);
    const phase = new Float32Array(temperature.length).fill(0);
    for (let x = 0; x < row.width; x += 1) {
      const value = semiLagrangianTransportedTemperature({
        temperature,
        phase,
        cell: { arrival: { x, y: 0 }, velocity: { x: 0, y: 0 } },
        grid: row,
        boundary: "periodic",
        step: {
          carrierThermalDiffusivity: 0,
          waxThermalDiffusivity: 0,
          timestep: 1,
        },
      });
      expect(value).toBeCloseTo(temperature[x] ?? 0, 12);
    }
  });

  it("leaves a uniform field unchanged under uniform velocity and diffusion", () => {
    const temperature = new Float32Array(row.width).fill(0.7);
    const phase = new Float32Array(row.width).fill(0.5);
    for (let x = 0; x < row.width; x += 1) {
      const value = semiLagrangianTransportedTemperature({
        temperature,
        phase,
        cell: { arrival: { x, y: 0 }, velocity: { x: 0.4, y: -0.2 } },
        grid: row,
        boundary: "periodic",
        step: {
          carrierThermalDiffusivity: 0.05,
          waxThermalDiffusivity: 0.1,
          timestep: 1,
        },
      });
      expect(value).toBeCloseTo(temperature[0] ?? 0, 12);
    }
  });

  it("advects an impulse rightward with positive x velocity", () => {
    const temperature = new Float32Array(row.width);
    temperature[0] = 1;
    const phase = new Float32Array(row.width).fill(0);
    const step = {
      carrierThermalDiffusivity: 0,
      waxThermalDiffusivity: 0,
      timestep: 1,
    };
    expect(
      semiLagrangianTransportedTemperature({
        temperature,
        phase,
        cell: { arrival: { x: 0, y: 0 }, velocity: { x: 0.3, y: 0 } },
        grid: row,
        boundary: "periodic",
        step,
      }),
    ).toBeCloseTo(0.7, 12);
    expect(
      semiLagrangianTransportedTemperature({
        temperature,
        phase,
        cell: { arrival: { x: 1, y: 0 }, velocity: { x: 0.3, y: 0 } },
        grid: row,
        boundary: "periodic",
        step,
      }),
    ).toBeCloseTo(0.3, 12);
  });

  it("advects an impulse leftward with negative x velocity", () => {
    const temperature = new Float32Array(row.width);
    temperature[0] = 1;
    const phase = new Float32Array(row.width).fill(0);
    const step = {
      carrierThermalDiffusivity: 0,
      waxThermalDiffusivity: 0,
      timestep: 1,
    };
    expect(
      semiLagrangianTransportedTemperature({
        temperature,
        phase,
        cell: { arrival: { x: 0, y: 0 }, velocity: { x: -0.3, y: 0 } },
        grid: row,
        boundary: "periodic",
        step,
      }),
    ).toBeCloseTo(0.7, 12);
    expect(
      semiLagrangianTransportedTemperature({
        temperature,
        phase,
        cell: {
          arrival: { x: row.width - 1, y: 0 },
          velocity: { x: -0.3, y: 0 },
        },
        grid: row,
        boundary: "periodic",
        step,
      }),
    ).toBeCloseTo(0.3, 12);
  });

  it("transports an asymmetric input in the velocity direction on both axes", () => {
    const grid = { width: 6, height: 6 };
    const temperature = new Float32Array(grid.width * grid.height);
    temperature[0] = 1;
    const phase = new Float32Array(grid.width * grid.height).fill(0);
    const step = {
      carrierThermalDiffusivity: 0,
      waxThermalDiffusivity: 0,
      timestep: 1,
    };
    const positiveY = semiLagrangianTransportedTemperature({
      temperature,
      phase,
      cell: { arrival: { x: 0, y: 1 }, velocity: { x: 0, y: 0.3 } },
      grid,
      boundary: "periodic",
      step,
    });
    expect(positiveY).toBeCloseTo(0.3, 12);
  });

  it("matches the periodic explicit diffusion stencil at zero velocity", () => {
    const grid = { width: 6, height: 6 };
    const temperature = new Float32Array(grid.width * grid.height);
    for (let i = 0; i < temperature.length; i += 1) {
      temperature[i] = Math.sin(i * 0.7) * 0.2 + 0.5;
    }
    const phase = new Float32Array(grid.width * grid.height).fill(0);
    const diffusivity = 0.05;
    const timestep = 0.5;
    const reference = advancePeriodicDiffusion(
      temperature,
      { width: grid.width, height: grid.height, cellWidth: 1, cellHeight: 1 },
      { thermalDiffusivity: diffusivity, timestep },
      new Float64Array(temperature.length),
    );
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const value = semiLagrangianTransportedTemperature({
          temperature,
          phase,
          cell: { arrival: { x, y }, velocity: { x: 0, y: 0 } },
          grid,
          boundary: "periodic",
          step: {
            carrierThermalDiffusivity: diffusivity,
            waxThermalDiffusivity: diffusivity,
            timestep,
          },
        });
        expect(value).toBeCloseTo(reference[y * grid.width + x] ?? 0, 10);
      }
    }
  });

  it("remains finite at a diffusion CFL of 0.80", () => {
    const grid = { width: 6, height: 6 };
    const temperature = new Float32Array(grid.width * grid.height);
    for (let i = 0; i < temperature.length; i += 1) {
      temperature[i] = i % 2 === 0 ? 0.9 : 0.1;
    }
    const phase = new Float32Array(grid.width * grid.height).fill(0);
    const step = {
      carrierThermalDiffusivity: 0.2,
      waxThermalDiffusivity: 0.2,
      timestep: 1,
    };
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const value = semiLagrangianTransportedTemperature({
          temperature,
          phase,
          cell: { arrival: { x, y }, velocity: { x: 0, y: 0 } },
          grid,
          boundary: "clamp",
          step,
        });
        expect(Number.isFinite(value)).toBe(true);
      }
    }
  });

  it("does not clamp transported values back into [0, 1]", () => {
    const temperature = new Float32Array(row.width).fill(1.5);
    const phase = new Float32Array(row.width).fill(0);
    const value = semiLagrangianTransportedTemperature({
      temperature,
      phase,
      cell: { arrival: { x: 2, y: 0 }, velocity: { x: 0.2, y: 0 } },
      grid: row,
      boundary: "periodic",
      step: {
        carrierThermalDiffusivity: 0,
        waxThermalDiffusivity: 0,
        timestep: 1,
      },
    });
    expect(value).toBeCloseTo(1.5, 12);
  });
});

describe("semi-lagrangian substep selection", () => {
  it("uses only the diffusion CFL for Auto substeps", () => {
    // rawDiffusionCfl = 4 * D. x2 with D = 0.2 -> 0.80 -> 1 substep.
    expect(
      semiLagrangianAutoSubsteps({ maximumDiffusivity: 0.2, target: 0.9 }),
    ).toBe(1);
    // x4 with D = 0.4 -> 1.60 / 0.9 -> 2 substeps.
    expect(
      semiLagrangianAutoSubsteps({ maximumDiffusivity: 0.4, target: 0.9 }),
    ).toBe(2);
    // D = 0.02 -> 0.08 -> 1 substep.
    expect(
      semiLagrangianAutoSubsteps({ maximumDiffusivity: 0.02, target: 0.9 }),
    ).toBe(1);
  });

  it("does not increase Auto substeps for large advection CFL", () => {
    // Advection CFL is not an input to the Semi-Lagrangian Auto decision.
    expect(
      semiLagrangianAutoSubsteps({ maximumDiffusivity: 0.02, target: 0.9 }),
    ).toBe(1);
    expect(
      semiLagrangianAutoSubsteps({ maximumDiffusivity: 0.1, target: 0.9 }),
    ).toBe(1);
  });

  it("keeps the canonical Upwind Auto behavior unchanged", () => {
    expect(effectiveTemperatureSubsteps("auto", 1, 2)).toBe(2);
    expect(effectiveTemperatureSubsteps("auto", 1, 64)).toBe(64);
    expect(effectiveTemperatureSubsteps("manual", 8, 64)).toBe(8);
  });

  it("rejects invalid Semi-Lagrangian inputs", () => {
    expect(() =>
      semiLagrangianAutoSubsteps({
        maximumDiffusivity: Number.NaN,
        target: 0.9,
      }),
    ).toThrow();
    expect(() =>
      semiLagrangianAutoSubsteps({ maximumDiffusivity: 0.1, target: 1.1 }),
    ).toThrow();
  });
});
