/** Ảnh bìa của video và file Office: tìm đúng khung hình, đọc đúng nội dung trang đầu. Phần vẽ thì phải có trình duyệt, không thử ở đây. */
import { describe, expect, it } from "vitest";
import { stillOf } from "../../src/core/film.ts";
import { inMemory, type Reader } from "../../src/core/reader.ts";
import type { Bytes } from "../../src/core/types.ts";
import { openZip } from "../../src/core/zip.ts";
import { extOf, groupOf, previewOf } from "../../src/library/kinds.ts";
import { openSource } from "../../src/library/source.ts";
import { THUMB, Thumbs, type Shelf } from "../../src/library/thumbs.ts";
import { readDocx, type Para } from "../../src/office/docx.ts";
import { openOffice } from "../../src/office/open.ts";
import { readPptx } from "../../src/office/pptx.ts";
import { readXlsx, showNumber } from "../../src/office/xlsx.ts";
import { parseXml } from "../../src/office/xml.ts";
import { StoreError, type Store } from "../../src/storage/store.ts";
import { Disk } from "./kit.ts";
import { noise, same } from "./seal-kit.ts";

declare const process: { getBuiltinModule(name: "node:fs"): { readFileSync(p: URL): Uint8Array }; getBuiltinModule(name: "node:zlib"): { deflateRawSync(b: Uint8Array): Uint8Array; crc32(b: Uint8Array): number } };
const { readFileSync } = process.getBuiltinModule("node:fs"), { deflateRawSync, crc32 } = process.getBuiltinModule("node:zlib");
const film = (name: string) => new Uint8Array(readFileSync(new URL(`./film/${name}.mp4`, import.meta.url))) as Bytes;
/** Đếm số byte đã đọc */
const counted = (b: Bytes) => { const r: Reader & { sum: number } = { sum: 0, size: b.length, read: async (from, to) => { const x = b.subarray(from, to); r.sum += x.length; return x; } }; return r; };

describe("Khung hình của video", () => {
  // Vị trí và cỡ của khung hình ở giây 1,2 theo ffprobe
  it.each([["dau", "avc1.64000a", 2327, 359, 0], ["cuoi", "avc1.64000a", 3427, 359, 0], ["h265", "hvc1.1.6.L30.90", 1425, 998, 0], ["vp9", "vp09.00.10.08", 1651, 1188, 0], ["av1", "av01.0.00M.08", 988, 416, 0], ["xoay", "avc1.64000a", 1188, 359, 270]])("%s: lấy đúng khung hình vẽ được một mình sau giây đầu", async (name, codec, at, size, turn) => {
    const b = film(name), s = (await stillOf(inMemory(b)))!;
    expect(s).toMatchObject({ width: 64, height: 48, turn }); expect(s.codec).toBe(codec); expect(s.data.length).toBe(size); expect(same(s.data, b.subarray(at, at + size))).toBe(true);
  });

  it("video rất lớn: chỉ đọc mục lục và một khung hình", async () => {
    // Nhét 60 MB rác vào giữa phần hình và mục lục, như một video dài
    const b = film("cuoi"), view = new DataView(b.buffer), at = (() => { let i = 0; while (String.fromCharCode(...b.subarray(i + 4, i + 8)) !== "moov") i += view.getUint32(i); return i; })(), junk = new Uint8Array(60 << 20);
    new DataView(junk.buffer).setUint32(0, junk.length); junk.set([0x66, 0x72, 0x65, 0x65], 4);
    const big = new Uint8Array(b.length + junk.length) as Bytes; big.set(b.subarray(0, at)); big.set(junk, at); big.set(b.subarray(at), at + junk.length);
    const r = counted(big); expect((await stillOf(r))!.data.length).toBe(359); expect(r.sum).toBeLessThan(5000);
  });

  it("không phải video, video cụt hay bị phá thì không ra hình, và không bao giờ treo", async () => {
    for (const b of [noise(5000), new Uint8Array(), new TextEncoder().encode("không phải video")]) expect(await stillOf(inMemory(b as Bytes)).catch(() => null)).toBeNull();
    const whole = film("dau"); expect(await stillOf(inMemory(whole.subarray(0, 1500) as Bytes)).catch(() => null)).toBeNull();
    // Đổi bừa từng byte trong mục lục: ra gì cũng được, miễn là xong nhanh
    const began = Date.now(); for (let i = 0; i < 950; i++) { const bad = whole.slice(); bad[i]! ^= 0xff; await stillOf(inMemory(bad)).catch(() => null); }
    expect(Date.now() - began).toBeLessThan(4000);
  });
});

/** Zip nhỏ, đủ để dựng file Office */
function zipOf(files: Record<string, string | Uint8Array>): Bytes {
  const parts: Uint8Array[] = [], list: Uint8Array[] = []; let at = 0;
  for (const [name, x] of Object.entries(files)) {
    const n = new TextEncoder().encode(name), raw = typeof x === "string" ? new TextEncoder().encode(x) : x, data = deflateRawSync(raw), h = new Uint8Array(30), c = new Uint8Array(46), v = new DataView(h.buffer), w = new DataView(c.buffer);
    v.setUint32(0, 0x04034b50, true); v.setUint16(8, 8, true); v.setUint32(14, crc32(raw), true); v.setUint32(18, data.length, true); v.setUint32(22, raw.length, true); v.setUint16(26, n.length, true);
    w.setUint32(0, 0x02014b50, true); c.set(h.subarray(4, 30), 6); w.setUint32(42, at, true); parts.push(h, n, data); list.push(c, n); at += 30 + n.length + data.length;
  }
  const size = list.reduce((s, x) => s + x.length, 0), e = new Uint8Array(22), v = new DataView(e.buffer); v.setUint32(0, 0x06054b50, true); v.setUint16(10, list.length / 2, true); v.setUint32(12, size, true); v.setUint32(16, at, true);
  const all = [...parts, ...list, e], out = new Uint8Array(all.reduce((s, x) => s + x.length, 0)); let i = 0; for (const x of all) { out.set(x, i); i += x.length; } return out;
}
const rels = (l: Record<string, [type: string, to: string]>) => `<?xml version="1.0"?><Relationships xmlns="r">${Object.entries(l).map(([id, [type, to]]) => `<Relationship Id="${id}" Type="http://x/${type}" Target="${to}"/>`).join("")}</Relationships>`;
const office = async (files: Record<string, string | Uint8Array>) => (await openOffice(inMemory(zipOf(files))))!;
const PNG = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

describe("Đọc zip và XML", () => {
  it("file nén phình ra quá lớn thì không đọc hết: chữ thì lấy phần đầu, ảnh thì bỏ", async () => {
    const z = (await openZip(inMemory(zipOf({ "to.xml": "<a>" + "x".repeat(5 << 20), nho: "nhỏ" }))))!;
    expect((await z.take("to.xml", 1000, true))!.length).toBe(1000); await expect(z.take("to.xml", 1000)).rejects.toThrow("quá lớn"); expect(new TextDecoder().decode((await z.take("nho", 1000))!)).toBe("nhỏ"); expect(await z.take("khong-co", 9)).toBeNull();
    expect(await openZip(inMemory(noise(3000) as Bytes))).toBeNull(); expect(await openZip(inMemory(new Uint8Array() as Bytes))).toBeNull();
  });
  it("XML: bỏ tiền tố, giải ký tự đặc biệt, bị cắt giữa chừng vẫn dùng được, không nở theo DTD", () => {
    expect(parseXml('<?xml version="1.0"?><w:a w:x="1 &amp; 2" y=\'z>\'><b/>chữ &lt;&#x1EA3;&#7843;<![CDATA[<c>]]></w:a>').kids[0]).toMatchObject({ name: "a", at: { x: "1 & 2", y: "z>" }, text: "chữ <ảả<c>", kids: [{ name: "b" }] });
    expect(parseXml("<a><b>một</b><b>hai").kids[0]!.kids.map((k) => k.text)).toEqual(["một", "hai"]);
    expect(parseXml('<!DOCTYPE a [<!ENTITY n "nnnn">]><a>&n;</a>').kids.at(-1)!.text).toBe("&n;");
  });
});

describe("Trang đầu của file Office", () => {
  const TOP = { "_rels/.rels": rels({ r1: ["officeDocument", "word/document.xml"] }) };
  const docx = (body: string, more: Record<string, string | Uint8Array> = {}) => office({ ...TOP, "word/document.xml": `<w:document><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:left="1440" w:right="1440"/></w:sectPr></w:body></w:document>`, ...more }).then((o) => readDocx(o.pack, o.main)).then((d) => d!);
  const textOf = (p: Para) => p.runs.map((r) => r.text).join("");

  it("Word: chữ, kiểu chữ theo style, danh sách đánh số, bảng, ảnh; dừng ở chỗ sang trang", async () => {
    const d = await docx(`<w:p><w:pPr><w:pStyle w:val="H1"/><w:jc w:val="center"/></w:pPr><w:r><w:t>Báo </w:t></w:r><w:del><w:r><w:t>XOÁ</w:t></w:r></w:del><w:r><w:rPr><w:b w:val="0"/><w:color w:val="C00000"/></w:rPr><w:t>giá</w:t></w:r></w:p>
      ${[1, 2].map((i) => `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="7"/></w:numPr></w:pPr><w:r><w:t>mục ${i}</w:t></w:r></w:p>`).join("")}
      <w:tbl><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="4000"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:shd w:fill="CFE8E4"/></w:tcPr><w:p><w:r><w:t>gộp</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>a</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>b</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:p><w:r><w:drawing><wp:inline><wp:extent cx="1270000" cy="635000"/><a:blip r:embed="i1"/></wp:inline></w:drawing></w:r></w:p>
      <w:p><w:r><w:br w:type="page"/><w:t>TRANG HAI</w:t></w:r></w:p><w:p><w:r><w:t>TRANG HAI</w:t></w:r></w:p>`, {
      "word/_rels/document.xml.rels": rels({ s: ["styles", "styles.xml"], n: ["numbering", "numbering.xml"], i1: ["image", "media/a.png"] }), "word/media/a.png": PNG,
      "word/styles.xml": '<w:styles><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="24"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="H0"><w:rPr><w:b/><w:rFonts w:ascii="Times New Roman"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="H1"><w:basedOn w:val="H0"/><w:rPr><w:sz w:val="40"/></w:rPr></w:style></w:styles>',
      "word/numbering.xml": '<w:numbering><w:abstractNum w:abstractNumId="3"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl></w:abstractNum><w:num w:numId="7"><w:abstractNumId w:val="3"/></w:num></w:numbering>',
    });
    expect(d).toMatchObject({ w: 612, h: 792, margin: { top: 36, left: 72, right: 72 } }); expect(JSON.stringify(d)).not.toMatch(/XOÁ|TRANG HAI/);
    expect(d.blocks[0]).toMatchObject({ align: "center", runs: [{ text: "Báo ", size: 20, bold: true, serif: true }, { text: "giá", size: 20, color: "#C00000" }] }); expect((d.blocks[0] as Para).runs[1]!.bold).toBeUndefined();
    expect(d.blocks.slice(1, 3).map((b) => textOf(b as Para))).toEqual(["1.  mục 1", "2.  mục 2"]);
    expect(d.blocks[3]).toMatchObject({ kind: "table", cols: [100, 200], rows: [[{ span: 2, fill: "#CFE8E4" }], [{ span: 1 }, { span: 1 }]] }); expect(d.blocks.find((b) => b.kind === "picture")).toMatchObject({ w: 100, h: 50 });
  });

  it("Excel: chữ dùng chung, số, ngày, phần trăm, ô gộp; đúng trang tính đầu tiên đang hiện", async () => {
    const o = await office({ "_rels/.rels": rels({ a: ["officeDocument", "/xl/workbook.xml"] }), "xl/workbook.xml": '<workbook><sheets><sheet name="ẩn" state="hidden" r:id="s0"/><sheet name="một" r:id="s1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels": rels({ s0: ["worksheet", "worksheets/a.xml"], s1: ["worksheet", "worksheets/b.xml"], t: ["sharedStrings", "sharedStrings.xml"], u: ["styles", "styles.xml"] }), "xl/sharedStrings.xml": "<sst><si><t>Tên</t></si><si><r><t>Doanh </t></r><r><t>thu</t></r></si></sst>",
      "xl/styles.xml": '<styleSheet><numFmts><numFmt numFmtId="170" formatCode="dd/mm/yyyy"/></numFmts><fonts><font/><font><b/></font></fonts><fills><fill/><fill><patternFill patternType="solid"><fgColor rgb="FFCFE8E4"/></patternFill></fill></fills><cellXfs><xf/><xf numFmtId="170"/><xf numFmtId="9"/><xf numFmtId="3"/><xf fontId="1" fillId="1"/></cellXfs></styleSheet>',
      "xl/worksheets/a.xml": "<worksheet/>", "xl/worksheets/b.xml": '<worksheet><cols><col min="2" max="2" width="20"/></cols><sheetData><row r="1"><c r="A1" t="s" s="4"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row><row r="3"><c r="A3" s="1"><v>46378</v></c><c r="B3" s="2"><v>0.25</v></c><c r="C3" s="3"><v>1234567</v></c><c r="D3" t="inlineStr"><is><t>ghi</t></is></c></row><row r="99"><c r="A99"><v>1</v></c></row></sheetData><mergeCells><mergeCell ref="A1:B1"/></mergeCells></worksheet>' });
    const s = (await readXlsx(o.pack, o.main))!; expect(s.cols.slice(0, 3)).toEqual([8.43, 20, 8.43]); expect(s.rows).toHaveLength(3); expect(s.rows[1]).toEqual([]);
    expect(s.rows[0]).toEqual([{ col: 0, span: 2, text: "Tên", bold: true, fill: "#CFE8E4" }, { col: 2, span: 1, text: "Doanh thu" }]);
    expect(s.rows[2]!.map((c) => c.text)).toEqual(["22/12/2026", "25%", "1.234.567", "ghi"]);
    expect([showNumber(0.5, 20), showNumber(0.1 + 0.2, 0), showNumber(12, 170, '0 "ngày"')]).toEqual(["12:00", "0.3", "12"]);
  });

  it("PowerPoint: ô tiêu đề lấy chỗ và cỡ chữ ở bố cục và bản mẫu, màu theo chủ đề, hình nằm trong nhóm", async () => {
    const box = (x: number, y: number, w: number, h: number) => `<a:xfrm><a:off x="${x * 12700}" y="${y * 12700}"/><a:ext cx="${w * 12700}" cy="${h * 12700}"/></a:xfrm>`;
    const o = await office({ "_rels/.rels": rels({ a: ["officeDocument", "ppt/presentation.xml"] }), "ppt/presentation.xml": '<p:presentation><p:sldIdLst><p:sldId id="256" r:id="r2"/></p:sldIdLst><p:sldSz cx="9144000" cy="5143500"/></p:presentation>', "ppt/_rels/presentation.xml.rels": rels({ r2: ["slide", "slides/slide1.xml"] }),
      "ppt/slides/slide1.xml": `<p:sld><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="ctrTitle"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>Kế hoạch</a:t></a:r></a:p></p:txBody></p:sp><p:grpSp><p:grpSpPr><a:xfrm><a:off x="1270000" y="0"/><a:ext cx="1270000" cy="1270000"/><a:chOff x="0" y="0"/><a:chExt cx="2540000" cy="2540000"/></a:xfrm></p:grpSpPr><p:pic><p:blipFill><a:blip r:embed="i"/></p:blipFill><p:spPr>${box(20, 40, 100, 60)}</p:spPr></p:pic></p:grpSp><p:sp><p:spPr>${box(0, 390, 720, 15)}<a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/></a:schemeClr></a:solidFill></p:spPr></p:sp></p:spTree></p:cSld></p:sld>`,
      "ppt/slides/_rels/slide1.xml.rels": rels({ l: ["slideLayout", "../slideLayouts/l.xml"], i: ["image", "../media/a.png"] }), "ppt/media/a.png": PNG,
      "ppt/slideLayouts/l.xml": `<p:sldLayout><p:cSld><p:spTree><p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${box(50, 60, 600, 100)}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:p><a:r><a:t>Bấm để thêm tiêu đề</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sldLayout>`, "ppt/slideLayouts/_rels/l.xml.rels": rels({ m: ["slideMaster", "../m.xml"] }),
      "ppt/m.xml": '<p:sldMaster><p:cSld><p:bg><p:bgPr><a:solidFill><a:schemeClr val="bg1"/></a:solidFill></p:bgPr></p:bg><p:spTree/></p:cSld><p:clrMap bg1="lt1" tx1="dk1" accent1="accent1"/><p:txStyles><p:titleStyle><a:lvl1pPr algn="ctr"><a:defRPr sz="4400" b="1"/></a:lvl1pPr></p:titleStyle></p:txStyles></p:sldMaster>', "ppt/_rels/m.xml.rels": rels({ t: ["theme", "theme.xml"] }),
      "ppt/theme.xml": '<a:theme><a:themeElements><a:clrScheme><a:dk1><a:sysClr val="windowText" lastClr="112233"/></a:dk1><a:lt1><a:srgbClr val="FFF8E7"/></a:lt1><a:accent1><a:srgbClr val="204080"/></a:accent1></a:clrScheme></a:themeElements></a:theme>' });
    const s = (await readPptx(o.pack, o.main))!; expect(s).toMatchObject({ w: 720, h: 405, back: "#fff8e7" }); expect(JSON.stringify(s)).not.toContain("Bấm để thêm");
    expect(s.shapes[0]).toMatchObject({ x: 50, y: 60, w: 600, h: 100, anchor: "middle", paras: [{ align: "center", runs: [{ text: "Kế hoạch", size: 44, bold: true, color: "#112233" }] }] });
    expect(s.shapes[1]).toMatchObject({ x: 110, y: 20, w: 50, h: 30 }); expect(s.shapes[1]!.image).toBeInstanceOf(Blob); expect(s.shapes[2]).toMatchObject({ y: 390, fill: "#102040" });
  });

  it("ảnh bìa có sẵn trong file thì lấy ra; file hỏng hay không phải Office thì thôi", async () => {
    const o = await office({ "_rels/.rels": rels({ a: ["officeDocument", "word/document.xml"], b: ["thumbnail", "docProps/thumbnail.png"] }), "docProps/thumbnail.png": PNG }); expect(o.cover?.size).toBe(PNG.length);
    expect(await openOffice(inMemory(zipOf({ "a.txt": "x" })))).toBeNull(); expect(await openOffice(inMemory(noise(2000) as Bytes))).toBeNull(); expect(await readDocx(o.pack, o.main)).toBeNull();
  });
});

describe("Chọn cách làm ảnh thu nhỏ", () => {
  it("theo loại và đuôi file; Office đời cũ thì chỉ có biểu tượng", () => {
    expect(["a.PDF", "b.docx", "c.xlsx", "d.pptx", "e.jpg", "f.mp4", "g.doc", "h.xls", "i.ppt", "k.zip", "khong-duoi"].map((n) => previewOf("file", n))).toEqual(["pdf", "docx", "xlsx", "pptx", "image", "video", null, null, null, null, null]);
    expect([previewOf("video", "a.bin"), previewOf("voice", "a.mp3"), extOf("a.b.XLSX"), extOf("a/b")]).toEqual(["video", null, "xlsx", ""]);
    expect(["a.doc", "a.xls", "a.ppt", "a.rar", "a.dwg"].map((n) => groupOf("file", n)).concat(groupOf("voice", "a"))).toEqual(["word", "excel", "slides", "zip", "other", "sound"]);
  });

  it("đọc từng đoạn: đoạn đã có thì không hỏi lại, thiếu thì chỉ hỏi phần thiếu", async () => {
    const d = noise(900_000), asked: [number, number][] = [], s = { part: async (_: string, a: number, b: number) => { asked.push([a, b]); return { data: new Blob([d.slice(a, b) as Bytes]), size: d.length }; } } as unknown as Store, r = (await openSource(s, "x"))!, F = 256 << 10;
    for (const [a, b] of [[0, 100], [F - 50, F + 50], [800_000, 800_010], [800_500, 801_000], [899_990, 999_999], [0, 900_000]] as const) expect(same(await r.read(a, b), d.subarray(a, b)), `${a}-${b}`).toBe(true);
    expect(asked.slice(0, 4)).toEqual([[0, F], [F, F + (32 << 10)], [800_000, 800_000 + (32 << 10)], [899_990, 900_000]]); expect(asked).toHaveLength(5); expect(asked[4]![0]).toBe(F);
    expect(await openSource(new Disk(), "khong-co")).toBeNull();
  });

  it("làm được thì cất; không làm được thì thôi không đọc lại; mất kho thì báo để lần sau thử lại", async () => {
    const kept = new Map<string, ArrayBuffer>(), shelf: Shelf = { get: async (p) => kept.get(p), put: async (p, x) => void kept.set(p, x), size: async () => 0, clear: async () => {} }, disk = new Disk({ "a.mp4": "video", "b.mp4": "hỏng" }), on = () => new AbortController().signal;
    let lost = false; const t = new Thumbs(async () => null, async () => shelf, async (_k, r) => { if (lost) throw new StoreError("network", "mất mạng"); const b = await r.read(0, 9); if (b.length > 5) throw new Error("cấu trúc lạ"); return new Uint8Array([1]).buffer; }), get = (p: string) => t.get(disk, p, on(), undefined, "video");
    lost = true; await expect(get("a.mp4")).rejects.toThrow("mất mạng"); lost = false; expect(await get("a.mp4")).toMatchObject({ small: true }); await new Promise((r) => setTimeout(r, 5)); expect([...kept.keys()]).toEqual(["a.mp4"]);
    expect(await get("b.mp4")).toBe("bare"); const n = disk.reads.length; expect(await get("b.mp4")).toBe("bare"); expect(await get("a.mp4")).toMatchObject({ small: true }); expect(disk.reads.length).toBe(n); expect(await get("c.mp4")).toBeNull(); expect(THUMB.lines).toBe(4);
  });
});
