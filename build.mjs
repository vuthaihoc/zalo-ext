import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { watch } from "node:fs";
import { context } from "esbuild";
import { clients } from "./oauth.mjs";

const watching = process.argv.includes("--watch");
/** Thêm --no-drive để build không có kho Google Drive, và không xin quyền identity. */
const drive = !process.argv.includes("--no-drive");
const clientId = drive ? (await clients()).dist : undefined;
await rm("dist", { recursive: true, force: true });
const copy = async () => {
  await cp("public", "dist", { recursive: true });
  if (!drive) return;
  const m = JSON.parse(await readFile("public/manifest.json", "utf8"));
  m.permissions.push("identity"); // đăng nhập Google
  m.description = m.description.replace("trên máy bạn hoặc", "trên máy bạn, Google Drive hoặc");
  if (clientId) m.oauth2 = { client_id: clientId, scopes: ["https://www.googleapis.com/auth/drive.file"] };
  await writeFile("dist/manifest.json", JSON.stringify(m, null, 2));
};
await copy();

const { version } = JSON.parse(await readFile("package.json", "utf8"));
const common = {
  bundle: true, outdir: "dist", target: "chrome122", charset: "utf8", logLevel: "info", entryNames: "[name]",
  minify: !watching, sourcemap: watching ? "inline" : false, define: { __VERSION__: JSON.stringify(version), __DRIVE__: String(drive), "process.env.NODE_ENV": watching ? '"development"' : '"production"' },
};
const builds = [
  { ...common, format: "esm", jsx: "automatic", entryPoints: ["src/app/background.ts", "src/app/offscreen.ts", "src/ui/panel.tsx", "src/ui/settings.tsx", "src/ui/library.tsx", "src/ui/old.tsx", "src/ui/library/thumb.ts", "src/ui/ui.css"] },
  // Mã chạy trong trang Zalo không được để lộ biến ra trang
  { ...common, format: "iife", entryPoints: ["src/zalo/reader.ts", "src/zalo/bridge.ts"] },
];
for (const b of builds) {
  const c = await context(b);
  await c.rebuild();
  if (watching) await c.watch(); else await c.dispose();
}
if (watching) watch("public", { recursive: true }, () => copy().catch(console.error));
