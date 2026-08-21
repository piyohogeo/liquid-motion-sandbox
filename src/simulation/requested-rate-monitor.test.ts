import { describe, expect, it } from "vitest";

import { RequestedRateMonitor } from "./requested-rate-monitor";

describe("RequestedRateMonitor", () => {
  it("does not warn for one or two transient shortfalls", () => {
    const monitor = new RequestedRateMonitor();
    expect(monitor.sample(100, 120, false)).toBeNull();
    expect(monitor.sample(100, 120, false)).toBeNull();
  });

  it("warns after three consecutive shortfalls and recovers on target", () => {
    const monitor = new RequestedRateMonitor();
    expect(monitor.sample(100, 120, false)).toBeNull();
    expect(monitor.sample(100, 120, false)).toBeNull();
    expect(monitor.sample(100, 120, false)).toBe(false);
    expect(monitor.sample(119, 120, false)).toBe(true);
    expect(monitor.sample(100, 120, false)).toBeNull();
  });

  it("suppresses and resets warnings while paused", () => {
    const monitor = new RequestedRateMonitor();
    monitor.sample(100, 120, false);
    monitor.sample(100, 120, false);
    expect(monitor.sample(0, 120, true)).toBeNull();
    expect(monitor.sample(100, 120, false)).toBeNull();
  });

  it("rejects invalid samples", () => {
    const monitor = new RequestedRateMonitor();
    expect(() => monitor.sample(Number.NaN, 60, false)).toThrow("finite");
    expect(() => monitor.sample(60, 0, false)).toThrow("finite");
  });
});
