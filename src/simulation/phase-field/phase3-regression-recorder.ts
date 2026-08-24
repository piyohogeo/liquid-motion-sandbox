/**
 * Live Phase 3 regression recorder. Consumes solver diagnostics and metrics,
 * retains a bounded compact timeline, and produces a Phase3RegressionReport at
 * download time. It never alters the solver state.
 */
import type { ProbeMetrics } from "../../gpu/webgpu-probe";
import type { FieldMemoryAccounting } from "../gpu/phase-field-memory";
import type { PhaseFieldDiagnostics } from "../gpu/phase-field-solver";
import {
  DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG,
  DEFAULT_PHASE3_HUMAN_VERIFICATION,
  detectPhase3RegressionEvents,
  type Phase3EventDetectorConfig,
  type Phase3HumanVerification,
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
    const metrics = last?.metrics ?? null;
    if (last && diagnostics.simulationStep < last.diagnostics.simulationStep) {
      // The simulation step counter restarted (the solver state was reset
      // without going through a tier change). Begin a new epoch instead of
      // mixing two epochs into one non-monotonic timeline.
      this.samples = [];
    }
    this.samples.push({ diagnostics, metrics });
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
    eventDetector?: Phase3EventDetectorConfig;
    humanVerification?: Phase3HumanVerification;
    fieldMemory?: FieldMemoryAccounting;
  }): Phase3RegressionReport | null {
    if (this.samples.length === 0) {
      return null;
    }
    const detector =
      input.eventDetector ?? DEFAULT_PHASE3_EVENT_DETECTOR_CONFIG;
    const timeline: Phase3RegressionTimelineSample[] = this.samples.map(
      ({ diagnostics }) => ({
        simulationStep: diagnostics.simulationStep,
        maximumInterfaceHeight: diagnostics.maximumInterfaceHeight,
        neckWidthFraction: diagnostics.neckWidthFraction,
        separationRowY: diagnostics.separationRowY,
        detachedWaxMass: diagnostics.detachedWaxMass,
        coherentElevatedWaxMass: diagnostics.coherentElevatedWaxMass,
        coherentElevatedWaxHeightFraction:
          diagnostics.coherentElevatedWaxHeightFraction,
        phaseCenterY: diagnostics.phaseCenterY,
        initialPhaseCenterY: diagnostics.initialPhaseCenterY,
      }),
    );
    const firstDiagnostics = this.samples[0]?.diagnostics;
    const events: Phase3RegressionEvents = detectPhase3RegressionEvents(
      timeline,
      input.provenance.grid.height,
      detector,
      firstDiagnostics?.initialPhaseMass ?? Number.NaN,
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
      targetStepsPerSecond: metrics?.targetPhysicalStepsPerSecond ?? null,
      displayFps: metrics?.displayFps ?? null,
      fieldMemoryBytes: input.fieldMemory?.fieldMemoryBytes ?? null,
      residentFieldMemoryBytes:
        input.fieldMemory?.residentFieldMemoryBytes ?? null,
      temporaryDiagnosticMemoryBytes:
        input.fieldMemory?.temporaryDiagnosticMemoryBytes ?? null,
      governorMode: metrics?.governor?.mode ?? null,
      governorBudgetMilliseconds: metrics?.governor?.budgetMilliseconds ?? null,
      submittedBatchSize: metrics?.governor?.submittedBatchSize ?? null,
      inFlightSubmissions: metrics?.governor?.inFlightSubmissions ?? null,
      maxInFlightSubmissions: metrics?.governor?.maxInFlightSubmissions ?? null,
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
      humanVerification: input.humanVerification ?? {
        ...DEFAULT_PHASE3_HUMAN_VERIFICATION,
      },
      eventDetector: detector,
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
  targetStepsPerSecond: null,
  displayFps: null,
  fieldMemoryBytes: null,
  residentFieldMemoryBytes: null,
  temporaryDiagnosticMemoryBytes: null,
  governorMode: null,
  governorBudgetMilliseconds: null,
  submittedBatchSize: null,
  inFlightSubmissions: null,
  maxInFlightSubmissions: null,
});
