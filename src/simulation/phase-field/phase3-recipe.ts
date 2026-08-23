import {
  DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS,
  isTemperatureTransportScheme,
  validateTemperatureTransportSettings,
  type TemperatureTransportScheme,
  type TemperatureTransportSettings,
} from "../thermal/temperature-substeps";
import type { BottomWettingModel } from "./bottom-wetting-boundary";
import { isBottomWettingModel } from "./bottom-wetting-boundary";
import {
  DEFAULT_WAX_MASS_PROJECTION_INTERVAL,
  validateWaxMassProjectionInterval,
  type WaxMassProjectionInterval,
} from "./wax-mass-projection";
import {
  LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
  validatePhase3QualityTier,
  validateVeryLowPreset,
  type Phase3QualityTier,
  type VeryLowPreset,
} from "./quality-tier";

export interface Phase3RecipeV4 {
  version: 4;
  bottomWettingModel: BottomWettingModel;
  thermalCflDiagnosticsEnabled: boolean;
  thermalCflTarget: number;
  temperatureSubstepsMode: "auto" | "manual";
  manualTemperatureSubsteps: 1 | 2 | 4 | 8 | 16 | 32 | 64;
}
export interface Phase3RecipeV5 extends Omit<Phase3RecipeV4, "version"> {
  version: 5;
  waxMassProjectionInterval: WaxMassProjectionInterval;
}
export interface Phase3RecipeV6 extends Omit<Phase3RecipeV5, "version"> {
  version: 6;
}
export interface Phase3RecipeV7 extends Omit<Phase3RecipeV6, "version"> {
  version: 7;
}
export interface Phase3RecipeV8 extends Omit<Phase3RecipeV7, "version"> {
  version: 8;
  temperatureTransportScheme: TemperatureTransportScheme;
}
export interface Phase3RecipeV9 extends Omit<Phase3RecipeV8, "version"> {
  version: 9;
  /** Quality tier. Older recipes always migrate to canonical Low. */
  qualityTier: Phase3QualityTier;
  /** Very Low preset; `null` when the tier is Low. */
  veryLowPreset: VeryLowPreset | null;
  /** Very Low interface-width override in cells; `null` on Low. */
  veryLowInterfaceWidthCells: number | null;
  /** Assisted bottom-film pinned core cells. */
  bottomFilmPinnedCoreCells: number;
  /** Assisted bottom-film transition cells; `null` means "equal to the interface width". */
  bottomFilmTransitionCells: number | null;
}
export type Phase3Recipe = Phase3RecipeV9;

export const DEFAULT_PHASE3_RECIPE: Phase3Recipe = {
  version: 9,
  bottomWettingModel: "legacy-projection-bottom-film",
  thermalCflDiagnosticsEnabled:
    DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.diagnosticsEnabled,
  thermalCflTarget: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.cflTarget,
  temperatureSubstepsMode: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.substepsMode,
  manualTemperatureSubsteps:
    DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.manualSubsteps,
  temperatureTransportScheme: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.scheme,
  waxMassProjectionInterval: DEFAULT_WAX_MASS_PROJECTION_INTERVAL,
  // The versioned recipe default remains canonical Low; Very Low is the app's
  // provisional playability default, not the recipe migration target.
  qualityTier: "low",
  veryLowPreset: null,
  veryLowInterfaceWidthCells: null,
  bottomFilmPinnedCoreCells: LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
  bottomFilmTransitionCells: null,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
function validateBottomWettingModel(
  value: unknown,
): asserts value is BottomWettingModel {
  if (!isBottomWettingModel(value)) {
    throw new Error("Unsupported Phase 3 bottom wetting model.");
  }
}
function validatePinnedCoreCells(value: unknown): asserts value is number {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value <= 0 ||
    value > 64
  ) {
    throw new Error(
      "Bottom-film pinned core cells must be an integer in 1..64.",
    );
  }
}
function validateTransitionCells(
  value: unknown,
): asserts value is number | null {
  if (value === null) return;
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value <= 0 ||
    value > 256
  ) {
    throw new Error(
      "Bottom-film transition cells must be a positive integer or null.",
    );
  }
}
const recipeFromSettings = (
  settings: Readonly<TemperatureTransportSettings>,
  bottomWettingModel: BottomWettingModel = "legacy",
  waxMassProjectionInterval: WaxMassProjectionInterval = DEFAULT_WAX_MASS_PROJECTION_INTERVAL,
  qualityTier: Phase3QualityTier = "low",
  veryLowPreset: VeryLowPreset | null = null,
  veryLowInterfaceWidthCells: number | null = null,
  bottomFilmPinnedCoreCells: number = LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
  bottomFilmTransitionCells: number | null = null,
): Phase3Recipe => ({
  version: 9,
  bottomWettingModel,
  thermalCflDiagnosticsEnabled: settings.diagnosticsEnabled,
  thermalCflTarget: settings.cflTarget,
  temperatureSubstepsMode: settings.substepsMode,
  manualTemperatureSubsteps: settings.manualSubsteps,
  temperatureTransportScheme: settings.scheme,
  waxMassProjectionInterval,
  qualityTier,
  veryLowPreset,
  veryLowInterfaceWidthCells,
  bottomFilmPinnedCoreCells,
  bottomFilmTransitionCells,
});

export const decodePhase3Recipe = (encoded: string): Phase3Recipe => {
  const parsed: unknown = JSON.parse(encoded);
  if (!isRecord(parsed)) throw new Error("Phase 3 recipe must be an object.");
  if (parsed.version === 1) return { ...DEFAULT_PHASE3_RECIPE };
  if (parsed.version === 2) {
    const legacy = {
      diagnosticsEnabled: parsed.temperatureAdvectionCflGuardEnabled,
      cflTarget: parsed.temperatureAdvectionCflTarget,
      substepsMode: "auto",
      manualSubsteps: 1,
      scheme: "upwind",
    } as TemperatureTransportSettings;
    validateTemperatureTransportSettings(legacy);
    return recipeFromSettings(legacy);
  }
  if (
    parsed.version !== 3 &&
    parsed.version !== 4 &&
    parsed.version !== 5 &&
    parsed.version !== 6 &&
    parsed.version !== 7 &&
    parsed.version !== 8 &&
    parsed.version !== 9
  )
    throw new Error("Unsupported Phase 3 recipe version.");
  if (
    (parsed.version === 8 || parsed.version === 9) &&
    !isTemperatureTransportScheme(parsed.temperatureTransportScheme)
  ) {
    throw new Error("Unsupported temperature transport scheme.");
  }
  const settings = {
    diagnosticsEnabled: parsed.thermalCflDiagnosticsEnabled,
    cflTarget: parsed.thermalCflTarget,
    substepsMode: parsed.temperatureSubstepsMode,
    manualSubsteps: parsed.manualTemperatureSubsteps,
    scheme:
      parsed.version === 8 || parsed.version === 9
        ? parsed.temperatureTransportScheme
        : "upwind",
  } as TemperatureTransportSettings;
  validateTemperatureTransportSettings(settings);
  const bottomWettingModel =
    parsed.version === 3 ? "legacy" : parsed.bottomWettingModel;
  validateBottomWettingModel(bottomWettingModel);
  const waxMassProjectionInterval =
    parsed.version === 5 ||
    parsed.version === 6 ||
    parsed.version === 7 ||
    parsed.version === 8 ||
    parsed.version === 9
      ? parsed.waxMassProjectionInterval
      : DEFAULT_WAX_MASS_PROJECTION_INTERVAL;
  validateWaxMassProjectionInterval(waxMassProjectionInterval);

  // Versions before 9 predate quality tiers: they always migrate to canonical
  // Low so existing playable recipes never silently acquire an experimental
  // Very Low preset or geometry.
  if (parsed.version !== 9) {
    return recipeFromSettings(
      settings,
      bottomWettingModel,
      waxMassProjectionInterval,
    );
  }

  const qualityTier = parsed.qualityTier;
  validatePhase3QualityTier(qualityTier);
  const veryLowPreset = parsed.veryLowPreset;
  if (qualityTier === "very-low") {
    validateVeryLowPreset(veryLowPreset);
  } else if (veryLowPreset !== null) {
    throw new Error("Low tier must not carry a Very Low preset.");
  }
  const veryLowInterfaceWidthCells = parsed.veryLowInterfaceWidthCells;
  if (qualityTier === "very-low") {
    if (
      typeof veryLowInterfaceWidthCells !== "number" ||
      !Number.isInteger(veryLowInterfaceWidthCells) ||
      veryLowInterfaceWidthCells <= 0 ||
      veryLowInterfaceWidthCells > 256
    ) {
      throw new Error(
        "Very Low interface-width override must be a positive integer cell count.",
      );
    }
  } else if (veryLowInterfaceWidthCells !== null) {
    throw new Error(
      "Low tier must not carry a Very Low interface-width override.",
    );
  }
  const bottomFilmPinnedCoreCells = parsed.bottomFilmPinnedCoreCells;
  validatePinnedCoreCells(bottomFilmPinnedCoreCells);
  const bottomFilmTransitionCells = parsed.bottomFilmTransitionCells;
  validateTransitionCells(bottomFilmTransitionCells);

  return recipeFromSettings(
    settings,
    bottomWettingModel,
    waxMassProjectionInterval,
    qualityTier,
    veryLowPreset,
    veryLowInterfaceWidthCells,
    bottomFilmPinnedCoreCells,
    bottomFilmTransitionCells,
  );
};

export const temperatureTransportSettingsFromRecipe = (
  recipe: Readonly<Phase3Recipe>,
): TemperatureTransportSettings => ({
  diagnosticsEnabled: recipe.thermalCflDiagnosticsEnabled,
  cflTarget: recipe.thermalCflTarget,
  substepsMode: recipe.temperatureSubstepsMode,
  manualSubsteps: recipe.manualTemperatureSubsteps,
  scheme: recipe.temperatureTransportScheme,
});

export const encodePhase3Recipe = (recipe: Readonly<Phase3Recipe>): string => {
  validateBottomWettingModel(recipe.bottomWettingModel);
  if (!isTemperatureTransportScheme(recipe.temperatureTransportScheme)) {
    throw new Error("Unsupported temperature transport scheme.");
  }
  validateTemperatureTransportSettings(
    temperatureTransportSettingsFromRecipe(recipe),
  );
  validateWaxMassProjectionInterval(recipe.waxMassProjectionInterval);
  validatePhase3QualityTier(recipe.qualityTier);
  if (recipe.qualityTier === "very-low") {
    validateVeryLowPreset(recipe.veryLowPreset);
    if (
      typeof recipe.veryLowInterfaceWidthCells !== "number" ||
      !Number.isInteger(recipe.veryLowInterfaceWidthCells) ||
      recipe.veryLowInterfaceWidthCells <= 0
    ) {
      throw new Error(
        "Very Low recipe requires a positive interface-width cell count.",
      );
    }
  } else {
    if (
      recipe.veryLowPreset !== null ||
      recipe.veryLowInterfaceWidthCells !== null
    ) {
      throw new Error("Low recipe must not carry Very Low preset fields.");
    }
  }
  validatePinnedCoreCells(recipe.bottomFilmPinnedCoreCells);
  validateTransitionCells(recipe.bottomFilmTransitionCells);
  return JSON.stringify(recipe);
};
