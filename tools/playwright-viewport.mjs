/**
 * Browser regression test for the Phase 4 Product simulation viewport.
 *
 * Verifies in a real browser that:
 *
 *   - Product hides the stage label and keeps the normal running-status line
 *     visually hidden (but still an accessible live region);
 *   - Product shows a compact transient shortfall notice at the viewport edge
 *     that auto-dismisses, while the panel warning remains available;
 *   - Product keeps fatal instability and device-loss wording persistently
 *     visible over the viewport (not cleared by the notice timer);
 *   - Validation keeps the stage label and continuous status visible;
 *   - behavior holds at desktop and narrow widths.
 *
 * Run against a running dev server:
 *   npm run dev
 *   node tools/playwright-viewport.mjs
 */

import { chromium } from "playwright";

// Use only the origin of any ambient LIQUID_MOTION_URL so a value such as
// `http://127.0.0.1:5173/?solver=phase3` cannot leak a `?solver=` query into
// this test (which would silently flip the diagnostics profile).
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
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 1440 ? 1000 : 844 },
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

    const viewportState = () =>
      page.evaluate(() => {
        const stageLabel = document.querySelector("#stage-label");
        const status = document.querySelector("#status");
        const notice = document.querySelector("#viewport-notice");
        return {
          stageLabelHidden:
            stageLabel instanceof HTMLElement && stageLabel.hidden,
          statusVisuallyHidden:
            status instanceof HTMLElement &&
            status.classList.contains("visually-hidden"),
          statusText: status?.textContent ?? "",
          noticeHidden: notice instanceof HTMLElement && notice.hidden,
        };
      });

    const panelWarning = () =>
      page.evaluate(
        () =>
          document.querySelector("#requested-speed-status")?.textContent ?? "",
      );

    // ---- Product: ordinary operation ---------------------------------------
    // A dev-only startup delay keeps the solver from being created yet, so the
    // synchronous viewport hide can be observed before renderInfo runs.
    // `domcontentloaded` returns after the module has executed (deferred module
    // scripts run before DOMContentLoaded) while `start()` is still awaiting
    // the injected delay.
    await page.goto(`${productUrl}?startupDelayMs=4000`, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await page.waitForTimeout(200);
    const beforeReady = await page.evaluate(() => {
      const fps = document.querySelector("#display-fps");
      const stageLabel = document.querySelector("#stage-label");
      const status = document.querySelector("#status");
      return {
        notReady: !(fps?.textContent?.includes("FPS") ?? false),
        stageLabelHidden:
          stageLabel instanceof HTMLElement && stageLabel.hidden,
        statusVisuallyHidden:
          status instanceof HTMLElement &&
          status.classList.contains("visually-hidden"),
      };
    });
    check(
      beforeReady.notReady,
      `[${width}px] the workload is not ready at the initial check`,
    );
    check(
      beforeReady.stageLabelHidden,
      `[${width}px] Product hides the stage label before ready`,
    );
    check(
      beforeReady.statusVisuallyHidden,
      `[${width}px] Product visually hides the status line before ready`,
    );
    await waitForReady();
    let state = await viewportState();
    check(state.stageLabelHidden, `[${width}px] Product hides the stage label`);
    check(
      state.statusVisuallyHidden,
      `[${width}px] Product visually hides the running status line`,
    );
    check(
      state.noticeHidden,
      `[${width}px] Product shows no shortfall notice during ordinary operation`,
    );
    const ariaRoles = await page.evaluate(() => {
      const statusEl = document.querySelector("#status");
      const noticeEl = document.querySelector("#viewport-notice");
      return {
        statusRole: statusEl?.getAttribute("role") ?? "",
        noticeRole: noticeEl?.getAttribute("role") ?? "",
        noticeAriaHidden: noticeEl?.getAttribute("aria-hidden") ?? "",
      };
    });
    check(
      ariaRoles.statusRole === "status",
      `[${width}px] the status line is the single live region`,
    );
    check(
      ariaRoles.noticeRole !== "status" &&
        ariaRoles.noticeAriaHidden === "true",
      `[${width}px] the viewport notice is visual-only (aria-hidden)`,
    );

    // ---- Product: persistent fatal instability ----------------------------
    await page.evaluate(() =>
      window.__liquidMotionTest?.injectFatalInstability(),
    );
    state = await viewportState();
    check(
      state.statusVisuallyHidden === false,
      `[${width}px] fatal instability keeps the status visible over the viewport`,
    );
    check(
      state.statusText.includes("Numerical instability detected"),
      `[${width}px] fatal instability shows its wording (got ${JSON.stringify(state.statusText)})`,
    );
    await page.waitForTimeout(4500);
    state = await viewportState();
    check(
      state.statusVisuallyHidden === false &&
        state.statusText.includes("Numerical instability detected"),
      `[${width}px] fatal instability is not auto-dismissed`,
    );

    // ---- Product: persistent device loss ----------------------------------
    await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
    await waitForReady();
    await page.evaluate(() =>
      window.__liquidMotionTest?.injectRuntimeDeviceLoss("Test device loss."),
    );
    state = await viewportState();
    check(
      state.statusVisuallyHidden === false &&
        state.statusText === "GPU device lost. Reload required.",
      `[${width}px] device loss keeps the status visible with its wording`,
    );

    // ---- Product: transient shortfall notice -------------------------------
    await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
    await waitForReady();
    await page.evaluate(() =>
      window.__liquidMotionTest?.injectPerformanceShortfall(),
    );
    state = await viewportState();
    check(
      state.noticeHidden === false,
      `[${width}px] shortfall shows the compact viewport notice`,
    );
    check(
      state.statusVisuallyHidden,
      `[${width}px] shortfall keeps the status line visually hidden`,
    );
    check(
      (await panelWarning()).includes("cannot be sustained"),
      `[${width}px] shortfall keeps the panel warning visible`,
    );
    await page.waitForTimeout(4500);
    state = await viewportState();
    check(
      state.noticeHidden,
      `[${width}px] shortfall notice auto-dismisses after a few seconds`,
    );

    // ---- Validation: continuous status copy --------------------------------
    await page.goto(validationUrl, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await waitForReady();
    state = await viewportState();
    check(
      state.stageLabelHidden === false,
      `[${width}px] Validation keeps the stage label visible`,
    );
    check(
      state.statusVisuallyHidden === false,
      `[${width}px] Validation keeps the status line visible`,
    );

    check(
      pageErrors.length === 0,
      `[${width}px] no page errors (got ${pageErrors.join("; ")})`,
    );
    await context.close();
  }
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
  console.log("\nAll viewport checks passed.");
}
process.exit(exitCode);
