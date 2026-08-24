/**
 * Pure, DOM-independent decisions for the simulation controls, the solver's
 * non-finite instability latch, and the per-step pass/dispatch accounting.
 *
 * The Product and Validation diagnostics profiles intentionally differ:
 *
 * - Product latches a non-finite auto-pause as a **fatal instability**. Resume
 *   and single-step are refused until a successful reset (or a full solver
 *   recreation) clears the latch.
 * - Validation keeps the investigation flow: resume is allowed and non-finite
 *   detection is re-armed on resume so the next non-finite sample can
 *   auto-pause and report again.
 * - The observation-only Thermal CFL prepass is Validation-only: Product never
 *   builds or runs it, so pass/dispatch accounting must reflect the profile,
 *   not just the stored `diagnosticsEnabled` setting.
 */

export type SimulationProfile = "product" | "validation";

export interface SimulationControlInput {
  /** The simulation is paused (manual pause or non-finite auto-pause). */
  paused: boolean;
  /** A non-finite auto-pause has latched a fatal instability. */
  fatalInstability: boolean;
  /**
   * A device failure (loss or failed recreation) has occurred and requires a
   * reload or a successful device/solver recreation. Distinct from
   * `fatalInstability`, which a state reset can recover from.
   */
  deviceFailure?: boolean;
  /** Active diagnostics profile. */
  profile: SimulationProfile;
}

export interface SimulationControlDecision {
  state: "running" | "paused" | "fatal" | "device-failure";
  /** Whether the Pause/Resume button may change the paused state. */
  canTogglePause: boolean;
  /** Whether a paused simulation may be resumed. */
  canResume: boolean;
  /** Whether a paused simulation may advance one step. */
  canSingleStep: boolean;
  pauseButtonLabel: "Pause" | "Resume" | "Reset required" | "Reload required";
  pauseButtonDisabled: boolean;
  stepButtonDisabled: boolean;
}

export const evaluateSimulationControls = (
  input: Readonly<SimulationControlInput>,
): SimulationControlDecision => {
  if (input.deviceFailure) {
    return {
      state: "device-failure",
      canTogglePause: false,
      canResume: false,
      canSingleStep: false,
      pauseButtonLabel: "Reload required",
      pauseButtonDisabled: true,
      stepButtonDisabled: true,
    };
  }
  const fatal = input.fatalInstability && input.profile === "product";
  if (fatal) {
    return {
      state: "fatal",
      canTogglePause: false,
      canResume: false,
      canSingleStep: false,
      pauseButtonLabel: "Reset required",
      pauseButtonDisabled: true,
      stepButtonDisabled: true,
    };
  }
  if (input.paused) {
    return {
      state: "paused",
      canTogglePause: true,
      canResume: true,
      canSingleStep: true,
      pauseButtonLabel: "Resume",
      pauseButtonDisabled: false,
      stepButtonDisabled: false,
    };
  }
  return {
    state: "running",
    canTogglePause: true,
    canResume: false,
    canSingleStep: false,
    pauseButtonLabel: "Pause",
    pauseButtonDisabled: false,
    stepButtonDisabled: true,
  };
};

export type InstabilityLatchAction = "detected" | "reset" | "resume";

/**
 * Pure transition for the solver's one-shot non-finite latch
 * (`instabilityReported`). `detected` arms the latch; `reset` clears it; and
 * `resume` clears it only in the Validation profile, because Product never
 * resumes from a fatal instability.
 */
export const nextInstabilityLatch = (input: {
  reported: boolean;
  action: InstabilityLatchAction;
  profile: SimulationProfile;
}): boolean => {
  switch (input.action) {
    case "detected":
      return true;
    case "reset":
      return false;
    case "resume":
      return input.profile === "validation" ? false : input.reported;
  }
};

/**
 * The fatal-instability latch is cleared only by a reinit path that actually
 * reinitialized a live solver. A null solver (for example during a
 * quality-tier change, when `phase2Solver` is temporarily `null`) or a failed
 * solver recreation leaves the latch in place.
 */
export const nextFatalInstabilityAfterReinit = (input: {
  fatalInstability: boolean;
  /** Whether a solver actually reinitialized (reset or successful recreation). */
  reinitialized: boolean;
}): boolean => (input.reinitialized ? false : input.fatalInstability);

/**
 * Stateful fatal-instability latch used by the application controller
 * (main.ts). A non-finite auto-pause arms it; only a reinit path that actually
 * reinitialized a live solver clears it. Keeping this as a small stateful unit
 * makes the null-solver and failed-recreation paths testable without a GPU.
 */
export class FatalInstabilityController {
  private fatal: boolean;

  constructor(initial = false) {
    this.fatal = initial;
  }

  get isFatal(): boolean {
    return this.fatal;
  }

  /** A non-finite auto-pause latches the fatal state. */
  reportNonFinite(): void {
    this.fatal = true;
  }

  /**
   * Reset attempt. Clears the latch only when `solverAvailable` is true (the
   * reset actually ran against a live solver).
   */
  attemptReset(solverAvailable: boolean): boolean {
    this.fatal = nextFatalInstabilityAfterReinit({
      fatalInstability: this.fatal,
      reinitialized: solverAvailable,
    });
    return this.fatal;
  }

  /**
   * Solver-recreation attempt (quality-tier change / start). Clears the latch
   * only when the recreation succeeded.
   */
  attemptRecreate(succeeded: boolean): boolean {
    this.fatal = nextFatalInstabilityAfterReinit({
      fatalInstability: this.fatal,
      reinitialized: succeeded,
    });
    return this.fatal;
  }
}

/**
 * Fixed per-step passes that always run regardless of configuration: the D2Q9
 * collision, the D2Q9 streaming, and the conservative Allen–Cahn update.
 * Temperature transport adds one pass per substep, and the observation-only
 * Thermal CFL prepass adds one more only when it is actually dispatched.
 */
export const BASE_SOLVER_PASSES_PER_STEP = 3;

/**
 * Pure pass-count computation shared with `PhaseFieldSolver.getBasePassesPerStep`.
 */
export const computeBasePassesPerStep = (input: {
  temperatureSubsteps: number;
  dispatchThermalCflPrepass: boolean;
}): number =>
  input.temperatureSubsteps +
  BASE_SOLVER_PASSES_PER_STEP +
  (input.dispatchThermalCflPrepass ? 1 : 0);

/**
 * Whether the observation-only Thermal CFL prepass is actually dispatched in
 * the current diagnostics profile. The prepass is Validation-only: Product
 * never builds its pipeline, so the stored `diagnosticsEnabled` setting alone
 * is not sufficient — the profile must also be `validation`. Sharing this
 * predicate between the command encoder and the pass accounting keeps the two
 * from drifting apart.
 */
export const shouldDispatchThermalCflPrepass = (input: {
  diagnosticsProfile: SimulationProfile;
  diagnosticsEnabled: boolean;
}): boolean =>
  input.diagnosticsProfile === "validation" && input.diagnosticsEnabled;
