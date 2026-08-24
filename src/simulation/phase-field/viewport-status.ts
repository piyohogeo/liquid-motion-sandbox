/**
 * Pure decision for what the simulation viewport shows over the liquid.
 *
 * The Product profile keeps the viewport visually quiet: no title/stage label
 * and no continuous running-status sentence. Paused and recording states are
 * communicated by their controls in the parameter panel. A sustained
 * requested-rate shortfall may show a transient, compact viewport notice
 * (timing is enforced outside this module). Persistent conditions that require
 * user action — numerical fatal instability, device loss/WebGPU failure, and
 * unsupported startup — remain clearly visible over the viewport until
 * recovery. Validation keeps the stage label and continuous status copy.
 *
 * This module is DOM-independent and never changes simulation, capture,
 * recipe, or diagnostics state.
 */

export type ViewportProfile = "product" | "validation";

/** Persistent conditions that require user action and stay visible over the viewport. */
export type ViewportFailureKind =
  | "none"
  | "fatal-instability"
  | "device-failure"
  | "startup-failure"
  | "unsupported";

export type ViewportOperationalState =
  "running" | "paused" | "recording" | "performance-limited";

export interface ViewportStatusInput {
  profile: ViewportProfile;
  /** Active persistent failure, or "none" for ordinary operation. */
  failure: ViewportFailureKind;
  /** Current operational state (ignored for Validation and persistent failures). */
  state: ViewportOperationalState;
}

export interface ViewportStatusDecision {
  /** The application title/stage label is shown over the viewport. */
  stageLabelVisible: boolean;
  /**
   * The continuous status line is shown over the viewport. In Product this is
   * true only for a persistent failure; ordinary status stays in the panel.
   */
  statusVisible: boolean;
  /**
   * A transient shortfall notice may be shown at the viewport edge. The
   * caller owns the temporal bound (show for a few seconds, then hide without
   * re-triggering while the shortfall persists).
   */
  shortfallNoticeEligible: boolean;
}

export const evaluateViewportStatus = (
  input: Readonly<ViewportStatusInput>,
): ViewportStatusDecision => {
  if (input.profile === "validation") {
    return {
      stageLabelVisible: true,
      statusVisible: true,
      shortfallNoticeEligible: false,
    };
  }
  const failureActive = input.failure !== "none";
  return {
    stageLabelVisible: false,
    statusVisible: failureActive,
    shortfallNoticeEligible:
      !failureActive && input.state === "performance-limited",
  };
};
