/**
 * Browser regression test for the Thermal CFL prepass pass accounting through
 * the real shared-recipe path.
 *
 * Verifies in a real browser that a Share payload with Thermal CFL diagnostics
 * ON is restored with the setting intact in both profiles, while the reported
 * passes/step matches what each profile actually dispatches:
 *
 *   - Product: the stored CFL setting is ON, passes/step is 4 (no prepass).
 *   - Validation: the same payload gives passes/step 5 (one prepass).
 *   - Re-encoding after each restore keeps the CFL setting ON.
 *
 * Run against a running dev server (`import.meta.env.DEV` enables the hook):
 *   npm run dev
 *   node tools/playwright-cfl-prepass.mjs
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

  const passesPerStep = () =>
    page.evaluate(() =>
      Number(document.querySelector("#pass-count")?.textContent ?? NaN),
    );

  const guardValue = () =>
    page.evaluate(
      () => document.querySelector("#temperature-cfl-guard")?.value ?? "",
    );

  const encodedCflEnabled = () =>
    page.evaluate(
      () =>
        window.__liquidMotionTest?.getEncodedCflDiagnosticsEnabled() ?? null,
    );

  // Programmatically apply the CFL-guard setting through the same change
  // handler the UI uses, so the solver's stored `diagnosticsEnabled` updates.
  const setCflGuard = (value) =>
    page.evaluate((next) => {
      const select = document.querySelector("#temperature-cfl-guard");
      if (!(select instanceof HTMLSelectElement)) return false;
      select.value = next;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return true;
    }, value);

  // ---- Build a real Share payload with CFL diagnostics ON --------------------
  await page.goto(validationUrl, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady();
  await setCflGuard("on");
  const payload = await page.evaluate(
    () => window.__liquidMotionTest?.getSharePayload() ?? "",
  );
  check(
    typeof payload === "string" && payload.length > 0,
    "encoded a non-empty Share payload",
  );
  check(
    (await encodedCflEnabled()) === true,
    "re-encoding the payload keeps CFL diagnostics ON",
  );

  // ---- Product: restore the payload, keep the setting, no prepass -----------
  await page.goto(`${productUrl}?p=${payload}`, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady();
  const productGuard = await guardValue();
  const productPasses = await passesPerStep();
  check(
    productGuard === "on",
    `Product restores the CFL setting as ON (got ${JSON.stringify(productGuard)})`,
  );
  check(
    Number.isFinite(productPasses) && productPasses === 4,
    `Product passes/step is 4 with CFL ON (got ${productPasses})`,
  );
  check(
    (await encodedCflEnabled()) === true,
    "Product re-encode keeps CFL diagnostics ON",
  );

  // ---- Validation: the same payload adds exactly one prepass ----------------
  await page.goto(`${validationUrl}&p=${payload}`, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady();
  const validationGuard = await guardValue();
  const validationPasses = await passesPerStep();
  check(
    validationGuard === "on",
    `Validation restores the CFL setting as ON (got ${JSON.stringify(validationGuard)})`,
  );
  check(
    Number.isFinite(productPasses) && validationPasses === productPasses + 1,
    `Validation passes/step is Product + 1 (${productPasses} -> ${validationPasses})`,
  );
  check(
    (await encodedCflEnabled()) === true,
    "Validation re-encode keeps CFL diagnostics ON",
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
  console.log("\nAll CFL-prepass accounting checks passed.");
}
process.exit(exitCode);
