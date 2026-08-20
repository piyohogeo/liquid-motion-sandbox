import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "playwright";

const applicationUrl =
  process.env.LIQUID_MOTION_URL ?? "http://127.0.0.1:5173/";
const phase1Enabled =
  new URL(applicationUrl).searchParams.get("solver") === "phase1";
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
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const settleMilliseconds = Number(process.env.LIQUID_MOTION_SETTLE_MS ?? 2_000);
const outputDirectory = path.resolve("test-results", "playwright");
const screenshotPath = path.join(
  outputDirectory,
  phase1Enabled ? "phase1-temperature.png" : "phase0-smoke.png",
);
const velocityScreenshotPath = path.join(
  outputDirectory,
  "phase1-velocity.png",
);
const benchmarkPath = path.join(outputDirectory, "phase0-benchmark.json");
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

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
      const phase1 = phaseLabel?.textContent?.includes("Phase 1") ?? false;
      const metricsReady = displayMetric?.textContent?.includes("FPS") ?? false;
      const diagnosticsReady =
        !phase1 || (nonFiniteCount?.textContent?.includes("cells") ?? false);
      return (
        (metricsReady && diagnosticsReady) ||
        (unsupported instanceof HTMLElement && !unsupported.hidden)
      );
    },
    { timeout: 30_000 },
  );
  await page.waitForTimeout(settleMilliseconds);
  await page.screenshot({ path: screenshotPath, fullPage: true });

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
    return {
      title: document.title,
      phase: text("#phase-label"),
      validation: text("#validation-result"),
      webGpuExposed: "gpu" in navigator,
      status: text("#status"),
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
        temperatureRange: text("#temperature-range"),
        averageDensity: text("#average-density"),
        totalMomentum: text("#total-momentum"),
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
  if (!phase1Enabled) {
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

  const report = {
    ...result,
    consoleErrors,
    pageErrors,
    failedRequests,
    screenshotPath,
    velocityScreenshotPath: phase1Enabled ? velocityScreenshotPath : null,
    download: downloadResult,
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
    ((uniformRestEnabled ||
      thermalDiffusionEnabled ||
      controlledBuoyancyEnabled) &&
      !result.validation?.startsWith("Pass")) ||
    (wallBouncebackEnabled && !result.validation?.startsWith("Pass")) ||
    (!phase1Enabled &&
      (benchmark?.schemaVersion !== 1 ||
        !(benchmark?.measurements?.sampleCount > 0)))
  ) {
    exitCode = 1;
  }
} finally {
  await browser.close();
}

process.exitCode = exitCode;
