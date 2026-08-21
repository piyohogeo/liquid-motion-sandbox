import { describe, expect, it } from "vitest";

import {
  createHorizontalWaxLayer,
  DEFAULT_HORIZONTAL_WAX_LAYER,
  expectedDiscreteHorizontalWaxMass,
  horizontalWaxLayerParametersFromSearch,
  horizontalWaxPhaseAt,
  validateHorizontalWaxLayerParameters,
} from "./horizontal-layer";

describe("horizontal wax layer initialization", () => {
  it("is finite, bounded, and horizontally invariant on every row", () => {
    const width = 256;
    const height = 512;
    const result = createHorizontalWaxLayer(width, height);
    for (let y = 0; y < height; y += 1) {
      const expected = result.phase[y * width];
      expect(expected).toBeDefined();
      for (let x = 0; x < width; x += 1) {
        const value = result.phase[y * width + x];
        expect(Number.isFinite(value)).toBe(true);
        expect(value).toBeGreaterThanOrEqual(0);
        expect(value).toBeLessThanOrEqual(1);
        expect(value).toBe(expected);
      }
    }
  });

  it("places the continuous phi=0.5 contour at the requested layer height", () => {
    const interfaceCenterY =
      1 - DEFAULT_HORIZONTAL_WAX_LAYER.waxLayerHeightFraction;
    expect(
      horizontalWaxPhaseAt(interfaceCenterY, DEFAULT_HORIZONTAL_WAX_LAYER),
    ).toBe(0.5);
    expect(createHorizontalWaxLayer(256, 512).interfaceCenterY).toBe(
      interfaceCenterY,
    );
  });

  it("connects wax to the complete bottom row and leaves carrier at the top", () => {
    const width = 256;
    const height = 512;
    const { phase } = createHorizontalWaxLayer(width, height);
    for (let x = 0; x < width; x += 1) {
      expect(phase[(height - 1) * width + x]).toBeGreaterThan(0.5);
      expect(phase[x]).toBeLessThan(0.5);
    }
  });

  it("matches an independent double-precision discrete mass reference", () => {
    const width = 256;
    const height = 512;
    const result = createHorizontalWaxLayer(width, height);
    const expected = expectedDiscreteHorizontalWaxMass(
      width,
      height,
      DEFAULT_HORIZONTAL_WAX_LAYER,
    );
    expect(Math.abs(result.phaseMass - expected) / expected).toBeLessThan(1e-7);
  });

  it("keeps normalized layer mass and width consistent at Low and Normal", () => {
    const low = createHorizontalWaxLayer(256, 512);
    const normal = createHorizontalWaxLayer(512, 1024);
    expect(normal.diffuseInterfaceWidthCells).toBe(
      low.diffuseInterfaceWidthCells * 2,
    );
    expect(normal.interfaceCenterY).toBe(low.interfaceCenterY);
    expect(
      Math.abs(normal.phaseMassFraction - low.phaseMassFraction),
    ).toBeLessThan(1e-7);
  });

  it("returns the identical deterministic state on repeated initialization", () => {
    const first = createHorizontalWaxLayer(256, 512);
    const reset = createHorizontalWaxLayer(256, 512);
    expect(reset.phase).toEqual(first.phase);
    expect(reset.phaseMass).toBe(first.phaseMass);
  });

  it("rejects invalid parameters before initialization", () => {
    for (const waxLayerHeightFraction of [Number.NaN, -0.1, 0, 0.8]) {
      expect(() =>
        validateHorizontalWaxLayerParameters({
          ...DEFAULT_HORIZONTAL_WAX_LAYER,
          waxLayerHeightFraction,
        }),
      ).toThrow(/Wax layer height/);
    }
  });

  it("decodes bounded normalized URL parameters atomically", () => {
    expect(
      horizontalWaxLayerParametersFromSearch(
        new URLSearchParams(
          "waxLayerHeight=0.12&initialTemperature=0.6&interfaceWidth=0.02",
        ),
      ),
    ).toEqual({
      waxLayerHeightFraction: 0.12,
      initialTemperature: 0.6,
      diffuseInterfaceWidthFraction: 0.02,
    });
    expect(() =>
      horizontalWaxLayerParametersFromSearch(
        new URLSearchParams("waxLayerHeight=not-a-number"),
      ),
    ).toThrow(/Wax layer height/);
  });
});
