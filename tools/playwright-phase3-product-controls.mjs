/**
 * Browser regression test for the always-visible Phase 3 behavior controls:
 * bottom contact angle and the carrier/Wax relaxation times (τ). These were
 * moved out of the Validation-only `.advanced-controls` container so the
 * Product entry shows them without a debug profile.
 *
 * Verifies in a real browser that:
 *
 *   - Product (`/`) shows all three controls, and still hides other
 *     Validation-only `.advanced-controls` (projection diagnostics, storage
 *     precision, bottom wetting model);
 *   - Validation (`/?debug=1`) shows all three controls;
 *   - moving a slider updates its output element;
 *   - a shared URL restores the contact angle and both relaxation times;
 *   - "Reset parameters & state" returns the defaults 15°, 1.00, 1.50;
 *   - a device failure disables all three controls;
 *   - the document has no duplicate element IDs; and
 *   - the controls stay within the viewport at narrow width.
 *
 * Run against a running dev server:
 *   npm run dev
 *   node tools/playwright-phase3-product-controls.mjs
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

const waitForReady = (page) =>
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

const CONTROL_IDS = [
  "bottom-contact-angle",
  "bottom-contact-angle-value",
  "carrier-relaxation-time",
  "carrier-relaxation-time-value",
  "wax-relaxation-time",
  "wax-relaxation-time-value",
];

let exitCode = 0;
try {
  // ---- Product and Validation visibility, at PC and narrow widths ---------
  for (const width of [1440, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 1440 ? 1000 : 844 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
    await waitForReady(page);

    for (const id of CONTROL_IDS) {
      check(
        await page.locator(`#${id}`).isVisible(),
        `[${width}px] Product shows #${id}`,
      );
    }
    for (const id of [
      "wax-mass-projection-state",
      "distribution-precision",
      "bottom-wetting-model",
    ]) {
      check(
        !(await page.locator(`#${id}`).isVisible()),
        `[${width}px] Product still hides advanced #${id}`,
      );
    }

    // No control overflows the viewport horizontally.
    const overflow = await page.evaluate((ids) => {
      const results = [];
      for (const id of ids) {
        const el = document.querySelector(`#${id}`);
        if (!(el instanceof HTMLElement)) continue;
        const rect = el.getBoundingClientRect();
        if (rect.left < 0 || rect.right > window.innerWidth) {
          results.push({ id, left: rect.left, right: rect.right });
        }
      }
      return results;
    }, CONTROL_IDS);
    check(
      overflow.length === 0,
      `[${width}px] controls stay within the viewport (${JSON.stringify(overflow)})`,
    );

    // No duplicate element IDs anywhere in the document.
    const duplicates = await page.evaluate(() => {
      const seen = new Set();
      const repeated = [];
      for (const el of document.querySelectorAll("[id]")) {
        if (seen.has(el.id)) repeated.push(el.id);
        seen.add(el.id);
      }
      return repeated;
    });
    check(
      duplicates.length === 0,
      `[${width}px] no duplicate element IDs (${JSON.stringify(duplicates)})`,
    );

    await page.goto(validationUrl, {
      waitUntil: "networkidle",
      timeout: 30_000,
    });
    await waitForReady(page);
    for (const id of CONTROL_IDS) {
      check(
        await page.locator(`#${id}`).isVisible(),
        `[${width}px] Validation shows #${id}`,
      );
    }
    check(
      await page.locator("#wax-mass-projection-state").isVisible(),
      `[${width}px] Validation shows the projection diagnostic`,
    );

    check(
      pageErrors.length === 0,
      `[${width}px] no page errors (got ${pageErrors.join("; ")})`,
    );
    await context.close();
  }

  // ---- Slider updates output, shared URL restores, reset restores ---------
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    deviceScaleFactor: 1,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady(page);

  await page.locator("#bottom-contact-angle").fill("45");
  check(
    (await page.locator("#bottom-contact-angle-value").textContent())?.includes(
      "45°",
    ),
    "contact-angle slider updates its output to 45°",
  );
  await page.locator("#carrier-relaxation-time").fill("0.9");
  check(
    (await page.locator("#carrier-relaxation-time-value").textContent()) ===
      "0.90",
    "carrier relaxation slider updates its output to 0.90",
  );
  await page.locator("#wax-relaxation-time").fill("1.2");
  check(
    (await page.locator("#wax-relaxation-time-value").textContent()) === "1.20",
    "wax relaxation slider updates its output to 1.20",
  );

  // The solver's committed values must reflect the slider changes. The Very
  // Low default derives each relaxation time as 0.5 + r²(τ - 0.5) with
  // r² = 0.25, so 0.9 -> 0.6 and 1.2 -> 0.675.
  const solverAfter = await page.evaluate(() => ({
    angle: window.__liquidMotionTest?.getBottomContactAngle(),
    carrier:
      window.__liquidMotionTest?.getCommittedCycleParameters()
        ?.carrierRelaxationTime,
    wax: window.__liquidMotionTest?.getCommittedCycleParameters()
      ?.waxRelaxationTime,
  }));
  const closeTo = (value, target, epsilon = 1e-9) =>
    typeof value === "number" &&
    Number.isFinite(value) &&
    Math.abs(value - target) < epsilon;
  check(
    solverAfter.angle === 45,
    `solver contact angle reflects the slider (got ${JSON.stringify(solverAfter.angle)})`,
  );
  check(
    closeTo(solverAfter.carrier, 0.6),
    `solver carrier relaxation time resolves to 0.6 on Very Low (got ${solverAfter.carrier})`,
  );
  check(
    closeTo(solverAfter.wax, 0.675),
    `solver wax relaxation time resolves to 0.675 on Very Low (got ${solverAfter.wax})`,
  );

  // "Reset parameters & state" reloads the bare Product URL to the defaults.
  await page.locator("#reset-simulation").click();
  await waitForReady(page);
  const afterReset = await page.evaluate(() => ({
    angle: document.querySelector("#bottom-contact-angle")?.value,
    carrier: document.querySelector("#carrier-relaxation-time")?.value,
    wax: document.querySelector("#wax-relaxation-time")?.value,
  }));
  check(
    afterReset.angle === "15" &&
      afterReset.carrier === "1" &&
      afterReset.wax === "1.5",
    `Reset parameters & state returns defaults 15/1.00/1.50 (got ${JSON.stringify(afterReset)})`,
  );

  // Round-trip through the shared URL restores all three values.
  await page.locator("#bottom-contact-angle").fill("45");
  await page.locator("#carrier-relaxation-time").fill("0.9");
  await page.locator("#wax-relaxation-time").fill("1.2");
  const shareUrl = await page.evaluate(() =>
    window.__liquidMotionTest?.getCanonicalShareUrl(),
  );
  await page.goto(shareUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady(page);
  const restored = await page.evaluate(() => ({
    angle: document.querySelector("#bottom-contact-angle")?.value,
    carrier: document.querySelector("#carrier-relaxation-time")?.value,
    wax: document.querySelector("#wax-relaxation-time")?.value,
  }));
  check(
    restored.angle === "45" &&
      restored.carrier === "0.9" &&
      restored.wax === "1.2",
    `shared URL restores contact angle and both relaxation times (got ${JSON.stringify(restored)})`,
  );

  // Device failure disables all three controls.
  await page.evaluate(() =>
    window.__liquidMotionTest?.injectRuntimeDeviceLoss("test"),
  );
  const disabled = await page.evaluate(() => ({
    angle: document.querySelector("#bottom-contact-angle")?.disabled,
    carrier: document.querySelector("#carrier-relaxation-time")?.disabled,
    wax: document.querySelector("#wax-relaxation-time")?.disabled,
  }));
  check(
    disabled.angle === true &&
      disabled.carrier === true &&
      disabled.wax === true,
    `device failure disables all three controls (got ${JSON.stringify(disabled)})`,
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
  console.log("\nAll phase3 product-controls checks passed.");
}
process.exit(exitCode);
