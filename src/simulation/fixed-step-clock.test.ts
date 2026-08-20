import { describe, expect, it } from "vitest";

import { FixedStepClock } from "./fixed-step-clock";

const createClock = (): FixedStepClock =>
  new FixedStepClock({
    timestepSeconds: 1 / 60,
    maxStepsPerFrame: 3,
    maxFrameDeltaSeconds: 0.1,
  });

describe("FixedStepClock", () => {
  it("advances independently of display-frame duration", () => {
    const clock = createClock();
    clock.reset(1_000);

    expect(clock.advance(1_008)).toBe(0);
    expect(clock.advance(1_017)).toBe(1);
    expect(clock.advance(1_034)).toBe(1);
  });

  it("bounds catch-up after a long suspension", () => {
    const clock = createClock();
    clock.reset(0);

    expect(clock.advance(60_000)).toBe(3);
    expect(clock.remainderSeconds).toBeLessThanOrEqual(1 / 60);
    expect(clock.advance(60_000)).toBeLessThanOrEqual(1);
  });

  it("ignores a backwards clock adjustment", () => {
    const clock = createClock();
    clock.reset(1_000);

    expect(clock.advance(900)).toBe(0);
    expect(clock.remainderSeconds).toBe(0);
  });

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
