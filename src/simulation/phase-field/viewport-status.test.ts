import { describe, expect, it } from "vitest";

import {
  evaluateViewportStatus,
  type ViewportFailureKind,
  type ViewportOperationalState,
  type ViewportStatusDecision,
} from "./viewport-status";

const decision = (
  profile: "product" | "validation",
  failure: ViewportFailureKind,
  state: ViewportOperationalState,
): ViewportStatusDecision =>
  evaluateViewportStatus({ profile, failure, state });

describe("evaluateViewportStatus (Product)", () => {
  it.each(["running", "paused", "recording"] as const)(
    "hides the stage label and status during %s",
    (state) => {
      const result = decision("product", "none", state);
      expect(result.stageLabelVisible).toBe(false);
      expect(result.statusVisible).toBe(false);
      expect(result.shortfallNoticeEligible).toBe(false);
    },
  );

  it("keeps the status hidden but allows a shortfall notice when performance-limited", () => {
    const result = decision("product", "none", "performance-limited");
    expect(result.stageLabelVisible).toBe(false);
    expect(result.statusVisible).toBe(false);
    expect(result.shortfallNoticeEligible).toBe(true);
  });

  it.each<ViewportFailureKind>([
    "fatal-instability",
    "device-failure",
    "startup-failure",
    "unsupported",
  ])("keeps the status visible during %s", (failure) => {
    const result = decision("product", failure, "running");
    expect(result.stageLabelVisible).toBe(false);
    expect(result.statusVisible).toBe(true);
    expect(result.shortfallNoticeEligible).toBe(false);
  });

  it("suppresses the shortfall notice while a failure is active", () => {
    const result = decision("product", "device-failure", "performance-limited");
    expect(result.shortfallNoticeEligible).toBe(false);
  });
});

describe("evaluateViewportStatus (Validation)", () => {
  it.each([
    ["none", "running"],
    ["none", "paused"],
    ["fatal-instability", "running"],
    ["device-failure", "performance-limited"],
  ] as const)(
    "keeps the label and status visible (%s / %s)",
    (failure, state) => {
      const result = decision("validation", failure, state);
      expect(result.stageLabelVisible).toBe(true);
      expect(result.statusVisible).toBe(true);
      expect(result.shortfallNoticeEligible).toBe(false);
    },
  );
});
