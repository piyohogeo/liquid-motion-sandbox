import { describe, expect, it } from "vitest";

import {
  advanceConservativeAllenCahn,
  crossesImpermeablePhaseWall,
  evaluateConservativeAllenCahnFaceFlux,
  evaluatePhaseFieldStability,
  type ConservativeAllenCahnStep,
  type PhaseFieldGrid,
} from "./conservative-allen-cahn";

const grid: PhaseFieldGrid = {
  width: 64,
  height: 32,
  cellWidth: 1,
  cellHeight: 1,
};
const step: ConservativeAllenCahnStep = {
  timestep: 0.05,
  mobility: 0.1,
  interfaceWidth: 6,
};
const cellCount = grid.width * grid.height;

describe("conservative Allen-Cahn finite-volume candidate", () => {
  const wallFaces = [
    { a: [-1, 4], b: [0, 4] },
    { a: [grid.width - 1, 4], b: [grid.width, 4] },
    { a: [4, -1], b: [4, 0] },
    { a: [4, grid.height - 1], b: [4, grid.height] },
  ] as const;

  it("zeros complete flux on every neutral no-flux physical wall", () => {
    for (const face of wallFaces) {
      const input = {
        grid,
        boundary: "no-flux" as const,
        ...face,
        faceVelocity: 0.37,
        upwindPhase: 0.73,
        mobility: 0.4,
        phaseGradient: -0.21,
        compressionNormalComponent: 0.18,
      };
      expect(crossesImpermeablePhaseWall(input)).toBe(true);
      expect(evaluateConservativeAllenCahnFaceFlux(input)).toBe(0);
    }
  });

  it("keeps top and side faces impermeable in wall-free-energy mode", () => {
    for (const face of wallFaces.slice(0, 3)) {
      const input = {
        grid,
        boundary: "bottom-wall-free-energy" as const,
        ...face,
        faceVelocity: 0.37,
        upwindPhase: 0.73,
        mobility: 0.4,
        phaseGradient: -0.21,
        compressionNormalComponent: 0.18,
      };
      expect(crossesImpermeablePhaseWall(input)).toBe(true);
      expect(evaluateConservativeAllenCahnFaceFlux(input)).toBe(0);
    }
  });

  it("evaluates only the prescribed wall-energy flux at the bottom face", () => {
    const face = wallFaces[3];
    const input = {
      grid,
      boundary: "bottom-wall-free-energy" as const,
      ...face,
      faceVelocity: 0.37,
      upwindPhase: 0.73,
      mobility: 0.4,
      phaseGradient: -0.21,
      compressionNormalComponent: 0.18,
    };
    expect(crossesImpermeablePhaseWall(input)).toBe(false);
    expect(evaluateConservativeAllenCahnFaceFlux(input)).toBeCloseTo(0.4261);
    expect(
      evaluateConservativeAllenCahnFaceFlux({
        ...input,
        boundary: "no-flux",
      }),
    ).toBe(0);
  });

  it("keeps legacy wetting on the prior complete wall-face flux path", () => {
    for (const face of wallFaces) {
      const input = {
        grid,
        boundary: "bottom-wetting" as const,
        ...face,
        faceVelocity: 0.37,
        upwindPhase: 0.73,
        mobility: 0.4,
        phaseGradient: -0.21,
        compressionNormalComponent: 0.18,
      };
      expect(crossesImpermeablePhaseWall(input)).toBe(false);
      expect(evaluateConservativeAllenCahnFaceFlux(input)).toBeCloseTo(0.4261);
    }
  });

  it("wraps periodic faces and evaluates their complete flux", () => {
    const input = {
      grid,
      boundary: "periodic" as const,
      a: [-1, 4] as const,
      b: [0, 4] as const,
      faceVelocity: 0.37,
      upwindPhase: 0.73,
      mobility: 0.4,
      phaseGradient: -0.21,
      compressionNormalComponent: 0.18,
    };
    expect(crossesImpermeablePhaseWall(input)).toBe(false);
    expect(evaluateConservativeAllenCahnFaceFlux(input)).toBeCloseTo(0.4261);
  });
  it("preserves a uniform phase field at rest", () => {
    const phase = new Float64Array(cellCount).fill(0.37);
    const zero = new Float64Array(cellCount);

    const result = advanceConservativeAllenCahn(phase, zero, zero, grid, step);

    expect([...result]).toEqual([...phase]);
  });

  it("conserves phase mass under advection and regularization", () => {
    const phase = new Float64Array(cellCount);
    const velocityX = new Float64Array(cellCount);
    const velocityY = new Float64Array(cellCount);
    for (let y = 0; y < grid.height; y += 1) {
      for (let x = 0; x < grid.width; x += 1) {
        const index = y * grid.width + x;
        phase[index] = 0.45 + 0.2 * Math.sin((2 * Math.PI * x) / grid.width);
        velocityX[index] = 0.04 * Math.cos((2 * Math.PI * y) / grid.height);
        velocityY[index] = 0.03 * Math.sin((2 * Math.PI * x) / grid.width);
      }
    }
    const initialMass = sum(phase);
    const result = advanceConservativeAllenCahn(
      phase,
      velocityX,
      velocityY,
      grid,
      step,
    );

    expect(sum(result)).toBeCloseTo(initialMass, 11);
  });

  it("keeps a resolved diffuse droplet bounded while preserving mass", () => {
    let phase = createDiffuseDroplet();
    const initialMass = sum(phase);
    const zero = new Float64Array(cellCount);
    for (let iteration = 0; iteration < 200; iteration += 1) {
      phase = advanceConservativeAllenCahn(phase, zero, zero, grid, step);
    }

    expect(sum(phase)).toBeCloseTo(initialMass, 9);
    expect(Math.min(...phase)).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.max(...phase)).toBeLessThanOrEqual(1 + 1e-6);
  });

  it("preserves phase mass at no-flux walls", () => {
    let phase = createDiffuseDroplet(4, grid.height / 2);
    const initialMass = sum(phase);
    const zero = new Float64Array(cellCount);
    for (let iteration = 0; iteration < 200; iteration += 1) {
      phase = advanceConservativeAllenCahn(phase, zero, zero, grid, {
        ...step,
        boundary: "no-flux",
      });
    }

    expect(sum(phase)).toBeCloseTo(initialMass, 9);
    expect(Math.min(...phase)).toBeGreaterThanOrEqual(-1e-6);
    expect(Math.max(...phase)).toBeLessThanOrEqual(1 + 1e-6);
  });

  it.each([5, 15, 45, 90, 135, 165])(
    "keeps the mass-conserving %s degree wall-energy update finite",
    (bottomContactAngleDegrees) => {
      const phase = createDiffuseDroplet(grid.width / 2, grid.height - 3);
      const velocityX = new Float64Array(cellCount).fill(0.08);
      const velocityY = new Float64Array(cellCount).fill(0.12);
      const initialMass = sum(phase);
      const result = advanceConservativeAllenCahn(
        phase,
        velocityX,
        velocityY,
        grid,
        {
          ...step,
          mobility: 0.4,
          boundary: "bottom-wall-free-energy",
          bottomContactAngleDegrees,
        },
      );
      expect([...result].every(Number.isFinite)).toBe(true);
      const massDrift = sum(result) - initialMass;
      expect(massDrift).toBeCloseTo(0, 10);
    },
  );

  it("uses the wall-free-energy ghost value without changing total mass", () => {
    const phase = createDiffuseDroplet(grid.width / 2, grid.height - 3);
    const zero = new Float64Array(cellCount);
    const wetting = advanceConservativeAllenCahn(phase, zero, zero, grid, {
      ...step,
      mobility: 0.4,
      boundary: "bottom-wall-free-energy",
      bottomContactAngleDegrees: 15,
    });
    const nonWetting = advanceConservativeAllenCahn(phase, zero, zero, grid, {
      ...step,
      mobility: 0.4,
      boundary: "bottom-wall-free-energy",
      bottomContactAngleDegrees: 135,
    });
    expect([...wetting]).not.toEqual([...nonWetting]);
    expect(sum(wetting)).toBeCloseTo(sum(phase), 10);
    expect(sum(nonWetting)).toBeCloseTo(sum(phase), 10);
  });

  it.each([0, 1])(
    "keeps uniform phi=%s unchanged at bottom-wetting walls",
    (value) => {
      const phase = new Float64Array(cellCount).fill(value);
      const velocityX = new Float64Array(cellCount);
      const velocityY = new Float64Array(cellCount);
      expect([
        ...advanceConservativeAllenCahn(phase, velocityX, velocityY, grid, {
          ...step,
          boundary: "bottom-wall-free-energy",
          bottomContactAngleDegrees: 15,
        }),
      ]).toEqual([...phase]);
    },
  );

  it("advects the phase centroid at the prescribed constant velocity", () => {
    let phase = createDiffuseDroplet();
    const velocityX = new Float64Array(cellCount).fill(0.08);
    const velocityY = new Float64Array(cellCount);
    const initialCenterX = centerOfMassX(phase);
    for (let iteration = 0; iteration < 200; iteration += 1) {
      phase = advanceConservativeAllenCahn(
        phase,
        velocityX,
        velocityY,
        grid,
        step,
      );
    }

    expect(centerOfMassX(phase) - initialCenterX).toBeCloseTo(
      0.08 * step.timestep * 200,
      4,
    );
  });

  it("reports the explicit advection and diffusion screening limits", () => {
    expect(evaluatePhaseFieldStability(grid, step, 0.1, 0.2)).toEqual({
      advectiveCourant: 0.015000000000000003,
      diffusionNumber: 0.010000000000000002,
      stable: true,
    });
    expect(
      evaluatePhaseFieldStability(grid, { ...step, timestep: 3 }, 0.2, 0.2)
        .stable,
    ).toBe(false);
  });

  it("rejects mismatched, non-finite, and in-place fields", () => {
    const phase = createDiffuseDroplet();
    const zero = new Float64Array(cellCount);
    expect(() =>
      advanceConservativeAllenCahn(phase, zero, zero, grid, step, phase),
    ).toThrow("ping-pong");
    phase[7] = Number.NaN;
    expect(() =>
      advanceConservativeAllenCahn(phase, zero, zero, grid, step),
    ).toThrow("non-finite");
  });
});

const createDiffuseDroplet = (
  centerX = grid.width / 2,
  centerY = grid.height / 2,
): Float64Array => {
  const phase = new Float64Array(cellCount);
  const radius = 9;
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const distance = Math.hypot(x - centerX, y - centerY);
      phase[y * grid.width + x] =
        0.5 * (1 + Math.tanh((2 * (radius - distance)) / step.interfaceWidth));
    }
  }
  return phase;
};

const sum = (values: Float64Array): number =>
  values.reduce((total, value) => total + value, 0);

const centerOfMassX = (values: Float64Array): number => {
  let mass = 0;
  let moment = 0;
  for (let y = 0; y < grid.height; y += 1) {
    for (let x = 0; x < grid.width; x += 1) {
      const value = values[y * grid.width + x] ?? 0;
      mass += value;
      moment += value * x;
    }
  }
  return moment / mass;
};
