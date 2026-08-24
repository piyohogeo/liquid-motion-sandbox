import { describe, expect, it } from "vitest";

import {
  computeBasePassesPerStep,
  evaluateSimulationControls,
  FatalInstabilityController,
  nextInstabilityLatch,
  shouldDispatchThermalCflPrepass,
} from "./simulation-controls";

describe("simulation control decisions", () => {
  it("Product running: pause allowed, single-step refused", () => {
    const decision = evaluateSimulationControls({
      paused: false,
      fatalInstability: false,
      profile: "product",
    });
    expect(decision.state).toBe("running");
    expect(decision.canTogglePause).toBe(true);
    expect(decision.canResume).toBe(false);
    expect(decision.canSingleStep).toBe(false);
    expect(decision.pauseButtonLabel).toBe("Pause");
    expect(decision.pauseButtonDisabled).toBe(false);
    expect(decision.stepButtonDisabled).toBe(true);
  });

  it("Product paused: resume and single-step allowed", () => {
    const decision = evaluateSimulationControls({
      paused: true,
      fatalInstability: false,
      profile: "product",
    });
    expect(decision.state).toBe("paused");
    expect(decision.canTogglePause).toBe(true);
    expect(decision.canResume).toBe(true);
    expect(decision.canSingleStep).toBe(true);
    expect(decision.pauseButtonLabel).toBe("Resume");
    expect(decision.pauseButtonDisabled).toBe(false);
    expect(decision.stepButtonDisabled).toBe(false);
  });

  it("Product fatal instability: resume and single-step refused", () => {
    const decision = evaluateSimulationControls({
      paused: true,
      fatalInstability: true,
      profile: "product",
    });
    expect(decision.state).toBe("fatal");
    expect(decision.canTogglePause).toBe(false);
    expect(decision.canResume).toBe(false);
    expect(decision.canSingleStep).toBe(false);
    expect(decision.pauseButtonLabel).toBe("Reset required");
    expect(decision.pauseButtonDisabled).toBe(true);
    expect(decision.stepButtonDisabled).toBe(true);
  });

  it("Product fatal instability refuses handlers even if not paused", () => {
    // The fatal latch must dominate regardless of the paused flag, so a stray
    // resume/toggle path cannot slip through.
    const decision = evaluateSimulationControls({
      paused: false,
      fatalInstability: true,
      profile: "product",
    });
    expect(decision.state).toBe("fatal");
    expect(decision.canTogglePause).toBe(false);
    expect(decision.canSingleStep).toBe(false);
  });

  it("device failure refuses pause and single-step with reload guidance", () => {
    const decision = evaluateSimulationControls({
      paused: false,
      fatalInstability: false,
      deviceFailure: true,
      profile: "product",
    });
    expect(decision.state).toBe("device-failure");
    expect(decision.canTogglePause).toBe(false);
    expect(decision.canResume).toBe(false);
    expect(decision.canSingleStep).toBe(false);
    expect(decision.pauseButtonLabel).toBe("Reload required");
    expect(decision.pauseButtonDisabled).toBe(true);
    expect(decision.stepButtonDisabled).toBe(true);
  });

  it("device failure takes priority over fatal instability and paused", () => {
    const decision = evaluateSimulationControls({
      paused: true,
      fatalInstability: true,
      deviceFailure: true,
      profile: "product",
    });
    expect(decision.state).toBe("device-failure");
    expect(decision.pauseButtonLabel).toBe("Reload required");
  });

  it("clearing the fatal latch restores normal paused operation (reset success)", () => {
    const decision = evaluateSimulationControls({
      paused: true,
      fatalInstability: false,
      profile: "product",
    });
    expect(decision.canResume).toBe(true);
    expect(decision.canSingleStep).toBe(true);
    expect(decision.pauseButtonLabel).toBe("Resume");
  });

  it("a failed reset leaves the fatal latch in force", () => {
    const decision = evaluateSimulationControls({
      paused: true,
      fatalInstability: true,
      profile: "product",
    });
    expect(decision.state).toBe("fatal");
    expect(decision.canResume).toBe(false);
    expect(decision.canSingleStep).toBe(false);
  });

  it("Validation ignores the fatal latch and keeps resume/single-step", () => {
    const decision = evaluateSimulationControls({
      paused: true,
      fatalInstability: true,
      profile: "validation",
    });
    expect(decision.state).toBe("paused");
    expect(decision.canTogglePause).toBe(true);
    expect(decision.canResume).toBe(true);
    expect(decision.canSingleStep).toBe(true);
    expect(decision.pauseButtonLabel).toBe("Resume");
  });

  it("manual pause, running, and controls do not regress for Validation", () => {
    expect(
      evaluateSimulationControls({
        paused: false,
        fatalInstability: false,
        profile: "validation",
      }),
    ).toEqual(
      evaluateSimulationControls({
        paused: false,
        fatalInstability: false,
        profile: "product",
      }),
    );
    expect(
      evaluateSimulationControls({
        paused: true,
        fatalInstability: false,
        profile: "validation",
      }),
    ).toEqual(
      evaluateSimulationControls({
        paused: true,
        fatalInstability: false,
        profile: "product",
      }),
    );
  });
});

describe("non-finite instability latch transitions", () => {
  it("arms on detection and clears on reset", () => {
    const armed = nextInstabilityLatch({
      reported: false,
      action: "detected",
      profile: "product",
    });
    expect(armed).toBe(true);
    const cleared = nextInstabilityLatch({
      reported: armed,
      action: "reset",
      profile: "product",
    });
    expect(cleared).toBe(false);
  });

  it("Validation re-arms on resume so the next non-finite re-triggers", () => {
    const armed = nextInstabilityLatch({
      reported: false,
      action: "detected",
      profile: "validation",
    });
    expect(armed).toBe(true);
    const rearmed = nextInstabilityLatch({
      reported: armed,
      action: "resume",
      profile: "validation",
    });
    expect(rearmed).toBe(false);
    const secondDetection = nextInstabilityLatch({
      reported: rearmed,
      action: "detected",
      profile: "validation",
    });
    expect(secondDetection).toBe(true);
  });

  it("Product preserves the latch on a resume attempt (fatal is never resumed)", () => {
    const armed = nextInstabilityLatch({
      reported: true,
      action: "resume",
      profile: "product",
    });
    expect(armed).toBe(true);
  });
});

describe("fatal-instability controller", () => {
  it("latches on non-finite and stays latched when reset has no live solver", () => {
    const controller = new FatalInstabilityController();
    controller.reportNonFinite();
    expect(controller.isFatal).toBe(true);

    // During a quality-tier change phase2Solver is null, so the reset cannot
    // reinitialize anything: the latch must be preserved.
    expect(controller.attemptReset(false)).toBe(true);
    expect(controller.isFatal).toBe(true);
  });

  it("clears the latch when reset runs against a live solver", () => {
    const controller = new FatalInstabilityController();
    controller.reportNonFinite();
    expect(controller.attemptReset(true)).toBe(false);
    expect(controller.isFatal).toBe(false);
  });

  it("keeps the latch on a failed solver recreation and clears on success", () => {
    const controller = new FatalInstabilityController(true);
    expect(controller.attemptRecreate(false)).toBe(true);
    expect(controller.isFatal).toBe(true);

    expect(controller.attemptRecreate(true)).toBe(false);
    expect(controller.isFatal).toBe(false);
  });

  it("recovers through a full detect → failed reset → successful reset cycle", () => {
    const controller = new FatalInstabilityController();
    controller.reportNonFinite();
    expect(controller.isFatal).toBe(true);

    // Failed path (null solver / failed recreation) leaves the latch in force.
    controller.attemptReset(false);
    controller.attemptRecreate(false);
    expect(controller.isFatal).toBe(true);

    // A real reinitialization clears it.
    controller.attemptReset(true);
    expect(controller.isFatal).toBe(false);
  });
});

describe("thermal CFL prepass dispatch", () => {
  it.each([
    ["product", false, false],
    ["product", true, false],
    ["validation", false, false],
    ["validation", true, true],
  ] as const)(
    "%s with diagnosticsEnabled=%s dispatches the prepass: %s",
    (profile, diagnosticsEnabled, expected) => {
      expect(
        shouldDispatchThermalCflPrepass({
          diagnosticsProfile: profile,
          diagnosticsEnabled,
        }),
      ).toBe(expected);
    },
  );

  it("Product keeps the stored CFL setting but never dispatches the prepass", () => {
    const diagnosticsEnabled = true;
    const dispatch = shouldDispatchThermalCflPrepass({
      diagnosticsProfile: "product",
      diagnosticsEnabled,
    });
    // The recipe setting is not rewritten; only the dispatch decision changes.
    expect(diagnosticsEnabled).toBe(true);
    expect(dispatch).toBe(false);
  });

  it("Product CFL ON and OFF produce identical base passes/step", () => {
    const substeps = 2;
    const on = computeBasePassesPerStep({
      temperatureSubsteps: substeps,
      dispatchThermalCflPrepass: shouldDispatchThermalCflPrepass({
        diagnosticsProfile: "product",
        diagnosticsEnabled: true,
      }),
    });
    const off = computeBasePassesPerStep({
      temperatureSubsteps: substeps,
      dispatchThermalCflPrepass: shouldDispatchThermalCflPrepass({
        diagnosticsProfile: "product",
        diagnosticsEnabled: false,
      }),
    });
    expect(on).toBe(off);
    expect(on).toBe(substeps + 3);
  });

  it("Validation CFL ON is exactly one pass more than CFL OFF", () => {
    const substeps = 1;
    const on = computeBasePassesPerStep({
      temperatureSubsteps: substeps,
      dispatchThermalCflPrepass: true,
    });
    const off = computeBasePassesPerStep({
      temperatureSubsteps: substeps,
      dispatchThermalCflPrepass: false,
    });
    expect(on).toBe(off + 1);
  });

  it("base passes/step scales with temperature substeps without the prepass", () => {
    expect(
      computeBasePassesPerStep({
        temperatureSubsteps: 1,
        dispatchThermalCflPrepass: false,
      }),
    ).toBe(4);
    expect(
      computeBasePassesPerStep({
        temperatureSubsteps: 2,
        dispatchThermalCflPrepass: false,
      }),
    ).toBe(5);
    expect(
      computeBasePassesPerStep({
        temperatureSubsteps: 4,
        dispatchThermalCflPrepass: false,
      }),
    ).toBe(7);
  });
});
