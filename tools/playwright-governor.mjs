/**
 * Browser regression test for the Phase 4 submission governor.
 *
 * Verifies in a real browser that:
 *
 *   - Product (`/`) runs with the 50 ms responsiveness budget and shows no
 *     budget selector (the regression controls stay hidden);
 *   - Validation (`/?debug=1`) exposes the 5/10/15/30/50 ms plus Maximum
 *     throughput selector and applies each choice to the live governor;
 *   - Maximum throughput shows its responsiveness warning;
 *   - changing the selector never alters the shared recipe payload or the
 *     requested Time scale (pacing-only, ephemeral execution state); and
 *   - the requested-versus-achieved shortfall message renders with an
 *     approximate sustainable multiplier.
 *
 * Run against a running dev server:
 *   npm run dev
 *   node tools/playwright-governor.mjs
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

  // ---- Product: 50 ms default, no selector --------------------------------
  await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady();

  const productBudget = await page.evaluate(
    () =>
      window.__liquidMotionTest?.getGovernorInfo()
        ?.interactiveGpuBudgetMilliseconds,
  );
  check(
    productBudget === 50,
    `Product defaults to a 50 ms governor budget (got ${JSON.stringify(productBudget)})`,
  );
  const regressionControlsHidden = await page.evaluate(() => {
    const el = document.querySelector("#regression-controls");
    return el instanceof HTMLElement && el.hidden;
  });
  check(
    regressionControlsHidden,
    "Product hides the regression controls (no budget selector)",
  );

  // ---- Validation: selector applies each choice ---------------------------
  await page.goto(validationUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady();

  const selectorInfo = await page.evaluate(() => {
    const select = document.querySelector("#governor-budget");
    const controls = document.querySelector("#regression-controls");
    return {
      present: select instanceof HTMLSelectElement,
      options:
        select instanceof HTMLSelectElement
          ? Array.from(select.options).map((option) => option.value)
          : [],
      hidden: controls instanceof HTMLElement ? controls.hidden : true,
    };
  });
  check(selectorInfo.present, "Validation shows the governor budget selector");
  check(
    selectorInfo.hidden === false,
    "Validation does not hide the governor budget selector",
  );
  check(
    JSON.stringify(selectorInfo.options) ===
      JSON.stringify(["5", "10", "15", "30", "50", "max"]),
    `selector offers 5/10/15/30/50 ms and Maximum throughput (got ${JSON.stringify(selectorInfo.options)})`,
  );

  const sharePayloadBefore = await page.evaluate(() =>
    window.__liquidMotionTest?.getSharePayload(),
  );
  const timeScaleBefore = await page.evaluate(
    () => document.querySelector("#time-scale")?.value ?? "",
  );

  const setBudget = (value) =>
    page.evaluate((v) => {
      const select = document.querySelector("#governor-budget");
      if (select instanceof HTMLSelectElement) {
        select.value = v;
        select.dispatchEvent(new Event("change", { bubbles: true }));
      }
    }, value);

  const budgetCases = [
    ["5", 5],
    ["10", 10],
    ["15", 15],
    ["30", 30],
    ["50", 50],
    ["max", null],
  ];
  for (const [value, expected] of budgetCases) {
    await setBudget(value);
    await page.waitForTimeout(120);
    const applied = await page.evaluate(
      () =>
        window.__liquidMotionTest?.getGovernorInfo()
          ?.interactiveGpuBudgetMilliseconds,
    );
    check(
      applied === expected,
      `budget "${value}" applies ${expected === null ? "maximum throughput" : `${expected} ms`} (got ${JSON.stringify(applied)})`,
    );
  }

  await setBudget("max");
  await page.waitForTimeout(120);
  const maxWarningVisible = await page.evaluate(() => {
    const warning = document.querySelector("#governor-budget-warning");
    return warning instanceof HTMLElement && !warning.hidden;
  });
  check(
    maxWarningVisible,
    "Maximum throughput shows the responsiveness warning",
  );
  await setBudget("50");
  await page.waitForTimeout(120);
  const maxWarningHidden = await page.evaluate(() => {
    const warning = document.querySelector("#governor-budget-warning");
    return warning instanceof HTMLElement && warning.hidden;
  });
  check(
    maxWarningHidden,
    "the responsiveness warning hides again for a 50 ms budget",
  );

  const sharePayloadAfter = await page.evaluate(() =>
    window.__liquidMotionTest?.getSharePayload(),
  );
  check(
    sharePayloadAfter === sharePayloadBefore,
    "changing the governor budget never alters the shared recipe payload",
  );
  const timeScaleAfter = await page.evaluate(
    () => document.querySelector("#time-scale")?.value ?? "",
  );
  check(
    timeScaleAfter === timeScaleBefore,
    "changing the governor budget never alters the requested Time scale",
  );

  // ---- Maximum throughput survives a quality-tier change -------------------
  await setBudget("max");
  await page.waitForTimeout(120);
  const tierBefore = await page.evaluate(
    () => document.querySelector("#quality-tier")?.value ?? "",
  );
  const targetTier = tierBefore === "very-low" ? "low" : "very-low";
  const expectedGrid = targetTier === "low" ? "256 × 512" : "128 × 256";
  await page.evaluate((tier) => {
    const select = document.querySelector("#quality-tier");
    if (select instanceof HTMLSelectElement) {
      select.value = tier;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }, targetTier);
  await page.waitForFunction(
    (grid) => document.querySelector("#grid-size")?.textContent?.includes(grid),
    expectedGrid,
    { timeout: 30_000 },
  );
  const budgetAfterTierChange = await page.evaluate(
    () =>
      window.__liquidMotionTest?.getGovernorInfo()
        ?.interactiveGpuBudgetMilliseconds,
  );
  check(
    budgetAfterTierChange === null,
    `Maximum throughput stays null after a tier change (got ${JSON.stringify(budgetAfterTierChange)})`,
  );
  const selectorAfterTierChange = await page.evaluate(
    () => document.querySelector("#governor-budget")?.value ?? "",
  );
  check(
    selectorAfterTierChange === "max",
    `the budget selector still shows Maximum throughput after a tier change (got ${JSON.stringify(selectorAfterTierChange)})`,
  );

  // ---- Reset returns the step budget to the startup value ------------------
  await setBudget("50");
  await page.waitForTimeout(120);
  await page.waitForFunction(
    () => (window.__liquidMotionTest?.getGovernorInfo()?.stepBudget ?? 0) > 8,
    { timeout: 30_000 },
  );
  const grownBudget = await page.evaluate(
    () => window.__liquidMotionTest?.getGovernorInfo()?.stepBudget ?? 0,
  );
  // Dispatch and read synchronously so no animation frame can interleave and
  // begin re-growing the budget before it is observed.
  const budgetAfterReset = await page.evaluate(() => {
    document
      .querySelector("#reset-state")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return window.__liquidMotionTest?.getGovernorInfo()?.stepBudget ?? 0;
  });
  check(
    budgetAfterReset === 8,
    `reset state returns the step budget to the startup value (grown ${grownBudget} -> ${budgetAfterReset})`,
  );

  // ---- Shortfall message --------------------------------------------------
  await page.evaluate(() =>
    window.__liquidMotionTest?.injectPerformanceShortfall(),
  );
  const shortfall = await page.evaluate(
    () => document.querySelector("#requested-speed-status")?.textContent ?? "",
  );
  check(
    shortfall.includes("Requested x64 cannot be sustained"),
    `shortfall names the requested scale (got ${JSON.stringify(shortfall)})`,
  );
  check(
    shortfall.includes("approximately x11"),
    `shortfall shows the approximate sustainable multiplier (got ${JSON.stringify(shortfall)})`,
  );
  check(
    shortfall.includes("Reduce Time Scale for smoother motion"),
    "shortfall guides the user to lower Time scale",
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
  console.log("\nAll governor checks passed.");
}
process.exit(exitCode);
