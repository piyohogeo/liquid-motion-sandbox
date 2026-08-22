import { describe, expect, it } from "vitest";

import {
  phaseTemperatureTransportShader as phaseTemperatureTransportShaderSource,
  temperatureAdvectionCflPrepassShader as temperatureAdvectionCflPrepassShaderSource,
} from "./phase-field-shaders";

const phaseTemperatureTransportShader = phaseTemperatureTransportShaderSource();
const temperatureAdvectionCflPrepassShader =
  temperatureAdvectionCflPrepassShaderSource();

describe("temperature transport shader contract", () => {
  it("keeps CFL observation read-only with respect to simulation fields", () => {
    expect(temperatureAdvectionCflPrepassShader).not.toContain("scales:");
    expect(temperatureAdvectionCflPrepassShader).not.toContain("cellScale");
    expect(temperatureAdvectionCflPrepassShader).toContain(
      "var<storage, read_write> statistics",
    );
    expect(temperatureAdvectionCflPrepassShader).toContain(
      "var<storage, read> temperature",
    );
  });

  it("uses raw LBM face velocities and only the temperature substep dt", () => {
    expect(phaseTemperatureTransportShader).not.toContain("cflScaleAt");
    expect(phaseTemperatureTransportShader).not.toContain("cflScales");
    expect(phaseTemperatureTransportShader).toContain(
      "center + cfl.temperatureTimestep * (advection + diffusion)",
    );
    expect(phaseTemperatureTransportShader).toContain(
      "exp(-cfl.temperatureTimestep / responseTime)",
    );
  });
});
