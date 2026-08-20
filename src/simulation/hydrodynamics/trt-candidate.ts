import { equilibriumDistributions } from "../reference/d2q9";
import {
  D2Q9_DISTRIBUTION_COUNT,
  recoverGridCell,
  streamPeriodic,
} from "./bgk-candidate";

export const D2Q9_OPPOSITE_DIRECTIONS: readonly number[] = [
  0, 3, 4, 1, 2, 7, 8, 5, 6,
] as const;

export const DEFAULT_TRT_MAGIC_PARAMETER = 3 / 16;

export const oddRelaxationTimeFromMagicParameter = (
  evenRelaxationTime: number,
  magicParameter = DEFAULT_TRT_MAGIC_PARAMETER,
): number => {
  validateRelaxationTime(evenRelaxationTime, "even");
  if (!Number.isFinite(magicParameter) || magicParameter <= 0) {
    throw new Error("TRT magic parameter must be finite and positive.");
  }
  return 0.5 + magicParameter / (evenRelaxationTime - 0.5);
};

export const collideTrt = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  evenRelaxationTime: number,
  oddRelaxationTime: number,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
): Float64Array<ArrayBufferLike> => {
  validateFieldPair(source, destination, width, height);
  validateRelaxationTime(evenRelaxationTime, "even");
  validateRelaxationTime(oddRelaxationTime, "odd");
  const evenRate = 1 / evenRelaxationTime;
  const oddRate = 1 / oddRelaxationTime;

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * D2Q9_DISTRIBUTION_COUNT;
      const state = recoverGridCell(source, width, height, x, y);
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
        const opposite = D2Q9_OPPOSITE_DIRECTIONS[direction];
        const distribution = source[offset + direction];
        const oppositeDistribution =
          opposite === undefined ? undefined : source[offset + opposite];
        const equilibriumDistribution = equilibrium[direction];
        const oppositeEquilibrium =
          opposite === undefined ? undefined : equilibrium[opposite];
        if (
          opposite === undefined ||
          distribution === undefined ||
          oppositeDistribution === undefined ||
          equilibriumDistribution === undefined ||
          oppositeEquilibrium === undefined ||
          !Number.isFinite(distribution) ||
          !Number.isFinite(oppositeDistribution)
        ) {
          throw new Error(
            "TRT collision encountered an invalid D2Q9 distribution.",
          );
        }

        const evenPart = 0.5 * (distribution + oppositeDistribution);
        const oddPart = 0.5 * (distribution - oppositeDistribution);
        const evenEquilibrium =
          0.5 * (equilibriumDistribution + oppositeEquilibrium);
        const oddEquilibrium =
          0.5 * (equilibriumDistribution - oppositeEquilibrium);
        destination[offset + direction] =
          distribution -
          evenRate * (evenPart - evenEquilibrium) -
          oddRate * (oddPart - oddEquilibrium);
      }
    }
  }
  return destination;
};

export const advancePeriodicTrt = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  evenRelaxationTime: number,
  oddRelaxationTime: number,
): Float64Array<ArrayBufferLike> =>
  streamPeriodic(
    collideTrt(source, width, height, evenRelaxationTime, oddRelaxationTime),
    width,
    height,
  );

const validateFieldPair = (
  source: Float64Array<ArrayBufferLike>,
  destination: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
): void => {
  if (
    !Number.isInteger(width) ||
    width < 2 ||
    !Number.isInteger(height) ||
    height < 2
  ) {
    throw new Error("TRT grid dimensions must be integers of at least two.");
  }
  const expectedLength = width * height * D2Q9_DISTRIBUTION_COUNT;
  if (
    source.length !== expectedLength ||
    destination.length !== expectedLength
  ) {
    throw new Error("TRT field length does not match the grid dimensions.");
  }
  if (source === destination) {
    throw new Error(
      "TRT collision requires distinct source and destination fields.",
    );
  }
};

const validateRelaxationTime = (
  relaxationTime: number,
  mode: "even" | "odd",
): void => {
  if (!Number.isFinite(relaxationTime) || relaxationTime <= 0.5) {
    throw new Error(
      `TRT ${mode} relaxation time must be finite and greater than 0.5.`,
    );
  }
};
