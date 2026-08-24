import { describe, expect, it } from "vitest";

import {
  phaseFieldDiagnosticsShader,
  phaseFieldOperationalDiagnosticsShader,
} from "./phase-field-shaders";

const diagnosticOutputStructOf = (shader: string): string => {
  const start = shader.indexOf("struct DiagnosticOutput {");
  expect(start).toBeGreaterThanOrEqual(0);
  const end = shader.indexOf("\n}\n", start);
  expect(end).toBeGreaterThan(start);
  return shader.slice(start, end + 3);
};

describe("diagnostics profile shader contract", () => {
  it("Validation shader binds the diagnostic-only row buffer", () => {
    const shader = phaseFieldDiagnosticsShader("f32");
    expect(shader).toContain("struct RowDiagnostic");
    expect(shader).toContain("@group(0) @binding(5)");
    expect(shader).toContain(
      "var<storage, read_write> rows: array<RowDiagnostic>",
    );
  });

  it("Product operational shader has no diagnostic-only row binding", () => {
    const shader = phaseFieldOperationalDiagnosticsShader("f32");
    expect(shader).not.toContain("RowDiagnostic");
    expect(shader).not.toContain("@binding(5)");
  });

  it("keeps an identical compact DiagnosticOutput layout across profiles", () => {
    expect(
      diagnosticOutputStructOf(phaseFieldOperationalDiagnosticsShader("f32")),
    ).toBe(diagnosticOutputStructOf(phaseFieldDiagnosticsShader("f32")));
  });

  it("Product operational shader computes non-finite counts only", () => {
    const shader = phaseFieldOperationalDiagnosticsShader("f32");
    expect(shader).toContain("atomicAdd(&output.nonFiniteCellCount");
    expect(shader).toContain("atomicAdd(&output.phaseNonFiniteCellCount");
    expect(shader).toContain("atomicAdd(&output.temperatureNonFiniteCellCount");
    expect(shader).toContain(
      "atomicAdd(&output.distributionNonFiniteCellCount",
    );
    expect(shader).toContain("atomicAdd(&output.speedNonFiniteCellCount");
    // No Wax shape analysis, contact-angle measurement, or phase-mass/center
    // reduction is performed by the Product shader.
    expect(shader).not.toContain("waxDominantCellCount");
    expect(shader).not.toContain("atomicAdd(&output.phaseMassBits");
    expect(shader).not.toContain(
      "atomicAdd(&output.bottomContactAngleMilliDegreesSum",
    );
    expect(shader).not.toContain("atomicAdd(&output.bottomPhaseMassFixed");
  });
});
