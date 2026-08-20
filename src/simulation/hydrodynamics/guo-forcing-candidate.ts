import {
  D2Q9_DIRECTIONS,
  D2Q9_WEIGHTS,
  equilibriumDistributions,
} from "../reference/d2q9";
import { D2Q9_DISTRIBUTION_COUNT, streamPeriodic } from "./bgk-candidate";

export const collideBgkWithGuoForce = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  relaxationTime: number,
  forceX: ArrayLike<number>,
  forceY: ArrayLike<number>,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  validateInputs(
    source,
    destination,
    forceX,
    forceY,
    width,
    height,
    relaxationTime,
  );
  const inverseRelaxationTime = 1 / relaxationTime;
  const forcePrefactor = 1 - 0.5 * inverseRelaxationTime;

  for (let cell = 0; cell < width * height; cell += 1) {
    const offset = cell * D2Q9_DISTRIBUTION_COUNT;
    let density = 0;
    let rawMomentumX = 0;
    let rawMomentumY = 0;
    for (
      let direction = 0;
      direction < D2Q9_DISTRIBUTION_COUNT;
      direction += 1
    ) {
      const latticeDirection = D2Q9_DIRECTIONS[direction];
      const distribution = source[offset + direction];
      if (
        !latticeDirection ||
        distribution === undefined ||
        !Number.isFinite(distribution)
      ) {
        throw new Error(
          "Guo forcing encountered an invalid D2Q9 distribution.",
        );
      }
      density += distribution;
      rawMomentumX += distribution * latticeDirection[0];
      rawMomentumY += distribution * latticeDirection[1];
    }
    if (!Number.isFinite(density) || density <= 0) {
      throw new Error("Guo forcing requires finite positive density.");
    }

    const cellForceX = forceX[cell];
    const cellForceY = forceY[cell];
    if (
      cellForceX === undefined ||
      cellForceY === undefined ||
      !Number.isFinite(cellForceX) ||
      !Number.isFinite(cellForceY)
    ) {
      throw new Error(`Guo force field is non-finite at cell ${cell}.`);
    }
    const velocityX = (rawMomentumX + 0.5 * cellForceX) / density;
    const velocityY = (rawMomentumY + 0.5 * cellForceY) / density;
    const equilibrium = equilibriumDistributions(density, velocityX, velocityY);

    for (
      let direction = 0;
      direction < D2Q9_DISTRIBUTION_COUNT;
      direction += 1
    ) {
      const latticeDirection = D2Q9_DIRECTIONS[direction];
      const weight = D2Q9_WEIGHTS[direction];
      const distribution = source[offset + direction];
      const equilibriumDistribution = equilibrium[direction];
      if (
        !latticeDirection ||
        weight === undefined ||
        distribution === undefined ||
        equilibriumDistribution === undefined
      ) {
        throw new Error("The D2Q9 lattice or equilibrium is incomplete.");
      }
      const directionDotVelocity =
        latticeDirection[0] * velocityX + latticeDirection[1] * velocityY;
      const directionDotForce =
        latticeDirection[0] * cellForceX + latticeDirection[1] * cellForceY;
      const directionMinusVelocityDotForce =
        (latticeDirection[0] - velocityX) * cellForceX +
        (latticeDirection[1] - velocityY) * cellForceY;
      const forcingTerm =
        weight *
        (3 * directionMinusVelocityDotForce +
          9 * directionDotVelocity * directionDotForce);
      destination[offset + direction] =
        distribution -
        inverseRelaxationTime * (distribution - equilibriumDistribution) +
        forcePrefactor * forcingTerm;
    }
  }
  return destination;
};

export const advancePeriodicBgkWithGuoForce = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  relaxationTime: number,
  forceX: ArrayLike<number>,
  forceY: ArrayLike<number>,
): Float64Array<ArrayBufferLike> =>
  streamPeriodic(
    collideBgkWithGuoForce(
      source,
      width,
      height,
      relaxationTime,
      forceX,
      forceY,
    ),
    width,
    height,
  );

const validateInputs = (
  source: Float64Array<ArrayBufferLike>,
  destination: Float64Array<ArrayBufferLike>,
  forceX: ArrayLike<number>,
  forceY: ArrayLike<number>,
  width: number,
  height: number,
  relaxationTime: number,
): void => {
  if (
    !Number.isInteger(width) ||
    width < 2 ||
    !Number.isInteger(height) ||
    height < 2
  ) {
    throw new Error(
      "Guo forcing grid dimensions must be integers of at least two.",
    );
  }
  const cellCount = width * height;
  if (
    source.length !== cellCount * D2Q9_DISTRIBUTION_COUNT ||
    destination.length !== source.length ||
    forceX.length !== cellCount ||
    forceY.length !== cellCount
  ) {
    throw new Error("Guo forcing fields do not match the grid dimensions.");
  }
  if (source === destination) {
    throw new Error("Guo forcing collision requires distinct fields.");
  }
  if (!Number.isFinite(relaxationTime) || relaxationTime <= 0.5) {
    throw new Error("Guo forcing relaxation time must exceed 0.5.");
  }
};
