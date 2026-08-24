/**
 * Browser regression test for the Product fatal-instability latch.
 *
 * Verifies in a real browser that:
 *
 *   - Product running: Pause enabled, Single-step disabled.
 *   - Product paused: Resume + Single-step enabled.
 *   - Product fatal instability (injected via the dev test hook): Resume and
 *     Single-step are refused at both the DOM (disabled) and handler level
 *     (dispatching a click on the disabled buttons does not advance the step).
 *   - Reset state only clears the latch and restores normal controls.
 *   - Validation ignores the fatal latch and keeps Resume/Single-step.
 *
 * Run against a running dev server (`import.meta.env.DEV` enables the hook):
 *   npm run dev
 *   node tools/playwright-fatal-instability.mjs
 */

import { chromium } from "playwright";

const origin = process.env.LIQUID_MOTION_URL
  ? new URL(process.env.LIQUID_MOTION_URL).origin
  : "http://127.0.0.1:5173";
const productUrl = `${origin}/`;
const validationUrl = `${origin}/?debug=1`;
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;

const failures = [];
const check = (condition, message) => {
  if (condition) {
    console.log(`  ok   ${message}`);
  } else {
    failures.push(message);
    console.log(`FAIL   ${message}`);
  }
};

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
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const waitForReady = () =>
    page.waitForFunction(
      () => {
        const fps = document.querySelector("#display-fps");
        const unsupported = document.querySelector("#unsupported");
        return (
          fps?.textContent?.includes("FPS") ||
          (unsupported instanceof HTMLElement && !unsupported.hidden)
        );
      },
      { timeout: 30_000 },
    );

  const getState = () =>
    page.evaluate(() => window.__liquidMotionTest?.getState() ?? null);

  const waitForStepAdvance = (previousStep) =>
    page.waitForFunction(
      (prev) =>
        (window.__liquidMotionTest?.getState().simulationStep ?? -1) > prev,
      previousStep,
      { timeout: 5000 },
    );

  const getButtons = () =>
    page.evaluate(() => {
      const pause = document.querySelector("#pause-simulation");
      const step = document.querySelector("#step-simulation");
      return {
        pauseLabel: pause?.textContent?.trim() ?? "",
        pauseDisabled: pause instanceof HTMLButtonElement && pause.disabled,
        stepDisabled: step instanceof HTMLButtonElement && step.disabled,
      };
    });

  // ---- Product -----------------------------------------------------------------
  await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady();

  let buttons = await getButtons();
  check(
    buttons.pauseLabel === "Pause" && !buttons.pauseDisabled,
    `Product running: Pause enabled (${buttons.pauseLabel})`,
  );
  check(buttons.stepDisabled, "Product running: Single-step disabled");

  // Normal pause -> single-step -> resume.
  await page.click("#pause-simulation");
  buttons = await getButtons();
  check(
    buttons.pauseLabel === "Resume" && !buttons.pauseDisabled,
    "Product paused: Resume enabled",
  );
  check(!buttons.stepDisabled, "Product paused: Single-step enabled");

  const beforeStep = (await getState())?.simulationStep ?? -1;
  await page.click("#step-simulation");
  await waitForStepAdvance(beforeStep);
  const afterStep = (await getState())?.simulationStep ?? -1;
  check(
    afterStep === beforeStep + 1,
    `Product paused: Single-step advances one step (${beforeStep} -> ${afterStep})`,
  );

  await page.click("#pause-simulation");
  buttons = await getButtons();
  check(
    buttons.pauseLabel === "Pause" && !buttons.pauseDisabled,
    "Product resume returns to running (Pause label)",
  );

  // Inject fatal instability via the dev hook.
  await page.evaluate(() =>
    window.__liquidMotionTest?.injectFatalInstability(),
  );
  buttons = await getButtons();
  check(
    buttons.pauseLabel === "Reset required" && buttons.pauseDisabled,
    `Product fatal: Pause disabled + "Reset required" (${buttons.pauseLabel})`,
  );
  check(buttons.stepDisabled, "Product fatal: Single-step disabled");

  const fatalState = await getState();
  check(
    fatalState?.fatalInstability === true && fatalState?.paused === true,
    "Product fatal: latch and pause are both set",
  );

  // Handler-level rejection: dispatching clicks on the disabled buttons must
  // not resume or advance the simulation.
  const stepAtFatal = fatalState?.simulationStep ?? -1;
  await page.evaluate(() => {
    const pause = document.querySelector("#pause-simulation");
    const step = document.querySelector("#step-simulation");
    pause?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    step?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  const stateAfterDispatch = await getState();
  check(
    stateAfterDispatch?.fatalInstability === true &&
      stateAfterDispatch?.paused === true,
    "Product fatal: handler-level click dispatch does not clear the latch",
  );
  check(
    stateAfterDispatch?.simulationStep === stepAtFatal,
    "Product fatal: handler-level click dispatch does not advance the step",
  );

  // Reset state only clears the latch and restores normal paused controls.
  await page.click("#reset-state");
  const stateAfterReset = await getState();
  check(
    stateAfterReset?.fatalInstability === false,
    "Product reset: fatal latch cleared",
  );
  buttons = await getButtons();
  check(
    buttons.pauseLabel === "Resume" && !buttons.pauseDisabled,
    "Product reset: Resume re-enabled (simulation stays paused)",
  );
  check(!buttons.stepDisabled, "Product reset: Single-step re-enabled");

  const stepAtReset = stateAfterReset?.simulationStep ?? -1;
  await page.click("#step-simulation");
  await waitForStepAdvance(stepAtReset);
  const stepAfterResetClick = (await getState())?.simulationStep ?? -1;
  check(
    stepAfterResetClick === stepAtReset + 1,
    `Product reset: Single-step advances again (${stepAtReset} -> ${stepAfterResetClick})`,
  );

  // ---- Validation ---------------------------------------------------------------
  await page.goto(validationUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady();

  await page.evaluate(() =>
    window.__liquidMotionTest?.injectFatalInstability(),
  );
  buttons = await getButtons();
  check(
    buttons.pauseLabel === "Resume" && !buttons.pauseDisabled,
    "Validation ignores the fatal latch: Resume enabled",
  );
  check(
    !buttons.stepDisabled,
    "Validation ignores the fatal latch: Single-step enabled",
  );

  check(
    pageErrors.length === 0,
    `no page errors (got ${pageErrors.join("; ")})`,
  );
  await context.close();
} catch (error) {
  failures.push(
    `uncaught: ${error instanceof Error ? error.stack : String(error)}`,
  );
  exitCode = 1;
} finally {
  await browser.close();
}

if (failures.length > 0) {
  console.log(`\n${failures.length} check(s) failed:`);
  for (const failure of failures) console.log(` - ${failure}`);
  exitCode = 1;
} else {
  console.log("\nAll fatal-instability checks passed.");
}
process.exit(exitCode);
