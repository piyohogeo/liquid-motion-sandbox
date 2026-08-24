import { describe, expect, it } from "vitest";

import {
  createSeededThermalPerturbation,
  createSeededThermalTemperature,
  DEFAULT_PERTURBATION_AMPLITUDE,
  isValidPerturbationAmplitude,
  PERTURBATION_AMPLITUDE_CHOICES,
  seededThermalEnvelopeAt,
  seededThermalNoiseAt,
  seededThermalPerturbationAt,
  validatePerturbationAmplitude,
  validateSeededThermalConfig,
  type SeededThermalConfig,
} from "./seeded-thermal";

const config = (
  overrides: Partial<SeededThermalConfig> = {},
): SeededThermalConfig => ({
  mode: "seeded-thermal",
  amplitude: DEFAULT_PERTURBATION_AMPLITUDE,
  seed: 1,
  ...overrides,
});

describe("determinism", () => {
  it("reproduces the same field for the same seed and amplitude", () => {
    const a = createSeededThermalPerturbation(64, 128, 0.002, 12345);
    const b = createSeededThermalPerturbation(64, 128, 0.002, 12345);
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it("produces different fields for different seeds", () => {
    const a = createSeededThermalPerturbation(64, 128, 0.002, 1);
    const b = createSeededThermalPerturbation(64, 128, 0.002, 2);
    expect(Array.from(a)).not.toEqual(Array.from(b));
  });

  it("ignores the seed when the mode is off", () => {
    const a = createSeededThermalTemperature(64, 128, 0.55, {
      mode: "off",
      amplitude: 0.002,
      seed: 1,
    });
    const b = createSeededThermalTemperature(64, 128, 0.55, {
      mode: "off",
      amplitude: 0.002,
      seed: 999,
    });
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(a[0]).toBeCloseTo(0.55, 6);
  });
});

describe("conservation and bounds", () => {
  it("sums the perturbation to approximately zero", () => {
    const perturbation = createSeededThermalPerturbation(256, 512, 0.002, 7);
    let sum = 0;
    for (const value of perturbation) sum += value;
    expect(Math.abs(sum)).toBeLessThan(1e-3);
  });

  it("is zero at every wall", () => {
    for (const y of [0, 0.25, 0.5, 0.75, 1]) {
      expect(seededThermalEnvelopeAt(0, y)).toBe(0);
      expect(seededThermalEnvelopeAt(1, y)).toBe(0);
    }
    for (const x of [0, 0.25, 0.5, 0.75, 1]) {
      expect(seededThermalEnvelopeAt(x, 0)).toBe(0);
      expect(seededThermalEnvelopeAt(x, 1)).toBe(0);
    }
    expect(seededThermalPerturbationAt(0, 0.4, 0.002, 1)).toBeCloseTo(0, 10);
    expect(seededThermalPerturbationAt(1, 0.4, 0.002, 1)).toBeCloseTo(0, 10);
    expect(seededThermalPerturbationAt(0.3, 0, 0.002, 1)).toBeCloseTo(0, 10);
    expect(seededThermalPerturbationAt(0.3, 1, 0.002, 1)).toBeCloseTo(0, 10);
  });

  it("keeps the temperature finite and inside [T0 - A, T0 + A]", () => {
    const seeded = config();
    const field = createSeededThermalTemperature(128, 256, 0.55, seeded);
    let minimum = Infinity;
    let maximum = -Infinity;
    for (const value of field) {
      expect(Number.isFinite(value)).toBe(true);
      minimum = Math.min(minimum, value);
      maximum = Math.max(maximum, value);
    }
    expect(minimum).toBeGreaterThanOrEqual(0.55 - seeded.amplitude - 1e-9);
    expect(maximum).toBeLessThanOrEqual(0.55 + seeded.amplitude + 1e-9);
  });

  it("is antisymmetric about x = 0.5", () => {
    const a = seededThermalPerturbationAt(0.3, 0.4, 0.002, 42);
    const b = seededThermalPerturbationAt(0.7, 0.4, 0.002, 42);
    expect(a).toBeCloseTo(-b, 6);
  });
});

describe("resolution independence", () => {
  it("samples the same normalized pattern at Low and Very Low", () => {
    // The perturbation is a pure function of normalized coordinates; both
    // resolutions sample the same continuous function at their own cell
    // centers.
    const low = createSeededThermalPerturbation(256, 512, 0.002, 9);
    const veryLow = createSeededThermalPerturbation(128, 256, 0.002, 9);
    // A Very Low cell center (x, y) maps to normalized ((x+0.5)/128, (y+0.5)/256).
    const x = 37;
    const y = 101;
    const nx = (x + 0.5) / 128;
    const ny = (y + 0.5) / 256;
    expect(veryLow[y * 128 + x]).toBeCloseTo(
      seededThermalPerturbationAt(nx, ny, 0.002, 9),
      6,
    );
    expect(low[y * 256 + x]).toBeCloseTo(
      seededThermalPerturbationAt((x + 0.5) / 256, (y + 0.5) / 512, 0.002, 9),
      6,
    );
    // Same normalized sample point is resolution-independent.
    expect(seededThermalPerturbationAt(nx, ny, 0.002, 9)).toBe(
      seededThermalPerturbationAt(nx, ny, 0.002, 9),
    );
  });
});

describe("noise and amplitude", () => {
  it("keeps the raw noise bounded in (-1, 1)", () => {
    for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      for (const y of [0.1, 0.4, 0.6, 0.9]) {
        const noise = seededThermalNoiseAt(x, y, 5);
        expect(noise).toBeGreaterThan(-1);
        expect(noise).toBeLessThan(1);
      }
    }
  });

  it("supports every amplitude candidate", () => {
    for (const amplitude of PERTURBATION_AMPLITUDE_CHOICES) {
      expect(() =>
        validatePerturbationAmplitude(amplitude, 0.55),
      ).not.toThrow();
    }
  });

  it("rejects invalid amplitudes", () => {
    expect(() => validatePerturbationAmplitude(-0.001, 0.55)).toThrow(
      "non-negative",
    );
    expect(() => validatePerturbationAmplitude(Number.NaN, 0.55)).toThrow(
      "finite",
    );
    expect(() => validatePerturbationAmplitude(0.003, 0.55)).toThrow(
      "Unsupported",
    );
    expect(() => validatePerturbationAmplitude(0.002, 0.999)).toThrow(
      "outside the supported range",
    );
  });
});

describe("seeded thermal configuration validation", () => {
  it("accepts valid off and seeded-thermal configurations", () => {
    expect(() => validateSeededThermalConfig(config(), 0.55)).not.toThrow();
    expect(() =>
      validateSeededThermalConfig({ mode: "off", amplitude: 0, seed: 1 }, 0.55),
    ).not.toThrow();
    expect(() =>
      validateSeededThermalConfig(config({ seed: 0xffffffff }), 0.55),
    ).not.toThrow();
  });

  it("rejects an unknown mode", () => {
    expect(() =>
      validateSeededThermalConfig(
        {
          mode: "bogus",
          amplitude: 0,
          seed: 1,
        } as unknown as SeededThermalConfig,
        0.55,
      ),
    ).toThrow("Unknown initial perturbation mode");
  });

  it("rejects a non-finite or out-of-range amplitude", () => {
    const invalid = (amplitude: number): SeededThermalConfig =>
      ({ ...config(), amplitude }) as SeededThermalConfig;
    expect(() =>
      validateSeededThermalConfig(invalid(Number.NaN), 0.55),
    ).toThrow("finite");
    expect(() => validateSeededThermalConfig(invalid(-0.001), 0.55)).toThrow(
      "non-negative",
    );
    expect(() => validateSeededThermalConfig(invalid(0.003), 0.55)).toThrow(
      "Unsupported",
    );
    expect(() => validateSeededThermalConfig(invalid(0.002), 0.999)).toThrow(
      "outside the supported range",
    );
  });

  it("rejects a seed that is not an unsigned 32-bit integer", () => {
    expect(() =>
      validateSeededThermalConfig(config({ seed: -1 }), 0.55),
    ).toThrow("unsigned 32-bit integer");
    expect(() =>
      validateSeededThermalConfig(config({ seed: 4294967296 }), 0.55),
    ).toThrow("unsigned 32-bit integer");
    expect(() =>
      validateSeededThermalConfig(config({ seed: 1.5 }), 0.55),
    ).toThrow("unsigned 32-bit integer");
    expect(() =>
      validateSeededThermalConfig(config({ seed: Number.NaN }), 0.55),
    ).toThrow("unsigned 32-bit integer");
  });

  it("classifies supported amplitudes", () => {
    expect(isValidPerturbationAmplitude(0.002)).toBe(true);
    expect(isValidPerturbationAmplitude(0)).toBe(true);
    expect(isValidPerturbationAmplitude(0.003)).toBe(false);
    expect(isValidPerturbationAmplitude(Number.NaN)).toBe(false);
    expect(isValidPerturbationAmplitude(-0.001)).toBe(false);
    expect(isValidPerturbationAmplitude("0.002")).toBe(false);
    expect(isValidPerturbationAmplitude(null)).toBe(false);
  });
});
