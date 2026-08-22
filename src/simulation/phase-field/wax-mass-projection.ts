export type WaxMassProjectionInterval = "off" | 8 | 16;

export const WAX_MASS_PROJECTION_INTERVAL_OPTIONS: readonly WaxMassProjectionInterval[] =
  ["off", 8, 16];

// The provisional default projection cadence is 16 fixed steps, used by the
// Assisted Mass projection + bottom Wax path and by wall free-energy recipes
// that omit the interval. Legacy wetting never runs the projection.
export const DEFAULT_WAX_MASS_PROJECTION_INTERVAL: WaxMassProjectionInterval = 16;

// Below this interface-weight sum the projection is skipped, matching the
// shader-side `weight > epsilon` guard.
export const WAX_MASS_PROJECTION_WEIGHT_EPSILON = 1e-9;

export const isWaxMassProjectionEnabled = (
  interval: WaxMassProjectionInterval,
): boolean => interval !== "off";

export const waxMassProjectionStepCount = (
  interval: WaxMassProjectionInterval,
): number | null => (interval === "off" ? null : interval);

export function validateWaxMassProjectionInterval(
  value: unknown,
): asserts value is WaxMassProjectionInterval {
  if (value !== "off" && value !== 8 && value !== 16) {
    throw new Error(
      "Wax mass projection interval must be one of: off, 8, or 16.",
    );
  }
}

/**
 * Interface weight of the conservative volume distribution. The phase value is
 * clamped to [0, 1] only for the weight; the transported field itself is never
 * clamped. Non-finite phase yields a non-finite weight, which the projection
 * treats as an ineligible correction (mirroring the WGSL guard).
 */
export const waxMassProjectionWeight = (phase: number): number => {
  const bounded = Math.min(1, Math.max(0, phase));
  return Math.max(0, 4 * bounded * (1 - bounded));
};

export const projectionDueAtStep = (
  interval: WaxMassProjectionInterval,
  stepsSinceProjection: number,
): boolean => {
  const count = waxMassProjectionStepCount(interval);
  if (count === null) return false;
  if (!Number.isInteger(stepsSinceProjection) || stepsSinceProjection < 0) {
    return false;
  }
  return stepsSinceProjection >= count;
};

export interface WaxMassProjectionResult {
  /** Sum of the (unclamped) phase field before correction. */
  mass: number;
  /** Sum of the interface weights before correction. */
  weight: number;
  /** `targetWaxMass - mass` requested correction. */
  error: number;
  /** Whether a correction was applied (weight > epsilon and finite). */
  applied: boolean;
  /** Phase field after the projection. Unchanged when `applied` is false. */
  corrected: Float32Array;
}

export const computeWaxMassProjection = (
  phase: ArrayLike<number>,
  targetWaxMass: number,
  epsilon: number = WAX_MASS_PROJECTION_WEIGHT_EPSILON,
): WaxMassProjectionResult => {
  if (!Number.isFinite(targetWaxMass)) {
    throw new Error("Target Wax mass must be finite.");
  }
  let mass = 0;
  let weight = 0;
  for (let i = 0; i < phase.length; i += 1) {
    const value = phase[i] ?? 0;
    mass += value;
    weight += waxMassProjectionWeight(value);
  }
  const error = targetWaxMass - mass;
  const corrected = new Float32Array(phase.length);
  corrected.set(phase);
  const applied =
    Number.isFinite(error) && Number.isFinite(weight) && weight > epsilon;
  if (applied) {
    for (let i = 0; i < phase.length; i += 1) {
      corrected[i] =
        (corrected[i] ?? 0) +
        (error * waxMassProjectionWeight(phase[i] ?? 0)) / weight;
    }
  }
  return { mass, weight, error, applied, corrected };
};
