export interface PhaseFieldGrid {
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
}

export interface ConservativeAllenCahnStep {
  timestep: number;
  mobility: number;
  interfaceWidth: number;
  normalEpsilon?: number;
}

export interface PhaseFieldStability {
  advectiveCourant: number;
  diffusionNumber: number;
  stable: boolean;
}

export const evaluatePhaseFieldStability = (
  grid: PhaseFieldGrid,
  step: ConservativeAllenCahnStep,
  maximumVelocityX: number,
  maximumVelocityY: number,
): PhaseFieldStability => {
  validateConfiguration(grid, step);
  if (
    !Number.isFinite(maximumVelocityX) ||
    maximumVelocityX < 0 ||
    !Number.isFinite(maximumVelocityY) ||
    maximumVelocityY < 0
  ) {
    throw new Error(
      "Maximum phase-field velocities must be finite and nonnegative.",
    );
  }
  const advectiveCourant =
    step.timestep *
    (maximumVelocityX / grid.cellWidth + maximumVelocityY / grid.cellHeight);
  const diffusionNumber =
    step.mobility *
    step.timestep *
    (1 / (grid.cellWidth * grid.cellWidth) +
      1 / (grid.cellHeight * grid.cellHeight));
  return {
    advectiveCourant,
    diffusionNumber,
    stable: advectiveCourant <= 1 && diffusionNumber <= 0.5,
  };
};

export const advanceConservativeAllenCahn = (
  source: ArrayLike<number>,
  velocityX: ArrayLike<number>,
  velocityY: ArrayLike<number>,
  grid: PhaseFieldGrid,
  step: ConservativeAllenCahnStep,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  validateConfiguration(grid, step);
  const cellCount = grid.width * grid.height;
  if (
    source.length !== cellCount ||
    velocityX.length !== cellCount ||
    velocityY.length !== cellCount ||
    destination.length !== cellCount
  ) {
    throw new Error(
      "Phase and velocity fields must match the configured grid.",
    );
  }
  if (source === destination) {
    throw new Error(
      "Conservative Allen-Cahn updates require ping-pong fields.",
    );
  }

  const epsilon = step.normalEpsilon ?? 1e-9;
  const normalX = new Float64Array(cellCount);
  const normalY = new Float64Array(cellCount);
  const compression = new Float64Array(cellCount);
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = cellIndex(x, y, grid);
      const west = finiteAt(source, cellIndex(x - 1, y, grid));
      const east = finiteAt(source, cellIndex(x + 1, y, grid));
      const north = finiteAt(source, cellIndex(x, y - 1, grid));
      const south = finiteAt(source, cellIndex(x, y + 1, grid));
      const gradientX = (east - west) / (2 * grid.cellWidth);
      const gradientY = (south - north) / (2 * grid.cellHeight);
      const magnitude = Math.hypot(gradientX, gradientY);
      if (magnitude > epsilon) {
        normalX[index] = gradientX / magnitude;
        normalY[index] = gradientY / magnitude;
      }
      const phase = finiteAt(source, index);
      compression[index] = (4 * phase * (1 - phase)) / step.interfaceWidth;
    }
  }

  const xFlux = (leftX: number, rightX: number, y: number): number => {
    const left = cellIndex(leftX, y, grid);
    const right = cellIndex(rightX, y, grid);
    const faceVelocity =
      0.5 * (finiteAt(velocityX, left) + finiteAt(velocityX, right));
    const upwindPhase = finiteAt(source, faceVelocity >= 0 ? left : right);
    const gradient =
      (finiteAt(source, right) - finiteAt(source, left)) / grid.cellWidth;
    const sharpeningAtFace =
      0.25 *
      ((compression[left] ?? 0) + (compression[right] ?? 0)) *
      ((normalX[left] ?? 0) + (normalX[right] ?? 0));
    return (
      faceVelocity * upwindPhase - step.mobility * (gradient - sharpeningAtFace)
    );
  };
  const yFlux = (x: number, topY: number, bottomY: number): number => {
    const top = cellIndex(x, topY, grid);
    const bottom = cellIndex(x, bottomY, grid);
    const faceVelocity =
      0.5 * (finiteAt(velocityY, top) + finiteAt(velocityY, bottom));
    const upwindPhase = finiteAt(source, faceVelocity >= 0 ? top : bottom);
    const gradient =
      (finiteAt(source, bottom) - finiteAt(source, top)) / grid.cellHeight;
    const sharpeningAtFace =
      0.25 *
      ((compression[top] ?? 0) + (compression[bottom] ?? 0)) *
      ((normalY[top] ?? 0) + (normalY[bottom] ?? 0));
    return (
      faceVelocity * upwindPhase - step.mobility * (gradient - sharpeningAtFace)
    );
  };

  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const index = cellIndex(x, y, grid);
      const divergence =
        (xFlux(x, x + 1, y) - xFlux(x - 1, x, y)) / grid.cellWidth +
        (yFlux(x, y, y + 1) - yFlux(x, y - 1, y)) / grid.cellHeight;
      destination[index] = finiteAt(source, index) - step.timestep * divergence;
    }
  }
  return destination;
};

const cellIndex = (x: number, y: number, grid: PhaseFieldGrid): number => {
  const wrappedX = (x + grid.width) % grid.width;
  const wrappedY = (y + grid.height) % grid.height;
  return wrappedY * grid.width + wrappedX;
};

const finiteAt = (values: ArrayLike<number>, index: number): number => {
  const value = values[index];
  if (value === undefined || !Number.isFinite(value)) {
    throw new Error(`Phase-field input is non-finite at index ${index}.`);
  }
  return value;
};

const validateConfiguration = (
  grid: PhaseFieldGrid,
  step: ConservativeAllenCahnStep,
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
    !Number.isFinite(step.timestep) ||
    step.timestep <= 0 ||
    !Number.isFinite(step.mobility) ||
    step.mobility < 0 ||
    !Number.isFinite(step.interfaceWidth) ||
    step.interfaceWidth <= 0 ||
    !Number.isFinite(step.normalEpsilon ?? 1e-9) ||
    (step.normalEpsilon ?? 1e-9) <= 0
  ) {
    throw new Error("Phase-field parameters must be finite and within bounds.");
  }
};
