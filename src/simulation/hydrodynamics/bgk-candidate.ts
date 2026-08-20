import {
  D2Q9_DIRECTIONS,
  equilibriumDistributions,
  type MacroscopicState,
} from "../reference/d2q9";

export const D2Q9_DISTRIBUTION_COUNT = 9;
export const D2Q9_SOUND_SPEED_SQUARED = 1 / 3;

export interface GridMomentum {
  mass: number;
  momentumX: number;
  momentumY: number;
}

export interface EquilibriumCellState {
  density: number;
  velocityX: number;
  velocityY: number;
}

export const viscosityFromRelaxationTime = (relaxationTime: number): number => {
  validateRelaxationTime(relaxationTime);
  return D2Q9_SOUND_SPEED_SQUARED * (relaxationTime - 0.5);
};

export const relaxationTimeFromViscosity = (viscosity: number): number => {
  if (!Number.isFinite(viscosity) || viscosity <= 0) {
    throw new Error("Lattice viscosity must be finite and positive.");
  }
  return viscosity / D2Q9_SOUND_SPEED_SQUARED + 0.5;
};

export const createEquilibriumGrid = (
  width: number,
  height: number,
  stateAt: (x: number, y: number) => EquilibriumCellState,
): Float64Array => {
  validateGridDimensions(width, height);
  const distributions = new Float64Array(
    width * height * D2Q9_DISTRIBUTION_COUNT,
  );
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const state = stateAt(x, y);
      const equilibrium = equilibriumDistributions(
        state.density,
        state.velocityX,
        state.velocityY,
      );
      distributions.set(equilibrium, cellOffset(x, y, width));
    }
  }
  return distributions;
};

export const collideBgk = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  relaxationTime: number,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  validateGridField(source, destination, width, height, "collision");
  validateRelaxationTime(relaxationTime);
  const inverseRelaxationTime = 1 / relaxationTime;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = cellOffset(x, y, width);
      const state = recoverCell(source, offset);
      const equilibrium = equilibriumDistributions(
        state.density,
        state.velocityX,
        state.velocityY,
      );
      for (
        let direction = 0;
        direction < D2Q9_DISTRIBUTION_COUNT;
        direction += 1
      ) {
        const distribution = finiteDistributionAt(source, offset + direction);
        const equilibriumDistribution = equilibrium[direction];
        if (equilibriumDistribution === undefined) {
          throw new Error("The D2Q9 equilibrium is incomplete.");
        }
        destination[offset + direction] =
          distribution -
          inverseRelaxationTime * (distribution - equilibriumDistribution);
      }
    }
  }
  return destination;
};

export const streamPeriodic = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  validateGridField(source, destination, width, height, "streaming");
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sourceOffset = cellOffset(x, y, width);
      for (
        let direction = 0;
        direction < D2Q9_DISTRIBUTION_COUNT;
        direction += 1
      ) {
        const latticeDirection = D2Q9_DIRECTIONS[direction];
        if (!latticeDirection) {
          throw new Error("The D2Q9 lattice definition is incomplete.");
        }
        const destinationX = (x + latticeDirection[0] + width) % width;
        const destinationY = (y + latticeDirection[1] + height) % height;
        destination[cellOffset(destinationX, destinationY, width) + direction] =
          finiteDistributionAt(source, sourceOffset + direction);
      }
    }
  }
  return destination;
};

export const advancePeriodicBgk = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  relaxationTime: number,
): Float64Array<ArrayBufferLike> => {
  const postCollision = collideBgk(source, width, height, relaxationTime);
  return streamPeriodic(postCollision, width, height);
};

export const totalGridMomentum = (
  distributions: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
): GridMomentum => {
  validateGridDimensions(width, height);
  if (distributions.length !== width * height * D2Q9_DISTRIBUTION_COUNT) {
    throw new Error("D2Q9 field length does not match the grid dimensions.");
  }
  let mass = 0;
  let momentumX = 0;
  let momentumY = 0;
  for (let cell = 0; cell < width * height; cell += 1) {
    const offset = cell * D2Q9_DISTRIBUTION_COUNT;
    const state = recoverCell(distributions, offset);
    mass += state.density;
    momentumX += state.density * state.velocityX;
    momentumY += state.density * state.velocityY;
  }
  return { mass, momentumX, momentumY };
};

export const recoverGridCell = (
  distributions: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  x: number,
  y: number,
): MacroscopicState => {
  validateGridDimensions(width, height);
  if (
    !Number.isInteger(x) ||
    x < 0 ||
    x >= width ||
    !Number.isInteger(y) ||
    y < 0 ||
    y >= height
  ) {
    throw new Error("D2Q9 cell coordinates are outside the grid.");
  }
  return recoverCell(distributions, cellOffset(x, y, width));
};

const recoverCell = (
  distributions: Float64Array<ArrayBufferLike>,
  offset: number,
): MacroscopicState => {
  let density = 0;
  let momentumX = 0;
  let momentumY = 0;
  for (let direction = 0; direction < D2Q9_DISTRIBUTION_COUNT; direction += 1) {
    const latticeDirection = D2Q9_DIRECTIONS[direction];
    if (!latticeDirection) {
      throw new Error("The D2Q9 lattice definition is incomplete.");
    }
    const distribution = finiteDistributionAt(
      distributions,
      offset + direction,
    );
    density += distribution;
    momentumX += distribution * latticeDirection[0];
    momentumY += distribution * latticeDirection[1];
  }
  if (!Number.isFinite(density) || density <= 0) {
    throw new Error("Recovered D2Q9 density must be finite and positive.");
  }
  return {
    density,
    velocityX: momentumX / density,
    velocityY: momentumY / density,
  };
};

const validateRelaxationTime = (relaxationTime: number): void => {
  if (!Number.isFinite(relaxationTime) || relaxationTime <= 0.5) {
    throw new Error("BGK relaxation time must be finite and greater than 0.5.");
  }
};

const validateGridDimensions = (width: number, height: number): void => {
  if (
    !Number.isInteger(width) ||
    width < 2 ||
    !Number.isInteger(height) ||
    height < 2
  ) {
    throw new Error("D2Q9 grid dimensions must be integers of at least two.");
  }
};

const validateGridField = (
  source: Float64Array<ArrayBufferLike>,
  destination: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  operation: string,
): void => {
  validateGridDimensions(width, height);
  const expectedLength = width * height * D2Q9_DISTRIBUTION_COUNT;
  if (
    source.length !== expectedLength ||
    destination.length !== expectedLength
  ) {
    throw new Error("D2Q9 field length does not match the grid dimensions.");
  }
  if (source === destination) {
    throw new Error(`D2Q9 ${operation} requires distinct fields.`);
  }
};

const finiteDistributionAt = (
  distributions: Float64Array<ArrayBufferLike>,
  index: number,
): number => {
  const distribution = distributions[index];
  if (distribution === undefined || !Number.isFinite(distribution)) {
    throw new Error(
      `D2Q9 field contains a non-finite value at index ${index}.`,
    );
  }
  return distribution;
};

const cellOffset = (x: number, y: number, width: number): number =>
  (y * width + x) * D2Q9_DISTRIBUTION_COUNT;
