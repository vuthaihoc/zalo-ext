/** Nén dist/ thành file zip để đưa lên Chrome Web Store. Cùng mã nguồn thì ra đúng cùng một file. */
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { crc32, deflateRawSync } from "node:zlib";
import { clients } from "./oauth.mjs";

const pkg = JSON.parse(await readFile("package.json", "utf8")), m = JSON.parse(await readFile("dist/manifest.json", "utf8"));
const names = (await readdir("dist", { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => `${e.parentPath}/${e.name}`.replaceAll("\\", "/").replace(/^dist\//, "")).sort();
const files = await Promise.all(names.map(async (name) => ({ name, data: await readFile(`dist/${name}`) })));
// dist/ có thể đang dùng client riêng của nó; bản đưa lên Web Store phải dùng client của Web Store
const { store } = await clients();
if (m.permissions.includes("identity")) {
  if (store) m.oauth2 = { ...m.oauth2, client_id: store, scopes: ["https://www.googleapis.com/auth/drive.file"] }; else delete m.oauth2;
  files.find((f) => f.name === "manifest.json").data = Buffer.from(JSON.stringify(m, null, 2));
}

const wrong = [];
if (m.version !== pkg.version) wrong.push(`Phiên bản lệch: manifest ${m.version}, package ${pkg.version}`);
if (m.key) wrong.push("manifest có key: bản đầu tiên đưa lên Web Store không được có");
if (m.description.length > 132) wrong.push(`Mô tả dài ${m.description.length} ký tự, Web Store chỉ nhận 132`);
const needed = [m.background.service_worker, m.side_panel.default_path, m.options_ui.page, ...Object.values(m.icons), ...m.content_scripts.flatMap((c) => c.js), ...m.web_accessible_resources.flatMap((w) => w.resources)];
for (const f of needed) if (!names.includes(f)) wrong.push(`Thiếu ${f}`);
for (const f of files) if (/\.(js|css)$/.test(f.name) && f.data.includes("sourceMappingURL=")) wrong.push(`${f.name} là bản build để sửa lỗi, hãy chạy npm run build`);
if (wrong.length) { console.error(wrong.join("\n")); process.exit(1); }

const DATE = ((2026 - 1980) << 9) | (1 << 5) | 1; // ngày cố định, để build lại không ra file khác
const parts = [], index = [];
let at = 0;
for (const { name, data } of files) {
  const n = Buffer.from(name), body = deflateRawSync(data, { level: 9 }), h = Buffer.alloc(30), c = Buffer.alloc(46);
  h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(DATE, 12);
  h.writeUInt32LE(crc32(data), 14); h.writeUInt32LE(body.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(n.length, 26);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); h.copy(c, 6, 4, 30); c.writeUInt32LE(at, 42);
  parts.push(h, n, body); index.push(c, n);
  at += h.length + n.length + body.length;
}
const list = Buffer.concat(index), end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
const zip = Buffer.concat([...parts, list, end]), out = `release/${pkg.name}-${pkg.version}.zip`;
await mkdir("release", { recursive: true });
await writeFile(out, zip);
console.log(`${out}: ${files.length} file, ${Math.round(zip.length / 1024)} KB. Google Drive: ${m.oauth2 ? "đăng nhập bằng một nút" : m.permissions.includes("identity") ? "chỉ tự điền Client ID, vì không thấy OAuth client của extension" : "không có"}`);
