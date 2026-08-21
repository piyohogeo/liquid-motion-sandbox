export const RETIMING_MULTIPLIERS = [1, 2, 4, 8, 16, 32, 64] as const;

export type RetimingMultiplier = (typeof RETIMING_MULTIPLIERS)[number];

export interface RetimingBaseParameters {
  carrierRelaxationTime: number;
  waxRelaxationTime: number;
  carrierThermalDiffusivity: number;
  waxThermalDiffusivity: number;
  buoyancyStrength: number;
  surfaceTension: number;
  mobility: number;
  heaterResponseTime: number;
  coolingResponseTime: number;
}

export interface RetimedParameters extends RetimingBaseParameters {
  multiplier: RetimingMultiplier;
}

export type RetimingWarning =
  | "thermal-diffusion"
  | "phase-field-mobility"
  | "lbm-relaxation"
  | "buoyancy"
  | "surface-tension";

const MAX_FLOAT32 = 3.4028234663852886e38;

export function validateRetimingMultiplier(
  multiplier: number,
): asserts multiplier is RetimingMultiplier {
  if (!RETIMING_MULTIPLIERS.some((candidate) => candidate === multiplier)) {
    throw new Error("Unsupported parameter-retiming multiplier.");
  }
}

const validateRepresentable = (label: string, value: number): void => {
  if (!Number.isFinite(value) || Math.abs(value) > MAX_FLOAT32) {
    throw new Error(`${label} must be finite and representable as float32.`);
  }
};

export const deriveRetimedParameters = (
  base: Readonly<RetimingBaseParameters>,
  multiplier: RetimingMultiplier,
): RetimedParameters => {
  validateRetimingMultiplier(multiplier);
  for (const [label, value] of Object.entries(base)) {
    validateRepresentable(label, value);
  }

  const squaredMultiplier = multiplier * multiplier;
  const derived: RetimedParameters = {
    multiplier,
    carrierRelaxationTime:
      0.5 + multiplier * (base.carrierRelaxationTime - 0.5),
    waxRelaxationTime: 0.5 + multiplier * (base.waxRelaxationTime - 0.5),
    carrierThermalDiffusivity: multiplier * base.carrierThermalDiffusivity,
    waxThermalDiffusivity: multiplier * base.waxThermalDiffusivity,
    buoyancyStrength: squaredMultiplier * base.buoyancyStrength,
    surfaceTension: squaredMultiplier * base.surfaceTension,
    mobility: multiplier * base.mobility,
    heaterResponseTime:
      base.heaterResponseTime === 0 ? 0 : base.heaterResponseTime / multiplier,
    coolingResponseTime:
      base.coolingResponseTime === 0
        ? 0
        : base.coolingResponseTime / multiplier,
  };
  for (const [label, value] of Object.entries(derived)) {
    validateRepresentable(label, value);
  }
  return derived;
};

export const retimingWarnings = (
  parameters: Readonly<RetimedParameters>,
): RetimingWarning[] => {
  const warnings: RetimingWarning[] = [];
  if (
    parameters.carrierThermalDiffusivity > 0.2 ||
    parameters.waxThermalDiffusivity > 0.2
  )
    warnings.push("thermal-diffusion");
  if (parameters.mobility > 0.2) warnings.push("phase-field-mobility");
  if (
    parameters.carrierRelaxationTime < 0.51 ||
    parameters.carrierRelaxationTime > 2 ||
    parameters.waxRelaxationTime < 0.51 ||
    parameters.waxRelaxationTime > 2
  )
    warnings.push("lbm-relaxation");
  if (parameters.buoyancyStrength > 0.005) warnings.push("buoyancy");
  if (parameters.surfaceTension > 0.02) warnings.push("surface-tension");
  return warnings;
};
