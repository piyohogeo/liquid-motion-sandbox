import {
  DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS,
  validateTemperatureTransportSettings,
  type TemperatureTransportSettings,
} from "../thermal/temperature-substeps";

export interface Phase3RecipeV3 {
  version: 3;
  thermalCflDiagnosticsEnabled: boolean;
  thermalCflTarget: number;
  temperatureSubstepsMode: "auto" | "manual";
  manualTemperatureSubsteps: 1 | 2 | 4 | 8 | 16 | 32 | 64;
}
export type Phase3Recipe = Phase3RecipeV3;

export const DEFAULT_PHASE3_RECIPE: Phase3Recipe = {
  version: 3,
  thermalCflDiagnosticsEnabled:
    DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.diagnosticsEnabled,
  thermalCflTarget: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.cflTarget,
  temperatureSubstepsMode: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.substepsMode,
  manualTemperatureSubsteps:
    DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS.manualSubsteps,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const recipeFromSettings = (
  settings: Readonly<TemperatureTransportSettings>,
): Phase3Recipe => ({
  version: 3,
  thermalCflDiagnosticsEnabled: settings.diagnosticsEnabled,
  thermalCflTarget: settings.cflTarget,
  temperatureSubstepsMode: settings.substepsMode,
  manualTemperatureSubsteps: settings.manualSubsteps,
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
    } as TemperatureTransportSettings;
    validateTemperatureTransportSettings(legacy);
    return recipeFromSettings(legacy);
  }
  if (parsed.version !== 3)
    throw new Error("Unsupported Phase 3 recipe version.");
  const settings = {
    diagnosticsEnabled: parsed.thermalCflDiagnosticsEnabled,
    cflTarget: parsed.thermalCflTarget,
    substepsMode: parsed.temperatureSubstepsMode,
    manualSubsteps: parsed.manualTemperatureSubsteps,
  } as TemperatureTransportSettings;
  validateTemperatureTransportSettings(settings);
  return recipeFromSettings(settings);
};

export const temperatureTransportSettingsFromRecipe = (
  recipe: Readonly<Phase3Recipe>,
): TemperatureTransportSettings => ({
  diagnosticsEnabled: recipe.thermalCflDiagnosticsEnabled,
  cflTarget: recipe.thermalCflTarget,
  substepsMode: recipe.temperatureSubstepsMode,
  manualSubsteps: recipe.manualTemperatureSubsteps,
});

export const encodePhase3Recipe = (recipe: Readonly<Phase3Recipe>): string => {
  validateTemperatureTransportSettings(
    temperatureTransportSettingsFromRecipe(recipe),
  );
  return JSON.stringify(recipe);
};
