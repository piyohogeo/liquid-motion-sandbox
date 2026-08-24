import { describe, expect, it } from "vitest";

import {
  DeviceFailureController,
  evaluateOperationalStatus,
  evaluateProductStatus,
  failurePresentation,
} from "./operational-status";

const base = {
  error: false,
  paused: false,
  recording: false,
  performanceLimited: false,
};

describe("Product operational status", () => {
  it("reports running when no failure or limitation is active", () => {
    expect(evaluateOperationalStatus(base)).toEqual({
      state: "running",
      text: "Running.",
    });
  });

  it("prioritizes error over every other state", () => {
    const status = evaluateOperationalStatus({
      error: true,
      paused: true,
      recording: true,
      performanceLimited: true,
    });
    expect(status.state).toBe("error");
  });

  it("prioritizes paused over recording and performance limitation", () => {
    const status = evaluateOperationalStatus({
      ...base,
      paused: true,
      recording: true,
      performanceLimited: true,
    });
    expect(status.state).toBe("paused");
  });

  it("prioritizes recording over performance limitation", () => {
    const status = evaluateOperationalStatus({
      ...base,
      recording: true,
      performanceLimited: true,
    });
    expect(status.state).toBe("recording");
  });

  it("reports performance limited before falling back to running", () => {
    expect(
      evaluateOperationalStatus({ ...base, performanceLimited: true }).state,
    ).toBe("performance-limited");
  });

  it("produces the documented priority order for the five states", () => {
    const order = [
      "error",
      "paused",
      "recording",
      "performance-limited",
      "running",
    ] as const;
    for (const [index, state] of order.entries()) {
      // Activate this state and every lower-priority state; the winner must
      // still be the higher-priority active state.
      const flags = {
        error: false,
        paused: false,
        recording: false,
        performanceLimited: false,
      };
      for (const candidate of order.slice(index)) {
        if (candidate === "error") flags.error = true;
        else if (candidate === "paused") flags.paused = true;
        else if (candidate === "recording") flags.recording = true;
        else if (candidate === "performance-limited") {
          flags.performanceLimited = true;
        }
      }
      expect(
        evaluateOperationalStatus({
          error: flags.error,
          paused: flags.paused,
          recording: flags.recording,
          performanceLimited: flags.performanceLimited,
        }).state,
      ).toBe(state);
    }
  });
});

describe("failure presentation", () => {
  it("startup failure shows the startup wording", () => {
    expect(failurePresentation("startup-failure")).toEqual({
      state: "error",
      text: "Unable to start the WebGPU workload.",
    });
  });

  it("runtime device loss shows the reload wording", () => {
    expect(failurePresentation("runtime-device-loss")).toEqual({
      state: "error",
      text: "GPU device lost. Reload required.",
    });
  });

  it("recreation failure shows the restart wording", () => {
    expect(failurePresentation("recreation-failure")).toEqual({
      state: "error",
      text: "GPU workload could not restart. Reload required.",
    });
  });
});

describe("Product status composition", () => {
  const productBase = {
    deviceFailureMode: null as
      "startup-failure" | "recreation-failure" | "runtime-device-loss" | null,
    fatalInstability: false,
    paused: false,
    recording: false,
    performanceLimited: false,
  };

  it("keeps the device-loss wording and error state after other status inputs", () => {
    const product = evaluateProductStatus({
      ...productBase,
      deviceFailureMode: "runtime-device-loss",
      paused: true,
      recording: true,
      performanceLimited: true,
    });
    expect(product).toEqual({
      state: "error",
      text: "GPU device lost. Reload required.",
    });
  });

  it("keeps the fatal wording and error state for non-finite instability", () => {
    const product = evaluateProductStatus({
      ...productBase,
      fatalInstability: true,
      paused: true,
      performanceLimited: true,
    });
    expect(product).toEqual({
      state: "error",
      text: "Numerical instability detected. Reset required to resume.",
    });
  });

  it("distinguishes device loss from non-finite fatal in wording and recovery", () => {
    const deviceLoss = evaluateProductStatus({
      ...productBase,
      deviceFailureMode: "runtime-device-loss",
    });
    const fatal = evaluateProductStatus({
      ...productBase,
      fatalInstability: true,
    });
    expect(deviceLoss.text).not.toBe(fatal.text);
    expect(deviceLoss.text).toContain("Reload");
    expect(fatal.text).toContain("Reset required");
  });

  it("falls back to the five-state priority when no failure is latched", () => {
    expect(evaluateProductStatus({ ...productBase, paused: true }).state).toBe(
      "paused",
    );
    expect(
      evaluateProductStatus({ ...productBase, recording: true }).state,
    ).toBe("recording");
    expect(evaluateProductStatus(productBase)).toEqual({
      state: "running",
      text: "Running.",
    });
  });
});

describe("device failure latch", () => {
  it("keeps the latch on a failed recreation", () => {
    const controller = new DeviceFailureController();
    controller.report("recreation-failure");
    expect(controller.isFailed).toBe(true);
    expect(controller.kind).toBe("recreation-failure");
    expect(controller.attemptRecovery(false)).toBe(true);
    expect(controller.isFailed).toBe(true);
  });

  it("clears the latch only on a successful recreation", () => {
    const controller = new DeviceFailureController();
    controller.report("runtime-device-loss");
    expect(controller.isFailed).toBe(true);
    expect(controller.attemptRecovery(true)).toBe(false);
    expect(controller.isFailed).toBe(false);
    expect(controller.kind).toBeNull();
  });
});
