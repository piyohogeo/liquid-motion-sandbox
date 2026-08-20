import { D2Q9_DIRECTIONS } from "../reference/d2q9";
import { D2Q9_DISTRIBUTION_COUNT } from "./bgk-candidate";
import { D2Q9_OPPOSITE_DIRECTIONS } from "./trt-candidate";

export type AxisBoundary = "wall" | "periodic";

export interface LinkBoundaryConditions {
  x: AxisBoundary;
  y: AxisBoundary;
}

export const CLOSED_LINK_BOUNDARIES: LinkBoundaryConditions = {
  x: "wall",
  y: "wall",
};

export const streamWithLinkBounceBack = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  solidMask: ArrayLike<number>,
  destination: Float64Array<ArrayBufferLike> = new Float64Array(source.length),
  boundaries: LinkBoundaryConditions = CLOSED_LINK_BOUNDARIES,
): Float64Array<ArrayBufferLike> => {
  validateInputs(source, destination, solidMask, width, height, boundaries);
  destination.fill(0);

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const cell = y * width + x;
      const sourceOffset = cell * D2Q9_DISTRIBUTION_COUNT;
      if (isSolid(solidMask, cell)) {
        assertSolidCellIsEmpty(source, sourceOffset);
        continue;
      }

      for (
        let direction = 0;
        direction < D2Q9_DISTRIBUTION_COUNT;
        direction += 1
      ) {
        const latticeDirection = D2Q9_DIRECTIONS[direction];
        const oppositeDirection = D2Q9_OPPOSITE_DIRECTIONS[direction];
        const distribution = source[sourceOffset + direction];
        if (
          !latticeDirection ||
          oppositeDirection === undefined ||
          distribution === undefined ||
          !Number.isFinite(distribution)
        ) {
          throw new Error(
            "Bounce-back streaming encountered invalid D2Q9 state.",
          );
        }

        let destinationX = x + latticeDirection[0];
        let destinationY = y + latticeDirection[1];
        let hitsOuterWall = false;
        if (destinationX < 0 || destinationX >= width) {
          if (boundaries.x === "periodic") {
            destinationX = (destinationX + width) % width;
          } else {
            hitsOuterWall = true;
          }
        }
        if (destinationY < 0 || destinationY >= height) {
          if (boundaries.y === "periodic") {
            destinationY = (destinationY + height) % height;
          } else {
            hitsOuterWall = true;
          }
        }
        const destinationCell = destinationY * width + destinationX;
        const hitsSolid = !hitsOuterWall && isSolid(solidMask, destinationCell);

        if (hitsOuterWall || hitsSolid) {
          destination[sourceOffset + oppositeDirection] = distribution;
        } else {
          destination[destinationCell * D2Q9_DISTRIBUTION_COUNT + direction] =
            distribution;
        }
      }
    }
  }

  return destination;
};

const validateInputs = (
  source: Float64Array<ArrayBufferLike>,
  destination: Float64Array<ArrayBufferLike>,
  solidMask: ArrayLike<number>,
  width: number,
  height: number,
  boundaries: LinkBoundaryConditions,
): void => {
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    !Number.isInteger(height) ||
    height < 1
  ) {
    throw new Error("Bounce-back grid dimensions must be positive integers.");
  }
  const cellCount = width * height;
  if (
    source.length !== cellCount * D2Q9_DISTRIBUTION_COUNT ||
    destination.length !== source.length ||
    solidMask.length !== cellCount
  ) {
    throw new Error("Bounce-back fields do not match the grid dimensions.");
  }
  if (source === destination) {
    throw new Error("Bounce-back streaming requires distinct fields.");
  }
  if (
    !["wall", "periodic"].includes(boundaries.x) ||
    !["wall", "periodic"].includes(boundaries.y)
  ) {
    throw new Error("Bounce-back axis boundaries must be wall or periodic.");
  }
};

const isSolid = (solidMask: ArrayLike<number>, cell: number): boolean => {
  const maskValue = solidMask[cell];
  if (maskValue === undefined || !Number.isFinite(maskValue)) {
    throw new Error(`Solid mask contains an invalid value at cell ${cell}.`);
  }
  return maskValue !== 0;
};

const assertSolidCellIsEmpty = (
  source: Float64Array<ArrayBufferLike>,
  offset: number,
): void => {
  for (let direction = 0; direction < D2Q9_DISTRIBUTION_COUNT; direction += 1) {
    const distribution = source[offset + direction];
    if (distribution === undefined || !Number.isFinite(distribution)) {
      throw new Error("Solid cell contains an invalid D2Q9 distribution.");
    }
    if (distribution !== 0) {
      throw new Error("Solid cells must contain zero D2Q9 distributions.");
    }
  }
};
