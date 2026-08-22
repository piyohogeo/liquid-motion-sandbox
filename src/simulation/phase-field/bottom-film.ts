import { waxMassProjectionWeight } from "./wax-mass-projection";

export const DEFAULT_BOTTOM_FILM_PINNED_CORE_CELLS = 2;

export interface BottomFilmProjectionResult {
  /** Sum of the (unclamped) phase field before correction. */
  mass: number;
  /** Sum of the uniform interface weight q over the whole domain. */
  weight: number;
  /** Sum of the bottom-film deficit max(0, minimum - phi). */
  bottomDeficit: number;
  /** Sum of the add-side interface weight, film band excluded. */
  addWeight: number;
  /** Sum of the remove-side interface weight, film band excluded. */
  removeWeight: number;
  /** Requested total mass correction E = target - mass. */
  error: number;
  /** Applied scale factor shared by bottom refill and interface transfer. */
  scale: number;
  bottomRefillRequested: number;
  bottomRefillApplied: number;
  interfaceTransferApplied: number;
  unappliedResidual: number;
  bottomFilmMinimumPhi: number | null;
  bottomFilmCoverageRatio: number | null;
  corrected: Float32Array;
}

/**
 * Minimum Wax phase enforced at the bottom wall. The bottom `pinnedCoreCells`
 * rows are pinned to exactly 1; above them the profile decays smoothly to zero
 * using the same `0.5 * (1 + tanh(2 * (center - d) / W))` shape and the same
 * interface-width convention as the flat Wax-layer initialization.
 *
 * `distanceFromBottom` is measured in cell centers; grid y increases downward.
 */
export const bottomFilmMinimumPhase = (
  distanceFromBottom: number,
  pinnedCoreCells: number,
  interfaceWidthCells: number,
): number => {
  if (!Number.isFinite(distanceFromBottom)) {
    throw new Error("Bottom-film distance must be finite.");
  }
  if (!Number.isInteger(pinnedCoreCells) || pinnedCoreCells <= 0) {
    throw new Error("Bottom-film pinned core must be a positive integer.");
  }
  if (!Number.isFinite(interfaceWidthCells) || interfaceWidthCells <= 0) {
    throw new Error("Bottom-film interface width must be finite and positive.");
  }
  if (distanceFromBottom < pinnedCoreCells) return 1;
  const scaled =
    (2 * (pinnedCoreCells - distanceFromBottom)) / interfaceWidthCells;
  const value = 0.5 * (1 + Math.tanh(scaled));
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
};

export const bottomFilmTargetMass = (
  width: number,
  height: number,
  pinnedCoreCells: number,
  interfaceWidthCells: number,
): number => {
  if (
    !Number.isInteger(width) ||
    width <= 0 ||
    !Number.isInteger(height) ||
    height <= 0
  ) {
    throw new Error("Bottom-film dimensions must be positive integers.");
  }
  let total = 0;
  for (let y = 0; y < height; y += 1) {
    const distance = height - 1 - y;
    total +=
      bottomFilmMinimumPhase(distance, pinnedCoreCells, interfaceWidthCells) *
      width;
  }
  return total;
};

export const pinBottomFilmCore = (
  phase: Float32Array<ArrayBuffer>,
  width: number,
  height: number,
  pinnedCoreCells: number,
): void => {
  if (
    !Number.isInteger(width) ||
    width <= 0 ||
    !Number.isInteger(height) ||
    height <= 0
  ) {
    throw new Error("Bottom-film dimensions must be positive integers.");
  }
  if (phase.length !== width * height) {
    throw new Error("Bottom-film phase length must match the grid.");
  }
  if (!Number.isInteger(pinnedCoreCells) || pinnedCoreCells <= 0) {
    throw new Error("Bottom-film pinned core must be a positive integer.");
  }
  for (let y = height - pinnedCoreCells; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      phase[y * width + x] = 1;
    }
  }
};

export const computeBottomFilmProjection = (
  phase: ArrayLike<number>,
  width: number,
  height: number,
  targetWaxMass: number,
  pinnedCoreCells: number,
  interfaceWidthCells: number,
  epsilon = 1e-9,
): BottomFilmProjectionResult => {
  if (!Number.isFinite(targetWaxMass)) {
    throw new Error("Target Wax mass must be finite.");
  }
  if (phase.length !== width * height) {
    throw new Error("Bottom-film phase length must match the grid.");
  }
  let mass = 0;
  let weight = 0;
  let bottomDeficit = 0;
  let addWeight = 0;
  let removeWeight = 0;
  let bottomMinimumPhi = Number.POSITIVE_INFINITY;
  let bottomCoverage = 0;

  for (let y = 0; y < height; y += 1) {
    const distance = height - 1 - y;
    const minimum = bottomFilmMinimumPhase(
      distance,
      pinnedCoreCells,
      interfaceWidthCells,
    );
    const inFilmBand = minimum > 0;
    for (let x = 0; x < width; x += 1) {
      const value = phase[y * width + x] ?? 0;
      const clamped = Math.min(1, Math.max(0, value));
      const q = waxMassProjectionWeight(value);
      mass += value;
      weight += q;
      bottomDeficit += Math.max(0, minimum - value);
      if (!inFilmBand) {
        addWeight += q * (1 - clamped);
        removeWeight += q * clamped;
      }
      if (distance < pinnedCoreCells) {
        bottomMinimumPhi = Math.min(bottomMinimumPhi, value);
        if (value >= 0.5) bottomCoverage += 1;
      }
    }
  }

  const error = targetWaxMass - mass;
  const requestedTransfer = error - bottomDeficit;
  let scale = 1;
  if (requestedTransfer > epsilon) {
    scale =
      addWeight > epsilon ? Math.min(1, requestedTransfer / addWeight) : 0;
  } else if (requestedTransfer < -epsilon) {
    scale =
      removeWeight > epsilon
        ? Math.min(1, -requestedTransfer / removeWeight)
        : 0;
  }
  const bottomRefillRequested = bottomDeficit;
  const bottomRefillApplied = bottomDeficit * scale;
  const interfaceTransferApplied = requestedTransfer * scale;
  const unappliedResidual =
    error - (bottomRefillApplied + interfaceTransferApplied);

  const corrected = new Float32Array(phase.length);
  corrected.set(phase);
  if (scale > 0) {
    for (let y = 0; y < height; y += 1) {
      const distance = height - 1 - y;
      const minimum = bottomFilmMinimumPhase(
        distance,
        pinnedCoreCells,
        interfaceWidthCells,
      );
      const inFilmBand = minimum > 0;
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        const value = phase[index] ?? 0;
        const clamped = Math.min(1, Math.max(0, value));
        if (inFilmBand) {
          corrected[index] =
            (corrected[index] ?? 0) + Math.max(0, minimum - value) * scale;
        } else if (interfaceTransferApplied > 0 && addWeight > 0) {
          const q = waxMassProjectionWeight(value);
          corrected[index] =
            (corrected[index] ?? 0) +
            (interfaceTransferApplied * q * (1 - clamped)) / addWeight;
        } else if (interfaceTransferApplied < 0 && removeWeight > 0) {
          const q = waxMassProjectionWeight(value);
          corrected[index] =
            (corrected[index] ?? 0) +
            (interfaceTransferApplied * q * clamped) / removeWeight;
        }
      }
    }
  }

  const coreCellCount = Math.min(pinnedCoreCells, height) * width;
  return {
    mass,
    weight,
    bottomDeficit,
    addWeight,
    removeWeight,
    error,
    scale,
    bottomRefillRequested,
    bottomRefillApplied,
    interfaceTransferApplied,
    unappliedResidual,
    bottomFilmMinimumPhi:
      coreCellCount > 0 && Number.isFinite(bottomMinimumPhi)
        ? bottomMinimumPhi
        : null,
    bottomFilmCoverageRatio:
      coreCellCount > 0 ? bottomCoverage / coreCellCount : null,
    corrected,
  };
};
