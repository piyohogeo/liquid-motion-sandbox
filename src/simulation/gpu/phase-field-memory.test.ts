import { describe, expect, it } from "vitest";

import {
  computeFieldMemoryBytes,
  PHASE_FIELD_CFL_STATISTICS_BYTES,
  PHASE_FIELD_DIAGNOSTIC_BYTES,
  PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES,
  PHASE_FIELD_RENDER_UNIFORM_BYTES,
  PHASE_FIELD_ROW_DIAGNOSTIC_BYTES,
} from "./phase-field-memory";

// Low 256x512 projection levels: workgroups 32x64 = 2048 -> 32 -> 1, so
// levelSizes = [2048, 32, 1], totalEntries = 2048 + 32 + 1 = 2081, and
// projectionReduceLevelCount = levelSizes.length - 1 = 2.
const low = {
  width: 256,
  height: 512,
  projectionTotalEntries: 2081,
  projectionReduceLevelCount: 2,
};

describe("Phase 3 field memory accounting", () => {
  it("reports a finite positive resident total for f32 Low", () => {
    const memory = computeFieldMemoryBytes({
      ...low,
      distributionBytesPerValue: 4,
    });
    expect(Number.isFinite(memory.fieldMemoryBytes)).toBe(true);
    expect(memory.fieldMemoryBytes).toBeGreaterThan(0);
    expect(memory.residentFieldMemoryBytes).toBe(memory.fieldMemoryBytes);
  });

  it("matches the exact f32 Low buffer total", () => {
    const fieldBytes = 256 * 512 * 4;
    const distributionBytes = 256 * 512 * 9 * 4;
    const expected =
      2 * fieldBytes + // phase ping-pong
      fieldBytes + // phase compensation
      2 * fieldBytes + // temperature ping-pong
      2 * distributionBytes + // D2Q9 current + post-collision
      2081 * 28 + // projection partial sums
      PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES +
      48 + // projection uniforms
      2 * 48 + // projection reduce uniforms
      48 + // phase uniforms
      80 + // flow uniforms
      48 + // material uniforms
      PHASE_FIELD_RENDER_UNIFORM_BYTES + // render uniforms (colors + knobs)
      PHASE_FIELD_DIAGNOSTIC_BYTES +
      512 * PHASE_FIELD_ROW_DIAGNOSTIC_BYTES +
      32 + // temperature interaction uniforms
      32 + // temperature CFL uniforms
      PHASE_FIELD_CFL_STATISTICS_BYTES;
    expect(
      computeFieldMemoryBytes({ ...low, distributionBytesPerValue: 4 })
        .fieldMemoryBytes,
    ).toBe(expected);
    expect(expected).toBe(12_121_700);
  });

  it("halves the distribution memory for f16 without touching other fields", () => {
    const f32 = computeFieldMemoryBytes({
      ...low,
      distributionBytesPerValue: 4,
    });
    const f16 = computeFieldMemoryBytes({
      ...low,
      distributionBytesPerValue: 2,
    });
    const distributionDelta = 2 * 256 * 512 * 9 * (4 - 2);
    expect(f32.fieldMemoryBytes - f16.fieldMemoryBytes).toBe(distributionDelta);
    // Temporary diagnostic staging is independent of distribution precision.
    expect(f16.temporaryDiagnosticMemoryBytes).toBe(
      f32.temporaryDiagnosticMemoryBytes,
    );
  });

  it("scales with the grid and keeps temporary memory separate", () => {
    const normal = computeFieldMemoryBytes({
      width: 512,
      height: 1024,
      distributionBytesPerValue: 4,
      // Normal projection levels: workgroups 64x128 = 8192 -> 128 -> 2 -> 1.
      projectionTotalEntries: 8192 + 128 + 2 + 1,
      projectionReduceLevelCount: 3,
    });
    expect(normal.fieldMemoryBytes).toBeGreaterThan(
      computeFieldMemoryBytes({ ...low, distributionBytesPerValue: 4 })
        .fieldMemoryBytes,
    );
    expect(normal.temporaryDiagnosticMemoryBytes).toBe(
      PHASE_FIELD_DIAGNOSTIC_BYTES +
        1024 * PHASE_FIELD_ROW_DIAGNOSTIC_BYTES +
        PHASE_FIELD_CFL_STATISTICS_BYTES +
        PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES,
    );
  });

  it("keeps the temporary diagnostic staging buffer equal to the readback size", () => {
    const memory = computeFieldMemoryBytes({
      ...low,
      distributionBytesPerValue: 4,
    });
    expect(memory.temporaryDiagnosticMemoryBytes).toBe(
      PHASE_FIELD_DIAGNOSTIC_BYTES +
        512 * PHASE_FIELD_ROW_DIAGNOSTIC_BYTES +
        PHASE_FIELD_CFL_STATISTICS_BYTES +
        PHASE_FIELD_PROJECTION_DIAGNOSTIC_BYTES,
    );
  });

  it("omits diagnostic row data and Thermal CFL statistics in the Product profile", () => {
    const validation = computeFieldMemoryBytes({
      ...low,
      distributionBytesPerValue: 4,
    });
    const product = computeFieldMemoryBytes({
      ...low,
      distributionBytesPerValue: 4,
      includeDiagnosticRowAndCfl: false,
    });
    const expectedDelta =
      512 * PHASE_FIELD_ROW_DIAGNOSTIC_BYTES + PHASE_FIELD_CFL_STATISTICS_BYTES;
    expect(validation.fieldMemoryBytes - product.fieldMemoryBytes).toBe(
      expectedDelta,
    );
  });

  it("stages only the compact hard-failure scalars in the Product profile", () => {
    const product = computeFieldMemoryBytes({
      ...low,
      distributionBytesPerValue: 4,
      includeDiagnosticRowAndCfl: false,
    });
    expect(product.temporaryDiagnosticMemoryBytes).toBe(
      PHASE_FIELD_DIAGNOSTIC_BYTES,
    );
  });
});
