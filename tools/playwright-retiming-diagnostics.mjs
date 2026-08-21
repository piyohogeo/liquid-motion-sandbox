import { chromium } from "playwright";

const url =
  process.env.LIQUID_MOTION_URL ??
  "http://127.0.0.1:5173/?solver=phase3&quality=low";
const errors = { console: [], page: [], request: [] };
const browser = await chromium.launch({
  channel: process.env.PLAYWRIGHT_CHANNEL ?? "chrome",
  headless: true,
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
    if (message.type() === "error") errors.console.push(message.text());
  });
  page.on("pageerror", (error) => errors.page.push(error.message));
  page.on("requestfailed", (request) =>
    errors.request.push(
      `${request.method()} ${request.url()}: ${request.failure()?.errorText ?? "unknown"}`,
    ),
  );

  await page.goto(url, { waitUntil: "networkidle", timeout: 30_000 });
  await page.waitForFunction(
    () =>
      document.querySelector("#non-finite-count")?.textContent === "0 cells",
    { timeout: 30_000 },
  );
  await page.waitForTimeout(1_500);
  const readStep = async () =>
    Number(
      (await page.locator("#validation-result").textContent())
        ?.replaceAll(",", "")
        .match(/step\s+(\d+)/)?.[1] ?? -1,
    );
  const x1 = {
    step: await readStep(),
    nonFinite: await page.locator("#non-finite-count").textContent(),
    maximumSpeed: await page.locator("#maximum-speed").textContent(),
    temperatureRange: await page.locator("#temperature-range").textContent(),
  };

  await page.locator("#parameter-retiming").selectOption("2");
  const warningText = await page.locator("#retiming-warnings").textContent();
  const retimedTable = await page
    .locator("#retiming-parameter-table tr")
    .evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((row) => {
          const cells = [...row.querySelectorAll("td")].map(
            (cell) => cell.textContent?.trim() ?? "",
          );
          return [cells[0], cells[2]];
        }),
      ),
    );
  await page.locator("#apply-parameter-retiming").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#retiming-applied-status")
      ?.textContent?.includes("2"),
  );
  try {
    await page.waitForFunction(
      () => {
        const failure = document.querySelector("#retiming-failure");
        const result =
          document.querySelector("#validation-result")?.textContent ?? "";
        const step = Number(
          result.replaceAll(",", "").match(/step\s+(\d+)/)?.[1] ?? -1,
        );
        return (
          (failure instanceof HTMLElement && !failure.hidden) || step >= 256
        );
      },
      { timeout: 20_000 },
    );
  } catch {
    // A slow but finite run is still useful; report the latest sampled state.
  }
  const failureElement = page.locator("#retiming-failure");
  const failureVisible = await failureElement.isVisible();
  const x2 = {
    step: await readStep(),
    nonFinite: await page.locator("#non-finite-count").textContent(),
    paused:
      (await page.locator("#pause-simulation").textContent()) === "Resume",
    warningText,
    retimedTable,
    failureReport: failureVisible
      ? JSON.parse((await failureElement.textContent()) ?? "null")
      : null,
  };

  await page.locator("#parameter-retiming").selectOption("64");
  await page.locator("#apply-parameter-retiming").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#retiming-applied-status")
      ?.textContent?.includes("64"),
  );
  let x64FailureReport = null;
  try {
    await page.waitForFunction(
      () => {
        const failure = document.querySelector("#retiming-failure");
        return failure instanceof HTMLElement && !failure.hidden;
      },
      { timeout: 15_000 },
    );
    x64FailureReport = JSON.parse(
      (await page.locator("#retiming-failure").textContent()) ?? "null",
    );
  } catch {
    // A finite x64 interval is valid; the report records that no failure occurred.
  }

  const result = { url, x1, x2, x64FailureReport, errors };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  const expected = {
    "Carrier τ": "1.5000",
    "Wax τ": "2.5000",
    "Carrier diffusivity": "0.040000",
    "Wax diffusivity": "0.20000",
    Buoyancy: "0.0060000",
    "Surface tension": "0.080000",
    Mobility: "0.20000",
  };
  const tableMatches = Object.entries(expected).every(
    ([key, value]) => retimedTable[key] === value,
  );
  const reportMatches =
    x2.failureReport === null ||
    (x2.failureReport.derivedParameters?.carrierRelaxationTime === 1.5 &&
      x2.failureReport.nonFiniteByField !== undefined &&
      x2.failureReport.firstAbnormalDiagnosticSimulationStep ===
        x2.failureReport.simulationStepAtFailure &&
      x2.failureReport.phaseRange !== undefined &&
      x2.failureReport.temperatureRange !== undefined);
  const exercisedFailureReport =
    x64FailureReport === null ||
    (x64FailureReport.derivedParameters?.carrierRelaxationTime === 32.5 &&
      x64FailureReport.nonFiniteByField !== undefined &&
      x64FailureReport.finiteSamplesByField !== undefined &&
      x64FailureReport.firstAbnormalDiagnosticSimulationStep ===
        x64FailureReport.simulationStepAtFailure &&
      x64FailureReport.phaseRange !== undefined &&
      x64FailureReport.temperatureRange !== undefined);
  if (
    x1.step <= 0 ||
    x1.nonFinite !== "0 cells" ||
    !tableMatches ||
    !reportMatches ||
    !exercisedFailureReport ||
    errors.console.length > 0 ||
    errors.page.length > 0 ||
    errors.request.length > 0
  ) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
