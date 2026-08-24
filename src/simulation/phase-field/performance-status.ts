/**
 * Pure formatting for the sustained performance-shortfall message. The Phase 3
 * fixed timestep is 1/60 s, so a 1x time scale requests 60 physical steps per
 * second. The achieved rate is reported as an approximate sustainable time
 * scale multiplier, guiding the user to lower Time scale rather than silently
 * changing physics or the recipe.
 */

export const STEPS_PER_SECOND_AT_1X = 60;

export const sustainableMultiplierLabel = (
  achievedStepsPerSecond: number,
): string => {
  if (!Number.isFinite(achievedStepsPerSecond) || achievedStepsPerSecond < 0) {
    throw new Error("Achieved steps/s must be finite and non-negative.");
  }
  const sustainable = achievedStepsPerSecond / STEPS_PER_SECOND_AT_1X;
  return sustainable >= 1 ? `x${Math.round(sustainable)}` : "below x1";
};

export const formatRequestedSpeedShortfall = (
  requestedTimeScale: number,
  achievedStepsPerSecond: number,
): string =>
  `Requested x${requestedTimeScale} cannot be sustained. Currently achieving approximately ${sustainableMultiplierLabel(achievedStepsPerSecond)}. Reduce Time Scale for smoother motion.`;
