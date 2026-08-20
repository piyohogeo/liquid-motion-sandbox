import { describe, expect, it } from "vitest";

import {
  createEquilibriumGrid,
  recoverGridCell,
} from "../hydrodynamics/bgk-candidate";
import { advancePeriodicBgkWithGuoForce } from "../hydrodynamics/guo-forcing-candidate";
import {
  createThermalBuoyancyField,
  densityFromTemperature,
  type ThermalBuoyancyParameters,
} from "./thermal-buoyancy-candidate";

const parameters: ThermalBuoyancyParameters = {
  referenceDensity: 1,
  referenceTemperature: 0.5,
  thermalExpansion: 0.1,
  gravityX: 0,
  gravityY: -0.001,
};

describe("single-phase thermal buoyancy candidate", () => {
  it("has reference density and zero buoyancy at reference temperature", () => {
    expect(
      densityFromTemperature(parameters.referenceTemperature, parameters),
    ).toBe(parameters.referenceDensity);
    const field = createThermalBuoyancyField(
      new Float64Array([parameters.referenceTemperature]),
      parameters,
    );
    expect(field.forceX[0]).toBe(0);
    expect(field.forceY[0]).toBe(0);
  });

  it("makes hotter fluid lighter and colder fluid heavier", () => {
    const coldDensity = densityFromTemperature(0.4, parameters);
    const hotDensity = densityFromTemperature(0.6, parameters);
    const field = createThermalBuoyancyField(
      new Float64Array([0.4, 0.6]),
      parameters,
    );

    expect(coldDensity).toBeGreaterThan(parameters.referenceDensity);
    expect(hotDensity).toBeLessThan(parameters.referenceDensity);
    expect(field.forceY[0]).toBeLessThan(0);
    expect(field.forceY[1]).toBeGreaterThan(0);
  });

  it("has zero net force for a symmetric temperature perturbation", () => {
    const field = createThermalBuoyancyField(
      new Float64Array([0.35, 0.45, 0.55, 0.65]),
      parameters,
    );
    const totalForceY = field.forceY.reduce((sum, force) => sum + force, 0);

    expect(totalForceY).toBeCloseTo(0, 15);
  });

  it("couples hot and cold cells to opposite Guo-force acceleration", () => {
    const width = 2;
    const height = 2;
    const temperature = new Float64Array([0.4, 0.6, 0.4, 0.6]);
    const buoyancy = createThermalBuoyancyField(temperature, parameters);
    const source = createEquilibriumGrid(width, height, (x, y) => ({
      density: buoyancy.density[y * width + x] ?? 1,
      velocityX: 0,
      velocityY: 0,
    }));
    const result = advancePeriodicBgkWithGuoForce(
      source,
      width,
      height,
      0.8,
      buoyancy.forceX,
      buoyancy.forceY,
    );

    expect(recoverGridCell(result, width, height, 0, 0).velocityY).toBeLessThan(
      0,
    );
    expect(
      recoverGridCell(result, width, height, 1, 0).velocityY,
    ).toBeGreaterThan(0);
  });

  it("rejects non-finite input and non-positive density curves", () => {
    expect(() =>
      createThermalBuoyancyField(new Float64Array([Number.NaN]), parameters),
    ).toThrow("Temperature");
    expect(() =>
      densityFromTemperature(20, {
        ...parameters,
        thermalExpansion: 1,
      }),
    ).toThrow("positive");
    expect(() =>
      createThermalBuoyancyField(new Float64Array([0.5]), {
        ...parameters,
        gravityY: Number.POSITIVE_INFINITY,
      }),
    ).toThrow("Gravity");
  });
});
