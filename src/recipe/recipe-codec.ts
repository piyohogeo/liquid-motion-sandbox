/**
 * Public versioned recipe codec for the Share URL and Copy setup parameters.
 *
 * This codec is deliberately separate from the internal Phase 3 recipe and the
 * regression report. It serializes the replayable setup (seed, initialization
 * preset, physical/numerical/boundary/assisted/experimental settings, quality
 * tier/preset, time scale, retiming multiplier and base values) and, for the
 * full Share payload, the visual palette/settings.
 *
 * Wire format: a fixed-order bit-packed binary blob, followed by a 32-bit
 * CRC32 of every preceding byte, encoded as Base64URL. Decoding is atomic:
 * every field is range/enum validated and the checksum verified before a value
 * is returned. Unknown feature flags and malformed/truncated payloads are
 * rejected, never silently remapped.
 */
import {
  DEFAULT_VISUAL_SETTINGS,
  normalizeVisualSettings,
  type RgbColor,
  type VisualSettings,
} from "./visual-settings";
import {
  INITIAL_PERTURBATION_MODES,
  PERTURBATION_AMPLITUDE_CHOICES,
  type InitialPerturbationMode,
  type PerturbationAmplitude,
} from "../simulation/phase-field/seeded-thermal";

export const SHARE_RECIPE_SCHEMA_VERSION = 2;

export type ShareMode = "sandbox" | "physical" | "assisted" | "visual";
export type ProceduralInitPreset = "flat-wax-layer";
export type ShareQualityTier = "low" | "very-low";
export type ShareVeryLowPreset = "playable-preview" | "similarity-probe";

export const TIME_SCALE_CHOICES = [
  0.25, 0.5, 1, 2, 4, 8, 16, 32, 64, 128, 256,
] as const;
export type ShareTimeScale = (typeof TIME_SCALE_CHOICES)[number];

export const RETIMING_CHOICES = [1, 2, 4, 8] as const;
export type ShareRetimingMultiplier = (typeof RETIMING_CHOICES)[number];

export const TEMPERATURE_SUBSTEP_CHOICES = [1, 2, 4, 8, 16, 32, 64] as const;
export type ShareTemperatureSubsteps =
  (typeof TEMPERATURE_SUBSTEP_CHOICES)[number];

export type ShareBottomWettingModel =
  | "legacy"
  | "legacy-projection"
  | "legacy-projection-bottom-film"
  | "wall-free-energy";
export type ShareProjectionInterval = "off" | "8" | "16";
export type ShareTemperatureTransportScheme = "upwind" | "semi-lagrangian";
export type ShareDistributionPrecision = "f32" | "f16";

export interface SharePhysicalParameters {
  heaterCenterX: number;
  heaterWidth: number;
  heaterTemperature: number;
  sideTemperature: number;
  heaterResponseTime: number;
  coolingResponseTime: number;
  carrierThermalDiffusivity: number;
  waxThermalDiffusivity: number;
  buoyancyStrength: number;
  surfaceTension: number;
  bottomContactAngleDegrees: number;
  waxLayerHeightFraction: number;
  initialTemperature: number;
  carrierRelaxationTime: number;
  waxRelaxationTime: number;
}

export interface ShareNumericalParameters {
  timeScale: ShareTimeScale;
  retimingMultiplier: ShareRetimingMultiplier;
  temperatureTransportScheme: ShareTemperatureTransportScheme;
  distributionPrecision: ShareDistributionPrecision;
  bottomWettingModel: ShareBottomWettingModel;
  waxMassProjectionInterval: ShareProjectionInterval;
  thermalCflDiagnosticsEnabled: boolean;
  temperatureSubstepsMode: "auto" | "manual";
  manualTemperatureSubsteps: ShareTemperatureSubsteps;
  thermalCflTarget: number;
}

export interface ShareSimulationSetup {
  seed: number;
  proceduralInitPreset: ProceduralInitPreset;
  /** Initial-temperature asymmetry mode. Schema v1 migrates to "off". */
  initialPerturbationMode: InitialPerturbationMode;
  /** Initial-temperature asymmetry amplitude (0 when mode is "off"). */
  initialPerturbationAmplitude: PerturbationAmplitude;
  qualityTier: ShareQualityTier;
  veryLowPreset: ShareVeryLowPreset | null;
  physical: SharePhysicalParameters;
  numerical: ShareNumericalParameters;
}

export interface ShareRecipe {
  schemaVersion: 2;
  featureFlags: number;
  mode: ShareMode;
  setup: ShareSimulationSetup;
  visual: VisualSettings;
}

export const KNOWN_SHARE_FEATURE_FLAGS = 0;

const MODES: readonly ShareMode[] = [
  "sandbox",
  "physical",
  "assisted",
  "visual",
];
const INIT_PRESETS: readonly ProceduralInitPreset[] = ["flat-wax-layer"];
const VERY_LOW_PRESETS: readonly ShareVeryLowPreset[] = [
  "playable-preview",
  "similarity-probe",
];
const WETTING_MODELS: readonly ShareBottomWettingModel[] = [
  "legacy",
  "legacy-projection",
  "legacy-projection-bottom-film",
  "wall-free-energy",
];
const PROJECTION_INTERVALS: readonly ShareProjectionInterval[] = [
  "off",
  "8",
  "16",
];
const QUALITY_TIERS: readonly ShareQualityTier[] = ["low", "very-low"];
const TRANSPORT_SCHEMES: readonly ShareTemperatureTransportScheme[] = [
  "upwind",
  "semi-lagrangian",
];
const PRECISIONS: readonly ShareDistributionPrecision[] = ["f32", "f16"];
const SUBSTEP_MODES: readonly ("auto" | "manual")[] = ["auto", "manual"];

/** Contact angle grid: index 0..32 maps to 5..165 degrees in 5-degree steps. */
const CONTACT_ANGLE_STEP_DEGREES = 5;
const CONTACT_ANGLE_MIN_DEGREES = 5;
const CONTACT_ANGLE_MAX_DEGREES = 165;
const CONTACT_ANGLE_MAX_INDEX = 32;

export const DEFAULT_SHARE_PHYSICAL: SharePhysicalParameters = {
  heaterCenterX: 0.5,
  heaterWidth: 0.7,
  heaterTemperature: 1,
  sideTemperature: 0.4,
  heaterResponseTime: 0,
  coolingResponseTime: 0,
  carrierThermalDiffusivity: 0.02,
  waxThermalDiffusivity: 0.1,
  buoyancyStrength: 1.5e-3,
  surfaceTension: 2e-2,
  bottomContactAngleDegrees: 15,
  waxLayerHeightFraction: 0.16,
  initialTemperature: 0.55,
  carrierRelaxationTime: 1,
  waxRelaxationTime: 1.5,
};

export const DEFAULT_SHARE_NUMERICAL: ShareNumericalParameters = {
  timeScale: 1,
  retimingMultiplier: 1,
  temperatureTransportScheme: "upwind",
  distributionPrecision: "f32",
  bottomWettingModel: "legacy-projection-bottom-film",
  waxMassProjectionInterval: "16",
  thermalCflDiagnosticsEnabled: false,
  temperatureSubstepsMode: "auto",
  manualTemperatureSubsteps: 1,
  thermalCflTarget: 0.9,
};

export const DEFAULT_SHARE_RECIPE: ShareRecipe = {
  schemaVersion: 2,
  featureFlags: 0,
  mode: "sandbox",
  setup: {
    seed: 1,
    proceduralInitPreset: "flat-wax-layer",
    initialPerturbationMode: "off",
    initialPerturbationAmplitude: 0,
    qualityTier: "low",
    veryLowPreset: null,
    physical: DEFAULT_SHARE_PHYSICAL,
    numerical: DEFAULT_SHARE_NUMERICAL,
  },
  visual: DEFAULT_VISUAL_SETTINGS,
};

// ---------------------------------------------------------------------------
// CRC32 (IEEE 802.3), table generated once.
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

// ---------------------------------------------------------------------------
// Bit packing.
// ---------------------------------------------------------------------------

class BitWriter {
  private bytes: number[] = [];
  private current = 0;
  private bitsInCurrent = 0;

  write(value: number, bitCount: number): void {
    for (let bit = bitCount - 1; bit >= 0; bit -= 1) {
      const set = ((value >>> bit) & 1) !== 0;
      this.current = (this.current << 1) | (set ? 1 : 0);
      this.bitsInCurrent += 1;
      if (this.bitsInCurrent === 8) {
        this.bytes.push(this.current);
        this.current = 0;
        this.bitsInCurrent = 0;
      }
    }
  }

  toBytes(): Uint8Array {
    if (this.bitsInCurrent > 0) {
      this.bytes.push(this.current << (8 - this.bitsInCurrent));
      this.current = 0;
      this.bitsInCurrent = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

class BitReader {
  private index = 0;
  private current = 0;
  private bitsInCurrent = 0;

  constructor(private readonly bytes: Uint8Array) {}

  /**
   * Reads `bitCount` bits as an unsigned integer. Multiplication is used
   * instead of a signed 32-bit left shift so a 32-bit read returns
   * `0..4294967295` rather than wrapping into a negative value.
   */
  read(bitCount: number): number {
    let result = 0;
    for (let bit = 0; bit < bitCount; bit += 1) {
      if (this.bitsInCurrent === 0) {
        if (this.index >= this.bytes.length) {
          throw new Error("Recipe payload is truncated.");
        }
        this.current = this.bytes[this.index] ?? 0;
        this.index += 1;
        this.bitsInCurrent = 8;
      }
      this.bitsInCurrent -= 1;
      const set = ((this.current >>> this.bitsInCurrent) & 1) !== 0;
      result = result * 2 + (set ? 1 : 0);
    }
    return result >>> 0;
  }

  /**
   * True when the reader sits exactly at the end of the payload: no unread
   * whole bytes remain and any trailing padding bits are all zero.
   */
  isAtCleanEnd(): boolean {
    if (this.index < this.bytes.length) return false;
    if (this.bitsInCurrent === 0) return true;
    const mask = (1 << this.bitsInCurrent) - 1;
    return (this.current & mask) === 0;
  }
}

// ---------------------------------------------------------------------------
// Quantization. Normal values use a bounded linear fixed-point grid; wide-range
// values use logarithmic quantization. Every decode clamps to the grid, so a
// decoded value always round-trips to the same encoded bits.
// ---------------------------------------------------------------------------

const quantizeLinear = (
  value: number,
  minimum: number,
  maximum: number,
  bitCount: number,
): number => {
  const clamped = Math.min(maximum, Math.max(minimum, value));
  const steps = 2 ** bitCount - 1;
  return Math.round(((clamped - minimum) / (maximum - minimum)) * steps);
};

const dequantizeLinear = (
  raw: number,
  minimum: number,
  maximum: number,
  bitCount: number,
): number => {
  const steps = 2 ** bitCount - 1;
  const fraction = raw / steps;
  const value = minimum + fraction * (maximum - minimum);
  // Snap back onto the same grid step used by the input sliders where one
  // exists, to keep UI displays stable across round trips.
  return value;
};

const quantizeLog = (
  value: number,
  minimum: number,
  maximum: number,
  bitCount: number,
): number => {
  const clamped = Math.min(maximum, Math.max(minimum, value));
  const steps = 2 ** bitCount - 1;
  const logMin = Math.log(minimum);
  const logMax = Math.log(maximum);
  return Math.round(((Math.log(clamped) - logMin) / (logMax - logMin)) * steps);
};

const dequantizeLog = (
  raw: number,
  minimum: number,
  maximum: number,
  bitCount: number,
): number => {
  const steps = 2 ** bitCount - 1;
  const logMin = Math.log(minimum);
  const logMax = Math.log(maximum);
  return Math.exp(logMin + (raw / steps) * (logMax - logMin));
};

const roundToStep = (value: number, step: number): number => {
  const rounded = Math.round(value / step) * step;
  // Snap away binary floating-point drift such as 0.7 -> 0.7000000000000001.
  return Number(rounded.toPrecision(12));
};

const writePhysical = (
  writer: BitWriter,
  physical: SharePhysicalParameters,
) => {
  writer.write(quantizeLinear(physical.heaterCenterX, 0.1, 0.9, 10), 10);
  writer.write(quantizeLinear(physical.heaterWidth, 0.1, 0.9, 10), 10);
  writer.write(quantizeLinear(physical.heaterTemperature, 0.6, 1, 10), 10);
  writer.write(quantizeLinear(physical.sideTemperature, 0, 0.6, 10), 10);
  writer.write(quantizeLinear(physical.heaterResponseTime, 0, 600, 10), 10);
  writer.write(quantizeLinear(physical.coolingResponseTime, 0, 600, 10), 10);
  writer.write(
    quantizeLinear(physical.carrierThermalDiffusivity, 0.005, 0.2, 10),
    10,
  );
  writer.write(
    quantizeLinear(physical.waxThermalDiffusivity, 0.005, 0.2, 10),
    10,
  );
  writer.write(quantizeLog(physical.buoyancyStrength, 5e-5, 5e-3, 12), 12);
  writer.write(quantizeLinear(physical.surfaceTension, 0, 0.02, 12), 12);
  writer.write(
    Math.round(
      (physical.bottomContactAngleDegrees - CONTACT_ANGLE_MIN_DEGREES) /
        CONTACT_ANGLE_STEP_DEGREES,
    ),
    6,
  );
  writer.write(
    quantizeLinear(physical.waxLayerHeightFraction, 0.05, 0.5, 10),
    10,
  );
  writer.write(quantizeLinear(physical.initialTemperature, 0, 1, 10), 10);
  writer.write(quantizeLinear(physical.carrierRelaxationTime, 0.51, 2, 10), 10);
  writer.write(quantizeLinear(physical.waxRelaxationTime, 0.51, 2, 10), 10);
};

const readPhysical = (reader: BitReader): SharePhysicalParameters => {
  const heaterCenterX = roundToStep(
    dequantizeLinear(reader.read(10), 0.1, 0.9, 10),
    0.01,
  );
  const heaterWidth = roundToStep(
    dequantizeLinear(reader.read(10), 0.1, 0.9, 10),
    0.01,
  );
  const heaterTemperature = roundToStep(
    dequantizeLinear(reader.read(10), 0.6, 1, 10),
    0.01,
  );
  const sideTemperature = roundToStep(
    dequantizeLinear(reader.read(10), 0, 0.6, 10),
    0.01,
  );
  const heaterResponseTime = roundToStep(
    dequantizeLinear(reader.read(10), 0, 600, 10),
    5,
  );
  const coolingResponseTime = roundToStep(
    dequantizeLinear(reader.read(10), 0, 600, 10),
    5,
  );
  const carrierThermalDiffusivity = roundToStep(
    dequantizeLinear(reader.read(10), 0.005, 0.2, 10),
    0.005,
  );
  const waxThermalDiffusivity = roundToStep(
    dequantizeLinear(reader.read(10), 0.005, 0.2, 10),
    0.005,
  );
  const buoyancyStrength = roundToStep(
    dequantizeLog(reader.read(12), 5e-5, 5e-3, 12),
    5e-5,
  );
  const surfaceTension = roundToStep(
    dequantizeLinear(reader.read(12), 0, 0.02, 12),
    1e-4,
  );
  const contactAngleIndex = reader.read(6);
  if (contactAngleIndex > CONTACT_ANGLE_MAX_INDEX) {
    throw new Error(
      "Recipe is invalid: bottom contact angle index is out of range.",
    );
  }
  const bottomContactAngleDegrees =
    CONTACT_ANGLE_MIN_DEGREES + contactAngleIndex * CONTACT_ANGLE_STEP_DEGREES;
  const waxLayerHeightFraction = roundToStep(
    dequantizeLinear(reader.read(10), 0.05, 0.5, 10),
    1e-3,
  );
  const initialTemperature = roundToStep(
    dequantizeLinear(reader.read(10), 0, 1, 10),
    0.01,
  );
  const carrierRelaxationTime = roundToStep(
    dequantizeLinear(reader.read(10), 0.51, 2, 10),
    0.01,
  );
  const waxRelaxationTime = roundToStep(
    dequantizeLinear(reader.read(10), 0.51, 2, 10),
    0.01,
  );

  return {
    heaterCenterX,
    heaterWidth,
    heaterTemperature,
    sideTemperature,
    heaterResponseTime,
    coolingResponseTime,
    carrierThermalDiffusivity,
    waxThermalDiffusivity,
    buoyancyStrength,
    surfaceTension,
    bottomContactAngleDegrees,
    waxLayerHeightFraction,
    initialTemperature,
    carrierRelaxationTime,
    waxRelaxationTime,
  };
};

const writeRgb = (writer: BitWriter, color: RgbColor) => {
  writer.write(Math.round(color.r * 255), 8);
  writer.write(Math.round(color.g * 255), 8);
  writer.write(Math.round(color.b * 255), 8);
};

const readRgb = (reader: BitReader): RgbColor => ({
  r: reader.read(8) / 255,
  g: reader.read(8) / 255,
  b: reader.read(8) / 255,
});

const writeVisual = (writer: BitWriter, visual: VisualSettings) => {
  writeRgb(writer, visual.carrierColor);
  writeRgb(writer, visual.waxColor);
  writeRgb(writer, visual.backgroundColor);
  writeRgb(writer, visual.interfaceColor);
  writer.write(quantizeLinear(visual.contourOpacity, 0, 1, 8), 8);
  writer.write(quantizeLinear(visual.contourWidthPx, 0, 4, 8), 8);
  writer.write(quantizeLinear(visual.visualEdge, 0, 1, 8), 8);
  writer.write(quantizeLinear(visual.temperatureTint, 0, 1, 8), 8);
};

const readVisual = (reader: BitReader): VisualSettings =>
  normalizeVisualSettings({
    carrierColor: readRgb(reader),
    waxColor: readRgb(reader),
    backgroundColor: readRgb(reader),
    interfaceColor: readRgb(reader),
    contourOpacity: dequantizeLinear(reader.read(8), 0, 1, 8),
    contourWidthPx: dequantizeLinear(reader.read(8), 0, 4, 8),
    visualEdge: dequantizeLinear(reader.read(8), 0, 1, 8),
    temperatureTint: dequantizeLinear(reader.read(8), 0, 1, 8),
  });

// ---------------------------------------------------------------------------
// Encode / decode.
// ---------------------------------------------------------------------------

const base64UrlEncode = (bytes: Uint8Array): string => {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
};

const base64UrlDecode = (payload: string): Uint8Array => {
  if (payload.length % 4 === 1) throw new Error("Invalid Base64URL payload.");
  const base64 = payload.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

/**
 * Rejects an enum value that is not present in the given choice list. Used for
 * both encode-time validation and the post-decode invariant check, so an
 * unknown value is never silently remapped to another entry.
 */
const validateEnum = <T>(
  choices: readonly T[],
  value: T,
  label: string,
): void => {
  if (!choices.includes(value)) {
    throw new Error(`Recipe is invalid: unsupported ${label}.`);
  }
};

/**
 * Encodes an enum value to its index, refusing to silently write an invalid
 * value (which would otherwise become all-ones bits and corrupt the payload).
 */
const encodeEnum = <T>(
  choices: readonly T[],
  value: T,
  label: string,
): number => {
  validateEnum(choices, value, label);
  return choices.indexOf(value);
};

const assertFinite = (value: number, label: string): void => {
  if (!Number.isFinite(value)) {
    throw new Error(`Recipe is invalid: ${label} must be finite.`);
  }
};

const assertInRange = (
  value: number,
  minimum: number,
  maximum: number,
  label: string,
): void => {
  assertFinite(value, label);
  if (value < minimum || value > maximum) {
    throw new Error(
      `Recipe is invalid: ${label} must be between ${String(minimum)} and ${String(maximum)}.`,
    );
  }
};

const assertRgbChannel = (value: number, label: string): void => {
  assertInRange(value, 0, 1, label);
};

const validateContactAngle = (angleDegrees: number): void => {
  assertFinite(angleDegrees, "bottom contact angle");
  if (
    angleDegrees < CONTACT_ANGLE_MIN_DEGREES ||
    angleDegrees > CONTACT_ANGLE_MAX_DEGREES
  ) {
    throw new Error(
      `Recipe is invalid: bottom contact angle must be between ${CONTACT_ANGLE_MIN_DEGREES} and ${CONTACT_ANGLE_MAX_DEGREES} degrees.`,
    );
  }
  const index =
    (angleDegrees - CONTACT_ANGLE_MIN_DEGREES) / CONTACT_ANGLE_STEP_DEGREES;
  if (!Number.isInteger(index)) {
    throw new Error(
      "Recipe is invalid: bottom contact angle must be a multiple of 5 degrees.",
    );
  }
};

const validatePhysical = (physical: SharePhysicalParameters): void => {
  assertInRange(physical.heaterCenterX, 0.1, 0.9, "heater center X");
  assertInRange(physical.heaterWidth, 0.1, 0.9, "heater width");
  assertInRange(physical.heaterTemperature, 0.6, 1, "heater temperature");
  assertInRange(physical.sideTemperature, 0, 0.6, "side temperature");
  assertInRange(physical.heaterResponseTime, 0, 600, "heater response time");
  assertInRange(physical.coolingResponseTime, 0, 600, "cooling response time");
  assertInRange(
    physical.carrierThermalDiffusivity,
    0.005,
    0.2,
    "carrier thermal diffusivity",
  );
  assertInRange(
    physical.waxThermalDiffusivity,
    0.005,
    0.2,
    "wax thermal diffusivity",
  );
  assertInRange(physical.buoyancyStrength, 5e-5, 5e-3, "buoyancy strength");
  assertInRange(physical.surfaceTension, 0, 0.02, "surface tension");
  validateContactAngle(physical.bottomContactAngleDegrees);
  assertInRange(
    physical.waxLayerHeightFraction,
    0.05,
    0.5,
    "wax layer height fraction",
  );
  assertInRange(physical.initialTemperature, 0, 1, "initial temperature");
  assertInRange(
    physical.carrierRelaxationTime,
    0.51,
    2,
    "carrier relaxation time",
  );
  assertInRange(physical.waxRelaxationTime, 0.51, 2, "wax relaxation time");
};

const validateNumerical = (numerical: ShareNumericalParameters): void => {
  validateEnum(TIME_SCALE_CHOICES, numerical.timeScale, "time scale");
  validateEnum(
    RETIMING_CHOICES,
    numerical.retimingMultiplier,
    "retiming multiplier",
  );
  validateEnum(
    TRANSPORT_SCHEMES,
    numerical.temperatureTransportScheme,
    "temperature transport scheme",
  );
  validateEnum(
    PRECISIONS,
    numerical.distributionPrecision,
    "distribution precision",
  );
  validateEnum(
    WETTING_MODELS,
    numerical.bottomWettingModel,
    "bottom wetting model",
  );
  validateEnum(
    PROJECTION_INTERVALS,
    numerical.waxMassProjectionInterval,
    "mass projection interval",
  );
  if (typeof numerical.thermalCflDiagnosticsEnabled !== "boolean") {
    throw new Error(
      "Recipe is invalid: thermal CFL diagnostics flag must be a boolean.",
    );
  }
  validateEnum(
    SUBSTEP_MODES,
    numerical.temperatureSubstepsMode,
    "temperature substeps mode",
  );
  validateEnum(
    TEMPERATURE_SUBSTEP_CHOICES,
    numerical.manualTemperatureSubsteps,
    "temperature substeps",
  );
  assertInRange(numerical.thermalCflTarget, 0.5, 1, "thermal CFL target");
};

const validatePerturbation = (setup: ShareSimulationSetup): void => {
  validateEnum(
    INITIAL_PERTURBATION_MODES,
    setup.initialPerturbationMode,
    "initial perturbation mode",
  );
  validateEnum(
    PERTURBATION_AMPLITUDE_CHOICES,
    setup.initialPerturbationAmplitude,
    "initial perturbation amplitude",
  );
  const base = setup.physical.initialTemperature;
  if (
    base - setup.initialPerturbationAmplitude < 0 ||
    base + setup.initialPerturbationAmplitude > 1
  ) {
    throw new Error(
      "Recipe is invalid: initial perturbation amplitude pushes temperature outside [0, 1].",
    );
  }
};

const validateVisual = (visual: VisualSettings): void => {
  assertRgbChannel(visual.carrierColor.r, "carrier color red");
  assertRgbChannel(visual.carrierColor.g, "carrier color green");
  assertRgbChannel(visual.carrierColor.b, "carrier color blue");
  assertRgbChannel(visual.waxColor.r, "wax color red");
  assertRgbChannel(visual.waxColor.g, "wax color green");
  assertRgbChannel(visual.waxColor.b, "wax color blue");
  assertRgbChannel(visual.backgroundColor.r, "background color red");
  assertRgbChannel(visual.backgroundColor.g, "background color green");
  assertRgbChannel(visual.backgroundColor.b, "background color blue");
  assertRgbChannel(visual.interfaceColor.r, "interface color red");
  assertRgbChannel(visual.interfaceColor.g, "interface color green");
  assertRgbChannel(visual.interfaceColor.b, "interface color blue");
  assertInRange(visual.contourOpacity, 0, 1, "contour opacity");
  assertInRange(visual.contourWidthPx, 0, 4, "contour width");
  assertInRange(visual.visualEdge, 0, 1, "visual edge");
  assertInRange(visual.temperatureTint, 0, 1, "temperature tint");
};

/**
 * Validates every field of a recipe. Called before encoding and again after
 * decoding so both directions enforce the same invariants. Non-finite,
 * out-of-range, or unknown values are rejected with an explanatory error
 * rather than being clamped or remapped.
 */
const validateShareRecipe = (recipe: ShareRecipe): void => {
  if (recipe.schemaVersion !== SHARE_RECIPE_SCHEMA_VERSION) {
    throw new Error(
      `Recipe is invalid: unsupported schema version ${String(recipe.schemaVersion)}.`,
    );
  }
  if (
    !Number.isInteger(recipe.featureFlags) ||
    recipe.featureFlags < 0 ||
    (recipe.featureFlags & ~KNOWN_SHARE_FEATURE_FLAGS) !== 0
  ) {
    throw new Error("Recipe is invalid: unsupported feature flags.");
  }
  validateEnum(MODES, recipe.mode, "mode");

  const setup = recipe.setup;
  if (
    !Number.isInteger(setup.seed) ||
    setup.seed < 0 ||
    setup.seed > 0xffffffff
  ) {
    throw new Error(
      "Recipe is invalid: seed must be an unsigned 32-bit integer.",
    );
  }
  validateEnum(INIT_PRESETS, setup.proceduralInitPreset, "init preset");
  validateEnum(QUALITY_TIERS, setup.qualityTier, "quality tier");
  if (setup.qualityTier === "low") {
    if (setup.veryLowPreset !== null) {
      throw new Error(
        "Recipe is invalid: Low tier cannot carry a Very Low preset.",
      );
    }
  } else {
    if (setup.veryLowPreset === null) {
      throw new Error(
        "Recipe is invalid: Very Low tier requires a Very Low preset.",
      );
    }
    validateEnum(VERY_LOW_PRESETS, setup.veryLowPreset, "Very Low preset");
  }

  validatePhysical(setup.physical);
  validatePerturbation(setup);
  validateNumerical(setup.numerical);
  validateVisual(recipe.visual);
};

const encodeBits = (recipe: ShareRecipe, includeVisual: boolean): string => {
  validateShareRecipe(recipe);

  const writer = new BitWriter();
  writer.write(recipe.schemaVersion, 4);
  writer.write(recipe.featureFlags, 8);
  writer.write(encodeEnum(MODES, recipe.mode, "mode"), 2);
  writer.write(includeVisual ? 1 : 0, 1);

  const setup = recipe.setup;
  writer.write(setup.seed >>> 0, 32);
  writer.write(
    encodeEnum(INIT_PRESETS, setup.proceduralInitPreset, "init preset"),
    2,
  );
  writer.write(encodeEnum(QUALITY_TIERS, setup.qualityTier, "quality tier"), 1);
  writer.write(
    setup.veryLowPreset === null
      ? 0
      : encodeEnum(VERY_LOW_PRESETS, setup.veryLowPreset, "Very Low preset") +
          1,
    2,
  );
  writer.write(
    encodeEnum(
      INITIAL_PERTURBATION_MODES,
      setup.initialPerturbationMode,
      "initial perturbation mode",
    ),
    1,
  );
  writer.write(
    encodeEnum(
      PERTURBATION_AMPLITUDE_CHOICES,
      setup.initialPerturbationAmplitude,
      "initial perturbation amplitude",
    ),
    3,
  );

  const numerical = setup.numerical;
  writer.write(
    encodeEnum(TIME_SCALE_CHOICES, numerical.timeScale, "time scale"),
    4,
  );
  writer.write(
    encodeEnum(
      RETIMING_CHOICES,
      numerical.retimingMultiplier,
      "retiming multiplier",
    ),
    2,
  );
  writer.write(
    encodeEnum(
      TRANSPORT_SCHEMES,
      numerical.temperatureTransportScheme,
      "temperature transport scheme",
    ),
    1,
  );
  writer.write(
    encodeEnum(
      PRECISIONS,
      numerical.distributionPrecision,
      "distribution precision",
    ),
    1,
  );
  writer.write(
    encodeEnum(WETTING_MODELS, numerical.bottomWettingModel, "wetting model"),
    2,
  );
  writer.write(
    encodeEnum(
      PROJECTION_INTERVALS,
      numerical.waxMassProjectionInterval,
      "projection interval",
    ),
    2,
  );
  writer.write(numerical.thermalCflDiagnosticsEnabled ? 1 : 0, 1);
  writer.write(
    encodeEnum(
      SUBSTEP_MODES,
      numerical.temperatureSubstepsMode,
      "temperature substeps mode",
    ),
    1,
  );
  writer.write(
    encodeEnum(
      TEMPERATURE_SUBSTEP_CHOICES,
      numerical.manualTemperatureSubsteps,
      "temperature substeps",
    ),
    3,
  );
  writer.write(quantizeLinear(numerical.thermalCflTarget, 0.5, 1, 8), 8);

  writePhysical(writer, setup.physical);
  if (includeVisual) writeVisual(writer, recipe.visual);

  const body = writer.toBytes();
  const checksum = crc32(body);
  const out = new Uint8Array(body.length + 4);
  out.set(body, 0);
  new DataView(out.buffer).setUint32(body.length, checksum, false);
  return base64UrlEncode(out);
};

const decodeBits = (
  payload: string,
): { recipe: ShareRecipe; hasVisual: boolean } => {
  const bytes = base64UrlDecode(payload);
  if (bytes.length < 5) throw new Error("Recipe payload is truncated.");
  const body = bytes.subarray(0, bytes.length - 4);
  const checksumOffset = bytes.length - 4;
  const expectedChecksum = new DataView(
    bytes.buffer,
    bytes.byteOffset + checksumOffset,
    4,
  ).getUint32(0, false);
  if (crc32(body) !== expectedChecksum) {
    throw new Error("Recipe checksum mismatch; payload may be corrupted.");
  }

  const reader = new BitReader(body);
  const schemaVersion = reader.read(4);
  if (schemaVersion !== 1 && schemaVersion !== SHARE_RECIPE_SCHEMA_VERSION) {
    throw new Error(
      `Unsupported recipe schema version: ${String(schemaVersion)}.`,
    );
  }
  const featureFlags = reader.read(8);
  if ((featureFlags & ~KNOWN_SHARE_FEATURE_FLAGS) !== 0) {
    throw new Error("Recipe uses unsupported feature flags.");
  }
  const modeIndex = reader.read(2);
  const mode = MODES[modeIndex];
  if (mode === undefined) throw new Error("Recipe mode is out of range.");
  const hasVisual = reader.read(1) === 1;

  const seed = reader.read(32);
  const initIndex = reader.read(2);
  const proceduralInitPreset = INIT_PRESETS[initIndex];
  if (proceduralInitPreset === undefined) {
    throw new Error("Recipe initialization preset is out of range.");
  }
  const qualityTier: ShareQualityTier =
    reader.read(1) === 1 ? "very-low" : "low";
  const presetIndex = reader.read(2);
  let veryLowPreset: ShareVeryLowPreset | null;
  if (presetIndex === 0) {
    veryLowPreset = null;
  } else {
    const preset = VERY_LOW_PRESETS[presetIndex - 1];
    if (preset === undefined) {
      throw new Error(
        "Recipe is invalid: Very Low preset index is out of range.",
      );
    }
    veryLowPreset = preset;
  }
  if (qualityTier === "low" && veryLowPreset !== null) {
    throw new Error(
      "Recipe is invalid: Low tier cannot carry a Very Low preset.",
    );
  }
  if (qualityTier === "very-low" && veryLowPreset === null) {
    throw new Error(
      "Recipe is invalid: Very Low tier requires a Very Low preset.",
    );
  }

  // Seeded-thermal perturbation fields exist only in schema v2. A schema v1
  // payload explicitly migrates to mode "off" with zero amplitude, so existing
  // public URLs never acquire seed-dependent asymmetry.
  let initialPerturbationMode: InitialPerturbationMode;
  let initialPerturbationAmplitude: PerturbationAmplitude;
  if (schemaVersion === 1) {
    initialPerturbationMode = "off";
    initialPerturbationAmplitude = 0;
  } else {
    const perturbationModeIndex = reader.read(1);
    initialPerturbationMode =
      INITIAL_PERTURBATION_MODES[perturbationModeIndex] ?? "off";
    if (INITIAL_PERTURBATION_MODES[perturbationModeIndex] === undefined) {
      throw new Error("Initial perturbation mode is out of range.");
    }
    const amplitudeIndex = reader.read(3);
    initialPerturbationAmplitude =
      PERTURBATION_AMPLITUDE_CHOICES[amplitudeIndex] ?? 0;
    if (PERTURBATION_AMPLITUDE_CHOICES[amplitudeIndex] === undefined) {
      throw new Error("Initial perturbation amplitude is out of range.");
    }
  }

  const timeScaleIndex = reader.read(4);
  const timeScale = TIME_SCALE_CHOICES[timeScaleIndex];
  if (timeScale === undefined) throw new Error("Time scale is out of range.");
  const retimingIndex = reader.read(2);
  const retimingMultiplier = RETIMING_CHOICES[retimingIndex];
  if (retimingMultiplier === undefined) {
    throw new Error("Retiming multiplier is out of range.");
  }
  const temperatureTransportScheme: ShareTemperatureTransportScheme =
    reader.read(1) === 1 ? "semi-lagrangian" : "upwind";
  const distributionPrecision: ShareDistributionPrecision =
    reader.read(1) === 1 ? "f16" : "f32";
  const wettingIndex = reader.read(2);
  const bottomWettingModel = WETTING_MODELS[wettingIndex];
  if (bottomWettingModel === undefined) {
    throw new Error("Bottom wetting model is out of range.");
  }
  const projectionIndex = reader.read(2);
  const waxMassProjectionInterval = PROJECTION_INTERVALS[projectionIndex];
  if (waxMassProjectionInterval === undefined) {
    throw new Error("Mass projection interval is out of range.");
  }
  const thermalCflDiagnosticsEnabled = reader.read(1) === 1;
  const temperatureSubstepsMode = reader.read(1) === 1 ? "manual" : "auto";
  const substepIndex = reader.read(3);
  const manualTemperatureSubsteps = TEMPERATURE_SUBSTEP_CHOICES[substepIndex];
  if (manualTemperatureSubsteps === undefined) {
    throw new Error("Temperature substeps are out of range.");
  }
  const thermalCflTarget = roundToStep(
    dequantizeLinear(reader.read(8), 0.5, 1, 8),
    0.01,
  );

  const physical = readPhysical(reader);

  // Visual section is optional in the binary and flagged in the header.
  const visual: VisualSettings = hasVisual
    ? readVisual(reader)
    : DEFAULT_VISUAL_SETTINGS;
  if (!reader.isAtCleanEnd()) {
    throw new Error(
      "Recipe is invalid: trailing data or non-zero padding bits.",
    );
  }

  const recipe: ShareRecipe = {
    schemaVersion: 2,
    featureFlags,
    mode,
    setup: {
      seed,
      proceduralInitPreset,
      initialPerturbationMode,
      initialPerturbationAmplitude,
      qualityTier,
      veryLowPreset,
      physical,
      numerical: {
        timeScale,
        retimingMultiplier,
        temperatureTransportScheme,
        distributionPrecision,
        bottomWettingModel,
        waxMassProjectionInterval,
        thermalCflDiagnosticsEnabled,
        temperatureSubstepsMode,
        manualTemperatureSubsteps,
        thermalCflTarget,
      },
    },
    visual,
  };
  validateShareRecipe(recipe);
  return { recipe, hasVisual };
};

/** Encodes a full Share payload (behavior + appearance). */
export const encodeShareRecipe = (recipe: ShareRecipe): string =>
  encodeBits(recipe, true);

/** Encodes a setup-only payload (behavior, no visual section). */
export const encodeSetupParameters = (recipe: ShareRecipe): string =>
  encodeBits(recipe, false);

/** Atomically decodes a Share payload; throws on any malformed input. */
export const decodeShareRecipe = (payload: string): ShareRecipe =>
  decodeBits(payload).recipe;

/** Decodes and reports whether the payload carried a visual section. */
export const decodeShareRecipeWithVisualFlag = (
  payload: string,
): { recipe: ShareRecipe; hasVisual: boolean } => decodeBits(payload);
