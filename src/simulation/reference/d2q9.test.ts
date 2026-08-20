import { describe, expect, it } from "vitest";

import {
  D2Q9_DIRECTIONS,
  D2Q9_WEIGHTS,
  equilibriumDistributions,
  recoverMacroscopicState,
} from "./d2q9";

describe("D2Q9 reference lattice", () => {
  it("has normalized symmetric weights", () => {
    expect(D2Q9_WEIGHTS.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(
      1,
      15,
    );
    expect(D2Q9_DIRECTIONS).toHaveLength(9);
    expect(D2Q9_WEIGHTS).toHaveLength(9);
    expect(D2Q9_WEIGHTS[1]).toBe(D2Q9_WEIGHTS[3]);
    expect(D2Q9_WEIGHTS[2]).toBe(D2Q9_WEIGHTS[4]);
    expect(D2Q9_WEIGHTS[5]).toBe(D2Q9_WEIGHTS[7]);
    expect(D2Q9_WEIGHTS[6]).toBe(D2Q9_WEIGHTS[8]);
  });

  it("recovers uniform rest exactly within floating-point tolerance", () => {
    const equilibrium = equilibriumDistributions(1.25, 0, 0);
    const recovered = recoverMacroscopicState(equilibrium);

    expect(recovered.density).toBeCloseTo(1.25, 15);
    expect(recovered.velocityX).toBe(0);
    expect(recovered.velocityY).toBe(0);
  });

  it("recovers density and velocity from a low-Mach equilibrium", () => {
    const equilibrium = equilibriumDistributions(0.93, 0.04, -0.025);
    const recovered = recoverMacroscopicState(equilibrium);

    expect(recovered.density).toBeCloseTo(0.93, 14);
    expect(recovered.velocityX).toBeCloseTo(0.04, 14);
    expect(recovered.velocityY).toBeCloseTo(-0.025, 14);
  });

  it("rejects malformed or non-finite state", () => {
    expect(() => equilibriumDistributions(0, 0, 0)).toThrow("density");
    expect(() => equilibriumDistributions(1, Number.NaN, 0)).toThrow(
      "velocity",
    );
    expect(() => recoverMacroscopicState([1, 2])).toThrow("nine");
    expect(() =>
      recoverMacroscopicState([1, 0, 0, 0, 0, 0, 0, 0, Number.NaN]),
    ).toThrow("finite");
  });
});
