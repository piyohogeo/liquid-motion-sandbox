import { describe, expect, it } from "vitest";

import { deriveRetimedParameters } from "./parameter-retiming";
import { PHASE_BOUNDARY_MODE } from "./bottom-wetting-boundary";
import {
  createPhaseFieldUniformData,
  resolvePhaseFieldGpuParameters,
} from "./phase-field-gpu-parameters";

const base = {
  carrierRelaxationTime: 1,
  waxRelaxationTime: 1.5,
  carrierThermalDiffusivity: 0.02,
  waxThermalDiffusivity: 0.1,
  buoyancyStrength: 0.0015,
  surfaceTension: 0.02,
  mobility: 0.1,
  heaterResponseTime: 40,
  coolingResponseTime: 70,
};

const createUniforms = (
  multiplier: 1 | 2,
  scenario = "liquid-motion",
  bottomWettingModel: "legacy" | "wall-free-energy" = "legacy",
) =>
  createPhaseFieldUniformData({
    scenario,
    gridWidth: 256,
    gridHeight: 512,
    retimed: deriveRetimedParameters(base, multiplier),
    heaterTemperature: 1,
    topTemperature: 0,
    heaterCenterX: 0.5,
    heaterWidth: 0.7,
    sideTemperature: 0.4,
    bottomWettingCoefficient: -0.5,
    bottomWettingModel,
    interfaceWidthCells: 6,
    bottomFilmPinnedCoreCells: 0,
  });

describe("phase-field GPU parameter uniforms", () => {
  it("writes the 1x liquid-motion recipe to the authoritative GPU fields", () => {
    const uniforms = createUniforms(1);
    const flow = new DataView(uniforms.flow);
    const material = new DataView(uniforms.material);
    const phase = new DataView(uniforms.phase);

    expect(material.getFloat32(16, true)).toBe(1);
    expect(material.getFloat32(20, true)).toBe(1.5);
    expect(flow.getFloat32(12, true)).toBeCloseTo(0.02, 7);
    expect(material.getFloat32(36, true)).toBeCloseTo(0.1, 7);
    expect(flow.getFloat32(28, true)).toBeCloseTo(0.0015, 7);
    expect(material.getFloat32(24, true)).toBeCloseTo(0.02, 7);
    expect(phase.getFloat32(12, true)).toBeCloseTo(0.1, 7);
    expect(flow.getFloat32(60, true)).toBe(40);
    expect(flow.getFloat32(64, true)).toBe(70);
    expect(material.getFloat32(40, true)).toBe(-0.5);
    expect(phase.getFloat32(28, true)).toBe(-0.5);
  });

  it("writes carrier tau 1.5 and every x2 retimed value to GPU uniforms", () => {
    const uniforms = createUniforms(2);
    const flow = new DataView(uniforms.flow);
    const material = new DataView(uniforms.material);
    const phase = new DataView(uniforms.phase);

    expect(material.getFloat32(16, true)).toBe(1.5);
    expect(material.getFloat32(20, true)).toBe(2.5);
    expect(flow.getFloat32(12, true)).toBeCloseTo(0.04, 7);
    expect(material.getFloat32(36, true)).toBeCloseTo(0.2, 7);
    expect(flow.getFloat32(28, true)).toBeCloseTo(0.006, 7);
    expect(material.getFloat32(24, true)).toBeCloseTo(0.08, 7);
    expect(phase.getFloat32(12, true)).toBeCloseTo(0.2, 7);
    expect(flow.getFloat32(60, true)).toBe(20);
    expect(flow.getFloat32(64, true)).toBe(35);

    expect(uniforms.gpuParameters).toEqual(
      resolvePhaseFieldGpuParameters(
        "liquid-motion",
        deriveRetimedParameters(base, 2),
      ),
    );
    expect(uniforms.gpuParameters.carrierRelaxationTime).toBe(
      material.getFloat32(16, true),
    );
  });

  it("keeps the validation-case carrier collision baseline at 0.8", () => {
    const uniforms = createUniforms(2, "capillary-droplet");
    expect(new DataView(uniforms.material).getFloat32(16, true)).toBeCloseTo(
      0.8,
      7,
    );
    expect(uniforms.gpuParameters.carrierRelaxationTime).toBeCloseTo(0.8, 7);
  });

  it("writes explicit periodic, neutral, and bottom-wetting phase modes", () => {
    const boundaryMode = (scenario: string) => {
      const uniforms = createUniforms(1, scenario);
      return {
        material: new DataView(uniforms.material).getUint32(32, true),
        phase: new DataView(uniforms.phase).getUint32(24, true),
      };
    };
    expect(boundaryMode("capillary-droplet")).toEqual({
      material: PHASE_BOUNDARY_MODE.periodic,
      phase: PHASE_BOUNDARY_MODE.periodic,
    });
    expect(boundaryMode("wall-no-flux")).toEqual({
      material: PHASE_BOUNDARY_MODE.neutralNoFlux,
      phase: PHASE_BOUNDARY_MODE.neutralNoFlux,
    });
    expect(boundaryMode("liquid-motion")).toEqual({
      material: PHASE_BOUNDARY_MODE.bottomWettingLegacy,
      phase: PHASE_BOUNDARY_MODE.bottomWettingLegacy,
    });
    const experimental = createUniforms(1, "liquid-motion", "wall-free-energy");
    expect({
      material: new DataView(experimental.material).getUint32(32, true),
      phase: new DataView(experimental.phase).getUint32(24, true),
    }).toEqual({
      material: PHASE_BOUNDARY_MODE.bottomWallFreeEnergy,
      phase: PHASE_BOUNDARY_MODE.bottomWallFreeEnergy,
    });
  });
});
