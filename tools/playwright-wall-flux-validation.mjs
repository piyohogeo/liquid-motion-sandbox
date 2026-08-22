import { chromium } from "playwright";

const baseUrl = process.env.LIQUID_MOTION_URL ?? "http://127.0.0.1:5173/";
const flatTimeScale = process.env.FLAT_TIME_SCALE ?? "1";
const flatTargetStep = Number(process.env.FLAT_TARGET_STEP ?? 600);
const sessileTargetStep = Number(process.env.SESSILE_TARGET_STEP ?? 512);
const skipSessile = process.env.SKIP_SESSILE === "1";
const skipFlat = process.env.SKIP_FLAT === "1";
const thermalCflDiagnostics = process.env.THERMAL_CFL_DIAGNOSTICS ?? "off";
const validationQuality = process.env.VALIDATION_QUALITY ?? "low";
const flatWettingModel = process.env.WETTING_MODEL ?? "legacy";
const flatMultipliers = (process.env.FLAT_MULTIPLIERS ?? "1,2,4")
  .split(",")
  .map(Number);
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
  headless: true,
  args: [
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
  ],
});
const errors = { console: [], page: [], request: [] };

const instrument = (page) => {
  page.on("console", (message) => {
    if (message.type() === "error") errors.console.push(message.text());
  });
  page.on("pageerror", (error) => errors.page.push(error.message));
  page.on("requestfailed", (request) =>
    errors.request.push(
      `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown"}`,
    ),
  );
};

const setRange = async (page, selector, value) => {
  await page.locator(selector).evaluate((element, nextValue) => {
    element.value = String(nextValue);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  }, value);
};

const readStep = async (page) =>
  Number(
    ((await page.locator("#validation-result").textContent()) ?? "")
      .replaceAll(",", "")
      .match(/step\s+(\d+)/)?.[1] ?? -1,
  );

const waitForReady = async (page) => {
  await page.waitForFunction(
    () =>
      document.querySelector("#non-finite-count")?.textContent === "0 cells",
    { timeout: 30_000 },
  );
};

const readMetrics = async (page) => ({
  step: await readStep(page),
  phaseMassDrift: await page.locator("#average-density").textContent(),
  bottomPhaseMass: await page.locator("#bottom-wax-mass").textContent(),
  measuredContactAngle: await page
    .locator("#bottom-contact-angle-metric")
    .textContent(),
  maximumSpeed: await page.locator("#maximum-speed").textContent(),
  phaseRange: await page.locator("#temperature-range").textContent(),
  temperatureRange: await page
    .locator("#temperature-cfl-temperature-range")
    .textContent(),
  nonFinite: await page.locator("#non-finite-count").textContent(),
  separation: await page.locator("#separation").textContent(),
  displayFps: await page.locator("#display-fps").textContent(),
  physicalStepsPerSecond: await page.locator("#steps-per-second").textContent(),
  gpuStepTime: await page.locator("#gpu-step-time").textContent(),
  passesPerStep: await page.locator("#pass-count").textContent(),
  bottomWettingModel: await page
    .locator("#bottom-wetting-model-metric")
    .textContent(),
});

const runSessile = async (angle) => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  instrument(page);
  await page.goto(
    `${baseUrl}?solver=phase3&quality=${validationQuality}&case=sessile-droplet`,
    {
      waitUntil: "networkidle",
      timeout: 30_000,
    },
  );
  await waitForReady(page);
  await setRange(page, "#bottom-contact-angle", angle);
  await page.locator("#reset-state").click();
  await page.locator("#time-scale").selectOption("64");
  await page.waitForFunction(
    (targetStep) => {
      const text =
        document.querySelector("#validation-result")?.textContent ?? "";
      return (
        Number(text.replaceAll(",", "").match(/step\s+(\d+)/)?.[1] ?? -1) >=
        targetStep
      );
    },
    sessileTargetStep,
    { timeout: 30_000 },
  );
  const result = { targetAngle: angle, ...(await readMetrics(page)) };
  await page.close();
  return result;
};

const runFlatLayer = async ({ multiplier, lowForce = false }) => {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  instrument(page);
  await page.goto(`${baseUrl}?solver=phase3&quality=${validationQuality}`, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady(page);
  const stepBeforeModelChange = await readStep(page);
  await page.locator("#bottom-wetting-model").selectOption(flatWettingModel);
  const stepAfterModelChange = await readStep(page);
  await setRange(page, "#bottom-contact-angle", 15);
  if (lowForce) {
    await setRange(page, "#surface-tension", 0.005);
    await setRange(page, "#buoyancy-strength", 0.000375);
  }
  await page.locator("#parameter-retiming").selectOption(String(multiplier));
  if (multiplier === 1) await page.locator("#reset-state").click();
  else await page.locator("#apply-parameter-retiming").click();
  await page
    .locator("#temperature-cfl-guard")
    .selectOption(thermalCflDiagnostics);
  await page.locator("#time-scale").selectOption(flatTimeScale);
  let detached = false;
  let recontacted = false;
  let wasDetached = false;
  let firstDetachmentStep = null;
  const deadline = Date.now() + Math.max(30_000, flatTargetStep * 25);
  while (Date.now() < deadline) {
    await page.waitForTimeout(200);
    const separation = await page.locator("#separation").textContent();
    const nowDetached = separation !== "None" && separation !== "Unavailable";
    detached ||= nowDetached;
    if (nowDetached && firstDetachmentStep === null) {
      firstDetachmentStep = await readStep(page);
    }
    recontacted ||= wasDetached && !nowDetached;
    wasDetached ||= nowDetached;
    const step = await readStep(page);
    const failed = await page.locator("#retiming-failure").isVisible();
    if (step >= flatTargetStep || failed) break;
  }
  const result = {
    multiplier,
    lowForce,
    modelSwitchPreservedState:
      stepAfterModelChange >= stepBeforeModelChange &&
      !(stepBeforeModelChange > 0 && stepAfterModelChange === 0),
    detached,
    firstDetachmentStep,
    recontacted,
    failureVisible: await page.locator("#retiming-failure").isVisible(),
    ...(await readMetrics(page)),
  };
  await page.close();
  return result;
};

try {
  const sessile = [];
  if (!skipSessile) {
    for (const angle of [15, 45, 90, 135])
      sessile.push(await runSessile(angle));
  }
  const flatLayer = [];
  if (!skipFlat) {
    for (const multiplier of flatMultipliers)
      flatLayer.push(await runFlatLayer({ multiplier }));
    if (flatMultipliers.includes(4))
      flatLayer.push(await runFlatLayer({ multiplier: 4, lowForce: true }));
  }
  const result = { sessile, flatLayer, errors };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  if (
    [...sessile, ...flatLayer].some(
      (sample) => sample.nonFinite !== "0 cells",
    ) ||
    errors.console.length > 0 ||
    errors.page.length > 0 ||
    errors.request.length > 0
  ) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
