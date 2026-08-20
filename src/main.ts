import "./styles.css";
import { BenchmarkRecorder } from "./diagnostics/benchmark-report";
import {
  PASSES_PER_STEP,
  PROBE_HEIGHT,
  PROBE_WIDTH,
  WORKGROUP_SIZE,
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
const gpuCapacity = requiredElement<HTMLElement>("gpu-capacity");
const adapterDetails = requiredElement<HTMLElement>("adapter-details");
const downloadReport = requiredElement<HTMLButtonElement>("download-report");
const reportStatus = requiredElement<HTMLElement>("report-status");
const benchmarkRecorder = new BenchmarkRecorder();
let probeInfo: ProbeInfo | null = null;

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
  probeInfo = info;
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
  benchmarkRecorder.record(metrics);
  displayFps.textContent = `${metrics.displayFps.toFixed(1)} FPS`;
  stepsPerSecond.textContent = `${metrics.submittedStepsPerSecond.toFixed(1)} / s`;
  dispatchesPerSecond.textContent = `${metrics.submittedDispatchesPerSecond.toFixed(0)} / s`;
  gpuStepTime.textContent =
    metrics.gpuStepMilliseconds === null
      ? "Unavailable"
      : `${metrics.gpuStepMilliseconds.toFixed(2)} ms`;
  gpuCapacity.textContent =
    metrics.gpuCapacityStepsPerSecond === null
      ? "Unavailable"
      : `${metrics.gpuCapacityStepsPerSecond.toFixed(1)} steps/s`;
  downloadReport.disabled = false;
  reportStatus.textContent = `${benchmarkRecorder.sampleCount} measurement samples retained.`;
};

const downloadBenchmarkReport = (): void => {
  if (!probeInfo) {
    return;
  }
  const report = benchmarkRecorder.createReport({
    now: new Date(),
    userAgent: navigator.userAgent,
    info: probeInfo,
    gridWidth: PROBE_WIDTH,
    gridHeight: PROBE_HEIGHT,
    passesPerStep: PASSES_PER_STEP,
    workgroupSize: WORKGROUP_SIZE,
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
  });
  if (!report) {
    return;
  }

  const blob = new Blob([`${JSON.stringify(report, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `liquid-motion-phase0-${report.generatedAt.replaceAll(":", "-")}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  reportStatus.textContent = `Saved ${report.measurements.sampleCount} samples.`;
};

downloadReport.addEventListener("click", downloadBenchmarkReport);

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
