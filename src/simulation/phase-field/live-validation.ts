import type { PhaseFieldScenario } from "../gpu/phase-field-solver";
import type { Phase3QualityTier } from "./quality-tier";

/**
 * Pure live-validation judgment for the Phase 3 phase-field diagnostics line.
 *
 * Very Low is provisional: until per-preset Very Low numeric envelopes have
 * been captured and baseline-ified, only hard failures (non-finite cells,
 * WebGPU validation errors, device loss) auto-fail. Soft numeric metrics —
 * mass drift, phase range, maximum speed — must not auto-fail Very Low, and
 * Very Low is never reported as a formal Pass. Low and the individual
 * validation scenarios keep their existing numeric envelopes unchanged.
 */

export type LiveValidationResult = "Pass" | "Provisional" | "Fail";

export interface LiveValidationVerdict {
  result: LiveValidationResult;
  reason: string;
}

export interface LiveValidationInput {
  qualityTier: Phase3QualityTier;
  scenario: PhaseFieldScenario;
  nonFiniteCellCount: number | null;
  minimumPhase: number | null;
  maximumPhase: number | null;
  relativeMassDrift: number | null;
  maximumSpeed: number | null;
  centroidError: number | null;
  verticalShift: number | null;
  midpointPhase: number | null;
  pressureJump: number | null;
  measuredContactAngleDegrees: number | null;
  targetContactAngleDegrees: number;
  /** WebGPU validation error or device loss has been detected. */
  webGpuOrDeviceError: boolean;
}

export const evaluateLiveValidation = (
  input: LiveValidationInput,
): LiveValidationVerdict => {
  const hasNonFinite =
    input.nonFiniteCellCount !== null && input.nonFiniteCellCount > 0;
  const hardFailure = hasNonFinite || input.webGpuOrDeviceError;

  // Very Low is provisional for the liquid-motion product scenario: only hard
  // failures auto-fail, and a clean run is Provisional, never Pass.
  if (input.qualityTier === "very-low" && input.scenario === "liquid-motion") {
    if (hardFailure) {
      return {
        result: "Fail",
        reason: hasNonFinite
          ? "Non-finite cells were detected."
          : "A GPU validation error or device loss was detected.",
      };
    }
    return {
      result: "Provisional",
      reason:
        "Very Low numeric baselines are not yet established; only hard failures auto-fail.",
    };
  }

  // Low and individual validation scenarios keep the existing numeric envelope.
  const phaseBoundTolerance =
    input.scenario === "thermal-flow-advection" ||
    input.scenario === "liquid-motion" ||
    input.scenario === "controlled-rise" ||
    input.scenario === "controlled-fall"
      ? 5e-4
      : 1e-4;
  const phaseMassDriftTolerance =
    input.scenario === "sessile-droplet"
      ? 5e-4
      : input.scenario === "thermal-flow-advection" ||
          input.scenario === "liquid-motion"
        ? 2e-4
        : 5e-5;

  const commonPass =
    input.nonFiniteCellCount === 0 &&
    input.minimumPhase !== null &&
    input.minimumPhase >= -phaseBoundTolerance &&
    input.maximumPhase !== null &&
    input.maximumPhase <= 1 + phaseBoundTolerance &&
    input.relativeMassDrift !== null &&
    Math.abs(input.relativeMassDrift) <= phaseMassDriftTolerance;
  const uniformPass =
    input.scenario !== "uniform-rest" ||
    (input.minimumPhase !== null &&
      Math.abs(input.minimumPhase - 0.37) <= 1e-6 &&
      input.maximumPhase !== null &&
      Math.abs(input.maximumPhase - 0.37) <= 1e-6);
  const advectionPass =
    input.scenario !== "controlled-advection" ||
    (input.centroidError !== null && Math.abs(input.centroidError) <= 5e-2);
  const capillaryPass =
    input.scenario !== "capillary-droplet" ||
    (input.maximumSpeed !== null && input.maximumSpeed <= 5e-3);
  const coalescencePass =
    input.scenario !== "coalescence" ||
    (input.midpointPhase !== null && input.midpointPhase > 0.5);
  const laplacePass =
    input.scenario !== "laplace-droplet" ||
    (input.pressureJump !== null &&
      Math.abs(input.pressureJump - 0.0005 / 60) / (0.0005 / 60) <= 0.3);
  const riseFallPass =
    (input.scenario !== "controlled-rise" ||
      (input.verticalShift !== null && input.verticalShift < -1e-4)) &&
    (input.scenario !== "controlled-fall" ||
      (input.verticalShift !== null && input.verticalShift > 1e-4));
  const sessilePass =
    input.scenario !== "sessile-droplet" ||
    (input.measuredContactAngleDegrees !== null &&
      Math.abs(
        input.measuredContactAngleDegrees - input.targetContactAngleDegrees,
      ) <= 25);

  const passed =
    commonPass &&
    uniformPass &&
    advectionPass &&
    capillaryPass &&
    coalescencePass &&
    laplacePass &&
    riseFallPass &&
    sessilePass &&
    !input.webGpuOrDeviceError;

  return passed
    ? { result: "Pass", reason: "All validation checks passed." }
    : { result: "Fail", reason: "A validation threshold was exceeded." };
};

/**
 * DOM-agnostic mapping from a live-validation result to the validation line's
 * text, state, and tooltip. Keeping this pure makes the tier-reset and
 * hard-failure display transitions testable without a DOM.
 */

export type ValidationDisplayState = "healthy" | "warning" | "error" | "";

export interface ValidationDisplay {
  text: string;
  state: ValidationDisplayState;
  title: string;
}

export const validationDisplayForResult = (
  result: LiveValidationResult,
  step: number | null,
  reason: string,
): ValidationDisplay => ({
  text: `${result} · step ${step === null ? "—" : step.toLocaleString()}`,
  state:
    result === "Pass"
      ? "healthy"
      : result === "Provisional"
        ? "warning"
        : "error",
  title: reason,
});

/** Neutral reset display: clears any previous red error state and stale title. */
export const validationDisplayForReset = (): ValidationDisplay => ({
  text: "State reset · step 0",
  state: "",
  title: "",
});
