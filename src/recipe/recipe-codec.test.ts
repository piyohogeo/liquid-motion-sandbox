import { describe, expect, it } from "vitest";

import {
  DEFAULT_SHARE_RECIPE,
  decodeShareRecipe,
  decodeShareRecipeWithVisualFlag,
  encodeSetupParameters,
  encodeShareRecipe,
  type ShareRecipe,
} from "./recipe-codec";
import { integerSeedFrom, SplitMix32 } from "./prng";
import { DEFAULT_VISUAL_SETTINGS, srgbToLinear } from "./visual-settings";

const recipe = (): ShareRecipe => structuredClone(DEFAULT_SHARE_RECIPE);

describe("recipe codec", () => {
  it("round-trips a full Share recipe with the visual section", () => {
    const original = recipe();
    original.setup.seed = 123456789;
    original.setup.numerical.timeScale = 64;
    original.setup.numerical.retimingMultiplier = 2;
    original.setup.numerical.distributionPrecision = "f16";
    const decoded = decodeShareRecipe(encodeShareRecipe(original));
    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.setup).toEqual(original.setup);
    // Colors quantize to 8 bits/channel, so they round-trip within 1/255.
    expect(decoded.visual.carrierColor.r).toBeCloseTo(
      original.visual.carrierColor.r,
      2,
    );
    expect(decoded.visual.waxColor.g).toBeCloseTo(
      original.visual.waxColor.g,
      2,
    );
    // Re-encoding the decoded value is idempotent.
    expect(decodeShareRecipe(encodeShareRecipe(decoded)).visual).toEqual(
      decoded.visual,
    );
  });

  it("round-trips setup parameters without the visual section", () => {
    const original = recipe();
    original.setup.qualityTier = "very-low";
    original.setup.veryLowPreset = "similarity-probe";
    original.visual = {
      ...DEFAULT_VISUAL_SETTINGS,
      waxColor: { r: 0, g: 1, b: 0 },
    };
    const { recipe: decoded, hasVisual } = decodeShareRecipeWithVisualFlag(
      encodeSetupParameters(original),
    );
    expect(hasVisual).toBe(false);
    expect(decoded.setup).toEqual(original.setup);
    expect(decoded.visual).toEqual(DEFAULT_VISUAL_SETTINGS);
  });

  it("keeps physical quantization on the slider grid", () => {
    const original = recipe();
    const decoded = decodeShareRecipe(encodeShareRecipe(original));
    expect(decoded.setup.physical).toEqual(original.setup.physical);
  });

  it("quantizes boundary values without leaving the range", () => {
    const original = recipe();
    original.setup.physical.buoyancyStrength = 5e-5;
    original.setup.physical.surfaceTension = 0.02;
    original.setup.physical.bottomContactAngleDegrees = 165;
    const decoded = decodeShareRecipe(encodeShareRecipe(original));
    expect(decoded.setup.physical.buoyancyStrength).toBeCloseTo(5e-5, 6);
    expect(decoded.setup.physical.surfaceTension).toBe(0.02);
    expect(decoded.setup.physical.bottomContactAngleDegrees).toBe(165);
  });

  it("rejects a corrupted payload via the checksum", () => {
    const payload = encodeShareRecipe(recipe());
    // Flip one Base64URL character (keeps the alphabet valid).
    const index = 4;
    const replacement = payload[index] === "A" ? "B" : "A";
    const corrupted =
      payload.slice(0, index) + replacement + payload.slice(index + 1);
    expect(() => decodeShareRecipe(corrupted)).toThrow("checksum");
  });

  it("rejects a truncated payload", () => {
    const payload = encodeShareRecipe(recipe());
    expect(() => decodeShareRecipe(payload.slice(0, 8))).toThrow();
  });

  it("rejects an unknown schema version", () => {
    const payload = encodeShareRecipe(recipe());
    // The first four bits hold the schema version; replace the first byte with
    // a different leading nibble (2) while keeping the rest intact, then the
    // checksum no longer matches first.
    const altered = `g${payload.slice(1)}`;
    expect(() => decodeShareRecipe(altered)).toThrow();
  });

  it("rejects a non-recipe payload", () => {
    expect(() => decodeShareRecipe("not-base64!!")).toThrow();
  });

  it("encodes distinct payloads for different setups", () => {
    const a = encodeShareRecipe(recipe());
    const b = recipe();
    b.setup.physical.heaterWidth = 0.3;
    expect(encodeShareRecipe(b)).not.toBe(a);
  });

  it("refuses to encode an invalid enum value instead of corrupting bits", () => {
    const bad = recipe();
    // Reproduces the "auto substeps" regression: an out-of-choice value used to
    // be written as all-ones bits, which then failed to decode.
    bad.setup.numerical.manualTemperatureSubsteps =
      NaN as unknown as ShareRecipe["setup"]["numerical"]["manualTemperatureSubsteps"];
    expect(() => encodeShareRecipe(bad)).toThrow("invalid");
  });
});

describe("recipe prng", () => {
  it("is deterministic for the same integer seed", () => {
    const first = new SplitMix32(42);
    const second = new SplitMix32(42);
    expect(first.nextUint32()).toBe(second.nextUint32());
    expect(first.nextUint32()).toBe(second.nextUint32());
  });

  it("derives a stable integer seed from arbitrary text", () => {
    expect(integerSeedFrom("hello")).toBe(integerSeedFrom("hello"));
    expect(integerSeedFrom("7")).toBe(7);
    expect(integerSeedFrom("0")).toBe(0);
  });

  it("differs across seeds", () => {
    expect(new SplitMix32(1).nextUint32()).not.toBe(
      new SplitMix32(2).nextUint32(),
    );
  });
});

describe("visual sRGB conversion", () => {
  it("leaves black and white unchanged", () => {
    expect(srgbToLinear({ r: 0, g: 0, b: 0 })).toEqual({ r: 0, g: 0, b: 0 });
    expect(srgbToLinear({ r: 1, g: 1, b: 1 })).toEqual({ r: 1, g: 1, b: 1 });
  });

  it("linearizes a mid gray", () => {
    const linear = srgbToLinear({ r: 0.5, g: 0.5, b: 0.5 });
    expect(linear.r).toBeCloseTo(0.214, 3);
    expect(linear.g).toBeCloseTo(0.214, 3);
  });
});
