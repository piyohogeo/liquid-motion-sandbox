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
import {
  SINGLE_PHASE_HEIGHT,
  SINGLE_PHASE_PASSES_PER_STEP,
  SINGLE_PHASE_WIDTH,
  SINGLE_PHASE_WORKGROUP_SIZE,
  SinglePhaseThermalSolver,
  type SinglePhaseDiagnostics,
  type SinglePhaseViewMode,
} from "./simulation/gpu/single-phase-thermal-solver";

const requiredElement = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required element #${id}`);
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
const maximumSpeed = requiredElement<HTMLElement>("maximum-speed");
const nonFiniteCount = requiredElement<HTMLElement>("non-finite-count");
const adapterDetails = requiredElement<HTMLElement>("adapter-details");
const downloadReport = requiredElement<HTMLButtonElement>("download-report");
const reportStatus = requiredElement<HTMLElement>("report-status");
const viewControl = requiredElement<HTMLElement>("view-control");
const viewMode = requiredElement<HTMLSelectElement>("view-mode");
const benchmarkRecorder = new BenchmarkRecorder();
const phase1Enabled =
  new URLSearchParams(location.search).get("solver") === "phase1";
const runtime = phase1Enabled
  ? {
      width: SINGLE_PHASE_WIDTH,
      height: SINGLE_PHASE_HEIGHT,
      passesPerStep: SINGLE_PHASE_PASSES_PER_STEP,
      workgroupSize: SINGLE_PHASE_WORKGROUP_SIZE,
    }
  : {
      width: PROBE_WIDTH,
      height: PROBE_HEIGHT,
      passesPerStep: PASSES_PER_STEP,
      workgroupSize: WORKGROUP_SIZE,
    };
let probeInfo: ProbeInfo | null = null;
let phase1Solver: SinglePhaseThermalSolver | null = null;

if (phase1Enabled) {
  document.title = "Phase 1 | Liquid Motion Sandbox";
  requiredElement("stage").setAttribute(
    "aria-label",
    "Single-phase thermal fluid candidate",
  );
  requiredElement("stage-label").textContent =
    "Single-phase thermal fluid candidate";
  requiredElement("phase-label").textContent = "Phase 1 diagnostics";
  requiredElement("panel-title").textContent = "Thermal flow";
  viewControl.hidden = false;
  requiredElement("maximum-speed-row").hidden = false;
  requiredElement("non-finite-row").hidden = false;
  reportStatus.textContent =
    "Benchmark export is currently limited to Phase 0.";
  requiredElement("runtime-note").textContent =
    "This is a GPU-resident single-phase D2Q9 BGK thermal-buoyancy candidate in lattice units. Temperature and velocity views read simulation fields directly on the GPU.";
}

const formatBytes = (bytes: number): string =>
  `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;

const showUnsupported = (message: string): void => {
  status.textContent = "Unable to start the WebGPU workload.";
  unsupported.hidden = false;
  const explanation = unsupported.querySelector("p");
  if (explanation) explanation.textContent = message;
};

const renderInfo = (info: ProbeInfo): void => {
  probeInfo = info;
  requiredElement("grid-size").textContent =
    `${runtime.width} × ${runtime.height}`;
  requiredElement("pass-count").textContent = String(runtime.passesPerStep);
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
  status.textContent = phase1Enabled
    ? "Running fixed-timestep thermal advection, buoyancy, collision, and streaming."
    : "Running a fixed-timestep, GPU-resident field probe.";
};

const renderMetrics = (metrics: ProbeMetrics): void => {
  if (!phase1Enabled) benchmarkRecorder.record(metrics);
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
  if (!phase1Enabled) {
    downloadReport.disabled = false;
    reportStatus.textContent = `${benchmarkRecorder.sampleCount} measurement samples retained.`;
  }
};

const renderDiagnostics = (diagnostics: SinglePhaseDiagnostics): void => {
  maximumSpeed.textContent =
    diagnostics.maximumSpeed === null
      ? "Unavailable"
      : `${diagnostics.maximumSpeed.toExponential(3)} lu/step`;
  nonFiniteCount.textContent =
    diagnostics.nonFiniteCellCount === null
      ? "Unavailable"
      : `${diagnostics.nonFiniteCellCount.toLocaleString()} cells`;
  nonFiniteCount.dataset.state =
    diagnostics.nonFiniteCellCount === 0 ? "healthy" : "error";
};

const downloadBenchmarkReport = (): void => {
  if (!probeInfo || phase1Enabled) return;
  const report = benchmarkRecorder.createReport({
    now: new Date(),
    userAgent: navigator.userAgent,
    info: probeInfo,
    gridWidth: runtime.width,
    gridHeight: runtime.height,
    passesPerStep: runtime.passesPerStep,
    workgroupSize: runtime.workgroupSize,
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
  });
  if (!report) return;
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
viewMode.addEventListener("change", () =>
  phase1Solver?.setViewMode(viewMode.value as SinglePhaseViewMode),
);

const start = async (): Promise<void> => {
  if (!("gpu" in navigator)) {
    showUnsupported(
      "WebGPU is not exposed by this browser. Try a current desktop version of Chrome or Edge with compatible graphics hardware.",
    );
    return;
  }
  const callbacks = {
    onReady: renderInfo,
    onMetrics: renderMetrics,
    onDiagnostics: renderDiagnostics,
    onDeviceLost: (message: string) =>
      showUnsupported(
        `The GPU device was lost. Reload to restart the simulation. ${message}`,
      ),
  };
  try {
    if (phase1Enabled) {
      phase1Solver = await SinglePhaseThermalSolver.create(canvas, callbacks);
      phase1Solver.start();
    } else {
      const probe = await WebGpuProbe.create(canvas, callbacks);
      probe.start();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showUnsupported(`The WebGPU workload could not start: ${message}`);
  }
};

void start();
