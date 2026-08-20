export interface LiquidMotionCycleParameters {
  thermalDiffusivity: number;
  buoyancyStrength: number;
}

export const DEFAULT_LIQUID_MOTION_CYCLE_PARAMETERS: LiquidMotionCycleParameters =
  {
    thermalDiffusivity: 0.08,
    buoyancyStrength: 0.0003,
  };

export const validateLiquidMotionCycleParameters = (
  parameters: LiquidMotionCycleParameters,
): void => {
  if (
    !Number.isFinite(parameters.thermalDiffusivity) ||
    parameters.thermalDiffusivity < 0.005 ||
    parameters.thermalDiffusivity > 0.2 ||
    !Number.isFinite(parameters.buoyancyStrength) ||
    parameters.buoyancyStrength < 0 ||
    parameters.buoyancyStrength > 0.001
  ) {
    throw new Error(
      "Liquid-motion cycle parameters must be finite and within documented stability bounds.",
    );
  }
};
