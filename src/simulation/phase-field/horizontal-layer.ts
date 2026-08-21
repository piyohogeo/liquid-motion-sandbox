export interface HorizontalWaxLayerParameters {
  waxLayerHeightFraction: number;
  initialTemperature: number;
  diffuseInterfaceWidthFraction: number;
}

export interface HorizontalWaxLayerInitialization {
  phase: Float32Array<ArrayBuffer>;
  interfaceCenterY: number;
  diffuseInterfaceWidthCells: number;
  phaseMass: number;
  phaseMassFraction: number;
}

export const DEFAULT_HORIZONTAL_WAX_LAYER: HorizontalWaxLayerParameters = {
  waxLayerHeightFraction: 0.08,
  initialTemperature: 0.55,
  diffuseInterfaceWidthFraction: 6 / 512,
};

const MIN_WAX_LAYER_HEIGHT_FRACTION = 0.02;
const MAX_WAX_LAYER_HEIGHT_FRACTION = 0.45;
const MIN_INTERFACE_WIDTH_FRACTION = 1 / 16_384;
const MAX_INTERFACE_WIDTH_FRACTION = 0.1;

export const validateHorizontalWaxLayerParameters = (
  parameters: HorizontalWaxLayerParameters,
): void => {
  if (
    !Number.isFinite(parameters.waxLayerHeightFraction) ||
    parameters.waxLayerHeightFraction < MIN_WAX_LAYER_HEIGHT_FRACTION ||
    parameters.waxLayerHeightFraction > MAX_WAX_LAYER_HEIGHT_FRACTION
  ) {
    throw new Error(
      `Wax layer height must be finite and between ${MIN_WAX_LAYER_HEIGHT_FRACTION} and ${MAX_WAX_LAYER_HEIGHT_FRACTION}.`,
    );
  }
  if (
    !Number.isFinite(parameters.initialTemperature) ||
    parameters.initialTemperature < 0 ||
    parameters.initialTemperature > 1
  ) {
    throw new Error(
      "Initial wax-layer temperature must be finite and normalized.",
    );
  }
  if (
    !Number.isFinite(parameters.diffuseInterfaceWidthFraction) ||
    parameters.diffuseInterfaceWidthFraction < MIN_INTERFACE_WIDTH_FRACTION ||
    parameters.diffuseInterfaceWidthFraction > MAX_INTERFACE_WIDTH_FRACTION
  ) {
    throw new Error(
      `Diffuse-interface width must be finite and between ${MIN_INTERFACE_WIDTH_FRACTION} and ${MAX_INTERFACE_WIDTH_FRACTION} of the domain height.`,
    );
  }
};

export const horizontalWaxLayerParametersFromSearch = (
  search: URLSearchParams,
): HorizontalWaxLayerParameters => {
  const read = (name: string, fallback: number): number => {
    const raw = search.get(name);
    return raw === null ? fallback : Number(raw);
  };
  const parameters = {
    waxLayerHeightFraction: read(
      "waxLayerHeight",
      DEFAULT_HORIZONTAL_WAX_LAYER.waxLayerHeightFraction,
    ),
    initialTemperature: read(
      "initialTemperature",
      DEFAULT_HORIZONTAL_WAX_LAYER.initialTemperature,
    ),
    diffuseInterfaceWidthFraction: read(
      "interfaceWidth",
      DEFAULT_HORIZONTAL_WAX_LAYER.diffuseInterfaceWidthFraction,
    ),
  };
  validateHorizontalWaxLayerParameters(parameters);
  return parameters;
};

export const horizontalWaxPhaseAt = (
  normalizedY: number,
  parameters: HorizontalWaxLayerParameters,
): number => {
  const interfaceCenterY = 1 - parameters.waxLayerHeightFraction;
  return (
    0.5 *
    (1 +
      Math.tanh(
        (2 * (normalizedY - interfaceCenterY)) /
          parameters.diffuseInterfaceWidthFraction,
      ))
  );
};

export const expectedDiscreteHorizontalWaxMass = (
  width: number,
  height: number,
  parameters: HorizontalWaxLayerParameters,
): number => {
  validateHorizontalWaxLayerParameters(parameters);
  validateDimensions(width, height);
  let rowSum = 0;
  for (let y = 0; y < height; y += 1) {
    rowSum += horizontalWaxPhaseAt((y + 0.5) / height, parameters);
  }
  return rowSum * width;
};

export const createHorizontalWaxLayer = (
  width: number,
  height: number,
  parameters: HorizontalWaxLayerParameters = DEFAULT_HORIZONTAL_WAX_LAYER,
): HorizontalWaxLayerInitialization => {
  validateHorizontalWaxLayerParameters(parameters);
  validateDimensions(width, height);
  const phase = new Float32Array(width * height);
  let phaseMass = 0;
  for (let y = 0; y < height; y += 1) {
    const value = horizontalWaxPhaseAt((y + 0.5) / height, parameters);
    for (let x = 0; x < width; x += 1) {
      phase[y * width + x] = value;
      phaseMass += value;
    }
  }
  return {
    phase,
    interfaceCenterY: 1 - parameters.waxLayerHeightFraction,
    diffuseInterfaceWidthCells:
      parameters.diffuseInterfaceWidthFraction * height,
    phaseMass,
    phaseMassFraction: phaseMass / phase.length,
  };
};

const validateDimensions = (width: number, height: number): void => {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error("Horizontal layer dimensions must be positive integers.");
  }
};
