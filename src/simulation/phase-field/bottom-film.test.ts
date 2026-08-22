import { describe, expect, it } from "vitest";

import {
  bottomFilmMinimumPhase,
  computeBottomFilmProjection,
  pinBottomFilmCore,
} from "./bottom-film";

const sum = (values: ArrayLike<number>): number => {
  let total = 0;
  for (let i = 0; i < values.length; i += 1) total += values[i] ?? 0;
  return total;
};

// A 8x12 grid, y increases downward, bottom two rows are the pinned core.
const width = 8;
const height = 12;
const W = 6;

const makePhase = (): Float32Array<ArrayBuffer> => {
  const phase = new Float32Array(width * height);
  // Carrier everywhere.
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) phase[y * width + x] = 0;
  }
  // Pin the bottom two rows to 1.
  pinBottomFilmCore(phase, width, height, 2);
  return phase;
};

describe("bottomFilmMinimumPhase", () => {
  it("pins the core and decays smoothly to zero above it", () => {
    expect(bottomFilmMinimumPhase(0, 2, W)).toBe(1);
    expect(bottomFilmMinimumPhase(1, 2, W)).toBe(1);
    expect(bottomFilmMinimumPhase(2, 2, W)).toBeCloseTo(0.5, 5);
    expect(bottomFilmMinimumPhase(2 + W, 2, W)).toBeLessThan(0.05);
    expect(bottomFilmMinimumPhase(2 + 2 * W, 2, W)).toBeLessThan(0.001);
  });

  it("rejects invalid inputs", () => {
    expect(() => bottomFilmMinimumPhase(0, 0, W)).toThrow();
    expect(() => bottomFilmMinimumPhase(0, 2, 0)).toThrow();
    expect(() => bottomFilmMinimumPhase(Number.NaN, 2, W)).toThrow();
  });
});

describe("pinBottomFilmCore", () => {
  it("keeps the bottom core at exactly phi=1", () => {
    const phase = makePhase();
    for (let y = height - 2; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        expect(phase[y * width + x]).toBe(1);
      }
    }
  });

  it("does not touch rows above the core", () => {
    const phase = makePhase();
    phase[0] = 0.4;
    pinBottomFilmCore(phase, width, height, 2);
    expect(phase[0]).toBeCloseTo(0.4, 6);
  });
});

describe("computeBottomFilmProjection", () => {
  it("refills only the deficit without removing excess bottom Wax", () => {
    const phase = makePhase();
    // A transition cell already above its minimum must not be reduced.
    const aboveMinimumY = height - 3; // distance 2
    phase[aboveMinimumY * width + 0] = 0.8;
    const before = phase[aboveMinimumY * width + 0] ?? 0;
    const target = sum(phase) + 1;
    const result = computeBottomFilmProjection(
      phase,
      width,
      height,
      target,
      2,
      W,
    );
    expect(result.corrected[aboveMinimumY * width + 0]).toBeGreaterThanOrEqual(
      before,
    );
    expect(result.bottomDeficit).toBeGreaterThan(0);
  });

  it("sums bottom refill and interface transfer to the total error", () => {
    const phase = makePhase();
    // Erode one transition cell below its minimum to create a deficit.
    const transitionY = height - 3;
    phase[transitionY * width + 0] = 0;
    const target = sum(phase) + 2;
    const result = computeBottomFilmProjection(
      phase,
      width,
      height,
      target,
      2,
      W,
    );
    const applied =
      result.bottomRefillApplied + result.interfaceTransferApplied;
    expect(applied + result.unappliedResidual).toBeCloseTo(result.error, 5);
  });

  it("removes an equal amount from the interface when E=0 and D>0", () => {
    const phase = makePhase();
    // Create a surplus away from the film, then erode the transition.
    phase[0] = 0.6;
    const transitionY = height - 3;
    phase[transitionY * width + 0] = 0;
    const target = sum(phase); // E = 0
    const result = computeBottomFilmProjection(
      phase,
      width,
      height,
      target,
      2,
      W,
    );
    expect(result.error).toBeCloseTo(0, 5);
    expect(result.bottomRefillApplied).toBeCloseTo(
      -result.interfaceTransferApplied,
      4,
    );
  });

  it("scales both sides consistently and leaves a residual when interface weight is insufficient", () => {
    const phase = makePhase();
    // No interface anywhere: q is zero except the pinned core.
    for (let i = 0; i < phase.length; i += 1)
      phase[i] = phase[i]! === 1 ? 1 : 0;
    const transitionY = height - 3;
    phase[transitionY * width + 0] = 0; // deficit at the transition
    const target = sum(phase) + 5; // large surplus request
    const result = computeBottomFilmProjection(
      phase,
      width,
      height,
      target,
      2,
      W,
    );
    expect(result.addWeight).toBe(0);
    expect(result.scale).toBe(0);
    expect(result.bottomRefillApplied).toBe(0);
    expect(result.unappliedResidual).toBeCloseTo(result.error, 5);
  });

  it("excludes the bottom film band from interface redistribution", () => {
    const phase = makePhase();
    // Interface exists only in the film band (distance 2 transition).
    for (let i = 0; i < phase.length; i += 1)
      phase[i] = phase[i]! === 1 ? 1 : 0;
    const transitionY = height - 3;
    phase[transitionY * width + 0] = 0.5; // q > 0 inside the film band
    const result = computeBottomFilmProjection(
      phase,
      width,
      height,
      sum(phase) - 0.2,
      2,
      W,
    );
    // The only interface sits in the film band, so interface add/remove weight is zero.
    expect(result.addWeight).toBe(0);
    expect(result.removeWeight).toBe(0);
  });
});
