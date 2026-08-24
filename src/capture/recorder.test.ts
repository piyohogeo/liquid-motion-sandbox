import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  CANDIDATE_FORMATS,
  MANUAL_STOP_MAX_SECONDS,
  recordingStopSchedule,
  selectPreferredFormat,
  VideoRecorder,
} from "./recorder";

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

describe("recordingStopSchedule", () => {
  it("schedules the 300 s safety cap for manual stop", () => {
    expect(recordingStopSchedule(0)).toEqual({
      seconds: MANUAL_STOP_MAX_SECONDS,
      reason: "cap",
    });
  });

  it.each([10, 20, 30, 60, 139])("schedules a %d s auto-stop", (seconds) => {
    expect(recordingStopSchedule(seconds)).toEqual({
      seconds,
      reason: "timer",
    });
  });

  it("caps any selected duration at the safety limit", () => {
    expect(recordingStopSchedule(360).seconds).toBe(MANUAL_STOP_MAX_SECONDS);
  });
});

class FakeTrack {
  stopped = 0;
  stop(): void {
    this.stopped += 1;
  }
}

class FakeStream {
  readonly tracks: FakeTrack[] = [];
  constructor(trackCount = 1) {
    for (let i = 0; i < trackCount; i += 1) this.tracks.push(new FakeTrack());
  }
  getTracks(): FakeTrack[] {
    return this.tracks;
  }
}

class FakeMediaRecorder {
  static lastInstance: FakeMediaRecorder | null = null;
  static throwOnConstruct = false;
  static throwOnStart = false;
  static isTypeSupported = (mimeType: string): boolean =>
    mimeType.includes("video/");

  state: "inactive" | "recording" | "paused" = "inactive";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  onerror: (() => void) | null = null;
  startCalls = 0;
  stopCalls = 0;

  constructor(
    public readonly stream: FakeStream,
    public readonly options: { mimeType: string },
  ) {
    if (FakeMediaRecorder.throwOnConstruct) {
      throw new Error("MediaRecorder construction failed.");
    }
    FakeMediaRecorder.lastInstance = this;
  }

  start(): void {
    if (FakeMediaRecorder.throwOnStart) {
      throw new Error("MediaRecorder start failed.");
    }
    this.state = "recording";
    this.startCalls += 1;
  }

  stop(): void {
    this.state = "inactive";
    this.stopCalls += 1;
  }

  fireData(size = 16): void {
    this.ondataavailable?.({ data: new Blob([new Uint8Array(size)]) });
  }

  fireStop(): void {
    this.onstop?.();
  }

  fireError(): void {
    this.onerror?.();
  }
}

const makeCanvas = (streams: FakeStream[]): HTMLCanvasElement =>
  ({
    captureStream: () => {
      const stream = new FakeStream();
      streams.push(stream);
      return stream;
    },
  }) as unknown as HTMLCanvasElement;

describe("VideoRecorder lifecycle", () => {
  let streams: FakeStream[];
  let created: string[];
  let revoked: string[];
  let urlCounter: number;

  beforeEach(() => {
    streams = [];
    created = [];
    revoked = [];
    urlCounter = 0;
    FakeMediaRecorder.lastInstance = null;
    FakeMediaRecorder.throwOnConstruct = false;
    FakeMediaRecorder.throwOnStart = false;
    vi.stubGlobal("MediaRecorder", FakeMediaRecorder);
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => {
        urlCounter += 1;
        const url = `blob:fake-${urlCounter}`;
        created.push(url);
        return url;
      }),
      revokeObjectURL: vi.fn((url: string) => {
        revoked.push(url);
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const makeRecorder = (): VideoRecorder =>
    new VideoRecorder(makeCanvas(streams), 60);

  it("start→stop stops every capture track", async () => {
    const recorder = makeRecorder();
    recorder.start();
    const promise = recorder.stop();
    FakeMediaRecorder.lastInstance?.fireData();
    FakeMediaRecorder.lastInstance?.fireStop();
    const recording = await promise;
    expect(recording).not.toBeNull();
    expect(streams).toHaveLength(1);
    for (const track of streams[0]?.tracks ?? []) {
      expect(track.stopped).toBe(1);
    }
  });

  it("start→discard stops every capture track", () => {
    const recorder = makeRecorder();
    recorder.start();
    recorder.discard();
    expect(streams).toHaveLength(1);
    for (const track of streams[0]?.tracks ?? []) {
      expect(track.stopped).toBe(1);
    }
  });

  it("stops every track when the recorder errors", async () => {
    const recorder = makeRecorder();
    recorder.start();
    const promise = recorder.stop();
    FakeMediaRecorder.lastInstance?.fireError();
    const recording = await promise;
    expect(recording).toBeNull();
    for (const track of streams[0]?.tracks ?? []) {
      expect(track.stopped).toBe(1);
    }
  });

  it("returns null and stops tracks when MediaRecorder construction throws", () => {
    FakeMediaRecorder.throwOnConstruct = true;
    const recorder = makeRecorder();
    expect(recorder.start()).toBeNull();
    expect(streams).toHaveLength(1);
    for (const track of streams[0]?.tracks ?? []) {
      expect(track.stopped).toBe(1);
    }
  });

  it("returns null and stops tracks when MediaRecorder.start() throws", () => {
    FakeMediaRecorder.throwOnStart = true;
    const recorder = makeRecorder();
    expect(recorder.start()).toBeNull();
    for (const track of streams[0]?.tracks ?? []) {
      expect(track.stopped).toBe(1);
    }
  });

  it("releases accumulated chunks after a data-then-error stop", async () => {
    const recorder = makeRecorder();
    recorder.start();
    FakeMediaRecorder.lastInstance?.fireData(1000);
    const promise = recorder.stop();
    FakeMediaRecorder.lastInstance?.fireError();
    expect(await promise).toBeNull();

    // A follow-up recording must not carry the failed recording's chunks.
    recorder.start();
    const nextStop = recorder.stop();
    FakeMediaRecorder.lastInstance?.fireData(10);
    FakeMediaRecorder.lastInstance?.fireStop();
    const recording = await nextStop;
    expect(recording?.blob.size).toBe(10);
  });

  it("dispose revokes the Blob URL exactly once", () => {
    const recorder = makeRecorder();
    const url = recorder.createObjectUrl(new Blob([new Uint8Array(4)]));
    recorder.dispose();
    expect(revoked).toEqual([url]);
  });

  it("creating a new object URL revokes the previous one", () => {
    const recorder = makeRecorder();
    const first = recorder.createObjectUrl(new Blob([new Uint8Array(1)]));
    const second = recorder.createObjectUrl(new Blob([new Uint8Array(1)]));
    expect(revoked).toEqual([first]);
    expect(second).toBeDefined();
    expect(second).not.toBe(first);
  });

  it("supports repeated start→stop cycles", async () => {
    const recorder = makeRecorder();
    for (let cycle = 0; cycle < 3; cycle += 1) {
      const format = recorder.start();
      expect(format).not.toBeNull();
      const promise = recorder.stop();
      FakeMediaRecorder.lastInstance?.fireData();
      FakeMediaRecorder.lastInstance?.fireStop();
      const recording = await promise;
      expect(recording).not.toBeNull();
      expect(recording?.extension).toBe("mp4");
      expect(recording?.mimeType).toContain("video/mp4");
    }
  });

  it("dispose→new releases the old Blob URL (FPS change equivalent)", () => {
    const first = makeRecorder();
    const url = first.createObjectUrl(new Blob([new Uint8Array(2)]));
    first.dispose();
    expect(revoked).toEqual([url]);
    const second = makeRecorder();
    const format = second.start();
    expect(format).not.toBeNull();
    expect(revoked).toEqual([url]);
  });

  it("never calls MediaRecorder.stop() twice for concurrent stops", async () => {
    const recorder = makeRecorder();
    recorder.start();
    const first = recorder.stop();
    const second = recorder.stop();
    expect(await second).toBeNull();
    FakeMediaRecorder.lastInstance?.fireData();
    FakeMediaRecorder.lastInstance?.fireStop();
    expect(await first).not.toBeNull();
    expect(FakeMediaRecorder.lastInstance?.stopCalls).toBe(1);
  });

  it("returns a recording whose extension matches its MIME type", async () => {
    const recorder = makeRecorder();
    recorder.start();
    const promise = recorder.stop();
    FakeMediaRecorder.lastInstance?.fireData();
    FakeMediaRecorder.lastInstance?.fireStop();
    const recording = await promise;
    expect(recording).not.toBeNull();
    expect(recording?.mimeType).toContain(`video/${recording?.extension}`);
  });
});
