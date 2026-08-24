import { describe, expect, it } from "vitest";

import { FixedStepClock } from "../fixed-step-clock";
import {
  estimateStepMillisecondsFromCompletion,
  SubmissionGovernor,
  type SubmissionGovernorConfig,
} from "./submission-governor";

const config = (
  overrides: Partial<SubmissionGovernorConfig> = {},
): SubmissionGovernorConfig => ({
  maxInFlightSubmissions: 2,
  startupStepBudget: 8,
  maxStepsPerFrame: 256,
  interactiveGpuBudgetMilliseconds: 5,
  initialRenderOnlyFrames: 2,
  growMultiplier: 2,
  ...overrides,
});

const consumeStartup = (governor: SubmissionGovernor): void => {
  while (governor.consumeStartupFrame()) {
    // drain the startup phase
  }
};

describe("SubmissionGovernor", () => {
  it("keeps the in-flight count at or below the bound when work never resolves", () => {
    const governor = new SubmissionGovernor(config());
    governor.onSubmitted();
    governor.onSubmitted();
    expect(governor.inFlightCount).toBe(2);
    const decision = governor.decide(256, null);
    expect(decision.submit).toBe(false);
    expect(governor.inFlightCount).toBe(2);
  });

  it("refuses to submit while saturated", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    governor.onSubmitted();
    governor.onSubmitted();
    expect(governor.decide(64, 0.01)).toEqual({ submit: false, steps: 0 });
  });

  it("releases the counter on every finish signal and never goes negative", () => {
    const governor = new SubmissionGovernor(config());
    governor.onSubmitted();
    governor.onSubmitted();
    governor.onSubmissionFinished();
    governor.onSubmissionFinished();
    expect(governor.inFlightCount).toBe(0);
    // Redundant finish signals (e.g. resolve and reject both firing) are safe.
    governor.onSubmissionFinished();
    governor.onSubmissionFinished();
    expect(governor.inFlightCount).toBe(0);
  });

  it("renders the first frames with zero simulation", () => {
    const governor = new SubmissionGovernor(
      config({ initialRenderOnlyFrames: 2 }),
    );
    expect(governor.consumeStartupFrame()).toBe(true);
    expect(governor.consumeStartupFrame()).toBe(true);
    expect(governor.consumeStartupFrame()).toBe(false);
  });

  it("limits the first simulation batch to the startup budget", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    // No GPU measurement yet: the budget must stay conservative.
    const decision = governor.decide(256, null);
    expect(decision.submit).toBe(true);
    expect(decision.steps).toBeLessThanOrEqual(8);
    expect(decision.steps).toBeGreaterThan(0);
  });

  it("shrinks the budget when measured GPU time exceeds the interactive budget", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    // A fast measurement grows the budget toward the ceiling.
    for (let i = 0; i < 10; i += 1) {
      governor.decide(256, 0.01);
      governor.onSubmitted();
      governor.onSubmissionFinished();
    }
    expect(governor.stepBudget).toBeGreaterThan(64);
    // 0.5 ms/step fits only floor(5 / 0.5) = 10 steps in the budget.
    governor.decide(256, 0.5);
    expect(governor.stepBudget).toBeLessThanOrEqual(10);
    expect(governor.stepBudget).toBeGreaterThanOrEqual(8);
  });

  it("grows the budget stepwise to the ceiling when the GPU keeps up", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    let previous = governor.stepBudget;
    for (let i = 0; i < 12; i += 1) {
      governor.decide(256, 0.01);
      governor.onSubmitted();
      governor.onSubmissionFinished();
      if (governor.stepBudget > previous) {
        expect(governor.stepBudget).toBeLessThanOrEqual(previous * 2);
      }
      previous = governor.stepBudget;
    }
    expect(governor.stepBudget).toBe(256);
  });

  it("shrinks to a single step when one step exceeds the budget", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    for (let i = 0; i < 10; i += 1) {
      governor.decide(256, 0.01);
      governor.onSubmitted();
      governor.onSubmissionFinished();
    }
    expect(governor.stepBudget).toBe(256);
    // 60 ms/step does not fit the 5 ms budget even once; one indivisible step
    // remains the minimum batch.
    governor.decide(256, 60);
    expect(governor.stepBudget).toBe(1);
  });

  it("ramps toward the hard ceiling in maximum-throughput mode", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    governor.setInteractiveGpuBudgetMilliseconds(null);
    for (let i = 0; i < 12; i += 1) {
      governor.decide(256, 60);
      governor.onSubmitted();
      governor.onSubmissionFinished();
    }
    expect(governor.stepBudget).toBe(256);
  });

  it("applies a runtime budget change on the next decide", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    for (let i = 0; i < 10; i += 1) {
      governor.decide(256, 0.01);
      governor.onSubmitted();
      governor.onSubmissionFinished();
    }
    expect(governor.stepBudget).toBe(256);
    // A 1 ms budget fits floor(1 / 0.01) = 100 steps at the measured speed.
    governor.setInteractiveGpuBudgetMilliseconds(1);
    governor.decide(256, 0.01);
    expect(governor.stepBudget).toBe(100);
  });

  it("rejects an invalid runtime budget", () => {
    const governor = new SubmissionGovernor(config());
    expect(() => governor.setInteractiveGpuBudgetMilliseconds(0)).toThrow();
    expect(() => governor.setInteractiveGpuBudgetMilliseconds(-1)).toThrow();
    expect(() =>
      governor.setInteractiveGpuBudgetMilliseconds(Number.NaN),
    ).toThrow();
  });

  it("returns to the startup budget and re-arms render-only frames on reset", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    for (let i = 0; i < 10; i += 1) {
      governor.decide(256, 0.01);
      governor.onSubmitted();
      governor.onSubmissionFinished();
    }
    expect(governor.stepBudget).toBe(256);
    governor.reset();
    expect(governor.stepBudget).toBe(8);
    expect(governor.isInRenderOnlyStartup).toBe(true);
    expect(governor.consumeStartupFrame()).toBe(true);
  });

  it("grows using a queue-completion fallback when timestamps are unavailable", () => {
    const governor = new SubmissionGovernor(
      config({ interactiveGpuBudgetMilliseconds: 50 }),
    );
    consumeStartup(governor);
    // No timestamp query: the solver supplies a conservative queue-completion
    // estimate (10 ms completion for an 8-step batch -> 1.25 ms/step).
    const fallback = estimateStepMillisecondsFromCompletion(10, 8);
    expect(fallback).toBe(1.25);
    for (let i = 0; i < 12; i += 1) {
      governor.decide(256, fallback);
      governor.onSubmitted();
      governor.onSubmissionFinished();
    }
    // floor(50 / 1.25) = 40 steps fit; growth stops there rather than stalling
    // at the startup budget.
    expect(governor.stepBudget).toBe(40);
  });

  it("shrinks toward the fallback estimate when the GPU slows down", () => {
    const governor = new SubmissionGovernor(
      config({ interactiveGpuBudgetMilliseconds: 50 }),
    );
    consumeStartup(governor);
    for (let i = 0; i < 10; i += 1) {
      governor.decide(256, 0.1);
      governor.onSubmitted();
      governor.onSubmissionFinished();
    }
    expect(governor.stepBudget).toBe(256);
    // A slow completion: 20 ms for a single step -> 20 ms/step -> fit 2 steps.
    const slow = estimateStepMillisecondsFromCompletion(20, 1);
    governor.decide(256, slow);
    expect(governor.stepBudget).toBe(2);
  });

  it("holds a requested single step while saturated and runs it once when space frees", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    governor.onSubmitted();
    governor.onSubmitted();
    expect(governor.decide(1, null).submit).toBe(false);
    governor.onSubmissionFinished();
    const decision = governor.decide(1, null);
    expect(decision.submit).toBe(true);
    expect(decision.steps).toBe(1);
  });

  it("does not submit a presentation-only frame while saturated, but does when free", () => {
    const governor = new SubmissionGovernor(config());
    consumeStartup(governor);
    governor.onSubmitted();
    governor.onSubmitted();
    // Paused render: requested steps are 0, but the saturated queue blocks it.
    expect(governor.decide(0, null)).toEqual({ submit: false, steps: 0 });
    governor.onSubmissionFinished();
    expect(governor.decide(0, null)).toEqual({ submit: true, steps: 0 });
  });
});

describe("estimateStepMillisecondsFromCompletion", () => {
  it("divides completion latency by the step count", () => {
    expect(estimateStepMillisecondsFromCompletion(10, 8)).toBe(1.25);
    expect(estimateStepMillisecondsFromCompletion(20, 1)).toBe(20);
  });

  it("rejects invalid inputs", () => {
    expect(estimateStepMillisecondsFromCompletion(Number.NaN, 8)).toBeNull();
    expect(estimateStepMillisecondsFromCompletion(-1, 8)).toBeNull();
    expect(estimateStepMillisecondsFromCompletion(10, 0)).toBeNull();
    expect(estimateStepMillisecondsFromCompletion(10, 1.5)).toBeNull();
  });
});

describe("SubmissionGovernor + FixedStepClock frame harness", () => {
  // Slightly above one fixed step (1/60 s ≈ 16.7 ms) so a frame accrues
  // exactly one step without floating-point boundary flakiness.
  const dtMilliseconds = 20;
  const runFrames = (
    governor: SubmissionGovernor,
    clock: FixedStepClock,
    frames: number,
    gpuStepMilliseconds: number | null,
  ): { simulationStep: number; presented: number } => {
    let simulationStep = 0;
    let presented = 0;
    let now = dtMilliseconds;
    for (let frame = 0; frame < frames; frame += 1) {
      clock.setMaxStepsPerFrame(governor.stepBudget);
      let requested = 0;
      if (governor.consumeStartupFrame()) {
        clock.reset(now);
      } else {
        requested = clock.advance(now);
      }
      const decision = governor.decide(requested, gpuStepMilliseconds);
      if (decision.submit) {
        simulationStep += decision.steps;
        presented += 1;
        governor.onSubmitted();
        // Simulate a fast GPU whose submission completes within the frame.
        governor.onSubmissionFinished();
      }
      now += dtMilliseconds;
    }
    return { simulationStep, presented };
  };

  it("runs zero simulation during the startup render-only frames", () => {
    const governor = new SubmissionGovernor(
      config({ initialRenderOnlyFrames: 2 }),
    );
    const clock = new FixedStepClock({
      timestepSeconds: 1 / 60,
      maxStepsPerFrame: 256,
      maxFrameDeltaSeconds: 0.1,
    });
    const result = runFrames(governor, clock, 2, null);
    expect(result.simulationStep).toBe(0);
    expect(result.presented).toBe(2);
  });

  it("does not catch up the skipped startup wait", () => {
    const governor = new SubmissionGovernor(
      config({ initialRenderOnlyFrames: 2 }),
    );
    const clock = new FixedStepClock({
      timestepSeconds: 1 / 60,
      maxStepsPerFrame: 256,
      maxFrameDeltaSeconds: 0.1,
    });
    // Two render-only frames reset the clock; the third frame must not see the
    // time that elapsed before the first reset.
    const result = runFrames(governor, clock, 3, null);
    // At 1x, one 16.7 ms frame accrues exactly one fixed step.
    expect(result.simulationStep).toBe(1);
  });

  it("does not add skipped steps to the simulation count and never catches them up", () => {
    const governor = new SubmissionGovernor(
      config({ initialRenderOnlyFrames: 0 }),
    );
    const clock = new FixedStepClock({
      timestepSeconds: 1 / 60,
      maxStepsPerFrame: 256,
      maxFrameDeltaSeconds: 0.1,
    });
    governor.onSubmitted();
    governor.onSubmitted(); // saturated; completions never arrive in this test

    let simulationStep = 0;
    let now = dtMilliseconds;
    for (let frame = 0; frame < 5; frame += 1) {
      clock.setMaxStepsPerFrame(governor.stepBudget);
      const requested = clock.advance(now); // ~1 step per frame at 1x
      expect(requested).toBeGreaterThan(0);
      const decision = governor.decide(requested, null);
      expect(decision.submit).toBe(false);
      expect(decision.steps).toBe(0);
      simulationStep += decision.steps;
      now += dtMilliseconds;
    }
    expect(simulationStep).toBe(0);

    // Free one slot: the next frame runs only its current step, not the five
    // skipped frames (their debt was discarded, not queued).
    governor.onSubmissionFinished();
    clock.setMaxStepsPerFrame(governor.stepBudget);
    const decision = governor.decide(clock.advance(now), null);
    expect(decision.submit).toBe(true);
    expect(decision.steps).toBeLessThanOrEqual(1);
  });
});
