import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { chromium } from "playwright";

const applicationUrl =
  process.env.LIQUID_MOTION_URL ??
  "http://127.0.0.1:5173/?solver=phase3&quality=low";
const outputDirectory = path.resolve("test-results", "playwright");
const reportPath = path.join(outputDirectory, "phase3-retiming-smoke.json");
const screenshotPath = path.join(outputDirectory, "phase3-retiming-smoke.png");
const consoleErrors = [];
const pageErrors = [];
const failedRequests = [];

const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
  headless: process.env.PLAYWRIGHT_HEADLESS !== "false",
  args: [
    "--disable-background-timer-throttling",
    "--disable-renderer-backgrounding",
  ],
});

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1000 },
  });
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("requestfailed", (request) =>
    failedRequests.push(
      `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown failure"}`,
    ),
  );
  await page.goto(applicationUrl, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await page.waitForFunction(
    () =>
      document.querySelector("#non-finite-count")?.textContent === "0 cells",
    { timeout: 30_000 },
  );
  const provisionalDefaults = await page.evaluate(() => {
    const value = (selector) => document.querySelector(selector)?.value ?? null;
    return {
      heaterPosition: value("#heater-position"),
      heaterWidth: value("#heater-width"),
      heaterTemperature: value("#heater-temperature"),
      heaterResponseTime: value("#heater-response-time"),
      sideTemperature: value("#side-temperature"),
      coolingResponseTime: value("#cooling-response-time"),
      carrierThermalDiffusivity: value("#thermal-diffusivity"),
      waxThermalDiffusivity: value("#wax-thermal-diffusivity"),
      buoyancyStrength: value("#buoyancy-strength"),
      surfaceTension: value("#surface-tension"),
      bottomContactAngle: value("#bottom-contact-angle"),
      carrierRelaxationTime: value("#carrier-relaxation-time"),
      waxRelaxationTime: value("#wax-relaxation-time"),
    };
  });

  const table = () =>
    page.locator("#retiming-parameter-table tr").evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((row) => {
          const cells = [...row.querySelectorAll("td")].map(
            (cell) => cell.textContent?.trim() ?? "",
          );
          return [cells[0], { base: cells[1], retimed: cells[2] }];
        }),
      ),
    );

  const baseline = await table();
  await page.locator("#parameter-retiming").selectOption("2");
  const pending2x = await table();
  await page.locator("#time-scale").selectOption("2");
  const combinedWarningShown = (
    await page.locator("#retiming-warnings li").allTextContents()
  ).includes("both Time scale and Parameter retiming are active");
  await page.locator("#time-scale").selectOption("1");
  await page.locator("#apply-parameter-retiming").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#retiming-applied-status")
      ?.textContent?.includes("2×"),
  );
  await page.waitForTimeout(500);
  const applied2xStep = Number(
    (await page.locator("#validation-result").textContent())
      ?.replaceAll(",", "")
      .match(/step\s+(\d+)/)?.[1] ?? -1,
  );
  const applied2x = await table();

  await page.locator("#parameter-retiming").selectOption("64");
  const pending64x = await table();
  const warnings64x = await page
    .locator("#retiming-warnings li")
    .allTextContents();
  await page.locator("#apply-parameter-retiming").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#retiming-applied-status")
      ?.textContent?.includes("64×"),
  );

  let automaticallyPaused = false;
  try {
    await page.waitForFunction(
      () =>
        !(
          document.querySelector("#retiming-failure") instanceof HTMLElement &&
          document.querySelector("#retiming-failure").hidden
        ),
      { timeout: 10_000 },
    );
    automaticallyPaused =
      (await page.locator("#pause-simulation").textContent()) === "Resume";
  } catch {
    // A finite short 64x run is valid; the smoke records that no failure occurred.
  }
  const failureRecord = await page.locator("#retiming-failure").textContent();

  await page.locator("#reset-state").click();
  await page.locator("#parameter-retiming").selectOption("1");
  await page.locator("#apply-parameter-retiming").click();
  if ((await page.locator("#pause-simulation").textContent()) === "Resume") {
    await page.locator("#pause-simulation").click();
  }
  await page.waitForTimeout(1_000);
  const returned1x = await table();
  const finalNonFinite = await page.locator("#non-finite-count").textContent();
  const finalStatus = await page
    .locator("#retiming-applied-status")
    .textContent();
  await mkdir(outputDirectory, { recursive: true });
  await page.locator("#parameter-retiming").scrollIntoViewIfNeeded();
  await page.screenshot({ path: screenshotPath, fullPage: true });

  const report = {
    applicationUrl,
    provisionalDefaults,
    baseline,
    pending2x,
    combinedWarningShown,
    applied2x,
    applied2xStep,
    pending64x,
    warnings64x,
    automaticallyPaused,
    failureRecord: failureRecord ? JSON.parse(failureRecord) : null,
    returned1x,
    finalNonFinite,
    finalStatus,
    consoleErrors,
    pageErrors,
    failedRequests,
    screenshotPath,
  };
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  process.stdout.write(
    `${JSON.stringify({ ...report, reportPath }, null, 2)}\n`,
  );

  const baselineIdentity = Object.values(baseline).every(
    ({ base, retimed }) => base === retimed,
  );
  const returnedIdentity = Object.values(returned1x).every(
    ({ base, retimed }) => base === retimed,
  );
  const twoXCorrect =
    pending2x["Carrier diffusivity"]?.retimed === "0.040000" &&
    pending2x["Buoyancy"]?.retimed === "0.0060000" &&
    pending2x["Carrier τ"]?.retimed === "1.5000";
  const sixtyFourXUnclamped =
    pending64x["Carrier diffusivity"]?.retimed === "1.2800" &&
    pending64x["Buoyancy"]?.retimed === "6.1440" &&
    pending64x["Surface tension"]?.retimed === "81.920" &&
    pending64x["Mobility"]?.retimed === "6.4000";
  if (
    JSON.stringify(provisionalDefaults) !==
      JSON.stringify({
        heaterPosition: "0.5",
        heaterWidth: "0.7",
        heaterTemperature: "1",
        heaterResponseTime: "0",
        sideTemperature: "0.4",
        coolingResponseTime: "0",
        carrierThermalDiffusivity: "0.02",
        waxThermalDiffusivity: "0.1",
        buoyancyStrength: "0.0015",
        surfaceTension: "0.02",
        bottomContactAngle: "15",
        carrierRelaxationTime: "1",
        waxRelaxationTime: "1.5",
      }) ||
    !baselineIdentity ||
    !returnedIdentity ||
    !twoXCorrect ||
    !combinedWarningShown ||
    applied2xStep <= 0 ||
    !sixtyFourXUnclamped ||
    finalStatus !== "Applied: 1× baseline" ||
    finalNonFinite !== "0 cells" ||
    consoleErrors.length > 0 ||
    pageErrors.length > 0 ||
    failedRequests.length > 0
  ) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
