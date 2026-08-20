export interface ExplicitDiffusionGrid {
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
}

export interface ExplicitDiffusionStep {
  thermalDiffusivity: number;
  timestep: number;
}

export interface DiffusionStability {
  coefficientX: number;
  coefficientY: number;
  coefficientSum: number;
  stable: boolean;
}

const EXPLICIT_2D_STABILITY_LIMIT = 0.5;

export const evaluateDiffusionStability = (
  grid: ExplicitDiffusionGrid,
  step: ExplicitDiffusionStep,
): DiffusionStability => {
  validateParameters(grid, step);
  const coefficientX =
    (step.thermalDiffusivity * step.timestep) /
    (grid.cellWidth * grid.cellWidth);
  const coefficientY =
    (step.thermalDiffusivity * step.timestep) /
    (grid.cellHeight * grid.cellHeight);
  const coefficientSum = coefficientX + coefficientY;
  return {
    coefficientX,
    coefficientY,
    coefficientSum,
    stable: coefficientSum <= EXPLICIT_2D_STABILITY_LIMIT,
  };
};

export const advancePeriodicDiffusion = (
  source: ArrayLike<number>,
  grid: ExplicitDiffusionGrid,
  step: ExplicitDiffusionStep,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  const stability = evaluateDiffusionStability(grid, step);
  const cellCount = grid.width * grid.height;
  if (source.length !== cellCount || destination.length !== cellCount) {
    throw new Error(
      "Thermal fields must match the configured grid dimensions.",
    );
  }
  if (source === destination) {
    throw new Error(
      "Explicit diffusion requires distinct source and destination fields.",
    );
  }
  if (!stability.stable) {
    throw new Error(
      `Explicit thermal diffusion is unstable: rx + ry = ${stability.coefficientSum.toFixed(6)} exceeds 0.5.`,
    );
  }

  for (let y = 0; y < grid.height; y += 1) {
    const northY = y === 0 ? grid.height - 1 : y - 1;
    const southY = y + 1 === grid.height ? 0 : y + 1;
    for (let x = 0; x < grid.width; x += 1) {
      const westX = x === 0 ? grid.width - 1 : x - 1;
      const eastX = x + 1 === grid.width ? 0 : x + 1;
      const index = y * grid.width + x;
      const center = finiteValueAt(source, index);
      const west = finiteValueAt(source, y * grid.width + westX);
      const east = finiteValueAt(source, y * grid.width + eastX);
      const north = finiteValueAt(source, northY * grid.width + x);
      const south = finiteValueAt(source, southY * grid.width + x);
      destination[index] =
        center +
        stability.coefficientX * (west - 2 * center + east) +
        stability.coefficientY * (north - 2 * center + south);
    }
  }
  return destination;
};

const validateParameters = (
  grid: ExplicitDiffusionGrid,
  step: ExplicitDiffusionStep,
): void => {
  if (
    !Number.isInteger(grid.width) ||
    grid.width < 2 ||
    !Number.isInteger(grid.height) ||
    grid.height < 2 ||
    !Number.isFinite(grid.cellWidth) ||
    grid.cellWidth <= 0 ||
    !Number.isFinite(grid.cellHeight) ||
    grid.cellHeight <= 0 ||
    !Number.isFinite(step.thermalDiffusivity) ||
    step.thermalDiffusivity < 0 ||
    !Number.isFinite(step.timestep) ||
    step.timestep <= 0
  ) {
    throw new Error(
      "Thermal diffusion parameters must be finite and within bounds.",
    );
  }
};

const finiteValueAt = (values: ArrayLike<number>, index: number): number => {
  const value = values[index];
  if (value === undefined || !Number.isFinite(value)) {
    throw new Error(
      `Thermal field contains a non-finite value at index ${index}.`,
    );
  }
  return value;
};
