/**
 * Distribution storage precision for the D2Q9 populations.
 *
 * The canonical path stores and computes everything in f32. The experimental
 * mixed-precision path stores only the D2Q9 distribution buffers in f16 and
 * converts between f16 and f32 at load/store. All reconstruction, collision,
 * equilibrium, phase, temperature, compensation, and projection arithmetic
 * stays f32.
 */
export type DistributionPrecision = "f32" | "f16";

export const isDistributionPrecision = (
  value: string,
): value is DistributionPrecision => value === "f32" || value === "f16";

export interface DistributionStorageWgsl {
  /** Module-level WGSL directive (empty for f32, "enable f16;" for f16). */
  readonly enableDirective: string;
  /** WGSL storage type for distribution buffers. */
  readonly arrayType: string;
  /** WGSL expression that loads a stored distribution as f32. */
  readonly load: (arrayName: string, indexExpression: string) => string;
  /** WGSL statement that stores an f32 value into a distribution slot. */
  readonly store: (
    arrayName: string,
    indexExpression: string,
    valueExpression: string,
  ) => string;
  /** Bytes consumed by a single distribution value in storage. */
  readonly bytesPerValue: 2 | 4;
}

export const distributionStorageWgsl = (
  precision: DistributionPrecision,
): DistributionStorageWgsl =>
  precision === "f16"
    ? {
        enableDirective: "enable f16;",
        arrayType: "array<f16>",
        load: (arrayName, indexExpression) =>
          `f32(${arrayName}[${indexExpression}])`,
        store: (arrayName, indexExpression, valueExpression) =>
          `${arrayName}[${indexExpression}] = f16(${valueExpression});`,
        bytesPerValue: 2,
      }
    : {
        enableDirective: "",
        arrayType: "array<f32>",
        load: (arrayName, indexExpression) =>
          `${arrayName}[${indexExpression}]`,
        store: (arrayName, indexExpression, valueExpression) =>
          `${arrayName}[${indexExpression}] = ${valueExpression};`,
        bytesPerValue: 4,
      };

/**
 * Encodes a single f32 value as a 16-bit IEEE 754 half-precision integer.
 * Used only for the initial equilibrium write to f16 storage buffers; GPU
 * arithmetic in the f16 path is performed in f32 and converted back with WGSL
 * f16() at store time.
 */
export const float32ToFloat16Bits = (value: number): number => {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  f32[0] = value;
  const bits = u32[0] ?? 0;
  const sign = (bits >>> 16) & 0x8000;
  const exponent = (bits >>> 23) & 0xff;
  const mantissa = bits & 0x7fffff;

  if (exponent === 0xff) {
    // Infinity or NaN.
    return mantissa !== 0 ? sign | 0x7e00 : sign | 0x7c00;
  }

  const halfExponent = exponent - 127 + 15;
  if (halfExponent >= 0x1f) {
    // Overflow to infinity.
    return sign | 0x7c00;
  }

  if (halfExponent <= 0) {
    // Zero or subnormal.
    if (halfExponent < -10) {
      return sign;
    }
    const implicit = mantissa | 0x800000;
    const shift = 14 - halfExponent;
    const halfMantissa = implicit >>> shift;
    const remainder = implicit & ((1 << shift) - 1);
    const halfway = 1 << (shift - 1);
    let rounded = halfMantissa;
    if (
      remainder > halfway ||
      (remainder === halfway && (halfMantissa & 1) === 1)
    ) {
      rounded += 1;
    }
    return sign | (rounded & 0x7fff);
  }

  // Normal.
  const halfMantissa = mantissa >>> 13;
  const remainder = mantissa & 0x1fff;
  let rounded = halfMantissa;
  if (
    remainder > 0x1000 ||
    (remainder === 0x1000 && (halfMantissa & 1) === 1)
  ) {
    rounded += 1;
    if (rounded === 0x400) {
      return sign | ((halfExponent + 1) << 10);
    }
  }
  return sign | (halfExponent << 10) | rounded;
};

/**
 * Encodes equilibrium f32 distributions into the array layout expected by the
 * distribution storage buffers. f32 returns the same Float32Array; f16 returns
 * a Uint16Array of half-precision bits.
 */
export const encodeDistributionStorage = (
  values: Float32Array<ArrayBuffer>,
  precision: DistributionPrecision,
): Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer> => {
  if (precision === "f32") {
    return values;
  }
  const encoded = new Uint16Array(values.length);
  for (let index = 0; index < values.length; index += 1) {
    encoded[index] = float32ToFloat16Bits(values[index] ?? 0);
  }
  return encoded;
};
