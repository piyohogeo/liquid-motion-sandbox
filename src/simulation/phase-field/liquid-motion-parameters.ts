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
    thermalDiffusivity: 0.02,
    waxThermalDiffusivity: 0.1,
    buoyancyStrength: 0.0015,
    surfaceTension: 0.02,
    carrierRelaxationTime: 1,
    waxRelaxationTime: 1.5,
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
    parameters.buoyancyStrength > 0.005 ||
    !Number.isFinite(parameters.surfaceTension) ||
    parameters.surfaceTension < 0 ||
    parameters.surfaceTension > 0.02 ||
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

/**
 * Relaxed validation for Very Low derived coefficients. These are experimental
 * preview values, not Low-bound stability claims; they only need to be finite
 * and physically signed correctly. Diffusivities may fall below the Low lower
 * bound (for example the default carrier diffusivity maps 0.020 -> 0.005, and
 * a smaller base value would go lower). Relaxation times stay above 0.5 by
 * construction of the similarity mapping.
 */
export const validateDerivedLiquidMotionCycleParameters = (
  parameters: LiquidMotionCycleParameters,
): void => {
  if (
    !Number.isFinite(parameters.thermalDiffusivity) ||
    parameters.thermalDiffusivity <= 0 ||
    !Number.isFinite(parameters.waxThermalDiffusivity) ||
    parameters.waxThermalDiffusivity <= 0 ||
    !Number.isFinite(parameters.buoyancyStrength) ||
    parameters.buoyancyStrength < 0 ||
    !Number.isFinite(parameters.surfaceTension) ||
    parameters.surfaceTension < 0 ||
    !Number.isFinite(parameters.carrierRelaxationTime) ||
    parameters.carrierRelaxationTime < 0.5 ||
    !Number.isFinite(parameters.waxRelaxationTime) ||
    parameters.waxRelaxationTime < 0.5
  ) {
    throw new Error(
      "Very Low derived liquid-motion parameters must be finite and physically signed.",
    );
  }
};
