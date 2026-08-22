import { describe, expect, it } from "vitest";

import {
  TEMPERATURE_SUBSTEP_CHOICES,
  boundaryCoupling,
  composedBoundaryCoupling,
  decodeTemperatureCflStatistics,
  DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS,
  effectiveTemperatureSubsteps,
  finalTemperatureBufferIndex,
  observeTemperatureCfl,
  temperatureSubstepSourceIndices,
  temperatureSubstepDt,
  validateTemperatureTransportSettings,
} from "./temperature-substeps";
import { advancePeriodicUpwindTransport } from "./upwind-advection-diffusion-candidate";

describe("temperature-only substeps", () => {
  it.each(TEMPERATURE_SUBSTEP_CHOICES)("maps Auto to retiming %sx", (n) => {
    expect(effectiveTemperatureSubsteps("auto", 1, n)).toBe(n);
  });

  it.each(TEMPERATURE_SUBSTEP_CHOICES)("accepts manual %s", (n) => {
    expect(() =>
      validateTemperatureTransportSettings({
        diagnosticsEnabled: true,
        cflTarget: 0.9,
        substepsMode: "manual",
        manualSubsteps: n,
        scheme: "upwind",
      }),
    ).not.toThrow();
    expect(effectiveTemperatureSubsteps("manual", n, 64)).toBe(n);
  });

  it.each([0, 3, 65, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid manual substeps %s",
    (manualSubsteps) => {
      expect(() =>
        validateTemperatureTransportSettings({
          ...DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS,
          substepsMode: "manual",
          manualSubsteps: manualSubsteps as 1,
        }),
      ).toThrow();
    },
  );

  it("uses physical dt divided by N", () => {
    expect(temperatureSubstepDt(1, 2)).toBe(0.5);
    expect(temperatureSubstepDt(1, 8)).toBe(0.125);
  });

  it("selects the final ping-pong buffer for odd and even N", () => {
    expect(finalTemperatureBufferIndex(0, 1)).toBe(1);
    expect(finalTemperatureBufferIndex(0, 2)).toBe(0);
    expect(finalTemperatureBufferIndex(1, 4)).toBe(1);
    expect(temperatureSubstepSourceIndices(0, 4)).toEqual([0, 1, 0, 1]);
    expect(temperatureSubstepSourceIndices(1, 2)).toEqual([1, 0]);
  });

  it("composes finite response coupling to the physical-step result", () => {
    expect(composedBoundaryCoupling(1, 40, 8)).toBeCloseTo(
      boundaryCoupling(1, 40),
      12,
    );
    expect(composedBoundaryCoupling(1, 0, 8)).toBe(1);
  });

  it("observes raw and effective CFL without returning a limiter", () => {
    expect(
      observeTemperatureCfl({
        physicalDt: 1,
        target: 0.9,
        substeps: 2,
        faceDiffusivities: [0.2, 0.2, 0.2, 0.2],
        outwardFaceVelocities: [0.2, 0, 0, 0],
      }),
    ).toMatchObject({
      rawDiffusionCfl: 0.8,
      rawAdvectionCfl: 0.2,
      rawTotalCfl: 1,
      effectiveSubstepCfl: 0.5,
      exceedsBeforeSubsteps: true,
      exceedsAfterSubsteps: false,
      observedRequiredSubsteps: 2,
      nonFiniteInput: false,
    });
  });

  it("reports non-finite CFL input without a numeric sentinel", () => {
    expect(
      observeTemperatureCfl({
        physicalDt: 1,
        target: 0.9,
        substeps: 2,
        faceDiffusivities: [0.2, 0.2, 0.2, 0.2],
        outwardFaceVelocities: [Infinity, 0, 0, 0],
      }),
    ).toMatchObject({
      rawTotalCfl: null,
      effectiveSubstepCfl: null,
      nonFiniteInput: true,
    });
  });

  it("decodes an all-non-finite interval as unavailable, not a sentinel", () => {
    const values = new Uint32Array(12);
    values[0] = 4;
    values[8] = 4;
    values[11] = 4;
    expect(
      decodeTemperatureCflStatistics({
        values,
        settings: DEFAULT_TEMPERATURE_TRANSPORT_SETTINGS,
        effectiveSubsteps: 2,
      }),
    ).toMatchObject({
      maximumRawDiffusionCfl: null,
      maximumRawAdvectionCfl: null,
      maximumRawTotalCfl: null,
      maximumEffectiveSubstepCfl: null,
      intervalMinimumTemperature: null,
      intervalMaximumTemperature: null,
      cflNonFiniteInputCount: 4,
      nonFiniteTemperatureCellUpdates: 4,
    });
  });

  it.each([1, 2, 4, 8] as const)(
    "preserves a uniform temperature field over %s substeps",
    (substeps) => {
      const grid = { width: 4, height: 4, cellWidth: 1, cellHeight: 1 };
      const velocityX = new Float64Array(16).fill(0.2);
      const velocityY = new Float64Array(16).fill(-0.1);
      let source = new Float64Array(16).fill(0.625);
      let destination = new Float64Array(16);
      for (let index = 0; index < substeps; index += 1) {
        advancePeriodicUpwindTransport(
          source,
          velocityX,
          velocityY,
          grid,
          {
            timestep: 1 / substeps,
            thermalDiffusivity: 0.1,
          },
          destination,
        );
        [source, destination] = [destination, source];
      }
      expect([...source]).toEqual(new Array(16).fill(0.625));
    },
  );
});
