import { describe, expect, it } from "vitest";

import {
  DEFAULT_PHASE3_RECIPE,
  decodePhase3Recipe,
  encodePhase3Recipe,
} from "./phase3-recipe";

describe("Phase 3 versioned recipe", () => {
  it("round-trips observation diagnostics, temperature substeps, and the wall-free-energy path", () => {
    const recipe = {
      version: 7 as const,
      bottomWettingModel: "wall-free-energy" as const,
      thermalCflDiagnosticsEnabled: true,
      thermalCflTarget: 0.75,
      temperatureSubstepsMode: "manual" as const,
      manualTemperatureSubsteps: 8 as const,
      waxMassProjectionInterval: 16 as const,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the legacy-projection path", () => {
    const recipe = {
      version: 7 as const,
      bottomWettingModel: "legacy-projection" as const,
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto" as const,
      manualTemperatureSubsteps: 1 as const,
      waxMassProjectionInterval: 8 as const,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the Assisted bottom-film path", () => {
    const recipe = {
      version: 7 as const,
      bottomWettingModel: "legacy-projection-bottom-film" as const,
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto" as const,
      manualTemperatureSubsteps: 1 as const,
      waxMassProjectionInterval: 8 as const,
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
      version: 7,
      bottomWettingModel: "legacy",
      thermalCflDiagnosticsEnabled: true,
      thermalCflTarget: 0.75,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      waxMassProjectionInterval: 8,
    });
  });

  it("migrates v3 recipes to the legacy playable boundary", () => {
    expect(
      decodePhase3Recipe(
        '{"version":3,"thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toEqual(DEFAULT_PHASE3_RECIPE);
  });

  it("migrates v4 recipes to the default 8-step projection interval", () => {
    expect(
      decodePhase3Recipe(
        '{"version":4,"bottomWettingModel":"wall-free-energy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toEqual({
      version: 7,
      bottomWettingModel: "wall-free-energy",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      waxMassProjectionInterval: 8,
    });
  });

  it("migrates v5 recipes without changing the boundary or interval", () => {
    expect(
      decodePhase3Recipe(
        '{"version":5,"bottomWettingModel":"wall-free-energy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"waxMassProjectionInterval":16}',
      ),
    ).toEqual({
      version: 7,
      bottomWettingModel: "wall-free-energy",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      waxMassProjectionInterval: 16,
    });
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
        '{"version":6,"bottomWettingModel":"adhesion","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"waxMassProjectionInterval":8}',
      ),
    ).toThrow("bottom wetting model");
    expect(() =>
      encodePhase3Recipe({
        ...DEFAULT_PHASE3_RECIPE,
        bottomWettingModel: "adhesion" as never,
      }),
    ).toThrow("bottom wetting model");
    expect(() =>
      decodePhase3Recipe(
        '{"version":6,"bottomWettingModel":"legacy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"waxMassProjectionInterval":4}',
      ),
    ).toThrow("projection interval");
  });
});
