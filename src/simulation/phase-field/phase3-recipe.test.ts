import { describe, expect, it } from "vitest";

import {
  DEFAULT_PHASE3_RECIPE,
  decodePhase3Recipe,
  encodePhase3Recipe,
} from "./phase3-recipe";

describe("Phase 3 versioned recipe", () => {
  it("round-trips observation diagnostics, temperature substeps, and the wall-free-energy path", () => {
    const recipe = {
      version: 8 as const,
      bottomWettingModel: "wall-free-energy" as const,
      thermalCflDiagnosticsEnabled: true,
      thermalCflTarget: 0.75,
      temperatureSubstepsMode: "manual" as const,
      manualTemperatureSubsteps: 8 as const,
      temperatureTransportScheme: "upwind" as const,
      waxMassProjectionInterval: 16 as const,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the legacy-projection path", () => {
    const recipe = {
      version: 8 as const,
      bottomWettingModel: "legacy-projection" as const,
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto" as const,
      manualTemperatureSubsteps: 1 as const,
      temperatureTransportScheme: "upwind" as const,
      waxMassProjectionInterval: 8 as const,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the Assisted bottom-film path", () => {
    const recipe = {
      version: 8 as const,
      bottomWettingModel: "legacy-projection-bottom-film" as const,
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto" as const,
      manualTemperatureSubsteps: 1 as const,
      temperatureTransportScheme: "upwind" as const,
      waxMassProjectionInterval: 8 as const,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("round-trips the Semi-Lagrangian temperature transport scheme", () => {
    const recipe = {
      version: 8 as const,
      bottomWettingModel: "legacy" as const,
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto" as const,
      manualTemperatureSubsteps: 1 as const,
      temperatureTransportScheme: "semi-lagrangian" as const,
      waxMassProjectionInterval: 8 as const,
    };
    expect(decodePhase3Recipe(encodePhase3Recipe(recipe))).toEqual(recipe);
  });

  it("uses the Assisted bottom Wax film at 16 steps as the provisional default", () => {
    expect(DEFAULT_PHASE3_RECIPE.bottomWettingModel).toBe(
      "legacy-projection-bottom-film",
    );
    expect(DEFAULT_PHASE3_RECIPE.waxMassProjectionInterval).toBe(16);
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
      version: 8,
      bottomWettingModel: "legacy",
      thermalCflDiagnosticsEnabled: true,
      thermalCflTarget: 0.75,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 16,
    });
  });

  it("migrates v3 recipes to the legacy playable boundary and Upwind transport", () => {
    expect(
      decodePhase3Recipe(
        '{"version":3,"thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toEqual({
      version: 8,
      bottomWettingModel: "legacy",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 16,
    });
  });

  it("migrates v4 recipes to the default 16-step projection interval", () => {
    expect(
      decodePhase3Recipe(
        '{"version":4,"bottomWettingModel":"wall-free-energy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1}',
      ),
    ).toEqual({
      version: 8,
      bottomWettingModel: "wall-free-energy",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 16,
    });
  });

  it("migrates v5 recipes without changing the boundary or interval", () => {
    expect(
      decodePhase3Recipe(
        '{"version":5,"bottomWettingModel":"wall-free-energy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"waxMassProjectionInterval":16}',
      ),
    ).toEqual({
      version: 8,
      bottomWettingModel: "wall-free-energy",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "auto",
      manualTemperatureSubsteps: 1,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 16,
    });
  });

  it("migrates v7 recipes to Upwind transport without changing other fields", () => {
    expect(
      decodePhase3Recipe(
        '{"version":7,"bottomWettingModel":"legacy-projection-bottom-film","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"manual","manualTemperatureSubsteps":4,"waxMassProjectionInterval":8}',
      ),
    ).toEqual({
      version: 8,
      bottomWettingModel: "legacy-projection-bottom-film",
      thermalCflDiagnosticsEnabled: false,
      thermalCflTarget: 0.9,
      temperatureSubstepsMode: "manual",
      manualTemperatureSubsteps: 4,
      temperatureTransportScheme: "upwind",
      waxMassProjectionInterval: 8,
    });
  });

  it("rejects an invalid transport scheme in a v8 recipe", () => {
    expect(() =>
      decodePhase3Recipe(
        '{"version":8,"bottomWettingModel":"legacy","thermalCflDiagnosticsEnabled":false,"thermalCflTarget":0.9,"temperatureSubstepsMode":"auto","manualTemperatureSubsteps":1,"temperatureTransportScheme":"flux-limited","waxMassProjectionInterval":8}',
      ),
    ).toThrow();
    expect(() =>
      encodePhase3Recipe({
        ...DEFAULT_PHASE3_RECIPE,
        temperatureTransportScheme: "flux-limited" as never,
      }),
    ).toThrow();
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
