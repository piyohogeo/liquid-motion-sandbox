/**
 * Browser regression test for seeded thermal asymmetry.
 *
 * Verifies in a real browser that:
 *
 *   - the Product default commits `Seeded thermal` at amplitude 0.00025 with
 *     seed 1;
 *   - an out-of-range seed is rejected without committing or resetting;
 *   - while `Off`, changing the seed does not change the initial field;
 *   - `Seeded thermal` + Apply performs a state reset and changes the initial
 *     temperature field while leaving the Wax phase field (and therefore the
 *     planar interface) unchanged;
 *   - Reroll changes the seed and the initial temperature field;
 *   - re-applying a given seed reproduces the same initial temperature field;
 *   - a shared URL restores the committed mode/amplitude/seed and field; and
 *   - a schema v1 URL still decodes with explicit `Off` migration.
 *
 * Run against a running dev server:
 *   npm run dev
 *   node tools/playwright-seeded-thermal.mjs
 */

import { chromium } from "playwright";

const origin = process.env.LIQUID_MOTION_URL
  ? new URL(process.env.LIQUID_MOTION_URL).origin
  : "http://127.0.0.1:5173";
const productUrl = `${origin}/`;
const browserChannel = process.env.PLAYWRIGHT_CHANNEL ?? "chrome";
const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH;

// A known-good schema v1 payload (pre-perturbation). Kept in sync with the
// `canonical schema v1 compatibility` fixtures in
// `src/recipe/recipe-codec-boundary.test.ts`.
const CANONICAL_V1_PAYLOAD =
  "EAIAAAACAgoGZAF___VQAAAJ75Xof_hH1GaoVQOkiF_0iKOkiF2MPKAIEAAAgn5_KQ";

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

  const readSnapshot = () =>
    page.evaluate(() => ({
      config: window.__liquidMotionTest?.getSeededThermalConfig() ?? null,
      temp: window.__liquidMotionTest?.getInitialTemperatureChecksum() ?? null,
      phase: window.__liquidMotionTest?.getInitialPhaseChecksum() ?? null,
      step: window.__liquidMotionTest?.getState()?.simulationStep ?? null,
    }));

  // Applies a pending mode/amplitude/seed by dispatching the Apply button and
  // reads the resulting committed state synchronously (no frame can interleave
  // and advance the step or reinitialize the field first).
  const applyAndRead = (mode, amplitude, seed) =>
    page.evaluate(
      ({ mode: m, amplitude: a, seed: s }) => {
        const modeSelect = document.querySelector("#initial-perturbation-mode");
        const amplitudeSelect = document.querySelector(
          "#initial-perturbation-amplitude",
        );
        const seedInput = document.querySelector("#seed-input");
        if (modeSelect instanceof HTMLSelectElement) {
          modeSelect.value = m;
          modeSelect.dispatchEvent(new Event("change", { bubbles: true }));
        }
        if (amplitudeSelect instanceof HTMLSelectElement) {
          amplitudeSelect.value = String(a);
        }
        if (seedInput instanceof HTMLInputElement) {
          seedInput.value = String(s);
          seedInput.dispatchEvent(new Event("change", { bubbles: true }));
        }
        document
          .querySelector("#apply-seed-reset")
          ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
        return {
          config: window.__liquidMotionTest?.getSeededThermalConfig() ?? null,
          temp:
            window.__liquidMotionTest?.getInitialTemperatureChecksum() ?? null,
          phase: window.__liquidMotionTest?.getInitialPhaseChecksum() ?? null,
          step: window.__liquidMotionTest?.getState()?.simulationStep ?? null,
          seedValue: document.querySelector("#seed-input")?.value ?? "",
          modeValue:
            document.querySelector("#initial-perturbation-mode")?.value ?? "",
          amplitudeValue:
            document.querySelector("#initial-perturbation-amplitude")?.value ??
            "",
        };
      },
      { mode, amplitude, seed },
    );

  // ---- Product default commits Seeded thermal -----------------------------
  await page.goto(productUrl, { waitUntil: "networkidle", timeout: 30_000 });
  await waitForReady();

  const initial = await readSnapshot();
  check(
    initial.config?.mode === "seeded-thermal" &&
      initial.config?.amplitude === 0.00025,
    `Product default commits Seeded thermal at amplitude 0.00025 (got ${JSON.stringify(initial.config)})`,
  );
  check(
    initial.config?.seed === 1,
    `Product default commits seed 1 (got ${initial.config?.seed})`,
  );
  check(
    Number.isFinite(initial.temp) && Number.isFinite(initial.phase),
    "initial temperature and phase checksums are available",
  );
  const defaultChecksum = initial.temp;
  const planarPhaseChecksum = initial.phase;

  // ---- Seed input rejects out-of-range values without committing ----------
  const rejection = await page.evaluate(() => {
    const seedInput = document.querySelector("#seed-input");
    if (seedInput instanceof HTMLInputElement) {
      seedInput.value = "4294967296";
      seedInput.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const stepBefore =
      window.__liquidMotionTest?.getState()?.simulationStep ?? -1;
    document
      .querySelector("#apply-seed-reset")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return {
      stepBefore,
      stepAfter: window.__liquidMotionTest?.getState()?.simulationStep ?? -1,
      config: window.__liquidMotionTest?.getSeededThermalConfig() ?? null,
      status: document.querySelector("#seed-input-status")?.textContent ?? "",
      ariaInvalid:
        document.querySelector("#seed-input")?.getAttribute("aria-invalid") ??
        "",
    };
  });
  check(
    rejection.config?.seed === 1 && rejection.config?.mode === "seeded-thermal",
    `an out-of-range seed leaves the committed setup unchanged (got ${JSON.stringify(rejection.config)})`,
  );
  check(
    rejection.status.includes("4294967295"),
    `an out-of-range seed shows a validation error (got ${JSON.stringify(rejection.status)})`,
  );
  check(
    rejection.ariaInvalid === "true",
    "an out-of-range seed marks the input aria-invalid",
  );
  check(
    rejection.stepAfter === rejection.stepBefore,
    "an out-of-range seed does not reset the simulation",
  );

  // ---- Off: changing the seed does not change the field -------------------
  const off1 = await applyAndRead("off", "0", "99");
  check(
    off1.config?.mode === "off" && off1.config?.seed === 99,
    `Off + Apply commits seed 99 (got ${JSON.stringify(off1.config)})`,
  );
  check(
    off1.phase === planarPhaseChecksum,
    "Off leaves the initial phase field (planar Wax interface) unchanged",
  );
  const offChecksum = off1.temp;
  check(
    defaultChecksum !== offChecksum,
    "the Seeded thermal default differs from the Off initial temperature field",
  );

  const off2 = await applyAndRead("off", "0", "7");
  check(
    off2.temp === offChecksum,
    "while Off, changing the seed leaves the initial temperature field unchanged",
  );

  // ---- Seeded thermal: Apply resets and changes only temperature ----------
  const seeded1 = await applyAndRead("seeded-thermal", "0.002", "1");
  check(
    seeded1.config?.mode === "seeded-thermal" &&
      seeded1.config?.amplitude === 0.002 &&
      seeded1.config?.seed === 1,
    `Seeded thermal + Apply commits seed 1 amplitude 0.002 (got ${JSON.stringify(seeded1.config)})`,
  );
  check(
    seeded1.step === 0,
    `Apply performs a state reset (simulationStep ${seeded1.step})`,
  );
  check(
    seeded1.temp !== offChecksum,
    "Seeded thermal changes the initial temperature field",
  );
  check(
    seeded1.phase === planarPhaseChecksum,
    "Seeded thermal leaves the initial phase field (planar Wax interface) unchanged",
  );
  const seeded1Checksum = seeded1.temp;

  // ---- Reroll changes the seed and the field ------------------------------
  const reroll = await page.evaluate(() => {
    document
      .querySelector("#reroll-seed")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    return {
      config: window.__liquidMotionTest?.getSeededThermalConfig() ?? null,
      temp: window.__liquidMotionTest?.getInitialTemperatureChecksum() ?? null,
      seedValue: document.querySelector("#seed-input")?.value ?? "",
    };
  });
  const rerollSeed = Number(reroll.seedValue);
  check(
    Number.isInteger(rerollSeed) &&
      rerollSeed >= 0 &&
      rerollSeed <= 0xffffffff &&
      rerollSeed !== 1,
    `Reroll picks a new uint32 seed (got ${reroll.seedValue})`,
  );
  check(
    reroll.config?.seed === rerollSeed,
    `Reroll commits the displayed seed (got ${JSON.stringify(reroll.config)})`,
  );
  check(
    reroll.temp !== seeded1Checksum,
    "Reroll changes the initial temperature field",
  );
  const rerollChecksum = reroll.temp;

  // ---- Re-applying the same seed reproduces the field ---------------------
  const rerollReapplied = await applyAndRead(
    "seeded-thermal",
    "0.002",
    reroll.seedValue,
  );
  check(
    rerollReapplied.temp === rerollChecksum,
    "re-applying the same seed reproduces the initial temperature field",
  );
  const seed1Reapplied = await applyAndRead("seeded-thermal", "0.002", "1");
  check(
    seed1Reapplied.temp === seeded1Checksum,
    "re-applying seed 1 reproduces its initial temperature field",
  );

  // ---- Shared URL restores the committed setup ----------------------------
  const shared = await applyAndRead("seeded-thermal", "0.001", "42");
  const sharedPayload = await page.evaluate(() =>
    window.__liquidMotionTest?.getSharePayload(),
  );
  check(
    typeof sharedPayload === "string" && sharedPayload.length > 0,
    "Share payload is produced",
  );
  const sharedChecksum = shared.temp;

  await page.goto(`${origin}/?p=${encodeURIComponent(sharedPayload)}`, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady();
  const restored = await readSnapshot();
  check(
    restored.config?.mode === "seeded-thermal" &&
      restored.config?.amplitude === 0.001 &&
      restored.config?.seed === 42,
    `shared URL restores mode/amplitude/seed (got ${JSON.stringify(restored.config)})`,
  );
  check(
    restored.temp === sharedChecksum,
    "shared URL restores the same initial temperature field",
  );
  check(
    restored.phase === planarPhaseChecksum,
    "shared URL leaves the initial phase field (planar Wax interface) unchanged",
  );

  // ---- Schema v1 URL still decodes with Off migration ---------------------
  await page.goto(`${origin}/?p=${encodeURIComponent(CANONICAL_V1_PAYLOAD)}`, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady();
  const v1 = await readSnapshot();
  const v1Ui = await page.evaluate(() => ({
    mode: document.querySelector("#initial-perturbation-mode")?.value ?? "",
    amplitude:
      document.querySelector("#initial-perturbation-amplitude")?.value ?? "",
    seed: document.querySelector("#seed-input")?.value ?? "",
  }));
  check(
    v1.config?.mode === "off" &&
      v1.config?.amplitude === 0 &&
      v1.config?.seed === 1,
    `schema v1 URL migrates to Off/0/seed 1 (got ${JSON.stringify(v1.config)})`,
  );
  check(
    v1Ui.mode === "off" && v1Ui.amplitude === "0" && v1Ui.seed === "1",
    `schema v1 URL reflects Off/0/seed 1 in the controls (got ${JSON.stringify(v1Ui)})`,
  );

  // ---- Validation canonical status re-evaluates on Apply ------------------
  await page.goto(`${origin}/?debug=1`, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady();
  const canonicalDefault = await page.evaluate(
    () =>
      document.querySelector("#regression-canonical-status")?.textContent ?? "",
  );
  check(
    canonicalDefault.includes(
      "initialPerturbationMode (expected off, got seeded-thermal)",
    ),
    `Validation canonical status mentions the seeded-thermal mode by default (got ${JSON.stringify(canonicalDefault)})`,
  );
  await page.evaluate(() => {
    const mode = document.querySelector("#initial-perturbation-mode");
    if (mode instanceof HTMLSelectElement) {
      mode.value = "off";
      mode.dispatchEvent(new Event("change", { bubbles: true }));
    }
    const amplitude = document.querySelector("#initial-perturbation-amplitude");
    if (amplitude instanceof HTMLSelectElement) amplitude.value = "0";
    document
      .querySelector("#apply-seed-reset")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
  const canonicalOff = await page.evaluate(
    () =>
      document.querySelector("#regression-canonical-status")?.textContent ?? "",
  );
  check(
    !canonicalOff.includes("initialPerturbationMode"),
    `Validation canonical status drops the perturbation mode after applying Off (got ${JSON.stringify(canonicalOff)})`,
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
  console.log("\nAll seeded-thermal checks passed.");
}
process.exit(exitCode);
