import { describe, expect, it } from "vitest";

import {
  computeWaxMassProjection,
  projectionDueAtStep,
  validateWaxMassProjectionInterval,
  waxMassProjectionStepCount,
  waxMassProjectionWeight,
} from "./wax-mass-projection";

const sum = (values: ArrayLike<number>): number => {
  let total = 0;
  for (let i = 0; i < values.length; i += 1) total += values[i] ?? 0;
  return total;
};

describe("waxMassProjectionWeight", () => {
  it("vanishes in pure phases and peaks at the interface", () => {
    expect(waxMassProjectionWeight(0)).toBe(0);
    expect(waxMassProjectionWeight(1)).toBe(0);
    expect(waxMassProjectionWeight(0.5)).toBe(1);
    expect(waxMassProjectionWeight(0.25)).toBeCloseTo(0.75, 12);
  });

  it("clamps only the weight input, not the stored field", () => {
    expect(waxMassProjectionWeight(-0.2)).toBe(0);
    expect(waxMassProjectionWeight(1.4)).toBe(0);
  });
});

describe("computeWaxMassProjection", () => {
  it("redistributes the total error through the interface weight", () => {
    const phase = new Float32Array([0, 0.5, 1, 0.25, 0.75]);
    const result = computeWaxMassProjection(phase, sum(phase) + 0.2);
    expect(result.applied).toBe(true);
    expect(result.mass).toBeCloseTo(sum(phase), 5);
    // Recovered mass equals the requested error to numerical precision.
    expect(sum(result.corrected) - result.mass).toBeCloseTo(0.2, 5);
  });

  it("leaves pure phase regions unchanged", () => {
    const phase = new Float32Array([0, 0, 0.5, 1, 1]);
    const result = computeWaxMassProjection(phase, sum(phase) - 0.1);
    expect(result.corrected[0]).toBe(0);
    expect(result.corrected[1]).toBe(0);
    expect(result.corrected[3]).toBe(1);
    expect(result.corrected[4]).toBe(1);
  });

  it("brings the post-projection mass toward the target within tolerance", () => {
    const phase = new Float32Array(512).fill(0.4);
    // Inject a localized interface so the weight is nonzero.
    phase[128] = 0.5;
    const target = sum(phase) + 0.075;
    const result = computeWaxMassProjection(phase, target);
    expect(Math.abs(sum(result.corrected) - target)).toBeLessThan(1e-5);
  });

  it("does nothing when the interface weight is zero", () => {
    const phase = new Float32Array([0, 0, 1, 1]);
    const result = computeWaxMassProjection(phase, sum(phase) + 3);
    expect(result.weight).toBe(0);
    expect(result.applied).toBe(false);
    expect([...result.corrected]).toEqual([...phase]);
  });

  it("rejects a non-finite target atomically", () => {
    expect(() => computeWaxMassProjection([0, 0.5, 1], Number.NaN)).toThrow();
  });
});

describe("projection interval", () => {
  it("maps off to no cadence and 8/16 to their step counts", () => {
    expect(waxMassProjectionStepCount("off")).toBeNull();
    expect(waxMassProjectionStepCount(8)).toBe(8);
    expect(waxMassProjectionStepCount(16)).toBe(16);
  });

  it("becomes due exactly at the configured interval", () => {
    expect(projectionDueAtStep("off", 999)).toBe(false);
    expect(projectionDueAtStep(8, 7)).toBe(false);
    expect(projectionDueAtStep(8, 8)).toBe(true);
    expect(projectionDueAtStep(16, 15)).toBe(false);
    expect(projectionDueAtStep(16, 16)).toBe(true);
  });

  it("accepts only off, 8, and 16", () => {
    expect(() => validateWaxMassProjectionInterval("off")).not.toThrow();
    expect(() => validateWaxMassProjectionInterval(8)).not.toThrow();
    expect(() => validateWaxMassProjectionInterval(16)).not.toThrow();
    expect(() => validateWaxMassProjectionInterval(4)).toThrow();
    expect(() => validateWaxMassProjectionInterval("on")).toThrow();
  });
});
