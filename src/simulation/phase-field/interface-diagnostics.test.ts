import { describe, expect, it } from "vitest";

import { analyzeCompactInterfaceRows } from "./interface-diagnostics";

const rows = (dominantCounts: number[], masses: number[]): Uint32Array => {
  const result = new Uint32Array(dominantCounts.length * 2);
  for (let y = 0; y < dominantCounts.length; y += 1) {
    result[y * 2] = dominantCounts[y] ?? 0;
    result[y * 2 + 1] = Math.round((masses[y] ?? 0) * 65_535);
  }
  return result;
};

describe("compact phase 3 interface diagnostics", () => {
  it("does not mistake carrier above a connected bottom layer for detachment", () => {
    const result = analyzeCompactInterfaceRows(
      rows([0, 0, 0, 8, 8], [0, 0, 0.5, 8, 8]),
      8,
      5,
    );
    expect(result.separationRowY).toBeNull();
    expect(result.detachedWaxMass).toBe(0);
    expect(result.neckWidthFraction).toBe(1);
  });

  it("reports a narrowing connected neck without claiming separation", () => {
    const result = analyzeCompactInterfaceRows(
      rows([0, 2, 1, 4, 8], [0, 2, 1, 4, 8]),
      8,
      5,
    );
    expect(result.separationRowY).toBeNull();
    expect(result.neckWidthFraction).toBe(1 / 8);
  });

  it("requires a carrier-only row and measures wax above it", () => {
    const result = analyzeCompactInterfaceRows(
      rows([0, 3, 0, 4, 8], [0, 2.5, 0.1, 4, 8]),
      8,
      5,
    );
    expect(result.separationRowY).toBe(0.5);
    expect(result.detachedWaxMass).toBeCloseTo(2.5, 4);
    expect(result.neckWidthFraction).toBe(0);
  });
});
