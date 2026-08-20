import { D2Q9_DIRECTIONS } from "../simulation/reference/d2q9";
import {
  D2Q9_DISTRIBUTION_COUNT,
  D2Q9_SOUND_SPEED_SQUARED,
} from "../simulation/hydrodynamics/bgk-candidate";

export interface D2Q9Diagnostics {
  cellCount: number;
  validCellCount: number;
  invalidCellCount: number;
  nonFiniteDistributionCount: number;
  nonPositiveDensityCellCount: number;
  totalMass: number | null;
  totalMomentumX: number | null;
  totalMomentumY: number | null;
  minimumDensity: number | null;
  maximumDensity: number | null;
  maximumLatticeSpeed: number | null;
  maximumMach: number | null;
  hasInstability: boolean;
}

export const analyzeD2Q9Field = (
  distributions: ArrayLike<number>,
  width: number,
  height: number,
): D2Q9Diagnostics => {
  validateDimensions(width, height);
  const cellCount = width * height;
  if (distributions.length !== cellCount * D2Q9_DISTRIBUTION_COUNT) {
    throw new Error("D2Q9 diagnostic field length does not match the grid.");
  }

  let validCellCount = 0;
  let invalidCellCount = 0;
  let nonFiniteDistributionCount = 0;
  let nonPositiveDensityCellCount = 0;
  let totalMass = 0;
  let totalMomentumX = 0;
  let totalMomentumY = 0;
  let minimumDensity = Number.POSITIVE_INFINITY;
  let maximumDensity = Number.NEGATIVE_INFINITY;
  let maximumLatticeSpeed = 0;

  for (let cell = 0; cell < cellCount; cell += 1) {
    const offset = cell * D2Q9_DISTRIBUTION_COUNT;
    let density = 0;
    let momentumX = 0;
    let momentumY = 0;
    let cellIsFinite = true;
    for (
      let direction = 0;
      direction < D2Q9_DISTRIBUTION_COUNT;
      direction += 1
    ) {
      const latticeDirection = D2Q9_DIRECTIONS[direction];
      const distribution = distributions[offset + direction];
      if (
        !latticeDirection ||
        distribution === undefined ||
        !Number.isFinite(distribution)
      ) {
        nonFiniteDistributionCount += 1;
        cellIsFinite = false;
        continue;
      }
      density += distribution;
      momentumX += distribution * latticeDirection[0];
      momentumY += distribution * latticeDirection[1];
    }

    if (!cellIsFinite) {
      invalidCellCount += 1;
      continue;
    }

    totalMass += density;
    totalMomentumX += momentumX;
    totalMomentumY += momentumY;
    minimumDensity = Math.min(minimumDensity, density);
    maximumDensity = Math.max(maximumDensity, density);
    if (density <= 0) {
      nonPositiveDensityCellCount += 1;
      invalidCellCount += 1;
      continue;
    }

    validCellCount += 1;
    const speed = Math.hypot(momentumX / density, momentumY / density);
    maximumLatticeSpeed = Math.max(maximumLatticeSpeed, speed);
  }

  const hasNonFiniteState = nonFiniteDistributionCount > 0;
  const hasDensityFailure = nonPositiveDensityCellCount > 0;
  const hasAnyFiniteCell = validCellCount + nonPositiveDensityCellCount > 0;
  return {
    cellCount,
    validCellCount,
    invalidCellCount,
    nonFiniteDistributionCount,
    nonPositiveDensityCellCount,
    totalMass: hasNonFiniteState ? null : totalMass,
    totalMomentumX: hasNonFiniteState ? null : totalMomentumX,
    totalMomentumY: hasNonFiniteState ? null : totalMomentumY,
    minimumDensity: hasAnyFiniteCell ? minimumDensity : null,
    maximumDensity: hasAnyFiniteCell ? maximumDensity : null,
    maximumLatticeSpeed: validCellCount > 0 ? maximumLatticeSpeed : null,
    maximumMach:
      validCellCount > 0
        ? maximumLatticeSpeed / Math.sqrt(D2Q9_SOUND_SPEED_SQUARED)
        : null,
    hasInstability: hasNonFiniteState || hasDensityFailure,
  };
};

const validateDimensions = (width: number, height: number): void => {
  if (
    !Number.isInteger(width) ||
    width < 1 ||
    !Number.isInteger(height) ||
    height < 1
  ) {
    throw new Error("D2Q9 diagnostic dimensions must be positive integers.");
  }
};
