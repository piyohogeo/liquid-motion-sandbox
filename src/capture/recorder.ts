export interface CaptureFormat {
  readonly mimeType: string;
  readonly extension: "mp4" | "webm";
}

export interface VideoRecording {
  readonly blob: Blob;
  readonly mimeType: string;
  readonly extension: "mp4" | "webm";
  readonly durationSeconds: number;
}

/** Absolute safety cap for manual stop, in seconds. */
export const MANUAL_STOP_MAX_SECONDS = 300;

export interface RecordingStopSchedule {
  readonly seconds: number;
  readonly reason: "timer" | "cap";
}

/**
 * Computes the single effective auto-stop time for a recording. A selected
 * duration (10/20/30/60/139 s) stops at that time; manual stop always
 * schedules the absolute safety cap so it can never run unbounded.
 */
export const recordingStopSchedule = (
  selectedSeconds: number,
): RecordingStopSchedule => {
  if (selectedSeconds > 0) {
    return {
      seconds: Math.min(selectedSeconds, MANUAL_STOP_MAX_SECONDS),
      reason: "timer",
    };
  }
  return { seconds: MANUAL_STOP_MAX_SECONDS, reason: "cap" };
};

// Preference order follows the capture contract: MP4/H.264 first, then
// WebM/VP9, then WebM/VP8. Detection is never inferred from the browser name.
export const CANDIDATE_FORMATS: readonly CaptureFormat[] = [
  { mimeType: 'video/mp4;codecs="avc1.42E01E"', extension: "mp4" },
  { mimeType: "video/mp4", extension: "mp4" },
  { mimeType: 'video/webm;codecs="vp9"', extension: "webm" },
  { mimeType: 'video/webm;codecs="vp8"', extension: "webm" },
  { mimeType: "video/webm", extension: "webm" },
];

const defaultIsTypeSupported = (mimeType: string): boolean => {
  if (typeof MediaRecorder === "undefined") return false;
  try {
    return MediaRecorder.isTypeSupported(mimeType);
  } catch {
    return false;
  }
};

export const selectPreferredFormat = (
  isTypeSupported: (mimeType: string) => boolean = defaultIsTypeSupported,
): CaptureFormat | null => {
  for (const candidate of CANDIDATE_FORMATS) {
    if (isTypeSupported(candidate.mimeType)) return candidate;
  }
  return null;
};

export const isVideoCaptureSupported = (
  canvas: HTMLCanvasElement,
  isTypeSupported: (mimeType: string) => boolean = defaultIsTypeSupported,
): boolean =>
  typeof MediaRecorder !== "undefined" &&
  typeof canvas.captureStream === "function" &&
  selectPreferredFormat(isTypeSupported) !== null;

export class VideoRecorder {
  private mediaRecorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];
  private format: CaptureFormat | null = null;
  private startedAt = 0;
  private objectUrl: string | null = null;
  private stopping = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly fps = 60,
  ) {}

  get isRecording(): boolean {
    return (
      this.mediaRecorder !== null && this.mediaRecorder.state !== "inactive"
    );
  }

  get elapsedSeconds(): number {
    return this.isRecording ? (performance.now() - this.startedAt) / 1000 : 0;
  }

  start(): CaptureFormat | null {
    if (this.isRecording) return this.format;
    if (typeof this.canvas.captureStream !== "function") return null;
    const format = selectPreferredFormat();
    if (!format) return null;
    try {
      this.format = format;
      this.chunks = [];
      this.stopping = false;
      this.stream = this.canvas.captureStream(this.fps);
      this.mediaRecorder = new MediaRecorder(this.stream, {
        mimeType: format.mimeType,
      });
      this.mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) this.chunks.push(event.data);
      };
      this.startedAt = performance.now();
      this.mediaRecorder.start();
      return format;
    } catch {
      // A constructor or start() failure must stop any acquired stream tracks
      // and reset all transient state rather than leaking it.
      this.chunks = [];
      this.format = null;
      this.stopping = false;
      this.releaseStream();
      return null;
    }
  }

  stop(): Promise<VideoRecording | null> {
    return new Promise((resolve) => {
      if (this.stopping) {
        // A stop is already in flight; never call recorder.stop() twice.
        resolve(null);
        return;
      }
      const recorder = this.mediaRecorder;
      if (!recorder || recorder.state === "inactive") {
        this.releaseStream();
        resolve(null);
        return;
      }
      this.stopping = true;
      const format = this.format;
      const startedAt = this.startedAt;

      const finalize = (recording: VideoRecording | null): void => {
        this.stopping = false;
        this.chunks = [];
        this.releaseStream();
        resolve(recording);
      };

      recorder.onerror = () => finalize(null);
      recorder.onstop = () => {
        const mimeType = format?.mimeType ?? "video/webm";
        const blob = new Blob(this.chunks, { type: mimeType });
        finalize(
          format
            ? {
                blob,
                mimeType,
                extension: format.extension,
                durationSeconds: (performance.now() - startedAt) / 1000,
              }
            : null,
        );
      };
      recorder.stop();
    });
  }

  discard(): void {
    const recorder = this.mediaRecorder;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.onerror = null;
      recorder.ondataavailable = null;
      recorder.stop();
    }
    this.chunks = [];
    this.stopping = false;
    this.releaseStream();
  }

  dispose(): void {
    this.discard();
    this.revokeObjectUrl();
  }

  createObjectUrl(blob: Blob): string {
    this.revokeObjectUrl();
    this.objectUrl = URL.createObjectURL(blob);
    return this.objectUrl;
  }

  revokeObjectUrl(): void {
    if (this.objectUrl !== null) {
      URL.revokeObjectURL(this.objectUrl);
      this.objectUrl = null;
    }
  }

  private releaseStream(): void {
    const recorder = this.mediaRecorder;
    if (recorder) {
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      this.mediaRecorder = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
  }
}
