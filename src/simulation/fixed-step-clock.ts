export interface FixedStepClockOptions {
  timestepSeconds: number;
  maxStepsPerFrame: number;
  maxFrameDeltaSeconds: number;
}

export const MIN_TIME_SCALE = 0.25;
export const MAX_TIME_SCALE = 256;

export class FixedStepClock {
  private previousTimeMilliseconds = 0;
  private accumulatorSeconds = 0;
  private timeScaleValue = 1;
  private paused = false;
  private maxStepsPerFrame: number;

  constructor(private readonly options: FixedStepClockOptions) {
    if (
      !Number.isFinite(options.timestepSeconds) ||
      options.timestepSeconds <= 0 ||
      !Number.isInteger(options.maxStepsPerFrame) ||
      options.maxStepsPerFrame < 1 ||
      !Number.isFinite(options.maxFrameDeltaSeconds) ||
      options.maxFrameDeltaSeconds <= 0
    ) {
      throw new Error("Fixed-step clock options must be finite and positive.");
    }
    this.maxStepsPerFrame = options.maxStepsPerFrame;
  }

  /**
   * Adjusts the per-frame step cap. The startup governor grows this from a
   * small value toward the configured maximum; it never changes the timestep.
   */
  setMaxStepsPerFrame(maxStepsPerFrame: number): void {
    if (!Number.isInteger(maxStepsPerFrame) || maxStepsPerFrame < 1) {
      throw new Error("maxStepsPerFrame must be a positive integer.");
    }
    this.maxStepsPerFrame = maxStepsPerFrame;
  }

  reset(nowMilliseconds: number): void {
    if (!Number.isFinite(nowMilliseconds)) {
      throw new Error("Fixed-step clock time must be finite.");
    }
    this.previousTimeMilliseconds = nowMilliseconds;
    this.accumulatorSeconds = 0;
  }

  setTimeScale(timeScale: number, nowMilliseconds: number): void {
    if (
      !Number.isFinite(timeScale) ||
      timeScale < MIN_TIME_SCALE ||
      timeScale > MAX_TIME_SCALE
    ) {
      throw new Error(
        `Time scale must be finite and between ${MIN_TIME_SCALE} and ${MAX_TIME_SCALE}.`,
      );
    }
    this.timeScaleValue = timeScale;
    this.reset(nowMilliseconds);
  }

  setPaused(paused: boolean, nowMilliseconds: number): void {
    this.paused = paused;
    this.reset(nowMilliseconds);
  }

  singleStep(): number {
    return this.paused ? 1 : 0;
  }

  advance(nowMilliseconds: number): number {
    if (!Number.isFinite(nowMilliseconds)) {
      throw new Error("Fixed-step clock time must be finite.");
    }
    if (this.paused) {
      this.previousTimeMilliseconds = nowMilliseconds;
      this.accumulatorSeconds = 0;
      return 0;
    }
    const elapsedSeconds = Math.max(
      0,
      Math.min(
        (nowMilliseconds - this.previousTimeMilliseconds) / 1000,
        this.options.maxFrameDeltaSeconds,
      ),
    );
    this.previousTimeMilliseconds = nowMilliseconds;
    this.accumulatorSeconds += elapsedSeconds * this.timeScaleValue;

    const availableSteps = Math.floor(
      this.accumulatorSeconds / this.options.timestepSeconds,
    );
    const stepCount = Math.min(availableSteps, this.maxStepsPerFrame);
    this.accumulatorSeconds -= stepCount * this.options.timestepSeconds;

    if (stepCount === this.maxStepsPerFrame) {
      this.accumulatorSeconds = Math.min(
        this.accumulatorSeconds,
        this.options.timestepSeconds,
      );
    }

    return stepCount;
  }

  get remainderSeconds(): number {
    return this.accumulatorSeconds;
  }

  get timeScale(): number {
    return this.timeScaleValue;
  }
}
