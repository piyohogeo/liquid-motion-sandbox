import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "playwright";

const applicationUrl =
  process.env.LIQUID_MOTION_URL ?? "http://127.0.0.1:5173/";
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const outputDirectory = path.resolve("test-results", "playwright");
const screenshotPath = path.join(outputDirectory, "phase0-smoke.png");
const benchmarkPath = path.join(outputDirectory, "phase0-benchmark.json");
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

await mkdir(outputDirectory, { recursive: true });

const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: browserChannel }),
  headless: process.env.PLAYWRIGHT_HEADLESS === "true",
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
      const reportButton = document.querySelector("#download-report");
      const unsupported = document.querySelector("#unsupported");
      return (
        (reportButton instanceof HTMLButtonElement && !reportButton.disabled) ||
        (unsupported instanceof HTMLElement && !unsupported.hidden)
      );
    },
    { timeout: 30_000 },
  );
  await page.waitForTimeout(2_000);
  await page.screenshot({ path: screenshotPath, fullPage: true });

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
      webGpuExposed: "gpu" in navigator,
      status: text("#status"),
      unsupportedVisible:
        unsupported instanceof HTMLElement && !unsupported.hidden,
      metrics: {
        display: text("#display-fps"),
        submittedSteps: text("#steps-per-second"),
        submittedDispatches: text("#dispatches-per-second"),
        gpuStep: text("#gpu-step-time"),
        gpuCapacity: text("#gpu-capacity"),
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

  const downloadPromise = page.waitForEvent("download", { timeout: 10_000 });
  await page.locator("#download-report").click();
  const download = await downloadPromise;
  await download.saveAs(benchmarkPath);
  const benchmark = JSON.parse(await readFile(benchmarkPath, "utf8"));

  const report = {
    ...result,
    consoleErrors,
    pageErrors,
    failedRequests,
    screenshotPath,
    download: {
      suggestedFilename: download.suggestedFilename(),
      savedPath: benchmarkPath,
      schemaVersion: benchmark.schemaVersion ?? null,
      sampleCount: benchmark.measurements?.sampleCount ?? null,
    },
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

  if (
    result.unsupportedVisible ||
    !result.webGpuExposed ||
    consoleErrors.length > 0 ||
    pageErrors.length > 0 ||
    failedRequests.length > 0 ||
    benchmark.schemaVersion !== 1 ||
    !(benchmark.measurements?.sampleCount > 0)
  ) {
    exitCode = 1;
  }
} finally {
  await browser.close();
}

process.exitCode = exitCode;
