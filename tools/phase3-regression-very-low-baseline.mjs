import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Captures N Very Low regression reports per preset and aggregates each preset
 * into its own versioned baseline fingerprint.
 *
 * Usage:
 *   node tools/phase3-regression-very-low-baseline.mjs \
 *     [--runs 3] [--duration-minutes 2] [--out-dir out/very-low]
 *
 * Produces one baseline per Very Low preset:
 *   phase3-baseline-very-low-playable-preview.json
 *   phase3-baseline-very-low-similarity-probe.json
 *
 * Very Low baselines are separate fingerprints from the Low canonical
 * baseline; they are never compared across tiers or presets.
 */

const args = process.argv.slice(2);
const argValue = (flag, fallback) => {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : fallback;
};
const runs = Number(argValue("--runs", process.env.LIQUID_MOTION_RUNS ?? 3));
const durationMinutes = String(
  argValue(
    "--duration-minutes",
    process.env.LIQUID_MOTION_DURATION_MINUTES ?? "2",
  ),
);
const outDir = path.resolve(
  argValue("--out-dir", process.env.LIQUID_MOTION_OUT_DIR ?? "out/very-low"),
);
if (!Number.isInteger(runs) || runs < 1) {
  throw new Error("--runs must be a positive integer.");
}

const scripts = {
  capture: fileURLToPath(
    new URL("./phase3-regression-capture.mjs", import.meta.url),
  ),
  baseline: fileURLToPath(
    new URL("./phase3-regression-baseline.mjs", import.meta.url),
  ),
};

const run = (script, envArgs, extraArgs = []) =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...extraArgs], {
      stdio: "inherit",
      env: {
        ...process.env,
        LIQUID_MOTION_TIER: "very-low",
        LIQUID_MOTION_TIME_SCALE: "64",
        LIQUID_MOTION_DURATION_MINUTES: durationMinutes,
        ...envArgs,
      },
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${script} exited with code ${code}`));
    });
  });

await mkdir(outDir, { recursive: true });

const presets = ["playable-preview", "similarity-probe"];
for (const preset of presets) {
  const reportPaths = [];
  for (let runIndex = 1; runIndex <= runs; runIndex += 1) {
    const reportPath = path.join(outDir, `run-${preset}-${runIndex}.json`);
    process.stdout.write(
      `Capturing ${preset} run ${runIndex}/${runs} -> ${reportPath}\n`,
    );
    await run(scripts.capture, {
      LIQUID_MOTION_PRESET: preset,
      LIQUID_MOTION_OUTPUT: reportPath,
    });
    reportPaths.push(reportPath);
  }
  const baselinePath = path.join(
    outDir,
    `phase3-baseline-very-low-${preset}.json`,
  );
  process.stdout.write(`Aggregating ${preset} baseline -> ${baselinePath}\n`);
  await run(scripts.baseline, {}, [...reportPaths, "--out", baselinePath]);
}

process.stdout.write(`${JSON.stringify({ outDir, presets, runs }, null, 2)}\n`);
