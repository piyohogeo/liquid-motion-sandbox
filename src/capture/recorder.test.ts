import { describe, expect, it } from "vitest";

import { CANDIDATE_FORMATS, selectPreferredFormat } from "./recorder";

const mp4H264 = CANDIDATE_FORMATS[0];
const mp4 = CANDIDATE_FORMATS[1];
const webmVp9 = CANDIDATE_FORMATS[2];
const webmVp8 = CANDIDATE_FORMATS[3];
const webm = CANDIDATE_FORMATS[4];

describe("selectPreferredFormat", () => {
  it("prefers the first supported candidate in preference order", () => {
    expect(mp4H264).toBeDefined();
    expect(webmVp8).toBeDefined();
    const supported = new Set([mp4H264!.mimeType, webmVp8!.mimeType]);
    expect(selectPreferredFormat((mimeType) => supported.has(mimeType))).toBe(
      mp4H264,
    );
  });

  it("falls back to a later candidate when earlier ones are unsupported", () => {
    expect(webmVp9).toBeDefined();
    expect(
      selectPreferredFormat((mimeType) => mimeType === webmVp9!.mimeType),
    ).toBe(webmVp9);
  });

  it("returns null when no candidate is supported", () => {
    expect(selectPreferredFormat(() => false)).toBeNull();
  });
});

describe("candidate format list", () => {
  it("orders MP4/H.264 before WebM/VP9 and WebM/VP8", () => {
    expect(mp4H264).toBeDefined();
    expect(mp4).toBeDefined();
    expect(webm).toBeDefined();
    const extensions = CANDIDATE_FORMATS.map((format) => format.extension);
    expect(extensions.indexOf("mp4")).toBeLessThan(extensions.indexOf("webm"));
    expect(mp4H264!.mimeType).toContain("video/mp4");
    expect(webm!.mimeType).toContain("video/webm");
  });

  it("uses an extension that matches each MIME type", () => {
    for (const format of CANDIDATE_FORMATS) {
      expect(format.mimeType).toContain(`video/${format.extension}`);
    }
  });
});
