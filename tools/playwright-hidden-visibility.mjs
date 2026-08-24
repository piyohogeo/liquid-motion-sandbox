/**
 * Regression test for the global `[hidden] { display: none !important; }`
 * contract. Verifies, in a real browser, that:
 *
 *   - a `hidden` `.metrics > div` row is not displayed and reappears with
 *     `display: flex` when the attribute is removed;
 *   - the Product (`/`) surface hides Validation-only rows while keeping the
 *     hard-failure and performance rows;
 *   - the Validation (`/?debug=1`) surface shows those rows and the regression
 *     controls;
 *   - other `hidden`-driven UI (recording download controls) still reappears
 *     when the attribute is removed.
 *
 * Run against a running dev server:
 *   npm run dev
 *   node tools/playwright-hidden-visibility.mjs
 */

import { chromium } from "playwright";

// Use only the origin of any ambient LIQUID_MOTION_URL: the Product and
// Validation URLs are constructed explicitly below so a value such as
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

    // 1. CSS contract on a synthetic row (independent of WebGPU availability).
    await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
    const contract = await page.evaluate(() => {
      const host = document.createElement("div");
      host.className = "metrics";
      const row = document.createElement("div");
      row.setAttribute("hidden", "");
      host.appendChild(row);
      document.body.appendChild(host);
      const hiddenDisplay = getComputedStyle(row).display;
      row.removeAttribute("hidden");
      const shownDisplay = getComputedStyle(row).display;
      host.remove();
      return { hiddenDisplay, shownDisplay };
    });
    check(
      contract.hiddenDisplay === "none",
      `[${width}px] hidden .metrics > div renders display: none (got ${contract.hiddenDisplay})`,
    );
    check(
      contract.shownDisplay === "flex",
      `[${width}px] removing hidden restores display: flex (got ${contract.shownDisplay})`,
    );

    const expectedVisible = (page, selector, visible, label) =>
      page
        .locator(selector)
        .isVisible()
        .then((value) =>
          check(
            value === visible,
            `[${width}px] ${label} (${selector}) is ${visible ? "visible" : "hidden"}`,
          ),
        );

    // 2. Product surface (bare URL).
    await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
    await page.waitForFunction(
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

    for (const id of [
      "maximum-speed-row",
      "temperature-range-row",
      "average-density-row",
      "total-momentum-row",
      "phase-temperature-row",
      "interface-height-row",
      "neck-width-row",
      "separation-row",
      "detached-mass-row",
      "bottom-contact-angle-row",
      "bottom-wetting-model-row",
      "bottom-wax-mass-row",
      "validation-result-row",
    ]) {
      await expectedVisible(page, `#${id}`, false, `Product validation row`);
    }
    await expectedVisible(
      page,
      "#regression-controls",
      false,
      "Product regression controls",
    );
    await expectedVisible(
      page,
      "#scenario-control",
      false,
      "Product scenario control",
    );
    await expectedVisible(
      page,
      "#record-preview",
      false,
      "Product record preview (idle)",
    );
    await expectedVisible(
      page,
      "#record-download",
      false,
      "Product record download (idle)",
    );
    await expectedVisible(
      page,
      "#record-discard",
      false,
      "Product record discard (idle)",
    );
    await expectedVisible(
      page,
      "#record-again",
      false,
      "Product record again (idle)",
    );

    for (const id of [
      "non-finite-row",
      "display-fps",
      "steps-per-second",
      "dispatches-per-second",
      "gpu-step-time",
      "gpu-capacity",
      "time-scale-metric-row",
      "target-steps-row",
      "requested-speed-row",
    ]) {
      await expectedVisible(page, `#${id}`, true, "Product performance row");
    }

    // Removing `hidden` from a real recording control must make it visible
    // again (the same path the recording flow relies on).
    const downloadToggle = await page.evaluate(() => {
      const link = document.querySelector("#record-download");
      if (!link) return { hiddenVisible: null, shownVisible: null };
      const before = getComputedStyle(link).display;
      link.removeAttribute("hidden");
      const after = getComputedStyle(link).display;
      link.setAttribute("hidden", "");
      return { before, after };
    });
    check(
      downloadToggle.before === "none",
      `[${width}px] hidden #record-download renders display: none (got ${downloadToggle.before})`,
    );
    check(
      downloadToggle.after !== "none",
      `[${width}px] removing hidden from #record-download restores display (got ${downloadToggle.after})`,
    );

    // 3. Validation surface (debug entry).
    await page.goto(validationUrl, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await page.waitForFunction(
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
    for (const id of [
      "maximum-speed-row",
      "neck-width-row",
      "separation-row",
      "validation-result-row",
      "regression-controls",
      "scenario-control",
    ]) {
      await expectedVisible(page, `#${id}`, true, "Validation row");
    }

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
  console.log("\nAll hidden-visibility checks passed.");
}
process.exit(exitCode);
