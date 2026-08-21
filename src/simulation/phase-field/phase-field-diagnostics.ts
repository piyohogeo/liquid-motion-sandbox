export interface DiagnosticFiniteCounts {
  fullyFinite: number;
  phase: number;
  temperature: number;
  distributions: number;
  derivedSpeed: number;
}

export interface DiagnosticNonFiniteCounts {
  phase: number;
  temperature: number;
  distributions: number;
  derivedSpeed: number;
}

export interface DiagnosticCellSample {
  phase: number;
  temperature: number;
  distributions: readonly number[];
  derivedSpeed: number;
}

export const RETIMED_DIAGNOSTIC_STEP_INTERVAL = 64;

export const shouldSamplePhaseFieldDiagnostics = (input: {
  retimingMultiplier: number;
  simulationStep: number;
  lastDiagnosticSimulationStep: number;
  framesSinceMetrics: number;
  readPending: boolean;
}): boolean => {
  if (input.readPending) return false;
  return input.retimingMultiplier >= 2
    ? input.simulationStep - input.lastDiagnosticSimulationStep >=
        RETIMED_DIAGNOSTIC_STEP_INTERVAL
    : input.framesSinceMetrics % 30 === 0;
};

export const classifyDiagnosticCell = (
  sample: Readonly<DiagnosticCellSample>,
): {
  anyNonFinite: boolean;
  nonFinite: DiagnosticNonFiniteCounts;
  finite: DiagnosticFiniteCounts;
} => {
  const phaseFinite = Number.isFinite(sample.phase);
  const temperatureFinite = Number.isFinite(sample.temperature);
  const distributionsFinite = sample.distributions.every(Number.isFinite);
  const speedFinite = Number.isFinite(sample.derivedSpeed);
  const fullyFinite =
    phaseFinite && temperatureFinite && distributionsFinite && speedFinite;
  return {
    anyNonFinite: !fullyFinite,
    nonFinite: {
      phase: phaseFinite ? 0 : 1,
      temperature: temperatureFinite ? 0 : 1,
      distributions: distributionsFinite ? 0 : 1,
      derivedSpeed: speedFinite ? 0 : 1,
    },
    finite: {
      fullyFinite: fullyFinite ? 1 : 0,
      phase: phaseFinite ? 1 : 0,
      temperature: temperatureFinite ? 1 : 0,
      distributions: distributionsFinite ? 1 : 0,
      derivedSpeed: speedFinite ? 1 : 0,
    },
  };
};

export const finiteRangeOrNull = (
  finiteSampleCount: number,
  minimum: number,
  maximum: number,
): [number, number] | null =>
  finiteSampleCount > 0 && Number.isFinite(minimum) && Number.isFinite(maximum)
    ? [minimum, maximum]
    : null;
