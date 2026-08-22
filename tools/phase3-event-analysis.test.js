import { describe, expect, it } from "vitest";

import { analyzePhase3Events } from "./phase3-event-analysis.mjs";

const sample = ({ height = 0.16, neck = 1, separation = null, mass = 0 }) => ({
  maximumInterfaceHeight: height,
  neckWidthFraction: neck,
  separationRowY: separation,
  detachedWaxMass: mass,
});

describe("Phase 3 completion event analysis", () => {
  it("requires three consecutive carrier-separated samples", () => {
    const result = analyzePhase3Events(
      [
        sample({}),
        sample({ height: 0.17, neck: 0.8 }),
        sample({ height: 0.2, neck: 0, separation: 0.8, mass: 10 }),
        sample({ height: 0.21, neck: 0, separation: 0.8, mass: 10 }),
        sample({ height: 0.22, neck: 0, separation: 0.8, mass: 10 }),
        sample({ height: 0.24, neck: 0, separation: 0.8, mass: 10 }),
      ],
      1024,
    );
    expect(result.detachedIndex).toBe(2);
    expect(result.longestDetachedRun).toBe(4);
    expect(result.riseIndex).toBe(3);
  });

  it("rejects transient separation and counts reconnection and redetachment", () => {
    const separated = sample({
      height: 0.2,
      neck: 0,
      separation: 0.8,
      mass: 10,
    });
    const result = analyzePhase3Events(
      [
        sample({}),
        separated,
        sample({ height: 0.2, neck: 0.2 }),
        separated,
        separated,
        separated,
        sample({ height: 0.2, neck: 0.2 }),
        separated,
        separated,
        separated,
      ],
      1024,
    );
    expect(result.detachedIndex).toBe(3);
    expect(result.reconnectionCount).toBe(1);
    expect(result.redetachmentCount).toBe(1);
    expect(result.reconnectionIndexes).toEqual([6]);
    expect(result.redetachmentIndexes).toEqual([7]);
  });
});
