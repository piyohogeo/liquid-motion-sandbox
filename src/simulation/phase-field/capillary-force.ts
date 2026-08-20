import type { PhaseFieldGrid } from "./conservative-allen-cahn";

export interface CapillaryForceParameters {
  surfaceTension: number;
  normalEpsilon?: number;
}

export interface CapillaryForceField {
  forceX: Float64Array<ArrayBuffer>;
  forceY: Float64Array<ArrayBuffer>;
  curvature: Float64Array<ArrayBuffer>;
}

export const evaluateCapillaryForce = (
  phase: ArrayLike<number>,
  grid: PhaseFieldGrid,
  parameters: CapillaryForceParameters,
): CapillaryForceField => {
  validate(grid, phase, parameters);
  const cellCount = grid.width * grid.height;
  const gradientX = new Float64Array(cellCount);
  const gradientY = new Float64Array(cellCount);
  const normalX = new Float64Array(cellCount);
  const normalY = new Float64Array(cellCount);
  const curvature = new Float64Array(cellCount);
  const forceX = new Float64Array(cellCount);
  const forceY = new Float64Array(cellCount);
  const epsilon = parameters.normalEpsilon ?? 1e-9;

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = cellIndex(x, y, grid);
      const gx =
        (finiteAt(phase, cellIndex(x + 1, y, grid)) -
          finiteAt(phase, cellIndex(x - 1, y, grid))) /
        (2 * grid.cellWidth);
      const gy =
        (finiteAt(phase, cellIndex(x, y + 1, grid)) -
          finiteAt(phase, cellIndex(x, y - 1, grid))) /
        (2 * grid.cellHeight);
      gradientX[index] = gx;
      gradientY[index] = gy;
      const magnitude = Math.hypot(gx, gy);
      if (magnitude > epsilon) {
        normalX[index] = gx / magnitude;
        normalY[index] = gy / magnitude;
      }
    }
  }

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = cellIndex(x, y, grid);
      const normalDivergence =
        ((normalX[cellIndex(x + 1, y, grid)] ?? 0) -
          (normalX[cellIndex(x - 1, y, grid)] ?? 0)) /
          (2 * grid.cellWidth) +
        ((normalY[cellIndex(x, y + 1, grid)] ?? 0) -
          (normalY[cellIndex(x, y - 1, grid)] ?? 0)) /
          (2 * grid.cellHeight);
      const localCurvature = -normalDivergence;
      curvature[index] = localCurvature;
      forceX[index] =
        parameters.surfaceTension * localCurvature * (gradientX[index] ?? 0);
      forceY[index] =
        parameters.surfaceTension * localCurvature * (gradientY[index] ?? 0);
    }
  }
  return { forceX, forceY, curvature };
};

const cellIndex = (x: number, y: number, grid: PhaseFieldGrid): number => {
  const wrappedX = (x + grid.width) % grid.width;
  const wrappedY = (y + grid.height) % grid.height;
  return wrappedY * grid.width + wrappedX;
};

const finiteAt = (values: ArrayLike<number>, index: number): number => {
  const value = values[index];
  if (value === undefined || !Number.isFinite(value)) {
    throw new Error(`Capillary phase input is non-finite at index ${index}.`);
  }
  return value;
};

const validate = (
  grid: PhaseFieldGrid,
  phase: ArrayLike<number>,
  parameters: CapillaryForceParameters,
): void => {
  if (
    !Number.isInteger(grid.width) ||
    grid.width < 3 ||
    !Number.isInteger(grid.height) ||
    grid.height < 3 ||
    !Number.isFinite(grid.cellWidth) ||
    grid.cellWidth <= 0 ||
    !Number.isFinite(grid.cellHeight) ||
    grid.cellHeight <= 0 ||
    phase.length !== grid.width * grid.height ||
    !Number.isFinite(parameters.surfaceTension) ||
    parameters.surfaceTension < 0 ||
    !Number.isFinite(parameters.normalEpsilon ?? 1e-9) ||
    (parameters.normalEpsilon ?? 1e-9) <= 0
  ) {
    throw new Error("Capillary parameters and grid must be finite and valid.");
  }
};
