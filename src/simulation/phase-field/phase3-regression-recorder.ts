/**
 * Live Phase 3 regression recorder. Consumes solver diagnostics and metrics,
 * retains a bounded compact timeline, and produces a Phase3RegressionReport at
 * download time. It never alters the solver state.
 */
import type { ProbeMetrics } from "../../gpu/webgpu-probe";
import type { PhaseFieldDiagnostics } from "../gpu/phase-field-solver";
import {
  detectPhase3RegressionEvents,
  type Phase3RegressionCheckpoint,
  type Phase3RegressionCheckpointLabel,
  type Phase3RegressionEvents,
  type Phase3RegressionMassProjection,
  type Phase3RegressionNumericSnapshot,
  type Phase3RegressionProvenance,
  type Phase3RegressionReport,
  type Phase3RegressionTimelineSample,
} from "./phase3-regression";

const MAX_RETAINED_SAMPLES = 4096;

interface RetainedSample {
  diagnostics: PhaseFieldDiagnostics;
  metrics: ProbeMetrics | null;
}

export class Phase3RegressionRecorder {
  private samples: RetainedSample[] = [];

  reset(): void {
    this.samples = [];
  }

  recordDiagnostics(diagnostics: PhaseFieldDiagnostics): void {
    const last = this.samples.at(-1);
    this.samples.push({ diagnostics, metrics: last?.metrics ?? null });
    if (this.samples.length > MAX_RETAINED_SAMPLES) {
      this.samples.shift();
    }
  }

  recordMetrics(metrics: ProbeMetrics): void {
    const last = this.samples.at(-1);
    if (last) last.metrics = metrics;
  }

  get sampleCount(): number {
    return this.samples.length;
  }

  buildReport(input: {
    provenance: Phase3RegressionProvenance;
    errors: {
      webGpuValidationErrors: number;
      browserErrors: number;
      deviceLost: boolean;
    };
  }): Phase3RegressionReport | null {
    if (this.samples.length === 0) {
      return null;
    }
    const timeline: Phase3RegressionTimelineSample[] = this.samples.map(
      ({ diagnostics }) => ({
        simulationStep: diagnostics.simulationStep,
        maximumInterfaceHeight: diagnostics.maximumInterfaceHeight,
        neckWidthFraction: diagnostics.neckWidthFraction,
        separationRowY: diagnostics.separationRowY,
        detachedWaxMass: diagnostics.detachedWaxMass,
        phaseCenterY: diagnostics.phaseCenterY,
        initialPhaseCenterY: diagnostics.initialPhaseCenterY,
      }),
    );
    const events: Phase3RegressionEvents = detectPhase3RegressionEvents(
      timeline,
      input.provenance.grid.height,
    );

    const snapshotOf = (
      diagnostics: PhaseFieldDiagnostics,
      metrics: ProbeMetrics | null,
    ): Phase3RegressionNumericSnapshot => ({
      phaseMassDrift:
        diagnostics.phaseMass === null || diagnostics.initialPhaseMass === 0
          ? null
          : (diagnostics.phaseMass - diagnostics.initialPhaseMass) /
            diagnostics.initialPhaseMass,
      minimumPhase: diagnostics.minimumPhase,
      maximumPhase: diagnostics.maximumPhase,
      minimumTemperature: diagnostics.minimumTemperature,
      maximumTemperature: diagnostics.maximumTemperature,
      maximumSpeed: diagnostics.maximumSpeed,
      nonFiniteCellCount: diagnostics.nonFiniteCellCount,
      finiteSampleCount: diagnostics.finiteSampleCount,
      gpuStepMilliseconds: metrics?.gpuStepMilliseconds ?? null,
      gpuCapacityStepsPerSecond: metrics?.gpuCapacityStepsPerSecond ?? null,
      physicalStepsPerSecond: metrics?.submittedStepsPerSecond ?? null,
      displayFps: metrics?.displayFps ?? null,
      fieldMemoryBytes: null,
    });

    const firstAtOrAfter = (step: number): RetainedSample | undefined =>
      this.samples.find(
        ({ diagnostics }) => diagnostics.simulationStep >= step,
      );

    const checkpoint = (
      label: Phase3RegressionCheckpointLabel,
      sample: RetainedSample | undefined,
    ): Phase3RegressionCheckpoint => ({
      label,
      simulationStep: sample?.diagnostics.simulationStep ?? null,
      snapshot: sample
        ? snapshotOf(sample.diagnostics, sample.metrics)
        : emptySnapshot(),
    });

    const stepOf = (step: number | null): RetainedSample | undefined =>
      step === null
        ? undefined
        : this.samples.find(
            ({ diagnostics }) => diagnostics.simulationStep >= step,
          );

    const checkpoints: Phase3RegressionCheckpoint[] = [
      checkpoint("step-10000", firstAtOrAfter(10_000)),
      checkpoint("step-50000", firstAtOrAfter(50_000)),
      checkpoint("first-separation", stepOf(events.separationStep)),
      checkpoint("first-rise", stepOf(events.riseStep)),
      checkpoint("first-fall-or-reconnect", stepOf(events.reconnectionStep)),
      checkpoint("cycle-end", undefined),
      checkpoint("test-end", this.samples.at(-1)),
    ];

    const last = this.samples.at(-1);
    if (!last) return null;
    const projection = last.diagnostics.projection;

    const massProjection: Phase3RegressionMassProjection = {
      targetWaxMass: projection.targetWaxMass,
      latestPreProjectionMassError: projection.latestPreProjectionMassError,
      maximumPreProjectionError: projection.maximumAbsolutePreProjectionError,
      maximumCorrectionApplied: projection.maximumCorrectionApplied,
      cumulativeBottomRefillApplied: projection.cumulativeBottomRefillApplied,
      cumulativeInterfaceTransferPositive:
        projection.cumulativeInterfaceTransferPositive,
      cumulativeInterfaceTransferNegative:
        projection.cumulativeInterfaceTransferNegative,
      projectionCount: projection.projectionCount,
      lastProjectionStep: projection.lastProjectionSimulationStep,
      averageAdditionalDispatchesPerStep:
        projection.averageAdditionalDispatchesPerStep,
    };

    const final = snapshotOf(last.diagnostics, last.metrics);

    return {
      schemaVersion: input.provenance.schemaVersion,
      kind: "phase3-regression-report",
      provenance: input.provenance,
      canonicalMatch: false,
      canonicalMismatches: [],
      errors: input.errors,
      final,
      checkpoints,
      events,
      massProjection,
    };
  }
}

const emptySnapshot = (): Phase3RegressionNumericSnapshot => ({
  phaseMassDrift: null,
  minimumPhase: null,
  maximumPhase: null,
  minimumTemperature: null,
  maximumTemperature: null,
  maximumSpeed: null,
  nonFiniteCellCount: null,
  finiteSampleCount: null,
  gpuStepMilliseconds: null,
  gpuCapacityStepsPerSecond: null,
  physicalStepsPerSecond: null,
  displayFps: null,
  fieldMemoryBytes: null,
});
