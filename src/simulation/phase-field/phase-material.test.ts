import { describe, expect, it } from "vitest";

import {
  densityCrossoverTemperature,
  samplePhaseMaterial,
  validatePhaseMaterialParameters,
  type PhaseMaterialParameters,
} from "./phase-material";

const parameters: PhaseMaterialParameters = {
  carrierDensityRatio: 1,
  dispersedDensityRatio: 1.02,
  carrierThermalExpansion: 0.05,
  dispersedThermalExpansion: 0.25,
  carrierRelaxationTime: 0.8,
  dispersedRelaxationTime: 1.1,
  referenceTemperature: 0.5,
};

describe("phase-dependent lattice material candidate", () => {
  it("uses the carrier endpoint at phi zero", () => {
    expect(samplePhaseMaterial(0, 0.5, parameters)).toEqual({
      densityRatio: 1,
      buoyancyDensityDifference: 0,
      relaxationTime: 0.8,
      kinematicViscosity: 0.10000000000000002,
    });
  });

  it("uses the dispersed endpoint at phi one", () => {
    const sample = samplePhaseMaterial(1, 0.5, parameters);
    expect(sample.densityRatio).toBeCloseTo(1.02, 12);
    expect(sample.buoyancyDensityDifference).toBeCloseTo(0.02, 12);
    expect(sample.relaxationTime).toBeCloseTo(1.1, 12);
    expect(sample.kinematicViscosity).toBeCloseTo(0.2, 12);
  });

  it("interpolates density and viscosity through the diffuse interface", () => {
    const sample = samplePhaseMaterial(0.5, 0.5, parameters);
    expect(sample.densityRatio).toBeCloseTo(1.01, 12);
    expect(sample.relaxationTime).toBeCloseTo(0.95, 12);
    expect(sample.kinematicViscosity).toBeCloseTo(0.15, 12);
  });

  it("makes warm dispersed phase buoyant relative to the reference density", () => {
    const cold = samplePhaseMaterial(1, 0.4, parameters);
    const warm = samplePhaseMaterial(1, 0.7, parameters);
    expect(cold.buoyancyDensityDifference).toBeGreaterThan(0);
    expect(warm.buoyancyDensityDifference).toBeLessThan(0);
  });

  it("crosses the independent carrier and dispersed density curves", () => {
    const crossover = densityCrossoverTemperature(parameters);
    expect(crossover).toBeCloseTo(0.5975609756, 10);
    expect(crossover).not.toBeNull();
    const carrier = samplePhaseMaterial(0, crossover!, parameters);
    const dispersed = samplePhaseMaterial(1, crossover!, parameters);
    expect(dispersed.densityRatio).toBeCloseTo(carrier.densityRatio, 12);
    expect(
      samplePhaseMaterial(1, 0.4, parameters).densityRatio,
    ).toBeGreaterThan(samplePhaseMaterial(0, 0.4, parameters).densityRatio);
    expect(samplePhaseMaterial(1, 0.75, parameters).densityRatio).toBeLessThan(
      samplePhaseMaterial(0, 0.75, parameters).densityRatio,
    );
  });

  it("reports no finite crossover for parallel density curves", () => {
    expect(
      densityCrossoverTemperature({
        ...parameters,
        dispersedDensityRatio: 1,
        dispersedThermalExpansion: 0.05,
      }),
    ).toBeNull();
  });

  it("rejects unstable relaxation times and invalid samples", () => {
    expect(() =>
      validatePhaseMaterialParameters({
        ...parameters,
        carrierRelaxationTime: 0.5,
      }),
    ).toThrow("stability bounds");
    expect(() => samplePhaseMaterial(1.1, 0.5, parameters)).toThrow("in range");
  });
});
