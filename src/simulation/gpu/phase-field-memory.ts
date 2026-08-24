/**
 * Deterministic, CPU-side accounting for the GPU buffers a PhaseFieldSolver
 * keeps alive. Sizes come from the known allocation dimensions, never from a
 * GPU readback.
 *
 * The resident total is the primary "field memory" figure shown in the UI and
 * recorded in regression reports. Temporary diagnostic memory is the per-sample
 * staging buffer created during compact-diagnostic readback and is reported
 * separately so it is never confused with resident field memory.
 */

export const PHASE_FIELD_BYTES_PER_CELL = 4;
export const PHASE_FIELD_D2Q9_DIRECTIONS = 9;

/** Compact diagnostics: 27 u32 values. */
export const PHASE_FIELD_DIAGNOSTIC_BYTES = 27 * Uint32Array.BYTES_PER_ELEMENT;
/** Two u32 per row (dominant count and summed fixed-point Wax mass). */
export const PHASE_FIELD_ROW_DIAGNOSTIC_BYTES = 8;
export const PHASE_FIELD_CFL_STATISTICS_BYTES = 68;
export const PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES = 56;
export const PHASE_FIELD_PROJECTION_PARTIAL_ENTRY_BYTES = 28;

export const PHASE_FIELD_UNIFORM_BYTES = 48;
export const PHASE_FIELD_FLOW_UNIFORM_BYTES = 80;
export const PHASE_FIELD_MATERIAL_UNIFORM_BYTES = 48;
/** Render uniforms: grid, viewport, four material colors, and visual knobs. */
export const PHASE_FIELD_RENDER_UNIFORM_BYTES = 96;
export const PHASE_FIELD_TEMPERATURE_INTERACTION_UNIFORM_BYTES = 32;
export const PHASE_FIELD_TEMPERATURE_CFL_UNIFORM_BYTES = 32;
export const PHASE_FIELD_PROJECTION_UNIFORM_BYTES = 48;
export const PHASE_FIELD_PROJECTION_REDUCE_UNIFORM_BYTES = 48;

export interface FieldMemoryAccounting {
  /** Total resident GPU field/diagnostic memory, in bytes. */
  fieldMemoryBytes: number;
  /** The same resident total, named explicitly for reporting clarity. */
  residentFieldMemoryBytes: number;
  /** Per-sample diagnostic staging buffer, in bytes (not resident). */
  temporaryDiagnosticMemoryBytes: number;
}

export const computeFieldMemoryBytes = (input: {
  width: number;
  height: number;
  /** Bytes per stored D2Q9 value: 4 for f32, 2 for f16. */
  distributionBytesPerValue: number;
  /** Total entries in the Wax-mass projection reduction levels. */
  projectionTotalEntries: number;
  /** Number of projection reduction uniforms (level count minus one). */
  projectionReduceLevelCount: number;
  /**
   * Whether diagnostic-only row data and Thermal CFL observation buffers are
   * resident and staged. True for the Validation diagnostics profile; false
   * for Product, which neither allocates nor reads them back.
   */
  includeDiagnosticRowAndCfl?: boolean;
}): FieldMemoryAccounting => {
  const includeDiagnostics = input.includeDiagnosticRowAndCfl ?? true;
  const fieldBytes = input.width * input.height * PHASE_FIELD_BYTES_PER_CELL;
  const distributionBytes =
    input.width *
    input.height *
    PHASE_FIELD_D2Q9_DIRECTIONS *
    input.distributionBytesPerValue;
  const residentRowAndCfl = includeDiagnostics
    ? input.height * PHASE_FIELD_ROW_DIAGNOSTIC_BYTES +
      PHASE_FIELD_CFL_STATISTICS_BYTES
    : 0;
  const temporaryRowAndCfl = includeDiagnostics
    ? input.height * PHASE_FIELD_ROW_DIAGNOSTIC_BYTES +
      PHASE_FIELD_CFL_STATISTICS_BYTES +
      PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES
    : 0;

  const resident =
    2 * fieldBytes + // phase ping-pong
    fieldBytes + // phase update compensation
    2 * fieldBytes + // temperature ping-pong
    2 * distributionBytes + // D2Q9 current + post-collision
    input.projectionTotalEntries * PHASE_FIELD_PROJECTION_PARTIAL_ENTRY_BYTES +
    PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES +
    PHASE_FIELD_PROJECTION_UNIFORM_BYTES +
    input.projectionReduceLevelCount *
      PHASE_FIELD_PROJECTION_REDUCE_UNIFORM_BYTES +
    PHASE_FIELD_UNIFORM_BYTES +
    PHASE_FIELD_FLOW_UNIFORM_BYTES +
    PHASE_FIELD_MATERIAL_UNIFORM_BYTES +
    PHASE_FIELD_RENDER_UNIFORM_BYTES +
    PHASE_FIELD_DIAGNOSTIC_BYTES +
    residentRowAndCfl +
    PHASE_FIELD_TEMPERATURE_INTERACTION_UNIFORM_BYTES +
    PHASE_FIELD_TEMPERATURE_CFL_UNIFORM_BYTES;

  const temporary = PHASE_FIELD_DIAGNOSTIC_BYTES + temporaryRowAndCfl;

  return {
    fieldMemoryBytes: resident,
    residentFieldMemoryBytes: resident,
    temporaryDiagnosticMemoryBytes: temporary,
  };
};
