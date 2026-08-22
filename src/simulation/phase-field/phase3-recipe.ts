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
export type Phase3Recipe = Phase3RecipeV8;

export const DEFAULT_PHASE3_RECIPE: Phase3Recipe = {
  version: 8,
  bottomWettingModel: "legacy-projection-bottom-film",
  thermalCflDiagnosticsEnabled:
    DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.diagnosticsEnabled,
  thermalCflTarget: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.cflTarget,
  temperatureSubstepsMode: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.substepsMode,
  manualTemperatureSubsteps:
    DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.manualSubsteps,
  temperatureTransportScheme: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.scheme,
  waxMassProjectionInterval: DEFAULT_WAX_MASS_PROJECTION_INTERVAL,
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
const recipeFromSettings = (
  settings: Readonly<TemperatureTransportSettings>,
  bottomWettingModel: BottomWettingModel = "legacy",
  waxMassProjectionInterval: WaxMassProjectionInterval = DEFAULT_WAX_MASS_PROJECTION_INTERVAL,
): Phase3Recipe => ({
  version: 8,
  bottomWettingModel,
  thermalCflDiagnosticsEnabled: settings.diagnosticsEnabled,
  thermalCflTarget: settings.cflTarget,
  temperatureSubstepsMode: settings.substepsMode,
  manualTemperatureSubsteps: settings.manualSubsteps,
  temperatureTransportScheme: settings.scheme,
  waxMassProjectionInterval,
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
    parsed.version !== 8
  )
    throw new Error("Unsupported Phase 3 recipe version.");
  if (
    parsed.version === 8 &&
    !isTemperatureTransportScheme(parsed.temperatureTransportScheme)
  ) {
    throw new Error("Unsupported temperature transport scheme.");
  }
  const settings = {
    diagnosticsEnabled: parsed.thermalCflDiagnosticsEnabled,
    cflTarget: parsed.thermalCflTarget,
    substepsMode: parsed.temperatureSubstepsMode,
    manualSubsteps: parsed.manualTemperatureSubsteps,
    scheme: parsed.version === 8 ? parsed.temperatureTransportScheme : "upwind",
  } as TemperatureTransportSettings;
  validateTemperatureTransportSettings(settings);
  const bottomWettingModel =
    parsed.version === 3 ? "legacy" : parsed.bottomWettingModel;
  validateBottomWettingModel(bottomWettingModel);
  const waxMassProjectionInterval =
    parsed.version === 5 ||
    parsed.version === 6 ||
    parsed.version === 7 ||
    parsed.version === 8
      ? parsed.waxMassProjectionInterval
      : DEFAULT_WAX_MASS_PROJECTION_INTERVAL;
  validateWaxMassProjectionInterval(waxMassProjectionInterval);
  return recipeFromSettings(
    settings,
    bottomWettingModel,
    waxMassProjectionInterval,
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
  return JSON.stringify(recipe);
};
