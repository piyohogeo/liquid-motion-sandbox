import { describe, expect, it } from "vitest";

import {
  DEFAULT_PHASE3_RECIPE,
  decodePhase3Recipe,
  encodePhase3Recipe,
  type Phase3Recipe,
} from "./phase3-recipe";

const veryLowProbeRecipe: Phase3Recipe = {
  version: 9,
  bottomWettingModel: "legacy-projection-bottom-film",
  thermalCflDiagnosticsEnabled: false,
  thermalCflTarget: 0.9,
  temperatureSubstepsMode: "auto",
  manualTemperatureSubsteps: 1,
  temperatureTransportScheme: "upwind",
  waxMassProjectionInterval: 16,
  qualityTier: "very-low",
  veryLowPreset: "similarity-probe",
  veryLowInterfaceWidthCells: 3,
  bottomFilmPinnedCoreCells: 1,
  bottomFilmTransitionCells: 3,
};

const veryLowPreviewRecipe: Phase3Recipe = {
  ...veryLowProbeRecipe,
  veryLowPreset: "playable-preview",
  veryLowInterfaceWidthCells: 5,
  bottomFilmTransitionCells: 5,
};

describe("Phase 3 versioned recipe", () => {
  it("round-trips the wall-free-energy path on canonical Low", () => {
    const recipe: Phase3Recipe = {
      version: 9,
      bottomWettingModel: "wall-free-energy",
      thermalCflDiagnosticsEnabled: true,
      thermalCflTarget: 0.75,
      temperatureSubstepsMode: "manual",
      manualTemperatureSubsteps: 8,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 16,
      qualityTier: "low",
      veryLowPreset: null,
      veryLowInterfaceWidthCells: null,
      bottomFilmPinnedCoreCells: 2,
      bottomFilmTransitionCells: null,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the legacy-projection path", () => {
    const recipe: Phase3Recipe = {
      version: 9,
      bottomWettingModel: "legacy-projection",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 8,
      qualityTier: "low",
      veryLowPreset: null,
      veryLowInterfaceWidthCells: null,
      bottomFilmPinnedCoreCells: 2,
      bottomFilmTransitionCells: null,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the Assisted bottom-film path on canonical Low", () => {
    const recipe: Phase3Recipe = {
      version: 9,
      bottomWettingModel: "legacy-projection-bottom-film",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 8,
      qualityTier: "low",
      veryLowPreset: null,
      veryLowInterfaceWidthCells: null,
      bottomFilmPinnedCoreCells: 2,
      bottomFilmTransitionCells: null,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the Semi-Lagrangian temperature transport scheme", () => {
    const recipe: Phase3Recipe = {
      version: 9,
      bottomWettingModel: "legacy",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      temperatureTransportScheme: "semi-lagrangian",
      waxMassProjectionInterval: 8,
      qualityTier: "low",
      veryLowPreset: null,
      veryLowInterfaceWidthCells: null,
      bottomFilmPinnedCoreCells: 2,
      bottomFilmTransitionCells: null,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the Very Low Similarity probe preset", () => {
    expect(decodePhase3Recipe(encodePhase3Recipe(veryLowProbeRecipe))).toEqual(
      veryLowProbeRecipe,
    );
  });

  it("round-trips the Very Low Playable preview preset", () => {
    expect(
      decodePhase3Recipe(encodePhase3Recipe(veryLowPreviewRecipe)),
    ).toEqual(veryLowPreviewRecipe);
  });

  it("keeps the canonical default on Low with the Assisted bottom Wax film at 16 steps", () => {
    expect(DEFAULT_PHASE3_RECIPE.bottomWettingModel).toBe(
      "legacy-projection-bottom-film",
    );
    expect(DEFAULT_PHASE3_RECIPE.waxMassProjectionInterval).toBe(16);
    expect(DEFAULT_PHASE3_RECIPE.qualityTier).toBe("low");
    expect(DEFAULT_PHASE3_RECIPE.veryLowPreset).toBeNull();
    expect(DEFAULT_PHASE3_RECIPE.bottomFilmPinnedCoreCells).toBe(2);
  });

  it("migrates the v1 recipe to canonical Low", () => {
    expect(decodePhase3Recipe('{"version":1}')).toEqual(DEFAULT_PHASE3_RECIPE);
  });

  it("migrates v8 recipes to canonical Low without acquiring a Very Low preset", () => {
    const decoded = decodePhase3Recipe(
      '{"version":8,"bottomWettingModel":"legacy-projection-bottom-film","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"manual","manualTemperatureSubsteps":4,"temperatureTransportScheme":"upwind","waxMassProjectionInterval":8}',
    );
    expect(decoded).toEqual({
      version: 9,
      bottomWettingModel: "legacy-projection-bottom-film",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "manual",
      manualTemperatureSubsteps: 4,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 8,
      qualityTier: "low",
      veryLowPreset: null,
      veryLowInterfaceWidthCells: null,
      bottomFilmPinnedCoreCells: 2,
      bottomFilmTransitionCells: null,
    });
  });

  it("rejects an invalid transport scheme in a v9 recipe", () => {
    expect(() =>
      decodePhase3Recipe(
        '{"version":9,"bottomWettingModel":"legacy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"temperatureTransportScheme":"flux-limited","waxMassProjectionInterval":8,"qualityTier":"low","veryLowPreset":null,"veryLowInterfaceWidthCells":null,"bottomFilmPinnedCoreCells":2,"bottomFilmTransitionCells":null}',
      ),
    ).toThrow();
  });

  it("rejects an unsupported quality tier", () => {
    expect(() =>
      decodePhase3Recipe(
        '{"version":9,"bottomWettingModel":"legacy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"temperatureTransportScheme":"upwind","waxMassProjectionInterval":8,"qualityTier":"ultra","veryLowPreset":null,"veryLowInterfaceWidthCells":null,"bottomFilmPinnedCoreCells":2,"bottomFilmTransitionCells":null}',
      ),
    ).toThrow("quality tier");
  });

  it("rejects a Low recipe that carries Very Low preset fields", () => {
    expect(() =>
      decodePhase3Recipe(
        JSON.stringify({ ...veryLowProbeRecipe, qualityTier: "low" }),
      ),
    ).toThrow("Low tier");
  });

  it("rejects a Very Low recipe with a missing preset", () => {
    expect(() =>
      decodePhase3Recipe(
        JSON.stringify({ ...veryLowProbeRecipe, veryLowPreset: null }),
      ),
    ).toThrow();
  });

  it("rejects an invalid pinned core cell count", () => {
    expect(() =>
      decodePhase3Recipe(
        JSON.stringify({ ...veryLowProbeRecipe, bottomFilmPinnedCoreCells: 0 }),
      ),
    ).toThrow("pinned core");
  });

  it("rejects invalid new recipes atomically", () => {
    expect(() =>
      decodePhase3Recipe(
        '{"version":3,"thermalCflDiagnosticsEnabled":true,"thermalCflTarget":1.1,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toThrow();
    expect(() =>
      decodePhase3Recipe(
        '{"version":6,"bottomWettingModel":"adhesion","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"waxMassProjectionInterval":8}',
      ),
    ).toThrow("bottom wetting model");
    expect(() =>
      decodePhase3Recipe(
        '{"version":6,"bottomWettingModel":"legacy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"waxMassProjectionInterval":4}',
      ),
    ).toThrow("projection interval");
  });
});
