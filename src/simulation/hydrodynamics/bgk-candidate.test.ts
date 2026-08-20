import { describe, expect, it } from "vitest";

import {
  advancePeriodicBgk,
  collideBgk,
  createEquilibriumGrid,
  recoverGridCell,
  relaxationTimeFromViscosity,
  streamPeriodic,
  totalGridMomentum,
  viscosityFromRelaxationTime,
} from "./bgk-candidate";

describe("D2Q9 BGK hydrodynamics candidate", () => {
  it("round-trips the lattice viscosity relation", () => {
    for (const viscosity of [0.01, 0.05, 0.1, 0.25]) {
      expect(
        viscosityFromRelaxationTime(relaxationTimeFromViscosity(viscosity)),
      ).toBeCloseTo(viscosity, 15);
    }
  });

  it("leaves a uniform rest state unchanged", () => {
    const width = 8;
    const height = 6;
    const source = createEquilibriumGrid(width, height, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const result = advancePeriodicBgk(source, width, height, 0.8);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const state = recoverGridCell(result, width, height, x, y);
        expect(state.density).toBeCloseTo(1, 14);
        expect(state.velocityX).toBe(0);
        expect(state.velocityY).toBe(0);
      }
    }
  });

  it("conserves cell mass and momentum during collision", () => {
    const width = 2;
    const height = 2;
    const equilibrium = createEquilibriumGrid(width, height, (x, y) => ({
      density: 0.9 + 0.05 * (x + y),
      velocityX: 0.02 * (x + 1),
      velocityY: -0.015 * (y + 1),
    }));
    equilibrium[10] = (equilibrium[10] ?? 0) + 0.002;
    equilibrium[12] = (equilibrium[12] ?? 0) - 0.002;

    const before = totalGridMomentum(equilibrium, width, height);
    const after = totalGridMomentum(
      collideBgk(equilibrium, width, height, 0.9),
      width,
      height,
    );

    expect(after.mass).toBeCloseTo(before.mass, 14);
    expect(after.momentumX).toBeCloseTo(before.momentumX, 14);
    expect(after.momentumY).toBeCloseTo(before.momentumY, 14);
  });

  it("periodic streaming preserves global mass and momentum", () => {
    const width = 5;
    const height = 7;
    const source = createEquilibriumGrid(width, height, (x, y) => ({
      density: 0.95 + 0.001 * (x + y),
      velocityX: 0.01 * Math.sin((2 * Math.PI * y) / height),
      velocityY: 0.008 * Math.cos((2 * Math.PI * x) / width),
    }));
    const before = totalGridMomentum(source, width, height);
    const after = totalGridMomentum(
      streamPeriodic(source, width, height),
      width,
      height,
    );

    expect(after.mass).toBeCloseTo(before.mass, 14);
    expect(after.momentumX).toBeCloseTo(before.momentumX, 14);
    expect(after.momentumY).toBeCloseTo(before.momentumY, 14);
  });

  it("reproduces low-Mach shear-wave viscous decay", () => {
    const width = 4;
    const height = 64;
    const amplitude = 0.01;
    const viscosity = 0.1;
    const relaxationTime = relaxationTimeFromViscosity(viscosity);
    let distributions = createEquilibriumGrid(width, height, (_x, y) => ({
      density: 1,
      velocityX: amplitude * Math.sin((2 * Math.PI * y) / height),
      velocityY: 0,
    }));

    const steps = 120;
    for (let step = 0; step < steps; step += 1) {
      distributions = advancePeriodicBgk(
        distributions,
        width,
        height,
        relaxationTime,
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

  it("rejects unstable parameters, malformed fields, and in-place passes", () => {
    expect(() => relaxationTimeFromViscosity(0)).toThrow("positive");
    expect(() => viscosityFromRelaxationTime(0.5)).toThrow("greater than 0.5");
    const source = createEquilibriumGrid(2, 2, () => ({
      density: 1,
      velocityX: 0,
      velocityY: 0,
    }));
    expect(() => collideBgk(source, 2, 2, 0.8, source)).toThrow("distinct");
    source[0] = Number.NaN;
    expect(() => streamPeriodic(source, 2, 2)).toThrow("non-finite");
  });
});
