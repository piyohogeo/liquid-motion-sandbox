export interface LinearThermalDensityParameters {
  referenceDensity: number;
  referenceTemperature: number;
  thermalExpansion: number;
}

export interface ThermalBuoyancyParameters extends LinearThermalDensityParameters {
  gravityX: number;
  gravityY: number;
}

export interface ThermalBuoyancyField {
  density: Float64Array;
  forceX: Float64Array;
  forceY: Float64Array;
}

export const densityFromTemperature = (
  temperature: number,
  parameters: LinearThermalDensityParameters,
): number => {
  validateDensityParameters(parameters);
  if (!Number.isFinite(temperature)) {
    throw new Error("Temperature must be finite.");
  }
  const density =
    parameters.referenceDensity *
    (1 -
      parameters.thermalExpansion *
        (temperature - parameters.referenceTemperature));
  if (!Number.isFinite(density) || density <= 0) {
    throw new Error("Thermal density must remain finite and positive.");
  }
  return density;
};

export const createThermalBuoyancyField = (
  temperature: ArrayLike<number>,
  parameters: ThermalBuoyancyParameters,
): ThermalBuoyancyField => {
  validateDensityParameters(parameters);
  if (
    !Number.isFinite(parameters.gravityX) ||
    !Number.isFinite(parameters.gravityY)
  ) {
    throw new Error("Gravity components must be finite.");
  }
  const density = new Float64Array(temperature.length);
  const forceX = new Float64Array(temperature.length);
  const forceY = new Float64Array(temperature.length);
  for (let cell = 0; cell < temperature.length; cell += 1) {
    const cellTemperature = temperature[cell];
    if (cellTemperature === undefined) {
      throw new Error(`Temperature field is missing cell ${cell}.`);
    }
    const cellDensity = densityFromTemperature(cellTemperature, parameters);
    const densityDifference = cellDensity - parameters.referenceDensity;
    density[cell] = cellDensity;
    forceX[cell] =
      densityDifference === 0 ? 0 : densityDifference * parameters.gravityX;
    forceY[cell] =
      densityDifference === 0 ? 0 : densityDifference * parameters.gravityY;
  }
  return { density, forceX, forceY };
};

const validateDensityParameters = (
  parameters: LinearThermalDensityParameters,
): void => {
  if (
    !Number.isFinite(parameters.referenceDensity) ||
    parameters.referenceDensity <= 0 ||
    !Number.isFinite(parameters.referenceTemperature) ||
    !Number.isFinite(parameters.thermalExpansion) ||
    parameters.thermalExpansion < 0
  ) {
    throw new Error(
      "Thermal density parameters must be finite and within physical bounds.",
    );
  }
};
