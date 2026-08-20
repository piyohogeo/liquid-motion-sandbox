import "./styles.css";
import {
  PASSES_PER_STEP,
  PROBE_HEIGHT,
  PROBE_WIDTH,
  WebGpuProbe,
  type ProbeInfo,
  type ProbeMetrics,
} from "./gpu/webgpu-probe";

const requiredElement = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) {
    throw new Error(`Missing required element #${id}`);
  }
  return element as T;
};

const canvas = requiredElement<HTMLCanvasElement>("simulation-canvas");
const status = requiredElement<HTMLElement>("status");
const unsupported = requiredElement<HTMLElement>("unsupported");
const displayFps = requiredElement<HTMLElement>("display-fps");
const stepsPerSecond = requiredElement<HTMLElement>("steps-per-second");
const dispatchesPerSecond = requiredElement<HTMLElement>(
  "dispatches-per-second",
);
const gpuStepTime = requiredElement<HTMLElement>("gpu-step-time");
const adapterDetails = requiredElement<HTMLElement>("adapter-details");

const formatBytes = (bytes: number): string =>
  `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;

const showUnsupported = (message: string): void => {
  status.textContent = "Unable to start the WebGPU probe.";
  unsupported.hidden = false;
  const explanation = unsupported.querySelector("p");
  if (explanation) {
    explanation.textContent = message;
  }
};

const renderInfo = (info: ProbeInfo): void => {
  requiredElement("grid-size").textContent = `${PROBE_WIDTH} × ${PROBE_HEIGHT}`;
  requiredElement("pass-count").textContent = String(PASSES_PER_STEP);
  requiredElement("field-memory").textContent = formatBytes(
    info.fieldMemoryBytes,
  );
  requiredElement("timestamp-support").textContent = info.timestampQueries
    ? "Available"
    : "Unavailable";
  adapterDetails.replaceChildren(
    ...Object.entries(info.adapter).map(([label, value]) => {
      const row = document.createElement("div");
      const term = document.createElement("dt");
      const detail = document.createElement("dd");
      term.textContent = label;
      detail.textContent = value;
      detail.title = value;
      row.append(term, detail);
      return row;
    }),
  );
  status.textContent = "Running a fixed-timestep, GPU-resident field probe.";
};

const renderMetrics = (metrics: ProbeMetrics): void => {
  displayFps.textContent = `${metrics.displayFps.toFixed(1)} FPS`;
  stepsPerSecond.textContent = `${metrics.stepsPerSecond.toFixed(1)} / s`;
  dispatchesPerSecond.textContent = `${metrics.dispatchesPerSecond.toFixed(0)} / s`;
  gpuStepTime.textContent =
    metrics.gpuStepMilliseconds === null
      ? "Unavailable"
      : `${metrics.gpuStepMilliseconds.toFixed(2)} ms`;
};

const start = async (): Promise<void> => {
  if (!("gpu" in navigator)) {
    showUnsupported(
      "WebGPU is not exposed by this browser. Try a current desktop version of Chrome or Edge with compatible graphics hardware.",
    );
    return;
  }

  try {
    const probe = await WebGpuProbe.create(canvas, {
      onReady: renderInfo,
      onMetrics: renderMetrics,
      onDeviceLost: (message) => {
        showUnsupported(
          `The GPU device was lost. Reload to restart the simulation. ${message}`,
        );
      },
    });
    probe.start();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showUnsupported(`The WebGPU probe could not start: ${message}`);
  }
};

void start();
