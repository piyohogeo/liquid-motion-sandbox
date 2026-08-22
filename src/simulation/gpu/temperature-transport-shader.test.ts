import { describe, expect, it } from "vitest";

import {
  phaseSemiLagrangianTemperatureShader,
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

  it("keeps the canonical Upwind shader on f32 storage without an f16 enable", () => {
    const upwind = phaseTemperatureTransportShaderSource("f32");
    expect(upwind).not.toContain("enable f16;");
    expect(upwind).toContain("var<storage, read> distributions: array<f32>;");
    expect(upwind).toContain(
      "center + cfl.temperatureTimestep * (advection + diffusion)",
    );
  });

  it("reads the source and writes the destination ping-pong buffers", () => {
    const shader = phaseSemiLagrangianTemperatureShader("f32");
    expect(shader).toContain(
      "var<storage, read> temperatureSource: array<f32>;",
    );
    expect(shader).toContain(
      "var<storage, read_write> temperatureDestination: array<f32>;",
    );
    expect(shader).toContain("temperatureDestination[index]");
  });

  it("retains heater, top, and side arrival-cell boundary handling", () => {
    const shader = phaseSemiLagrangianTemperatureShader("f32");
    expect(shader).toContain("flow.scenario == 5u");
    expect(shader).toContain("flow.heaterCenterX");
    expect(shader).toContain("flow.topTemperature");
    expect(shader).toContain("flow.sideTemperature");
    expect(shader).toContain("couplingForResponseTime");
  });

  it("supports f16 D2Q9 storage with an f16 enable directive", () => {
    const shader = phaseSemiLagrangianTemperatureShader("f16");
    expect(shader).toContain("enable f16;");
    expect(shader).toContain("var<storage, read> distributions: array<f16>;");
    expect(shader).toContain("f32(distributions[");
  });

  it("falls back to f32 storage when shader-f16 is unavailable", () => {
    const shader = phaseSemiLagrangianTemperatureShader("f32");
    expect(shader).not.toContain("enable f16;");
    expect(shader).not.toContain("array<f16>");
  });

  it("samples the departure point bilinearly without a post-clamp", () => {
    const shader = phaseSemiLagrangianTemperatureShader("f32");
    expect(shader).toContain("fn bilinearSample");
    expect(shader).toContain("mix(");
    expect(shader).toContain("center + cfl.temperatureTimestep * diffusion");
  });

  it("selects observed substeps from diffusion only in the Semi-Lagrangian scheme", () => {
    expect(temperatureAdvectionCflPrepassShader).toContain("scheme");
    expect(temperatureAdvectionCflPrepassShader).toContain(
      "diffusionRequiredSubsteps",
    );
    expect(temperatureAdvectionCflPrepassShader).toContain(
      "maximumBacktraceDistanceBits",
    );
  });
});
