import { describe, expect, it } from "vitest";

import {
  DEFAULT_PHASE3_RECIPE,
  decodePhase3Recipe,
  encodePhase3Recipe,
} from "./phase3-recipe";

describe("Phase 3 versioned recipe", () => {
  it("round-trips observation diagnostics and temperature substeps", () => {
    const recipe = {
      version: 4 as const,
      bottomWettingModel: "wall-free-energy" as const,
      thermalCflDiagnosticsEnabled: true,
      thermalCflTarget: 0.75,
      temperatureSubstepsMode: "manual" as const,
      manualTemperatureSubsteps: 8 as const,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("migrates the old recipe to guard OFF and the default target", () => {
    expect(decodePhase3Recipe('{"version":1}')).toEqual(DEFAULT_PHASE3_RECIPE);
  });

  it("migrates v2 guard ON to observation-only diagnostics and Auto substeps", () => {
    expect(
      decodePhase3Recipe(
        '{"version":2,"temperatureAdvectionCflGuardEnabled":true,"temperatureAdvectionCflTarget":0.75}',
      ),
    ).toEqual({
      version: 4,
      bottomWettingModel: "legacy",
      thermalCflDiagnosticsEnabled: true,
      thermalCflTarget: 0.75,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
    });
  });

  it("migrates v3 recipes to the legacy playable boundary", () => {
    expect(
      decodePhase3Recipe(
        '{"version":3,"thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toEqual(DEFAULT_PHASE3_RECIPE);
  });

  it("rejects an invalid new recipe atomically", () => {
    expect(() =>
      decodePhase3Recipe(
        '{"version":3,"thermalCflDiagnosticsEnabled":true,"thermalCflTarget":1.1,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toThrow();
    expect(() =>
      decodePhase3Recipe(
        '{"version":3,"thermalCflDiagnosticsEnabled":"yes","thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toThrow();
    expect(() =>
      decodePhase3Recipe(
        '{"version":4,"bottomWettingModel":"adhesion","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toThrow("bottom wetting model");
    expect(() =>
      encodePhase3Recipe({
        ...DEFAULT_PHASE3_RECIPE,
        bottomWettingModel: "adhesion" as never,
      }),
    ).toThrow("bottom wetting model");
  });
});
