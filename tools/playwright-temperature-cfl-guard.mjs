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

  const measure = async (name) => {
    await page.waitForTimeout(1_500);
    return {
      name,
      displayFps: await page.locator("#display-fps").textContent(),
      stepsPerSecond: await page.locator("#steps-per-second").textContent(),
      gpuStepTime: await page.locator("#gpu-step-time").textContent(),
      passesPerStep: await page.locator("#pass-count").textContent(),
      fieldMemory: await page.locator("#field-memory").textContent(),
      effectiveSubsteps: await page
        .locator("#temperature-substeps-effective")
        .textContent(),
      nonFinite: await page.locator("#non-finite-count").textContent(),
    };
  };

  const samples = [await measure("x1 Auto")];
  await page.locator("#parameter-retiming").selectOption("2");
  await page.locator("#apply-parameter-retiming").click();
  samples.push(await measure("x2 Auto"));

  await page.locator("#temperature-substeps").selectOption("1");
  samples.push(await measure("x2 Manual 1"));
  for (const n of [2, 4, 8]) {
    await page.locator("#temperature-substeps").selectOption(String(n));
    samples.push(await measure(`x2 Manual ${n}`));
  }

  await page.locator("#temperature-substeps").selectOption("auto");
  await page.locator("#temperature-cfl-guard").selectOption("on");
  await page.waitForFunction(
    () =>
      document.querySelector("#temperature-cfl-worst")?.textContent !==
      "Unavailable",
    { timeout: 30_000 },
  );
  const diagnostics = {
    state: await page.locator("#temperature-cfl-state").textContent(),
    evaluated: await page.locator("#temperature-cfl-evaluated").textContent(),
    rawDiffusion: await page
      .locator("#temperature-cfl-raw-diffusion")
      .textContent(),
    rawAdvection: await page
      .locator("#temperature-cfl-raw-advection")
      .textContent(),
    rawTotal: await page.locator("#temperature-cfl-worst").textContent(),
    effective: await page.locator("#temperature-cfl-effective").textContent(),
    exceeded: await page.locator("#temperature-cfl-exceeded").textContent(),
    required: await page.locator("#temperature-cfl-required").textContent(),
    temperatureRange: await page
      .locator("#temperature-cfl-temperature-range")
      .textContent(),
    warning: await page.locator("#temperature-cfl-warning").textContent(),
  };

  await page.locator("#time-scale").selectOption("64");
  await page.waitForFunction(
    () => {
      const failure = document.querySelector("#retiming-failure");
      const text =
        document.querySelector("#validation-result")?.textContent ?? "";
      const step = Number(
        text.replaceAll(",", "").match(/step\s+(\d+)/)?.[1] ?? -1,
      );
      return (
        (failure instanceof HTMLElement && !failure.hidden) || step >= 10_500
      );
    },
    { timeout: 30_000 },
  );
  const longRun = {
    step: Number(
      ((await page.locator("#validation-result").textContent()) ?? "")
        .replaceAll(",", "")
        .match(/step\s+(\d+)/)?.[1] ?? -1,
    ),
    nonFinite: await page.locator("#non-finite-count").textContent(),
    maximumSpeed: await page.locator("#maximum-speed").textContent(),
    temperatureRange: await page
      .locator("#temperature-cfl-temperature-range")
      .textContent(),
    failureVisible: await page.locator("#retiming-failure").isVisible(),
  };

  const deterministicCheckpoint = async (diagnosticsEnabled) => {
    const checkpointPage = await browser.newPage({
      viewport: { width: 1200, height: 900 },
    });
    checkpointPage.on("console", (message) => {
      if (message.type() === "error") errors.console.push(message.text());
    });
    checkpointPage.on("pageerror", (error) => errors.page.push(error.message));
    await checkpointPage.goto(url, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await checkpointPage.waitForFunction(
      () =>
        document.querySelector("#non-finite-count")?.textContent === "0 cells",
      { timeout: 30_000 },
    );
    await checkpointPage.locator("#pause-simulation").click();
    await checkpointPage
      .locator("#temperature-cfl-guard")
      .selectOption(diagnosticsEnabled ? "on" : "off");
    await checkpointPage.locator("#reset-state").click();
    for (let step = 0; step < 64; step += 1) {
      await checkpointPage.locator("#step-simulation").click();
      await checkpointPage.waitForTimeout(25);
    }
    await checkpointPage.waitForTimeout(1_000);
    const checkpoint = {
      validation: await checkpointPage
        .locator("#validation-result")
        .textContent(),
      maximumSpeed: await checkpointPage
        .locator("#maximum-speed")
        .textContent(),
      phaseRange: await checkpointPage
        .locator("#temperature-range")
        .textContent(),
      phaseMassDrift: await checkpointPage
        .locator("#average-density")
        .textContent(),
      phaseTemperature: await checkpointPage
        .locator("#phase-temperature")
        .textContent(),
    };
    await checkpointPage.close();
    return checkpoint;
  };
  const diagnosticsTrajectory = {
    off: await deterministicCheckpoint(false),
    on: await deterministicCheckpoint(true),
  };

  const result = {
    url,
    samples,
    diagnostics,
    longRun,
    diagnosticsTrajectory,
    errors,
  };
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  const expectedPasses = [4, 5, 4, 5, 7, 11];
  const drift = (text) => Number(text?.replace("e", "E") ?? Number.NaN);
  const trajectoryMatches =
    diagnosticsTrajectory.off.validation ===
      diagnosticsTrajectory.on.validation &&
    diagnosticsTrajectory.off.maximumSpeed ===
      diagnosticsTrajectory.on.maximumSpeed &&
    diagnosticsTrajectory.off.phaseRange ===
      diagnosticsTrajectory.on.phaseRange &&
    diagnosticsTrajectory.off.phaseTemperature ===
      diagnosticsTrajectory.on.phaseTemperature &&
    Math.abs(
      drift(diagnosticsTrajectory.off.phaseMassDrift) -
        drift(diagnosticsTrajectory.on.phaseMassDrift),
    ) < 1e-6;
  if (
    samples.some(
      (sample, index) => sample.passesPerStep !== String(expectedPasses[index]),
    ) ||
    diagnostics.state !== "Observing" ||
    (longRun.step < 10_313 && !longRun.failureVisible) ||
    !trajectoryMatches ||
    errors.console.length > 0 ||
    errors.page.length > 0 ||
    errors.request.length > 0
  )
    process.exitCode = 1;
} finally {
  await browser.close();
}
