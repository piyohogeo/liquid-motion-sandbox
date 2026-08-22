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
    this.format = format;
    this.chunks = [];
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
  }

  stop(): Promise<VideoRecording | null> {
    return new Promise((resolve) => {
      const recorder = this.mediaRecorder;
      if (!recorder || recorder.state === "inactive") {
        this.releaseStream();
        resolve(null);
        return;
      }
      const format = this.format;
      const startedAt = this.startedAt;
      recorder.onerror = () => {
        this.releaseStream();
        resolve(null);
      };
      recorder.onstop = () => {
        const mimeType = format?.mimeType ?? "video/webm";
        const blob = new Blob(this.chunks, { type: mimeType });
        this.releaseStream();
        resolve(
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
