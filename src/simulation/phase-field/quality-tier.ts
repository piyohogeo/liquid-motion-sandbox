import type { RetimingBaseParameters } from "./parameter-retiming";

/**
 * Phase 3 quality tiers and Very Low presets.
 *
 * Low 256×512 is the canonical, formal Phase 3 acceptance target. Very Low
 * 128×256 is the provisional default tier for quick visual checks and short
 * performance evaluation; it is not a substitute for Low as the acceptance
 * target, not a claim of physical similarity, and not formal mobile support.
 */
export type Phase3QualityTier = "low" | "very-low";

export type VeryLowPreset = "playable-preview" | "similarity-probe";

export const PHASE3_QUALITY_TIER_OPTIONS: readonly Phase3QualityTier[] = [
  "low",
  "very-low",
];

export const VERY_LOW_PRESET_OPTIONS: readonly VeryLowPreset[] = [
  "playable-preview",
  "similarity-probe",
];

/** Provisional default quality tier. */
export const DEFAULT_PHASE3_QUALITY_TIER: Phase3QualityTier = "very-low";
/** Provisional default Very Low preset. */
export const DEFAULT_VERY_LOW_PRESET: VeryLowPreset = "similarity-probe";

/** Spatial ratio from Low to Very Low: 128 / 256. */
export const VERY_LOW_SPATIAL_RATIO = 0.5;

export interface Phase3TierGrid {
  width: number;
  height: number;
}

export const PHASE3_QUALITY_TIER_GRIDS: Record<
  Phase3QualityTier,
  Phase3TierGrid
> = {
  low: { width: 256, height: 512 },
  "very-low": { width: 128, height: 256 },
};

/** Low's normalized diffuse-interface width (6 cells at 512 height). */
export const LOW_INTERFACE_WIDTH_FRACTION = 6 / 512;

/** Low's Assisted bottom-film pinned Wax core, in cells. */
export const LOW_BOTTOM_FILM_PINNED_CORE_CELLS = 2;

/** Very Low Assisted bottom-film pinned Wax core, in cells. */
export const VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS = 1;

/**
 * Single rounding rule for cell counts derived from domain fractions. Cell
 * counts are rounded to the nearest integer with a floor of one.
 */
export const roundCellCount = (fraction: number, extent: number): number => {
  if (!Number.isFinite(fraction) || !Number.isInteger(extent) || extent <= 0) {
    throw new Error(
      "Cell-count rounding requires a finite fraction and a positive integer extent.",
    );
  }
  return Math.max(1, Math.round(fraction * extent));
};

/**
 * Very Low preset geometry. The diffuse-interface width fraction is applied to
 * the Very Low domain height (256); interfaceWidthCells and transitionCells are
 * the rounded cell counts used by the solver and the diagnostics report.
 *
 * - Low-like keeps Low's normalized interface width, which yields 3
 *   cells at 128×256, a 1-cell pinned core, and a 3-cell film transition.
 * - Stable prioritizes coarse-grid stability and overrides the
 *   interface width to 5 cells with a 5-cell film transition. This changes the
 *   normalized interface width and therefore deliberately breaks similarity
 *   with Low.
 */
export interface VeryLowPresetGeometry {
  interfaceWidthFraction: number;
  interfaceWidthCells: number;
  pinnedCoreCells: number;
  transitionCells: number;
}

export const VERY_LOW_INTERFACE_HEIGHT = 256;

export const VERY_LOW_PRESET_GEOMETRY: Record<
  VeryLowPreset,
  VeryLowPresetGeometry
> = {
  "similarity-probe": {
    interfaceWidthFraction: LOW_INTERFACE_WIDTH_FRACTION,
    interfaceWidthCells: roundCellCount(LOW_INTERFACE_WIDTH_FRACTION, 256),
    pinnedCoreCells: VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
    transitionCells: roundCellCount(LOW_INTERFACE_WIDTH_FRACTION, 256),
  },
  "playable-preview": {
    interfaceWidthFraction: 5 / 256,
    interfaceWidthCells: 5,
    pinnedCoreCells: VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
    transitionCells: 5,
  },
};

export const veryLowPresetGeometry = (
  preset: VeryLowPreset,
): VeryLowPresetGeometry => VERY_LOW_PRESET_GEOMETRY[preset];

/** Human-facing display label for a Very Low preset. */
export const veryLowPresetLabel = (preset: VeryLowPreset): string =>
  preset === "similarity-probe" ? "Low-like" : "Stable";

export const isPhase3QualityTier = (
  value: unknown,
): value is Phase3QualityTier => value === "low" || value === "very-low";

export const isVeryLowPreset = (value: unknown): value is VeryLowPreset =>
  value === "playable-preview" || value === "similarity-probe";

export function validatePhase3QualityTier(
  value: unknown,
): asserts value is Phase3QualityTier {
  if (!isPhase3QualityTier(value)) {
    throw new Error("Unsupported Phase 3 quality tier.");
  }
}

export function validateVeryLowPreset(
  value: unknown,
): asserts value is VeryLowPreset {
  if (!isVeryLowPreset(value)) {
    throw new Error("Unsupported Very Low preset.");
  }
}

/**
 * Very Low derived coefficients. These are the first-order similarity mapping
 * from Low's immutable base parameters at the same fixed timestep, using the
 * spatial ratio `r = 0.5`:
 *
 *   tau'   = 0.5 + r^2 (tau - 0.5)
 *   alpha' = r^2 alpha
 *   M'     = r^2 M
 *   B'     = r B
 *   sigma' = r^3 sigma
 *
 * The `sigma' = r^3` choice is an experimental first candidate for the current
 * discretization and is not claimed to be physically validated. Heater and
 * cooling response times are not transformed by Very Low (they belong to the
 * separate parameter-retiming stage).
 */
export interface VeryLowDerivedParameters {
  carrierRelaxationTime: number;
  waxRelaxationTime: number;
  carrierThermalDiffusivity: number;
  waxThermalDiffusivity: number;
  mobility: number;
  buoyancyStrength: number;
  surfaceTension: number;
}

export const deriveVeryLowSimilarityParameters = (
  base: Readonly<RetimingBaseParameters>,
  ratio: number = VERY_LOW_SPATIAL_RATIO,
): VeryLowDerivedParameters => {
  if (!Number.isFinite(ratio) || ratio <= 0) {
    throw new Error("Very Low spatial ratio must be finite and positive.");
  }
  const ratioSquared = ratio * ratio;
  return {
    carrierRelaxationTime:
      0.5 + ratioSquared * (base.carrierRelaxationTime - 0.5),
    waxRelaxationTime: 0.5 + ratioSquared * (base.waxRelaxationTime - 0.5),
    carrierThermalDiffusivity: ratioSquared * base.carrierThermalDiffusivity,
    waxThermalDiffusivity: ratioSquared * base.waxThermalDiffusivity,
    mobility: ratioSquared * base.mobility,
    buoyancyStrength: ratio * base.buoyancyStrength,
    surfaceTension: ratio * ratio * ratio * base.surfaceTension,
  };
};
