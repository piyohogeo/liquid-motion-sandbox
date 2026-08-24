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
  /**
   * Interactive GPU compute budget per presentation frame, in milliseconds.
   * `null` selects maximum throughput: the per-batch budget is relaxed and the
   * batch is capped only by `maxStepsPerFrame` and the in-flight bound.
   */
  interactiveGpuBudgetMilliseconds: number | null;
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
      (config.interactiveGpuBudgetMilliseconds !== null &&
        (!Number.isFinite(config.interactiveGpuBudgetMilliseconds) ||
          config.interactiveGpuBudgetMilliseconds <= 0)) ||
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

  get interactiveGpuBudgetMilliseconds(): number | null {
    return this.config.interactiveGpuBudgetMilliseconds;
  }

  get isInRenderOnlyStartup(): boolean {
    return this.renderOnlyFramesRemaining > 0;
  }

  /**
   * Changes the per-frame responsiveness budget at runtime. `null` selects
   * maximum throughput. Takes effect on the next `decide` call.
   */
  setInteractiveGpuBudgetMilliseconds(milliseconds: number | null): void {
    if (
      milliseconds !== null &&
      (!Number.isFinite(milliseconds) || milliseconds <= 0)
    ) {
      throw new Error(
        "Interactive GPU budget must be null (maximum throughput) or a positive finite number.",
      );
    }
    this.config.interactiveGpuBudgetMilliseconds = milliseconds;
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
    const budgetMilliseconds = this.config.interactiveGpuBudgetMilliseconds;
    let target: number;
    if (budgetMilliseconds === null) {
      // Maximum throughput: no per-batch responsiveness budget. The batch is
      // still capped by the hard ceiling and the in-flight submission bound.
      target = this.config.maxStepsPerFrame;
    } else if (gpuStepMilliseconds === null || !(gpuStepMilliseconds > 0)) {
      // No measurement yet: keep the conservative startup budget.
      return;
    } else {
      const fitSteps = Math.floor(budgetMilliseconds / gpuStepMilliseconds);
      // One indivisible step may exceed the budget, so the measured fit never
      // falls below a single step.
      target = Math.max(1, Math.min(fitSteps, this.config.maxStepsPerFrame));
    }
    if (target < this.stepBudgetValue) {
      // The measured per-step time no longer fits the current batch: shrink to
      // what the budget can sustain (never below a single step).
      this.stepBudgetValue = target;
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

/**
 * Derives a conservative per-step GPU time estimate from a submission's queue
 * completion latency. The latency is measured from after `queue.submit` (CPU
 * encoding already finished) until the GPU signals completion, so it bounds
 * the GPU work per step from above — it never treats CPU encoding time as GPU
 * time. Returns null for invalid inputs or an empty step count.
 */
export const estimateStepMillisecondsFromCompletion = (
  completionLatencyMilliseconds: number,
  stepCount: number,
): number | null => {
  if (
    !Number.isFinite(completionLatencyMilliseconds) ||
    completionLatencyMilliseconds < 0 ||
    !Number.isInteger(stepCount) ||
    stepCount <= 0
  ) {
    return null;
  }
  const perStep = completionLatencyMilliseconds / stepCount;
  return perStep > 0 && Number.isFinite(perStep) ? perStep : null;
};
