/**
 * Browser regression test for runtime device-loss presentation in Product.
 *
 * Verifies in a real browser that injecting a runtime device loss:
 *
 *   - shows the runtime device-loss status text, not "Unable to start";
 *   - shows the loss reason in the failure detail panel;
 *   - keeps the error status after a metrics tick (no revert to running);
 *   - disables Pause ("Reload required") and Single-step, and refuses both at
 *     the handler level;
 *   - disables "Reset state only", seed reroll, retiming apply, and the
 *     transport-scheme select while keeping the reload-based reset available;
 *   - disables every solver-mutating control (wetting, projection, thermal
 *     CFL, physical sliders, time scale, seed, pointer tool, tier change);
 *   - refuses a directly dispatched "Reset state only" without clearing the
 *     device-loss presentation or latch;
 *   - refuses directly dispatched wetting / projection / physical-slider
 *     changes without overwriting the failure wording or latch;
 *   - refuses a directly dispatched quality-tier / preset change without
 *     recreating the solver, clearing the latch, or overwriting the wording;
 *     and
 *   - applies the same reset-refusal behavior after a recreation failure.
 *
 * Run against a running dev server (`import.meta.env.DEV` enables the hook):
 *   npm run dev
 *   node tools/playwright-device-loss.mjs
 */

import { chromium } from "playwright";

const origin = process.env.LIQUID_MOTION_URL
  ? new URL(process.env.LIQUID_MOTION_URL).origin
  : "http://127.0.0.1:5173";
const productUrl = `${origin}/`;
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

  await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady();

  const statusText = () =>
    page.evaluate(() => document.querySelector("#status")?.textContent ?? "");

  const unsupportedVisible = () =>
    page.evaluate(() => {
      const unsupported = document.querySelector("#unsupported");
      return (
        unsupported instanceof HTMLElement &&
        !unsupported.hidden &&
        getComputedStyle(unsupported).display !== "none"
      );
    });

  const unsupportedReason = () =>
    page.evaluate(() => {
      const explanation = document.querySelector("#unsupported p");
      return explanation?.textContent ?? "";
    });

  const buttons = () =>
    page.evaluate(() => {
      const pause = document.querySelector("#pause-simulation");
      const step = document.querySelector("#step-simulation");
      return {
        pauseLabel: pause?.textContent?.trim() ?? "",
        pauseDisabled: pause instanceof HTMLButtonElement && pause.disabled,
        stepDisabled: step instanceof HTMLButtonElement && step.disabled,
      };
    });

  // Inject the runtime device loss through the dev hook.
  await page.evaluate(() =>
    window.__liquidMotionTest?.injectRuntimeDeviceLoss(
      "Test device-loss reason.",
    ),
  );

  const statusAfterLoss = await statusText();
  check(
    statusAfterLoss === "GPU device lost. Reload required.",
    `status shows the device-loss wording (got ${JSON.stringify(statusAfterLoss)})`,
  );
  check(
    statusAfterLoss !== "Unable to start the WebGPU workload.",
    "status is not overwritten by the startup wording",
  );
  check(await unsupportedVisible(), "failure detail panel is visible");
  check(
    (await unsupportedReason()).includes("Test device-loss reason."),
    "failure detail panel shows the loss reason",
  );

  // A metrics tick must not revert the error state or wording.
  await page.waitForTimeout(700);
  const statusAfterTick = await statusText();
  check(
    statusAfterTick === "GPU device lost. Reload required.",
    `status keeps the device-loss wording after a metrics tick (got ${JSON.stringify(statusAfterTick)})`,
  );

  let buttonState = await buttons();
  check(
    buttonState.pauseLabel === "Reload required" && buttonState.pauseDisabled,
    `Pause is disabled and reads "Reload required" (got ${JSON.stringify(buttonState.pauseLabel)})`,
  );
  check(buttonState.stepDisabled, "Single-step is disabled");

  // Reset controls: only the reload-based reset remains available.
  const reinitState = await page.evaluate(() => {
    const disabled = (id) => {
      const el = document.querySelector(id);
      return el instanceof HTMLButtonElement || el instanceof HTMLSelectElement
        ? el.disabled
        : null;
    };
    return {
      resetState: disabled("#reset-state"),
      resetSimulation: disabled("#reset-simulation"),
      rerollSeed: disabled("#reroll-seed"),
      applyRetiming: disabled("#apply-parameter-retiming"),
      transportScheme: disabled("#temperature-transport-scheme"),
    };
  });
  check(
    reinitState.resetState === true,
    '"Reset state only" is disabled during device failure',
  );
  check(
    reinitState.resetSimulation === false,
    '"Reset parameters & state" (reload) stays enabled as the recovery path',
  );
  check(
    reinitState.rerollSeed === true,
    "Seed reroll is disabled during device failure",
  );
  check(
    reinitState.applyRetiming === true,
    "Retiming apply is disabled during device failure",
  );
  check(
    reinitState.transportScheme === true,
    "Temperature transport scheme is disabled during device failure",
  );

  // Directly dispatching "Reset state only" must not clear the device-loss
  // presentation or operate the stale solver.
  await page.evaluate(() => {
    document
      .querySelector("#reset-state")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  check(
    (await statusText()) === "GPU device lost. Reload required.",
    "dispatching reset state keeps the device-loss wording",
  );
  check(
    (await page.evaluate(
      () => window.__liquidMotionTest?.getDeviceFailure() ?? false,
    )) === true,
    "dispatching reset state keeps the device-failure latch",
  );

  // Handler-level refusal: dispatching clicks must not resume or toggle pause.
  await page.evaluate(() => {
    const pause = document.querySelector("#pause-simulation");
    const step = document.querySelector("#step-simulation");
    pause?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    step?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  const stateAfterDispatch = await page.evaluate(
    () => window.__liquidMotionTest?.getState() ?? null,
  );
  check(
    stateAfterDispatch?.paused === false,
    "handler-level click dispatch does not pause or resume the simulation",
  );
  check(
    (await statusText()) === "GPU device lost. Reload required.",
    "status remains the device-loss wording after handler-level clicks",
  );

  // Every solver-mutating control is disabled while the device is failed.
  const solverControlState = await page.evaluate(() => {
    const disabled = (id) => {
      const el = document.querySelector(id);
      return el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLButtonElement
        ? el.disabled
        : null;
    };
    return {
      timeScale: disabled("#time-scale"),
      retiming: disabled("#parameter-retiming"),
      cflGuard: disabled("#temperature-cfl-guard"),
      cflTarget: disabled("#temperature-cfl-target"),
      substeps: disabled("#temperature-substeps"),
      wetting: disabled("#bottom-wetting-model"),
      projection: disabled("#wax-mass-projection-interval"),
      heaterTemperature: disabled("#heater-temperature"),
      buoyancy: disabled("#buoyancy-strength"),
      seedInput: disabled("#seed-input"),
      pointerTool: disabled("#pointer-tool"),
      qualityTier: disabled("#quality-tier"),
      veryLowPreset: disabled("#very-low-preset"),
    };
  });
  check(
    solverControlState.timeScale === true,
    "Time scale is disabled during device failure",
  );
  check(
    solverControlState.retiming === true,
    "Parameter retiming select is disabled during device failure",
  );
  check(
    solverControlState.cflGuard === true,
    "Thermal CFL guard is disabled during device failure",
  );
  check(
    solverControlState.cflTarget === true,
    "Thermal CFL target is disabled during device failure",
  );
  check(
    solverControlState.substeps === true,
    "Temperature substeps is disabled during device failure",
  );
  check(
    solverControlState.wetting === true,
    "Bottom wetting model is disabled during device failure",
  );
  check(
    solverControlState.projection === true,
    "Wax mass projection interval is disabled during device failure",
  );
  check(
    solverControlState.heaterTemperature === true,
    "Physical slider (heater temperature) is disabled during device failure",
  );
  check(
    solverControlState.buoyancy === true,
    "Physical slider (buoyancy) is disabled during device failure",
  );
  check(
    solverControlState.seedInput === true,
    "Seed input is disabled during device failure",
  );
  check(
    solverControlState.pointerTool === true,
    "Pointer tool is disabled during device failure",
  );
  check(
    solverControlState.qualityTier === true,
    "Quality tier is disabled during device failure",
  );
  check(
    solverControlState.veryLowPreset === true,
    "Very Low preset is disabled during device failure",
  );

  // Directly dispatching wetting / projection / slider changes must not
  // operate the stale solver or overwrite the device-loss presentation.
  await page.evaluate(() => {
    const wetting = document.querySelector("#bottom-wetting-model");
    if (wetting instanceof HTMLSelectElement) {
      wetting.value = "legacy";
      wetting.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const projection = document.querySelector("#wax-mass-projection-interval");
    if (projection instanceof HTMLSelectElement) {
      projection.value = "8";
      projection.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  check(
    (await statusText()) === "GPU device lost. Reload required.",
    "dispatching wetting/projection changes keeps the device-loss wording",
  );

  const heaterAfterDispatch = await page.evaluate(() => {
    const output = document.querySelector("#heater-temperature-value");
    const before = output instanceof HTMLOutputElement ? output.value : "";
    const slider = document.querySelector("#heater-temperature");
    if (slider instanceof HTMLInputElement) {
      slider.value = "1.25";
      slider.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return {
      before,
      after: output instanceof HTMLOutputElement ? output.value : "",
    };
  });
  check(
    heaterAfterDispatch.after === heaterAfterDispatch.before,
    "dispatching a physical slider input does not mutate solver-derived labels",
  );
  check(
    (await statusText()) === "GPU device lost. Reload required.",
    "status keeps the device-loss wording after slider dispatch",
  );
  check(
    (await page.evaluate(
      () => window.__liquidMotionTest?.getDeviceFailure() ?? false,
    )) === true,
    "dispatching wetting/projection/slider keeps the device-failure latch",
  );

  // A directly dispatched tier change must be refused: no solver recreation,
  // the selects roll back, and the failure presentation/latch stay intact.
  await page.evaluate(() => {
    const tier = document.querySelector("#quality-tier");
    if (tier instanceof HTMLSelectElement) {
      tier.value = "low";
      tier.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const preset = document.querySelector("#very-low-preset");
    if (preset instanceof HTMLSelectElement) {
      preset.value = "playable-preview";
      preset.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  await page.waitForTimeout(3000);
  check(
    (await page.evaluate(
      () => window.__liquidMotionTest?.getDeviceFailure() ?? false,
    )) === true,
    "tier-change dispatch keeps the device-failure latch",
  );
  check(
    (await statusText()) === "GPU device lost. Reload required.",
    "tier-change dispatch keeps the device-loss wording",
  );
  const tierAfterDispatch = await page.evaluate(() => {
    const tier = document.querySelector("#quality-tier");
    const preset = document.querySelector("#very-low-preset");
    return {
      tierValue: tier instanceof HTMLSelectElement ? tier.value : "",
      presetValue: preset instanceof HTMLSelectElement ? preset.value : "",
      tierDisabled: tier instanceof HTMLSelectElement && tier.disabled,
      presetDisabled: preset instanceof HTMLSelectElement && preset.disabled,
    };
  });
  check(
    tierAfterDispatch.tierValue === "very-low",
    `quality tier rolls back to the running tier (got ${JSON.stringify(tierAfterDispatch.tierValue)})`,
  );
  check(
    tierAfterDispatch.presetValue === "similarity-probe",
    `very-low preset rolls back to the running preset (got ${JSON.stringify(tierAfterDispatch.presetValue)})`,
  );
  check(
    tierAfterDispatch.tierDisabled === true,
    "quality tier stays disabled after the refused tier change",
  );
  check(
    tierAfterDispatch.presetDisabled === true,
    "very-low preset stays disabled after the refused tier change",
  );

  // ---- Recreation-failure regression ---------------------------------------
  await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady();
  await page.evaluate(() =>
    window.__liquidMotionTest?.injectRecreationFailure(
      "Test recreation failure.",
    ),
  );
  const recreationStatus = await statusText();
  check(
    recreationStatus === "GPU workload could not restart. Reload required.",
    `recreation failure shows the restart wording (got ${JSON.stringify(recreationStatus)})`,
  );
  const recreationResetDisabled = await page.evaluate(
    () => document.querySelector("#reset-state")?.disabled ?? null,
  );
  check(
    recreationResetDisabled === true,
    '"Reset state only" is disabled after recreation failure',
  );
  await page.evaluate(() => {
    document
      .querySelector("#reset-state")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  check(
    (await statusText()) === "GPU workload could not restart. Reload required.",
    "dispatching reset state keeps the recreation-failure wording",
  );

  const recreationControls = await page.evaluate(() => {
    const disabled = (id) => {
      const el = document.querySelector(id);
      return el instanceof HTMLInputElement ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLButtonElement
        ? el.disabled
        : null;
    };
    return {
      wetting: disabled("#bottom-wetting-model"),
      projection: disabled("#wax-mass-projection-interval"),
      heaterTemperature: disabled("#heater-temperature"),
    };
  });
  check(
    recreationControls.wetting === true,
    "Bottom wetting model is disabled after recreation failure",
  );
  check(
    recreationControls.projection === true,
    "Wax mass projection interval is disabled after recreation failure",
  );
  check(
    recreationControls.heaterTemperature === true,
    "Physical slider is disabled after recreation failure",
  );
  await page.evaluate(() => {
    const wetting = document.querySelector("#bottom-wetting-model");
    if (wetting instanceof HTMLSelectElement) {
      wetting.value = "legacy";
      wetting.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const projection = document.querySelector("#wax-mass-projection-interval");
    if (projection instanceof HTMLSelectElement) {
      projection.value = "8";
      projection.dispatchEvent(new Event("change", { bubbles: true }));
    }
  });
  check(
    (await statusText()) === "GPU workload could not restart. Reload required.",
    "dispatching wetting/projection keeps the recreation-failure wording",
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
  console.log("\nAll device-loss presentation checks passed.");
}
process.exit(exitCode);
