export interface PeriodicTransportGrid {
  width: number;
  height: number;
  cellWidth: number;
  cellHeight: number;
}

export interface TransportStep {
  timestep: number;
  thermalDiffusivity: number;
}

export interface TransportStability {
  maximumAdvectiveCourant: number;
  diffusiveContribution: number;
  combinedNumber: number;
  stable: boolean;
}

export const evaluateTransportStability = (
  velocityX: ArrayLike<number>,
  velocityY: ArrayLike<number>,
  grid: PeriodicTransportGrid,
  step: TransportStep,
): TransportStability => {
  validateGridAndStep(grid, step);
  const cellCount = grid.width * grid.height;
  if (velocityX.length !== cellCount || velocityY.length !== cellCount) {
    throw new Error("Transport velocity fields do not match the grid.");
  }
  let maximumAdvectiveCourant = 0;
  for (let cell = 0; cell < cellCount; cell += 1) {
    const cellVelocityX = finiteValueAt(velocityX, cell, "x velocity");
    const cellVelocityY = finiteValueAt(velocityY, cell, "y velocity");
    maximumAdvectiveCourant = Math.max(
      maximumAdvectiveCourant,
      (Math.abs(cellVelocityX) * step.timestep) / grid.cellWidth +
        (Math.abs(cellVelocityY) * step.timestep) / grid.cellHeight,
    );
  }
  const diffusiveContribution =
    2 *
    step.thermalDiffusivity *
    step.timestep *
    (1 / (grid.cellWidth * grid.cellWidth) +
      1 / (grid.cellHeight * grid.cellHeight));
  const combinedNumber = maximumAdvectiveCourant + diffusiveContribution;
  return {
    maximumAdvectiveCourant,
    diffusiveContribution,
    combinedNumber,
    stable: combinedNumber <= 1,
  };
};

export const advancePeriodicUpwindTransport = (
  source: ArrayLike<number>,
  velocityX: ArrayLike<number>,
  velocityY: ArrayLike<number>,
  grid: PeriodicTransportGrid,
  step: TransportStep,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  const stability = evaluateTransportStability(
    velocityX,
    velocityY,
    grid,
    step,
  );
  const cellCount = grid.width * grid.height;
  if (source.length !== cellCount || destination.length !== cellCount) {
    throw new Error("Transport temperature fields do not match the grid.");
  }
  if (source === destination) {
    throw new Error(
      "Upwind transport requires distinct source and destination fields.",
    );
  }
  if (!stability.stable) {
    throw new Error(
      `Upwind advection-diffusion is unstable: combined CFL = ${stability.combinedNumber.toFixed(6)} exceeds 1.`,
    );
  }

  const diffusionX =
    (step.thermalDiffusivity * step.timestep) /
    (grid.cellWidth * grid.cellWidth);
  const diffusionY =
    (step.thermalDiffusivity * step.timestep) /
    (grid.cellHeight * grid.cellHeight);
  for (let y = 0; y < grid.height; y += 1) {
    const northY = y === 0 ? grid.height - 1 : y - 1;
    const southY = y + 1 === grid.height ? 0 : y + 1;
    for (let x = 0; x < grid.width; x += 1) {
      const westX = x === 0 ? grid.width - 1 : x - 1;
      const eastX = x + 1 === grid.width ? 0 : x + 1;
      const centerIndex = y * grid.width + x;
      const westIndex = y * grid.width + westX;
      const eastIndex = y * grid.width + eastX;
      const northIndex = northY * grid.width + x;
      const southIndex = southY * grid.width + x;
      const center = finiteValueAt(source, centerIndex, "temperature");
      const west = finiteValueAt(source, westIndex, "temperature");
      const east = finiteValueAt(source, eastIndex, "temperature");
      const north = finiteValueAt(source, northIndex, "temperature");
      const south = finiteValueAt(source, southIndex, "temperature");

      const eastFaceVelocity =
        0.5 *
        (finiteValueAt(velocityX, centerIndex, "x velocity") +
          finiteValueAt(velocityX, eastIndex, "x velocity"));
      const westFaceVelocity =
        0.5 *
        (finiteValueAt(velocityX, westIndex, "x velocity") +
          finiteValueAt(velocityX, centerIndex, "x velocity"));
      const southFaceVelocity =
        0.5 *
        (finiteValueAt(velocityY, centerIndex, "y velocity") +
          finiteValueAt(velocityY, southIndex, "y velocity"));
      const northFaceVelocity =
        0.5 *
        (finiteValueAt(velocityY, northIndex, "y velocity") +
          finiteValueAt(velocityY, centerIndex, "y velocity"));
      const eastFlux =
        eastFaceVelocity * (eastFaceVelocity >= 0 ? center : east);
      const westFlux =
        westFaceVelocity * (westFaceVelocity >= 0 ? west : center);
      const southFlux =
        southFaceVelocity * (southFaceVelocity >= 0 ? center : south);
      const northFlux =
        northFaceVelocity * (northFaceVelocity >= 0 ? north : center);

      destination[centerIndex] =
        center -
        (step.timestep / grid.cellWidth) * (eastFlux - westFlux) -
        (step.timestep / grid.cellHeight) * (southFlux - northFlux) +
        diffusionX * (west - 2 * center + east) +
        diffusionY * (north - 2 * center + south);
    }
  }
  return destination;
};

const validateGridAndStep = (
  grid: PeriodicTransportGrid,
  step: TransportStep,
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
    !Number.isFinite(step.timestep) ||
    step.timestep <= 0 ||
    !Number.isFinite(step.thermalDiffusivity) ||
    step.thermalDiffusivity < 0
  ) {
    throw new Error("Transport parameters must be finite and within bounds.");
  }
};

const finiteValueAt = (
  values: ArrayLike<number>,
  index: number,
  label: string,
): number => {
  const value = values[index];
  if (value === undefined || !Number.isFinite(value)) {
    throw new Error(`${label} is non-finite at cell ${index}.`);
  }
  return value;
};
