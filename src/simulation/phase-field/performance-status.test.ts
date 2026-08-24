import { describe, expect, it } from "vitest";

import {
  formatRequestedSpeedShortfall,
  sustainableMultiplierLabel,
} from "./performance-status";

describe("sustainableMultiplierLabel", () => {
  it("rounds the achieved rate to the nearest whole multiplier", () => {
    expect(sustainableMultiplierLabel(660)).toBe("x11");
    expect(sustainableMultiplierLabel(120)).toBe("x2");
    expect(sustainableMultiplierLabel(60)).toBe("x1");
  });

  it("reports sub-1x rates honestly", () => {
    expect(sustainableMultiplierLabel(30)).toBe("below x1");
    expect(sustainableMultiplierLabel(0)).toBe("below x1");
  });

  it("rejects non-finite or negative input", () => {
    expect(() => sustainableMultiplierLabel(-1)).toThrow();
    expect(() => sustainableMultiplierLabel(Number.NaN)).toThrow();
  });
});

describe("formatRequestedSpeedShortfall", () => {
  it("names the requested scale and the approximate sustainable scale", () => {
    const text = formatRequestedSpeedShortfall(64, 660);
    expect(text).toContain("Requested x64 cannot be sustained");
    expect(text).toContain("approximately x11");
    expect(text).toContain("Reduce Time Scale for smoother motion");
  });
});
