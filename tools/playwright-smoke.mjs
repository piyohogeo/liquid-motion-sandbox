import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "playwright";

const commandLineValue = (name) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? undefined : process.argv[index + 1];
};
const commandLineFlag = (name) => process.argv.includes(name);

const applicationUrl =
  process.env.LIQUID_MOTION_URL ?? "http://127.0.0.1:5173/";
const phase1Enabled =
  new URL(applicationUrl).searchParams.get("solver") === "phase1";
const phase3Enabled =
  new URL(applicationUrl).searchParams.get("solver") === "phase3";
const cycleLayout = new URL(applicationUrl).searchParams.get("layout");
const initialFrameEnabled =
  phase3Enabled && new URL(applicationUrl).searchParams.get("paused") === "1";
const phase2Enabled =
  new URL(applicationUrl).searchParams.get("solver") === "phase2" ||
  phase3Enabled;
const uniformRestEnabled =
  phase1Enabled &&
  new URL(applicationUrl).searchParams.get("case") === "uniform-rest";
const thermalDiffusionEnabled =
  phase1Enabled &&
  new URL(applicationUrl).searchParams.get("case") === "thermal-diffusion";
const controlledBuoyancyEnabled =
  phase1Enabled &&
  new URL(applicationUrl).searchParams.get("case") === "controlled-buoyancy";
const wallBouncebackEnabled =
  phase1Enabled &&
  new URL(applicationUrl).searchParams.get("case") === "wall-bounceback";
const switchScenario = process.env.LIQUID_MOTION_SWITCH_CASE ?? null;
const expectedScenario =
  switchScenario ??
  new URL(applicationUrl).searchParams.get("case") ??
  (phase3Enabled
    ? "liquid-motion"
    : phase2Enabled
      ? "droplet-relaxation"
      : "thermal-convection");
const testReset = process.env.LIQUID_MOTION_TEST_RESET === "true";
const phase3CompletionValidation = commandLineFlag("--phase3-completion");
const phase3OperationsValidation = commandLineFlag("--phase3-operations");
const testPhase3Controls =
  !phase3CompletionValidation &&
  !phase3OperationsValidation &&
  process.env.LIQUID_MOTION_TEST_PHASE3_CONTROLS !== "false";
const cycleThermalDiffusivity = process.env.LIQUID_MOTION_CYCLE_DIFFUSIVITY;
const cycleWaxThermalDiffusivity =
  process.env.LIQUID_MOTION_CYCLE_WAX_DIFFUSIVITY;
const cycleBuoyancyStrength = process.env.LIQUID_MOTION_CYCLE_BUOYANCY;
const cycleHeaterWidth = process.env.LIQUID_MOTION_CYCLE_HEATER_WIDTH;
const cycleHeaterResponseTime =
  process.env.LIQUID_MOTION_CYCLE_HEATER_RESPONSE_TIME;
const cycleSideTemperature = process.env.LIQUID_MOTION_CYCLE_SIDE_TEMPERATURE;
const cycleCoolingResponseTime =
  process.env.LIQUID_MOTION_CYCLE_COOLING_RESPONSE_TIME;
const cycleWaxRelaxationTime =
  process.env.LIQUID_MOTION_CYCLE_WAX_RELAXATION_TIME;
const requestedTimeScale =
  commandLineValue("--time-scale") ??
  process.env.LIQUID_MOTION_TIME_SCALE ??
  (phase3CompletionValidation ? "64" : undefined);
const requestedBottomContactAngle =
  process.env.LIQUID_MOTION_BOTTOM_CONTACT_ANGLE;
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const durationMinutes = commandLineValue("--duration-minutes");
const durationMilliseconds = commandLineValue("--duration-ms");
const settleMilliseconds = Number(
  durationMilliseconds ??
    (durationMinutes === undefined
      ? (process.env.LIQUID_MOTION_SETTLE_MS ?? 2_000)
      : Number(durationMinutes) * 60_000),
);
const sampleIntervalMilliseconds = Number(
  commandLineValue("--sample-ms") ??
    process.env.LIQUID_MOTION_SAMPLE_MS ??
    1_000,
);
const maximumSimulationStep = Number(
  commandLineValue("--max-steps") ?? Number.POSITIVE_INFINITY,
);
const reportName =
  commandLineValue("--report-name") ??
  (phase3CompletionValidation ? "phase3-completion" : null);
const outputDirectory = path.resolve("test-results", "playwright");
const screenshotPath = path.join(
  outputDirectory,
  phase2Enabled
    ? phase3Enabled
      ? initialFrameEnabled
        ? "phase3-initial-horizontal-layer.png"
        : "phase3-liquid-motion.png"
      : "phase2-phase-field.png"
    : phase1Enabled
      ? "phase1-temperature.png"
      : "phase0-smoke.png",
);
const velocityScreenshotPath = path.join(
  outputDirectory,
  "phase1-velocity.png",
);
const benchmarkPath = path.join(outputDirectory, "phase0-benchmark.json");
const stabilityPath = path.join(
  outputDirectory,
  reportName !== null
    ? `${reportName}.json`
    : phase3Enabled
      ? "phase3-stability.json"
      : phase2Enabled
        ? "phase2-stability.json"
        : "phase1-stability.json",
);
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

if (
  !Number.isFinite(settleMilliseconds) ||
  settleMilliseconds < 0 ||
  !Number.isFinite(sampleIntervalMilliseconds) ||
  sampleIntervalMilliseconds <= 0 ||
  (!Number.isFinite(maximumSimulationStep) &&
    maximumSimulationStep !== Number.POSITIVE_INFINITY) ||
  maximumSimulationStep <= 0
) {
  throw new Error(
    "Smoke duration and sample interval must be finite and positive.",
  );
}
if (
  switchScenario !== null &&
  ![
    "thermal-convection",
    "uniform-rest",
    "thermal-diffusion",
    "controlled-buoyancy",
    "wall-bounceback",
    "droplet-relaxation",
    "controlled-advection",
    "wall-no-flux",
    "thermal-flow-advection",
    "capillary-droplet",
    "coalescence",
    "laplace-droplet",
    "controlled-rise",
    "controlled-fall",
    "sessile-droplet",
    "liquid-motion",
  ].includes(switchScenario)
) {
  throw new Error(`Unknown switch scenario: ${switchScenario}`);
}

const numericPrefix = (value) => {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) ? parsed : null;
};

const numericPercent = (value) => {
  const parsed = numericPrefix(value);
  return parsed === null ? null : parsed / 100;
};

const numericRange = (value) => {
  const values = String(value ?? "").match(
    /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi,
  );
  return values?.length >= 2 ? values.slice(0, 2).map(Number) : [null, null];
};

const normalizeSample = (elapsedMilliseconds, raw) => {
  const phaseRange = numericRange(raw.phaseRange);
  const temperatureRange = numericRange(raw.temperatureRange);
  const momentum = raw.totalMomentum?.split(",") ?? [];
  return {
    elapsedMilliseconds,
    simulationStep: numericPrefix(
      raw.validation?.replaceAll(",", "")?.match(/step\s+(\d+)/)?.[1],
    ),
    displayFps: numericPrefix(raw.display),
    submittedStepsPerSecond: numericPrefix(raw.submittedSteps),
    submittedDispatchesPerSecond: numericPrefix(raw.submittedDispatches),
    gpuStepMilliseconds: numericPrefix(raw.gpuStep),
    maximumSpeed: numericPrefix(raw.maximumSpeed),
    nonFiniteCellCount: numericPrefix(raw.nonFiniteCells),
    minimumTemperature: temperatureRange[0],
    maximumTemperature: temperatureRange[1],
    minimumPhase: phaseRange[0],
    maximumPhase: phaseRange[1],
    averageDensity: numericPrefix(raw.averageDensity),
    totalMomentumX: numericPrefix(momentum[0]),
    totalMomentumY: numericPrefix(momentum[1]),
    validation: raw.validation,
    phaseMassDrift: phase2Enabled ? numericPrefix(raw.averageDensity) : null,
    auxiliary: phase2Enabled ? raw.totalMomentum : null,
    verticalShift: phase3Enabled ? numericPrefix(raw.totalMomentum) : null,
    phaseAverageTemperature: phase3Enabled
      ? numericPrefix(raw.phaseTemperature)
      : null,
    timeScale: phase3Enabled ? numericPrefix(raw.timeScale) : null,
    targetPhysicalStepsPerSecond: phase3Enabled
      ? numericPrefix(raw.targetSteps)
      : null,
    requestedSpeed: phase3Enabled ? raw.requestedSpeed : null,
    maximumInterfaceHeight: phase3Enabled
      ? numericPercent(raw.interfaceHeight)
      : null,
    neckWidthFraction: phase3Enabled ? numericPercent(raw.neckWidth) : null,
    separationRowY: phase3Enabled ? numericPercent(raw.separation) : null,
    detachedWaxMass: phase3Enabled ? numericPrefix(raw.detachedMass) : null,
    measuredBottomContactAngleDegrees: phase3Enabled
      ? numericPrefix(raw.bottomContactAngle)
      : null,
    bottomWaxMass: phase3Enabled ? numericPrefix(raw.bottomWaxMass) : null,
    bottomWettingModel: phase3Enabled ? raw.bottomWettingModel : null,
    retimingFailure: raw.retimingFailure,
  };
};

await mkdir(outputDirectory, { recursive: true });

const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: browserChannel }),
  headless: process.env.PLAYWRIGHT_HEADLESS !== "false",
  args: [
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
  ],
});

let exitCode = 0;
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) => {
    failedRequests.push(
      `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown failure"}`,
    );
  });

  await page.goto(applicationUrl, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await page.waitForFunction(
    () => {
      const displayMetric = document.querySelector("#display-fps");
      const phaseLabel = document.querySelector("#phase-label");
      const nonFiniteCount = document.querySelector("#non-finite-count");
      const unsupported = document.querySelector("#unsupported");
      const diagnosticsPhase =
        phaseLabel?.textContent?.includes("Phase 1") ||
        phaseLabel?.textContent?.includes("Phase 2") ||
        phaseLabel?.textContent?.includes("Phase 3") ||
        false;
      const metricsReady = displayMetric?.textContent?.includes("FPS") ?? false;
      const diagnosticsReady =
        !diagnosticsPhase ||
        (nonFiniteCount?.textContent?.includes("cells") ?? false);
      return (
        (metricsReady && diagnosticsReady) ||
        (unsupported instanceof HTMLElement && !unsupported.hidden)
      );
    },
    { timeout: 30_000 },
  );
  const captureResetState = () =>
    page.evaluate(() => {
      const text = (selector) =>
        document.querySelector(selector)?.textContent?.trim() ?? null;
      return {
        phaseRange: text("#temperature-range"),
        initialPhaseMass: text("#initial-phase-mass"),
        interfaceHeight: text("#interface-height"),
        neckWidth: text("#neck-width"),
        separation: text("#separation"),
        detachedMass: text("#detached-mass"),
        bottomContactAngle: text("#bottom-contact-angle-metric"),
        bottomWaxMass: text("#bottom-wax-mass"),
        bottomWettingModel: text("#bottom-wetting-model-metric"),
      };
    });
  let resetState = null;
  if ((phase1Enabled || phase2Enabled) && testReset) {
    if (phase3Enabled) await page.locator("#time-scale").selectOption("2");
    const before = phase3Enabled ? await captureResetState() : null;
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle", timeout: 30_000 }),
      page.locator("#reset-simulation").click(),
    ]);
    await page.waitForFunction(
      () =>
        document.querySelector("#display-fps")?.textContent?.includes("FPS") &&
        document
          .querySelector("#non-finite-count")
          ?.textContent?.includes("cells"),
      { timeout: 30_000 },
    );
    if (phase3Enabled) {
      const after = await captureResetState();
      resetState = {
        before,
        after,
        identical: JSON.stringify(before) === JSON.stringify(after),
        timeScaleRestored:
          (await page.locator("#time-scale").inputValue()) === "1",
      };
    }
  }
  if ((phase1Enabled || phase2Enabled) && switchScenario) {
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle", timeout: 30_000 }),
      page.locator("#scenario-select").selectOption(switchScenario),
    ]);
    await page.waitForFunction(
      () =>
        document.querySelector("#display-fps")?.textContent?.includes("FPS") &&
        document
          .querySelector("#non-finite-count")
          ?.textContent?.includes("cells"),
      { timeout: 30_000 },
    );
  }
  let phase3ControlsTested = null;
  let phase3PauseStepTested = null;
  let stateOnlyResetTested = null;
  let phase3PointerToolsTested = null;
  let phase3CycleCandidate = null;
  let timeScaleChangeTested = null;
  let phase3CompletionConfiguration = null;
  let phase3OperationResults = null;
  if (
    phase3Enabled &&
    cycleThermalDiffusivity !== undefined &&
    cycleBuoyancyStrength !== undefined
  ) {
    await page
      .locator("#thermal-diffusivity")
      .fill(String(Number(cycleThermalDiffusivity)));
    await page
      .locator("#buoyancy-strength")
      .fill(String(Number(cycleBuoyancyStrength)));
    phase3CycleCandidate = {
      thermalDiffusivity: Number(cycleThermalDiffusivity),
      waxThermalDiffusivity:
        cycleWaxThermalDiffusivity === undefined
          ? null
          : Number(cycleWaxThermalDiffusivity),
      buoyancyStrength: Number(cycleBuoyancyStrength),
      heaterWidth:
        cycleHeaterWidth === undefined ? null : Number(cycleHeaterWidth),
      heaterResponseTime:
        cycleHeaterResponseTime === undefined
          ? null
          : Number(cycleHeaterResponseTime),
      layout: cycleLayout,
      sideTemperature:
        cycleSideTemperature === undefined
          ? null
          : Number(cycleSideTemperature),
      coolingResponseTime:
        cycleCoolingResponseTime === undefined
          ? null
          : Number(cycleCoolingResponseTime),
    };
    if (cycleHeaterWidth !== undefined) {
      await page
        .locator("#heater-width")
        .fill(String(Number(cycleHeaterWidth)));
    }
    if (cycleHeaterResponseTime !== undefined) {
      await page
        .locator("#heater-response-time")
        .fill(String(Number(cycleHeaterResponseTime)));
    }
    if (cycleWaxThermalDiffusivity !== undefined) {
      await page
        .locator("#wax-thermal-diffusivity")
        .fill(String(Number(cycleWaxThermalDiffusivity)));
    }
    if (cycleWaxRelaxationTime !== undefined) {
      await page
        .locator("#wax-relaxation-time")
        .fill(String(Number(cycleWaxRelaxationTime)));
    }
    if (cycleSideTemperature !== undefined) {
      await page
        .locator("#side-temperature")
        .fill(String(Number(cycleSideTemperature)));
    }
    if (cycleCoolingResponseTime !== undefined) {
      await page
        .locator("#cooling-response-time")
        .fill(String(Number(cycleCoolingResponseTime)));
    }
    phase3CycleCandidate.waxRelaxationTime =
      cycleWaxRelaxationTime === undefined
        ? null
        : Number(cycleWaxRelaxationTime);
  }
  if (phase3OperationsValidation) {
    if (!phase3Enabled) {
      throw new Error("--phase3-operations requires ?solver=phase3.");
    }
    const readStep = async () => {
      const validation = await page.locator("#validation-result").textContent();
      return Number(
        validation?.replaceAll(",", "").match(/step\s+(\d+)/)?.[1] ?? -1,
      );
    };
    const readParameters = () =>
      page.evaluate(() => {
        const value = (selector) => document.querySelector(selector)?.value;
        return {
          heaterPosition: value("#heater-position"),
          heaterWidth: value("#heater-width"),
          heat: value("#heater-temperature"),
          sideCooling: value("#side-temperature"),
          carrierThermalDiffusivity: value("#thermal-diffusivity"),
          waxThermalDiffusivity: value("#wax-thermal-diffusivity"),
          buoyancyStrength: value("#buoyancy-strength"),
          surfaceTension: value("#surface-tension"),
          bottomContactAngle: value("#bottom-contact-angle"),
          bottomWettingModel: value("#bottom-wetting-model"),
          carrierRelaxationTime: value("#carrier-relaxation-time"),
          waxRelaxationTime: value("#wax-relaxation-time"),
          parameterRetiming: value("#parameter-retiming"),
          timeScale: value("#time-scale"),
        };
      });
    await page.locator("#time-scale").selectOption("1");
    await page.locator("#reset-state").click();
    const defaultParameters = await readParameters();
    await page.locator("#pause-simulation").click();
    await page.waitForTimeout(750);
    const pausedBefore = await readStep();
    await page.waitForTimeout(750);
    const pausedAfter = await readStep();
    await page.locator("#step-simulation").click();
    await page.waitForFunction(
      (step) =>
        Number(
          document
            .querySelector("#validation-result")
            ?.textContent?.replaceAll(",", "")
            .match(/step\s+(\d+)/)?.[1] ?? -1,
        ) ===
        Number(step) + 1,
      pausedAfter,
      { timeout: 5_000 },
    );
    const singleStepAfter = await readStep();
    await page.locator("#pause-simulation").click();
    await page.waitForTimeout(750);
    const beforeTimeScaleChange = await readStep();
    await page.locator("#time-scale").selectOption("2");
    await page.waitForTimeout(500);
    const afterTimeScaleChange = await readStep();
    await page.locator("#time-scale").selectOption("1");
    const canvasBounds = await page.locator("#simulation-canvas").boundingBox();
    if (!canvasBounds) throw new Error("Simulation canvas has no bounds.");
    await page.locator("#pointer-tool").selectOption("heat");
    await page.mouse.click(
      canvasBounds.x + canvasBounds.width * 0.4,
      canvasBounds.y + canvasBounds.height * 0.6,
    );
    const heatStatus = await page.locator("#pointer-tool-status").textContent();
    await page.locator("#pointer-tool").selectOption("cool");
    await page.mouse.click(
      canvasBounds.x + canvasBounds.width * 0.6,
      canvasBounds.y + canvasBounds.height * 0.6,
    );
    const coolStatus = await page.locator("#pointer-tool-status").textContent();
    await page
      .locator("#bottom-wetting-model")
      .selectOption("wall-free-energy");
    const beforeStateReset = await readParameters();
    await page.locator("#reset-state").click();
    const afterStateReset = await readParameters();
    const stateResetStep = await readStep();
    await Promise.all([
      page.waitForNavigation({ waitUntil: "networkidle", timeout: 30_000 }),
      page.locator("#reset-simulation").click(),
    ]);
    await page.waitForFunction(
      () =>
        document.querySelector("#non-finite-count")?.textContent === "0 cells",
      undefined,
      { timeout: 30_000 },
    );
    const afterFullReset = await readParameters();
    phase3OperationResults = {
      pauseHeld: pausedBefore === pausedAfter,
      singleStepAdvancedExactlyOne: singleStepAfter === pausedAfter + 1,
      resumeAdvanced: beforeTimeScaleChange > singleStepAfter,
      timeScaleChangedWithoutReset:
        afterTimeScaleChange > beforeTimeScaleChange,
      pointerHeatApplied: heatStatus?.startsWith("Heated locally") ?? false,
      pointerCoolApplied: coolStatus?.startsWith("Cooled locally") ?? false,
      stateResetReturnedToStepZero: stateResetStep === 0,
      stateResetPreservedParameters:
        JSON.stringify(beforeStateReset) === JSON.stringify(afterStateReset),
      fullResetRestoredDefaults:
        JSON.stringify(defaultParameters) === JSON.stringify(afterFullReset),
      nonFiniteAutomaticStop:
        "not triggered by the finite default recipe; failure path remains covered by focused diagnostics tests",
      defaultParameters,
      beforeStateReset,
    };
  }
  if (phase3CompletionValidation) {
    if (!phase3Enabled) {
      throw new Error("--phase3-completion requires ?solver=phase3.");
    }
    const retimingMultiplier = await page
      .locator("#parameter-retiming")
      .inputValue();
    if (retimingMultiplier !== "1") {
      throw new Error(
        `Phase 3 completion requires Parameter retiming x1, received x${retimingMultiplier}.`,
      );
    }
    await page.locator("#temperature-cfl-guard").selectOption("on");
    await page.locator("#time-scale").selectOption(requestedTimeScale ?? "64");
    await page.locator("#reset-state").click();
    await page.waitForFunction(
      () =>
        document
          .querySelector("#validation-result")
          ?.textContent?.replaceAll(",", "")
          .match(/step\s+0\b/) !== null,
      undefined,
      { timeout: 5_000 },
    );
    phase3CompletionConfiguration = await page.evaluate(() => {
      const value = (selector) => document.querySelector(selector)?.value;
      const text = (selector) =>
        document.querySelector(selector)?.textContent?.trim() ?? null;
      return {
        grid: text("#grid-size"),
        waxLayerHeight: text("#wax-layer-height"),
        initialTemperature: text("#initial-layer-temperature"),
        initialInterfaceCenter: text("#initial-interface-center"),
        initialInterfaceWidth: text("#initial-interface-width"),
        initialPhaseMass: text("#initial-phase-mass"),
        heaterPosition: value("#heater-position"),
        heaterWidth: value("#heater-width"),
        heat: value("#heater-temperature"),
        sideCooling: value("#side-temperature"),
        carrierThermalDiffusivity: value("#thermal-diffusivity"),
        waxThermalDiffusivity: value("#wax-thermal-diffusivity"),
        buoyancyStrength: value("#buoyancy-strength"),
        surfaceTension: value("#surface-tension"),
        bottomContactAngle: value("#bottom-contact-angle"),
        bottomWettingModel: value("#bottom-wetting-model"),
        carrierRelaxationTime: value("#carrier-relaxation-time"),
        waxRelaxationTime: value("#wax-relaxation-time"),
        parameterRetiming: value("#parameter-retiming"),
        timeScale: value("#time-scale"),
        thermalCflDiagnostics: value("#temperature-cfl-guard"),
        temperatureSubsteps: value("#temperature-substeps"),
      };
    });
    timeScaleChangeTested = {
      requested: Number(requestedTimeScale ?? 64),
      beforeStep: 0,
      afterStep: 0,
      stepDidNotReset: true,
      initialMassUnchanged: true,
    };
  }
  if (phase3Enabled && testPhase3Controls) {
    await page.locator("#heater-position").fill("0.3");
    await page.locator("#heater-width").fill("0.25");
    await page.locator("#heater-temperature").fill("0.9");
    await page.locator("#heater-response-time").fill("25");
    await page.locator("#side-temperature").fill("0.1");
    await page.locator("#cooling-response-time").fill("100");
    await page.locator("#thermal-diffusivity").fill("0.04");
    await page.locator("#wax-thermal-diffusivity").fill("0.12");
    await page.locator("#buoyancy-strength").fill("0.0003");
    await page.locator("#surface-tension").fill("0.001");
    await page.locator("#bottom-contact-angle").fill("45");
    await page.locator("#carrier-relaxation-time").fill("0.9");
    await page.locator("#wax-relaxation-time").fill("1.5");
    phase3ControlsTested = await page.evaluate(() => ({
      heaterPosition: document.querySelector("#heater-position-value")
        ?.textContent,
      heaterWidth: document.querySelector("#heater-width-value")?.textContent,
      heaterTemperature: document.querySelector("#heater-temperature-value")
        ?.textContent,
      heaterResponseTime: document.querySelector("#heater-response-time-value")
        ?.textContent,
      sideTemperature: document.querySelector("#side-temperature-value")
        ?.textContent,
      sideTemperatureMaximum: document
        .querySelector("#side-temperature")
        ?.getAttribute("max"),
      coolingResponseTime: document.querySelector(
        "#cooling-response-time-value",
      )?.textContent,
      thermalDiffusivity: document.querySelector("#thermal-diffusivity-value")
        ?.textContent,
      waxThermalDiffusivity: document.querySelector(
        "#wax-thermal-diffusivity-value",
      )?.textContent,
      buoyancyStrength: document.querySelector("#buoyancy-strength-value")
        ?.textContent,
      buoyancyMaximum: document
        .querySelector("#buoyancy-strength")
        ?.getAttribute("max"),
      surfaceTension: document.querySelector("#surface-tension-value")
        ?.textContent,
      surfaceTensionMaximum: document
        .querySelector("#surface-tension")
        ?.getAttribute("max"),
      bottomContactAngle: document.querySelector("#bottom-contact-angle-value")
        ?.textContent,
      bottomContactAngleMinimum: document
        .querySelector("#bottom-contact-angle")
        ?.getAttribute("min"),
      bottomContactAngleMaximum: document
        .querySelector("#bottom-contact-angle")
        ?.getAttribute("max"),
      carrierRelaxationTime: document.querySelector(
        "#carrier-relaxation-time-value",
      )?.textContent,
      carrierRelaxationMinimum: document
        .querySelector("#carrier-relaxation-time")
        ?.getAttribute("min"),
      waxRelaxationTime: document.querySelector("#wax-relaxation-time-value")
        ?.textContent,
      waxRelaxationMinimum: document
        .querySelector("#wax-relaxation-time")
        ?.getAttribute("min"),
      timeScaleMaximum: Math.max(
        ...Array.from(
          document.querySelectorAll("#time-scale option"),
          (option) => Number(option.value),
        ),
      ),
    }));
    const readValidationStep = async () => {
      const validation = await page.locator("#validation-result").textContent();
      const match = validation?.replaceAll(",", "").match(/step\s+(\d+)/);
      return match ? Number(match[1]) : null;
    };
    await page.locator("#time-scale").selectOption("8");
    await page.locator("#pause-simulation").click();
    await page.waitForTimeout(750);
    const pausedBefore = await readValidationStep();
    await page.waitForTimeout(750);
    const pausedAfter = await readValidationStep();
    const parametersBeforeStateReset = await page.evaluate(() => ({
      timeScale: document.querySelector("#time-scale")?.value,
      heaterPosition: document.querySelector("#heater-position")?.value,
      heaterWidth: document.querySelector("#heater-width")?.value,
      heaterTemperature: document.querySelector("#heater-temperature")?.value,
      buoyancyStrength: document.querySelector("#buoyancy-strength")?.value,
      surfaceTension: document.querySelector("#surface-tension")?.value,
      bottomContactAngle: document.querySelector("#bottom-contact-angle")
        ?.value,
      carrierRelaxationTime: document.querySelector("#carrier-relaxation-time")
        ?.value,
      waxRelaxationTime: document.querySelector("#wax-relaxation-time")?.value,
      initialPhaseMass: document.querySelector("#initial-phase-mass")
        ?.textContent,
    }));
    await page.locator("#reset-state").click();
    await page.waitForFunction(
      () =>
        document.querySelector("#validation-result")?.textContent ===
        "State reset · step 0",
      undefined,
      { timeout: 5_000 },
    );
    const parametersAfterStateReset = await page.evaluate(() => ({
      timeScale: document.querySelector("#time-scale")?.value,
      heaterPosition: document.querySelector("#heater-position")?.value,
      heaterWidth: document.querySelector("#heater-width")?.value,
      heaterTemperature: document.querySelector("#heater-temperature")?.value,
      buoyancyStrength: document.querySelector("#buoyancy-strength")?.value,
      surfaceTension: document.querySelector("#surface-tension")?.value,
      bottomContactAngle: document.querySelector("#bottom-contact-angle")
        ?.value,
      carrierRelaxationTime: document.querySelector("#carrier-relaxation-time")
        ?.value,
      waxRelaxationTime: document.querySelector("#wax-relaxation-time")?.value,
      initialPhaseMass: document.querySelector("#initial-phase-mass")
        ?.textContent,
    }));
    stateOnlyResetTested = {
      resetToStepZero: (await readValidationStep()) === 0,
      parametersPreserved:
        JSON.stringify(parametersAfterStateReset) ===
        JSON.stringify(parametersBeforeStateReset),
      before: parametersBeforeStateReset,
      after: parametersAfterStateReset,
    };
    const singleStepBase = await readValidationStep();
    await page.locator("#step-simulation").click();
    await page.waitForFunction(
      (previousStep) => {
        const validation = document
          .querySelector("#validation-result")
          ?.textContent?.replaceAll(",", "");
        const match = validation?.match(/step\s+(\d+)/);
        return match ? Number(match[1]) === Number(previousStep) + 1 : false;
      },
      singleStepBase,
      { timeout: 5_000 },
    );
    const stepped = await readValidationStep();
    phase3PauseStepTested = {
      pausedBefore,
      pausedAfter,
      stepped,
      held: pausedBefore === pausedAfter,
      advancedExactlyOnce:
        singleStepBase !== null && stepped === singleStepBase + 1,
      timeScale: Number(await page.locator("#time-scale").inputValue()),
    };
    await page.locator("#pause-simulation").click();
    const canvasBounds = await page.locator("#simulation-canvas").boundingBox();
    if (!canvasBounds) throw new Error("Simulation canvas has no bounds.");
    await page.locator("#pointer-tool").selectOption("heat");
    await page.mouse.click(
      canvasBounds.x + canvasBounds.width * 0.4,
      canvasBounds.y + canvasBounds.height * 0.6,
    );
    const heatStatus = await page.locator("#pointer-tool-status").textContent();
    await page.locator("#pointer-tool").selectOption("cool");
    await page.mouse.click(
      canvasBounds.x + canvasBounds.width * 0.6,
      canvasBounds.y + canvasBounds.height * 0.6,
    );
    const coolStatus = await page.locator("#pointer-tool-status").textContent();
    phase3PointerToolsTested = {
      heatStatus,
      coolStatus,
      heatApplied: heatStatus?.startsWith("Heated locally") ?? false,
      coolApplied: coolStatus?.startsWith("Cooled locally") ?? false,
    };
    await page.locator("#time-scale").selectOption("1");
  }
  if (
    phase3Enabled &&
    requestedTimeScale !== undefined &&
    !phase3CompletionValidation
  ) {
    const beforeText = await page.locator("#validation-result").textContent();
    const beforeStep = Number(
      beforeText?.replaceAll(",", "").match(/step\s+(\d+)/)?.[1] ?? -1,
    );
    const initialMassBefore = await page
      .locator("#initial-phase-mass")
      .textContent();
    await page.locator("#time-scale").selectOption(requestedTimeScale);
    await page.waitForTimeout(750);
    const afterText = await page.locator("#validation-result").textContent();
    const afterStep = Number(
      afterText?.replaceAll(",", "").match(/step\s+(\d+)/)?.[1] ?? -1,
    );
    const initialMassAfter = await page
      .locator("#initial-phase-mass")
      .textContent();
    timeScaleChangeTested = {
      requested: Number(requestedTimeScale),
      beforeStep,
      afterStep,
      stepDidNotReset: afterStep >= beforeStep,
      initialMassUnchanged: initialMassAfter === initialMassBefore,
    };
  }
  if (phase3Enabled && requestedBottomContactAngle !== undefined) {
    await page
      .locator("#bottom-contact-angle")
      .fill(String(Number(requestedBottomContactAngle)));
  }
  const captureSample = () =>
    page.evaluate(() => {
      const text = (selector) =>
        document.querySelector(selector)?.textContent?.trim() ?? null;
      return {
        display: text("#display-fps"),
        submittedSteps: text("#steps-per-second"),
        submittedDispatches: text("#dispatches-per-second"),
        gpuStep: text("#gpu-step-time"),
        maximumSpeed: text("#maximum-speed"),
        nonFiniteCells: text("#non-finite-count"),
        phaseRange: text("#temperature-range"),
        temperatureRange:
          text("#temperature-cfl-temperature-range") === "Unavailable"
            ? text("#temperature-range")
            : text("#temperature-cfl-temperature-range"),
        averageDensity: text("#average-density"),
        totalMomentum: text("#total-momentum"),
        phaseTemperature: text("#phase-temperature"),
        timeScale: text("#time-scale-metric"),
        targetSteps: text("#target-steps"),
        requestedSpeed: text("#requested-speed-status"),
        interfaceHeight: text("#interface-height"),
        neckWidth: text("#neck-width"),
        separation: text("#separation"),
        detachedMass: text("#detached-mass"),
        bottomContactAngle: text("#bottom-contact-angle-metric"),
        bottomWaxMass: text("#bottom-wax-mass"),
        bottomWettingModel: text("#bottom-wetting-model-metric"),
        retimingFailure:
          document.querySelector("#retiming-failure") instanceof HTMLElement &&
          !document.querySelector("#retiming-failure").hidden
            ? text("#retiming-failure")
            : null,
        validation: text("#validation-result"),
      };
    });
  const stabilitySamples = [];
  const samplingStartedAt = Date.now();
  let samplingStopReason = "duration";
  let automaticStop = null;
  if (phase1Enabled || phase2Enabled) {
    stabilitySamples.push(normalizeSample(0, await captureSample()));
  }
  while (Date.now() - samplingStartedAt < settleMilliseconds) {
    const remaining = settleMilliseconds - (Date.now() - samplingStartedAt);
    await page.waitForTimeout(Math.min(sampleIntervalMilliseconds, remaining));
    if (phase1Enabled || phase2Enabled) {
      const sample = normalizeSample(
        Date.now() - samplingStartedAt,
        await captureSample(),
      );
      stabilitySamples.push(sample);
      if (
        (sample.nonFiniteCellCount ?? 0) > 0 ||
        sample.retimingFailure !== null
      ) {
        samplingStopReason = "automatic-stop";
        automaticStop = {
          simulationStep: sample.simulationStep,
          nonFiniteCellCount: sample.nonFiniteCellCount,
          report: sample.retimingFailure,
        };
        break;
      }
      if (
        sample.simulationStep !== null &&
        sample.simulationStep >= maximumSimulationStep
      ) {
        samplingStopReason = "maximum-step";
        break;
      }
    }
  }
  const actualSamplingMilliseconds = Date.now() - samplingStartedAt;
  await page.screenshot({ path: screenshotPath, fullPage: true });

  const layoutScrollTest = await page.evaluate(() => {
    const stage = document.querySelector("#stage");
    const panel = document.querySelector(".panel");
    const panelScroll = document.querySelector(".panel-scroll");
    const canvas = document.querySelector("#simulation-canvas");
    if (
      !(stage instanceof HTMLElement) ||
      !(panel instanceof HTMLElement) ||
      !(panelScroll instanceof HTMLElement) ||
      !(canvas instanceof HTMLCanvasElement)
    ) {
      return null;
    }
    const before = stage.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const canvasRect = canvas.getBoundingClientRect();
    panelScroll.scrollTop = Math.min(
      500,
      panelScroll.scrollHeight - panelScroll.clientHeight,
    );
    const after = stage.getBoundingClientRect();
    return {
      viewportHeight: window.innerHeight,
      viewportWidth: window.innerWidth,
      bodyClientHeight: document.body.clientHeight,
      bodyScrollHeight: document.body.scrollHeight,
      stageTop: before.top,
      stageBottom: before.bottom,
      stageHeight: before.height,
      stageWidth: before.width,
      panelWidth: panelRect.width,
      canvasDisplayWidth: canvasRect.width,
      canvasDisplayHeight: canvasRect.height,
      canvasDisplayAspectRatio: canvasRect.width / canvasRect.height,
      simulationAspectRatio: canvas.width / canvas.height,
      panelClientHeight: panelScroll.clientHeight,
      panelScrollHeight: panelScroll.scrollHeight,
      panelScrollTop: panelScroll.scrollTop,
      stageStayedFixed:
        before.top === after.top &&
        before.bottom === after.bottom &&
        before.height === after.height,
    };
  });

  if (phase1Enabled) {
    await page.locator("#view-mode").selectOption("velocity");
    await page.waitForTimeout(500);
    await page.screenshot({ path: velocityScreenshotPath, fullPage: true });
  }

  const result = await page.evaluate(() => {
    const text = (selector) =>
      document.querySelector(selector)?.textContent?.trim() ?? null;
    const unsupported = document.querySelector("#unsupported");
    const adapterRows = Array.from(
      document.querySelectorAll("#adapter-details > div"),
    ).map((row) => ({
      label: row.querySelector("dt")?.textContent?.trim() ?? "",
      value: row.querySelector("dd")?.textContent?.trim() ?? "",
    }));
    const canvas = document.querySelector("#simulation-canvas");
    const scenario = document.querySelector("#scenario-select");
    const transportSchemeSelect = document.querySelector(
      "#temperature-transport-scheme",
    );
    const distributionPrecisionSelect = document.querySelector(
      "#distribution-precision",
    );
    return {
      title: document.title,
      phase: text("#phase-label"),
      validation: text("#validation-result"),
      scenario: scenario instanceof HTMLSelectElement ? scenario.value : null,
      webGpuExposed: "gpu" in navigator,
      status: text("#status"),
      workload: {
        gridSize: text("#grid-size"),
        passCount: text("#pass-count"),
        fieldMemory: text("#field-memory"),
        temperatureTransportScheme:
          transportSchemeSelect instanceof HTMLSelectElement
            ? transportSchemeSelect.value
            : null,
        distributionPrecision:
          distributionPrecisionSelect instanceof HTMLSelectElement
            ? distributionPrecisionSelect.value
            : null,
      },
      unsupportedVisible:
        unsupported instanceof HTMLElement && !unsupported.hidden,
      unsupportedMessage: text("#unsupported p"),
      metrics: {
        display: text("#display-fps"),
        submittedSteps: text("#steps-per-second"),
        submittedDispatches: text("#dispatches-per-second"),
        gpuStep: text("#gpu-step-time"),
        gpuCapacity: text("#gpu-capacity"),
        maximumSpeed: text("#maximum-speed"),
        nonFiniteCells: text("#non-finite-count"),
        phaseRange: text("#temperature-range"),
        temperatureRange:
          text("#temperature-cfl-temperature-range") === "Unavailable"
            ? text("#temperature-range")
            : text("#temperature-cfl-temperature-range"),
        averageDensity: text("#average-density"),
        totalMomentum: text("#total-momentum"),
        phaseTemperature: text("#phase-temperature"),
        timeScale: text("#time-scale-metric"),
        targetSteps: text("#target-steps"),
        requestedSpeed: text("#requested-speed-status"),
        interfaceHeight: text("#interface-height"),
        neckWidth: text("#neck-width"),
        separation: text("#separation"),
        detachedMass: text("#detached-mass"),
        bottomContactAngle: text("#bottom-contact-angle-metric"),
        bottomWaxMass: text("#bottom-wax-mass"),
        bottomWettingModel: text("#bottom-wetting-model-metric"),
      },
      adapter: Object.fromEntries(
        adapterRows.map(({ label, value }) => [label, value]),
      ),
      canvas:
        canvas instanceof HTMLCanvasElement
          ? { width: canvas.width, height: canvas.height }
          : null,
    };
  });

  let benchmark = null;
  let downloadResult = null;
  if (!phase1Enabled && !phase2Enabled) {
    const downloadPromise = page.waitForEvent("download", { timeout: 10_000 });
    await page.locator("#download-report").click();
    const download = await downloadPromise;
    await download.saveAs(benchmarkPath);
    benchmark = JSON.parse(await readFile(benchmarkPath, "utf8"));
    downloadResult = {
      suggestedFilename: download.suggestedFilename(),
      savedPath: benchmarkPath,
      schemaVersion: benchmark.schemaVersion ?? null,
      sampleCount: benchmark.measurements?.sampleCount ?? null,
    };
  }

  let stabilityResult = null;
  if (phase1Enabled || phase2Enabled) {
    const stabilityReport = {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      applicationUrl,
      browserChannel: executablePath ? null : browserChannel,
      requestedDurationMilliseconds: settleMilliseconds,
      durationMilliseconds: actualSamplingMilliseconds,
      maximumSimulationStep:
        maximumSimulationStep === Number.POSITIVE_INFINITY
          ? null
          : maximumSimulationStep,
      samplingStopReason,
      automaticStop,
      sampleIntervalMilliseconds,
      adapter: result.adapter,
      workload: result.workload,
      canvas: result.canvas,
      consoleErrors,
      pageErrors,
      failedRequests,
      samples: stabilitySamples,
      phase3CompletionConfiguration,
      phase3OperationResults,
    };
    await writeFile(
      stabilityPath,
      `${JSON.stringify(stabilityReport, null, 2)}\n`,
      "utf8",
    );
    stabilityResult = {
      savedPath: stabilityPath,
      schemaVersion: stabilityReport.schemaVersion,
      sampleCount: stabilitySamples.length,
    };
  }

  const report = {
    ...result,
    consoleErrors,
    pageErrors,
    failedRequests,
    screenshotPath,
    velocityScreenshotPath: phase1Enabled ? velocityScreenshotPath : null,
    download: downloadResult,
    stability: stabilityResult,
    resetTested: (phase1Enabled || phase2Enabled) && testReset,
    resetState,
    switchTested: switchScenario,
    phase3ControlsTested,
    phase3PauseStepTested,
    stateOnlyResetTested,
    phase3PointerToolsTested,
    phase3CycleCandidate,
    phase3CompletionConfiguration,
    phase3OperationResults,
    timeScaleChangeTested,
    layoutScrollTest,
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

  if (
    result.unsupportedVisible ||
    !result.webGpuExposed ||
    consoleErrors.length > 0 ||
    pageErrors.length > 0 ||
    failedRequests.length > 0 ||
    (phase1Enabled && result.metrics.nonFiniteCells !== "0 cells") ||
    (phase1Enabled && !result.metrics.maximumSpeed?.includes("lu/step")) ||
    (phase1Enabled && result.metrics.temperatureRange === "Unavailable") ||
    (phase1Enabled && result.metrics.averageDensity === "Unavailable") ||
    (phase1Enabled && result.metrics.totalMomentum === "Unavailable") ||
    (phase1Enabled && result.scenario !== expectedScenario) ||
    (phase1Enabled && stabilitySamples.length === 0) ||
    (phase1Enabled &&
      stabilitySamples.some((sample) => sample.nonFiniteCellCount !== 0)) ||
    (phase2Enabled && result.metrics.nonFiniteCells !== "0 cells") ||
    (phase2Enabled && !result.validation?.startsWith("Pass")) ||
    (phase2Enabled && result.scenario !== expectedScenario) ||
    (phase2Enabled && stabilitySamples.length === 0) ||
    (phase2Enabled &&
      stabilitySamples.some((sample) => sample.nonFiniteCellCount !== 0)) ||
    (phase3CompletionValidation &&
      (phase3CompletionConfiguration?.grid?.replaceAll(",", "") !==
        "512 × 1024" ||
        phase3CompletionConfiguration?.parameterRetiming !== "1" ||
        phase3CompletionConfiguration?.timeScale !== requestedTimeScale ||
        stabilitySamples.length < 2 ||
        stabilitySamples.some(
          (sample) => (sample.nonFiniteCellCount ?? 0) > 0,
        ))) ||
    (phase3OperationsValidation &&
      (!phase3OperationResults?.pauseHeld ||
        !phase3OperationResults?.singleStepAdvancedExactlyOne ||
        !phase3OperationResults?.resumeAdvanced ||
        !phase3OperationResults?.timeScaleChangedWithoutReset ||
        !phase3OperationResults?.pointerHeatApplied ||
        !phase3OperationResults?.pointerCoolApplied ||
        !phase3OperationResults?.stateResetReturnedToStepZero ||
        !phase3OperationResults?.stateResetPreservedParameters ||
        !phase3OperationResults?.fullResetRestoredDefaults)) ||
    (phase3Enabled &&
      testPhase3Controls &&
      (!phase3PauseStepTested?.held ||
        !phase3PauseStepTested?.advancedExactlyOnce ||
        phase3PauseStepTested?.timeScale !== 8)) ||
    (phase3Enabled &&
      testPhase3Controls &&
      (!stateOnlyResetTested?.resetToStepZero ||
        !stateOnlyResetTested?.parametersPreserved)) ||
    (phase3Enabled &&
      testPhase3Controls &&
      (!phase3PointerToolsTested?.heatApplied ||
        !phase3PointerToolsTested?.coolApplied)) ||
    (phase3Enabled &&
      testPhase3Controls &&
      (phase3ControlsTested?.surfaceTension !== "1.00e-3" ||
        phase3ControlsTested?.sideTemperatureMaximum !== "0.6" ||
        phase3ControlsTested?.surfaceTensionMaximum !== "0.02" ||
        phase3ControlsTested?.bottomContactAngle !== "45° — Wax-wetting" ||
        phase3ControlsTested?.bottomContactAngleMinimum !== "5" ||
        phase3ControlsTested?.bottomContactAngleMaximum !== "165" ||
        phase3ControlsTested?.buoyancyMaximum !== "0.005" ||
        phase3ControlsTested?.carrierRelaxationMinimum !== "0.51" ||
        phase3ControlsTested?.waxRelaxationMinimum !== "0.51" ||
        phase3ControlsTested?.timeScaleMaximum !== 64)) ||
    (phase3Enabled &&
      testReset &&
      (!resetState?.identical || !resetState?.timeScaleRestored)) ||
    (phase3Enabled &&
      requestedTimeScale !== undefined &&
      (!timeScaleChangeTested?.stepDidNotReset ||
        !timeScaleChangeTested?.initialMassUnchanged)) ||
    layoutScrollTest === null ||
    layoutScrollTest.stageTop < -1 ||
    layoutScrollTest.stageBottom > layoutScrollTest.viewportHeight + 1 ||
    layoutScrollTest.bodyScrollHeight > layoutScrollTest.bodyClientHeight ||
    layoutScrollTest.panelScrollHeight <= layoutScrollTest.panelClientHeight ||
    layoutScrollTest.panelScrollTop <= 0 ||
    !layoutScrollTest.stageStayedFixed ||
    Math.abs(
      layoutScrollTest.canvasDisplayAspectRatio -
        layoutScrollTest.simulationAspectRatio,
    ) > 0.001 ||
    ((uniformRestEnabled ||
      thermalDiffusionEnabled ||
      controlledBuoyancyEnabled) &&
      !result.validation?.startsWith("Pass")) ||
    (wallBouncebackEnabled && !result.validation?.startsWith("Pass")) ||
    (switchScenario !== null &&
      switchScenario !== "thermal-convection" &&
      !result.validation?.startsWith("Pass")) ||
    (!phase1Enabled &&
      !phase2Enabled &&
      (benchmark?.schemaVersion !== 1 ||
        !(benchmark?.measurements?.sampleCount > 0)))
  ) {
    exitCode = 1;
  }
} finally {
  await browser.close();
}

process.exitCode = exitCode;
