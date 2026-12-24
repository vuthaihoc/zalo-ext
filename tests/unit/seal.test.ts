import { beforeAll, describe, expect, it } from "vitest";
import { Damaged, keysOf, openBlob, openName, plainSize, sealBlob, sealedSize, sealName, type Keys } from "../../src/seal/rclone.ts";
import { CODE, noise, OTHER, same } from "./seal-kit.ts";

const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());
const SIZES = [0, 1, 15, 16, 65535, 65536, 65537, 131072, 1048575, 1048576, 1048577, 3 * 1048576 + 17];
let k: Keys;
beforeAll(async () => { k = await keysOf(CODE); });

describe("Định dạng rclone crypt", () => {
  // Các mẫu này do rclone 1.69.1 tạo ra (tên) hoặc đọc được (nội dung). Đổi thư viện mà test này hỏng nghĩa là kho cũ không mở được nữa.
  it("ra đúng các mẫu đã đối chiếu với rclone", async () => {
    const names = {
      "999": "IbodXOXWTC8F3hsoUv42yw", conversations: "VjN_OvNF8D5xhAalxAjnoQ", "g_1__nhom-gia-dinh": "mNGZ6UKR-h7RkZFzOWLRfVdBUtz1VfNwqJJYxdu-YLc", "2026-12-22.json": "ACG4m-nDe8GB9YsxN3KWZw",
      "Thông báo nghỉ lễ.pdf": "g_sPb3WA33VRTSRbh_CuxA7S-mgzcMCmmtgjQPnOYOA",
      ["n".repeat(175)]: "V0cuCGRRBS3XGdalZQnVySMAtTwcPNTljC3rmAhYgf8S49wAifTyrKPXAKuF_Fm1dLBCJ4CZRZljq0xpmJWCWzd6VlNwMpeIUjdGNoJCpu274Cvt3zudMkvC_P00ZL4s5CfQ4PXHbauqofLH0RZEtWbQJ_ltjChDFSshWxPbgtjdcYIhVN1ClTumNsR0IIv-07yYrKys2vOlGSgTkfAN0ih6Nw5_9U7q1U6Pek82L44",
    };
    for (const [name, sealed] of Object.entries(names)) { expect(sealName(k, name)).toBe(sealed); expect(openName(k, sealed)).toBe(name); }
    const file = new Blob([Uint8Array.from(atob("UkNMT05FAACLUF22dKn2UKA8+m2meCy/9b2YHqjjPFRGmIDHSMl/5vbUxH9a9Bygwb8k9cQg+vrQ/LXUHw7h2g0="), (c) => c.charCodeAt(0))]);
    expect(await (await openBlob(k, "999/conversations/g_1__nhom/info.json", file)).text()).toBe('{"name":"Nhóm"}\n');
    expect(k.id).toBe("0f692bcd73ce8f33");
  });

  it("tên đi và về đúng, tên lạ thì trả null", async () => {
    for (let n = 1; n <= 255; n++) { const name = "a".repeat(n); expect(openName(k, sealName(k, name))).toBe(name); }
    for (const n of ["ảnh 👍.jpg", "\ufeffđầu dòng", "a-v2026-12-22-140000-123.pdf", "g_1__nhóm"]) expect(openName(k, sealName(k, n))).toBe(n);
    for (const n of ["", "_khochat.json", ".DS_Store", "999", "backup.json", "IbodXOXWTC8F3hsoUv42yw.crswap", "AAAAAAAAAAAAAAAAAAAAAA", "x".repeat(4000)]) expect(openName(k, n)).toBeNull();
    const other = await keysOf(OTHER);
    expect(other.id).not.toBe(k.id); expect(openName(other, sealName(k, "conversations"))).toBeNull();
  });

  it("nội dung đi và về đúng ở mọi cỡ quanh ranh giới khối, cỡ tính ngược đúng", async () => {
    for (const n of SIZES) {
      const plain = noise(n), sealed = await sealBlob(k, "a/b.jpg", new Blob([plain]));
      expect(sealed.size).toBe(sealedSize(n)); expect(plainSize(sealed.size)).toBe(n);
      const back = await openBlob(k, "a/b.jpg", sealed, "image/jpeg");
      expect(back.type).toBe("image/jpeg"); expect(same(await bytes(back), plain)).toBe(true);
    }
    for (let n = 0; n < 200_000; n += 37) expect(plainSize(sealedSize(n))).toBe(n);
    for (const n of [0, 31, 33, 48, 32 + 65552 + 1, 32 + 65552 + 16]) expect(plainSize(n)).toBeNull();
  });

  it("ghi lại cùng nội dung thì ra file khác, không lộ là không đổi", async () => {
    const one = () => sealBlob(k, "a", new Blob(["x"])).then(bytes);
    expect(same(await one(), await one())).toBe(false);
  });

  it("sửa một bit, tráo file, cắt bớt hay sai khoá đều bị từ chối", async () => {
    const good = await bytes(await sealBlob(k, "a/1.json", new Blob([noise(150_000)]))), open = (b: Uint8Array<ArrayBuffer>, path = "a/1.json", key = k) => openBlob(key, path, new Blob([b]));
    await expect(open(good)).resolves.toBeInstanceOf(Blob);
    for (const at of [0, 8, 20, 31, 32, 47, 48, 32 + 65552, good.length - 1]) { const bad = good.slice(); bad[at]! ^= 1; await expect(open(bad), `byte ${at}`).rejects.toBeInstanceOf(Damaged); }
    // Cắt đúng ranh giới khối thì chính rclone không nhận ra
    for (const n of [0, 10, 32, 32 + 65552, 32 + 65552 * 2, good.length - 1]) await expect(open(good.slice(0, n)), `còn ${n} byte`).rejects.toBeInstanceOf(Damaged);
    await expect(open(good, "a/2.json")).rejects.toBeInstanceOf(Damaged);
    await expect(open(good, "a/1.json", await keysOf(OTHER))).rejects.toBeInstanceOf(Damaged);
  });
});
