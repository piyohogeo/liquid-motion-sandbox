import { describe, expect, it } from "vitest";

import type { PhaseFieldDiagnostics } from "../gpu/phase-field-solver";
import { Phase3RegressionRecorder } from "./phase3-regression-recorder";

/**
 * The recorder's epoch guard only reads `simulationStep`, so the test supplies
 * a minimal shape; the remaining fields are irrelevant to the regression check.
 */
const diagnosticsAt = (step: number): PhaseFieldDiagnostics =>
  ({ simulationStep: step }) as unknown as PhaseFieldDiagnostics;

describe("Phase 3 regression recorder", () => {
  it("keeps a monotonic timeline across a normal run", () => {
    const recorder = new Phase3RegressionRecorder();
    recorder.recordDiagnostics(diagnosticsAt(1000));
    recorder.recordDiagnostics(diagnosticsAt(2000));
    recorder.recordDiagnostics(diagnosticsAt(3000));
    expect(recorder.sampleCount).toBe(3);
  });

  it("begins a new epoch when the step counter restarts", () => {
    const recorder = new Phase3RegressionRecorder();
    recorder.recordDiagnostics(diagnosticsAt(2_700_000));
    recorder.recordDiagnostics(diagnosticsAt(2_700_500));
    // The solver state was reset (step counter back to 0) without a tier
    // change: the recorder must discard the previous epoch instead of mixing
    // non-monotonic steps into one timeline.
    recorder.recordDiagnostics(diagnosticsAt(0));
    recorder.recordDiagnostics(diagnosticsAt(500));
    expect(recorder.sampleCount).toBe(2);
  });
});
