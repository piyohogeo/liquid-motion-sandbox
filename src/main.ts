import "./styles.css";
import { BenchmarkRecorder } from "./diagnostics/benchmark-report";
import {
  PHASE_FIELD_PASSES_PER_STEP,
  PHASE_FIELD_WORKGROUP_SIZE,
  DEFAULT_PHASE_FIELD_MOBILITY,
  PHASE_FIELD_FIXED_TIMESTEP_SECONDS,
  PhaseFieldSolver,
  type DiagnosticsProfile,
  type PhaseFieldDiagnostics,
  type PhaseFieldInstabilityReport,
  type PhaseFieldScenario,
} from "./simulation/gpu/phase-field-solver";
import {
  DEFAULT_HORIZONTAL_WAX_LAYER,
  horizontalWaxLayerParametersFromSearch,
  type HorizontalWaxLayerParameters,
} from "./simulation/phase-field/horizontal-layer";
import {
  deriveRetimedParameters,
  retimingWarnings,
  validateRetimingMultiplier,
  type RetimedParameters,
  type RetimingBaseParameters,
  type RetimingMultiplier,
} from "./simulation/phase-field/parameter-retiming";
import {
  DEFAULT_PHASE3_QUALITY_TIER,
  DEFAULT_VERY_LOW_PRESET,
  LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
  PHASE3_QUALITY_TIER_GRIDS,
  VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS,
  VERY_LOW_SPATIAL_RATIO,
  deriveVeryLowSimilarityParameters,
  validatePhase3QualityTier,
  validateVeryLowPreset,
  veryLowPresetGeometry,
  veryLowPresetLabel,
  type Phase3QualityTier,
  type VeryLowPreset,
} from "./simulation/phase-field/quality-tier";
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
  type SinglePhaseScenario,
  type SinglePhaseViewMode,
} from "./simulation/gpu/single-phase-thermal-solver";
import type { BottomWettingModel } from "./simulation/phase-field/bottom-wetting-boundary";
import type { WaxMassProjectionInterval } from "./simulation/phase-field/wax-mass-projection";
import type { DistributionPrecision } from "./simulation/gpu/distribution-precision";
import type { TemperatureTransportScheme } from "./simulation/thermal/temperature-substeps";
import {
  evaluateLiveValidation,
  validationDisplayForReset,
  validationDisplayForResult,
  type ValidationDisplay,
} from "./simulation/phase-field/live-validation";
import {
  DeviceFailureController,
  evaluateProductStatus,
  failurePresentation,
} from "./simulation/phase-field/operational-status";
import {
  computeBasePassesPerStep,
  evaluateSimulationControls,
  FatalInstabilityController,
  shouldDispatchThermalCflPrepass,
  type SimulationControlDecision,
} from "./simulation/phase-field/simulation-controls";
import { formatRequestedSpeedShortfall } from "./simulation/phase-field/performance-status";
import {
  evaluateViewportStatus,
  type ViewportFailureKind,
  type ViewportOperationalState,
} from "./simulation/phase-field/viewport-status";
import {
  DEFAULT_PHASE3_HUMAN_VERIFICATION,
  PHASE3_REGRESSION_SCHEMA_VERSION,
  comparePhase3Regression,
  decodePhase3RegressionBaseline,
  encodePhase3RegressionReport,
  matchesCanonicalPhase3RegressionConfig,
  phase3RegressionConfigMismatches,
  type Phase3HumanVerification,
  type Phase3RegressionBaseline,
  type Phase3RegressionProvenance,
  type SeparationMotionPhase,
} from "./simulation/phase-field/phase3-regression";
import { Phase3RegressionRecorder } from "./simulation/phase-field/phase3-regression-recorder";
import {
  isVideoCaptureSupported,
  MANUAL_STOP_MAX_SECONDS,
  recordingStopSchedule,
  VideoRecorder,
} from "./capture/recorder";
import {
  decodeShareRecipe,
  encodeSetupParameters,
  encodeShareRecipe,
  type ShareRecipe,
} from "./recipe/recipe-codec";
import {
  DEFAULT_VISUAL_SETTINGS,
  normalizeVisualSettings,
  palettePreset,
  type RgbColor,
  type VisualSettings,
} from "./recipe/visual-settings";
import { DEFAULT_SEED, strictUint32SeedFrom } from "./recipe/prng";
import {
  DEFAULT_PERTURBATION_AMPLITUDE,
  PERTURBATION_AMPLITUDE_CHOICES,
  validatePerturbationAmplitude,
  type InitialPerturbationMode,
  type PerturbationAmplitude,
} from "./simulation/phase-field/seeded-thermal";
import { QrCapacityError, createQrSvg, isLoopbackHostname } from "./share/qr";

const requiredElement = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing required element #${id}`);
  return element as T;
};

const appShell = document.querySelector<HTMLElement>(".app-shell");
if (!appShell) throw new Error("Missing application shell.");
const parameterPanel = requiredElement<HTMLElement>("parameter-panel");
const panelScroll = parameterPanel.querySelector<HTMLElement>(".panel-scroll");
if (!panelScroll) throw new Error("Missing parameter panel scroll area.");
const panelToggle = requiredElement<HTMLButtonElement>("panel-toggle");
const canvas = requiredElement<HTMLCanvasElement>("simulation-canvas");
const status = requiredElement<HTMLElement>("status");
const unsupported = requiredElement<HTMLElement>("unsupported");
const stageLabel = requiredElement<HTMLElement>("stage-label");
const viewportNotice = requiredElement<HTMLElement>("viewport-notice");
const displayFps = requiredElement<HTMLElement>("display-fps");
const stepsPerSecond = requiredElement<HTMLElement>("steps-per-second");
const dispatchesPerSecond = requiredElement<HTMLElement>(
  "dispatches-per-second",
);
const gpuStepTime = requiredElement<HTMLElement>("gpu-step-time");
const gpuCapacity = requiredElement<HTMLElement>("gpu-capacity");
const timeScaleMetric = requiredElement<HTMLElement>("time-scale-metric");
const targetSteps = requiredElement<HTMLElement>("target-steps");
const requestedSpeedStatus = requiredElement<HTMLElement>(
  "requested-speed-status",
);
const maximumSpeed = requiredElement<HTMLElement>("maximum-speed");
const nonFiniteCount = requiredElement<HTMLElement>("non-finite-count");
const temperatureRange = requiredElement<HTMLElement>("temperature-range");
const averageDensity = requiredElement<HTMLElement>("average-density");
const totalMomentum = requiredElement<HTMLElement>("total-momentum");
const phaseTemperature = requiredElement<HTMLElement>("phase-temperature");
const validationResult = requiredElement<HTMLElement>("validation-result");
const adapterDetails = requiredElement<HTMLElement>("adapter-details");
const downloadReport = requiredElement<HTMLButtonElement>("download-report");
const reportStatus = requiredElement<HTMLElement>("report-status");
const recordToggle = requiredElement<HTMLButtonElement>("record-toggle");
const recordStatus = requiredElement<HTMLElement>("record-status");
const recordElapsed = requiredElement<HTMLElement>("record-elapsed");
const recordPreview = requiredElement<HTMLVideoElement>("record-preview");
const recordDownload = requiredElement<HTMLAnchorElement>("record-download");
const recordDiscard = requiredElement<HTMLButtonElement>("record-discard");
const recordAgain = requiredElement<HTMLButtonElement>("record-again");
const viewControl = requiredElement<HTMLElement>("view-control");
const viewMode = requiredElement<HTMLSelectElement>("view-mode");
const scenarioControl = requiredElement<HTMLElement>("scenario-control");
const scenarioSelect = requiredElement<HTMLSelectElement>("scenario-select");
const resetState = requiredElement<HTMLButtonElement>("reset-state");
const resetSimulation = requiredElement<HTMLButtonElement>("reset-simulation");
const phase3Controls = requiredElement<HTMLElement>("phase3-controls");
const timeScale = requiredElement<HTMLSelectElement>("time-scale");
const parameterRetiming =
  requiredElement<HTMLSelectElement>("parameter-retiming");
const applyParameterRetiming = requiredElement<HTMLButtonElement>(
  "apply-parameter-retiming",
);
const retimingAppliedStatus = requiredElement<HTMLElement>(
  "retiming-applied-status",
);
const retimingParameterTable = requiredElement<HTMLTableSectionElement>(
  "retiming-parameter-table",
);
const retimingWarningsList =
  requiredElement<HTMLUListElement>("retiming-warnings");
const retimingGeneralWarning = requiredElement<HTMLElement>(
  "retiming-general-warning",
);
const retimingFailure = requiredElement<HTMLElement>("retiming-failure");
const temperatureCflGuard = requiredElement<HTMLSelectElement>(
  "temperature-cfl-guard",
);
const temperatureCflTarget = requiredElement<HTMLInputElement>(
  "temperature-cfl-target",
);
const temperatureSubsteps = requiredElement<HTMLSelectElement>(
  "temperature-substeps",
);
const temperatureTransportScheme = requiredElement<HTMLSelectElement>(
  "temperature-transport-scheme",
);
const temperatureTransportSchemeStatus = requiredElement<HTMLElement>(
  "temperature-transport-scheme-status",
);
const heaterPosition = requiredElement<HTMLInputElement>("heater-position");
const heaterWidth = requiredElement<HTMLInputElement>("heater-width");
const heaterTemperature =
  requiredElement<HTMLInputElement>("heater-temperature");
const heaterResponseTime = requiredElement<HTMLInputElement>(
  "heater-response-time",
);
const sideTemperature = requiredElement<HTMLInputElement>("side-temperature");
const coolingResponseTime = requiredElement<HTMLInputElement>(
  "cooling-response-time",
);
const thermalDiffusivity = requiredElement<HTMLInputElement>(
  "thermal-diffusivity",
);
const waxThermalDiffusivity = requiredElement<HTMLInputElement>(
  "wax-thermal-diffusivity",
);
const buoyancyStrength = requiredElement<HTMLInputElement>("buoyancy-strength");
const surfaceTension = requiredElement<HTMLInputElement>("surface-tension");
const bottomContactAngle = requiredElement<HTMLInputElement>(
  "bottom-contact-angle",
);
const bottomWettingModel = requiredElement<HTMLSelectElement>(
  "bottom-wetting-model",
);
const waxMassProjectionInterval = requiredElement<HTMLSelectElement>(
  "wax-mass-projection-interval",
);
const waxMassProjectionState = requiredElement<HTMLElement>(
  "wax-mass-projection-state",
);
const waxMassProjectionTarget = requiredElement<HTMLElement>(
  "wax-mass-projection-target",
);
const waxMassProjectionLatestMass = requiredElement<HTMLElement>(
  "wax-mass-projection-latest-mass",
);
const waxMassProjectionLatestError = requiredElement<HTMLElement>(
  "wax-mass-projection-latest-error",
);
const waxMassProjectionMaxError = requiredElement<HTMLElement>(
  "wax-mass-projection-max-error",
);
const waxMassProjectionCount = requiredElement<HTMLElement>(
  "wax-mass-projection-count",
);
const waxMassProjectionLastStep = requiredElement<HTMLElement>(
  "wax-mass-projection-last-step",
);
const waxMassProjectionReductions = requiredElement<HTMLElement>(
  "wax-mass-projection-reductions",
);
const waxMassProjectionAverage = requiredElement<HTMLElement>(
  "wax-mass-projection-average",
);
const bottomFilmDiagnostics = requiredElement<HTMLElement>(
  "bottom-film-diagnostics",
);
const bottomFilmState = requiredElement<HTMLElement>("bottom-film-state");
const bottomFilmCore = requiredElement<HTMLElement>("bottom-film-core");
const bottomFilmTransition = requiredElement<HTMLElement>(
  "bottom-film-transition",
);
const bottomFilmTarget = requiredElement<HTMLElement>("bottom-film-target");
const bottomFilmDeficit = requiredElement<HTMLElement>("bottom-film-deficit");
const bottomFilmRequested = requiredElement<HTMLElement>(
  "bottom-film-requested",
);
const bottomFilmApplied = requiredElement<HTMLElement>("bottom-film-applied");
const bottomFilmTransfer = requiredElement<HTMLElement>("bottom-film-transfer");
const bottomFilmResidual = requiredElement<HTMLElement>("bottom-film-residual");
const bottomFilmMinPhi = requiredElement<HTMLElement>("bottom-film-min-phi");
const bottomFilmCoverage = requiredElement<HTMLElement>("bottom-film-coverage");
const carrierRelaxationTime = requiredElement<HTMLInputElement>(
  "carrier-relaxation-time",
);
const waxRelaxationTime = requiredElement<HTMLInputElement>(
  "wax-relaxation-time",
);
const pauseSimulation = requiredElement<HTMLButtonElement>("pause-simulation");
const stepSimulation = requiredElement<HTMLButtonElement>("step-simulation");
const pointerTool = requiredElement<HTMLSelectElement>("pointer-tool");
const pointerToolStatus = requiredElement<HTMLElement>("pointer-tool-status");
const distributionPrecision = requiredElement<HTMLSelectElement>(
  "distribution-precision",
);
const distributionPrecisionStatus = requiredElement<HTMLElement>(
  "distribution-precision-status",
);
const regressionControls = requiredElement<HTMLElement>("regression-controls");
const regressionCanonicalStatus = requiredElement<HTMLElement>(
  "regression-canonical-status",
);
const downloadRegressionReport = requiredElement<HTMLButtonElement>(
  "download-regression-report",
);
const loadRegressionBaseline = requiredElement<HTMLInputElement>(
  "load-regression-baseline",
);
const compareRegression =
  requiredElement<HTMLButtonElement>("compare-regression");
const regressionVerdict = requiredElement<HTMLElement>("regression-verdict");
const regressionDetails = requiredElement<HTMLElement>("regression-details");
const hvExcursion = requiredElement<HTMLInputElement>("hv-excursion");
const hvNeck = requiredElement<HTMLInputElement>("hv-neck");
const hvSeparation = requiredElement<HTMLInputElement>("hv-separation");
const hvPhase = requiredElement<HTMLSelectElement>("hv-phase");
const hvFragmentation = requiredElement<HTMLInputElement>("hv-fragmentation");
const hvWaxLoss = requiredElement<HTMLInputElement>("hv-waxloss");
const hvNotes = requiredElement<HTMLInputElement>("hv-notes");
const hvMarkReviewed = requiredElement<HTMLButtonElement>("hv-mark-reviewed");
const hvStatus = requiredElement<HTMLElement>("hv-status");
const qualityTier = requiredElement<HTMLSelectElement>("quality-tier");
const veryLowPresetControl = requiredElement<HTMLElement>(
  "very-low-preset-control",
);
const veryLowPreset = requiredElement<HTMLSelectElement>("very-low-preset");
const veryLowNotice = requiredElement<HTMLElement>("very-low-notice");
const veryLowDerivedTable = requiredElement<HTMLTableSectionElement>(
  "very-low-derived-table",
);
const veryLowStatus = requiredElement<HTMLElement>("very-low-status");
const governorBudget = requiredElement<HTMLSelectElement>("governor-budget");
const governorBudgetWarning = requiredElement<HTMLElement>(
  "governor-budget-warning",
);
const advancedControls = Array.from(
  document.querySelectorAll<HTMLElement>(".advanced-controls"),
);
const visualControls = requiredElement<HTMLElement>("visual-controls");
const sharingControls = requiredElement<HTMLElement>("sharing-controls");
const paletteSelect = requiredElement<HTMLSelectElement>("palette-select");
const carrierColor = requiredElement<HTMLInputElement>("carrier-color");
const waxColor = requiredElement<HTMLInputElement>("wax-color");
const interfaceColor = requiredElement<HTMLInputElement>("interface-color");
const contourOpacity = requiredElement<HTMLInputElement>("contour-opacity");
const contourWidth = requiredElement<HTMLInputElement>("contour-width");
const visualEdge = requiredElement<HTMLInputElement>("visual-edge");
const shareMenuRoot = requiredElement<HTMLElement>("share-menu-root");
const shareMenuButton = requiredElement<HTMLButtonElement>("share-menu-button");
const shareMenuList = requiredElement<HTMLElement>("share-menu-list");
const shareCopyLinkButton =
  requiredElement<HTMLButtonElement>("share-copy-link");
const shareShowQrButton = requiredElement<HTMLButtonElement>("share-show-qr");
const shareWebShareButton =
  requiredElement<HTMLButtonElement>("share-web-share");
const copySetupParameters = requiredElement<HTMLButtonElement>(
  "copy-setup-parameters",
);
const saveScreenshot = requiredElement<HTMLButtonElement>("save-screenshot");
const shareQrDialog = requiredElement<HTMLDialogElement>("share-qr-dialog");
const shareQrContainer = requiredElement<HTMLElement>("share-qr-container");
const shareQrNote = requiredElement<HTMLElement>("share-qr-note");
const shareQrLoopbackNote = requiredElement<HTMLElement>(
  "share-qr-loopback-note",
);
const shareQrCopyButton = requiredElement<HTMLButtonElement>("share-qr-copy");
const shareQrCloseButton = requiredElement<HTMLButtonElement>("share-qr-close");
const seedInput = requiredElement<HTMLInputElement>("seed-input");
const seedInputStatus = requiredElement<HTMLElement>("seed-input-status");
const rerollSeedButton = requiredElement<HTMLButtonElement>("reroll-seed");
const initialPerturbationModeSelect = requiredElement<HTMLSelectElement>(
  "initial-perturbation-mode",
);
const initialPerturbationAmplitudeSelect = requiredElement<HTMLSelectElement>(
  "initial-perturbation-amplitude",
);
const applySeedResetButton =
  requiredElement<HTMLButtonElement>("apply-seed-reset");
const initialAsymmetryStatus = requiredElement<HTMLElement>(
  "initial-asymmetry-status",
);
const shareStatus = requiredElement<HTMLElement>("share-status");
const recordFps = requiredElement<HTMLSelectElement>("record-fps");
const recordDuration = requiredElement<HTMLSelectElement>("record-duration");
const benchmarkRecorder = new BenchmarkRecorder();
const searchParameters = new URLSearchParams(location.search);
const explicitSolver = searchParameters.get("solver");
const requestedSolver = explicitSolver ?? "phase3";
const requestedLayout = searchParameters.get("layout");
const phase1Enabled = requestedSolver === "phase1";
const phase3Enabled = requestedSolver === "phase3";
const phase2Enabled = requestedSolver === "phase2" || phase3Enabled;
/**
 * Debug mode exposes the Phase 3 validation surface: case selection, the
 * regression baseline and human-verification form, and the advanced
 * numerical/boundary controls. It is on for any explicit `?solver=` request
 * (phase1/phase2/phase3) or `?debug=1`. Only the bare production entry (no
 * `solver` param) shows the simplified Phase 4 sharing/capture/visual surface.
 */
const debugMode =
  explicitSolver !== null || searchParameters.get("debug") === "1";

/**
 * Diagnostics execution profile. Product (no `?solver=` and no `?debug=1`)
 * keeps only hard-failure protection and performance pacing; Validation
 * (`?solver=` or `?debug=1`) keeps the full Phase 3 diagnostics surface.
 * The profile is ephemeral UI/execution state and is never serialized.
 */
const diagnosticsProfile: DiagnosticsProfile = debugMode
  ? "validation"
  : "product";

/**
 * A `?p=<payload>` recipe, decoded atomically before any GPU allocation. A
 * malformed payload is retained as an Error and reported instead of being
 * silently ignored.
 */
const sharedRecipeFromUrl: ShareRecipe | Error | null = (() => {
  const payload = searchParameters.get("p");
  if (!payload) return null;
  try {
    return decodeShareRecipe(payload);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
})();
const sharedRecipe =
  sharedRecipeFromUrl instanceof Error ? null : sharedRecipeFromUrl;
const sideLayoutEnabled =
  phase3Enabled &&
  (requestedLayout === "side" ||
    requestedLayout === "side-near" ||
    requestedLayout === "side-far");
const initialHeaterCenterX =
  requestedLayout === "side-near"
    ? 0.3125
    : requestedLayout === "side-far"
      ? 0.40625
      : sideLayoutEnabled
        ? 0.375
        : 0.5;
const phaseFieldGrid = {
  width: PHASE3_QUALITY_TIER_GRIDS[DEFAULT_PHASE3_QUALITY_TIER].width,
  height: PHASE3_QUALITY_TIER_GRIDS[DEFAULT_PHASE3_QUALITY_TIER].height,
};
const requestedDistributionPrecision: DistributionPrecision =
  sharedRecipe?.setup.numerical.distributionPrecision ??
  (searchParameters.get("precision") === "f16" ? "f16" : "f32");
const requestedCase = searchParameters.get("case");
const searchInitialization = phase3Enabled
  ? horizontalWaxLayerParametersFromSearch(searchParameters)
  : DEFAULT_HORIZONTAL_WAX_LAYER;
const lowBaseInterfaceWidthFraction =
  searchInitialization.diffuseInterfaceWidthFraction;
const defaultVeryLowPreset: VeryLowPreset | null =
  DEFAULT_PHASE3_QUALITY_TIER === "very-low" ? DEFAULT_VERY_LOW_PRESET : null;
let liquidMotionInitialization: HorizontalWaxLayerParameters =
  defaultVeryLowPreset !== null
    ? {
        ...searchInitialization,
        diffuseInterfaceWidthFraction:
          veryLowPresetGeometry(defaultVeryLowPreset).interfaceWidthFraction,
      }
    : searchInitialization;
const singlePhaseScenario: SinglePhaseScenario =
  phase1Enabled && requestedCase === "uniform-rest"
    ? "uniform-rest"
    : phase1Enabled && requestedCase === "thermal-diffusion"
      ? "thermal-diffusion"
      : phase1Enabled && requestedCase === "controlled-buoyancy"
        ? "controlled-buoyancy"
        : phase1Enabled && requestedCase === "wall-bounceback"
          ? "wall-bounceback"
          : "thermal-convection";
const phaseFieldScenario: PhaseFieldScenario = phase3Enabled
  ? requestedCase === "sessile-droplet"
    ? "sessile-droplet"
    : "liquid-motion"
  : phase2Enabled && requestedCase === "uniform-rest"
    ? "uniform-rest"
    : phase2Enabled && requestedCase === "controlled-advection"
      ? "controlled-advection"
      : phase2Enabled && requestedCase === "wall-no-flux"
        ? "wall-no-flux"
        : phase2Enabled && requestedCase === "thermal-flow-advection"
          ? "thermal-flow-advection"
          : phase2Enabled && requestedCase === "capillary-droplet"
            ? "capillary-droplet"
            : phase2Enabled && requestedCase === "coalescence"
              ? "coalescence"
              : phase2Enabled && requestedCase === "laplace-droplet"
                ? "laplace-droplet"
                : phase2Enabled && requestedCase === "controlled-rise"
                  ? "controlled-rise"
                  : phase2Enabled && requestedCase === "controlled-fall"
                    ? "controlled-fall"
                    : "droplet-relaxation";
const runtime = phase2Enabled
  ? {
      width: phaseFieldGrid.width,
      height: phaseFieldGrid.height,
      passesPerStep: PHASE_FIELD_PASSES_PER_STEP,
      workgroupSize: PHASE_FIELD_WORKGROUP_SIZE,
    }
  : phase1Enabled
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
requiredElement("stage").style.setProperty(
  "--simulation-aspect-ratio",
  `${runtime.width} / ${runtime.height}`,
);
let probeInfo: ProbeInfo | null = null;
let phase0Probe: WebGpuProbe | null = null;
let phase1Solver: SinglePhaseThermalSolver | null = null;
let phase2Solver: PhaseFieldSolver | null = null;
let phase3Paused = false;
let appliedRetimingMultiplier: RetimingMultiplier = 1;
let tierChangeRunning = false;
/**
 * Ephemeral GPU responsiveness budget, in milliseconds, or null for maximum
 * throughput. Product fixes this at 50 ms with no selector; Validation can
 * change it at runtime. Never serialized into a shared recipe or setup
 * parameters.
 */
let governorBudgetMilliseconds: number | null = 50;
let latestMetrics: ProbeMetrics | null = null;
const phase3RegressionRecorder = new Phase3RegressionRecorder();
let loadedRegressionBaseline: Phase3RegressionBaseline | null = null;
let humanReviewMarked = false;
let humanReviewMarkedAt: string | null = null;
let currentQualityTier: Phase3QualityTier = DEFAULT_PHASE3_QUALITY_TIER;
let currentVeryLowPreset: VeryLowPreset | null = defaultVeryLowPreset;
let currentVisualSettings: VisualSettings = { ...DEFAULT_VISUAL_SETTINGS };
let currentSeed = DEFAULT_SEED;
/**
 * Seeded thermal asymmetry: a deterministic initial-temperature
 * perturbation. The no-URL Product default is `seeded-thermal` at the default
 * amplitude (provisional); the Phase 3 regression canonical stays `off`. The
 * seed is shared with the recipe seed; the amplitude/mode are physical setup
 * and are serialized in Share schema v2.
 */
let initialPerturbationMode: InitialPerturbationMode = "seeded-thermal";
let initialPerturbationAmplitude: PerturbationAmplitude =
  DEFAULT_PERTURBATION_AMPLITUDE;
/**
 * Latched runtime device failure (device loss or failed solver recreation).
 * Cleared only by a successful device/solver recreation or a page reload.
 * Distinct from the non-finite fatal instability, which a state reset recovers.
 */
const deviceFailureController = new DeviceFailureController();
/**
 * Latched fatal instability: a non-finite auto-pause in the Product profile.
 * Resume and single-step are refused until a successful reset (or a full
 * solver recreation) clears it. Validation never latches this.
 */
const fatalController = new FatalInstabilityController();
/** Last phase-field diagnostics step, retained for hard-failure display. */
let lastValidationSimulationStep: number | null = null;

const hexToRgb = (hex: string): RgbColor => {
  const normalized = hex.replace("#", "");
  const value = Number.parseInt(normalized, 16);
  if (!Number.isFinite(value) || normalized.length !== 6) {
    throw new Error("Invalid color value.");
  }
  return {
    r: ((value >> 16) & 0xff) / 255,
    g: ((value >> 8) & 0xff) / 255,
    b: (value & 0xff) / 255,
  };
};

const rgbToHex = (color: RgbColor): string => {
  const channel = (value: number): string =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${channel(color.r)}${channel(color.g)}${channel(color.b)}`;
};

const readVisualSettings = (): VisualSettings =>
  normalizeVisualSettings({
    carrierColor: hexToRgb(carrierColor.value),
    waxColor: hexToRgb(waxColor.value),
    // The background follows the carrier color; there is no separate control.
    backgroundColor: hexToRgb(carrierColor.value),
    interfaceColor: hexToRgb(interfaceColor.value),
    contourOpacity: Number(contourOpacity.value),
    contourWidthPx: Number(contourWidth.value),
    visualEdge: Number(visualEdge.value),
    temperatureTint: currentVisualSettings.temperatureTint,
  });

const writeVisualSettingsToInputs = (settings: VisualSettings): void => {
  carrierColor.value = rgbToHex(settings.carrierColor);
  waxColor.value = rgbToHex(settings.waxColor);
  interfaceColor.value = rgbToHex(settings.interfaceColor);
  contourOpacity.value = String(settings.contourOpacity);
  contourWidth.value = String(settings.contourWidthPx);
  visualEdge.value = String(settings.visualEdge);
  requiredElement<HTMLOutputElement>("contour-opacity-value").value =
    settings.contourOpacity.toFixed(2);
  requiredElement<HTMLOutputElement>("contour-width-value").value =
    settings.contourWidthPx.toFixed(2);
  requiredElement<HTMLOutputElement>("visual-edge-value").value =
    settings.visualEdge.toFixed(2);
};

const applyVisualSettings = (settings: VisualSettings): void => {
  currentVisualSettings = normalizeVisualSettings(settings);
  writeVisualSettingsToInputs(currentVisualSettings);
  phase2Solver?.setVisualSettings(currentVisualSettings);
};

/** Builds the shareable recipe from the current UI and solver state. */
const readCurrentShareRecipe = (): ShareRecipe => ({
  schemaVersion: 2,
  featureFlags: 0,
  mode: "sandbox",
  setup: {
    seed: currentSeed,
    proceduralInitPreset: "flat-wax-layer",
    initialPerturbationMode: initialPerturbationMode,
    initialPerturbationAmplitude: initialPerturbationAmplitude,
    qualityTier: currentQualityTier,
    veryLowPreset: currentVeryLowPreset,
    physical: {
      heaterCenterX: Number(heaterPosition.value),
      heaterWidth: Number(heaterWidth.value),
      heaterTemperature: Number(heaterTemperature.value),
      sideTemperature: Number(sideTemperature.value),
      heaterResponseTime: Number(heaterResponseTime.value),
      coolingResponseTime: Number(coolingResponseTime.value),
      carrierThermalDiffusivity: Number(thermalDiffusivity.value),
      waxThermalDiffusivity: Number(waxThermalDiffusivity.value),
      buoyancyStrength: Number(buoyancyStrength.value),
      surfaceTension: Number(surfaceTension.value),
      bottomContactAngleDegrees: Number(bottomContactAngle.value),
      waxLayerHeightFraction: liquidMotionInitialization.waxLayerHeightFraction,
      initialTemperature: liquidMotionInitialization.initialTemperature,
      carrierRelaxationTime: Number(carrierRelaxationTime.value),
      waxRelaxationTime: Number(waxRelaxationTime.value),
    },
    numerical: {
      timeScale: Number(
        timeScale.value,
      ) as ShareRecipe["setup"]["numerical"]["timeScale"],
      retimingMultiplier: selectedRetimingMultiplier(),
      temperatureTransportScheme:
        temperatureTransportScheme.value as ShareRecipe["setup"]["numerical"]["temperatureTransportScheme"],
      distributionPrecision:
        distributionPrecision.value as ShareRecipe["setup"]["numerical"]["distributionPrecision"],
      bottomWettingModel:
        bottomWettingModel.value as ShareRecipe["setup"]["numerical"]["bottomWettingModel"],
      waxMassProjectionInterval:
        waxMassProjectionInterval.value as ShareRecipe["setup"]["numerical"]["waxMassProjectionInterval"],
      thermalCflDiagnosticsEnabled: temperatureCflGuard.value === "on",
      temperatureSubstepsMode:
        temperatureSubsteps.value === "auto" ? "auto" : "manual",
      manualTemperatureSubsteps: (temperatureSubsteps.value === "auto"
        ? 1
        : Number(
            temperatureSubsteps.value,
          )) as ShareRecipe["setup"]["numerical"]["manualTemperatureSubsteps"],
      thermalCflTarget: Number(temperatureCflTarget.value),
    },
  },
  visual: currentVisualSettings,
});

/**
 * The single canonical full-Share URL for the current recipe and visual
 * settings. Copy link, Show QR code, and Share… all use this exact value so
 * the three actions can never diverge. Encoding and URL assembly live here,
 * not in the individual handlers.
 */
const currentCanonicalShareUrl = (): string => {
  const payload = encodeShareRecipe(readCurrentShareRecipe());
  const url = new URL(location.href);
  url.search = "";
  url.searchParams.set("p", payload);
  return url.toString();
};

type ShareUrlResult =
  { ok: true; url: string } | { ok: false; message: string };

/**
 * Builds the canonical Share URL inside a single try/catch so that a codec
 * validation or URL-assembly failure is surfaced as a result instead of an
 * unhandled rejection or event-handler exception. All three share actions use
 * this so a malformed recipe reports a user-facing message.
 */
const buildCanonicalShareUrl = (): ShareUrlResult => {
  try {
    return { ok: true, url: currentCanonicalShareUrl() };
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    };
  }
};

const copyTextToClipboard = async (text: string): Promise<Error | null> => {
  try {
    await navigator.clipboard.writeText(text);
    return null;
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
};

const setParameterPanelCollapsed = (collapsed: boolean): void => {
  appShell.classList.toggle("panel-collapsed", collapsed);
  panelToggle.setAttribute("aria-expanded", String(!collapsed));
  panelToggle.setAttribute(
    "aria-label",
    collapsed ? "Show parameter panel" : "Hide parameter panel",
  );
  panelToggle.title = collapsed
    ? "Show parameter panel"
    : "Hide parameter panel";
  panelScroll.inert = collapsed;
  panelScroll.setAttribute("aria-hidden", String(collapsed));
  if (collapsed && panelScroll.contains(document.activeElement)) {
    panelToggle.focus();
  }
};

panelToggle.addEventListener("click", () => {
  setParameterPanelCollapsed(!appShell.classList.contains("panel-collapsed"));
});

const readRetimingBaseParameters = (): RetimingBaseParameters => ({
  carrierRelaxationTime: Number(carrierRelaxationTime.value),
  waxRelaxationTime: Number(waxRelaxationTime.value),
  carrierThermalDiffusivity: Number(thermalDiffusivity.value),
  waxThermalDiffusivity: Number(waxThermalDiffusivity.value),
  buoyancyStrength: Number(buoyancyStrength.value),
  surfaceTension: Number(surfaceTension.value),
  mobility: DEFAULT_PHASE_FIELD_MOBILITY,
  heaterResponseTime: Number(heaterResponseTime.value),
  coolingResponseTime: Number(coolingResponseTime.value),
});

const selectedRetimingMultiplier = (): RetimingMultiplier => {
  const value = Number(parameterRetiming.value);
  validateRetimingMultiplier(value);
  return value;
};

const retimingValue = (value: number, responseTime = false): string =>
  responseTime && value === 0
    ? "Fixed"
    : Math.abs(value) >= 0.001 && Math.abs(value) < 100
      ? value.toPrecision(5)
      : value.toExponential(4);

/**
 * The coefficients that parameter retiming treats as its base. On Low this is
 * the immutable Low base read from the UI. On Very Low it is the first-order
 * similarity derivation from that Low base. Heater/cooling response times are
 * not transformed by Very Low (they belong to the retiming stage only).
 */
const currentRetimingBase = (): RetimingBaseParameters => {
  const lowBase = readRetimingBaseParameters();
  if (currentQualityTier !== "very-low") return lowBase;
  const derived = deriveVeryLowSimilarityParameters(lowBase);
  return {
    carrierRelaxationTime: derived.carrierRelaxationTime,
    waxRelaxationTime: derived.waxRelaxationTime,
    carrierThermalDiffusivity: derived.carrierThermalDiffusivity,
    waxThermalDiffusivity: derived.waxThermalDiffusivity,
    buoyancyStrength: derived.buoyancyStrength,
    surfaceTension: derived.surfaceTension,
    mobility: derived.mobility,
    heaterResponseTime: lowBase.heaterResponseTime,
    coolingResponseTime: lowBase.coolingResponseTime,
  };
};

/** Applies the current Low base (or Very Low derived) coefficients to the solver. */
const applyCycleParametersToSolver = (): void => {
  if (!phase2Solver) return;
  const base = currentRetimingBase();
  phase2Solver.setCycleParameters(
    {
      thermalDiffusivity: base.carrierThermalDiffusivity,
      waxThermalDiffusivity: base.waxThermalDiffusivity,
      buoyancyStrength: base.buoyancyStrength,
      surfaceTension: base.surfaceTension,
      carrierRelaxationTime: base.carrierRelaxationTime,
      waxRelaxationTime: base.waxRelaxationTime,
    },
    { validateBounds: currentQualityTier !== "very-low" },
  );
  phase2Solver.setMobilityBase(base.mobility);
};

const renderVeryLowDerived = (): void => {
  const isVeryLow = currentQualityTier === "very-low";
  veryLowPresetControl.hidden = !isVeryLow;
  veryLowNotice.hidden = !isVeryLow;
  veryLowDerivedTable.closest("table")!.hidden = !isVeryLow;
  if (!isVeryLow) {
    veryLowStatus.textContent = "";
    return;
  }
  const lowBase = readRetimingBaseParameters();
  const derived = deriveVeryLowSimilarityParameters(lowBase);
  const rows: Array<[string, number, number]> = [
    ["Carrier τ", lowBase.carrierRelaxationTime, derived.carrierRelaxationTime],
    ["Wax τ", lowBase.waxRelaxationTime, derived.waxRelaxationTime],
    [
      "Carrier diffusivity",
      lowBase.carrierThermalDiffusivity,
      derived.carrierThermalDiffusivity,
    ],
    [
      "Wax diffusivity",
      lowBase.waxThermalDiffusivity,
      derived.waxThermalDiffusivity,
    ],
    ["Buoyancy", lowBase.buoyancyStrength, derived.buoyancyStrength],
    ["Surface tension", lowBase.surfaceTension, derived.surfaceTension],
    ["Mobility", lowBase.mobility, derived.mobility],
  ];
  veryLowDerivedTable.replaceChildren(
    ...rows.map(([label, low, veryLowValue]) => {
      const row = document.createElement("tr");
      const name = document.createElement("td");
      const lowCell = document.createElement("td");
      const derivedCell = document.createElement("td");
      name.textContent = label;
      lowCell.textContent = retimingValue(low);
      derivedCell.textContent = retimingValue(veryLowValue);
      row.append(name, lowCell, derivedCell);
      return row;
    }),
  );
  const geometry = veryLowPresetGeometry(
    currentVeryLowPreset ?? "playable-preview",
  );
  veryLowStatus.textContent = `Very Low ${veryLowPresetLabel(currentVeryLowPreset ?? "playable-preview")} · r=${VERY_LOW_SPATIAL_RATIO} · interface ${geometry.interfaceWidthCells} cells · pinned core ${geometry.pinnedCoreCells} cell · film transition ${geometry.transitionCells} cells. Provisional default; not physically equivalent to Low.`;
};

const retimingWarningLabels = {
  "thermal-diffusion": "thermal diffusion explicit stability limit exceeded",
  "phase-field-mobility": "phase-field mobility stability limit exceeded",
  "lbm-relaxation": "LBM relaxation time outside validated range",
  buoyancy: "buoyancy outside validated range",
  "surface-tension": "surface tension outside validated range",
} as const;

const renderRetimingPreview = (): RetimedParameters => {
  const base = currentRetimingBase();
  const derived = deriveRetimedParameters(base, selectedRetimingMultiplier());
  const rows: Array<[string, keyof RetimingBaseParameters, boolean?]> = [
    ["Carrier diffusivity", "carrierThermalDiffusivity"],
    ["Wax diffusivity", "waxThermalDiffusivity"],
    ["Buoyancy", "buoyancyStrength"],
    ["Surface tension", "surfaceTension"],
    ["Carrier τ", "carrierRelaxationTime"],
    ["Wax τ", "waxRelaxationTime"],
    ["Mobility", "mobility"],
    ["Heater response", "heaterResponseTime", true],
    ["Cooling response", "coolingResponseTime", true],
  ];
  retimingParameterTable.replaceChildren(
    ...rows.map(([label, key, responseTime]) => {
      const row = document.createElement("tr");
      const name = document.createElement("td");
      const baseCell = document.createElement("td");
      const derivedCell = document.createElement("td");
      name.textContent = label;
      baseCell.textContent = retimingValue(base[key], responseTime);
      derivedCell.textContent = retimingValue(derived[key], responseTime);
      row.append(name, baseCell, derivedCell);
      return row;
    }),
  );
  const warningLabels: string[] = retimingWarnings(derived).map(
    (warning) => retimingWarningLabels[warning],
  );
  if (Number(timeScale.value) > 1 && derived.multiplier > 1) {
    warningLabels.push("both Time scale and Parameter retiming are active");
  }
  retimingWarningsList.replaceChildren(
    ...warningLabels.map((warning) => {
      const item = document.createElement("li");
      item.textContent = warning;
      return item;
    }),
  );
  retimingGeneralWarning.hidden = warningLabels.length === 0;
  applyParameterRetiming.disabled =
    deviceFailureController.isFailed ||
    tierChangeRunning ||
    derived.multiplier === appliedRetimingMultiplier;
  return derived;
};

const renderInitializationSummary = (): void => {
  requiredElement("wax-layer-height").textContent =
    `${(liquidMotionInitialization.waxLayerHeightFraction * 100).toFixed(1)}% of domain height`;
  requiredElement("initial-layer-temperature").textContent =
    liquidMotionInitialization.initialTemperature.toFixed(3);
  requiredElement("initial-interface-center").textContent =
    `${((1 - liquidMotionInitialization.waxLayerHeightFraction) * 100).toFixed(1)}% from top`;
  requiredElement("initial-interface-width").textContent =
    `${(liquidMotionInitialization.diffuseInterfaceWidthFraction * 100).toFixed(3)}% (${(liquidMotionInitialization.diffuseInterfaceWidthFraction * phaseFieldGrid.height).toFixed(1)} cells)`;
};

if (phase2Enabled) {
  if (sideLayoutEnabled) {
    heaterPosition.value = String(initialHeaterCenterX);
    heaterWidth.value = "0.45";
  }
  renderInitializationSummary();
  document.title = "Liquid Motion Sandbox";
  requiredElement("stage").setAttribute(
    "aria-label",
    "Conservative Allen-Cahn phase field",
  );
  requiredElement("stage-label").textContent = phase3Enabled
    ? "Emergent thermal liquid motion"
    : "GPU-resident conservative phase field";
  const phaseLabel = requiredElement<HTMLElement>("phase-label");
  phaseLabel.hidden = phase3Enabled;
  phaseLabel.textContent = phase3Enabled ? "" : "Phase 2 diagnostics";
  requiredElement("panel-title").textContent = phase3Enabled
    ? "Liquid-motion cycle"
    : "Diffuse interface";
  scenarioControl.hidden = !debugMode;
  phase3Controls.hidden = !phase3Enabled;
  regressionControls.hidden = !(phase3Enabled && debugMode);
  for (const control of advancedControls) control.hidden = !debugMode;
  distributionPrecision.value = requestedDistributionPrecision;
  distributionPrecisionStatus.textContent =
    requestedDistributionPrecision === "f16"
      ? "f16 requested — verifying shader-f16 support on start"
      : "f32 — canonical";
  qualityTier.value = DEFAULT_PHASE3_QUALITY_TIER;
  if (defaultVeryLowPreset !== null) {
    veryLowPreset.value = defaultVeryLowPreset;
  }
  if (phase3Enabled) {
    renderRetimingPreview();
  }
  const phaseScenarios: Array<[PhaseFieldScenario, string]> = phase3Enabled
    ? [
        ["liquid-motion", "Default liquid motion"],
        ["sessile-droplet", "Bottom sessile droplet validation"],
      ]
    : [
        ["droplet-relaxation", "Droplet relaxation"],
        ["uniform-rest", "Uniform rest comparison"],
        ["controlled-advection", "D2Q9 advection comparison"],
        ["wall-no-flux", "No-flux wall"],
        ["thermal-flow-advection", "Thermal-flow advection"],
        ["capillary-droplet", "Capillary droplet"],
        ["coalescence", "Coalescence"],
        ["laplace-droplet", "Laplace pressure"],
        ["controlled-rise", "Controlled rise"],
        ["controlled-fall", "Controlled fall"],
      ];
  scenarioSelect.replaceChildren(
    ...phaseScenarios.map(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      return option;
    }),
  );
  scenarioSelect.value = phaseFieldScenario;
  if (phaseFieldScenario === "sessile-droplet") {
    bottomWettingModel.value = "wall-free-energy";
    bottomWettingModel.disabled = true;
  }
  // The Product diagnostics profile surfaces only the hard-failure
  // indicator (non-finite cells) and performance pacing. Phase range, mass
  // drift, vertical shift, shape/event metrics, and the validation verdict
  // are Validation-only.
  const showValidationRows = debugMode;
  requiredElement("maximum-speed-row").hidden = !showValidationRows;
  requiredElement("non-finite-row").hidden = false;
  requiredElement("temperature-range-row").hidden = !showValidationRows;
  requiredElement("temperature-range-row").querySelector("dt")!.textContent =
    "Phase range";
  requiredElement("average-density-row").hidden = !showValidationRows;
  requiredElement("average-density-row").querySelector("dt")!.textContent =
    "Phase mass drift";
  requiredElement("total-momentum-row").hidden = !showValidationRows;
  requiredElement("phase-temperature-row").hidden = !showValidationRows;
  requiredElement("time-scale-metric-row").hidden = !phase3Enabled;
  requiredElement("target-steps-row").hidden = !phase3Enabled;
  requiredElement("requested-speed-row").hidden = !phase3Enabled;
  requiredElement("interface-height-row").hidden = !showValidationRows;
  requiredElement("neck-width-row").hidden = !showValidationRows;
  requiredElement("separation-row").hidden = !showValidationRows;
  requiredElement("detached-mass-row").hidden = !showValidationRows;
  requiredElement("bottom-contact-angle-row").hidden = !showValidationRows;
  requiredElement("bottom-wetting-model-row").hidden = !showValidationRows;
  requiredElement("bottom-wax-mass-row").hidden = !showValidationRows;
  requiredElement("total-momentum-row").querySelector("dt")!.textContent =
    phaseFieldScenario === "liquid-motion"
      ? "Vertical shift"
      : phaseFieldScenario === "coalescence"
        ? "Neck phase"
        : phaseFieldScenario === "laplace-droplet"
          ? "Pressure jump"
          : phaseFieldScenario === "controlled-rise" ||
              phaseFieldScenario === "controlled-fall"
            ? "Vertical shift"
            : "Centroid error";
  requiredElement("validation-result-row").hidden = !showValidationRows;
  reportStatus.textContent =
    "Benchmark export is currently limited to Phase 0.";
  requiredElement("runtime-note").textContent =
    phaseFieldScenario === "liquid-motion"
      ? sideLayoutEnabled
        ? "Side-layout candidate: the pool and localized bottom heater start near a cooled side wall to shorten the boundary heat-transfer distance without changing the coupled equations."
        : "A localized bottom heater and cooled top and side walls drive the wax-like phase through its density crossover. Motion comes only from the coupled thermal, capillary, phase-field, and momentum equations."
      : phaseFieldScenario === "sessile-droplet"
        ? "A zero-gravity, uniform-temperature Wax droplet intersects the bottom wall. Compact GPU diagnostics measure the prescribed wall-gradient contact angle, bottom-contact mass, total mass drift, phase range, and parasitic speed."
        : phaseFieldScenario === "coalescence"
          ? "Two diffuse droplets touch at phi = 0.5. Conservative interface dynamics and capillary flow must grow a connected neck without blob objects."
          : phaseFieldScenario === "laplace-droplet"
            ? "A circular zero-gravity droplet measures the D2Q9 pressure difference between phi > 0.9 and phi < 0.1 regions for comparison with sigma / radius."
            : phaseFieldScenario === "controlled-rise"
              ? "A warm dispersed droplet is lighter than the carrier and must move upward under the phase-dependent buoyancy force."
              : phaseFieldScenario === "controlled-fall"
                ? "A cool dispersed droplet is heavier than the carrier and must move downward under the phase-dependent buoyancy force."
                : phaseFieldScenario === "capillary-droplet"
                  ? "A diffuse droplet drives the D2Q9 momentum field through phase-field curvature force at zero gravity. Maximum speed exposes parasitic-current stability."
                  : phaseFieldScenario === "thermal-flow-advection"
                    ? "Temperature transport, D2Q9 collision and streaming run before the conservative Allen–Cahn pass. The phase field is advected by the resulting time-varying thermal-buoyancy flow."
                    : phaseFieldScenario === "controlled-advection"
                      ? "A conservative Allen–Cahn field reads a controlled velocity from equilibrium D2Q9 populations. The measured phase centroid is compared with the CPU reference displacement."
                      : phaseFieldScenario === "wall-no-flux"
                        ? "A diffuse droplet intersects the left wall while every boundary face enforces zero phase flux. Compact diagnostics check mass conservation and boundedness."
                        : phaseFieldScenario === "uniform-rest"
                          ? "The GPU pass is compared with the exact CPU uniform-rest result: phi must remain 0.37 with zero velocity."
                          : "A distorted diffuse droplet is regularized by a conservative Allen–Cahn pass with periodic boundaries. The phase field remains GPU-resident; only compact diagnostics are read back.";
}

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
  scenarioControl.hidden = false;
  scenarioSelect.value = singlePhaseScenario;
  requiredElement("maximum-speed-row").hidden = false;
  requiredElement("non-finite-row").hidden = false;
  requiredElement("temperature-range-row").hidden = false;
  requiredElement("average-density-row").hidden = false;
  requiredElement("total-momentum-row").hidden = false;
  requiredElement("validation-result-row").hidden =
    singlePhaseScenario === "thermal-convection";
  reportStatus.textContent =
    "Benchmark export is currently limited to Phase 0.";
  requiredElement("runtime-note").textContent =
    "This is a GPU-resident single-phase D2Q9 BGK thermal-buoyancy candidate in lattice units. Temperature and velocity views read simulation fields directly on the GPU.";
  if (singlePhaseScenario === "uniform-rest") {
    requiredElement("stage-label").textContent = "Uniform rest GPU validation";
    requiredElement("panel-title").textContent = "Uniform rest";
    requiredElement("runtime-note").textContent =
      "Uniform temperature, unit density, zero velocity, and disabled buoyancy should remain at rest under collision, streaming, and wall boundaries.";
  } else if (singlePhaseScenario === "thermal-diffusion") {
    requiredElement("stage-label").textContent =
      "Periodic thermal diffusion validation";
    requiredElement("panel-title").textContent = "Thermal diffusion";
    requiredElement("runtime-note").textContent =
      "A periodic sinusoidal temperature mode should decay at the analytic diffusion rate while density remains uniform and flow remains at rest.";
  } else if (singlePhaseScenario === "controlled-buoyancy") {
    requiredElement("stage-label").textContent =
      "Controlled thermal buoyancy validation";
    requiredElement("panel-title").textContent = "Controlled buoyancy";
    requiredElement("runtime-note").textContent =
      "Uniform warm fluid in a periodic domain should accumulate the analytically expected upward momentum from the configured Guo body force.";
  } else if (singlePhaseScenario === "wall-bounceback") {
    requiredElement("stage-label").textContent =
      "Link bounce-back GPU validation";
    requiredElement("panel-title").textContent = "Wall reflection";
    requiredElement("runtime-note").textContent =
      "A known west-moving D2Q9 population packet is streamed once into the left wall and must reappear in the opposite east-moving population.";
  }
}

// Synchronize the Product viewport before the async start so a slow adapter
// never shows the title or a normal status sentence during startup. The stage
// label is hidden and the status line is visually hidden (but stays a live
// region). Validation keeps both visible.
if (diagnosticsProfile === "product") {
  stageLabel.hidden = true;
  status.classList.add("visually-hidden");
}

const formatBytes = (bytes: number): string =>
  `${(bytes / (1024 * 1024)).toFixed(0)} MiB`;

/**
 * Writes a transient status message. While a latched error owns the status
 * line — a device failure or a Product fatal instability — transient messages
 * must not overwrite the failure presentation (the render loop is typically
 * stopped, so nothing would re-assert the correct state). The write is
 * skipped and the failure wording is preserved.
 */
const setStatus = (text: string, state: "" | "error" = ""): void => {
  if (deviceFailureController.isFailed || fatalController.isFatal) return;
  status.textContent = text;
  status.dataset.state = state;
};

/** Milliseconds the shortfall viewport notice stays visible. */
const VIEWPORT_NOTICE_MILLISECONDS = 4000;
/** Compact viewport copy for a sustained shortfall (details stay in the panel). */
const VIEWPORT_SHORTFALL_NOTICE_TEXT =
  "Requested speed cannot be sustained. Reduce Time Scale.";

let viewportNoticeTimer: number | null = null;
let viewportShortfallEpisodeActive = false;
/** One-shot startup failures: tracked because no controller owns them. */
let startupFailed = false;
let unsupportedActive = false;

const clearViewportNoticeTimer = (): void => {
  if (viewportNoticeTimer !== null) {
    window.clearTimeout(viewportNoticeTimer);
    viewportNoticeTimer = null;
  }
};

const hideViewportNotice = (): void => {
  clearViewportNoticeTimer();
  viewportNotice.hidden = true;
};

/**
 * Drives the transient shortfall notice. Edge-triggered: it appears once per
 * shortfall episode and never re-triggers or flashes while the shortfall
 * persists; it re-appears only after the shortfall clears and recurs. Hiding
 * it never touches the persistent failure status line.
 */
const syncViewportShortfallNotice = (eligible: boolean): void => {
  if (!eligible) {
    viewportShortfallEpisodeActive = false;
    hideViewportNotice();
    return;
  }
  if (viewportShortfallEpisodeActive) return;
  viewportShortfallEpisodeActive = true;
  viewportNotice.textContent = VIEWPORT_SHORTFALL_NOTICE_TEXT;
  viewportNotice.hidden = false;
  clearViewportNoticeTimer();
  viewportNoticeTimer = window.setTimeout(
    hideViewportNotice,
    VIEWPORT_NOTICE_MILLISECONDS,
  );
};

/** Maps current latched conditions to the viewport failure kind. */
const currentViewportFailureKind = (): ViewportFailureKind => {
  if (unsupportedActive) return "unsupported";
  if (startupFailed) return "startup-failure";
  if (deviceFailureController.isFailed) return "device-failure";
  if (fatalController.isFatal) return "fatal-instability";
  return "none";
};

/**
 * Applies the pure viewport display decision to the stage label, the status
 * line, and the transient shortfall notice. Called on every Product status
 * re-assertion and whenever a failure appears or is recovered.
 */
const syncViewportDisplay = (state: ViewportOperationalState): void => {
  const decision = evaluateViewportStatus({
    profile: diagnosticsProfile,
    failure: currentViewportFailureKind(),
    state,
  });
  stageLabel.hidden = !decision.stageLabelVisible;
  status.classList.toggle("visually-hidden", !decision.statusVisible);
  syncViewportShortfallNotice(decision.shortfallNoticeEligible);
};

/** Shows only the failure detail overlay; does not touch the status line. */
const showFailureDetails = (message: string): void => {
  unsupported.hidden = false;
  const explanation = unsupported.querySelector("p");
  if (explanation) explanation.textContent = message;
};

/** Startup failure: the solver never started. */
const reportStartupFailure = (
  message: string,
  failureKind: "startup-failure" | "unsupported" = "startup-failure",
): void => {
  if (failureKind === "unsupported") {
    unsupportedActive = true;
  } else {
    startupFailed = true;
  }
  const presentation = failurePresentation("startup-failure");
  status.textContent = presentation.text;
  status.dataset.state = presentation.state;
  showFailureDetails(message);
  syncViewportDisplay("running");
};

/** Solver recreation failed after a running session. */
const reportRecreationFailure = (message: string): void => {
  const presentation = failurePresentation("recreation-failure");
  status.textContent = presentation.text;
  status.dataset.state = presentation.state;
  showFailureDetails(message);
  syncSimulationControls();
  syncReinitControlsDisabled();
  syncViewportDisplay("running");
};

/** The running device was lost. */
const reportRuntimeDeviceLoss = (message: string): void => {
  const presentation = failurePresentation("runtime-device-loss");
  status.textContent = presentation.text;
  status.dataset.state = presentation.state;
  showFailureDetails(message);
  syncSimulationControls();
  syncReinitControlsDisabled();
  syncViewportDisplay("running");
};

const renderInfo = (info: ProbeInfo): void => {
  probeInfo = info;
  requiredElement("grid-size").textContent =
    `${runtime.width} × ${runtime.height}`;
  requiredElement("pass-count").textContent = String(
    phase2Solver?.getPassesPerStep() ?? runtime.passesPerStep,
  );
  requiredElement("field-memory").textContent = formatBytes(
    info.fieldMemoryBytes,
  );
  requiredElement("timestamp-support").textContent = info.timestampQueries
    ? "Available"
    : "Unavailable";
  if (info.distributionPrecision) {
    distributionPrecisionStatus.textContent =
      info.distributionPrecision === "f16"
        ? "f16 — experimental (D2Q9 storage only)"
        : requestedDistributionPrecision === "f16"
          ? "f32 — shader-f16 unavailable, fell back to canonical"
          : "f32 — canonical";
  }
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
  status.textContent = phase2Enabled
    ? "Running a fixed-timestep conservative Allen–Cahn phase pass."
    : !phase1Enabled
      ? "Running a fixed-timestep, GPU-resident field probe."
      : singlePhaseScenario === "thermal-diffusion"
        ? "Running periodic thermal diffusion against its analytic decay rate."
        : singlePhaseScenario === "controlled-buoyancy"
          ? "Running uniform thermal buoyancy against its expected momentum rate."
          : singlePhaseScenario === "wall-bounceback"
            ? "Checking one-step D2Q9 link reflection at the left wall."
            : singlePhaseScenario === "uniform-rest"
              ? "Running the uniform-rest collision, streaming, and wall test."
              : "Running fixed-timestep thermal advection, buoyancy, collision, and streaming.";
  syncViewportDisplay("running");
};

const renderMetrics = (metrics: ProbeMetrics): void => {
  latestMetrics = metrics;
  if (!phase1Enabled && !phase2Enabled) benchmarkRecorder.record(metrics);
  if (debugMode && phase3Enabled)
    phase3RegressionRecorder.recordMetrics(metrics);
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
  if (phase3Enabled) {
    const reportedTimeScale = metrics.timeScale ?? Number(timeScale.value);
    timeScaleMetric.textContent = `${reportedTimeScale}×`;
    targetSteps.textContent = `${(metrics.targetPhysicalStepsPerSecond ?? reportedTimeScale * 60).toFixed(1)} / s`;
    requestedSpeedStatus.textContent = (() => {
      if (metrics.requestedSpeedSustained === null) {
        return phase3Paused ? "Paused" : "Measuring";
      }
      if (metrics.requestedSpeedSustained) {
        return "On target";
      }
      const requested = metrics.timeScale ?? Number(timeScale.value);
      return formatRequestedSpeedShortfall(
        requested,
        metrics.submittedStepsPerSecond,
      );
    })();
    requestedSpeedStatus.dataset.state =
      metrics.requestedSpeedSustained === false ? "error" : "healthy";
  }
  if (!phase1Enabled && !phase2Enabled) {
    downloadReport.disabled = false;
    reportStatus.textContent = `${benchmarkRecorder.sampleCount} measurement samples retained.`;
  }
  if (!debugMode && phase3Enabled) applyProductStatus();
};

/**
 * Applies the pure simulation-control decision to the Pause and Single-step
 * buttons, keeping DOM state and the pure decision in lockstep.
 */
const syncSimulationControls = (): SimulationControlDecision => {
  const decision = evaluateSimulationControls({
    paused: phase3Paused,
    fatalInstability: fatalController.isFatal,
    deviceFailure: deviceFailureController.isFailed,
    profile: diagnosticsProfile,
  });
  pauseSimulation.textContent = decision.pauseButtonLabel;
  pauseSimulation.disabled = decision.pauseButtonDisabled;
  pauseSimulation.setAttribute(
    "aria-pressed",
    String(decision.canTogglePause && phase3Paused),
  );
  stepSimulation.disabled = decision.stepButtonDisabled;
  return decision;
};

/**
 * Applies the simplified five-state Product status surface from pure inputs.
 * Validation-only status language never appears here. Called periodically from
 * `renderMetrics` so transient status messages settle back to the true state.
 */
const applyProductStatus = (): void => {
  const product = evaluateProductStatus({
    deviceFailureMode: deviceFailureController.kind,
    fatalInstability: fatalController.isFatal,
    paused: phase3Paused,
    recording: videoRecorder.isRecording,
    performanceLimited: latestMetrics?.requestedSpeedSustained === false,
  });
  status.textContent = product.text;
  status.dataset.state = product.state === "error" ? "error" : "";
  syncViewportDisplay(product.state === "error" ? "running" : product.state);
};

/**
 * Applies a pure validation display (text, state, tooltip) to the DOM element.
 */
const applyValidationDisplay = (display: ValidationDisplay): void => {
  validationResult.textContent = display.text;
  validationResult.dataset.state = display.state;
  validationResult.title = display.title;
};

/** Resets the validation line, clearing any red error state and stale title. */
const resetValidationDisplay = (): void => {
  lastValidationSimulationStep = null;
  applyValidationDisplay(validationDisplayForReset());
};

/**
 * Marks a hard failure (WebGPU validation error or device loss) on the
 * validation line directly, because the solver stops and no further
 * diagnostics will arrive to refresh it.
 */
const reportValidationHardFailure = (reason: string): void => {
  applyValidationDisplay(
    validationDisplayForResult("Fail", lastValidationSimulationStep, reason),
  );
};

const renderPhaseDiagnostics = (diagnostics: PhaseFieldDiagnostics): void => {
  if (!debugMode) {
    // Product surfaces only the hard-failure indicator. Regression recording,
    // shape/event analysis, Thermal CFL observation, and validation verdicts
    // are Validation-only and never run here.
    nonFiniteCount.textContent =
      diagnostics.nonFiniteCellCount === null
        ? "Unavailable"
        : `${diagnostics.nonFiniteCellCount.toLocaleString()} cells`;
    nonFiniteCount.dataset.state =
      diagnostics.nonFiniteCellCount === 0 ? "healthy" : "error";
    return;
  }
  if (phase3Enabled) {
    phase3RegressionRecorder.recordDiagnostics(diagnostics);
    const cfl = diagnostics.thermalCfl;
    requiredElement("temperature-cfl-state").textContent = cfl.enabled
      ? "Observing"
      : "Off";
    requiredElement("temperature-substeps-effective").textContent =
      `${cfl.effectiveSubsteps} (dt ${(1 / cfl.effectiveSubsteps).toFixed(3)})`;
    requiredElement("temperature-cfl-evaluated").textContent =
      cfl.evaluatedCellUpdates.toLocaleString();
    requiredElement("temperature-cfl-raw-diffusion").textContent =
      cfl.maximumRawDiffusionCfl?.toFixed(3) ?? "Unavailable";
    requiredElement("temperature-cfl-raw-advection").textContent =
      cfl.maximumRawAdvectionCfl?.toFixed(3) ?? "Unavailable";
    requiredElement("temperature-cfl-worst").textContent =
      cfl.maximumRawTotalCfl?.toFixed(3) ?? "Unavailable";
    requiredElement("temperature-cfl-effective").textContent =
      cfl.maximumEffectiveSubstepCfl?.toFixed(3) ?? "Unavailable";
    requiredElement("temperature-cfl-exceeded").textContent =
      `${cfl.cellsExceedingTargetBeforeSubsteps.toLocaleString()} / ${cfl.cellsExceedingTargetAfterSubsteps.toLocaleString()}`;
    requiredElement("temperature-cfl-required").textContent =
      cfl.observedRequiredSubsteps?.toLocaleString() ?? "Unavailable";
    requiredElement("temperature-cfl-temperature-range").textContent =
      cfl.intervalMinimumTemperature === null ||
      cfl.intervalMaximumTemperature === null
        ? "Unavailable"
        : `${cfl.intervalMinimumTemperature.toFixed(6)} … ${cfl.intervalMaximumTemperature.toFixed(6)}`;
    requiredElement("temperature-cfl-non-finite-temperature").textContent =
      cfl.nonFiniteTemperatureCellUpdates.toLocaleString();
    requiredElement("temperature-cfl-diffusion-required").textContent =
      cfl.diffusionRequiredSubsteps?.toLocaleString() ?? "Unavailable";
    requiredElement("temperature-cfl-backtrace").textContent =
      cfl.maximumBacktraceDistance?.toFixed(3) ?? "Unavailable";
    requiredElement("temperature-cfl-backtrace-lifetime").textContent =
      cfl.lifetimeMaximumBacktraceDistance === null
        ? "Unavailable"
        : cfl.lifetimeMaximumBacktraceDistance.toFixed(3);
    requiredElement("temperature-cfl-departure-counts").textContent =
      `${cfl.wallClippedDepartureCount.toLocaleString()} / ${cfl.periodicWrappedDepartureCount.toLocaleString()}`;
    requiredElement("temperature-cfl-non-finite-velocity").textContent =
      cfl.nonFiniteVelocityCount.toLocaleString();
    const cflWarning = requiredElement("temperature-cfl-warning");
    if (!cfl.enabled) {
      cflWarning.textContent =
        "Diagnostics disabled; temperature substeps remain active.";
      cflWarning.dataset.state = "";
    } else if (cfl.cflNonFiniteInputCount > 0) {
      cflWarning.textContent = "Non-finite CFL inputs observed.";
      cflWarning.dataset.state = "error";
    } else if (cfl.scheme === "semi-lagrangian") {
      cflWarning.textContent =
        "Semi-Lagrangian: advection CFL is observational for stability; backtrace distance remains an accuracy diagnostic. Raw diffusion, advection, and total CFL maxima may come from different cells and times.";
      cflWarning.dataset.state =
        cfl.cellsExceedingTargetAfterSubsteps === 0 ? "healthy" : "error";
    } else if (cfl.cellsExceedingTargetAfterSubsteps === 0) {
      cflWarning.textContent = "Observed effective CFL is within target.";
      cflWarning.dataset.state = "healthy";
    } else {
      cflWarning.textContent =
        "Observed effective CFL exceeds target; diagnostics do not alter the simulation.";
      cflWarning.dataset.state = "error";
    }
    requiredElement("initial-phase-mass").textContent =
      `${diagnostics.initialPhaseMass.toFixed(2)} (${((diagnostics.initialPhaseMass / (phaseFieldGrid.width * phaseFieldGrid.height)) * 100).toFixed(3)}%)`;
  }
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
  temperatureRange.textContent =
    diagnostics.minimumPhase === null || diagnostics.maximumPhase === null
      ? "Unavailable"
      : `${diagnostics.minimumPhase.toFixed(6)} … ${diagnostics.maximumPhase.toFixed(6)}`;
  const relativeMassDrift =
    diagnostics.phaseMass === null || diagnostics.initialPhaseMass === 0
      ? null
      : (diagnostics.phaseMass - diagnostics.initialPhaseMass) /
        diagnostics.initialPhaseMass;
  averageDensity.textContent =
    relativeMassDrift === null
      ? "Unavailable"
      : relativeMassDrift.toExponential(3);
  const expectedCenterX =
    diagnostics.initialPhaseCenterX +
    (phaseFieldScenario === "controlled-advection"
      ? 0.08 * 0.05 * diagnostics.simulationStep
      : 0);
  const centroidError =
    diagnostics.phaseCenterX === null
      ? null
      : diagnostics.phaseCenterX - expectedCenterX;
  const verticalShift =
    diagnostics.phaseCenterY === null
      ? null
      : diagnostics.phaseCenterY - diagnostics.initialPhaseCenterY;
  totalMomentum.textContent =
    phaseFieldScenario === "liquid-motion" && verticalShift !== null
      ? `${verticalShift.toFixed(3)} cells`
      : phaseFieldScenario === "coalescence" &&
          diagnostics.midpointPhase !== null
        ? diagnostics.midpointPhase.toFixed(6)
        : phaseFieldScenario === "laplace-droplet" &&
            diagnostics.pressureJump !== null
          ? diagnostics.pressureJump.toExponential(3)
          : (phaseFieldScenario === "controlled-rise" ||
                phaseFieldScenario === "controlled-fall") &&
              verticalShift !== null
            ? `${verticalShift.toExponential(3)} cells`
            : phaseFieldScenario === "controlled-advection" &&
                centroidError !== null
              ? centroidError.toExponential(3)
              : "—";
  phaseTemperature.textContent =
    diagnostics.phaseAverageTemperature === null
      ? "Unavailable"
      : diagnostics.phaseAverageTemperature.toFixed(4);
  if (phase3Enabled) {
    requiredElement("interface-height").textContent =
      diagnostics.maximumInterfaceHeight === null
        ? "Unavailable"
        : `${(diagnostics.maximumInterfaceHeight * 100).toFixed(2)}%`;
    requiredElement("neck-width").textContent =
      diagnostics.neckWidthFraction === null
        ? "Unavailable"
        : `${(diagnostics.neckWidthFraction * 100).toFixed(2)}%`;
    requiredElement("separation").textContent =
      diagnostics.separationRowY === null
        ? "None"
        : `${(diagnostics.separationRowY * 100).toFixed(2)}% from top`;
    requiredElement("detached-mass").textContent =
      diagnostics.detachedWaxMass === null
        ? "Unavailable"
        : diagnostics.detachedWaxMass.toFixed(2);
    requiredElement("bottom-contact-angle-metric").textContent =
      diagnostics.measuredBottomContactAngleDegrees === null
        ? "Unavailable"
        : `${diagnostics.measuredBottomContactAngleDegrees.toFixed(1)}°`;
    requiredElement("bottom-wax-mass").textContent =
      diagnostics.bottomWaxMass === null
        ? "Unavailable"
        : diagnostics.bottomWaxMass.toFixed(3);
    const projection = diagnostics.projection;
    renderProjectionStaticSummary();
    waxMassProjectionTarget.textContent = projection.targetWaxMass.toFixed(2);
    waxMassProjectionLatestMass.textContent =
      projection.latestPreProjectionMass === null
        ? "Unavailable"
        : projection.latestPreProjectionMass.toFixed(4);
    waxMassProjectionLatestError.textContent =
      projection.latestPreProjectionMassError === null
        ? "Unavailable"
        : projection.latestPreProjectionMassError.toExponential(3);
    waxMassProjectionMaxError.textContent =
      projection.maximumAbsolutePreProjectionError === null
        ? "Unavailable"
        : projection.maximumAbsolutePreProjectionError.toExponential(3);
    waxMassProjectionCount.textContent = String(projection.projectionCount);
    waxMassProjectionLastStep.textContent =
      projection.lastProjectionSimulationStep === null
        ? "—"
        : String(projection.lastProjectionSimulationStep);
    const film = projection.bottomFilm;
    bottomFilmDiagnostics.hidden = !film.enabled;
    if (film.enabled) {
      bottomFilmState.textContent = "Enabled";
      bottomFilmCore.textContent = `${film.pinnedCoreCells} cells`;
      bottomFilmTransition.textContent = `${film.transitionCells.toFixed(1)} cells`;
      bottomFilmTarget.textContent = film.minimumFilmTargetMass.toFixed(2);
      bottomFilmDeficit.textContent =
        film.bottomDeficitBeforeProjection === null
          ? "Unavailable"
          : film.bottomDeficitBeforeProjection.toFixed(4);
      bottomFilmRequested.textContent =
        film.bottomRefillRequested === null
          ? "Unavailable"
          : film.bottomRefillRequested.toFixed(4);
      bottomFilmApplied.textContent =
        film.bottomRefillApplied === null
          ? "Unavailable"
          : film.bottomRefillApplied.toFixed(4);
      bottomFilmTransfer.textContent =
        film.interfaceMassTransfer === null
          ? "Unavailable"
          : film.interfaceMassTransfer.toExponential(3);
      bottomFilmResidual.textContent =
        film.unappliedProjectionResidual === null
          ? "Unavailable"
          : film.unappliedProjectionResidual.toExponential(3);
      bottomFilmMinPhi.textContent =
        film.bottomFilmMinimumPhi === null
          ? "Unavailable"
          : film.bottomFilmMinimumPhi.toFixed(4);
      bottomFilmCoverage.textContent =
        film.bottomFilmCoverageRatio === null
          ? "Unavailable"
          : `${(film.bottomFilmCoverageRatio * 100).toFixed(2)}%`;
    }
  }
  const verdict = evaluateLiveValidation({
    qualityTier: currentQualityTier,
    scenario: phaseFieldScenario,
    nonFiniteCellCount: diagnostics.nonFiniteCellCount,
    minimumPhase: diagnostics.minimumPhase,
    maximumPhase: diagnostics.maximumPhase,
    relativeMassDrift,
    maximumSpeed: diagnostics.maximumSpeed,
    centroidError,
    verticalShift,
    midpointPhase: diagnostics.midpointPhase,
    pressureJump: diagnostics.pressureJump,
    measuredContactAngleDegrees: diagnostics.measuredBottomContactAngleDegrees,
    targetContactAngleDegrees: Number(bottomContactAngle.value),
    webGpuOrDeviceError: deviceFailureController.isFailed,
  });
  lastValidationSimulationStep = diagnostics.simulationStep;
  applyValidationDisplay(
    validationDisplayForResult(
      verdict.result,
      diagnostics.simulationStep,
      verdict.reason,
    ),
  );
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
  temperatureRange.textContent =
    diagnostics.minimumTemperature === null ||
    diagnostics.maximumTemperature === null
      ? "Unavailable"
      : `${diagnostics.minimumTemperature.toFixed(4)} … ${diagnostics.maximumTemperature.toFixed(4)}`;
  averageDensity.textContent =
    diagnostics.averageDensity === null
      ? "Unavailable"
      : diagnostics.averageDensity.toFixed(6);
  totalMomentum.textContent =
    diagnostics.totalMomentumX === null || diagnostics.totalMomentumY === null
      ? "Unavailable"
      : `${diagnostics.totalMomentumX.toExponential(2)}, ${diagnostics.totalMomentumY.toExponential(2)}`;
  if (singlePhaseScenario === "uniform-rest") {
    const passed =
      diagnostics.nonFiniteCellCount === 0 &&
      diagnostics.maximumSpeed !== null &&
      diagnostics.maximumSpeed <= 1e-6 &&
      diagnostics.minimumTemperature !== null &&
      Math.abs(diagnostics.minimumTemperature - 0.5) <= 1e-6 &&
      diagnostics.maximumTemperature !== null &&
      Math.abs(diagnostics.maximumTemperature - 0.5) <= 1e-6 &&
      diagnostics.averageDensity !== null &&
      Math.abs(diagnostics.averageDensity - 1) <= 1e-4 &&
      diagnostics.totalMomentumX !== null &&
      Math.abs(diagnostics.totalMomentumX) <= 1e-4 &&
      diagnostics.totalMomentumY !== null &&
      Math.abs(diagnostics.totalMomentumY) <= 1e-4;
    validationResult.textContent = passed ? "Pass" : "Fail";
    validationResult.dataset.state = passed ? "healthy" : "error";
  } else if (singlePhaseScenario === "thermal-diffusion") {
    const expectedAmplitude =
      0.25 *
      Math.exp(
        -0.02 *
          Math.pow((2 * Math.PI) / SINGLE_PHASE_WIDTH, 2) *
          diagnostics.simulationStep,
      );
    const observedAmplitude =
      diagnostics.minimumTemperature === null ||
      diagnostics.maximumTemperature === null
        ? null
        : (diagnostics.maximumTemperature - diagnostics.minimumTemperature) / 2;
    const relativeAmplitudeError =
      observedAmplitude === null
        ? null
        : Math.abs(observedAmplitude - expectedAmplitude) / expectedAmplitude;
    const observedMean =
      diagnostics.minimumTemperature === null ||
      diagnostics.maximumTemperature === null
        ? null
        : (diagnostics.maximumTemperature + diagnostics.minimumTemperature) / 2;
    const passed =
      diagnostics.nonFiniteCellCount === 0 &&
      diagnostics.maximumSpeed !== null &&
      diagnostics.maximumSpeed <= 1e-6 &&
      observedMean !== null &&
      Math.abs(observedMean - 0.4) <= 1e-5 &&
      relativeAmplitudeError !== null &&
      relativeAmplitudeError <= 5e-4 &&
      diagnostics.averageDensity !== null &&
      Math.abs(diagnostics.averageDensity - 1) <= 1e-4;
    validationResult.textContent =
      relativeAmplitudeError === null
        ? "Unavailable"
        : `${passed ? "Pass" : "Fail"} · amplitude error ${relativeAmplitudeError.toExponential(2)}`;
    validationResult.dataset.state = passed ? "healthy" : "error";
  } else if (singlePhaseScenario === "controlled-buoyancy") {
    const forceY = -0.18 * (0.75 - 0.5) * 0.0002;
    const expectedSpeed = Math.abs(forceY * diagnostics.simulationStep);
    const expectedTotalMomentumY =
      forceY *
      diagnostics.simulationStep *
      SINGLE_PHASE_WIDTH *
      SINGLE_PHASE_HEIGHT;
    const relativeSpeedError =
      diagnostics.maximumSpeed === null || expectedSpeed === 0
        ? null
        : Math.abs(diagnostics.maximumSpeed - expectedSpeed) / expectedSpeed;
    const relativeMomentumError =
      diagnostics.totalMomentumY === null || expectedTotalMomentumY === 0
        ? null
        : Math.abs(diagnostics.totalMomentumY - expectedTotalMomentumY) /
          Math.abs(expectedTotalMomentumY);
    const passed =
      diagnostics.nonFiniteCellCount === 0 &&
      relativeSpeedError !== null &&
      relativeSpeedError <= 5e-3 &&
      relativeMomentumError !== null &&
      relativeMomentumError <= 5e-3 &&
      diagnostics.minimumTemperature !== null &&
      Math.abs(diagnostics.minimumTemperature - 0.75) <= 1e-6 &&
      diagnostics.maximumTemperature !== null &&
      Math.abs(diagnostics.maximumTemperature - 0.75) <= 1e-6 &&
      diagnostics.averageDensity !== null &&
      Math.abs(diagnostics.averageDensity - 1) <= 1e-4 &&
      diagnostics.totalMomentumX !== null &&
      Math.abs(diagnostics.totalMomentumX) <= 1e-4;
    validationResult.textContent =
      relativeSpeedError === null || relativeMomentumError === null
        ? "Unavailable"
        : `${passed ? "Pass" : "Fail"} · speed ${relativeSpeedError.toExponential(2)}, momentum ${relativeMomentumError.toExponential(2)}`;
    validationResult.dataset.state = passed ? "healthy" : "error";
  } else if (singlePhaseScenario === "wall-bounceback") {
    const expectedReflected = 1 / 9 + 0.01;
    const expectedIncoming = 1 / 9;
    const reflectedError =
      diagnostics.wallReflectedPopulation === null
        ? null
        : Math.abs(diagnostics.wallReflectedPopulation - expectedReflected);
    const incomingError =
      diagnostics.wallIncomingPopulation === null
        ? null
        : Math.abs(diagnostics.wallIncomingPopulation - expectedIncoming);
    const maximumError =
      reflectedError === null || incomingError === null
        ? null
        : Math.max(reflectedError, incomingError);
    const passed =
      diagnostics.simulationStep === 1 &&
      diagnostics.nonFiniteCellCount === 0 &&
      maximumError !== null &&
      maximumError <= 1e-7;
    validationResult.textContent =
      maximumError === null
        ? "Unavailable"
        : `${passed ? "Pass" : "Fail"} · step ${diagnostics.simulationStep}, population error ${maximumError.toExponential(2)}`;
    validationResult.dataset.state = passed ? "healthy" : "error";
  }
};

const downloadBenchmarkReport = (): void => {
  if (!probeInfo || phase1Enabled || phase2Enabled) return;
  const report = benchmarkRecorder.createReport({
    now: new Date(),
    userAgent: navigator.userAgent,
    info: probeInfo,
    gridWidth: runtime.width,
    gridHeight: runtime.height,
    passesPerStep: phase2Solver?.getPassesPerStep() ?? runtime.passesPerStep,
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
scenarioSelect.addEventListener("change", () => {
  const parameters = new URLSearchParams(location.search);
  if (phase2Enabled) {
    const scenario = scenarioSelect.value as PhaseFieldScenario;
    parameters.set("solver", phase3Enabled ? "phase3" : "phase2");
    if (scenario === "droplet-relaxation" || scenario === "liquid-motion")
      parameters.delete("case");
    else parameters.set("case", scenario);
  } else {
    const scenario = scenarioSelect.value as SinglePhaseScenario;
    parameters.set("solver", "phase1");
    if (scenario === "thermal-convection") parameters.delete("case");
    else parameters.set("case", scenario);
  }
  location.search = parameters.toString();
});
distributionPrecision.addEventListener("change", () => {
  const parameters = new URLSearchParams(location.search);
  if (distributionPrecision.value === "f16") {
    parameters.set("precision", "f16");
  } else {
    parameters.delete("precision");
  }
  location.search = parameters.toString();
});
resetSimulation.addEventListener("click", () => location.reload());
resetState.addEventListener("click", () => {
  if (deviceFailureController.isFailed) {
    // A device failure cannot be recovered by resetting solver state; keep the
    // device-loss / recreation-failure presentation intact.
    if (!debugMode) applyProductStatus();
    return;
  }
  phase0Probe?.resetState();
  phase1Solver?.resetState();
  const solver = phase2Solver;
  solver?.resetState();
  phase3RegressionRecorder.reset();
  if (phase1Enabled || phase2Enabled) resetValidationDisplay();
  // Clear the fatal latch only when a live Phase-3 solver actually
  // reinitialized. During a quality-tier change phase2Solver is null, so the
  // latch is preserved. The simulation stays paused (reset preserves pause
  // state), and Resume is allowed once the latch clears.
  fatalController.attemptReset(solver !== null);
  syncSimulationControls();
  status.textContent = "Simulation state reset. Current parameters preserved.";
  status.dataset.state = "";
  syncViewportDisplay(phase3Paused ? "paused" : "running");
  retimingFailure.hidden = true;
  retimingFailure.textContent = "";
});

const applyTimeScale = (): void => {
  const value = Number(timeScale.value);
  phase2Solver?.setTimeScale(value);
  timeScaleMetric.textContent = `${value}×`;
  targetSteps.textContent = `${(value * 60).toFixed(1)} / s`;
  requestedSpeedStatus.textContent = "Measuring";
  requestedSpeedStatus.dataset.state = "";
};

timeScale.addEventListener("change", () => {
  if (deviceFailureController.isFailed) return;
  applyTimeScale();
  renderRetimingPreview();
  updateRegressionCanonicalStatus();
});

const updateTemperatureCflGuard = (): void => {
  if (deviceFailureController.isFailed) return;
  const enabled = temperatureCflGuard.value === "on";
  const target = Number(temperatureCflTarget.value);
  if (!Number.isFinite(target) || target <= 0 || target > 1) {
    throw new Error("Temperature advection CFL target must be > 0 and <= 1.");
  }
  requiredElement<HTMLOutputElement>("temperature-cfl-target-value").value =
    target.toFixed(2);
  const mode = temperatureSubsteps.value === "auto" ? "auto" : "manual";
  const manualSubsteps = (
    mode === "manual" ? Number(temperatureSubsteps.value) : 1
  ) as 1 | 2 | 4 | 8 | 16 | 32 | 64;
  const scheme = temperatureTransportScheme.value as TemperatureTransportScheme;
  phase2Solver?.setTemperatureTransportSettings({
    diagnosticsEnabled: enabled,
    cflTarget: target,
    substepsMode: mode,
    manualSubsteps,
    scheme,
  });
  const effectiveSubsteps =
    phase2Solver?.getEffectiveTemperatureSubsteps() ?? 1;
  const semiLagrangianManualWarning =
    scheme === "semi-lagrangian" &&
    mode === "manual" &&
    (phase2Solver?.getSemiLagrangianManualDiffusionExceedsTarget() ?? false);
  temperatureTransportSchemeStatus.textContent =
    scheme === "semi-lagrangian"
      ? semiLagrangianManualWarning
        ? "Semi-Lagrangian experimental transport. Warning: the manual substep count leaves the per-substep diffusion CFL above the target."
        : "Semi-Lagrangian experimental transport: velocity backtrace with bilinear sampling; advection CFL is observational for stability, backtrace distance is an accuracy diagnostic."
      : "Upwind canonical transport.";
  requiredElement("pass-count").textContent = String(
    phase2Solver?.getPassesPerStep() ??
      computeBasePassesPerStep({
        temperatureSubsteps: effectiveSubsteps,
        dispatchThermalCflPrepass: shouldDispatchThermalCflPrepass({
          diagnosticsProfile,
          diagnosticsEnabled: enabled,
        }),
      }),
  );
  requiredElement("temperature-substeps-effective").textContent =
    `${effectiveSubsteps} (dt ${(1 / effectiveSubsteps).toFixed(3)})`;
  requiredElement("temperature-cfl-state").textContent = enabled
    ? "Observing"
    : "Off";
  requiredElement("temperature-cfl-warning").textContent = enabled
    ? "Observation enabled; waiting for compact diagnostics."
    : "Diagnostics disabled; temperature substeps remain active.";
};

temperatureCflGuard.addEventListener("change", updateTemperatureCflGuard);
temperatureCflTarget.addEventListener("input", updateTemperatureCflGuard);
temperatureSubsteps.addEventListener("change", updateTemperatureCflGuard);
temperatureTransportScheme.addEventListener("change", () => {
  if (deviceFailureController.isFailed) return;
  updateTemperatureCflGuard();
  phase2Solver?.resetState();
  phase3RegressionRecorder.reset();
  resetValidationDisplay();
  setStatus(
    "Temperature transport scheme changed; state reset to the current recipe.",
  );
  retimingFailure.hidden = true;
  retimingFailure.textContent = "";
  updateRegressionCanonicalStatus();
});

const renderProjectionStaticSummary = (): void => {
  const solver = phase2Solver;
  if (!solver) return;
  const interval = solver.getWaxMassProjectionInterval();
  const label = interval === "off" ? "Off" : `Every ${interval} steps`;
  const enabled = solver.getProjectionEnabled();
  waxMassProjectionState.textContent = enabled
    ? label
    : interval === "off"
      ? "Off"
      : "Disabled (Legacy wetting)";
  waxMassProjectionReductions.textContent = String(
    solver.getProjectionReductionDispatchesPerProjection(),
  );
  waxMassProjectionAverage.textContent = solver
    .getAverageAdditionalDispatchesPerStep()
    .toFixed(3);
};

const updateBottomWettingModel = (announce = true): void => {
  if (deviceFailureController.isFailed) return;
  const model = bottomWettingModel.value as BottomWettingModel;
  if (
    model !== "legacy" &&
    model !== "legacy-projection" &&
    model !== "legacy-projection-bottom-film" &&
    model !== "wall-free-energy"
  ) {
    throw new Error("Unsupported bottom wetting model selection.");
  }
  phase2Solver?.setBottomWettingModel(model);
  const projectionText =
    "Experimental periodic mass projection. Total Wax mass error is re-projected onto the full-domain interface at a fixed step interval; it is not local conservation, momentum-consistent mass flux, or bottom adhesion.";
  const pinnedCoreCells =
    phase2Solver?.getConfiguredBottomFilmPinnedCoreCells() ??
    LOW_BOTTOM_FILM_PINNED_CORE_CELLS;
  const filmText = `Assisted/Sandbox bottom Wax film. A ${pinnedCoreCells}-cell pinned Wax core is maintained at the bottom wall while total mass is conserved by non-locally transferring Wax between the interface and the bottom film. It is not local conservation, momentum-consistent mass flux, a contact-angle boundary, or bottom adhesion.`;
  const legacyStatus =
    "Legacy compatibility path. It preserves the previously playable floor-contact behavior and lower pass count, but is not a strict impermeable or mass-conserving wall.";
  requiredElement("bottom-wetting-model-status").textContent =
    model === "legacy"
      ? legacyStatus
      : model === "legacy-projection"
        ? `Legacy geometric wall flux with periodic mass projection. ${projectionText}`
        : model === "legacy-projection-bottom-film"
          ? filmText
          : projectionText;
  requiredElement("bottom-wetting-model-metric").textContent =
    model === "legacy"
      ? "Legacy · Playable compatibility"
      : model === "legacy-projection"
        ? "Legacy + mass projection · Experimental"
        : model === "legacy-projection-bottom-film"
          ? "Mass projection + bottom Wax · Assisted"
          : "Wall free energy · Experimental";
  requiredElement("pass-count").textContent = String(
    phase2Solver?.getPassesPerStep() ?? runtime.passesPerStep,
  );
  renderProjectionStaticSummary();
  if (announce) {
    setStatus(
      model === "legacy"
        ? "Selected legacy playable wetting boundary. Simulation state was preserved."
        : model === "legacy-projection"
          ? "Selected legacy wetting with periodic mass projection. Simulation state was preserved."
          : model === "legacy-projection-bottom-film"
            ? "Selected Assisted bottom Wax film with periodic mass projection. Simulation state was preserved."
            : "Selected experimental wall-free-energy boundary with periodic mass projection. Simulation state was preserved.",
    );
  }
};

bottomWettingModel.addEventListener("change", () => {
  if (deviceFailureController.isFailed) return;
  updateBottomWettingModel(true);
  updateRegressionCanonicalStatus();
});

const updateWaxMassProjectionInterval = (): void => {
  if (deviceFailureController.isFailed) return;
  const raw = waxMassProjectionInterval.value;
  const interval: WaxMassProjectionInterval =
    raw === "off" ? "off" : raw === "16" ? 16 : 8;
  phase2Solver?.setWaxMassProjectionInterval(interval);
  renderProjectionStaticSummary();
  setStatus(
    interval === "off"
      ? "Wax mass projection disabled. Total mass is no longer re-projected."
      : `Wax mass projection set to every ${interval} fixed steps.`,
  );
  updateRegressionCanonicalStatus();
};

waxMassProjectionInterval.addEventListener("change", () => {
  if (deviceFailureController.isFailed) return;
  updateWaxMassProjectionInterval();
});

const regressionRuntimeConfig = () => {
  const rawInterval = waxMassProjectionInterval.value;
  const interval: WaxMassProjectionInterval =
    rawInterval === "off" ? "off" : rawInterval === "16" ? 16 : 8;
  return {
    gridWidth: phaseFieldGrid.width,
    gridHeight: phaseFieldGrid.height,
    temperatureTransportScheme:
      (temperatureTransportScheme.value as TemperatureTransportScheme) ??
      "upwind",
    distributionPrecision:
      (distributionPrecision.value as DistributionPrecision) ?? "f32",
    parameterRetimingMultiplier: appliedRetimingMultiplier,
    timeScale: Number(timeScale.value),
    bottomWettingModel: bottomWettingModel.value as BottomWettingModel,
    waxMassProjectionInterval: interval,
    fixedTimestepSeconds: PHASE_FIELD_FIXED_TIMESTEP_SECONDS,
    initialPerturbationMode: initialPerturbationMode,
  };
};

const regressionProvenance = (): Phase3RegressionProvenance => {
  const base = readRetimingBaseParameters();
  const adapter = probeInfo?.adapter ?? {};
  const isVeryLow = currentQualityTier === "very-low";
  const veryLowDerived = isVeryLow
    ? deriveVeryLowSimilarityParameters(base)
    : null;
  const retimedBase = currentRetimingBase();
  const geometry = isVeryLow
    ? veryLowPresetGeometry(currentVeryLowPreset ?? "playable-preview")
    : null;
  return {
    schemaVersion: PHASE3_REGRESSION_SCHEMA_VERSION,
    createdAt: new Date().toISOString(),
    commitHash: null,
    browser: { userAgent: navigator.userAgent },
    gpu: {
      vendor: adapter.Vendor ?? "Not reported",
      architecture: adapter.Architecture ?? "Not reported",
      device: adapter.Device ?? "Not reported",
      description: adapter.Description ?? "Not reported",
    },
    grid: { width: phaseFieldGrid.width, height: phaseFieldGrid.height },
    recipe: {
      heaterCenterX: Number(heaterPosition.value),
      heaterWidth: Number(heaterWidth.value),
      heaterTemperature: Number(heaterTemperature.value),
      sideTemperature: Number(sideTemperature.value),
      carrierThermalDiffusivity: base.carrierThermalDiffusivity,
      waxThermalDiffusivity: base.waxThermalDiffusivity,
      buoyancyStrength: base.buoyancyStrength,
      surfaceTension: base.surfaceTension,
      carrierRelaxationTime: base.carrierRelaxationTime,
      waxRelaxationTime: base.waxRelaxationTime,
      bottomContactAngleDegrees: Number(bottomContactAngle.value),
      waxLayerHeightFraction: liquidMotionInitialization.waxLayerHeightFraction,
      initialTemperature: liquidMotionInitialization.initialTemperature,
    },
    temperatureTransportScheme:
      temperatureTransportScheme.value as TemperatureTransportScheme,
    distributionPrecision: distributionPrecision.value as DistributionPrecision,
    parameterRetimingMultiplier: appliedRetimingMultiplier,
    timeScale: Number(timeScale.value),
    fixedTimestepSeconds: PHASE_FIELD_FIXED_TIMESTEP_SECONDS,
    bottomWettingModel: bottomWettingModel.value as BottomWettingModel,
    waxMassProjectionInterval:
      waxMassProjectionInterval.value === "off"
        ? "off"
        : waxMassProjectionInterval.value === "16"
          ? 16
          : 8,
    passesPerStep: phase2Solver?.getPassesPerStep() ?? 4,
    qualityTier: currentQualityTier,
    veryLowPreset: currentVeryLowPreset,
    spatialRatio: isVeryLow ? VERY_LOW_SPATIAL_RATIO : null,
    veryLowDerived,
    retimedResolved: deriveRetimedParameters(
      retimedBase,
      appliedRetimingMultiplier,
    ),
    interfaceWidthCells:
      liquidMotionInitialization.diffuseInterfaceWidthFraction *
      phaseFieldGrid.height,
    interfaceWidthFraction:
      liquidMotionInitialization.diffuseInterfaceWidthFraction,
    seed: currentSeed,
    initialPerturbationMode: initialPerturbationMode,
    initialPerturbationAmplitude: initialPerturbationAmplitude,
    bottomFilmPinnedCoreCells:
      phase2Solver?.getConfiguredBottomFilmPinnedCoreCells() ??
      (isVeryLow
        ? VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS
        : LOW_BOTTOM_FILM_PINNED_CORE_CELLS),
    bottomFilmTransitionCells:
      phase2Solver?.getBottomFilmTransitionCells() ??
      geometry?.transitionCells ??
      null,
  };
};

const updateRegressionCanonicalStatus = (): void => {
  const mismatches = phase3RegressionConfigMismatches(
    regressionRuntimeConfig(),
  );
  regressionCanonicalStatus.textContent =
    mismatches.length === 0
      ? "Canonical regression configuration: matched."
      : `Canonical regression configuration: NOT matched — ${mismatches
          .map(
            (mismatch) =>
              `${mismatch.key} (expected ${mismatch.expected}, got ${mismatch.actual})`,
          )
          .join("; ")}`;
  regressionCanonicalStatus.dataset.state =
    mismatches.length === 0 ? "healthy" : "error";
};

const readHumanVerification = (): Phase3HumanVerification => {
  if (!humanReviewMarked) return { ...DEFAULT_PHASE3_HUMAN_VERIFICATION };
  const phase =
    hvPhase.value === "" ? null : (hvPhase.value as SeparationMotionPhase);
  return {
    reviewed: true,
    reviewedAt: humanReviewMarkedAt,
    observedCoherentUpwardExcursion: hvExcursion.checked,
    observedNeckFormation: hvNeck.checked,
    observedCompleteSeparation: hvSeparation.checked,
    separationMotionPhase: phase,
    excessiveFragmentation: hvFragmentation.checked,
    abnormalWaxLoss: hvWaxLoss.checked,
    notes: hvNotes.value.trim() === "" ? null : hvNotes.value.trim(),
  };
};

hvMarkReviewed.addEventListener("click", () => {
  humanReviewMarked = true;
  humanReviewMarkedAt = new Date().toISOString();
  const review = readHumanVerification();
  hvStatus.textContent = `Reviewed ${review.reviewedAt ?? ""} — excursion ${
    review.observedCoherentUpwardExcursion ? "yes" : "no"
  }, neck ${review.observedNeckFormation ? "yes" : "no"}, separation ${
    review.observedCompleteSeparation ? "yes" : "no"
  }, phase ${review.separationMotionPhase ?? "unset"}.`;
  hvStatus.dataset.state = "reviewed";
});

const downloadRegressionReportHandler = (): void => {
  if (!phase2Solver) return;
  const runtimeConfig = regressionRuntimeConfig();
  const report = phase3RegressionRecorder.buildReport({
    provenance: regressionProvenance(),
    errors: {
      webGpuValidationErrors: 0,
      browserErrors: 0,
      deviceLost: false,
    },
    humanVerification: readHumanVerification(),
    fieldMemory: phase2Solver.getFieldMemory(),
  });
  if (!report) {
    regressionVerdict.textContent = "No diagnostics recorded yet.";
    return;
  }
  report.canonicalMatch = matchesCanonicalPhase3RegressionConfig(runtimeConfig);
  report.canonicalMismatches = phase3RegressionConfigMismatches(runtimeConfig);
  const blob = new Blob([encodePhase3RegressionReport(report)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `phase3-regression-report-${report.final.nonFiniteCellCount ?? "x"}-${Date.now()}.json`;
  anchor.click();
  URL.revokeObjectURL(url);
};

loadRegressionBaseline.addEventListener("change", async () => {
  const file = loadRegressionBaseline.files?.[0];
  if (!file) return;
  try {
    loadedRegressionBaseline = decodePhase3RegressionBaseline(
      await file.text(),
    );
    compareRegression.disabled = false;
    regressionVerdict.textContent = `Baseline loaded (${loadedRegressionBaseline.runCount} runs). Press “Compare current run”.`;
    regressionVerdict.dataset.state = "";
  } catch (error) {
    loadedRegressionBaseline = null;
    compareRegression.disabled = true;
    regressionVerdict.textContent = `Baseline load failed: ${error instanceof Error ? error.message : String(error)}`;
    regressionVerdict.dataset.state = "error";
  }
});

const renderRegressionCheck = (check: {
  key: string;
  status: string;
  observed: string;
  expected: string;
}): HTMLElement => {
  const row = document.createElement("div");
  row.className = `regression-check regression-check-${check.status.toLowerCase()}`;
  const term = document.createElement("dt");
  const detail = document.createElement("dd");
  term.textContent = check.key;
  detail.textContent = `${check.status}: observed ${check.observed}, expected ${check.expected}`;
  row.append(term, detail);
  return row;
};

compareRegression.addEventListener("click", () => {
  if (!phase2Solver || !loadedRegressionBaseline) return;
  const runtimeConfig = regressionRuntimeConfig();
  const report = phase3RegressionRecorder.buildReport({
    provenance: regressionProvenance(),
    errors: {
      webGpuValidationErrors: 0,
      browserErrors: 0,
      deviceLost: false,
    },
    humanVerification: readHumanVerification(),
    fieldMemory: phase2Solver.getFieldMemory(),
  });
  if (!report) {
    regressionVerdict.textContent = "No diagnostics recorded yet.";
    return;
  }
  report.canonicalMatch = matchesCanonicalPhase3RegressionConfig(runtimeConfig);
  report.canonicalMismatches = phase3RegressionConfigMismatches(runtimeConfig);
  const verdict = comparePhase3Regression({
    report,
    baseline: loadedRegressionBaseline,
  });
  regressionVerdict.textContent = verdict.comparable
    ? `Overall: ${verdict.overall}`
    : `Non-comparable: ${verdict.nonComparableReasons.join("; ")}`;
  regressionVerdict.dataset.state =
    verdict.overall === "Pass"
      ? "healthy"
      : verdict.overall === "Warning"
        ? "warning"
        : verdict.overall === "Fail"
          ? "error"
          : "";
  const sections: Array<[string, typeof verdict.numerical]> = [
    ["Numerical", verdict.numerical],
    ["Mass projection", verdict.massProjection],
    ["Events", verdict.events],
    ["Human", verdict.human],
    ["Performance", verdict.performance],
    ["Follow-up", verdict.followUp],
  ];
  regressionDetails.replaceChildren(
    ...sections.flatMap(([label, section]) => {
      const group = document.createElement("div");
      group.className = "regression-section";
      const title = document.createElement("dt");
      title.textContent = `${label}: ${section.status}`;
      group.append(title);
      for (const check of section.checks)
        group.append(renderRegressionCheck(check));
      return [group];
    }),
  );
});

downloadRegressionReport.addEventListener(
  "click",
  downloadRegressionReportHandler,
);

// Exposed for automated baseline capture (tools/phase3-regression-capture.mjs).
// The capture tool reads the same report JSON that the UI download button
// produces, so the manual and automated paths stay identical.
Object.assign(window, {
  phase3RegressionReportJson: (): string | null => {
    if (!phase2Solver) return null;
    const runtimeConfig = regressionRuntimeConfig();
    const report = phase3RegressionRecorder.buildReport({
      provenance: regressionProvenance(),
      errors: {
        webGpuValidationErrors: 0,
        browserErrors: 0,
        deviceLost: false,
      },
      fieldMemory: phase2Solver.getFieldMemory(),
    });
    if (!report) return null;
    report.canonicalMatch =
      matchesCanonicalPhase3RegressionConfig(runtimeConfig);
    report.canonicalMismatches =
      phase3RegressionConfigMismatches(runtimeConfig);
    return encodePhase3RegressionReport(report);
  },
});

const updatePhase3ThermalBoundary = (): void => {
  if (deviceFailureController.isFailed) return;
  const heaterCenterX = Number(heaterPosition.value);
  const heaterWidthValue = Number(heaterWidth.value);
  const heaterTemperatureValue = Number(heaterTemperature.value);
  const heaterResponseTimeValue = Number(heaterResponseTime.value);
  const sideTemperatureValue = Number(sideTemperature.value);
  const coolingResponseTimeValue = Number(coolingResponseTime.value);
  requiredElement<HTMLOutputElement>("heater-position-value").value =
    `${Math.round(heaterCenterX * 100)}%`;
  requiredElement<HTMLOutputElement>("heater-width-value").value =
    `${Math.round(heaterWidthValue * 100)}%`;
  requiredElement<HTMLOutputElement>("heater-temperature-value").value =
    heaterTemperatureValue.toFixed(2);
  requiredElement<HTMLOutputElement>("heater-response-time-value").value =
    heaterResponseTimeValue === 0
      ? "Fixed"
      : `${heaterResponseTimeValue.toFixed(0)} steps`;
  requiredElement<HTMLOutputElement>("side-temperature-value").value =
    sideTemperatureValue.toFixed(2);
  requiredElement<HTMLOutputElement>("cooling-response-time-value").value =
    coolingResponseTimeValue === 0
      ? "Fixed"
      : `${coolingResponseTimeValue.toFixed(0)} steps`;
  phase2Solver?.setThermalBoundary({
    heaterCenterX,
    heaterWidth: heaterWidthValue,
    heaterTemperature: heaterTemperatureValue,
    heaterResponseTime: heaterResponseTimeValue,
    sideTemperature: sideTemperatureValue,
    coolingResponseTime: coolingResponseTimeValue,
  });
  const thermalDiffusivityValue = Number(thermalDiffusivity.value);
  const waxThermalDiffusivityValue = Number(waxThermalDiffusivity.value);
  const buoyancyStrengthValue = Number(buoyancyStrength.value);
  const surfaceTensionValue = Number(surfaceTension.value);
  const carrierRelaxationTimeValue = Number(carrierRelaxationTime.value);
  const waxRelaxationTimeValue = Number(waxRelaxationTime.value);
  requiredElement<HTMLOutputElement>("thermal-diffusivity-value").value =
    thermalDiffusivityValue.toFixed(3);
  requiredElement<HTMLOutputElement>("wax-thermal-diffusivity-value").value =
    waxThermalDiffusivityValue.toFixed(3);
  requiredElement<HTMLOutputElement>("buoyancy-strength-value").value =
    buoyancyStrengthValue.toExponential(2);
  requiredElement<HTMLOutputElement>("surface-tension-value").value =
    surfaceTensionValue.toExponential(2);
  requiredElement<HTMLOutputElement>("carrier-relaxation-time-value").value =
    carrierRelaxationTimeValue.toFixed(2);
  requiredElement<HTMLOutputElement>("wax-relaxation-time-value").value =
    waxRelaxationTimeValue.toFixed(2);
  applyCycleParametersToSolver();
  const contactAngleDegrees = Number(bottomContactAngle.value);
  const wettingLabel =
    contactAngleDegrees < 90
      ? "Wax-wetting"
      : contactAngleDegrees > 90
        ? "Wax-non-wetting"
        : "Neutral";
  requiredElement<HTMLOutputElement>("bottom-contact-angle-value").value =
    `${contactAngleDegrees}° — ${wettingLabel}`;
  phase2Solver?.setBottomContactAngle(contactAngleDegrees);
  if (phase3Enabled) {
    renderRetimingPreview();
    renderVeryLowDerived();
  }
};

for (const control of [
  heaterPosition,
  heaterWidth,
  heaterTemperature,
  heaterResponseTime,
  sideTemperature,
  coolingResponseTime,
  thermalDiffusivity,
  waxThermalDiffusivity,
  buoyancyStrength,
  surfaceTension,
  bottomContactAngle,
  carrierRelaxationTime,
  waxRelaxationTime,
]) {
  control.addEventListener("input", updatePhase3ThermalBoundary);
}

parameterRetiming.addEventListener("change", () => {
  if (deviceFailureController.isFailed) return;
  const multiplier = selectedRetimingMultiplier();
  retimingAppliedStatus.textContent =
    multiplier === appliedRetimingMultiplier
      ? `Applied: ${multiplier}×${multiplier === 1 ? " baseline" : " experimental"}`
      : `Pending: ${multiplier}×. Apply resets simulation fields.`;
  renderRetimingPreview();
});

applyParameterRetiming.addEventListener("click", () => {
  if (!phase2Solver || deviceFailureController.isFailed) return;
  const multiplier = selectedRetimingMultiplier();
  phase2Solver.applyParameterRetimingAndReset(multiplier);
  phase3RegressionRecorder.reset();
  // Successful reinitialization clears any fatal-instability latch.
  fatalController.attemptReset(true);
  syncSimulationControls();
  appliedRetimingMultiplier = multiplier;
  updateTemperatureCflGuard();
  retimingAppliedStatus.textContent = `Applied: ${multiplier}×${multiplier === 1 ? " baseline" : " experimental"}`;
  retimingFailure.hidden = true;
  retimingFailure.textContent = "";
  resetValidationDisplay();
  status.textContent = `Applied ${multiplier}× experimental parameter retiming and reset state. Fixed timestep unchanged.`;
  renderRetimingPreview();
  updateRegressionCanonicalStatus();
});

pauseSimulation.addEventListener("click", () => {
  const decision = evaluateSimulationControls({
    paused: phase3Paused,
    fatalInstability: fatalController.isFatal,
    deviceFailure: deviceFailureController.isFailed,
    profile: diagnosticsProfile,
  });
  if (!decision.canTogglePause) {
    // Fatal instability or device failure: refuse resume at the handler level
    // too, so the DOM disabled state is never the only guard.
    if (!debugMode) applyProductStatus();
    return;
  }
  phase3Paused = !phase3Paused;
  phase2Solver?.setPaused(phase3Paused);
  syncSimulationControls();
  if (!debugMode) {
    applyProductStatus();
    return;
  }
  status.textContent = phase3Paused
    ? "Simulation paused. Rendering and diagnostics remain active."
    : "Running a fixed-timestep conservative Allen–Cahn phase pass.";
});

stepSimulation.addEventListener("click", () => {
  const decision = evaluateSimulationControls({
    paused: phase3Paused,
    fatalInstability: fatalController.isFatal,
    deviceFailure: deviceFailureController.isFailed,
    profile: diagnosticsProfile,
  });
  if (!decision.canSingleStep) return;
  phase2Solver?.stepOnce();
});

const applyPointerTemperatureTool = (event: PointerEvent): void => {
  if (
    !phase3Enabled ||
    pointerTool.value === "none" ||
    !phase2Solver ||
    deviceFailureController.isFailed
  )
    return;
  const bounds = canvas.getBoundingClientRect();
  const normalizedX = (event.clientX - bounds.left) / bounds.width;
  const normalizedY = (event.clientY - bounds.top) / bounds.height;
  const tool = pointerTool.value === "heat" ? "heat" : "cool";
  phase2Solver.applyTemperatureTool(normalizedX, normalizedY, tool);
  pointerToolStatus.textContent = `${tool === "heat" ? "Heated" : "Cooled"} locally at ${Math.round(normalizedX * 100)}%, ${Math.round(normalizedY * 100)}%.`;
};

const diagnosticRange = (
  minimum: number | null,
  maximum: number | null,
): [number, number] | null =>
  minimum === null || maximum === null ? null : [minimum, maximum];

const renderPhaseInstability = (report: PhaseFieldInstabilityReport): void => {
  const diagnostics = report.firstAbnormalDiagnostics;
  const lastHealthy = report.lastHealthyDiagnostics;
  const derivedParameters = report.gpuParameters;
  phase3Paused = true;
  if (!debugMode) {
    // Product: a non-finite auto-pause latches a fatal instability. Resume and
    // single-step are refused until a successful reset. The detailed
    // instability report is Validation-only.
    fatalController.reportNonFinite();
    syncSimulationControls();
    status.textContent =
      "Numerical instability detected. Reset required to resume.";
    status.dataset.state = "error";
    syncViewportDisplay("running");
    return;
  }
  // Validation keeps the investigation flow: resume is allowed, and the solver
  // re-arms non-finite detection on resume.
  syncSimulationControls();
  const phaseMassDrift =
    diagnostics.phaseMass === null || diagnostics.initialPhaseMass === 0
      ? null
      : (diagnostics.phaseMass - diagnostics.initialPhaseMass) /
        diagnostics.initialPhaseMass;
  retimingFailure.textContent = JSON.stringify(
    {
      reason: "GPU non-finite diagnostics triggered automatic pause",
      bottomWettingModel:
        phase2Solver?.getBottomWettingModel() ?? bottomWettingModel.value,
      retimingMultiplier: derivedParameters.multiplier,
      baseParameters: readRetimingBaseParameters(),
      // These float32 values come from the same resolver used to populate the
      // GPU uniform buffers, rather than from a separate report-only transform.
      derivedParameters,
      simulationStepAtFailure: diagnostics.simulationStep,
      lastHealthyDiagnosticSimulationStep: lastHealthy?.simulationStep ?? null,
      firstAbnormalDiagnosticSimulationStep: diagnostics.simulationStep,
      nonFiniteCount: diagnostics.nonFiniteCellCount,
      nonFiniteByField: diagnostics.nonFiniteByField,
      finiteSampleCount: diagnostics.finiteSampleCount,
      finiteSamplesByField: diagnostics.finiteSamplesByField,
      maximumSpeed: diagnostics.maximumSpeed,
      phaseRange: diagnosticRange(
        diagnostics.minimumPhase,
        diagnostics.maximumPhase,
      ),
      temperatureRange: diagnosticRange(
        diagnostics.minimumTemperature,
        diagnostics.maximumTemperature,
      ),
      lastHealthyMaximumSpeed: lastHealthy?.maximumSpeed ?? null,
      lastHealthyPhaseRange: lastHealthy
        ? diagnosticRange(lastHealthy.minimumPhase, lastHealthy.maximumPhase)
        : null,
      lastHealthyTemperatureRange: lastHealthy
        ? diagnosticRange(
            lastHealthy.minimumTemperature,
            lastHealthy.maximumTemperature,
          )
        : null,
      thermalCflDiagnosticsEnabled: diagnostics.thermalCfl.enabled,
      thermalCflTarget: diagnostics.thermalCfl.target,
      temperatureSubstepsMode:
        phase2Solver?.getTemperatureTransportSettings().substepsMode ?? null,
      temperatureTransportScheme: diagnostics.thermalCfl.scheme,
      effectiveTemperatureSubsteps: diagnostics.thermalCfl.effectiveSubsteps,
      temperatureSubstepDt: 1 / diagnostics.thermalCfl.effectiveSubsteps,
      maximumRawDiffusionCfl: diagnostics.thermalCfl.maximumRawDiffusionCfl,
      maximumRawAdvectionCfl: diagnostics.thermalCfl.maximumRawAdvectionCfl,
      maximumRawTotalCfl: diagnostics.thermalCfl.maximumRawTotalCfl,
      maximumEffectiveSubstepCfl:
        diagnostics.thermalCfl.maximumEffectiveSubstepCfl,
      cellsExceedingTargetBeforeSubsteps:
        diagnostics.thermalCfl.cellsExceedingTargetBeforeSubsteps,
      cellsExceedingTargetAfterSubsteps:
        diagnostics.thermalCfl.cellsExceedingTargetAfterSubsteps,
      observedRequiredSubsteps: diagnostics.thermalCfl.observedRequiredSubsteps,
      cflNonFiniteInputCount: diagnostics.thermalCfl.cflNonFiniteInputCount,
      cflIntervalTemperatureRange: diagnosticRange(
        diagnostics.thermalCfl.intervalMinimumTemperature,
        diagnostics.thermalCfl.intervalMaximumTemperature,
      ),
      cflNonFiniteTemperatureCellUpdates:
        diagnostics.thermalCfl.nonFiniteTemperatureCellUpdates,
      deprecatedLocalVelocityClamp: null,
      phaseMassDrift,
      displayFps: latestMetrics?.displayFps ?? null,
      submittedPhysicalStepsPerSecond:
        latestMetrics?.submittedStepsPerSecond ?? null,
      browserOrWebGpuErrors: [],
    },
    null,
    2,
  );
  retimingFailure.hidden = false;
  status.textContent =
    "Simulation automatically paused after GPU non-finite detection. Parameters remain visible; reset state to try another multiplier.";
};

canvas.addEventListener("pointerdown", (event) => {
  if (pointerTool.value === "none") return;
  canvas.setPointerCapture(event.pointerId);
  applyPointerTemperatureTool(event);
});
canvas.addEventListener("pointermove", (event) => {
  if (event.buttons !== 0) applyPointerTemperatureTool(event);
});
pointerTool.addEventListener("change", () => {
  canvas.style.cursor = pointerTool.value === "none" ? "default" : "crosshair";
});

let videoRecorder = new VideoRecorder(canvas, 60);
let recordElapsedTimer: number | null = null;
let recordDurationTimer: number | null = null;
let recordStopReason: "timer" | "cap" = "timer";
let stopPending = false;

const clearRecordElapsedTimer = (): void => {
  if (recordElapsedTimer !== null) {
    window.clearInterval(recordElapsedTimer);
    recordElapsedTimer = null;
  }
};

const clearRecordDurationTimer = (): void => {
  if (recordDurationTimer !== null) {
    window.clearTimeout(recordDurationTimer);
    recordDurationTimer = null;
  }
};

const resetRecordToggle = (): void => {
  recordToggle.textContent = "Record video";
  recordToggle.setAttribute("aria-pressed", "false");
};

/**
 * Detaches and hides the preview/download/discard/again outputs. The preview is
 * paused and unloaded before any caller revokes its Blob URL.
 */
const clearPreviewAndDownloadUi = (): void => {
  if (!recordPreview.paused) recordPreview.pause();
  recordPreview.removeAttribute("src");
  recordPreview.load();
  recordPreview.hidden = true;
  recordDownload.hidden = true;
  recordDownload.removeAttribute("href");
  recordDiscard.hidden = true;
  recordAgain.hidden = true;
};

const setRecordUiState = (state: "idle" | "recording" | "stopping"): void => {
  recordToggle.disabled = state === "stopping";
  recordFps.disabled = state !== "idle";
  recordDuration.disabled = state !== "idle";
  recordAgain.disabled = state === "stopping";
  recordDiscard.disabled = state === "stopping";
};

/**
 * Releases every recording resource: timers, preview/download DOM, recorder
 * chunks, stream tracks, and the preview Blob URL.
 */
const cleanupRecordingState = (): void => {
  clearRecordElapsedTimer();
  clearRecordDurationTimer();
  clearPreviewAndDownloadUi();
  videoRecorder.dispose();
};

const stopRecording = async (
  reason: "manual" | "timer" | "cap",
): Promise<void> => {
  if (stopPending) return;
  stopPending = true;
  setRecordUiState("stopping");
  clearRecordElapsedTimer();
  clearRecordDurationTimer();
  const recording = await videoRecorder.stop();
  stopPending = false;
  resetRecordToggle();
  if (recording) {
    const url = videoRecorder.createObjectUrl(recording.blob);
    recordPreview.src = url;
    recordPreview.hidden = false;
    recordDownload.href = url;
    recordDownload.download = `liquid-motion-${new Date()
      .toISOString()
      .replaceAll(":", "-")}.${recording.extension}`;
    recordDownload.hidden = false;
    recordDiscard.hidden = false;
    recordAgain.hidden = false;
    recordStatus.textContent =
      reason === "cap"
        ? `Reached the ${MANUAL_STOP_MAX_SECONDS} s safety limit. Ready to download ${recording.durationSeconds.toFixed(1)} s · ${recording.extension.toUpperCase()}`
        : `Ready to download ${recording.durationSeconds.toFixed(1)} s · ${recording.extension.toUpperCase()}`;
    recordStatus.dataset.state = "ready";
  } else {
    clearPreviewAndDownloadUi();
    recordStatus.textContent = "Recording stopped without video data.";
    recordStatus.dataset.state = "error";
  }
  setRecordUiState("idle");
};

const startRecording = (): void => {
  const format = videoRecorder.start();
  if (!format) {
    recordToggle.disabled = true;
    recordStatus.textContent = "Recording unsupported in this browser.";
    recordStatus.dataset.state = "error";
    return;
  }
  clearPreviewAndDownloadUi();
  recordToggle.textContent = "Stop recording";
  recordToggle.setAttribute("aria-pressed", "true");
  recordStatus.textContent = `Recording ${format.extension.toUpperCase()}`;
  recordStatus.dataset.state = "recording";
  recordElapsed.textContent = "0.0 s";
  setRecordUiState("recording");
  recordElapsedTimer = window.setInterval(() => {
    recordElapsed.textContent = `${videoRecorder.elapsedSeconds.toFixed(1)} s`;
  }, 200);
  const schedule = recordingStopSchedule(Number(recordDuration.value));
  recordStopReason = schedule.reason;
  clearRecordDurationTimer();
  recordDurationTimer = window.setTimeout(() => {
    void stopRecording(recordStopReason);
  }, schedule.seconds * 1000);
};

const toggleRecording = (): void => {
  if (videoRecorder.isRecording) {
    void stopRecording("manual");
    return;
  }
  cleanupRecordingState();
  resetRecordToggle();
  startRecording();
};

const discardRecording = (): void => {
  cleanupRecordingState();
  resetRecordToggle();
  setRecordUiState("idle");
  recordStatus.textContent = "Discarded.";
  recordStatus.dataset.state = "";
};

const recordAgainHandler = (): void => {
  cleanupRecordingState();
  resetRecordToggle();
  startRecording();
};

recordToggle.addEventListener("click", toggleRecording);
recordDiscard.addEventListener("click", discardRecording);
recordAgain.addEventListener("click", recordAgainHandler);
window.addEventListener("beforeunload", cleanupRecordingState);
window.addEventListener("beforeunload", clearViewportNoticeTimer);

recordFps.addEventListener("change", () => {
  if (videoRecorder.isRecording) return;
  cleanupRecordingState();
  videoRecorder = new VideoRecorder(canvas, Number(recordFps.value));
  recordStatus.textContent = "Ready";
  recordStatus.dataset.state = "";
});

if (!isVideoCaptureSupported(canvas)) {
  recordToggle.disabled = true;
  recordStatus.textContent = "Recording unsupported in this browser.";
  recordStatus.dataset.state = "error";
}

const callbacks = {
  onReady: renderInfo,
  onMetrics: renderMetrics,
  onDiagnostics: renderDiagnostics,
  onPhaseDiagnostics: renderPhaseDiagnostics,
  onPhaseInstability: renderPhaseInstability,
  onDeviceLost: (message: string) => {
    deviceFailureController.report("runtime-device-loss");
    reportRuntimeDeviceLoss(
      `The GPU device was lost. Reload to restart the simulation. ${message}`,
    );
    if (debugMode) {
      reportValidationHardFailure(
        "A GPU validation error or device loss was detected.",
      );
    }
  },
};

/** Assisted bottom-film pinned core cells for a tier. */
const tierPinnedCoreCells = (tier: Phase3QualityTier): number =>
  tier === "very-low"
    ? VERY_LOW_BOTTOM_FILM_PINNED_CORE_CELLS
    : LOW_BOTTOM_FILM_PINNED_CORE_CELLS;

/** Base Allen-Cahn mobility for a tier, before parameter retiming. */
const tierMobilityBase = (tier: Phase3QualityTier): number =>
  tier === "very-low"
    ? deriveVeryLowSimilarityParameters(readRetimingBaseParameters()).mobility
    : DEFAULT_PHASE_FIELD_MOBILITY;

/**
 * Recreates the solver for the selected quality tier and Very Low preset. A
 * grid or preset change never interpolates or carries the previous state to a
 * new resolution: the new solver starts from the flat Wax-layer reset.
 */
let tierChangeQueued = false;
/**
 * Disables every solver-mutating control while a quality-tier change is in
 * flight (when `phase2Solver` is temporarily null) or after a device failure
 * (when the solver's device is unusable). Visual, sharing, and read-only
 * controls stay available. "Reset parameters & state" reloads the page, so it
 * remains available as the recovery path during a device failure and is only
 * disabled during a tier change.
 */
const syncReinitControlsDisabled = (): void => {
  const stale = tierChangeRunning || deviceFailureController.isFailed;
  timeScale.disabled = stale;
  parameterRetiming.disabled = stale;
  temperatureCflGuard.disabled = stale;
  temperatureCflTarget.disabled = stale;
  temperatureSubsteps.disabled = stale;
  temperatureTransportScheme.disabled = stale;
  bottomWettingModel.disabled = stale;
  waxMassProjectionInterval.disabled = stale;
  seedInput.disabled = stale;
  rerollSeedButton.disabled = stale;
  initialPerturbationModeSelect.disabled = stale;
  initialPerturbationAmplitudeSelect.disabled = stale;
  applySeedResetButton.disabled = stale;
  applyParameterRetiming.disabled = stale;
  resetState.disabled = stale;
  pointerTool.disabled = stale;
  qualityTier.disabled = stale;
  veryLowPreset.disabled = stale;
  for (const control of [
    heaterPosition,
    heaterWidth,
    heaterTemperature,
    heaterResponseTime,
    sideTemperature,
    coolingResponseTime,
    thermalDiffusivity,
    waxThermalDiffusivity,
    buoyancyStrength,
    surfaceTension,
    bottomContactAngle,
    carrierRelaxationTime,
    waxRelaxationTime,
  ]) {
    control.disabled = stale;
  }
  // Recovery path: a full reload remains available unless a tier change is
  // mid-flight (reloading would race the in-progress recreation).
  resetSimulation.disabled = tierChangeRunning;
};
const applyTierChange = async (): Promise<void> => {
  if (deviceFailureController.isFailed) {
    // Recovery from a device failure is only via the "Reset parameters &
    // state" reload. Refuse the tier change and roll the selects back to the
    // running tier/preset so the UI does not show a rejected selection.
    qualityTier.value = currentQualityTier;
    if (currentVeryLowPreset !== null) {
      veryLowPreset.value = currentVeryLowPreset;
    }
    if (!debugMode) applyProductStatus();
    return;
  }
  if (tierChangeRunning) {
    tierChangeQueued = true;
    return;
  }
  tierChangeRunning = true;
  syncReinitControlsDisabled();
  try {
    do {
      tierChangeQueued = false;
      await performTierChange();
    } while (tierChangeQueued);
    // Start exactly once, after the final queued solver recreation. The shared
    // URL path never calls this function; it reflects the tier before creating
    // its solver and starts that solver itself.
    phase2Solver?.start();
  } finally {
    tierChangeRunning = false;
    syncReinitControlsDisabled();
  }
};

const performTierChange = async (): Promise<void> => {
  if (!phase3Enabled) return;
  const tier = qualityTier.value;
  validatePhase3QualityTier(tier);
  const preset =
    tier === "very-low" ? (veryLowPreset.value as VeryLowPreset) : null;
  if (tier === "very-low") validateVeryLowPreset(preset);

  currentQualityTier = tier;
  currentVeryLowPreset = preset;

  const grid = PHASE3_QUALITY_TIER_GRIDS[tier];
  phaseFieldGrid.width = grid.width;
  phaseFieldGrid.height = grid.height;
  runtime.width = grid.width;
  runtime.height = grid.height;
  liquidMotionInitialization = {
    ...liquidMotionInitialization,
    diffuseInterfaceWidthFraction:
      tier === "very-low" && preset
        ? veryLowPresetGeometry(preset).interfaceWidthFraction
        : lowBaseInterfaceWidthFraction,
  };
  requiredElement("stage").style.setProperty(
    "--simulation-aspect-ratio",
    `${grid.width} / ${grid.height}`,
  );

  const pinnedCoreCells = tierPinnedCoreCells(tier);
  const mobilityBase = tierMobilityBase(tier);

  const previousSolver = phase2Solver;
  const wasPaused = phase3Paused;
  phase2Solver = null;
  previousSolver?.destroy();
  phase3RegressionRecorder.reset();
  phase3Paused = false;

  try {
    phase2Solver = await PhaseFieldSolver.create(
      canvas,
      callbacks,
      phaseFieldScenario,
      phaseFieldGrid,
      liquidMotionInitialization,
      requestedDistributionPrecision,
      {
        bottomFilmPinnedCoreCells: pinnedCoreCells,
        mobilityBase,
        diagnosticsProfile,
        interactiveGpuBudgetMilliseconds: governorBudgetMilliseconds,
        computeInitialChecksums: import.meta.env.DEV,
        seededThermal: {
          mode: initialPerturbationMode,
          amplitude: initialPerturbationAmplitude,
          seed: currentSeed,
        },
      },
    );
    // A fresh device was acquired successfully: clear any prior hard failure.
    deviceFailureController.attemptRecovery(true);
    fatalController.attemptRecreate(true);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    deviceFailureController.report("recreation-failure");
    reportRecreationFailure(
      `The WebGPU workload could not restart: ${message}`,
    );
    if (debugMode) {
      reportValidationHardFailure(
        "A GPU validation error or device loss was detected.",
      );
    }
    return;
  }

  updateBottomWettingModel(false);
  updatePhase3ThermalBoundary();
  updateTemperatureCflGuard();
  phase2Solver.applyParameterRetimingAndReset(appliedRetimingMultiplier);
  applyTimeScale();
  phase2Solver.setPaused(wasPaused);
  phase3Paused = wasPaused;
  syncSimulationControls();

  renderInitializationSummary();
  renderVeryLowDerived();
  updateRegressionCanonicalStatus();
  renderProjectionStaticSummary();

  status.textContent =
    tier === "very-low"
      ? `Switched to Very Low 128×256 (${veryLowPresetLabel(preset ?? "playable-preview")}). GPU resources and simulation state were reinitialized from the flat Wax layer; no state was interpolated across resolutions. Very Low derived coefficients applied (r=${VERY_LOW_SPATIAL_RATIO}); retiming ${appliedRetimingMultiplier}× applies on top.`
      : `Switched back to Low 256×512 canonical. GPU resources and simulation state were reinitialized from the flat Wax layer; Low base parameters restored.`;
  resetValidationDisplay();
};

qualityTier.addEventListener("change", () => {
  void applyTierChange();
});
veryLowPreset.addEventListener("change", () => {
  if (currentQualityTier === "very-low") void applyTierChange();
});

const parseGovernorBudget = (
  value: string,
): { milliseconds: number | null; label: string } => {
  if (value === "max") {
    return { milliseconds: null, label: "Maximum throughput" };
  }
  const milliseconds = Number(value);
  if (![5, 10, 15, 30, 50].includes(milliseconds)) {
    throw new Error("Unsupported governor budget selection.");
  }
  return { milliseconds, label: `${milliseconds} ms` };
};

/**
 * Applies the Validation-only execution-pacing budget. Pacing only; it never
 * changes the fixed timestep, recipe physics, retiming, or quality tier.
 */
const applyGovernorBudget = (announce = true): void => {
  const { milliseconds, label } = parseGovernorBudget(governorBudget.value);
  governorBudgetMilliseconds = milliseconds;
  phase2Solver?.setInteractiveGpuBudgetMilliseconds(milliseconds);
  governorBudgetWarning.hidden = milliseconds !== null;
  if (announce && debugMode) {
    setStatus(
      milliseconds === null
        ? "Execution pacing set to Maximum throughput. UI and presentation responsiveness can fall."
        : `GPU responsiveness budget set to ${label}. Physics, timestep, retiming, and recipe are unchanged.`,
    );
  }
};

governorBudget.addEventListener("change", () => {
  applyGovernorBudget(true);
});

// ---------------------------------------------------------------------------
// Phase 4: visual settings, sharing, seed, screenshot.
// ---------------------------------------------------------------------------

/**
 * Reflects a decoded shared recipe's tier, preset, grid, precision, initial
 * condition, and seed into CPU-side runtime state and the matching UI inputs,
 * before any solver is created. This is the only path that may choose a
 * non-default quality tier at startup; it never creates or destroys a solver.
 */
const reflectSharedRecipeInitialState = (recipe: ShareRecipe): void => {
  const tier = recipe.setup.qualityTier;
  const preset = recipe.setup.veryLowPreset;
  validatePhase3QualityTier(tier);
  if (tier === "very-low") validateVeryLowPreset(preset);
  currentQualityTier = tier;
  currentVeryLowPreset = preset;
  qualityTier.value = tier;
  if (preset) veryLowPreset.value = preset;

  const grid = PHASE3_QUALITY_TIER_GRIDS[tier];
  phaseFieldGrid.width = grid.width;
  phaseFieldGrid.height = grid.height;
  runtime.width = grid.width;
  runtime.height = grid.height;
  liquidMotionInitialization = {
    ...liquidMotionInitialization,
    diffuseInterfaceWidthFraction:
      tier === "very-low" && preset
        ? veryLowPresetGeometry(preset).interfaceWidthFraction
        : lowBaseInterfaceWidthFraction,
    waxLayerHeightFraction: recipe.setup.physical.waxLayerHeightFraction,
    initialTemperature: recipe.setup.physical.initialTemperature,
  };
  currentSeed = recipe.setup.seed;
  seedInput.value = String(recipe.setup.seed);
  initialPerturbationMode = recipe.setup.initialPerturbationMode;
  initialPerturbationAmplitude = recipe.setup.initialPerturbationAmplitude;
  initialPerturbationModeSelect.value = initialPerturbationMode;
  initialPerturbationAmplitudeSelect.value = String(
    initialPerturbationAmplitude,
  );
  updateInitialAsymmetryStatus();
  requiredElement("stage").style.setProperty(
    "--simulation-aspect-ratio",
    `${grid.width} / ${grid.height}`,
  );
};

const applySetupToSolver = (recipe: ShareRecipe): void => {
  const setup = recipe.setup;
  currentSeed = setup.seed;
  seedInput.value = String(setup.seed);
  initialPerturbationMode = setup.initialPerturbationMode;
  initialPerturbationAmplitude = setup.initialPerturbationAmplitude;
  initialPerturbationModeSelect.value = initialPerturbationMode;
  initialPerturbationAmplitudeSelect.value = String(
    initialPerturbationAmplitude,
  );
  updateInitialAsymmetryStatus();
  phase2Solver?.setSeededThermal({
    mode: initialPerturbationMode,
    amplitude: initialPerturbationAmplitude,
    seed: currentSeed,
  });

  heaterPosition.value = String(setup.physical.heaterCenterX);
  heaterWidth.value = String(setup.physical.heaterWidth);
  heaterTemperature.value = String(setup.physical.heaterTemperature);
  sideTemperature.value = String(setup.physical.sideTemperature);
  heaterResponseTime.value = String(setup.physical.heaterResponseTime);
  coolingResponseTime.value = String(setup.physical.coolingResponseTime);
  thermalDiffusivity.value = String(setup.physical.carrierThermalDiffusivity);
  waxThermalDiffusivity.value = String(setup.physical.waxThermalDiffusivity);
  buoyancyStrength.value = String(setup.physical.buoyancyStrength);
  surfaceTension.value = String(setup.physical.surfaceTension);
  bottomContactAngle.value = String(setup.physical.bottomContactAngleDegrees);
  carrierRelaxationTime.value = String(setup.physical.carrierRelaxationTime);
  waxRelaxationTime.value = String(setup.physical.waxRelaxationTime);
  liquidMotionInitialization = {
    ...liquidMotionInitialization,
    waxLayerHeightFraction: setup.physical.waxLayerHeightFraction,
    initialTemperature: setup.physical.initialTemperature,
  };

  timeScale.value = String(setup.numerical.timeScale);
  parameterRetiming.value = String(setup.numerical.retimingMultiplier);
  temperatureTransportScheme.value = setup.numerical.temperatureTransportScheme;
  distributionPrecision.value = setup.numerical.distributionPrecision;
  bottomWettingModel.value = setup.numerical.bottomWettingModel;
  waxMassProjectionInterval.value = setup.numerical.waxMassProjectionInterval;
  temperatureCflGuard.value = setup.numerical.thermalCflDiagnosticsEnabled
    ? "on"
    : "off";
  temperatureSubsteps.value =
    setup.numerical.temperatureSubstepsMode === "auto"
      ? "auto"
      : String(setup.numerical.manualTemperatureSubsteps);
  temperatureCflTarget.value = String(setup.numerical.thermalCflTarget);

  updatePhase3ThermalBoundary();
  updateBottomWettingModel(false);
  updateTemperatureCflGuard();
  applyTimeScale();
  if (setup.numerical.retimingMultiplier !== appliedRetimingMultiplier) {
    phase2Solver?.applyParameterRetimingAndReset(
      setup.numerical.retimingMultiplier,
    );
    appliedRetimingMultiplier = setup.numerical.retimingMultiplier;
    phase3RegressionRecorder.reset();
  }
  renderInitializationSummary();
  renderRetimingPreview();
  renderVeryLowDerived();
  updateRegressionCanonicalStatus();
  applyVisualSettings(recipe.visual);
};

const applySharedRecipe = (recipe: ShareRecipe): void => {
  if (!phase3Enabled) return;
  applySetupToSolver(recipe);
  status.textContent =
    "Replaying a shared setup — the recipe and initial state are reproduced; the exact future trajectory is not guaranteed.";
};

if (phase3Enabled) {
  visualControls.hidden = false;
  sharingControls.hidden = false;
}

const fallbackCopy = (text: string): void => {
  const promptValue = window.prompt("Copy this link (Ctrl/Cmd+C):", text);
  if (promptValue !== null) {
    // Reset any prior error state so the neutral manual-copy notice is not
    // shown in the error color.
    reportShareStatus("Link shown in a prompt for manual copy.");
  }
};

const reportShareStatus = (message: string, state = ""): void => {
  shareStatus.textContent = message;
  shareStatus.dataset.state = state;
};

/** The URL most recently encoded into the QR dialog (null when none/failed). */
let lastShareQrUrl: string | null = null;

/**
 * Dev-only override: when true, the next QR dialog open takes the
 * capacity-error branch so the dialog's failure display can be verified.
 * Always false in production; consumed once by `showQrDialog`.
 */
let forceQrCapacityError = false;

// --- Share menu state -------------------------------------------------------

let shareMenuOpen = false;

const visibleShareMenuItems = (): HTMLButtonElement[] =>
  Array.from(
    shareMenuList.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ).filter((item) => !item.hidden);

const setShareMenuOpen = (open: boolean): void => {
  shareMenuOpen = open;
  shareMenuButton.setAttribute("aria-expanded", String(open));
  shareMenuList.hidden = !open;
};

const openShareMenu = (): void => {
  if (shareMenuOpen) return;
  setShareMenuOpen(true);
};

const closeShareMenu = (focusButton = true): void => {
  if (!shareMenuOpen) return;
  setShareMenuOpen(false);
  if (focusButton) shareMenuButton.focus();
};

const focusShareMenuItem = (index: number): void => {
  const items = visibleShareMenuItems();
  if (items.length === 0) return;
  const clamped = ((index % items.length) + items.length) % items.length;
  items[clamped]?.focus();
};

shareMenuButton.addEventListener("click", () => {
  if (shareMenuOpen) closeShareMenu();
  else openShareMenu();
});

shareMenuButton.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    openShareMenu();
    focusShareMenuItem(event.key === "ArrowDown" ? 0 : -1);
  }
});

shareMenuList.addEventListener("keydown", (event) => {
  const items = visibleShareMenuItems();
  const currentIndex = items.findIndex(
    (item) => item === document.activeElement,
  );
  switch (event.key) {
    case "ArrowDown":
      event.preventDefault();
      focusShareMenuItem(currentIndex + 1);
      break;
    case "ArrowUp":
      event.preventDefault();
      focusShareMenuItem(currentIndex - 1);
      break;
    case "Home":
      event.preventDefault();
      focusShareMenuItem(0);
      break;
    case "End":
      event.preventDefault();
      focusShareMenuItem(items.length - 1);
      break;
    case "Escape":
      event.preventDefault();
      closeShareMenu();
      break;
    case "Tab":
      // Let focus move naturally; the menu simply closes.
      closeShareMenu(false);
      break;
    default:
      break;
  }
});

document.addEventListener("pointerdown", (event) => {
  if (!shareMenuOpen) return;
  const target = event.target;
  if (target instanceof Node && !shareMenuRoot.contains(target)) {
    closeShareMenu(false);
  }
});

// --- Share actions ----------------------------------------------------------

const copyCanonicalLink = async (): Promise<void> => {
  const result = buildCanonicalShareUrl();
  if (!result.ok) {
    reportShareStatus(`Share failed: ${result.message}`, "error");
    shareMenuButton.focus();
    return;
  }
  const failure = await copyTextToClipboard(result.url);
  if (failure === null) {
    reportShareStatus("Link copied to the clipboard.", "healthy");
  } else {
    reportShareStatus(`Copy failed: ${failure.message}`, "error");
    fallbackCopy(result.url);
  }
  shareMenuButton.focus();
};

shareCopyLinkButton.addEventListener("click", () => {
  closeShareMenu(false);
  void copyCanonicalLink();
});

const showQrDialog = (): void => {
  const result = buildCanonicalShareUrl();
  if (result.ok) {
    try {
      if (forceQrCapacityError) {
        throw new QrCapacityError();
      }
      shareQrContainer.innerHTML = createQrSvg(result.url);
      shareQrNote.textContent =
        "Scan with another device to open the same recipe and appearance.";
      shareQrNote.dataset.state = "";
      lastShareQrUrl = result.url;
    } catch (error) {
      shareQrContainer.textContent = "";
      if (error instanceof QrCapacityError) {
        shareQrNote.textContent =
          "This link is too long to encode as a QR code. You can still copy the link.";
      } else {
        shareQrNote.textContent =
          "The QR code could not be generated. You can still copy the link.";
      }
      shareQrNote.dataset.state = "error";
      lastShareQrUrl = null;
    } finally {
      forceQrCapacityError = false;
    }
  } else {
    shareQrContainer.textContent = "";
    shareQrNote.textContent = `The share link could not be generated: ${result.message}`;
    shareQrNote.dataset.state = "error";
    lastShareQrUrl = null;
    reportShareStatus(`Share failed: ${result.message}`, "error");
  }
  shareQrLoopbackNote.hidden = !isLoopbackHostname(location.hostname);
  // Focus the Share button before showModal() so the dialog's native focus
  // restoration returns here when it closes.
  shareMenuButton.focus();
  shareQrDialog.showModal();
};

shareShowQrButton.addEventListener("click", () => {
  closeShareMenu(false);
  showQrDialog();
});

shareQrDialog.addEventListener("close", () => {
  shareMenuButton.focus();
});

shareQrCloseButton.addEventListener("click", () => {
  shareQrDialog.close();
});

shareQrCopyButton.addEventListener("click", () => {
  // Copy link always uses the canonical URL, even after a QR overflow.
  shareQrDialog.close();
  void copyCanonicalLink();
});

const shareViaWebShare = (): void => {
  if (typeof navigator.share !== "function") return;
  const result = buildCanonicalShareUrl();
  if (!result.ok) {
    reportShareStatus(`Share failed: ${result.message}`, "error");
    shareMenuButton.focus();
    return;
  }
  let sharePromise: Promise<void>;
  try {
    // Build the payload synchronously and call navigator.share() within the
    // originating user gesture, so the share-sheet activation is not lost.
    // navigator.share() can also throw synchronously (e.g. invalid URL).
    sharePromise = navigator.share({
      title: "Liquid Motion Sandbox",
      text: "Replay this thermal multiphase setup:",
      url: result.url,
    });
  } catch (error) {
    reportShareStatus(
      `Sharing failed: ${
        error instanceof Error ? error.message : String(error)
      }. Use Copy link instead.`,
      "error",
    );
    shareMenuButton.focus();
    return;
  }
  void sharePromise
    .then(() => {
      reportShareStatus("Shared.", "healthy");
    })
    .catch((error: unknown) => {
      if (error instanceof DOMException && error.name === "AbortError") {
        // The user dismissed the share sheet; this is not an error.
        return;
      }
      reportShareStatus(
        `Sharing failed: ${
          error instanceof Error ? error.message : String(error)
        }. Use Copy link instead.`,
        "error",
      );
    })
    .finally(() => {
      shareMenuButton.focus();
    });
};

shareWebShareButton.addEventListener("click", () => {
  closeShareMenu(false);
  shareViaWebShare();
});

// Hide the Share… item entirely where the Web Share API is unavailable.
if (typeof navigator.share !== "function") {
  shareWebShareButton.hidden = true;
}

copySetupParameters.addEventListener("click", async () => {
  try {
    const payload = encodeSetupParameters(readCurrentShareRecipe());
    const failure = await copyTextToClipboard(payload);
    if (failure === null) {
      reportShareStatus(
        "Setup parameters copied (appearance excluded).",
        "healthy",
      );
    } else {
      reportShareStatus(`Copy failed: ${failure.message}`, "error");
      fallbackCopy(payload);
    }
  } catch (error) {
    reportShareStatus(
      `Copy failed: ${error instanceof Error ? error.message : String(error)}`,
      "error",
    );
  }
});

saveScreenshot.addEventListener("click", () => {
  canvas.toBlob((blob) => {
    if (!blob) {
      reportShareStatus(
        "Screenshot failed: the canvas could not be read.",
        "error",
      );
      return;
    }
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `liquid-motion-${new Date()
      .toISOString()
      .replaceAll(":", "-")}.png`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    reportShareStatus("Screenshot saved as PNG (canvas only).", "healthy");
  }, "image/png");
});

const readPendingPerturbation = (): {
  mode: InitialPerturbationMode;
  amplitude: PerturbationAmplitude;
} => {
  const mode = initialPerturbationModeSelect.value;
  if (mode !== "off" && mode !== "seeded-thermal") {
    throw new Error("Unsupported initial asymmetry mode.");
  }
  const amplitude = Number(initialPerturbationAmplitudeSelect.value);
  if (
    !PERTURBATION_AMPLITUDE_CHOICES.includes(amplitude as PerturbationAmplitude)
  ) {
    throw new Error("Unsupported initial perturbation amplitude.");
  }
  validatePerturbationAmplitude(
    amplitude,
    liquidMotionInitialization.initialTemperature,
  );
  return {
    mode,
    amplitude: amplitude as PerturbationAmplitude,
  };
};

const updateInitialAsymmetryStatus = (): void => {
  initialAsymmetryStatus.textContent =
    initialPerturbationModeSelect.value === "off"
      ? "Off: changing the seed does not affect the initial field."
      : "Seeded thermal: the seed determines a small initial temperature asymmetry. Wax geometry is unchanged.";
};

const SEED_RANGE_ERROR = "Seed must be an integer from 0 to 4294967295.";

const showSeedInputError = (): void => {
  seedInputStatus.textContent = SEED_RANGE_ERROR;
  seedInputStatus.dataset.state = "error";
  seedInput.setAttribute("aria-invalid", "true");
};

const clearSeedInputError = (): void => {
  seedInputStatus.textContent = "";
  seedInputStatus.dataset.state = "";
  seedInput.removeAttribute("aria-invalid");
};

/**
 * Commits the pending seed/mode/amplitude and performs a complete state reset.
 * The seed argument is already validated to be a uint32. Refused (at the
 * handler level, not just via `disabled`) while a device failure or in-flight
 * tier change blocks reinitialization.
 */
const commitSeededThermalAndReset = (seed: number): void => {
  if (deviceFailureController.isFailed || tierChangeRunning) return;
  const pending = readPendingPerturbation();
  currentSeed = seed;
  seedInput.value = String(seed);
  clearSeedInputError();
  initialPerturbationMode = pending.mode;
  initialPerturbationAmplitude = pending.amplitude;
  updateInitialAsymmetryStatus();
  const solver = phase2Solver;
  solver?.setSeededThermal({
    mode: pending.mode,
    amplitude: pending.amplitude,
    seed,
  });
  if (solver) {
    solver.resetState();
    phase3RegressionRecorder.reset();
    // Successful reinitialization clears any fatal-instability latch.
    fatalController.attemptReset(true);
    syncSimulationControls();
    resetValidationDisplay();
  }
  updateRegressionCanonicalStatus();
  status.textContent = "Initial condition applied and simulation state reset.";
  status.dataset.state = "";
  syncViewportDisplay(phase3Paused ? "paused" : "running");
};

rerollSeedButton.addEventListener("click", () => {
  if (deviceFailureController.isFailed || tierChangeRunning) return;
  const values = new Uint32Array(1);
  crypto.getRandomValues(values);
  const seed = values[0] ?? 1;
  commitSeededThermalAndReset(seed);
  reportShareStatus(`New seed ${currentSeed} applied.`, "healthy");
});

applySeedResetButton.addEventListener("click", () => {
  if (deviceFailureController.isFailed || tierChangeRunning) return;
  const parsed = strictUint32SeedFrom(seedInput.value);
  if (parsed === null) {
    // Reject without mutating the committed state or the running simulation.
    showSeedInputError();
    return;
  }
  commitSeededThermalAndReset(parsed);
  reportShareStatus(`Seed ${currentSeed} applied.`, "healthy");
});

initialPerturbationModeSelect.addEventListener("change", () => {
  // Pending only: never mutates a running field.
  updateInitialAsymmetryStatus();
});

seedInput.addEventListener("change", () => {
  // Pending only: validate the displayed seed without committing it.
  const parsed = strictUint32SeedFrom(seedInput.value);
  if (parsed === null) {
    showSeedInputError();
  } else {
    clearSeedInputError();
    seedInput.value = String(parsed);
  }
});

paletteSelect.addEventListener("change", () => {
  const id = paletteSelect.value as "classic" | "neon" | "monochrome";
  applyVisualSettings(palettePreset(id).settings);
});
for (const [input, output] of [
  [contourOpacity, "contour-opacity-value"],
  [contourWidth, "contour-width-value"],
  [visualEdge, "visual-edge-value"],
] as const) {
  input.addEventListener("input", () => {
    requiredElement<HTMLOutputElement>(output).value = Number(
      input.value,
    ).toFixed(2);
    applyVisualSettings(readVisualSettings());
  });
}
for (const input of [carrierColor, waxColor, interfaceColor]) {
  input.addEventListener("input", () => {
    paletteSelect.value = "classic";
    applyVisualSettings(readVisualSettings());
  });
}

const start = async (): Promise<void> => {
  // Dev-only startup delay: lets a browser test observe the synchronous
  // Product viewport state (stage label and status hidden) before the solver
  // is created and `renderInfo` runs. Compiled out of production builds.
  if (import.meta.env.DEV) {
    const delayMilliseconds = Number(
      searchParameters.get("startupDelayMs") ?? "0",
    );
    if (Number.isFinite(delayMilliseconds) && delayMilliseconds > 0) {
      await new Promise((resolve) => setTimeout(resolve, delayMilliseconds));
    }
  }
  if (!("gpu" in navigator)) {
    reportStartupFailure(
      "WebGPU is not exposed by this browser. Try a current desktop version of Chrome or Edge with compatible graphics hardware.",
      "unsupported",
    );
    return;
  }
  try {
    if (phase2Enabled) {
      // A decoded shared recipe selects the quality tier, grid, precision, and
      // initial condition before any solver exists, so the solver is created
      // exactly once with the recipe's final state — never a default-tier
      // solver that is later discarded and recreated.
      if (phase3Enabled && sharedRecipe) {
        reflectSharedRecipeInitialState(sharedRecipe);
      }
      phase2Solver = await PhaseFieldSolver.create(
        canvas,
        callbacks,
        phaseFieldScenario,
        phaseFieldGrid,
        liquidMotionInitialization,
        requestedDistributionPrecision,
        {
          bottomFilmPinnedCoreCells: tierPinnedCoreCells(currentQualityTier),
          mobilityBase: tierMobilityBase(currentQualityTier),
          diagnosticsProfile,
          interactiveGpuBudgetMilliseconds: governorBudgetMilliseconds,
          computeInitialChecksums: import.meta.env.DEV,
          seededThermal: {
            mode: initialPerturbationMode,
            amplitude: initialPerturbationAmplitude,
            seed: currentSeed,
          },
        },
      );
      deviceFailureController.attemptRecovery(true);
      fatalController.attemptRecreate(true);
      if (phase3Enabled) {
        updateBottomWettingModel(false);
        updatePhase3ThermalBoundary();
        updateTemperatureCflGuard();
        updateRegressionCanonicalStatus();
        renderVeryLowDerived();
        applyTimeScale();
        applyVisualSettings(currentVisualSettings);
      }
      if (phase3Enabled && searchParameters.get("paused") === "1") {
        phase3Paused = true;
        phase2Solver.setPaused(true);
        syncSimulationControls();
        status.textContent =
          "Simulation paused at the initial state. Rendering and diagnostics remain active.";
      }
      if (phase3Enabled && sharedRecipe) {
        applySharedRecipe(sharedRecipe);
      } else if (phase3Enabled && sharedRecipeFromUrl instanceof Error) {
        reportShareStatus(
          `Shared recipe could not be loaded: ${sharedRecipeFromUrl.message}`,
          "error",
        );
      }
      phase2Solver.start();
    } else if (phase1Enabled) {
      phase1Solver = await SinglePhaseThermalSolver.create(
        canvas,
        callbacks,
        singlePhaseScenario,
      );
      phase1Solver.start();
    } else {
      phase0Probe = await WebGpuProbe.create(canvas, callbacks);
      phase0Probe.start();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (debugMode) {
      reportValidationHardFailure(
        "A GPU validation error or device loss was detected.",
      );
    }
    reportStartupFailure(`The WebGPU workload could not start: ${message}`);
  }
};

void start();

// ---------------------------------------------------------------------------
// Development-only test hooks for the Playwright browser tests
// (tools/playwright-fatal-instability.mjs). They let a test inject the
// fatal-instability state without triggering real non-finite GPU output, and
// read the current control/solver state. The block is compiled out of
// production builds (`import.meta.env.DEV` is statically false).
// ---------------------------------------------------------------------------
if (import.meta.env.DEV) {
  const testHooks = {
    injectFatalInstability(): void {
      fatalController.reportNonFinite();
      phase3Paused = true;
      phase2Solver?.setPaused(true);
      syncSimulationControls();
      status.textContent =
        "Numerical instability detected. Reset required to resume.";
      status.dataset.state = "error";
      syncViewportDisplay("running");
    },
    getState(): {
      fatalInstability: boolean;
      paused: boolean;
      simulationStep: number;
    } {
      return {
        fatalInstability: fatalController.isFatal,
        paused: phase3Paused,
        simulationStep:
          phase2Solver?.getSubmissionGovernorInfo().simulationStep ?? -1,
      };
    },
    /** Re-encodes the current state as a full Share payload (test only). */
    getSharePayload(): string {
      return encodeShareRecipe(readCurrentShareRecipe());
    },
    /** The single canonical full-Share URL for the current state (test only). */
    getCanonicalShareUrl(): string {
      return currentCanonicalShareUrl();
    },
    /** The URL most recently encoded into the QR dialog (test only). */
    getShareQrUrl(): string | null {
      return lastShareQrUrl;
    },
    /** Forces the next QR dialog open to take the capacity-error branch. */
    injectQrCapacityError(): void {
      forceQrCapacityError = true;
    },
    /** The CFL setting as it would be re-encoded into a Share payload. */
    getEncodedCflDiagnosticsEnabled(): boolean {
      return readCurrentShareRecipe().setup.numerical
        .thermalCflDiagnosticsEnabled;
    },
    /** Injects a runtime device loss without losing the real device. */
    injectRuntimeDeviceLoss(message: string): void {
      deviceFailureController.report("runtime-device-loss");
      reportRuntimeDeviceLoss(message);
    },
    /** Injects a failed solver recreation without destroying the device. */
    injectRecreationFailure(message: string): void {
      deviceFailureController.report("recreation-failure");
      reportRecreationFailure(message);
    },
    getDeviceFailure(): boolean {
      return deviceFailureController.isFailed;
    },
    /** Live submission-governor snapshot (budget, batch, in-flight). */
    getGovernorInfo(): ReturnType<
      PhaseFieldSolver["getSubmissionGovernorInfo"]
    > | null {
      return phase2Solver?.getSubmissionGovernorInfo() ?? null;
    },
    /** FNV-1a fingerprint of the initial temperature field (test only). */
    getInitialTemperatureChecksum(): number | null {
      return phase2Solver?.getInitialTemperatureChecksum() ?? null;
    },
    /** FNV-1a fingerprint of the initial phase field (test only). */
    getInitialPhaseChecksum(): number | null {
      return phase2Solver?.getInitialPhaseChecksum() ?? null;
    },
    /** Committed seeded-thermal config (mode/amplitude/seed). */
    getSeededThermalConfig(): {
      mode: "off" | "seeded-thermal";
      amplitude: number;
      seed: number;
    } {
      return {
        mode: initialPerturbationMode,
        amplitude: initialPerturbationAmplitude,
        seed: currentSeed,
      };
    },
    /** Solver's committed bottom contact angle in degrees (test only). */
    getBottomContactAngle(): number | null {
      return phase2Solver?.getBottomContactAngle() ?? null;
    },
    /** Solver's committed carrier/Wax relaxation times (test only). */
    getCommittedCycleParameters(): {
      carrierRelaxationTime: number;
      waxRelaxationTime: number;
    } | null {
      const parameters = phase2Solver?.getCycleParameters();
      return parameters
        ? {
            carrierRelaxationTime: parameters.carrierRelaxationTime,
            waxRelaxationTime: parameters.waxRelaxationTime,
          }
        : null;
    },
    /**
     * Synthesizes a sustained performance shortfall so the requested-vs-
     * achieved message can be verified without a genuinely slow adapter.
     */
    injectPerformanceShortfall(): void {
      if (!phase3Enabled) return;
      renderMetrics({
        displayFps: latestMetrics?.displayFps ?? 0,
        submittedStepsPerSecond: 660,
        submittedDispatchesPerSecond:
          latestMetrics?.submittedDispatchesPerSecond ?? 0,
        gpuStepMilliseconds: latestMetrics?.gpuStepMilliseconds ?? null,
        gpuCapacityStepsPerSecond:
          latestMetrics?.gpuCapacityStepsPerSecond ?? null,
        timeScale: 64,
        targetPhysicalStepsPerSecond: 3840,
        requestedSpeedSustained: false,
      });
    },
  };
  (
    window as unknown as {
      __liquidMotionTest?: typeof testHooks;
    }
  ).__liquidMotionTest = testHooks;
}
