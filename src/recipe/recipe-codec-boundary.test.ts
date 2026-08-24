import { describe, expect, it } from "vitest";

import {
  DEFAULT_SHARE_RECIPE,
  decodeShareRecipe,
  encodeSetupParameters,
  encodeShareRecipe,
  type ShareRecipe,
} from "./recipe-codec";

const recipe = (): ShareRecipe => structuredClone(DEFAULT_SHARE_RECIPE);

// ---------------------------------------------------------------------------
// Minimal CRC32 (IEEE 802.3) + Base64URL so tests can build well-formed
// malformed payloads whose checksum is correct.
// ---------------------------------------------------------------------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) !== 0 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array): number => {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = (CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
};

const base64UrlEncode = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
};

const base64UrlDecode = (payload: string): Uint8Array => {
  const base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

/** Sets `bitCount` bits (MSB-first) starting at `bitOffset` in `bytes`. */
const setBits = (
  bytes: Uint8Array,
  bitOffset: number,
  bitCount: number,
  value: number,
): void => {
  for (let i = 0; i < bitCount; i += 1) {
    const bitIndex = bitOffset + i;
    const byteIndex = Math.floor(bitIndex / 8);
    const bitInByte = 7 - (bitIndex % 8);
    const mask = 1 << bitInByte;
    const set = (value >>> (bitCount - 1 - i)) & 1;
    const byte = bytes[byteIndex];
    if (byte === undefined) throw new Error("Bit offset is out of range.");
    bytes[byteIndex] = set === 1 ? byte | mask : byte & ~mask;
  }
};

/** Rebuilds a payload with bits mutated and the checksum recomputed. */
const rebuildWithBits = (
  payload: string,
  bitOffset: number,
  bitCount: number,
  value: number,
): string => {
  const bytes = base64UrlDecode(payload);
  const body = bytes.subarray(0, bytes.length - 4);
  setBits(body, bitOffset, bitCount, value);
  const out = new Uint8Array(body.length + 4);
  out.set(body, 0);
  new DataView(out.buffer).setUint32(body.length, crc32(body), false);
  return base64UrlEncode(out);
};

/** Appends one extra byte to the body and recomputes the checksum. */
const rebuildWithExtraByte = (payload: string, extraByte: number): string => {
  const bytes = base64UrlDecode(payload);
  const body = bytes.subarray(0, bytes.length - 4);
  const extended = new Uint8Array(body.length + 1);
  extended.set(body, 0);
  extended[body.length] = extraByte;
  const out = new Uint8Array(extended.length + 4);
  out.set(extended, 0);
  new DataView(out.buffer).setUint32(extended.length, crc32(extended), false);
  return base64UrlEncode(out);
};

/**
 * Schema v2 bit layout, MSB-first, matching the codec's BitWriter/BitReader
 * ordering. Offsets are zero-based bit positions within the body. Schema v1 is
 * identical except it omits the two initial-perturbation fields.
 */
const BITS = {
  schemaVersion: { offset: 0, width: 4 },
  featureFlags: { offset: 4, width: 8 },
  mode: { offset: 12, width: 2 },
  hasVisual: { offset: 14, width: 1 },
  seed: { offset: 15, width: 32 },
  initPreset: { offset: 47, width: 2 },
  qualityTier: { offset: 49, width: 1 },
  veryLowPreset: { offset: 50, width: 2 },
  initialPerturbationMode: { offset: 52, width: 1 },
  initialPerturbationAmplitude: { offset: 53, width: 3 },
  timeScale: { offset: 56, width: 4 },
  retimingMultiplier: { offset: 60, width: 2 },
  temperatureTransportScheme: { offset: 62, width: 1 },
  distributionPrecision: { offset: 63, width: 1 },
  bottomWettingModel: { offset: 64, width: 2 },
  projectionInterval: { offset: 66, width: 2 },
  thermalCflEnabled: { offset: 68, width: 1 },
  temperatureSubstepsMode: { offset: 69, width: 1 },
  temperatureSubsteps: { offset: 70, width: 3 },
  thermalCflTarget: { offset: 73, width: 8 },
  contactAngle: { offset: 185, width: 6 },
} as const;

/** Logical bit length of a setup-only body (231 bits + 1 zero padding bit). */
const SETUP_ONLY_BITS = 231;
/** Logical bit length of a full Share body (359 bits + 1 zero padding bit). */
const VISUAL_BITS = 359;

describe("seed validation", () => {
  it.each([0, 1, 0x7fffffff, 0x80000000, 0xffffffff])(
    "round-trips unsigned 32-bit seed %d",
    (seed) => {
      const original = recipe();
      original.setup.seed = seed;
      const decoded = decodeShareRecipe(encodeShareRecipe(original));
      expect(decoded.setup.seed).toBe(seed);
    },
  );

  it.each([-1, 1.5, NaN, Infinity, -Infinity, 0x1_0000_0000])(
    "rejects invalid seed %s",
    (seed) => {
      const original = recipe();
      original.setup.seed = seed;
      expect(() => encodeShareRecipe(original)).toThrow("seed");
    },
  );
});

describe("contact angle validation", () => {
  it.each([5, 15, 165])("round-trips contact angle %d degrees", (angle) => {
    const original = recipe();
    original.setup.physical.bottomContactAngleDegrees = angle;
    const decoded = decodeShareRecipe(encodeShareRecipe(original));
    expect(decoded.setup.physical.bottomContactAngleDegrees).toBe(angle);
  });

  it.each([0, 10.5, 166, 170, NaN, Infinity])(
    "rejects invalid contact angle %s",
    (angle) => {
      const original = recipe();
      original.setup.physical.bottomContactAngleDegrees = angle;
      expect(() => encodeShareRecipe(original)).toThrow("contact angle");
    },
  );

  it.each([33, 63])(
    "rejects raw contact angle index %d as a range error, not a checksum error",
    (index) => {
      const payload = encodeSetupParameters(recipe());
      const malformed = rebuildWithBits(
        payload,
        BITS.contactAngle.offset,
        BITS.contactAngle.width,
        index,
      );
      expect(() => decodeShareRecipe(malformed)).toThrow("contact angle");
      expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
    },
  );
});

describe("enum round-trips", () => {
  it("round-trips every mode", () => {
    for (const mode of ["sandbox", "physical", "assisted", "visual"] as const) {
      const original = recipe();
      original.mode = mode;
      expect(decodeShareRecipe(encodeShareRecipe(original)).mode).toBe(mode);
    }
  });

  it("round-trips every time scale", () => {
    for (const timeScale of [0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256]) {
      const original = recipe();
      original.setup.numerical.timeScale = timeScale as never;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .timeScale,
      ).toBe(timeScale);
    }
  });

  it("round-trips every retiming multiplier", () => {
    for (const multiplier of [1, 2, 4, 8]) {
      const original = recipe();
      original.setup.numerical.retimingMultiplier = multiplier as never;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .retimingMultiplier,
      ).toBe(multiplier);
    }
  });

  it("round-trips every transport scheme", () => {
    for (const scheme of ["upwind", "semi-lagrangian"] as const) {
      const original = recipe();
      original.setup.numerical.temperatureTransportScheme = scheme;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .temperatureTransportScheme,
      ).toBe(scheme);
    }
  });

  it("round-trips every distribution precision", () => {
    for (const precision of ["f32", "f16"] as const) {
      const original = recipe();
      original.setup.numerical.distributionPrecision = precision;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .distributionPrecision,
      ).toBe(precision);
    }
  });

  it("round-trips every wetting model", () => {
    for (const model of [
      "legacy",
      "legacy-projection",
      "legacy-projection-bottom-film",
      "wall-free-energy",
    ] as const) {
      const original = recipe();
      original.setup.numerical.bottomWettingModel = model;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .bottomWettingModel,
      ).toBe(model);
    }
  });

  it("round-trips every projection interval", () => {
    for (const interval of ["off", "8", "16"] as const) {
      const original = recipe();
      original.setup.numerical.waxMassProjectionInterval = interval;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .waxMassProjectionInterval,
      ).toBe(interval);
    }
  });

  it("round-trips every temperature substep choice", () => {
    for (const substeps of [1, 2, 4, 8, 16, 32, 64]) {
      const original = recipe();
      original.setup.numerical.manualTemperatureSubsteps = substeps as never;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .manualTemperatureSubsteps,
      ).toBe(substeps);
    }
  });

  it("round-trips every temperature substep mode", () => {
    for (const mode of ["auto", "manual"] as const) {
      const original = recipe();
      original.setup.numerical.temperatureSubstepsMode = mode;
      expect(
        decodeShareRecipe(encodeShareRecipe(original)).setup.numerical
          .temperatureSubstepsMode,
      ).toBe(mode);
    }
  });
});

describe("quality tier and Very Low preset combinations", () => {
  it("accepts Low with a null preset", () => {
    const original = recipe();
    original.setup.qualityTier = "low";
    original.setup.veryLowPreset = null;
    expect(
      decodeShareRecipe(encodeShareRecipe(original)).setup.qualityTier,
    ).toBe("low");
  });

  it.each(["playable-preview", "similarity-probe"] as const)(
    "rejects Low with a %s preset",
    (preset) => {
      const original = recipe();
      original.setup.qualityTier = "low";
      original.setup.veryLowPreset = preset;
      expect(() => encodeShareRecipe(original)).toThrow("Low tier");
    },
  );

  it.each(["playable-preview", "similarity-probe"] as const)(
    "accepts Very Low with the %s preset",
    (preset) => {
      const original = recipe();
      original.setup.qualityTier = "very-low";
      original.setup.veryLowPreset = preset;
      const decoded = decodeShareRecipe(encodeShareRecipe(original));
      expect(decoded.setup.veryLowPreset).toBe(preset);
    },
  );

  it("rejects Very Low with a null preset", () => {
    const original = recipe();
    original.setup.qualityTier = "very-low";
    original.setup.veryLowPreset = null;
    expect(() => encodeShareRecipe(original)).toThrow("Very Low tier");
  });

  it("rejects the unused Very Low preset raw index 3", () => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.veryLowPreset.offset,
      BITS.veryLowPreset.width,
      3,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow("Very Low preset");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });
});

describe("quantized numeric bounds", () => {
  const fields: Array<{
    name: string;
    set: (original: ShareRecipe, value: number) => void;
    minimum: number;
    maximum: number;
    outOfRange: number;
  }> = [
    {
      name: "heater center X",
      set: (r, v) => (r.setup.physical.heaterCenterX = v),
      minimum: 0.1,
      maximum: 0.9,
      outOfRange: 0.95,
    },
    {
      name: "heater width",
      set: (r, v) => (r.setup.physical.heaterWidth = v),
      minimum: 0.1,
      maximum: 0.9,
      outOfRange: 0.95,
    },
    {
      name: "heater temperature",
      set: (r, v) => (r.setup.physical.heaterTemperature = v),
      minimum: 0.6,
      maximum: 1,
      outOfRange: 1.1,
    },
    {
      name: "side temperature",
      set: (r, v) => (r.setup.physical.sideTemperature = v),
      minimum: 0,
      maximum: 0.6,
      outOfRange: 0.7,
    },
    {
      name: "heater response time",
      set: (r, v) => (r.setup.physical.heaterResponseTime = v),
      minimum: 0,
      maximum: 600,
      outOfRange: 601,
    },
    {
      name: "cooling response time",
      set: (r, v) => (r.setup.physical.coolingResponseTime = v),
      minimum: 0,
      maximum: 600,
      outOfRange: 601,
    },
    {
      name: "carrier thermal diffusivity",
      set: (r, v) => (r.setup.physical.carrierThermalDiffusivity = v),
      minimum: 0.005,
      maximum: 0.2,
      outOfRange: 0.25,
    },
    {
      name: "wax thermal diffusivity",
      set: (r, v) => (r.setup.physical.waxThermalDiffusivity = v),
      minimum: 0.005,
      maximum: 0.2,
      outOfRange: 0.25,
    },
    {
      name: "buoyancy strength",
      set: (r, v) => (r.setup.physical.buoyancyStrength = v),
      minimum: 5e-5,
      maximum: 5e-3,
      outOfRange: 1e-2,
    },
    {
      name: "surface tension",
      set: (r, v) => (r.setup.physical.surfaceTension = v),
      minimum: 0,
      maximum: 0.02,
      outOfRange: 0.03,
    },
    {
      name: "wax layer height fraction",
      set: (r, v) => (r.setup.physical.waxLayerHeightFraction = v),
      minimum: 0.05,
      maximum: 0.5,
      outOfRange: 0.55,
    },
    {
      name: "initial temperature",
      set: (r, v) => (r.setup.physical.initialTemperature = v),
      minimum: 0,
      maximum: 1,
      outOfRange: 1.1,
    },
    {
      name: "carrier relaxation time",
      set: (r, v) => (r.setup.physical.carrierRelaxationTime = v),
      minimum: 0.51,
      maximum: 2,
      outOfRange: 2.5,
    },
    {
      name: "wax relaxation time",
      set: (r, v) => (r.setup.physical.waxRelaxationTime = v),
      minimum: 0.51,
      maximum: 2,
      outOfRange: 2.5,
    },
    {
      name: "thermal CFL target",
      set: (r, v) => (r.setup.numerical.thermalCflTarget = v),
      minimum: 0.5,
      maximum: 1,
      outOfRange: 1.1,
    },
    {
      name: "contour opacity",
      set: (r, v) => (r.visual.contourOpacity = v),
      minimum: 0,
      maximum: 1,
      outOfRange: 1.1,
    },
    {
      name: "contour width",
      set: (r, v) => (r.visual.contourWidthPx = v),
      minimum: 0,
      maximum: 4,
      outOfRange: 5,
    },
    {
      name: "visual edge",
      set: (r, v) => (r.visual.visualEdge = v),
      minimum: 0,
      maximum: 1,
      outOfRange: 1.1,
    },
    {
      name: "temperature tint",
      set: (r, v) => (r.visual.temperatureTint = v),
      minimum: 0,
      maximum: 1,
      outOfRange: 1.1,
    },
  ];

  it.each(fields)("round-trips min/max of $name", (field) => {
    for (const value of [field.minimum, field.maximum]) {
      const original = recipe();
      field.set(original, value);
      const decoded = decodeShareRecipe(encodeShareRecipe(original));
      expect(readField(decoded, field.name)).toBeCloseTo(value, 10);
    }
  });

  it.each(fields)("rejects non-finite and out-of-range $name", (field) => {
    for (const value of [NaN, Infinity, -Infinity, field.outOfRange]) {
      const original = recipe();
      field.set(original, value);
      expect(() => encodeShareRecipe(original)).toThrow();
    }
  });
});

/** Reads a scalar field by name from a decoded recipe. */
const readField = (decoded: ShareRecipe, name: string): number => {
  switch (name) {
    case "heater center X":
      return decoded.setup.physical.heaterCenterX;
    case "heater width":
      return decoded.setup.physical.heaterWidth;
    case "heater temperature":
      return decoded.setup.physical.heaterTemperature;
    case "side temperature":
      return decoded.setup.physical.sideTemperature;
    case "heater response time":
      return decoded.setup.physical.heaterResponseTime;
    case "cooling response time":
      return decoded.setup.physical.coolingResponseTime;
    case "carrier thermal diffusivity":
      return decoded.setup.physical.carrierThermalDiffusivity;
    case "wax thermal diffusivity":
      return decoded.setup.physical.waxThermalDiffusivity;
    case "buoyancy strength":
      return decoded.setup.physical.buoyancyStrength;
    case "surface tension":
      return decoded.setup.physical.surfaceTension;
    case "wax layer height fraction":
      return decoded.setup.physical.waxLayerHeightFraction;
    case "initial temperature":
      return decoded.setup.physical.initialTemperature;
    case "carrier relaxation time":
      return decoded.setup.physical.carrierRelaxationTime;
    case "wax relaxation time":
      return decoded.setup.physical.waxRelaxationTime;
    case "thermal CFL target":
      return decoded.setup.numerical.thermalCflTarget;
    case "contour opacity":
      return decoded.visual.contourOpacity;
    case "contour width":
      return decoded.visual.contourWidthPx;
    case "visual edge":
      return decoded.visual.visualEdge;
    case "temperature tint":
      return decoded.visual.temperatureTint;
    default:
      throw new Error(`Unknown field ${name}`);
  }
};

describe("raw index rejection", () => {
  it.each([1, 2, 3])("rejects init preset raw index %d", (index) => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.initPreset.offset,
      BITS.initPreset.width,
      index,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow("initialization preset");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });

  it.each([11, 12, 13, 14, 15])("rejects time-scale raw index %d", (index) => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.timeScale.offset,
      BITS.timeScale.width,
      index,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow("Time scale");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });

  it("rejects projection interval raw index 3", () => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.projectionInterval.offset,
      BITS.projectionInterval.width,
      3,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow("projection interval");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });

  it("rejects temperature substeps raw index 7", () => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.temperatureSubsteps.offset,
      BITS.temperatureSubsteps.width,
      7,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow("substeps");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });

  it.each([0, 3, 15])("rejects schema version raw value %d", (version) => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.schemaVersion.offset,
      BITS.schemaVersion.width,
      version,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow("schema version");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });

  it("rejects unknown feature flags", () => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.featureFlags.offset,
      BITS.featureFlags.width,
      1,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow("feature flags");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });
});

describe("non-zero padding bits", () => {
  it("rejects non-zero setup-only padding", () => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(payload, SETUP_ONLY_BITS, 1, 1);
    expect(() => decodeShareRecipe(malformed)).toThrow("padding");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });

  it("rejects non-zero visual Share padding", () => {
    const payload = encodeShareRecipe(recipe());
    const malformed = rebuildWithBits(payload, VISUAL_BITS, 1, 1);
    expect(() => decodeShareRecipe(malformed)).toThrow("padding");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });
});

describe("trailing bytes", () => {
  it.each([
    ["0x00", "setup-only", encodeSetupParameters],
    ["0xff", "setup-only", encodeSetupParameters],
    ["0x00", "visual Share", encodeShareRecipe],
    ["0xff", "visual Share", encodeShareRecipe],
  ] as const)("rejects an extra %s byte on %s", (byteHex, _label, encode) => {
    const byte = Number.parseInt(byteHex.slice(2), 16);
    const payload = encode(recipe());
    const malformed = rebuildWithExtraByte(payload, byte);
    expect(() => decodeShareRecipe(malformed)).toThrow("trailing");
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });
});

describe("canonical schema v1 compatibility", () => {
  const CANONICAL_V1_PAYLOAD =
    "EAIAAAACAgoGZAF___VQAAAJ75Xof_hH1GaoVQOkiF_0iKOkiF2MPKAIEAAAgn5_KQ";
  const CANONICAL_V1_SETUP = "EAAAAAACAgoGZAF___VQAAAJ75Xof_hH1GaoVQDzyVNP";

  it("decodes a known canonical v1 payload with explicit off migration", () => {
    const decoded = decodeShareRecipe(CANONICAL_V1_PAYLOAD);
    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.setup.seed).toBe(1);
    expect(decoded.setup.initialPerturbationMode).toBe("off");
    expect(decoded.setup.initialPerturbationAmplitude).toBe(0);
    expect(decoded.setup.physical).toEqual(DEFAULT_SHARE_RECIPE.setup.physical);
    expect(decoded.setup.numerical).toEqual(
      DEFAULT_SHARE_RECIPE.setup.numerical,
    );
  });

  it("decodes the canonical v1 setup-only payload", () => {
    const decoded = decodeShareRecipe(CANONICAL_V1_SETUP);
    expect(decoded.setup.initialPerturbationMode).toBe("off");
    expect(decoded.setup.initialPerturbationAmplitude).toBe(0);
  });

  it("re-encodes a migrated v1 recipe to a stable v2 payload", () => {
    const migrated = decodeShareRecipe(CANONICAL_V1_PAYLOAD);
    const reencoded = encodeShareRecipe(migrated);
    expect(decodeShareRecipe(reencoded).setup).toEqual(migrated.setup);
  });
});

describe("schema v2 seeded thermal perturbation", () => {
  it("round-trips the seeded-thermal mode and amplitude", () => {
    const original = recipe();
    original.setup.initialPerturbationMode = "seeded-thermal";
    original.setup.initialPerturbationAmplitude = 0.002;
    const decoded = decodeShareRecipe(encodeShareRecipe(original));
    expect(decoded.setup.initialPerturbationMode).toBe("seeded-thermal");
    expect(decoded.setup.initialPerturbationAmplitude).toBe(0.002);
  });

  it.each([0, 0.00025, 0.0005, 0.001, 0.002, 0.004])(
    "round-trips amplitude %s",
    (amplitude) => {
      const original = recipe();
      original.setup.initialPerturbationMode = "seeded-thermal";
      original.setup.initialPerturbationAmplitude = amplitude as never;
      const decoded = decodeShareRecipe(encodeShareRecipe(original));
      expect(decoded.setup.initialPerturbationAmplitude).toBe(amplitude);
    },
  );

  it("rejects an unknown perturbation mode", () => {
    const original = recipe();
    original.setup.initialPerturbationMode =
      "bogus" as unknown as ShareRecipe["setup"]["initialPerturbationMode"];
    expect(() => encodeShareRecipe(original)).toThrow("perturbation mode");
  });

  it("rejects an unknown perturbation amplitude", () => {
    const original = recipe();
    original.setup.initialPerturbationAmplitude =
      0.003 as unknown as ShareRecipe["setup"]["initialPerturbationAmplitude"];
    expect(() => encodeShareRecipe(original)).toThrow("perturbation amplitude");
  });

  it("rejects an amplitude that pushes temperature out of range", () => {
    const original = recipe();
    original.setup.physical.initialTemperature = 0.999;
    original.setup.initialPerturbationMode = "seeded-thermal";
    original.setup.initialPerturbationAmplitude = 0.004;
    expect(() => encodeShareRecipe(original)).toThrow("outside [0, 1]");
  });

  it.each([6, 7])("rejects raw perturbation amplitude index %d", (index) => {
    const payload = encodeSetupParameters(recipe());
    const malformed = rebuildWithBits(
      payload,
      BITS.initialPerturbationAmplitude.offset,
      BITS.initialPerturbationAmplitude.width,
      index,
    );
    expect(() => decodeShareRecipe(malformed)).toThrow(
      "perturbation amplitude",
    );
    expect(() => decodeShareRecipe(malformed)).not.toThrow("checksum");
  });
});
