import { describe, expect, it } from "vitest";

import type { RetimingBaseParameters } from "./parameter-retiming";
import {
  DEFAULT_PHASE3_QUALITY_TIER,
  DEFAULT_VERY_LOW_PRESET,
  LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
  LOW_INTERFACE_WIDTH_FRACTION,
  PHASE3_QUALITY_TIER_GRIDS,
  VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
  VERY_LOW_PRESET_GEOMETRY,
  VERY_LOW_SPATIAL_RATIO,
  deriveVeryLowSimilarityParameters,
  roundCellCount,
  validatePhase3QualityTier,
  validateVeryLowPreset,
  veryLowPresetGeometry,
} from "./quality-tier";

const lowBase: RetimingBaseParameters = {
  carrierRelaxationTime: 1,
  waxRelaxationTime: 1.5,
  carrierThermalDiffusivity: 0.02,
  waxThermalDiffusivity: 0.1,
  buoyancyStrength: 0.0015,
  surfaceTension: 0.02,
  mobility: 0.1,
  heaterResponseTime: 0,
  coolingResponseTime: 0,
};

describe("Phase 3 quality tiers", () => {
  it("defines Low 256×512 as canonical and Very Low 128×256 as the provisional default", () => {
    expect(PHASE3_QUALITY_TIER_GRIDS.low).toEqual({ width: 256, height: 512 });
    expect(PHASE3_QUALITY_TIER_GRIDS["very-low"]).toEqual({
      width: 128,
      height: 256,
    });
    expect(DEFAULT_PHASE3_QUALITY_TIER).toBe("very-low");
    expect(DEFAULT_VERY_LOW_PRESET).toBe("similarity-probe");
    expect(VERY_LOW_SPATIAL_RATIO).toBe(0.5);
  });

  it("derives the documented Very Low similarity coefficients", () => {
    const derived = deriveVeryLowSimilarityParameters(lowBase);
    expect(derived.carrierRelaxationTime).toBeCloseTo(0.625, 12);
    expect(derived.waxRelaxationTime).toBeCloseTo(0.75, 12);
    expect(derived.carrierThermalDiffusivity).toBeCloseTo(0.005, 12);
    expect(derived.waxThermalDiffusivity).toBeCloseTo(0.025, 12);
    expect(derived.buoyancyStrength).toBeCloseTo(7.5e-4, 12);
    expect(derived.surfaceTension).toBeCloseTo(2.5e-3, 12);
    expect(derived.mobility).toBeCloseTo(0.025, 12);
  });

  it("uses the r^2 / r / r^3 scalings in the similarity mapping", () => {
    const r = 0.5;
    const derived = deriveVeryLowSimilarityParameters(lowBase, r);
    expect(derived.carrierRelaxationTime).toBeCloseTo(
      0.5 + r * r * (lowBase.carrierRelaxationTime - 0.5),
      12,
    );
    expect(derived.carrierThermalDiffusivity).toBeCloseTo(
      r * r * lowBase.carrierThermalDiffusivity,
      12,
    );
    expect(derived.mobility).toBeCloseTo(r * r * lowBase.mobility, 12);
    expect(derived.buoyancyStrength).toBeCloseTo(
      r * lowBase.buoyancyStrength,
      12,
    );
    expect(derived.surfaceTension).toBeCloseTo(
      r * r * r * lowBase.surfaceTension,
      12,
    );
  });

  it("does not accumulate the preset transformation when derived twice", () => {
    const once = deriveVeryLowSimilarityParameters(lowBase);
    const twice = deriveVeryLowSimilarityParameters(lowBase);
    expect(twice).toEqual(once);
  });

  it("keeps Low's normalized interface width at 3 cells on the Very Low height", () => {
    expect(roundCellCount(LOW_INTERFACE_WIDTH_FRACTION, 256)).toBe(3);
    expect(
      VERY_LOW_PRESET_GEOMETRY["similarity-probe"].interfaceWidthCells,
    ).toBe(3);
    expect(VERY_LOW_PRESET_GEOMETRY["similarity-probe"].transitionCells).toBe(
      3,
    );
  });

  it("uses a 5-cell interface for the Playable preview preset", () => {
    const preview = veryLowPresetGeometry("playable-preview");
    expect(preview.interfaceWidthCells).toBe(5);
    expect(preview.transitionCells).toBe(5);
    expect(preview.interfaceWidthFraction).toBeCloseTo(5 / 256, 12);
  });

  it("pins a 1-cell bottom core on Very Low and keeps Low at 2 cells", () => {
    expect(VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS).toBe(1);
    expect(LOW_BOTTOM_FILM_PINNED_CORE_CELLS).toBe(2);
    expect(VERY_LOW_PRESET_GEOMETRY["playable-preview"].pinnedCoreCells).toBe(
      1,
    );
    expect(VERY_LOW_PRESET_GEOMETRY["similarity-probe"].pinnedCoreCells).toBe(
      1,
    );
  });

  it("validates tier and preset values", () => {
    expect(() => validatePhase3QualityTier("low")).not.toThrow();
    expect(() => validatePhase3QualityTier("very-low")).not.toThrow();
    expect(() => validatePhase3QualityTier("ultra")).toThrow();
    expect(() => validateVeryLowPreset("playable-preview")).not.toThrow();
    expect(() => validateVeryLowPreset("similarity-probe")).not.toThrow();
    expect(() => validateVeryLowPreset("normal")).toThrow();
  });

  it("rejects a non-positive spatial ratio", () => {
    expect(() => deriveVeryLowSimilarityParameters(lowBase, 0)).toThrow();
  });

  it("rounds cell counts to a positive integer with a single rule", () => {
    expect(roundCellCount(0.5, 4)).toBe(2);
    expect(roundCellCount(0.0001, 256)).toBe(1);
    expect(() => roundCellCount(0.5, 0)).toThrow();
  });
});
