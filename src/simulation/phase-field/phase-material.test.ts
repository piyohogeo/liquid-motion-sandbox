import { describe, expect, it } from "vitest";

import {
  samplePhaseMaterial,
  validatePhaseMaterialParameters,
  type PhaseMaterialParameters,
} from "./phase-material";

const parameters: PhaseMaterialParameters = {
  carrierDensityRatio: 1,
  dispersedDensityRatio: 1.02,
  carrierRelaxationTime: 0.8,
  dispersedRelaxationTime: 1.1,
  thermalExpansion: 0.18,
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
