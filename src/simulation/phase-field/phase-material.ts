export interface PhaseMaterialParameters {
  carrierDensityRatio: number;
  dispersedDensityRatio: number;
  carrierRelaxationTime: number;
  dispersedRelaxationTime: number;
  thermalExpansion: number;
  referenceTemperature: number;
}

export interface PhaseMaterialSample {
  densityRatio: number;
  buoyancyDensityDifference: number;
  relaxationTime: number;
  kinematicViscosity: number;
}

export const samplePhaseMaterial = (
  phase: number,
  temperature: number,
  parameters: PhaseMaterialParameters,
): PhaseMaterialSample => {
  validatePhaseMaterialParameters(parameters);
  if (
    !Number.isFinite(phase) ||
    phase < 0 ||
    phase > 1 ||
    !Number.isFinite(temperature)
  ) {
    throw new Error("Phase and temperature must be finite and in range.");
  }
  const referenceDensityRatio = interpolate(
    parameters.carrierDensityRatio,
    parameters.dispersedDensityRatio,
    phase,
  );
  const densityRatio =
    referenceDensityRatio *
    (1 -
      parameters.thermalExpansion *
        (temperature - parameters.referenceTemperature));
  const relaxationTime = interpolate(
    parameters.carrierRelaxationTime,
    parameters.dispersedRelaxationTime,
    phase,
  );
  return {
    densityRatio,
    buoyancyDensityDifference: densityRatio - 1,
    relaxationTime,
    kinematicViscosity: (relaxationTime - 0.5) / 3,
  };
};

export const validatePhaseMaterialParameters = (
  parameters: PhaseMaterialParameters,
): void => {
  if (
    !Number.isFinite(parameters.carrierDensityRatio) ||
    parameters.carrierDensityRatio <= 0 ||
    !Number.isFinite(parameters.dispersedDensityRatio) ||
    parameters.dispersedDensityRatio <= 0 ||
    !Number.isFinite(parameters.carrierRelaxationTime) ||
    parameters.carrierRelaxationTime <= 0.5 ||
    parameters.carrierRelaxationTime >= 2 ||
    !Number.isFinite(parameters.dispersedRelaxationTime) ||
    parameters.dispersedRelaxationTime <= 0.5 ||
    parameters.dispersedRelaxationTime >= 2 ||
    !Number.isFinite(parameters.thermalExpansion) ||
    parameters.thermalExpansion < 0 ||
    !Number.isFinite(parameters.referenceTemperature)
  ) {
    throw new Error(
      "Phase material parameters must be finite and within lattice stability bounds.",
    );
  }
};

const interpolate = (low: number, high: number, amount: number): number =>
  low + (high - low) * amount;
