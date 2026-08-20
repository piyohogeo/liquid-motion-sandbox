import { recoverGridCell, viscosityFromRelaxationTime } from "./bgk-candidate";
import { collideBgkWithGuoForce } from "./guo-forcing-candidate";
import { streamWithLinkBounceBack } from "./link-bounce-back-candidate";

export const advanceBgkGuoChannel = (
  source: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  relaxationTime: number,
  forceX: ArrayLike<number>,
  forceY: ArrayLike<number>,
  solidMask: ArrayLike<number>,
): Float64Array<ArrayBufferLike> => {
  const postCollision = collideBgkWithGuoForce(
    source,
    width,
    height,
    relaxationTime,
    forceX,
    forceY,
  );
  return streamWithLinkBounceBack(
    postCollision,
    width,
    height,
    solidMask,
    undefined,
    { x: "periodic", y: "wall" },
  );
};

export const analyticPoiseuilleVelocity = (
  row: number,
  height: number,
  forceDensityX: number,
  density: number,
  relaxationTime: number,
): number => {
  if (
    !Number.isInteger(row) ||
    row < 0 ||
    !Number.isInteger(height) ||
    height < 1 ||
    row >= height ||
    !Number.isFinite(forceDensityX) ||
    !Number.isFinite(density) ||
    density <= 0
  ) {
    throw new Error("Poiseuille profile inputs are outside their valid range.");
  }
  const viscosity = viscosityFromRelaxationTime(relaxationTime);
  const distanceFromBottomWall = row + 0.5;
  const distanceFromTopWall = height - 0.5 - row;
  return (
    (forceDensityX / (2 * density * viscosity)) *
    distanceFromBottomWall *
    distanceFromTopWall
  );
};

export const recoverGuoPhysicalVelocity = (
  distributions: Float64Array<ArrayBufferLike>,
  width: number,
  height: number,
  x: number,
  y: number,
  forceX: number,
  forceY: number,
): { x: number; y: number } => {
  if (!Number.isFinite(forceX) || !Number.isFinite(forceY)) {
    throw new Error("Guo force components must be finite.");
  }
  const state = recoverGridCell(distributions, width, height, x, y);
  return {
    x: state.velocityX + (0.5 * forceX) / state.density,
    y: state.velocityY + (0.5 * forceY) / state.density,
  };
};
