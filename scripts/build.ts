import * as esbuild from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { generateIconPng } from "./icons.ts";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = resolve(rootDir, "dist");
const isWatch = process.argv.includes("--watch");

function copyStaticAssets(): void {
  mkdirSync(resolve(distDir, "icons"), { recursive: true });
  mkdirSync(resolve(distDir, "ui"), { recursive: true });
  mkdirSync(resolve(distDir, "offscreen"), { recursive: true });

  cpSync(resolve(rootDir, "manifest.json"), resolve(distDir, "manifest.json"));
  cpSync(resolve(rootDir, "src/ui/popup.html"), resolve(distDir, "ui/popup.html"));
  cpSync(resolve(rootDir, "src/ui/sidepanel.html"), resolve(distDir, "ui/sidepanel.html"));
  cpSync(resolve(rootDir, "src/ui/panel.css"), resolve(distDir, "ui/panel.css"));
  cpSync(
    resolve(rootDir, "src/offscreen/offscreen.html"),
    resolve(distDir, "offscreen/offscreen.html"),
  );

  for (const size of [16, 48, 128]) {
    writeFileSync(resolve(distDir, `icons/icon-${size}.png`), generateIconPng(size));
  }
}

const sharedConfig: esbuild.BuildOptions = {
  bundle: true,
  sourcemap: true,
  target: "chrome120",
  logLevel: "info",
  define: {
    "process.env.NODE_ENV": '"production"',
  },
};

const esmBundles: esbuild.BuildOptions = {
  ...sharedConfig,
  format: "esm",
  entryPoints: {
    "service/background": resolve(rootDir, "src/service/background.ts"),
    "offscreen/offscreen": resolve(rootDir, "src/offscreen/offscreen.ts"),
    "ui/panel": resolve(rootDir, "src/ui/panel.ts"),
  },
  outdir: distDir,
};

const contentBundles: esbuild.BuildOptions = {
  ...sharedConfig,
  format: "iife",
  entryPoints: {
    "content/detector-main": resolve(rootDir, "src/content/detector-main.ts"),
    "content/detector-isolated": resolve(rootDir, "src/content/detector-isolated.ts"),
    "content/pager": resolve(rootDir, "src/content/pager.ts"),
    "content/video-controller": resolve(rootDir, "src/content/video-controller.ts"),
    "content/auto-scroll": resolve(rootDir, "src/content/auto-scroll.ts"),
  },
  outdir: distDir,
};

async function main(): Promise<void> {
  if (!isWatch) {
    rmSync(distDir, { recursive: true, force: true });
  }
  mkdirSync(distDir, { recursive: true });
  copyStaticAssets();

  if (isWatch) {
    const [ctx1, ctx2] = await Promise.all([
      esbuild.context(esmBundles),
      esbuild.context(contentBundles),
    ]);
    await Promise.all([ctx1.watch(), ctx2.watch()]);
    console.info("[surfkit] Watching for changes...");
    return;
  }

  await Promise.all([esbuild.build(esmBundles), esbuild.build(contentBundles)]);
  console.info("[surfkit] Build complete ->", distDir);
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
