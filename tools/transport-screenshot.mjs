import { chromium } from "playwright";

const url = "http://127.0.0.1:5173/?solver=phase3";
const scheme = process.env.LIQUID_MOTION_TRANSPORT_SCHEME ?? "upwind";
const output =
  process.env.LIQUID_MOTION_SCREENSHOT ?? "test-results/transport.png";

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
const errors = [];
page.on("console", (m) => {
  if (m.type() === "error") errors.push(m.text());
});

await page.goto(url);
await page.waitForFunction(
  () => document.querySelector("#display-fps")?.textContent?.includes("FPS"),
  undefined,
  { timeout: 15_000 },
);
if (scheme === "semi-lagrangian") {
  await page
    .locator("#temperature-transport-scheme")
    .selectOption("semi-lagrangian");
}
await page.locator("#temperature-cfl-guard").selectOption("on");
await page.waitForTimeout(8000);
await page.screenshot({ path: output, fullPage: false });
process.stdout.write(
  `${JSON.stringify({ scheme, output, consoleErrors: errors.length })}\n`,
);
await browser.close();
