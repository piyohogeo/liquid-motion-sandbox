/**
 * Pure, DOM-independent public status for the Product diagnostics profile.
 * The Product status surface is reduced to five user-facing states in priority
 * order: error > paused > recording > performance limited > running.
 *
 * Qualification language (Pass / Provisional / regression envelopes /
 * phase-temperature ranges / mass-projection statistics) belongs to the
 * Validation surface and never appears here.
 */

export type OperationalStatusState =
  "error" | "paused" | "recording" | "performance-limited" | "running";

export interface OperationalStatusInput {
  /** A numerical (non-finite) or GPU/device error has occurred. */
  error: boolean;
  /** The simulation is paused, either manually or by hard-failure auto-pause. */
  paused: boolean;
  /** A capture/recording is in progress. */
  recording: boolean;
  /** The requested simulation speed cannot be sustained. */
  performanceLimited: boolean;
}

export interface OperationalStatus {
  state: OperationalStatusState;
  text: string;
}

const STATE_PRIORITY: readonly OperationalStatusState[] = [
  "error",
  "paused",
  "recording",
  "performance-limited",
  "running",
];

const statusTextForState = (state: OperationalStatusState): string => {
  switch (state) {
    case "error":
      return "Simulation stopped after a numerical or GPU error.";
    case "paused":
      return "Simulation paused.";
    case "recording":
      return "Recording.";
    case "performance-limited":
      return "Requested simulation speed cannot be sustained.";
    case "running":
      return "Running.";
  }
};

export const evaluateOperationalStatus = (
  input: Readonly<OperationalStatusInput>,
): OperationalStatus => {
  const flagged: Record<OperationalStatusState, boolean> = {
    error: input.error,
    paused: input.paused,
    recording: input.recording,
    "performance-limited": input.performanceLimited,
    running: true,
  };
  const state =
    STATE_PRIORITY.find((candidate) => flagged[candidate]) ?? "running";
  return { state, text: statusTextForState(state) };
};

/** Failure categories with distinct user-facing recovery guidance. */
export type FailureMode =
  "startup-failure" | "recreation-failure" | "runtime-device-loss";

/** Status text and state for a failure category. */
export const failurePresentation = (mode: FailureMode): OperationalStatus => {
  switch (mode) {
    case "startup-failure":
      return {
        state: "error",
        text: "Unable to start the WebGPU workload.",
      };
    case "recreation-failure":
      return {
        state: "error",
        text: "GPU workload could not restart. Reload required.",
      };
    case "runtime-device-loss":
      return {
        state: "error",
        text: "GPU device lost. Reload required.",
      };
  }
};

/** Product status text for the non-finite fatal instability. */
export const FATAL_INSTABILITY_STATUS_TEXT =
  "Numerical instability detected. Reset required to resume.";

export interface ProductStatusInput {
  /** Active device-failure mode, or null when no device failure is latched. */
  deviceFailureMode: FailureMode | null;
  /** A non-finite auto-pause has latched a fatal instability. */
  fatalInstability: boolean;
  /** The simulation is paused (manual or auto). */
  paused: boolean;
  /** A capture/recording is in progress. */
  recording: boolean;
  /** The requested simulation speed cannot be sustained. */
  performanceLimited: boolean;
}

/**
 * Product status with the error priority preserved and failure-specific text.
 * A device failure and a non-finite fatal instability are reported with
 * different wording and recovery guidance; everything else delegates to the
 * five-state `evaluateOperationalStatus` priority.
 */
export const evaluateProductStatus = (
  input: Readonly<ProductStatusInput>,
): OperationalStatus => {
  if (input.deviceFailureMode !== null) {
    return failurePresentation(input.deviceFailureMode);
  }
  if (input.fatalInstability) {
    return { state: "error", text: FATAL_INSTABILITY_STATUS_TEXT };
  }
  return evaluateOperationalStatus({
    error: false,
    paused: input.paused,
    recording: input.recording,
    performanceLimited: input.performanceLimited,
  });
};

/** Runtime device-failure kinds latched by the controller. */
export type DeviceFailureKind = "recreation-failure" | "runtime-device-loss";

/**
 * Latched device-failure state. Cleared only by a successful device/solver
 * recreation (or a page reload); a failed recreation keeps the latch in force.
 */
export class DeviceFailureController {
  private failure: DeviceFailureKind | null = null;

  get kind(): DeviceFailureKind | null {
    return this.failure;
  }

  get isFailed(): boolean {
    return this.failure !== null;
  }

  report(kind: DeviceFailureKind): void {
    this.failure = kind;
  }

  attemptRecovery(succeeded: boolean): boolean {
    if (succeeded) this.failure = null;
    return this.isFailed;
  }
}
