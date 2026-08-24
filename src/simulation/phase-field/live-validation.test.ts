import { describe, expect, it } from "vitest";

import {
  evaluateLiveValidation,
  validationDisplayForReset,
  validationDisplayForResult,
  type LiveValidationInput,
} from "./live-validation";

const baseInput = (
  overrides: Partial<LiveValidationInput> = {},
): LiveValidationInput => ({
  qualityTier: "low",
  scenario: "liquid-motion",
  nonFiniteCellCount: 0,
  minimumPhase: -1e-5,
  maximumPhase: 1 + 1e-5,
  relativeMassDrift: 0,
  maximumSpeed: 1e-3,
  centroidError: 0,
  verticalShift: 0,
  midpointPhase: 0.5,
  pressureJump: 0.0005 / 60,
  measuredContactAngleDegrees: 15,
  targetContactAngleDegrees: 15,
  webGpuOrDeviceError: false,
  ...overrides,
});

describe("evaluateLiveValidation", () => {
  it("reports Provisional, not Fail, for Very Low with a large mass drift", () => {
    const verdict = evaluateLiveValidation(
      baseInput({ qualityTier: "very-low", relativeMassDrift: 1e-3 }),
    );
    expect(verdict.result).toBe("Provisional");
  });

  it("reports Provisional for Very Low whose phase range exceeds the Low bound", () => {
    const verdict = evaluateLiveValidation(
      baseInput({ qualityTier: "very-low", minimumPhase: -1e-3 }),
    );
    expect(verdict.result).toBe("Provisional");
  });

  it("reports Provisional, never Pass, for a clean finite Very Low run", () => {
    const verdict = evaluateLiveValidation(
      baseInput({ qualityTier: "very-low" }),
    );
    expect(verdict.result).toBe("Provisional");
  });

  it("reports Fail for Very Low with non-finite cells", () => {
    const verdict = evaluateLiveValidation(
      baseInput({ qualityTier: "very-low", nonFiniteCellCount: 1 }),
    );
    expect(verdict.result).toBe("Fail");
  });

  it("reports Fail for Very Low after a GPU validation error or device loss", () => {
    const verdict = evaluateLiveValidation(
      baseInput({ qualityTier: "very-low", webGpuOrDeviceError: true }),
    );
    expect(verdict.result).toBe("Fail");
  });

  it("keeps the existing Fail for Low with a large mass drift", () => {
    const verdict = evaluateLiveValidation(
      baseInput({ qualityTier: "low", relativeMassDrift: 1e-3 }),
    );
    expect(verdict.result).toBe("Fail");
  });

  it("keeps the existing Pass for a clean Low run", () => {
    const verdict = evaluateLiveValidation(baseInput({ qualityTier: "low" }));
    expect(verdict.result).toBe("Pass");
  });

  it("keeps the existing Fail for Low after a GPU validation error or device loss", () => {
    const verdict = evaluateLiveValidation(
      baseInput({ qualityTier: "low", webGpuOrDeviceError: true }),
    );
    expect(verdict.result).toBe("Fail");
  });

  it("keeps the capillary-droplet speed envelope unchanged", () => {
    const pass = evaluateLiveValidation(
      baseInput({ scenario: "capillary-droplet", maximumSpeed: 1e-3 }),
    );
    expect(pass.result).toBe("Pass");
    const fail = evaluateLiveValidation(
      baseInput({ scenario: "capillary-droplet", maximumSpeed: 1e-2 }),
    );
    expect(fail.result).toBe("Fail");
  });
});

describe("validation display mapping", () => {
  it("maps Pass to a healthy state", () => {
    const display = validationDisplayForResult("Pass", 42, "all good");
    expect(display).toEqual({
      text: "Pass · step 42",
      state: "healthy",
      title: "all good",
    });
  });

  it("maps Provisional to a warning state", () => {
    const display = validationDisplayForResult(
      "Provisional",
      1234,
      "baseline pending",
    );
    expect(display.state).toBe("warning");
    expect(display.text).toBe("Provisional · step 1,234");
  });

  it("maps Fail to an error state, including a missing step", () => {
    const withStep = validationDisplayForResult("Fail", 7, "boom");
    expect(withStep.state).toBe("error");
    expect(withStep.text).toBe("Fail · step 7");

    const withoutStep = validationDisplayForResult("Fail", null, "boom");
    expect(withoutStep.state).toBe("error");
    expect(withoutStep.text).toBe("Fail · step —");
  });

  it("clears the error state and stale title on reset", () => {
    const display = validationDisplayForReset();
    expect(display).toEqual({
      text: "State reset · step 0",
      state: "",
      title: "",
    });
    expect(display.state).not.toBe("error");
  });
});
