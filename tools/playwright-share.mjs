/**
 * Browser regression test for the unified Share menu (Copy link / Show QR
 * code / Share…), the independent Copy setup parameters action, and the QR
 * dialog.
 *
 * Verifies in a real browser that:
 *
 *   - Copy link, Show QR code, and Share… all receive the same canonical URL;
 *   - Copy link copies the full visual Share URL;
 *   - Copy setup parameters still copies a bare setup-only payload;
 *   - the QR encodes the same URL as Copy link;
 *   - a loopback URL shows the cross-device notice;
 *   - the QR dialog's Copy link keeps working;
 *   - Share… appears only when navigator.share is available;
 *   - Web Share receives title/text/url, and AbortError is not an error;
 *   - the Open in X button and handler are gone;
 *   - menu Escape / outside-click / focus-return work;
 *   - Product and Validation both expose sharing, including a narrow viewport;
 *   - a shared URL round-trips setup and visual settings.
 *
 * Run against a running dev server:
 *   npm run dev
 *   node tools/playwright-share.mjs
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

const launchArgs = [
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
];

const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : { channel: browserChannel }),
  headless: process.env.PLAYWRIGHT_HEADLESS !== "false",
  args: launchArgs,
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

const readClipboard = (page) =>
  page.evaluate(() => navigator.clipboard.readText());

const canonicalUrl = (page) =>
  page.evaluate(() => window.__liquidMotionTest?.getCanonicalShareUrl());

const sharePayload = (page) =>
  page.evaluate(() => window.__liquidMotionTest?.getSharePayload());

const openMenu = (page) =>
  page.evaluate(() => {
    const button = document.querySelector("#share-menu-button");
    if (button instanceof HTMLButtonElement) button.click();
  });

const menuState = (page) =>
  page.evaluate(() => ({
    expanded:
      document
        .querySelector("#share-menu-button")
        ?.getAttribute("aria-expanded") ?? "",
    listHidden:
      document.querySelector("#share-menu-list") instanceof HTMLElement &&
      document.querySelector("#share-menu-list").hidden,
    webShareHidden:
      document.querySelector("#share-web-share") instanceof HTMLElement &&
      document.querySelector("#share-web-share").hidden,
  }));

let exitCode = 0;
try {
  // ---- Context A: main Product flow with clipboard access -----------------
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

  // Open in X and the old Share button are gone.
  check(
    (await page.$("#open-x-composer")) === null,
    "Open in X button is removed from the DOM",
  );
  check(
    (await page.$("#share-recipe")) === null,
    "the legacy Share button is removed from the DOM",
  );
  check(
    !(await page.evaluate(() => document.body.textContent)).includes(
      "Open in X",
    ),
    "no Open in X wording remains in the page",
  );

  // Menu starts closed.
  const initialMenu = await menuState(page);
  check(
    initialMenu.expanded === "false" && initialMenu.listHidden,
    "Share menu starts closed with aria-expanded=false",
  );

  // Copy link copies the canonical full URL.
  await openMenu(page);
  const menuAfterOpen = await menuState(page);
  check(
    menuAfterOpen.expanded === "true" && !menuAfterOpen.listHidden,
    "Share menu opens on click",
  );
  await page.click("#share-copy-link");
  const copiedUrl = await readClipboard(page);
  const canonical = await canonicalUrl(page);
  check(
    copiedUrl === canonical,
    `Copy link copies the canonical URL (${copiedUrl === canonical ? "match" : "mismatch"})`,
  );
  check(
    copiedUrl.startsWith(`${origin}/?p=`),
    "Copy link copies a URL with a ?p= payload",
  );
  const fullPayload = await sharePayload(page);
  check(
    copiedUrl === `${origin}/?p=${fullPayload}`,
    "Copy link URL carries the full visual Share payload",
  );
  const closedAfterCopy = await menuState(page);
  check(
    closedAfterCopy.expanded === "false" && closedAfterCopy.listHidden,
    "Share menu closes after selecting Copy link",
  );

  // Show QR code encodes the same URL; loopback notice is shown.
  await openMenu(page);
  await page.click("#share-show-qr");
  check(
    await page.evaluate(
      () => document.querySelector("#share-qr-dialog")?.open === true,
    ),
    "QR dialog opens via showModal",
  );
  check(
    (await page.evaluate(() => window.__liquidMotionTest?.getShareQrUrl())) ===
      canonical,
    "QR encodes the same URL as Copy link",
  );
  check(
    await page.evaluate(() => {
      const container = document.querySelector("#share-qr-container");
      return (
        container instanceof HTMLElement &&
        container.querySelector("svg") instanceof SVGElement
      );
    }),
    "QR dialog renders an inline SVG",
  );
  check(
    await page.evaluate(() => {
      const note = document.querySelector("#share-qr-loopback-note");
      return note instanceof HTMLElement && !note.hidden;
    }),
    "loopback URL shows the cross-device notice",
  );
  await page.click("#share-qr-close");
  check(
    await page.evaluate(
      () => document.querySelector("#share-qr-dialog")?.open === false,
    ),
    "QR dialog closes via the Close button",
  );
  check(
    await page.evaluate(
      () => document.activeElement?.id === "share-menu-button",
    ),
    "focus returns to the Share button after closing the QR dialog",
  );
  check(
    await page.evaluate(() => {
      const dialog = document.querySelector("#share-qr-dialog");
      const title = document.querySelector("#share-qr-title");
      return (
        dialog instanceof HTMLElement &&
        dialog.getAttribute("aria-labelledby") === "share-qr-title" &&
        title instanceof HTMLElement &&
        title.id === "share-qr-title"
      );
    }),
    "QR dialog exposes an accessible name via aria-labelledby",
  );

  // The QR capacity-error branch renders in the real dialog and keeps Copy
  // link working.
  await page.evaluate(() => window.__liquidMotionTest?.injectQrCapacityError());
  await openMenu(page);
  await page.click("#share-show-qr");
  check(
    await page.evaluate(() => {
      const note = document.querySelector("#share-qr-note");
      const container = document.querySelector("#share-qr-container");
      return (
        note instanceof HTMLElement &&
        note.textContent?.includes("too long") === true &&
        note.dataset.state === "error" &&
        container instanceof HTMLElement &&
        container.querySelector("svg") === null
      );
    }),
    "QR capacity-error branch shows the dialog error without an SVG",
  );
  await page.click("#share-qr-copy");
  check(
    (await readClipboard(page)) === canonical,
    "the QR dialog's Copy link still copies after a capacity error",
  );

  // The QR dialog's own Copy link still copies the canonical URL.
  await openMenu(page);
  await page.click("#share-show-qr");
  await page.click("#share-qr-copy");
  check(
    (await readClipboard(page)) === canonical,
    "the QR dialog's Copy link copies the same canonical URL",
  );

  // Copy setup parameters is independent and copies a bare payload.
  await page.click("#copy-setup-parameters");
  const setupPayload = await readClipboard(page);
  check(
    typeof setupPayload === "string" && setupPayload.length > 0,
    "Copy setup parameters copies a payload",
  );
  check(
    !setupPayload.includes("http") && !setupPayload.includes("?p="),
    "Copy setup parameters copies a bare payload, not a URL",
  );
  check(
    setupPayload !== fullPayload,
    "Copy setup parameters payload differs from the full visual payload",
  );

  // Menu keyboard behavior: ArrowDown opens and focuses the first item.
  await page.focus("#share-menu-button");
  await page.keyboard.press("ArrowDown");
  check(
    await page.evaluate(() => {
      const button = document.querySelector("#share-menu-button");
      const first = document.querySelector("#share-copy-link");
      return (
        button instanceof HTMLElement &&
        button.getAttribute("aria-expanded") === "true" &&
        document.activeElement === first
      );
    }),
    "ArrowDown opens the menu and focuses the first item",
  );
  // Escape closes the menu and returns focus to the button.
  await page.keyboard.press("Escape");
  check(
    await page.evaluate(() => {
      const button = document.querySelector("#share-menu-button");
      const list = document.querySelector("#share-menu-list");
      return (
        button instanceof HTMLElement &&
        button.getAttribute("aria-expanded") === "false" &&
        list instanceof HTMLElement &&
        list.hidden &&
        document.activeElement === button
      );
    }),
    "Escape closes the menu and returns focus to the Share button",
  );
  // Outside click closes the menu.
  await openMenu(page);
  await page.mouse.click(8, 8);
  check(
    (await menuState(page)).expanded === "false",
    "clicking outside closes the Share menu",
  );

  // Round-trip: change a visual setting, then restore from the shared URL.
  await page.evaluate(() => {
    const color = document.querySelector("#wax-color");
    if (color instanceof HTMLInputElement) {
      color.value = "#12ab34";
      color.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
  const roundTripPayload = await sharePayload(page);
  await page.goto(`${origin}/?p=${encodeURIComponent(roundTripPayload)}`, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady(page);
  check(
    (await sharePayload(page)) === roundTripPayload,
    "a shared URL round-trips the recipe and visual settings",
  );
  check(
    pageErrors.length === 0,
    `no page errors in Product (got ${pageErrors.join("; ")})`,
  );
  await context.close();

  // ---- Context B: Web Share API available (stubbed) -----------------------
  const shareContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await shareContext.addInitScript(() => {
    window.__shareCalls = [];
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: (data) => {
        window.__shareCalls.push(data);
        return Promise.resolve();
      },
    });
  });
  const sharePage = await shareContext.newPage();
  await sharePage.goto(productUrl, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady(sharePage);
  check(
    !(await menuState(sharePage)).webShareHidden,
    "Share… is visible when navigator.share is available",
  );
  await openMenu(sharePage);
  await sharePage.click("#share-web-share");
  const shareArgs = await sharePage.evaluate(() => window.__shareCalls);
  const shareCanonical = await canonicalUrl(sharePage);
  check(
    shareArgs.length === 1 &&
      typeof shareArgs[0]?.title === "string" &&
      typeof shareArgs[0]?.text === "string" &&
      shareArgs[0]?.url === shareCanonical,
    "Web Share receives title, text, and the canonical URL",
  );
  await shareContext.close();

  // ---- Context C: Web Share AbortError is not treated as an error ---------
  const abortContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await abortContext.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: () => Promise.reject(new DOMException("Aborted", "AbortError")),
    });
  });
  const abortPage = await abortContext.newPage();
  await abortPage.goto(productUrl, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady(abortPage);
  await openMenu(abortPage);
  await abortPage.click("#share-web-share");
  const abortStatus = await abortPage.evaluate(
    () => document.querySelector("#share-status")?.dataset.state ?? "",
  );
  check(
    abortStatus !== "error",
    "AbortError from Web Share is not reported as an error",
  );
  await abortContext.close();

  // ---- Context D: Web Share unavailable hides Share… ----------------------
  const noShareContext = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  await noShareContext.addInitScript(() => {
    Object.defineProperty(navigator, "share", {
      configurable: true,
      value: undefined,
    });
  });
  const noSharePage = await noShareContext.newPage();
  await noSharePage.goto(productUrl, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady(noSharePage);
  check(
    (await menuState(noSharePage)).webShareHidden,
    "Share… is hidden when navigator.share is unavailable",
  );
  await noShareContext.close();

  // ---- Context E: Validation and narrow viewport --------------------------
  const narrowContext = await browser.newContext({
    viewport: { width: 400, height: 780 },
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const narrowPage = await narrowContext.newPage();
  const narrowErrors = [];
  narrowPage.on("pageerror", (error) => narrowErrors.push(error.message));
  await narrowPage.goto(validationUrl, {
    waitUntil: "networkidle",
    timeout: 30_000,
  });
  await waitForReady(narrowPage);
  await openMenu(narrowPage);
  const menuBox = await narrowPage.evaluate(() => {
    const list = document.querySelector("#share-menu-list");
    if (!(list instanceof HTMLElement)) return null;
    const rect = list.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      innerWidth: window.innerWidth,
    };
  });
  check(
    menuBox !== null &&
      menuBox.left >= 0 &&
      menuBox.right <= menuBox.innerWidth,
    "Share menu stays within the viewport at a narrow width",
  );
  await narrowPage.mouse.click(5, 5);
  await openMenu(narrowPage);
  await narrowPage.click("#share-copy-link");
  check(
    (await readClipboard(narrowPage)) === (await canonicalUrl(narrowPage)),
    "Validation exposes Copy link at a narrow viewport",
  );
  await openMenu(narrowPage);
  await narrowPage.click("#share-show-qr");
  const dialogBox = await narrowPage.evaluate(() => {
    const dialog = document.querySelector("#share-qr-dialog");
    if (!(dialog instanceof HTMLDialogElement)) return null;
    const rect = dialog.getBoundingClientRect();
    return {
      left: rect.left,
      right: rect.right,
      width: rect.width,
      innerWidth: window.innerWidth,
    };
  });
  check(
    dialogBox !== null &&
      dialogBox.left >= 0 &&
      dialogBox.right <= dialogBox.innerWidth &&
      dialogBox.width <= dialogBox.innerWidth,
    "QR dialog stays within the viewport at a narrow width",
  );
  check(
    narrowErrors.length === 0,
    `no page errors in Validation (got ${narrowErrors.join("; ")})`,
  );
  await narrowContext.close();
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
  console.log("\nAll share checks passed.");
}
process.exit(exitCode);
