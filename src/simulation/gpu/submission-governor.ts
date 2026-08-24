/**
 * Pure submission-governor state machine.
 *
 * The WebGPU solver submits one command buffer per presentation frame. Each
 * submission is a fixed number of simulation steps plus a render pass. The GPU
 * queue can accept submissions much faster than it completes them, so an
 * unbounded loop would build an ever-growing backlog and starve input. This
 * class decides, per frame, whether a new submission may be created and how
 * many fixed steps it may run, without touching WebGPU, the DOM, or
 * `requestAnimationFrame`. It is deliberately a plain state machine so the
 * pacing rules can be tested without a GPU.
 *
 * Invariants:
 * - `inFlightCount` is always within `[0, maxInFlightSubmissions]`.
 * - When the in-flight bound is reached, `decide` refuses to submit, so the
 *   caller must not create a command encoder or submission for that frame.
 * - The step budget never exceeds `maxStepsPerFrame` and never falls below
 *   `startupStepBudget`.
 * - The budget only grows when the queue is fully drained (`inFlight === 0`)
 *   and a measured GPU step time shows headroom inside the interactive budget;
 *   it never grows merely because a frame elapsed.
 */

export interface SubmissionGovernorConfig {
  /** Upper bound on unresolved GPU frame submissions before compute is skipped. */
  maxInFlightSubmissions: number;
  /** Fixed-step budget used at startup and whenever the GPU is behind. */
  startupStepBudget: number;
  /** Hard ceiling on simulation steps per presentation frame. */
  maxStepsPerFrame: number;
  /** Interactive GPU compute budget per presentation frame, in milliseconds. */
  interactiveGpuBudgetMilliseconds: number;
  /** Presentation frames rendered before the first automatic simulation batch. */
  initialRenderOnlyFrames: number;
  /** Growth applied to the budget when the queue is drained and within budget. */
  growMultiplier: number;
}

export interface SubmissionGovernorDecision {
  /** True when a GPU submission (compute + present, or present-only) is allowed. */
  submit: boolean;
  /** Fixed steps to run this frame (0 when submit is false). */
  steps: number;
}

export class SubmissionGovernor {
  private inFlight = 0;
  private stepBudgetValue: number;
  private renderOnlyFramesRemaining: number;

  constructor(private readonly config: SubmissionGovernorConfig) {
    if (
      !Number.isInteger(config.maxInFlightSubmissions) ||
      config.maxInFlightSubmissions < 1 ||
      !Number.isInteger(config.startupStepBudget) ||
      config.startupStepBudget < 1 ||
      !Number.isInteger(config.maxStepsPerFrame) ||
      config.maxStepsPerFrame < config.startupStepBudget ||
      !Number.isFinite(config.interactiveGpuBudgetMilliseconds) ||
      config.interactiveGpuBudgetMilliseconds <= 0 ||
      !Number.isInteger(config.initialRenderOnlyFrames) ||
      config.initialRenderOnlyFrames < 0 ||
      !Number.isFinite(config.growMultiplier) ||
      config.growMultiplier <= 1
    ) {
      throw new Error("Submission governor configuration is invalid.");
    }
    this.stepBudgetValue = config.startupStepBudget;
    this.renderOnlyFramesRemaining = config.initialRenderOnlyFrames;
  }

  get inFlightCount(): number {
    return this.inFlight;
  }

  get stepBudget(): number {
    return this.stepBudgetValue;
  }

  get isInRenderOnlyStartup(): boolean {
    return this.renderOnlyFramesRemaining > 0;
  }

  /** Re-arms the startup render-only phase and restores the minimum budget. */
  reset(): void {
    this.renderOnlyFramesRemaining = this.config.initialRenderOnlyFrames;
    this.stepBudgetValue = this.config.startupStepBudget;
  }

  /**
   * Consumes one startup presentation frame. Returns true while the governor
   * is still in the render-only startup phase; the caller must reset its clock
   * during those frames so the startup wait is never converted into catch-up
   * debt.
   */
  consumeStartupFrame(): boolean {
    if (this.renderOnlyFramesRemaining > 0) {
      this.renderOnlyFramesRemaining -= 1;
      return true;
    }
    return false;
  }

  /**
   * Decides this frame's submission. `requestedSteps` is the clock-derived
   * count (already capped by the clock); `gpuStepMilliseconds` is the latest
   * measured GPU time per fixed step, or null before the first timestamp
   * sample.
   */
  decide(
    requestedSteps: number,
    gpuStepMilliseconds: number | null,
  ): SubmissionGovernorDecision {
    this.updateBudget(gpuStepMilliseconds);
    if (this.inFlight >= this.config.maxInFlightSubmissions) {
      return { submit: false, steps: 0 };
    }
    const steps = Math.max(0, Math.min(requestedSteps, this.stepBudgetValue));
    return { submit: true, steps };
  }

  /** Records a frame submission on the GPU queue. */
  onSubmitted(): void {
    this.inFlight += 1;
  }

  /**
   * Releases a submission slot when its GPU work finished. Both the resolve
   * and the reject paths of `queue.onSubmittedWorkDone()` must call this so a
   * device loss or rejection can never strand the counter.
   */
  onSubmissionFinished(): void {
    if (this.inFlight > 0) this.inFlight -= 1;
  }

  private updateBudget(gpuStepMilliseconds: number | null): void {
    if (gpuStepMilliseconds === null || !(gpuStepMilliseconds > 0)) {
      // No measurement yet: keep the conservative startup budget.
      return;
    }
    const fitSteps = Math.floor(
      this.config.interactiveGpuBudgetMilliseconds / gpuStepMilliseconds,
    );
    const target = Math.max(
      this.config.startupStepBudget,
      Math.min(fitSteps, this.config.maxStepsPerFrame),
    );
    if (target < this.stepBudgetValue) {
      // The measured per-step time no longer fits the current batch: shrink to
      // what the interactive budget can sustain (never below the minimum).
      this.stepBudgetValue = Math.max(this.config.startupStepBudget, target);
    } else if (this.inFlight === 0) {
      // Queue drained and within budget: grow stepwise, never past the
      // measured fit or the hard ceiling.
      const grown = Math.max(
        this.stepBudgetValue + 1,
        Math.ceil(this.stepBudgetValue * this.config.growMultiplier),
      );
      this.stepBudgetValue = Math.min(
        this.config.maxStepsPerFrame,
        target,
        grown,
      );
    }
  }
}
