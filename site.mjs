/** Dựng trang giới thiệu vào _site/ cho GitHub Pages. Trang chính sách lấy thẳng từ PRIVACY.md, để chỉ phải sửa một chỗ. */
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { Marked } from "marked";

const URL_ = "https://vuthaihoc.github.io/zalo-ext/", REPO = "https://github.com/vuthaihoc/zalo-ext", OUT = "_site";
/** Địa chỉ trên Chrome Web Store. Có rồi thì điền vào đây, nút Cài đặt tự đổi theo. */
const STORE = "https://chromewebstore.google.com/detail/zalokeep-pro/bgmelgmihbmnpfejejahjhfhpobnnkjk";
const CAI = STORE
  ? `<p class="cai"><a class="nut" href="${STORE}">Cài từ Chrome Web Store</a><a href="${REPO}">Xem mã nguồn</a></p>`
  : `<p class="cai"><a class="nut" href="${REPO}#c%C3%A0i">Cài từ mã nguồn</a><a href="${REPO}">Xem trên GitHub</a></p>\n  <p class="phu">Bản trên Chrome Web Store đang được chuẩn bị.</p>`;
const fill = (html, more = {}) => Object.entries({ URL: URL_, REPO, CAI, ...more }).reduce((s, [k, v]) => s.replaceAll(`{{${k}}}`, () => v), html);

/** Mã của tiêu đề, đặt giống GitHub để liên kết trong file dùng được ở cả hai nơi */
const slug = (s) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s/g, "-");
const marked = new Marked({ renderer: { heading({ tokens, depth, text }) { return `<h${depth} id="${slug(text)}">${this.parser.parseInline(tokens)}</h${depth}>\n`; } } });
const [vi, en] = (await readFile("PRIVACY.md", "utf8")).split(/\n---\n/);
if (!en) throw new Error("PRIVACY.md phải có hai phần, tiếng Việt rồi tiếng Anh, cách nhau bằng một dòng ---");
const part = (md, lang) => `<section lang="${lang}">\n${marked.parse(md).replaceAll("<table>", '<div class="bang"><table>').replaceAll("</table>", "</table></div>")}</section>`;

await rm(OUT, { recursive: true, force: true });
await mkdir(`${OUT}/privacy`, { recursive: true });
await writeFile(`${OUT}/index.html`, fill(await readFile("site/index.html", "utf8")));
await writeFile(`${OUT}/privacy/index.html`, fill(await readFile("site/privacy.html", "utf8"), { NOI_DUNG: `${part(vi, "vi")}\n${part(en, "en")}` }));
await cp("site/trang.css", `${OUT}/trang.css`);
await cp("site/anh", `${OUT}/anh`, { recursive: true });
await cp("public/icons/icon-128.png", `${OUT}/icon.png`);
await cp("docs/store/1-doc-lai.png", `${OUT}/chia-se.png`);

// Liên kết hỏng thì dừng, đừng đăng lên
const wrong = [];
for (const page of ["index.html", "privacy/index.html"]) {
  const html = await readFile(`${OUT}/${page}`, "utf8"), ids = new Set([...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]));
  if (html.includes("{{")) wrong.push(`${page}: còn chỗ chưa điền`);
  for (const [, link] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (/^https:/.test(link)) continue;
    if (link.startsWith("#")) { if (!ids.has(link.slice(1))) wrong.push(`${page}: không có mục ${link}`); continue; }
    const file = resolve(OUT, dirname(page), link), found = await stat(file).then((s) => (s.isDirectory() ? stat(join(file, "index.html")) : s)).catch(() => null);
    if (!found) wrong.push(`${page}: không có file ${link}`);
  }
}
if (wrong.length) { console.error(wrong.join("\n")); process.exit(1); }
console.log(`${OUT}/: ${(await readdir(OUT, { recursive: true })).length} mục`);
