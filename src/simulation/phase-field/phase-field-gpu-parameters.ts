import type { RetimedParameters } from "./parameter-retiming";
import {
  PHASE_BOUNDARY_MODE,
  type BottomWettingModel,
} from "./bottom-wetting-boundary";

export interface PhaseFieldGpuParameters extends RetimedParameters {}

export interface PhaseFieldUniformInputs {
  scenario: string;
  gridWidth: number;
  gridHeight: number;
  retimed: Readonly<RetimedParameters>;
  heaterTemperature: number;
  topTemperature: number;
  heaterCenterX: number;
  heaterWidth: number;
  sideTemperature: number;
  bottomWettingCoefficient: number;
  bottomWettingModel: BottomWettingModel;
  interfaceWidthCells: number;
  bottomFilmPinnedCoreCells: number;
}

const f32 = (value: number): number => Math.fround(value);

/**
 * Resolves the values that are actually written to the phase-field GPU
 * uniforms. Liquid-motion uses the retimed recipe; validation scenarios keep
 * their existing constants so parameter-retiming cannot alter their baseline.
 */
export const resolvePhaseFieldGpuParameters = (
  scenario: string,
  retimed: Readonly<RetimedParameters>,
): PhaseFieldGpuParameters => {
  const liquidMotion = scenario === "liquid-motion";
  return {
    multiplier: retimed.multiplier,
    carrierRelaxationTime: f32(
      liquidMotion ? retimed.carrierRelaxationTime : 0.8,
    ),
    waxRelaxationTime: f32(retimed.waxRelaxationTime),
    carrierThermalDiffusivity: f32(
      liquidMotion ? retimed.carrierThermalDiffusivity : 0.02,
    ),
    waxThermalDiffusivity: f32(
      liquidMotion ? retimed.waxThermalDiffusivity : 0.02,
    ),
    buoyancyStrength: f32(
      liquidMotion
        ? retimed.buoyancyStrength
        : scenario === "thermal-flow-advection" ||
            scenario === "controlled-rise" ||
            scenario === "controlled-fall"
          ? 0.0002
          : 0,
    ),
    surfaceTension: f32(
      liquidMotion
        ? retimed.surfaceTension
        : scenario === "capillary-droplet" ||
            scenario === "sessile-droplet" ||
            scenario === "thermal-flow-advection" ||
            scenario === "coalescence" ||
            scenario === "laplace-droplet" ||
            scenario === "controlled-rise" ||
            scenario === "controlled-fall"
          ? 0.0005
          : 0,
    ),
    mobility: f32(liquidMotion ? retimed.mobility : 0.1),
    heaterResponseTime: f32(retimed.heaterResponseTime),
    coolingResponseTime: f32(retimed.coolingResponseTime),
  };
};

export const createPhaseFieldUniformData = (
  inputs: Readonly<PhaseFieldUniformInputs>,
): {
  flow: ArrayBuffer;
  material: ArrayBuffer;
  phase: ArrayBuffer;
  gpuParameters: PhaseFieldGpuParameters;
} => {
  const gpu = resolvePhaseFieldGpuParameters(inputs.scenario, inputs.retimed);
  const thermalFlow =
    inputs.scenario === "thermal-flow-advection" ||
    inputs.scenario === "liquid-motion";
  const wettingBoundaryMode =
    inputs.scenario === "sessile-droplet" ||
    (inputs.scenario === "liquid-motion" &&
      inputs.bottomWettingModel === "wall-free-energy")
      ? PHASE_BOUNDARY_MODE.bottomWallFreeEnergy
      : PHASE_BOUNDARY_MODE.bottomWettingLegacy;

  const flow = new ArrayBuffer(80);
  const flowView = new DataView(flow);
  flowView.setUint32(0, inputs.gridWidth, true);
  flowView.setUint32(4, inputs.gridHeight, true);
  flowView.setFloat32(8, 1, true);
  flowView.setFloat32(12, gpu.carrierThermalDiffusivity, true);
  // Kept for the shared uniform layout. Phase-dependent collision does not
  // read this field; MaterialUniforms below is the authoritative LBM input.
  flowView.setFloat32(16, gpu.carrierRelaxationTime, true);
  flowView.setFloat32(20, 0.5, true);
  flowView.setFloat32(24, 0.18, true);
  flowView.setFloat32(28, gpu.buoyancyStrength, true);
  flowView.setFloat32(32, thermalFlow ? inputs.heaterTemperature : 0.5, true);
  flowView.setFloat32(36, thermalFlow ? inputs.topTemperature : 0.5, true);
  flowView.setFloat32(40, 0, true);
  flowView.setUint32(
    44,
    inputs.scenario === "wall-no-flux" ||
      inputs.scenario === "sessile-droplet" ||
      inputs.scenario === "controlled-rise" ||
      inputs.scenario === "controlled-fall"
      ? 4
      : inputs.scenario === "controlled-advection"
        ? 3
        : inputs.scenario === "thermal-flow-advection"
          ? 0
          : inputs.scenario === "liquid-motion"
            ? 5
            : 2,
    true,
  );
  flowView.setFloat32(48, inputs.heaterCenterX, true);
  flowView.setFloat32(52, inputs.heaterWidth, true);
  flowView.setFloat32(56, inputs.sideTemperature, true);
  flowView.setFloat32(60, gpu.heaterResponseTime, true);
  flowView.setFloat32(64, gpu.coolingResponseTime, true);

  const material = new ArrayBuffer(48);
  const materialView = new DataView(material);
  materialView.setFloat32(0, 1, true);
  materialView.setFloat32(4, 1.02, true);
  materialView.setFloat32(8, 0.05, true);
  materialView.setFloat32(12, 0.25, true);
  materialView.setFloat32(16, gpu.carrierRelaxationTime, true);
  materialView.setFloat32(20, gpu.waxRelaxationTime, true);
  materialView.setFloat32(24, gpu.surfaceTension, true);
  materialView.setFloat32(28, 1e-6, true);
  materialView.setUint32(
    32,
    inputs.scenario === "liquid-motion" || inputs.scenario === "sessile-droplet"
      ? wettingBoundaryMode
      : inputs.scenario === "wall-no-flux" ||
          inputs.scenario === "thermal-flow-advection" ||
          inputs.scenario === "controlled-rise" ||
          inputs.scenario === "controlled-fall"
        ? PHASE_BOUNDARY_MODE.neutralNoFlux
        : PHASE_BOUNDARY_MODE.periodic,
    true,
  );
  materialView.setFloat32(36, gpu.waxThermalDiffusivity, true);
  materialView.setFloat32(40, inputs.bottomWettingCoefficient, true);

  const phase = new ArrayBuffer(48);
  const phaseView = new DataView(phase);
  phaseView.setUint32(0, inputs.gridWidth, true);
  phaseView.setUint32(4, inputs.gridHeight, true);
  phaseView.setFloat32(8, 0.05, true);
  phaseView.setFloat32(12, gpu.mobility, true);
  phaseView.setFloat32(16, inputs.interfaceWidthCells, true);
  phaseView.setFloat32(20, 1e-6, true);
  phaseView.setUint32(
    24,
    inputs.scenario === "liquid-motion" || inputs.scenario === "sessile-droplet"
      ? wettingBoundaryMode
      : inputs.scenario === "wall-no-flux" ||
          inputs.scenario === "thermal-flow-advection" ||
          inputs.scenario === "controlled-rise" ||
          inputs.scenario === "controlled-fall"
        ? PHASE_BOUNDARY_MODE.neutralNoFlux
        : PHASE_BOUNDARY_MODE.periodic,
    true,
  );
  phaseView.setFloat32(28, inputs.bottomWettingCoefficient, true);
  phaseView.setUint32(32, inputs.bottomFilmPinnedCoreCells, true);

  return { flow, material, phase, gpuParameters: gpu };
};
