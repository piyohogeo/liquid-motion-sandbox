export interface PhaseMaterialParameters {
  carrierDensityRatio: number;
  dispersedDensityRatio: number;
  carrierThermalExpansion: number;
  dispersedThermalExpansion: number;
  carrierRelaxationTime: number;
  dispersedRelaxationTime: number;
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
  const carrierDensityRatio = densityAtTemperature(
    parameters.carrierDensityRatio,
    parameters.carrierThermalExpansion,
    temperature,
    parameters.referenceTemperature,
  );
  const dispersedDensityRatio = densityAtTemperature(
    parameters.dispersedDensityRatio,
    parameters.dispersedThermalExpansion,
    temperature,
    parameters.referenceTemperature,
  );
  const densityRatio = interpolate(
    carrierDensityRatio,
    dispersedDensityRatio,
    phase,
  );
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

export const densityCrossoverTemperature = (
  parameters: PhaseMaterialParameters,
): number | null => {
  validatePhaseMaterialParameters(parameters);
  const denominator =
    parameters.dispersedDensityRatio * parameters.dispersedThermalExpansion -
    parameters.carrierDensityRatio * parameters.carrierThermalExpansion;
  if (Math.abs(denominator) <= Number.EPSILON) return null;
  return (
    parameters.referenceTemperature +
    (parameters.dispersedDensityRatio - parameters.carrierDensityRatio) /
      denominator
  );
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
    !Number.isFinite(parameters.carrierThermalExpansion) ||
    parameters.carrierThermalExpansion < 0 ||
    !Number.isFinite(parameters.dispersedThermalExpansion) ||
    parameters.dispersedThermalExpansion < 0 ||
    !Number.isFinite(parameters.referenceTemperature)
  ) {
    throw new Error(
      "Phase material parameters must be finite and within lattice stability bounds.",
    );
  }
};

const interpolate = (low: number, high: number, amount: number): number =>
  low + (high - low) * amount;

const densityAtTemperature = (
  referenceDensityRatio: number,
  thermalExpansion: number,
  temperature: number,
  referenceTemperature: number,
): number =>
  referenceDensityRatio *
  (1 - thermalExpansion * (temperature - referenceTemperature));
