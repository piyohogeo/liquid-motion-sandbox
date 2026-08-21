export interface LiquidMotionCycleParameters {
  thermalDiffusivity: number;
  waxThermalDiffusivity: number;
  buoyancyStrength: number;
  surfaceTension: number;
  carrierRelaxationTime: number;
  waxRelaxationTime: number;
}

export const DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS: LiquidMotionCycleParameters =
  {
    thermalDiffusivity: 0.08,
    waxThermalDiffusivity: 0.08,
    buoyancyStrength: 0.0003,
    surfaceTension: 0.0005,
    carrierRelaxationTime: 0.8,
    waxRelaxationTime: 1.1,
  };

export const validateLiquidMotionCycleParameters = (
  parameters: LiquidMotionCycleParameters,
): void => {
  if (
    !Number.isFinite(parameters.thermalDiffusivity) ||
    parameters.thermalDiffusivity < 0.005 ||
    parameters.thermalDiffusivity > 0.2 ||
    !Number.isFinite(parameters.waxThermalDiffusivity) ||
    parameters.waxThermalDiffusivity < 0.005 ||
    parameters.waxThermalDiffusivity > 0.2 ||
    !Number.isFinite(parameters.buoyancyStrength) ||
    parameters.buoyancyStrength < 0 ||
    parameters.buoyancyStrength > 0.001 ||
    !Number.isFinite(parameters.surfaceTension) ||
    parameters.surfaceTension < 0 ||
    parameters.surfaceTension > 0.005 ||
    !Number.isFinite(parameters.carrierRelaxationTime) ||
    parameters.carrierRelaxationTime < 0.51 ||
    parameters.carrierRelaxationTime > 2 ||
    !Number.isFinite(parameters.waxRelaxationTime) ||
    parameters.waxRelaxationTime < 0.51 ||
    parameters.waxRelaxationTime > 2
  ) {
    throw new Error(
      "Liquid-motion cycle parameters must be finite and within documented stability bounds.",
    );
  }
};
