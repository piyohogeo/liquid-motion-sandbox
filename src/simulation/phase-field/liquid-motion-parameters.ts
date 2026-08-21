export interface LiquidMotionCycleParameters {
  thermalDiffusivity: number;
  waxThermalDiffusivity: number;
  buoyancyStrength: number;
  carrierRelaxationTime: number;
  waxRelaxationTime: number;
}

export const DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS: LiquidMotionCycleParameters =
  {
    thermalDiffusivity: 0.08,
    waxThermalDiffusivity: 0.08,
    buoyancyStrength: 0.0003,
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
    !Number.isFinite(parameters.carrierRelaxationTime) ||
    parameters.carrierRelaxationTime < 0.01 ||
    parameters.carrierRelaxationTime > 2 ||
    !Number.isFinite(parameters.waxRelaxationTime) ||
    parameters.waxRelaxationTime < 0.01 ||
    parameters.waxRelaxationTime > 2
  ) {
    throw new Error(
      "Liquid-motion cycle parameters must be finite and within documented stability bounds.",
    );
  }
};
