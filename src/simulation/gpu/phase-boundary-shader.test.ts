import { describe, expect, it } from "vitest";

import { phaseFieldUpdateShader } from "./phase-field-shaders";

describe("GPU conservative phase wall flux", () => {
  it("returns early only for the neutral no-flux wall mode", () => {
    expect(phaseFieldUpdateShader).toContain(
      "boundaryMode == PHASE_BOUNDARY_NEUTRAL_NO_FLUX",
    );
    expect(phaseFieldUpdateShader).toMatch(
      /fn regularizationFlux[\s\S]*if \(crossesNeutralNoFluxPhaseBoundary\(a, b\)\) \{\s*return 0\.0;\s*\}[\s\S]*let gradient/,
    );
    expect(phaseFieldUpdateShader).not.toContain(
      "crossesImpermeablePhaseBoundary",
    );
  });

  it("retains the bottom contact-angle ghost sampler for shape gradients", () => {
    expect(phaseFieldUpdateShader).toContain("position.y < dimensions.y");
    expect(phaseFieldUpdateShader).toContain(
      "params.bottomContactAngleCotangent",
    );
    expect(phaseFieldUpdateShader).toContain("fn normalAt");
  });
});
