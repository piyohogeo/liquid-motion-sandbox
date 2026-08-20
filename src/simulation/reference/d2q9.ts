export type LatticeDirection = readonly [x: number, y: number];

export const D2Q9_DIRECTIONS: readonly LatticeDirection[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
  [1, -1],
] as const;

export const D2Q9_WEIGHTS: readonly number[] = [
  4 / 9,
  1 / 9,
  1 / 9,
  1 / 9,
  1 / 9,
  1 / 36,
  1 / 36,
  1 / 36,
  1 / 36,
] as const;

export interface MacroscopicState {
  density: number;
  velocityX: number;
  velocityY: number;
}

export const equilibriumDistributions = (
  density: number,
  velocityX: number,
  velocityY: number,
): Float64Array => {
  if (!Number.isFinite(density) || density <= 0) {
    throw new Error("D2Q9 density must be finite and positive.");
  }
  if (!Number.isFinite(velocityX) || !Number.isFinite(velocityY)) {
    throw new Error("D2Q9 velocity must be finite.");
  }

  const equilibrium = new Float64Array(D2Q9_DIRECTIONS.length);
  const velocitySquared = velocityX * velocityX + velocityY * velocityY;
  for (let index = 0; index < D2Q9_DIRECTIONS.length; index += 1) {
    const direction = D2Q9_DIRECTIONS[index];
    const weight = D2Q9_WEIGHTS[index];
    if (!direction || weight === undefined) {
      throw new Error("The D2Q9 lattice definition is incomplete.");
    }
    const directionDotVelocity =
      direction[0] * velocityX + direction[1] * velocityY;
    equilibrium[index] =
      weight *
      density *
      (1 +
        3 * directionDotVelocity +
        4.5 * directionDotVelocity * directionDotVelocity -
        1.5 * velocitySquared);
  }
  return equilibrium;
};

export const recoverMacroscopicState = (
  distributions: ArrayLike<number>,
): MacroscopicState => {
  if (distributions.length !== D2Q9_DIRECTIONS.length) {
    throw new Error("A D2Q9 cell must contain exactly nine distributions.");
  }

  let density = 0;
  let momentumX = 0;
  let momentumY = 0;
  for (let index = 0; index < D2Q9_DIRECTIONS.length; index += 1) {
    const direction = D2Q9_DIRECTIONS[index];
    const distribution = distributions[index];
    if (
      !direction ||
      distribution === undefined ||
      !Number.isFinite(distribution)
    ) {
      throw new Error("D2Q9 distributions must be finite.");
    }
    density += distribution;
    momentumX += distribution * direction[0];
    momentumY += distribution * direction[1];
  }
  if (density <= 0 || !Number.isFinite(density)) {
    throw new Error("Recovered D2Q9 density must be finite and positive.");
  }

  return {
    density,
    velocityX: momentumX / density,
    velocityY: momentumY / density,
  };
};
