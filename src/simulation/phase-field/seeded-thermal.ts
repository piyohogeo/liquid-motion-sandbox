/**
 * Deterministic initial-temperature asymmetry for the seeded thermal mode.
 *
 * The integer seed optionally initializes a small, smooth, left/right
 * symmetry-breaking temperature perturbation. It must never perturb the Wax
 * geometry: `phi` remains the exact planar layer, velocity and net momentum
 * start at zero, and the D2Q9 populations start at rest equilibrium. The
 * perturbation is an initial condition only — no ongoing noise or force.
 *
 * For cell-center normalized coordinates `x, y in (0,1)`:
 *
 *   T(x,y) = T0 + A E(x,y) Nseed(x,y)
 *   E(x,y) = 16 x(1-x) y(1-y)
 *   Nseed(x,y) = 0.5 [Pseed(x,y) - Pseed(1-x,y)]
 *
 * `Pseed` is smooth resolution-independent noise sampled from a fixed 8 x 16
 * control lattice in normalized coordinates, generated row-major with the
 * unsigned 32-bit SplitMix32 generator, mapped to [-1,1), and evaluated with
 * bilinear interpolation. Math.random, per-cell white noise, and GPU/shader
 * random functions are never used, so Low and Very Low sample the same
 * normalized pattern at their own resolutions.
 */

import { SplitMix32 } from "../../recipe/prng";

export type InitialPerturbationMode = "off" | "seeded-thermal";
export const INITIAL_PERTURBATION_MODES: readonly InitialPerturbationMode[] = [
  "off",
  "seeded-thermal",
];

/** Candidate/validation amplitudes. 0 selects no visible perturbation. */
export const PERTURBATION_AMPLITUDE_CHOICES = [
  0, 0.00025, 0.0005, 0.001, 0.002, 0.004,
] as const;
export type PerturbationAmplitude =
  (typeof PERTURBATION_AMPLITUDE_CHOICES)[number];
export const DEFAULT_PERTURBATION_AMPLITUDE: PerturbationAmplitude = 0.00025;

/** Fixed control lattice dimensions in normalized domain coordinates. */
export const CONTROL_WIDTH = 8;
export const CONTROL_HEIGHT = 16;

export interface SeededThermalConfig {
  mode: InitialPerturbationMode;
  amplitude: PerturbationAmplitude;
  seed: number;
}

export const DEFAULT_SEEDED_THERMAL_CONFIG: SeededThermalConfig = {
  mode: "seeded-thermal",
  amplitude: DEFAULT_PERTURBATION_AMPLITUDE,
  seed: 1,
};

/** Validates a perturbation amplitude against the base temperature. */
export const validatePerturbationAmplitude = (
  amplitude: number,
  initialTemperature: number,
): void => {
  if (!Number.isFinite(amplitude)) {
    throw new Error("Perturbation amplitude must be finite.");
  }
  if (amplitude < 0) {
    throw new Error("Perturbation amplitude must be non-negative.");
  }
  if (
    !PERTURBATION_AMPLITUDE_CHOICES.includes(amplitude as PerturbationAmplitude)
  ) {
    throw new Error("Unsupported perturbation amplitude.");
  }
  if (
    initialTemperature - amplitude < 0 ||
    initialTemperature + amplitude > 1
  ) {
    throw new Error(
      "Perturbation amplitude pushes temperature outside the supported range.",
    );
  }
};

/** True when `value` is one of the six supported perturbation amplitudes. */
export const isValidPerturbationAmplitude = (
  value: unknown,
): value is PerturbationAmplitude =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  (PERTURBATION_AMPLITUDE_CHOICES as readonly number[]).includes(value);

/**
 * Validates a complete seeded-thermal configuration against the base
 * temperature. Rejects an unknown mode, a non-finite/unsupported/out-of-range
 * amplitude, and a seed that is not an unsigned 32-bit integer. Used at the
 * solver boundary so a malformed config can never produce a NaN temperature
 * field at reset time.
 */
export const validateSeededThermalConfig = (
  config: SeededThermalConfig,
  initialTemperature: number,
): void => {
  if (config.mode !== "off" && config.mode !== "seeded-thermal") {
    throw new Error("Unknown initial perturbation mode.");
  }
  validatePerturbationAmplitude(config.amplitude, initialTemperature);
  if (
    !Number.isInteger(config.seed) ||
    config.seed < 0 ||
    config.seed > 0xffffffff
  ) {
    throw new Error("Seed must be an unsigned 32-bit integer.");
  }
};

/** Builds the 8 x 16 control lattice, row-major, for a seed. */
const buildControlLattice = (seed: number): Float32Array => {
  const prng = new SplitMix32(seed);
  const lattice = new Float32Array(CONTROL_WIDTH * CONTROL_HEIGHT);
  for (let index = 0; index < lattice.length; index += 1) {
    // SplitMix32 nextFloat is [0,1); map to [-1,1).
    lattice[index] = 2 * prng.nextFloat() - 1;
  }
  return lattice;
};

/** Bilinear sample of a row-major lattice at normalized (x, y) in [0,1]. */
const sampleLattice = (lattice: Float32Array, x: number, y: number): number => {
  const fx = x * (CONTROL_WIDTH - 1);
  const fy = y * (CONTROL_HEIGHT - 1);
  const i0 = Math.min(Math.floor(fx), CONTROL_WIDTH - 2);
  const j0 = Math.min(Math.floor(fy), CONTROL_HEIGHT - 2);
  const i1 = i0 + 1;
  const j1 = j0 + 1;
  const tx = fx - i0;
  const ty = fy - j0;

  const p00 = lattice[i0 + j0 * CONTROL_WIDTH] ?? 0;
  const p10 = lattice[i1 + j0 * CONTROL_WIDTH] ?? 0;
  const p01 = lattice[i0 + j1 * CONTROL_WIDTH] ?? 0;
  const p11 = lattice[i1 + j1 * CONTROL_WIDTH] ?? 0;

  const top = p00 + (p10 - p00) * tx;
  const bottom = p01 + (p11 - p01) * tx;
  return top + (bottom - top) * ty;
};

/** Antisymmetric smooth noise N(x,y) at normalized coordinates. */
export const seededThermalNoiseAt = (
  x: number,
  y: number,
  seed: number,
): number => {
  const lattice = buildControlLattice(seed);
  return (
    0.5 * (sampleLattice(lattice, x, y) - sampleLattice(lattice, 1 - x, y))
  );
};

/** Envelope E(x,y) = 16 x(1-x) y(1-y), zero at every wall. */
export const seededThermalEnvelopeAt = (x: number, y: number): number =>
  16 * x * (1 - x) * y * (1 - y);

/** Perturbation T - T0 = A E(x,y) N(x,y) at normalized coordinates. */
export const seededThermalPerturbationAt = (
  x: number,
  y: number,
  amplitude: PerturbationAmplitude,
  seed: number,
): number =>
  amplitude * seededThermalEnvelopeAt(x, y) * seededThermalNoiseAt(x, y, seed);

/** Per-cell perturbation (T - T0) over a width x height grid. */
export const createSeededThermalPerturbation = (
  width: number,
  height: number,
  amplitude: PerturbationAmplitude,
  seed: number,
): Float32Array => {
  if (!Number.isInteger(width) || width <= 0) {
    throw new Error("Seeded-thermal width must be a positive integer.");
  }
  if (!Number.isInteger(height) || height <= 0) {
    throw new Error("Seeded-thermal height must be a positive integer.");
  }
  const lattice = buildControlLattice(seed);
  const perturbation = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const ny = (y + 0.5) / height;
    for (let x = 0; x < width; x += 1) {
      const nx = (x + 0.5) / width;
      const noise =
        0.5 *
        (sampleLattice(lattice, nx, ny) - sampleLattice(lattice, 1 - nx, ny));
      const envelope = 16 * nx * (1 - nx) * ny * (1 - ny);
      perturbation[y * width + x] = amplitude * envelope * noise;
    }
  }
  return perturbation;
};

/** Full initial temperature field (T0 base plus optional perturbation). */
export const createSeededThermalTemperature = (
  width: number,
  height: number,
  initialTemperature: number,
  config: SeededThermalConfig,
): Float32Array => {
  validateSeededThermalConfig(config, initialTemperature);
  if (config.mode === "off") {
    const field = new Float32Array(width * height);
    field.fill(initialTemperature);
    return field;
  }
  const perturbation = createSeededThermalPerturbation(
    width,
    height,
    config.amplitude,
    config.seed,
  );
  const field = new Float32Array(width * height);
  for (let index = 0; index < field.length; index += 1) {
    field[index] = initialTemperature + (perturbation[index] ?? 0);
  }
  return field;
};
