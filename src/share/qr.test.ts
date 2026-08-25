import { describe, expect, it } from "vitest";

import {
  QrCapacityError,
  QrGenerationError,
  classifyQrError,
  createQrSvg,
  isLoopbackHostname,
} from "./qr";

describe("createQrSvg", () => {
  it("renders a scalable SVG for a normal URL", () => {
    const svg = createQrSvg("https://example.com/?p=abc123");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("viewBox");
  });

  it("throws QrCapacityError when the text exceeds QR capacity", () => {
    const oversized = "x".repeat(5000);
    expect(() => createQrSvg(oversized)).toThrow(QrCapacityError);
  });
});

describe("classifyQrError", () => {
  it("maps the library's overflow string to QrCapacityError", () => {
    expect(classifyQrError("code length overflow. (123>100)")).toBeInstanceOf(
      QrCapacityError,
    );
  });

  it("maps every other failure to QrGenerationError", () => {
    expect(classifyQrError("mode:kanji")).toBeInstanceOf(QrGenerationError);
    expect(classifyQrError(new Error("internal"))).toBeInstanceOf(
      QrGenerationError,
    );
    expect(classifyQrError(undefined)).toBeInstanceOf(QrGenerationError);
  });
});

describe("isLoopbackHostname", () => {
  it("recognizes loopback hostnames", () => {
    expect(isLoopbackHostname("localhost")).toBe(true);
    expect(isLoopbackHostname("LOCALHOST")).toBe(true);
    expect(isLoopbackHostname("127.0.0.1")).toBe(true);
    expect(isLoopbackHostname("127.1.2.3")).toBe(true);
    expect(isLoopbackHostname("::1")).toBe(true);
    expect(isLoopbackHostname("[::1]")).toBe(true);
  });

  it("does not treat LAN or public hostnames as loopback", () => {
    expect(isLoopbackHostname("example.com")).toBe(false);
    expect(isLoopbackHostname("192.168.1.5")).toBe(false);
    expect(isLoopbackHostname("my-host.local")).toBe(false);
    expect(isLoopbackHostname("::2")).toBe(false);
  });
});
