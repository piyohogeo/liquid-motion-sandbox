import { chromium } from "playwright";

const baseUrl =
  process.env.LIQUID_MOTION_URL ?? "http://127.0.0.1:5173/?solver=phase3";
const scheme = process.env.LIQUID_MOTION_TRANSPORT_SCHEME ?? "upwind";
const precision = process.env.LIQUID_MOTION_PRECISION ?? "f32";
const retiming = process.env.LIQUID_MOTION_RETIMING ?? "2";
const timeScale = process.env.LIQUID_MOTION_TIME_SCALE ?? "64";
const settleMs = Number(process.env.LIQUID_MOTION_SETTLE_MS ?? 5000);
const sampleMs = Number(process.env.LIQUID_MOTION_SAMPLE_MS ?? 1000);
const durationMs = Number(process.env.LIQUID_MOTION_DURATION_MS ?? 30000);

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(String(error)));

const targetUrl =
  baseUrl +
  (baseUrl.includes("?") ? "&" : "?") +
  (precision === "f16" ? "precision=f16" : "");
await page.goto(targetUrl);
await page.waitForFunction(
  () => document.querySelector("#display-fps")?.textContent?.includes("FPS"),
  undefined,
  { timeout: 20_000 },
);

if (scheme === "semi-lagrangian") {
  await page
    .locator("#temperature-transport-scheme")
    .selectOption("semi-lagrangian");
}
await page.locator("#parameter-retiming").selectOption(retiming);
await page.locator("#apply-parameter-retiming").click();
await page.locator("#temperature-cfl-guard").selectOption("on");
await page.locator("#time-scale").selectOption(timeScale);

await page.waitForTimeout(settleMs);

const capture = () =>
  page.evaluate(() => {
    const text = (selector) =>
      document.querySelector(selector)?.textContent?.trim() ?? null;
    return {
      step: text("#validation-result"),
      display: text("#display-fps"),
      steps: text("#steps-per-second"),
      dispatches: text("#dispatches-per-second"),
      gpuStep: text("#gpu-step-time"),
      passes: text("#pass-count"),
      substeps: text("#temperature-substeps-effective"),
      scheme: text("#temperature-transport-scheme"),
      maxSpeed: text("#maximum-speed"),
      nonFinite: text("#non-finite-count"),
      temperatureRange: text("#temperature-cfl-temperature-range"),
      rawDiffusion: text("#temperature-cfl-raw-diffusion"),
      rawAdvection: text("#temperature-cfl-raw-advection"),
      backtrace: text("#temperature-cfl-backtrace"),
      backtraceLifetime: text("#temperature-cfl-backtrace-lifetime"),
      departureCounts: text("#temperature-cfl-departure-counts"),
      phaseAverageTemperature: text("#phase-temperature"),
      massDrift: text("#average-density"),
    };
  });

const samples = [];
const startedAt = Date.now();
while (Date.now() - startedAt < durationMs) {
  samples.push(await capture());
  await page.waitForTimeout(sampleMs);
}

const report = {
  targetUrl,
  scheme,
  precision,
  retiming,
  timeScale,
  settleMs,
  durationMs,
  consoleErrors,
  final: await capture(),
  samples,
};
process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
await browser.close();
