import { describe, expect, it } from "vitest";

import { phaseFieldRenderShader } from "./phase-field-shaders";

type Rgb = readonly [number, number, number];

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const mixChannel = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * CPU reference for the render shader's material band. `visualEdge` is the
 * half-width of the transition band centered on phi = 0.5; the carrier fades
 * to the interface color over [0.5 - edge, 0.5] and the interface color fades
 * to wax over [0.5, 0.5 + edge]. Mirrors the WGSL `select(mix(...), mix(...),
 * value >= 0.5)` expression exactly.
 */
const renderBaseColor = (
  value: number,
  visualEdge: number,
  carrier: Rgb,
  interfaceColor: Rgb,
  wax: Rgb,
): Rgb => {
  const halfWidth = clamp01(Math.max(0.02, Math.min(0.5, visualEdge)));
  const lowerEdge = 0.5 - halfWidth;
  const carrierToInterface = clamp01((value - lowerEdge) / halfWidth);
  const interfaceToWax = clamp01((value - 0.5) / halfWidth);
  const from = value >= 0.5 ? interfaceColor : carrier;
  const to = value >= 0.5 ? wax : interfaceColor;
  const t = value >= 0.5 ? interfaceToWax : carrierToInterface;
  return [
    mixChannel(from[0], to[0], t),
    mixChannel(from[1], to[1], t),
    mixChannel(from[2], to[2], t),
  ];
};

const CARRIER: Rgb = [0.0, 0.1, 0.2];
const INTERFACE: Rgb = [0.5, 0.5, 0.5];
const WAX: Rgb = [1.0, 0.9, 0.8];

describe("phase field render shader material band", () => {
  it("uses the symmetric half-width band and drops the asymmetric carrier fill", () => {
    expect(phaseFieldRenderShader).toContain("let halfWidth");
    expect(phaseFieldRenderShader).toContain("let lowerEdge = 0.5 - halfWidth");
    expect(phaseFieldRenderShader).toContain("let upperEdge = 0.5 + halfWidth");
    expect(phaseFieldRenderShader).toContain("carrierToInterface");
    expect(phaseFieldRenderShader).toContain("interfaceToWax");
    expect(phaseFieldRenderShader).toContain("(value - lowerEdge) / halfWidth");
    expect(phaseFieldRenderShader).not.toContain("value / edge");
  });

  it("is exactly the interface color at phi = 0.5 for any band width", () => {
    for (const edge of [0.02, 0.12, 0.3, 0.5]) {
      const base = renderBaseColor(0.5, edge, CARRIER, INTERFACE, WAX);
      expect(base[0]).toBeCloseTo(INTERFACE[0], 10);
      expect(base[1]).toBeCloseTo(INTERFACE[1], 10);
      expect(base[2]).toBeCloseTo(INTERFACE[2], 10);
    }
  });

  it("is pure carrier below the band and pure wax above the band", () => {
    for (const edge of [0.02, 0.12, 0.3, 0.5]) {
      const low = renderBaseColor(0.5 - edge, edge, CARRIER, INTERFACE, WAX);
      const below = renderBaseColor(0.0, edge, CARRIER, INTERFACE, WAX);
      expect(low[0]).toBeCloseTo(CARRIER[0], 10);
      expect(below[1]).toBeCloseTo(CARRIER[1], 10);

      const high = renderBaseColor(0.5 + edge, edge, CARRIER, INTERFACE, WAX);
      const above = renderBaseColor(1.0, edge, CARRIER, INTERFACE, WAX);
      expect(high[0]).toBeCloseTo(WAX[0], 10);
      expect(above[1]).toBeCloseTo(WAX[1], 10);
    }
  });

  it("is symmetric about phi = 0.5", () => {
    // With a scalar palette (carrier=0, interface=0.5, wax=1) the mirrored
    // blends must sum to exactly 1: base(0.5 - d) + base(0.5 + d) == 1.
    const carrier: Rgb = [0, 0, 0];
    const iface: Rgb = [0.5, 0.5, 0.5];
    const wax: Rgb = [1, 1, 1];
    for (const edge of [0.12, 0.3, 0.5]) {
      for (const d of [0.01, 0.05, 0.1, 0.2, 0.4]) {
        const low = renderBaseColor(0.5 - d, edge, carrier, iface, wax);
        const high = renderBaseColor(0.5 + d, edge, carrier, iface, wax);
        expect(low[0] + high[0]).toBeCloseTo(1, 10);
      }
    }
  });

  it("reproduces the Phase 3 piecewise-linear treatment at visualEdge = 0.5", () => {
    const carrier: Rgb = [0, 0, 0];
    const iface: Rgb = [0.5, 0.5, 0.5];
    const wax: Rgb = [1, 1, 1];
    for (let i = 0; i <= 100; i += 1) {
      const value = i / 100;
      const sampled = renderBaseColor(value, 0.5, carrier, iface, wax);
      // The legacy treatment is the identity on a scalar palette.
      expect(sampled[0]).toBeCloseTo(value, 10);
    }
  });

  it("does not paint the carrier side flat for a narrow band", () => {
    // At visualEdge = 0.12, phi = 0.3 is below the band and must stay pure
    // carrier; the old formula filled it with the interface color.
    const base = renderBaseColor(0.3, 0.12, CARRIER, INTERFACE, WAX);
    expect(base[0]).toBeCloseTo(CARRIER[0], 10);
    expect(base[1]).toBeCloseTo(CARRIER[1], 10);
    // Inside the lower half of the band the blend is partial, not flat.
    const mid = renderBaseColor(0.44, 0.12, CARRIER, INTERFACE, WAX);
    expect(mid[0]).toBeGreaterThan(CARRIER[0]);
    expect(mid[0]).toBeLessThan(INTERFACE[0]);
  });
});
