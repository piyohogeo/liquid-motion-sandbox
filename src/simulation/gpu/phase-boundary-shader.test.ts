import { describe, expect, it } from "vitest";

import {
  bottomWettingMassCorrectionShader,
  bottomWettingMassResetShader,
  phaseFieldUpdateShader,
} from "./phase-field-shaders";

describe("GPU conservative phase wall flux", () => {
  it("keeps every physical face impermeable except the prescribed bottom wall-energy face", () => {
    expect(phaseFieldUpdateShader).toContain(
      "crossesImpermeablePhaseBoundary(a, b)",
    );
    expect(phaseFieldUpdateShader).toMatch(
      /fn regularizationFlux[\s\S]*if \(crossesImpermeablePhaseBoundary\(a, b\)\) \{\s*return 0\.0;\s*\}[\s\S]*let gradient/,
    );
    expect(phaseFieldUpdateShader).toContain(
      "crossesBottomWallFreeEnergyBoundary(a, b)",
    );
  });

  it("shares the cubic wall-free-energy ghost sampler with shape gradients", () => {
    expect(phaseFieldUpdateShader).toContain("position.y < dimensions.y");
    expect(phaseFieldUpdateShader).toContain("params.bottomWettingCoefficient");
    expect(phaseFieldUpdateShader).toContain("wallPhase * (1.0 - wallPhase)");
    expect(phaseFieldUpdateShader).toContain("fn normalAt");
  });

  it("keeps the legacy mode on the prior wall-face flux path", () => {
    expect(phaseFieldUpdateShader).toContain(
      "boundaryMode == PHASE_BOUNDARY_BOTTOM_WETTING_LEGACY",
    );
    expect(phaseFieldUpdateShader).toMatch(
      /PHASE_BOUNDARY_BOTTOM_WETTING_LEGACY\) \{\s*return false;/,
    );
    expect(phaseFieldUpdateShader).toContain("abs(tangentialGradient)");
  });

  it("records and compensates the wall-induced mass change", () => {
    expect(phaseFieldUpdateShader).toContain("wettingMass.rawIncrementFixed");
    expect(phaseFieldUpdateShader).toContain("wettingMass.weightFixed");
    expect(bottomWettingMassCorrectionShader).toContain(
      "-massChange * weight / weightSum",
    );
    expect(bottomWettingMassResetShader).toContain(
      "atomicStore(&wettingMass.rawIncrementFixed, 0)",
    );
  });
});
