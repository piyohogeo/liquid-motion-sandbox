import { describe, expect, it } from "vitest";

import { FixedStepClock } from "./fixed-step-clock";

const createClock = (maxStepsPerFrame = 16): FixedStepClock =>
  new FixedStepClock({
    timestepSeconds: 1 / 60,
    maxStepsPerFrame,
    maxFrameDeltaSeconds: 0.1,
  });

const runFrames = (
  clock: FixedStepClock,
  framesPerSecond: number,
  durationSeconds: number,
): number => {
  let steps = 0;
  for (let frame = 1; frame <= framesPerSecond * durationSeconds; frame += 1) {
    steps += clock.advance((frame * 1000) / framesPerSecond);
  }
  return steps;
};

describe("FixedStepClock", () => {
  it("keeps 1x behavior compatible with the fixed 60 Hz step", () => {
    const clock = createClock(3);
    clock.reset(1_000);

    expect(clock.advance(1_008)).toBe(0);
    expect(clock.advance(1_017)).toBe(1);
    expect(clock.advance(1_034)).toBe(1);
  });

  it.each([0.5, 2, 4, 8, 16, 32, 64, 128, 256])(
    "advances the requested fixed-step physical time at %sx",
    (timeScale) => {
      const clock = createClock(256);
      clock.reset(0);
      clock.setTimeScale(timeScale, 0);
      expect(
        Math.abs(runFrames(clock, 60, 2) - 120 * timeScale),
      ).toBeLessThanOrEqual(1);
    },
  );

  it.each([30, 60, 120, 144])(
    "schedules 64x at %s display FPS with a 256-step Phase 3 cap",
    (framesPerSecond) => {
      const clock = createClock(256);
      clock.reset(0);
      clock.setTimeScale(64, 0);
      expect(
        Math.abs(runFrames(clock, framesPerSecond, 1) - 60 * 64),
      ).toBeLessThanOrEqual(1);
    },
  );

  it("caps 64x catch-up at 256 steps after suspension", () => {
    const clock = createClock(256);
    clock.reset(0);
    clock.setTimeScale(64, 0);
    expect(clock.advance(60_000)).toBe(256);
    expect(clock.remainderSeconds).toBeLessThanOrEqual(1 / 60);
  });

  it.each([30, 60, 120, 144])(
    "reaches equivalent physical time at %s display FPS",
    (framesPerSecond) => {
      const clock = createClock();
      clock.reset(0);
      clock.setTimeScale(8, 0);
      expect(
        Math.abs(runFrames(clock, framesPerSecond, 2) - 960),
      ).toBeLessThanOrEqual(1);
    },
  );

  it("retains fractional accumulated time", () => {
    const clock = createClock();
    clock.reset(0);
    clock.setTimeScale(0.5, 0);

    expect(clock.advance(16)).toBe(0);
    expect(clock.remainderSeconds).toBeCloseTo(0.008, 8);
    expect(clock.advance(34)).toBe(1);
    expect(clock.remainderSeconds).toBeGreaterThan(0);
  });

  it("resets accumulated time when time scale changes", () => {
    const clock = createClock();
    clock.reset(0);
    expect(clock.advance(15)).toBe(0);
    expect(clock.remainderSeconds).toBeGreaterThan(0);

    clock.setTimeScale(4, 15);
    expect(clock.remainderSeconds).toBe(0);
    expect(clock.advance(15)).toBe(0);
    expect(clock.advance(32)).toBe(4);
  });

  it("supports 60 FPS and 30 FPS at 8x without exceeding 16 steps", () => {
    for (const [framesPerSecond, expectedSteps] of [
      [60, 8],
      [30, 16],
    ] as const) {
      const clock = createClock();
      clock.reset(0);
      clock.setTimeScale(8, 0);
      const steps = clock.advance(1000 / framesPerSecond);
      expect(steps).toBeCloseTo(expectedSteps, 0);
      expect(steps).toBeLessThanOrEqual(16);
    }
  });

  it("bounds catch-up and discards an unbounded backlog after suspension", () => {
    const clock = createClock();
    clock.reset(0);
    clock.setTimeScale(8, 0);

    expect(clock.advance(60_000)).toBe(16);
    expect(clock.remainderSeconds).toBeLessThanOrEqual(1 / 60);
    expect(clock.advance(60_000)).toBeLessThanOrEqual(1);
  });

  it("ignores a backwards clock adjustment", () => {
    const clock = createClock();
    clock.reset(1_000);

    expect(clock.advance(900)).toBe(0);
    expect(clock.remainderSeconds).toBe(0);
  });

  it("pause produces zero automatic steps and resume discards stopped time", () => {
    const clock = createClock();
    clock.reset(0);
    clock.setTimeScale(8, 0);
    clock.setPaused(true, 10);

    expect(clock.advance(10_000)).toBe(0);
    expect(clock.remainderSeconds).toBe(0);
    clock.setPaused(false, 10_000);
    expect(clock.advance(10_000)).toBe(0);
  });

  it("single step is exactly one fixed step at every time scale", () => {
    const clock = createClock();
    clock.reset(0);
    clock.setTimeScale(8, 0);
    clock.setPaused(true, 0);

    expect(clock.singleStep()).toBe(1);
    expect(clock.singleStep()).toBe(1);
    clock.setPaused(false, 0);
    expect(clock.singleStep()).toBe(0);
  });

  it.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY, 256.01])(
    "rejects invalid time scale %s",
    (timeScale) => {
      const clock = createClock();
      clock.reset(0);
      expect(() => clock.setTimeScale(timeScale, 0)).toThrow("Time scale");
    },
  );

  it("rejects invalid configuration", () => {
    expect(
      () =>
        new FixedStepClock({
          timestepSeconds: 0,
          maxStepsPerFrame: 3,
          maxFrameDeltaSeconds: 0.1,
        }),
    ).toThrow("finite and positive");
  });
});
