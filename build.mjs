import { cp, readFile, rm } from "node:fs/promises";
import { watch } from "node:fs";
import { context } from "esbuild";

const watching = process.argv.includes("--watch");
await rm("dist", { recursive: true, force: true });
const copy = () => cp("public", "dist", { recursive: true });
await copy();

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const common = {
  bundle: true, outdir: "dist", target: "chrome122", charset: "utf8", logLevel: "info", entryNames: "[name]",
  minify: !watching, sourcemap: watching ? "inline" : false, define: { __VERSION__: JSON.stringify(version), "process.env.NODE_ENV": watching ? '"development"' : '"production"' },
};
const builds = [
  { ...common, format: "esm", jsx: "automatic", entryPoints: ["src/app/background.ts", "src/app/offscreen.ts", "src/ui/panel.tsx", "src/ui/settings.tsx", "src/ui/library.tsx", "src/ui/old.tsx", "src/ui/ui.css"] },
  // Mã chạy trong trang Zalo không được để lộ biến ra trang
  { ...common, format: "iife", entryPoints: ["src/zalo/reader.ts", "src/zalo/bridge.ts"] },
];
for (const b of builds) {
  const c = await context(b);
  await c.rebuild();
  if (watching) await c.watch(); else await c.dispose();
}
if (watching) watch("public", { recursive: true }, () => copy().catch(console.error));
