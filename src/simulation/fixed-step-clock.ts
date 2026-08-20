export interface FixedStepClockOptions {
  timestepSeconds: number;
  maxStepsPerFrame: number;
  maxFrameDeltaSeconds: number;
}

export class FixedStepClock {
  private previousTimeMilliseconds = 0;
  private accumulatorSeconds = 0;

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
  }

  reset(nowMilliseconds: number): void {
    this.previousTimeMilliseconds = nowMilliseconds;
    this.accumulatorSeconds = 0;
  }

  advance(nowMilliseconds: number): number {
    const elapsedSeconds = Math.max(
      0,
      Math.min(
        (nowMilliseconds - this.previousTimeMilliseconds) / 1000,
        this.options.maxFrameDeltaSeconds,
      ),
    );
    this.previousTimeMilliseconds = nowMilliseconds;
    this.accumulatorSeconds += elapsedSeconds;

    const availableSteps = Math.floor(
      this.accumulatorSeconds / this.options.timestepSeconds,
    );
    const stepCount = Math.min(availableSteps, this.options.maxStepsPerFrame);
    this.accumulatorSeconds -= stepCount * this.options.timestepSeconds;

    if (stepCount === this.options.maxStepsPerFrame) {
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
}
