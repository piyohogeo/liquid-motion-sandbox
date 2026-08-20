import { describe, expect, it } from "vitest";

import {
  periodicThermalModeAmplitude,
  periodicThermalModeTemperature,
  type PeriodicThermalMode,
} from "./thermal-diffusion";

const mode: PeriodicThermalMode = {
  meanTemperature: 0.4,
  amplitude: 0.25,
  thermalDiffusivity: 0.015,
  wavelength: 2,
};

describe("periodic thermal diffusion reference", () => {
  it("matches the initial sinusoidal condition", () => {
    expect(periodicThermalModeTemperature(0, 0, mode)).toBeCloseTo(0.4, 15);
    expect(periodicThermalModeTemperature(0.5, 0, mode)).toBeCloseTo(0.65, 15);
    expect(periodicThermalModeTemperature(1.5, 0, mode)).toBeCloseTo(0.15, 15);
  });

  it("decays at the analytic diffusion rate", () => {
    const time = 3;
    const expectedAmplitude =
      mode.amplitude *
      Math.exp(
        -mode.thermalDiffusivity *
          Math.pow((2 * Math.PI) / mode.wavelength, 2) *
          time,
      );
    expect(periodicThermalModeAmplitude(time, mode)).toBeCloseTo(
      expectedAmplitude,
      15,
    );
  });

  it("is periodic and preserves the mean", () => {
    const samples = Array.from({ length: 256 }, (_, index) =>
      periodicThermalModeTemperature((index / 256) * mode.wavelength, 2, mode),
    );
    const mean =
      samples.reduce((sum, value) => sum + value, 0) / samples.length;

    expect(mean).toBeCloseTo(mode.meanTemperature, 15);
    expect(periodicThermalModeTemperature(0.3, 2, mode)).toBeCloseTo(
      periodicThermalModeTemperature(2.3, 2, mode),
      15,
    );
  });

  it("rejects non-finite and out-of-range inputs", () => {
    expect(() => periodicThermalModeTemperature(0, -1, mode)).toThrow(
      "physical bounds",
    );
    expect(() =>
      periodicThermalModeTemperature(0, 1, {
        ...mode,
        thermalDiffusivity: -0.1,
      }),
    ).toThrow("physical bounds");
    expect(() =>
      periodicThermalModeTemperature(0, 1, { ...mode, wavelength: 0 }),
    ).toThrow("physical bounds");
  });
});
