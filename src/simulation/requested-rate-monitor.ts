export class RequestedRateMonitor {
  private consecutiveShortfalls = 0;

  sample(
    submittedStepsPerSecond: number,
    targetStepsPerSecond: number,
    paused: boolean,
  ): boolean | null {
    if (
      !Number.isFinite(submittedStepsPerSecond) ||
      submittedStepsPerSecond < 0 ||
      !Number.isFinite(targetStepsPerSecond) ||
      targetStepsPerSecond <= 0
    ) {
      throw new Error("Requested-rate samples must be finite and bounded.");
    }
    if (paused) {
      this.reset();
      return null;
    }
    if (submittedStepsPerSecond >= targetStepsPerSecond * 0.9) {
      this.reset();
      return true;
    }
    this.consecutiveShortfalls += 1;
    return this.consecutiveShortfalls >= 3 ? false : null;
  }

  reset(): void {
    this.consecutiveShortfalls = 0;
  }
}
