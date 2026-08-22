import { describe, expect, it } from "vitest";

import {
  phaseFieldUpdateShader as phaseFieldUpdateShaderSource,
  waxMassProjectionCorrectionShader,
  waxMassProjectionPartialShader,
  waxMassProjectionReduceShader,
} from "./phase-field-shaders";

const phaseFieldUpdateShader = phaseFieldUpdateShaderSource();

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

  it("removes the per-step global wall-mass atomic from the phase update", () => {
    expect(phaseFieldUpdateShader).not.toContain("rawIncrementFixed");
    expect(phaseFieldUpdateShader).not.toContain("weightFixed");
    expect(phaseFieldUpdateShader).not.toContain("atomicAdd");
  });

  it("projects mass through workgroup partial sums and a hierarchical reduction", () => {
    expect(waxMassProjectionPartialShader).toContain(
      "var<workgroup> partialMass",
    );
    expect(waxMassProjectionPartialShader).toContain(
      "4.0 * clamped * (1.0 - clamped)",
    );
    expect(waxMassProjectionReduceShader).toContain("reduceInputOffset");
    expect(waxMassProjectionReduceShader).toContain("workgroup_size(64)");
    expect(waxMassProjectionReduceShader).toContain(
      "reduceOutputOffset + workgroup.x",
    );
    expect(waxMassProjectionReduceShader).not.toContain(
      "reduceOutputOffset + id.x",
    );
    expect(waxMassProjectionCorrectionShader).toContain(
      "massError * weight / totalWeight",
    );
  });

  it("pins the bottom Wax core and reduces the film deficit", () => {
    expect(phaseFieldUpdateShader).toContain("bottomFilmPinnedCoreCells");
    expect(phaseFieldUpdateShader).toContain("destination[index] = 1.0");
    expect(phaseFieldUpdateShader).toContain("compensation[index] = 0.0");
    expect(waxMassProjectionPartialShader).toContain("bottomDeficit");
    expect(waxMassProjectionPartialShader).toContain("bottomFilmMinimumPhase");
    expect(waxMassProjectionPartialShader).toContain("addWeight");
    expect(waxMassProjectionPartialShader).toContain("removeWeight");
    expect(waxMassProjectionCorrectionShader).toContain("pinnedCoreCells");
    expect(waxMassProjectionCorrectionShader).toContain("bottomRefillApplied");
    expect(waxMassProjectionCorrectionShader).toContain(
      "interfaceTransferApplied",
    );
    expect(waxMassProjectionCorrectionShader).toContain(
      "unappliedResidualBits",
    );
  });
});
