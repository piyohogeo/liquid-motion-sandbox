import { writeFile } from "node:fs/promises";

import { chromium } from "playwright";

const url =
  process.env.LIQUID_MOTION_URL ?? "http://127.0.0.1:5173/?solver=phase3";
const timeScale = process.env.LIQUID_MOTION_TIME_SCALE ?? "64";
const tier = process.env.LIQUID_MOTION_TIER ?? "low";
const preset = process.env.LIQUID_MOTION_PRESET ?? "playable-preview";
const durationMinutes = Number(process.env.LIQUID_MOTION_DURATION_MINUTES ?? 2);
const maxSteps = Number(
  process.env.LIQUID_MOTION_MAX_STEPS ?? Number.POSITIVE_INFINITY,
);
const outputPath =
  process.env.LIQUID_MOTION_OUTPUT ??
  "test-results/playwright/phase3-regression-report.json";

if (tier !== "low" && tier !== "very-low") {
  throw new Error("LIQUID_MOTION_TIER must be 'low' or 'very-low'.");
}
if (preset !== "playable-preview" && preset !== "similarity-probe") {
  throw new Error(
    "LIQUID_MOTION_PRESET must be 'playable-preview' or 'similarity-probe'.",
  );
}

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
const consoleErrors = [];
page.on("console", (message) => {
  if (message.type() === "error") consoleErrors.push(message.text());
});
page.on("pageerror", (error) => consoleErrors.push(String(error)));

await page.goto(url);
await page.waitForFunction(
  () => document.querySelector("#display-fps")?.textContent?.includes("FPS"),
  undefined,
  { timeout: 20_000 },
);

// Canonical regression configuration. Bottom Wax film + 16 steps and retiming
// 1x are the product defaults; this only forces the test time scale.
await page.locator("#parameter-retiming").selectOption("1");
const applyRetiming = page.locator("#apply-parameter-retiming");
if (!(await applyRetiming.isDisabled())) {
  await applyRetiming.click();
}
await page
  .locator("#bottom-wetting-model")
  .selectOption("legacy-projection-bottom-film");
await page.locator("#wax-mass-projection-interval").selectOption("16");
await page.locator("#time-scale").selectOption(timeScale);

// Quality tier and Very Low preset. Select the preset first (a no-op while the
// tier is still Low) and then the tier, so exactly one solver recreation runs.
if (tier === "very-low") {
  await page.locator("#very-low-preset").selectOption(preset);
  await page.locator("#quality-tier").selectOption("very-low");
  await page.waitForTimeout(1_500);
}

const startedAt = Date.now();
const durationMilliseconds = durationMinutes * 60_000;
while (Date.now() - startedAt < durationMilliseconds) {
  await page.waitForTimeout(1_000);
  const step = await page.evaluate(() => {
    const text =
      document.querySelector("#validation-result")?.textContent ?? "";
    const match = text.replaceAll(",", "").match(/step\s+(\d+)/);
    return match ? Number(match[1]) : 0;
  });
  if (Number.isFinite(maxSteps) && step >= maxSteps) break;
}

const reportJson = await page.evaluate(() => {
  if (typeof window.phase3RegressionReportJson !== "function") {
    throw new Error("Regression capture hook unavailable in page.");
  }
  return window.phase3RegressionReportJson();
});
if (!reportJson) {
  throw new Error("No regression report produced.");
}
await writeFile(outputPath, `${reportJson}\n`, "utf8");
process.stdout.write(
  `${JSON.stringify({ outputPath, consoleErrors: consoleErrors.length }, null, 2)}\n`,
);
await browser.close();
