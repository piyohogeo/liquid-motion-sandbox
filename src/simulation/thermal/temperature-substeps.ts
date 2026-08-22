export const TEMPERATURE_SUBSTEP_CHOICES = [1, 2, 4, 8, 16, 32, 64] as const;
export type ManualTemperatureSubsteps =
  (typeof TEMPERATURE_SUBSTEP_CHOICES)[number];
export type TemperatureSubstepsMode = "auto" | "manual";

export type TemperatureTransportScheme = "upwind" | "semi-lagrangian";

export const isTemperatureTransportScheme = (
  value: unknown,
): value is TemperatureTransportScheme =>
  value === "upwind" || value === "semi-lagrangian";

export interface TemperatureTransportSettings {
  diagnosticsEnabled: boolean;
  cflTarget: number;
  substepsMode: TemperatureSubstepsMode;
  manualSubsteps: ManualTemperatureSubsteps;
  scheme: TemperatureTransportScheme;
}

export const DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS = {
  diagnosticsEnabled: false,
  cflTarget: 0.9,
  substepsMode: "auto",
  manualSubsteps: 1,
  scheme: "upwind",
} as const satisfies TemperatureTransportSettings;

export interface TemperatureCflObservation {
  rawDiffusionCfl: number | null;
  rawAdvectionCfl: number | null;
  rawTotalCfl: number | null;
  effectiveSubstepCfl: number | null;
  exceedsBeforeSubsteps: boolean;
  exceedsAfterSubsteps: boolean;
  observedRequiredSubsteps: number | null;
  nonFiniteInput: boolean;
}

export interface TemperatureCflDiagnostics {
  enabled: boolean;
  scheme: TemperatureTransportScheme;
  target: number;
  effectiveSubsteps: number;
  evaluatedCellUpdates: number;
  maximumRawDiffusionCfl: number | null;
  maximumRawAdvectionCfl: number | null;
  maximumRawTotalCfl: number | null;
  maximumEffectiveSubstepCfl: number | null;
  cellsExceedingTargetBeforeSubsteps: number;
  cellsExceedingTargetAfterSubsteps: number;
  observedRequiredSubsteps: number | null;
  diffusionRequiredSubsteps: number | null;
  intervalMinimumTemperature: number | null;
  intervalMaximumTemperature: number | null;
  nonFiniteTemperatureCellUpdates: number;
  cflNonFiniteInputCount: number;
  maximumBacktraceDistance: number | null;
  lifetimeMaximumBacktraceDistance: number | null;
  wallClippedDepartureCount: number;
  periodicWrappedDepartureCount: number;
  nonFiniteVelocityCount: number;
}

export const validateTemperatureTransportSettings = (
  settings: Readonly<TemperatureTransportSettings>,
): void => {
  if (typeof settings.diagnosticsEnabled !== "boolean") {
    throw new Error("Thermal CFL diagnostics enabled must be boolean.");
  }
  if (
    !Number.isFinite(settings.cflTarget) ||
    settings.cflTarget <= 0 ||
    settings.cflTarget > 1
  ) {
    throw new Error("Thermal CFL target must be > 0 and <= 1.");
  }
  if (settings.substepsMode !== "auto" && settings.substepsMode !== "manual") {
    throw new Error("Temperature substeps mode must be auto or manual.");
  }
  if (!isTemperatureTransportScheme(settings.scheme)) {
    throw new Error(
      "Temperature transport scheme must be upwind or semi-lagrangian.",
    );
  }
  if (!TEMPERATURE_SUBSTEP_CHOICES.includes(settings.manualSubsteps)) {
    throw new Error("Unsupported manual temperature substep count.");
  }
};

export const effectiveTemperatureSubsteps = (
  mode: TemperatureSubstepsMode,
  manualSubsteps: ManualTemperatureSubsteps,
  retimingMultiplier: ManualTemperatureSubsteps,
): ManualTemperatureSubsteps => {
  if (!TEMPERATURE_SUBSTEP_CHOICES.includes(manualSubsteps)) {
    throw new Error("Unsupported manual temperature substep count.");
  }
  return mode === "auto" ? retimingMultiplier : manualSubsteps;
};

/**
 * Departure-point diffusion uses the same five-point face-diffusivity stencil
 * as the canonical upwind pass, so the maximum raw diffusion CFL for the fixed
 * physical step is the sum of four face diffusivities at the maximum derived
 * thermal diffusivity: `4 * D_max` in lattice units (`dt = 1`).
 */
export const SEMI_LAGRANGIAN_DIFFUSION_STENCIL_SUM = 4;

export const semiLagrangianRawDiffusionCfl = (
  maximumDiffusivity: number,
): number => SEMI_LAGRANGIAN_DIFFUSION_STENCIL_SUM * maximumDiffusivity;

/**
 * Semi-Lagrangian Auto substeps depend only on the diffusion CFL, never on the
 * advection CFL. `requiredSubsteps = max(1, ceil(rawDiffusionCfl / target))`,
 * rounded up to the nearest supported choice.
 */
export const semiLagrangianAutoSubsteps = (input: {
  maximumDiffusivity: number;
  target: number;
}): ManualTemperatureSubsteps => {
  if (
    !Number.isFinite(input.maximumDiffusivity) ||
    input.maximumDiffusivity < 0
  ) {
    throw new Error(
      "Maximum derived thermal diffusivity must be finite and non-negative.",
    );
  }
  if (!Number.isFinite(input.target) || input.target <= 0 || input.target > 1) {
    throw new Error("Thermal CFL target must be > 0 and <= 1.");
  }
  const raw = semiLagrangianRawDiffusionCfl(input.maximumDiffusivity);
  const required = Math.max(1, Math.ceil(raw / input.target));
  return TEMPERATURE_SUBSTEP_CHOICES.find((choice) => choice >= required) ?? 64;
};

/**
 * True when a manually selected Semi-Lagrangian substep count would still leave
 * the per-substep diffusion CFL above the target. Used only to warn in the UI;
 * the manual selection is never silently clamped.
 */
export const semiLagrangianManualDiffusionExceedsTarget = (input: {
  maximumDiffusivity: number;
  target: number;
  substeps: ManualTemperatureSubsteps;
}): boolean => {
  const raw = semiLagrangianRawDiffusionCfl(input.maximumDiffusivity);
  return raw / input.substeps > input.target;
};

export const temperatureSubstepDt = (
  physicalDt: number,
  substeps: ManualTemperatureSubsteps,
): number => {
  if (!Number.isFinite(physicalDt) || physicalDt <= 0) {
    throw new Error(
      "Physical temperature timestep must be finite and positive.",
    );
  }
  return physicalDt / substeps;
};

export const finalTemperatureBufferIndex = (
  sourceIndex: 0 | 1,
  substeps: ManualTemperatureSubsteps,
): 0 | 1 => ((sourceIndex + substeps) % 2) as 0 | 1;

export const temperatureSubstepSourceIndices = (
  sourceIndex: 0 | 1,
  substeps: ManualTemperatureSubsteps,
): readonly (0 | 1)[] =>
  Array.from(
    { length: substeps },
    (_, index) => ((sourceIndex + index) % 2) as 0 | 1,
  );

export const boundaryCoupling = (dt: number, responseTime: number): number =>
  responseTime <= 0 ? 1 : 1 - Math.exp(-dt / responseTime);

export const composedBoundaryCoupling = (
  physicalDt: number,
  responseTime: number,
  substeps: ManualTemperatureSubsteps,
): number => {
  const perStep = boundaryCoupling(physicalDt / substeps, responseTime);
  return 1 - (1 - perStep) ** substeps;
};

export const observeTemperatureCfl = (input: {
  physicalDt: number;
  target: number;
  substeps: ManualTemperatureSubsteps;
  faceDiffusivities: readonly [number, number, number, number];
  outwardFaceVelocities: readonly [number, number, number, number];
}): TemperatureCflObservation => {
  const values = [
    input.physicalDt,
    input.target,
    ...input.faceDiffusivities,
    ...input.outwardFaceVelocities,
  ];
  if (
    values.some((value) => !Number.isFinite(value)) ||
    input.physicalDt <= 0 ||
    input.target <= 0 ||
    input.target > 1 ||
    input.faceDiffusivities.some((value) => value < 0)
  ) {
    return {
      rawDiffusionCfl: null,
      rawAdvectionCfl: null,
      rawTotalCfl: null,
      effectiveSubstepCfl: null,
      exceedsBeforeSubsteps: false,
      exceedsAfterSubsteps: false,
      observedRequiredSubsteps: null,
      nonFiniteInput: true,
    };
  }
  const rawDiffusionCfl =
    input.physicalDt *
    input.faceDiffusivities.reduce((sum, value) => sum + value, 0);
  const rawAdvectionCfl =
    input.physicalDt *
    input.outwardFaceVelocities.reduce(
      (sum, value) => sum + Math.max(0, value),
      0,
    );
  const rawTotalCfl = rawDiffusionCfl + rawAdvectionCfl;
  const effectiveSubstepCfl = rawTotalCfl / input.substeps;
  return {
    rawDiffusionCfl,
    rawAdvectionCfl,
    rawTotalCfl,
    effectiveSubstepCfl,
    exceedsBeforeSubsteps: rawTotalCfl > input.target,
    exceedsAfterSubsteps: effectiveSubstepCfl > input.target,
    observedRequiredSubsteps: Math.max(
      1,
      Math.ceil(rawTotalCfl / input.target),
    ),
    nonFiniteInput: false,
  };
};

const floatFromBits = (bits: number): number =>
  new Float32Array(new Uint32Array([bits]).buffer)[0] ?? 0;
const floatFromOrderedBits = (ordered: number): number => {
  const bits =
    (ordered & 0x80000000) === 0 ? ~ordered >>> 0 : ordered & 0x7fffffff;
  return floatFromBits(bits);
};

export const decodeTemperatureCflStatistics = (input: {
  values: Uint32Array;
  settings: Readonly<TemperatureTransportSettings>;
  effectiveSubsteps: ManualTemperatureSubsteps;
}): TemperatureCflDiagnostics => {
  const evaluated = input.values[0] ?? 0;
  const nonFiniteTemperature = input.values[11] ?? 0;
  const finiteCflSamples = evaluated > (input.values[8] ?? 0);
  const finiteTemperatureSamples = evaluated > nonFiniteTemperature;
  return {
    enabled: input.settings.diagnosticsEnabled,
    scheme: input.settings.scheme,
    target: input.settings.cflTarget,
    effectiveSubsteps: input.effectiveSubsteps,
    evaluatedCellUpdates: evaluated,
    maximumRawDiffusionCfl: finiteCflSamples
      ? floatFromBits(input.values[1] ?? 0)
      : null,
    maximumRawAdvectionCfl: finiteCflSamples
      ? floatFromBits(input.values[2] ?? 0)
      : null,
    maximumRawTotalCfl: finiteCflSamples
      ? floatFromBits(input.values[3] ?? 0)
      : null,
    maximumEffectiveSubstepCfl: finiteCflSamples
      ? floatFromBits(input.values[4] ?? 0)
      : null,
    cellsExceedingTargetBeforeSubsteps: input.values[5] ?? 0,
    cellsExceedingTargetAfterSubsteps: input.values[6] ?? 0,
    observedRequiredSubsteps: evaluated === 0 ? null : (input.values[7] ?? 0),
    cflNonFiniteInputCount: input.values[8] ?? 0,
    intervalMinimumTemperature: finiteTemperatureSamples
      ? floatFromOrderedBits(~(input.values[9] ?? 0) >>> 0)
      : null,
    intervalMaximumTemperature: finiteTemperatureSamples
      ? floatFromOrderedBits(input.values[10] ?? 0)
      : null,
    nonFiniteTemperatureCellUpdates: nonFiniteTemperature,
    diffusionRequiredSubsteps: evaluated === 0 ? null : (input.values[16] ?? 0),
    maximumBacktraceDistance: finiteCflSamples
      ? floatFromBits(input.values[12] ?? 0)
      : null,
    lifetimeMaximumBacktraceDistance: null,
    wallClippedDepartureCount: input.values[13] ?? 0,
    periodicWrappedDepartureCount: input.values[14] ?? 0,
    nonFiniteVelocityCount: input.values[15] ?? 0,
  };
};
