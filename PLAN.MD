# Kế hoạch triển khai

> Cập nhật: 24/12/2026. Thiết kế tính năng và định dạng lưu trữ nằm ở [IDEA.MD](IDEA.MD).
> Cỡ việc: **S** nhỏ, **M** vừa, **L** lớn. Đây là so sánh tương đối, không phải số ngày.

## 1. Thứ tự làm

| Giai đoạn | Kết quả | Cỡ | Cần xong trước |
|---|---|---|---|
| **0. Thử nghiệm kỹ thuật** | Biết chắc lấy được dữ liệu bằng cách nào | M | – |
| **1. Khung extension** | Cài được, có side panel mở Zalo | S | 0 |
| **2. Lõi dữ liệu** | Chuẩn hoá tin, gộp, đặt tên, EXIF, có test | M | – |
| **3. Kho trên máy** | Ghi/đọc thư mục trên máy; hàng chờ | M | – |
| **4. Backup hôm nay** ⭐ | **Bản dùng được đầu tiên** | L | 1, 2, 3 |
| **5. Backup hàng ngày** | Tự chạy, tự chạy bù | S | 4 |
| **6. Backup tất cả** | Tự duyệt, tự cuộn, tiếp tục được | L | 4 |
| **7. Thư viện** | Tìm và duyệt tin, ảnh | L | 2, 3 |
| **8. Kho S3 và Drive** | Thêm hai kho, dùng chung `StorageDriver`; chọn root/prefix | M | 3 |
| **9. Hoàn thiện và phát hành** | Ổn định, đủ hồ sơ Web Store | M | 5, 6, 7 |

**Tình trạng ở bản 0.28.0:** xong giai đoạn 0 đến 8, phần xem tin cũ ngay trong Zalo (7b, thêm theo yêu cầu 22/12/2026), và Live mode (7c, thêm theo yêu cầu 24/12/2026). Kho Google Drive đã bật và đăng nhập được với tài khoản thật. Mã hoá, bản sao thứ hai, đổi kho chính không phải chép kho cũ, Dọn máy và quản lý nhiều nơi lưu làm xong từ 0.17.0 đến 0.25.0. Bản trên Chrome Web Store đang là 0.16.0. Còn lại: giai đoạn 9, và những chỗ ghi **chờ tài khoản thật** bên dưới.

- Giai đoạn 2 và 3 không cần Zalo, làm song song với giai đoạn 0 được.
- Giai đoạn 7 có thể bắt đầu bằng dữ liệu mẫu, không phải chờ 6.
- **Lý do đặt Backup hàng ngày trước Backup tất cả:** tin mới có thể bị dọn khỏi trình duyệt, nên giữ được tin từ hôm nay trở đi là việc gấp hơn.

---

## 2. Công nghệ

| Phần | Chọn | Lý do |
|---|---|---|
| Khung build | esbuild + TypeScript, Node 22 | Extension chỉ có 6 file đầu ra, một script build khoảng 30 dòng là đủ, không cần khung như WXT |
| Giao diện | React + CSS thường | Dùng chung cho side panel, trang cài đặt và tab Thư viện |
| Thư mục trên máy | File System Access API | Có sẵn trong Chrome, không cần cài thêm chương trình |
| S3 | Tự ký SigV4 bằng WebCrypto | Khoảng 40 dòng, không thêm thư viện vào chỗ giữ khoá; test bằng ví dụ mẫu của AWS |
| Google Drive | Gọi REST trực tiếp | Không cần thư viện Google; MV3 cấm nạp mã từ xa |
| Tìm kiếm | Quét chữ đã bỏ dấu trong RAM, mục lục cất ở IndexedDB | Đơn giản hơn SQLite nhiều và đủ nhanh: tìm trên 300.000 tin mẫu dưới 0,1 giây |
| Metadata ảnh | Tự viết phần chèn khối EXIF/XMP | Chỉ chèn byte, không nén lại ảnh |
| Test | Vitest, MinIO, Chrome thật với phiên Zalo giả | Test lõi, test S3 trên máy, thử tay từng luồng |

Khoá phiên bản thư viện khi tạo dự án, chọn bản ổn định mới nhất lúc đó.

### Tên gọi

Tên hiển thị là **ZaloKeep Pro** từ 0.7.1, trước đó là Kho Chat. Các mã `khochat/…@1`, `khochat:` trong ảnh, `_khochat.json` và tên cơ sở dữ liệu `kho-chat*` **giữ nguyên**, vì đổi thì extension không nhận ra bản backup và cài đặt đã có.

### Cấu trúc mã nguồn

```
zalo-ext/
├── build.mjs                      # esbuild, ra thư mục dist/
├── public/                        # manifest, trang HTML, biểu tượng
├── docs/icon/                     # biểu tượng gốc (SVG); bản cỡ nhỏ dùng cho 16 và 32 px, -dot là bản có chấm đỏ, -ok là bản có dấu xanh, -eye là bản có con mắt
├── src/
│   ├── core/                      # thuần TypeScript, không phụ thuộc Chrome
│   │   ├── types.ts  normalize.ts  merge.ts  day.ts
│   │   ├── naming.ts  context.ts  markdown.ts
│   │   ├── rules.ts  schedule.ts  ready.ts  errors.ts
│   │   └── image/                 # EXIF/XMP cho JPEG, PNG, WebP, JXL
│   ├── zalo/                      # MỌI thứ phụ thuộc Zalo nằm ở đây
│   │   ├── reader.ts  fresh.ts    # MAIN world: đọc tin, nhờ Zalo tải tin cũ
│   │   ├── bridge.ts  protocol.ts # nối trang Zalo với extension
│   │   ├── beyond.ts              # lời mời và khung tin cũ trong vùng chat
│   │   ├── opener.ts  card.ts     # nút Bản backup và nút backup ở đầu cuộc trò chuyện
│   │   └── alive.ts               # gọi chrome.* an toàn khi extension vừa được tải lại
│   ├── storage/                   # store (giao diện chung), local, s3, sigv4, outbox, place
│   ├── engine/                    # backup, history (lùi về tin cũ), archive, fetch, flush, log
│   ├── library/                   # library, query, cache, shelf
│   ├── app/{background,offscreen,messages}.ts
│   └── ui/                        # panel, settings, library, old (khung trong Zalo)
└── tests/unit/
```

**Nguyên tắc:** Zalo thay đổi thì chỉ sửa `src/zalo/`.

### Giao diện giữa các phần

```ts
interface StorageDriver {
  test(): Promise<{ ok: boolean; reason?: string }>;
  /** needs-click: thư mục trên máy cần người dùng bấm "Cho phép lại" */
  status(): Promise<"ready" | "needs-click" | "needs-login" | "offline">;
  /** range: chỉ đọc một đoạn, dùng khi quét metadata ảnh */
  get(path: string, range?: [number, number]): Promise<{ body: Blob; etag: string } | null>;
  /** ifMatch: ghi khi chưa ai sửa; "none": chỉ tạo mới. Sai điều kiện → ConflictError */
  put(path: string, body: Blob, opts: PutOptions): Promise<{ etag: string }>;
  list(prefix: string): AsyncIterable<{ path: string; size: number; etag: string }>;
  /** URL hoặc Blob để hiển thị ảnh trong Thư viện */
  view(path: string): Promise<string | Blob>;
}

interface PutOptions {
  mime: string;
  ifMatch?: string | "none";
  meta?: Record<string, string>;   // chỉ ASCII: msgid, convid, ts
}

interface ZaloReader {
  health(): Promise<HealthReport>;
  account(): Promise<{ id: string; name: string }>;
  conversations(): Promise<ConversationRef[]>;
  messages(convId: string, from: number, to: number): AsyncIterable<RawMessage[]>;
}

type JobKind = "today" | "daily" | "conversation" | "all";
type ConvState = "pending" | "reading" | "scrolling" | "uploading"
               | "done" | "partial" | "skipped" | "failed";
```

Không có hàm xoá trong `StorageDriver`. Đây là chủ ý: lỗi phần mềm không thể xoá mất kho. Chỗ duy nhất xoá được file là `src/storage/remove.ts`, dành riêng cho nút Dọn máy: chỉ nhận ảnh, video, tin thoại và tệp trong thư mục trên máy.

Thư mục trên máy không có `etag`, nên driver ghép từ thời điểm sửa cuối và kích thước file.

---

## 3. Chi tiết từng giai đoạn

### Giai đoạn 0: Thử nghiệm kỹ thuật

Extension thử nghiệm nhỏ, mã bỏ đi sau khi xong. **Cần một tài khoản Zalo thật do bạn tự đăng nhập**; nên dùng tài khoản phụ.

| # | Câu hỏi | Cách thử | Nếu không được |
|---|---|---|---|
| 0.1 ✅ | Gọi được lớp dữ liệu của Zalo từ MAIN world, nội dung đã giải mã? | Lấy hàm nạp module qua `webpackJsonp`, tìm module theo **đặc điểm** (có `Core.Message.getAll`), không theo mã module vì mã đổi mỗi bản | Dùng lớp C (React/DOM) làm chính; phải cuộn cả khi backup hôm nay |
| 0.2 | Tin nhóm cũ tải từ cloud khi cuộn có được ghi vào kho cục bộ? | Cuộn một nhóm, đếm tin trước và sau bằng lớp A | Đọc tin từ React ngay trong lúc cuộn |
| 0.3 ◐ | Chat cá nhân cuộn được đến đâu, trước và sau khi đồng bộ điện thoại? | So ngày cũ nhất ở vài cuộc trò chuyện | Ghi rõ giới hạn trên giao diện |
| 0.4 ◐ | Zalo nhúng trong side panel có đăng nhập sẵn, dùng ổn ở bề rộng hẹp? | Nhúng iframe, thử khi có và không có tab Zalo khác | Side panel chỉ chứa Backup + Thư viện, Zalo mở ở tab |
| 0.5 | Chặn `seenv2` có thực sự ngăn "Đã xem", và gỡ chặn có gửi bù không? | Hai tài khoản thử với nhau | Cảnh báo rõ trước khi Backup tất cả |
| 0.6 ✅ | Tab Zalo mở nền có tải xong để lớp A đọc được? | Mở tab ẩn, đọc thử sau 10 phút | Backup hàng ngày mở cửa sổ nhỏ |
| 0.7 ⏸ | Picker qua OAuth URL có trả về id **thư mục**, và tạo file bên trong được với `drive.file`? | Thử với `allow_folder_selection=true` | Chỉ hỗ trợ nhập đường dẫn, extension tự tạo thư mục |
| 0.8 ✅ | URL ảnh tải được từ extension, sống bao lâu, bao nhiêu ảnh là JXL? | Tải 50 ảnh cũ/mới | Tải ngay khi gặp; điều chỉnh xử lý JXL |
| 0.9 ✅ | Quyền ghi thư mục "mỗi lần truy cập" có còn sau khi khởi động lại Chrome, với extension? Offscreen document ghi được mà không cần bấm? | Chọn thư mục ở side panel và ở tab riêng, tắt hẳn Chrome, mở lại, cho hẹn giờ tự ghi. Thử trên Linux và Windows | Dùng hàng chờ, bấm "Cho phép lại" một lần mỗi lần mở Chrome |

Câu 0.9 đã đạt trên Linux, còn thiếu Windows; xem [docs/spike.md](docs/spike.md). Câu 0.7 tạm dừng, chuyển sang giai đoạn 8. Câu 0.1 và 0.8 đã đạt với tài khoản thật, nên giai đoạn 1 đến 4 làm được ngay. Câu 0.6 cũng đã đạt, nên giai đoạn 5 dùng được tab nền. Câu 0.3 mới thử một chat cá nhân: cuộn hết tin có sẵn thì không tải thêm được. Câu 0.2 và 0.4 chưa chạy; 0.2 và 0.3 quyết định cách viết giai đoạn 6.

**Xong khi:** có `docs/spike.md` trả lời các câu trừ 0.7, kèm dữ liệu mẫu đã ẩn danh đưa vào `tests/fixtures/`.
**Điểm quyết định:** nếu 0.1 **và** lớp C đều không ổn định thì dừng lại bàn hướng khác trước khi làm tiếp.

### Giai đoạn 1: Khung extension

- [x] Khởi tạo git, esbuild, TypeScript strict, Vitest.
- [ ] Lint, CI build.
- [x] Manifest với quyền tối thiểu (IDEA mục 10), Chrome ≥ 122.
- [x] Side panel 4 tab (Zalo, Backup, Chọn nhóm, Cài đặt), mở bằng icon. Tab Thư viện thêm ở giai đoạn 7.
- [x] Tab Zalo: nhúng iframe, phát hiện Zalo đang mở nơi khác, hai nút chuyển.
- [x] Kênh thông điệp có kiểu giữa MAIN ⇄ content ⇄ service worker ⇄ offscreen; mỗi câu hỏi có mã ngẫu nhiên riêng.
- [x] Zalo đổi cấu trúc thì báo rõ phần nào không đọc được. Tự chuyển sang lớp dự phòng: giai đoạn 9.

**Xong khi:** cài bản unpacked, mở side panel thấy Zalo đã đăng nhập, bấm backup đọc được danh sách cuộc trò chuyện. *Đã đạt với tài khoản thật.*

### Giai đoạn 2: Lõi dữ liệu

- [x] `types.ts`: kiểu dữ liệu cho các file JSON trong IDEA mục 7, trừ `_index/` (giai đoạn 7).
- [x] `normalize.ts`: tin thô → tin chuẩn. Id luôn là chuỗi. Loại lạ → `unknown` + `raw`.
- [x] `day.ts`: chia ngày theo múi giờ của kho.
- [x] `merge.ts`: gộp theo quy tắc IDEA 7.1.
- [x] `naming.ts`: bỏ dấu (cả `đ`), giới hạn độ dài, ký tự an toàn cho S3 và Windows.
- [x] `context.ts`: chọn ngữ cảnh cho ảnh lẻ theo IDEA 8.2.
- [x] `markdown.ts`: JSON → MD, thoát ký tự đặc biệt.
- [x] `image/` ghi: chèn EXIF/XMP theo bảng trường ở IDEA 8.3 vào JPEG, PNG, WebP và JXL; giữ EXIF có sẵn.
- [ ] Hàm gỡ metadata cho "bản sạch" (làm cùng giai đoạn 7).
- [ ] (làm cùng giai đoạn 7) `image/` đọc: lấy lại các trường `khochat:` từ ảnh. JPEG và PNG đặt metadata ở đầu file để chỉ cần đọc đoạn đầu; WebP đặt ở cuối nên phải dò theo khối.

**Xong khi**, bằng test tự động (đã đạt; phần giải mã ảnh và `exiftool` kiểm tra bằng tay):

- Gộp cùng dữ liệu hai lần cho kết quả giống hệt; gộp khác thứ tự cũng vậy.
- Id 19 chữ số đi qua toàn bộ quy trình không sai một chữ số.
- Tin lúc 23:59 và 00:01 vào đúng hai ngày, kể cả khi máy ở múi giờ khác.
- Ảnh sau khi chèn metadata giải mã ra đúng từng pixel như trước; `exiftool` đọc được tiếng Việt.
- Ghi rồi đọc lại metadata cho đúng mọi trường, kể cả tên có dấu, emoji và ngữ cảnh 300 ký tự.

### Giai đoạn 3 và 8: Kho lưu trữ

Giai đoạn 3 chỉ làm phần **Thư mục trên máy** và phần chung. Các mục **S3** và **Google Drive** bên dưới thuộc giai đoạn 8.

**Thư mục trên máy**
- [x] Chọn thư mục trong **tab cài đặt**, không gọi hộp chọn từ side panel (chọn ở panel thì lần xin lại đầu tiên không có lựa chọn "mỗi lần truy cập"). Gợi ý tạo thư mục con khi Chrome từ chối Documents/Desktop/Downloads.
- [x] (giai đoạn 5) Bước hai của thiết lập: đóng và mở lại tab, bấm "Cho phép lại", chọn "Cho phép mỗi lần truy cập".
- [x] (giai đoạn 5) Nhận biết quyền lâu dài bằng cách kiểm tra quyền khi không còn trang nào mở; chưa có thì nhắc làm bước hai.
- [x] Khi thiếu quyền, trang cài đặt hiện nút "Cho phép ghi lại"; nút "Backup hôm nay" tự xin lại quyền khi bấm.
- [x] Lưu quyền truy cập thư mục trong IndexedDB; offscreen document đọc và ghi.
- [x] Kiểm tra quyền trước mỗi lượt chạy; mất quyền thì hiện dấu `!` và nút "Cho phép lại".
- [x] Báo riêng khi thư mục không còn và khi ổ đầy (mới viết, chưa thử với ổ thật).
- [x] Phát hiện trình duyệt không hỗ trợ (Brave tắt sẵn). *Chưa thử trên Brave.*
- [x] Coi file rỗng là chưa lưu và ghi lại (Chrome tạo tên file trước, ghi nội dung sau).
- [x] Làm sạch tên file gốc: ký tự cấm, `~`, emoji ghép, tên dành riêng của Windows, đuôi `.lnk`/`.local`.

**S3** (0.4.0, thử với MinIO trên máy)
- [x] Form cấu hình, xin quyền đúng tên miền endpoint, nút "Kiểm tra và dùng kho này" ghi rồi đọc lại `_khochat.json`.
- [x] `get/put/list`, `If-Match`, `If-None-Match`; file trên 32 MB chia phần 16 MB.
- [x] Thông báo lỗi dễ hiểu: sai khoá, sai vùng, sai bucket, thiếu quyền, lệch giờ máy.
- [x] Hướng dẫn tạo khoá và policy mẫu: [docs/s3.md](docs/s3.md).
- Chỉ dùng địa chỉ dạng đường dẫn (`máy-chủ/bucket/...`), AWS và các dịch vụ tương thích đều nhận.
- **Chưa thử:** AWS và R2 thật.

**Google Drive** — bật lại ở 0.16.0 (24/12/2026)

- [x] Đưa extension lên Web Store để có mã extension cố định.
- [x] Đăng nhập bằng tài khoản Google trong Chrome: `oauth2` và quyền `identity` trong manifest, `getAuthToken`. Hàm này không gọi được trong offscreen document, nên service worker lấy quyền rồi đưa sang (`quietToken`, `answerToken` trong `src/storage/google.ts`).
- [x] Vẫn cho tự điền Client ID và Client secret, thêm ô refresh token: có token thì không mở cửa sổ nào.
- [x] Chrome mất đăng nhập rồi có lại thì extension tự nhận ra, hỏi lại mỗi phút một lần, không bắt bấm.
- [x] Client ID không nằm trong git: `oauth.mjs` đọc từ file `client_secret*.json` hoặc biến `GOOGLE_CLIENT_ID` lúc build. Web Store và `dist/` có mã extension khác nhau nên dùng được hai client. `node build.mjs --no-drive` bỏ hẳn Drive.
- Đã thử trên Chrome thử với máy chủ Google giả: chép 150 file sang, backup, mất quyền, đăng nhập lại, dán token đúng và sai. `getAuthToken` thật mở đúng trang đăng nhập của Google.
- [x] Đăng nhập bằng OAuth client thật, trên bản cài từ `dist/` (24/12/2026).
- [ ] **Chờ tài khoản thật:** tốc độ ghi, tải file lớn, chép cả bản backup sang.
- [ ] Trong Google Cloud: bật Drive API, bấm Publish app.

Đã làm ở 0.12.0:

- [x] (0.12.0) Đăng nhập bằng `launchWebAuthFlow` với OAuth client **của chính người dùng**, quyền `drive.file`, đổi mã lấy refresh token (PKCE). `src/storage/google.ts`. Không dùng `getAuthToken` vì nó cần client gắn với mã extension cố định, và chỉ chạy trên Chrome.
- [x] Chọn root: nhập đường dẫn, extension tự tạo thư mục. Nhận lại thư mục cũ bằng `appProperties.zalokeep`, kể cả khi đã bị kéo đi chỗ khác hay đổi tên. Bỏ Picker, xem [docs/spike.md](docs/spike.md).
- [x] Bảng đường dẫn → `fileId` giữ trong bộ nhớ của mỗi lượt chạy, dựng lại bằng cách liệt kê thư mục. `src/storage/drive.ts`.
- [x] Upload một lần cho file tới 4,5 MB, chia phần và gửi tiếp chỗ dở cho file lớn hơn. Tạo file với mã xin trước nên gửi lại không thành hai file.
- [x] Quyền bị thu hay hết hạn: tin mới vào hàng chờ, icon có chấm đỏ, có nút đăng nhập lại.
- [x] Hướng dẫn tạo Client ID: [docs/drive.md](docs/drive.md).
- Drive không có kiểu ghi có điều kiện. Extension xem lại ngay trước và sau khi ghi, còn hở một khoảng dưới một giây giữa hai lần gọi nếu hai máy ghi đúng cùng một file.
- **Chưa thử:** Google thật (đọc phần đầu trả lời khi tải file lớn); Edge, Brave, Cốc Cốc.

**Chung**
- [x] (giai đoạn 5) Hàng chờ (`outbox.ts`) lưu trong bộ nhớ riêng của extension trên đĩa: giữ dữ liệu khi kho chưa ghi được, giới hạn dung lượng, ghi tiếp đúng thứ tự khi kho sẵn sàng.
- [x] Tải song song tối đa 6 file cho cả lượt, gặp 429/5xx thì chờ tăng dần.
- [x] Lưu nhiều cuộc cùng lúc (0.16.1): 6 cuộc, mỗi cuộc 4 ngày, cả lượt không quá 6 lần đọc ghi kho cùng lúc (`src/core/lanes.ts`). Zalo vẫn được hỏi từng câu một, và "Backup tất cả" vẫn lùi từng cuộc một. Mất kho hay mất Zalo thì mọi cuộc dừng lại, đợi việc đang dở xong rồi mới báo.
- [x] Đỡ số lần gọi Drive (0.16.1): hỏi gộp 20 thư mục một lần trước khi đọc (`peek`), và lượt đang ghi thì tin vào lần liệt kê gần đây. Đo trên Google giả trễ 30 ms, 33 cuộc: lượt đầu 19,6 xuống 5,8 giây, lượt sau 8,0 xuống 2,9 giây, file lưu ra giống hệt.
- [x] Mã hoá nơi lưu (0.17.0), bật riêng cho S3 và Drive: định dạng `rclone crypt`, mật khẩu và mã khôi phục, chuyển kho thường sang kho mã hoá, xuất bản thường. Thiết kế ở [docs/ma-hoa.md](docs/ma-hoa.md), hướng dẫn ở [docs/dung-ma-hoa.md](docs/dung-ma-hoa.md). Chưa thử với AWS, R2 và Google Drive thật.
- [ ] Mã hoá thư mục trên máy: chờ thử đường dẫn dài trên Windows, xem [docs/ma-hoa.md](docs/ma-hoa.md).
- [x] Bản sao thứ hai (0.18.0): kho chính nhanh (thư mục hoặc S3), mỗi ngày chép phần mới sang kho kia ở nền, bật mã hoá riêng được. Chép xong thì file nào kho chính có, bản sao cũng có và giống hệt; kho chính thiếu tin thì được bù lại. `src/engine/mirror.ts`, `src/engine/union.ts`, `src/engine/mend.ts`, giao diện ở `src/ui/CopyCard.tsx`, hướng dẫn ở [docs/ban-sao.md](docs/ban-sao.md). Không chia hot/cold, vì kho không có chức năng xoá và Thư viện sẽ phải tìm ở hai nơi. Chưa thử với AWS, R2, Google Drive thật.
- [x] Đổi kho chính mà không chép kho cũ (0.18.0): kho mới chỉ có phần khung, đồ cũ đọc thẳng từ bản sao. `src/engine/leave.ts`, `src/storage/reach.ts`. Đo trên Google giả: 40 cuộc, 1.200 ngày hết 51 lượt gọi. Thiết kế ở [docs/muc-luc.md](docs/muc-luc.md). Chưa thử với Google Drive thật.
- [x] Tìm trong tin cũ không cần đọc lại cả kho (0.19.0): gói chữ theo tháng ở `_index/`, lập ở nền. `src/library/pack.ts`, `src/library/gather.ts`. Đo với 10 năm dữ liệu bịa: mở trên máy mới 4,4 giây. Chưa thử với Google Drive thật.
- [x] Chạy lâu dài (0.20.0). Chép bản sao mỗi ngày chỉ xem phần vừa đổi, mỗi tuần xem toàn bộ (`src/engine/near.ts`). Phát hiện bản sao bị mất (`src/engine/lost.ts`). Thư viện mở theo năm (`src/library/years.ts`). Nút Dọn máy (`src/engine/clean.ts`, `src/storage/remove.ts`, `src/ui/Clean.tsx`). Số đo ở [docs/muc-luc.md](docs/muc-luc.md). Đã bấm thử trên Chrome với kho S3 giả; **chưa thử** với Google Drive thật, S3 thật, và chưa dọn trên thư mục thật.
- [ ] Lấy ngược ảnh đã dọn về máy.
- [x] Quản lý nơi lưu theo kết nối (0.21.0): nối trước, chọn kho chính hay bản sao sau, chép giữa hai nơi bất kỳ, gộp khi nơi mới đã có backup. `src/storage/place.ts`, `src/app/roles.ts`, `src/engine/shift.ts`, `src/engine/join.ts`, `src/ui/ConnCard.tsx`. Cài đặt của bản cũ tự chuyển sang. Thiết kế ở [docs/ket-noi.md](docs/ket-noi.md). Chưa thử với Google Drive thật và S3 thật.
- [x] Chuỗi xác thực cho S3 và Google Drive; icon có dấu xanh khi vừa backup xong rồi đếm ngược tới lượt sau (0.23.0).
- [x] Tới lượt tự động mà Zalo đang đóng thì báo chưa backup được, mở Zalo là chạy bù (0.23.1).
- [x] Lượt tự động chạy Zalo Web ẩn trong trang ngầm khi Zalo đang đóng, nhường ngay khi người dùng mở Zalo (0.24.0). Đã chạy được với tài khoản thật trên Linux.
- [x] Tin bị quản trị viên nhóm xoá thì ghi rõ ai xoá, không gộp chung với tin thu hồi (0.24.1).
- [x] Lưới ảnh chỉ vẽ phần đang nhìn, có ảnh thu nhỏ cất trong Chrome (0.25.0).
- [x] Ảnh thu nhỏ cho video, PDF, docx, xlsx, pptx và biểu tượng màu cho tệp khác (0.26.0). Kho đọc được một đoạn của file (`part` trong `src/storage/store.ts`), kể cả kho mã hoá.
- [x] Link có ảnh từ thẻ xem trước của Zalo, địa chỉ dễ đọc, ảnh và tên video YouTube khi người dùng bật (0.27.0). `src/engine/cards.ts`, `src/core/links.ts`, `src/library/youtube.ts`.
- [ ] Nhiều bản sao cùng lúc: để sau, khi thấy cần.
- [x] Chuyển bản backup đang có sang nơi lưu khác (0.7.0): chép, dừng và chạy tiếp, đối chiếu đủ file rồi mới đổi nơi lưu, không xoá bản cũ. `src/engine/move.ts`, sổ chép ở `src/storage/ledger.ts`, giao diện ở `src/ui/Move.tsx`. Đã thử thư mục sang thư mục và thư mục sang S3 (MinIO), Drive (máy chủ giả) với 2.700 file; **chưa thử** với kho thật và S3 thật.
- [ ] Bộ test chung chạy cho mọi driver: `memory`, thư mục trên máy, S3 (MinIO), Drive.

**Xong khi:**

- Ghi 1.000 file nhỏ và 1 file 200 MB vào cả ba kho.
- S3, Drive: ngắt mạng giữa chừng rồi nối lại vẫn đủ file, không trùng; hai máy cùng sửa một file ngày thì cuối cùng file có đủ tin của cả hai.
- Thư mục trên máy: thu hồi quyền giữa chừng, bấm "Cho phép lại", mọi file trong hàng chờ được ghi đủ.
- Chép nguyên thư mục trên máy lên S3 bằng công cụ khác, rồi trỏ extension sang S3: nhận ra kho cũ và chạy tiếp.

### Giai đoạn 4: Backup hôm nay ⭐

- [x] `reader.ts`: danh sách cuộc trò chuyện, tin theo khoảng thời gian, tên người gửi.
- [x] Kiểm tra sót: so tin cuối của từng cuộc trò chuyện với kho tin nhắn, ghi cuộc nào thiếu vào báo cáo.
- [x] Bộ lọc: chặn chia sẻ, E2EE, tin tự xoá, loại media, dung lượng.
- [x] Mục Chọn nhóm (0.2.0): bật/tắt và chọn loại nội dung cho từng cuộc, có mặc định cho cuộc chưa chỉnh. Luật nằm ở `src/core/rules.ts`, lưu theo tài khoản, chỉ ghi chỗ khác mặc định. Backup hàng ngày và backup tất cả dùng chung luật này.
- [x] Icon mở cuộc trò chuyện trên Zalo, qua `ConversationController.openConversation` của trang. *Đã thử với phiên giả, chờ xác nhận với tài khoản thật.*
- [x] Tải media: chọn bản tốt nhất, tính `sha256`, chèn EXIF, đặt tên, ghi vào kho.
- [x] Ghi theo thứ tự media → JSON → MD → `info.json` → `conversations.json`. `_index/` chuyển sang giai đoạn 7 vì dựng lại được từ file ngày.
- [x] Nút "Backup hôm nay".
- [ ] Nút "Backup cuộc trò chuyện này" (có chọn khoảng ngày, chưa cuộn).
- [x] Tiến độ, nút Dừng, báo cáo `_runs/`, nhật ký chi tiết `_logs/` (không có tên và nội dung tin).

**Xong khi:**

- ✅ Chạy trên tài khoản thật (22/12/2026): xong trong 14 giây, không lỗi, không trùng tin, không sai ngày, mọi ảnh có thông tin người gửi.
- **Còn chờ bạn:** so bằng mắt số tin với Zalo Web ở 5 cuộc trò chuyện chọn ngẫu nhiên.
- ✅ Bấm 3 lần liên tiếp: không có tin hay ảnh trùng.
- ✅ Tắt service worker giữa chừng: tự chạy tiếp đến hết.
- Mở file MD bằng VS Code thấy đúng ảnh.

### Giai đoạn 5: Backup hàng ngày

- [x] Hẹn giờ bằng `chrome.alarms`, kiểm tra và tạo lại hẹn giờ mỗi lần service worker khởi động.
- [x] Phạm vi: từ ngày chốt gần nhất, tối thiểu bảy ngày trước, đến hôm nay. Chốt `closed: true` cho ngày đã qua.
- [x] Khi mở Chrome: nếu lỡ giờ thì chạy bù.
- [x] Mở tab Zalo nền khi cần, đóng lại nếu do extension mở; chặn Chrome giải phóng tab trong lúc chạy.
- [x] Khoá để hai lượt chạy không chồng nhau.
- [x] Kho chưa ghi được thì vẫn lấy tin và ảnh về hàng chờ, không bỏ lượt chạy.
- [x] Thông báo khi lỗi; im lặng khi thành công.
- [x] Lặp lại sau 30 phút đến 12 giờ (0.6.0). Lịch ở `src/core/schedule.ts`.
- [x] Trang Cài đặt có cột điều hướng, mở được cả Backup, Chọn nhóm và Thư viện (0.6.0). `src/ui/settings.tsx`.
- [x] Nút bánh răng ở bảng bên cạnh mở trang Cài đặt đầy đủ (0.7.0).
- [x] Chấm đỏ trên icon khi tự động backup chưa sẵn sàng, danh sách việc còn thiếu và tick xanh khi đủ (0.8.0). Luật ở `src/core/ready.ts`, dùng chung cho icon và giao diện (`src/ui/Setup.tsx`).

**Chờ tài khoản thật:** để máy tự chạy vài ngày liền, rồi so số ngày trong kho.

### Giai đoạn 6: Backup tất cả

**Cách làm khác kế hoạch đầu:** không mở cuộc trò chuyện và không cuộn. Extension gọi đúng hàm mà Zalo dùng khi người dùng cuộn lên. Nhờ vậy không gửi "Đã xem", không cần cửa sổ riêng, và chạy được khi tab bị ẩn. Chi tiết ở [docs/spike.md](docs/spike.md).

- [x] Màn hình chuẩn bị: nhắc đồng bộ, phạm vi, giới hạn ngày.
- [x] `history.ts`: lùi từng đợt, phân biệt hết tin, tới mốc, Zalo từ chối, và chat chỉ có tin trên máy này.
- [x] Lưu giữa chừng sau mỗi 10 lần tải; lần sau chạy tiếp từ chỗ dở.
- [x] Giãn nhịp ngẫu nhiên 1,5 đến 3,5 giây, nghỉ sau mỗi 50 lần. Ba cuộc liền nhau bị từ chối thì dừng cả lượt.
- [x] Bỏ qua cuộc hiện tại, dừng, chạy tiếp, chạy lại từ đầu.
- [x] Ghi khoảng ngày đã phủ và lý do dừng cho từng cuộc.
- [x] Rà chỗ sót tin: máy chưa có tin mới nhất, đổi loại nội dung giữa hai lần chạy, sổ của Zalo ghi có mà máy không có, người dùng chuyển cuộc giữa chừng, hai máy cùng ghi. Test ở `gaps.test.ts` và `reader.test.ts`.
- [x] Chạy riêng cho một cuộc từ menu ba chấm.

**Tài khoản thật:** lượt đầu bắt đầu tối 22/12/2026, lấy được tin cũ từ máy chủ Zalo. **Còn phải làm:** xem báo cáo khi chạy hết, so ngày cũ nhất với ngày cuộn tay tới được.

### Giai đoạn 7: Thư viện

- [x] Đọc thẳng từ kho, không cần Zalo; mục lục cất trong IndexedDB, chỉ đọc lại ngày đã đổi.
- [x] Tin nhắn: danh sách, dòng thời gian, lịch, phân biệt "không có tin" với "chưa backup".
- [x] Ảnh: lưới, lọc, xem đoạn chat quanh ảnh, làm mờ.
- [x] Tệp và link.
- [x] Tìm không dấu, có bộ lọc `người: nhóm: có: từ: trước: ngày:`.
- [x] Thiết kế lại cho dễ dùng (0.10.0): hai đến ba cột, ba nút lọc, bốn thẻ có số đếm, đi giữa các kết quả, xem video, mở tệp tại chỗ. `src/library/browse.ts`, `src/ui/library/`.
- [x] Lượt thích (0.11.0): đọc cùng tin, ghi bù cho tin cũ theo mốc `reactedAt`, hiện dưới tin, lọc và xếp theo số lượt. `src/core/reactions.ts`, `lateReactions` trong `src/engine/backup.ts`. Người dùng đã đối chiếu với Zalo trên tài khoản thật ngày 23/12/2026: khớp.
- [x] Ưu tiên, Khác, ghim, nhãn (0.11.0): ghi `folders.json` mỗi lượt, Thư viện lọc theo. Đã đối chiếu trên tài khoản thật cùng ngày: khớp.
- [x] Lượt thích đè lên góc dưới của tin như Zalo (0.13.0).
- [x] Ảnh đại diện của người và nhóm (0.13.0): lưu vào `media/avatars/`, danh sách ở `avatars.json`, lần đầu xét cả người đã có trong mục lục Thư viện. `src/engine/faces.ts`, `src/ui/library/Face.tsx`. Đã chạy cả lượt backup trong trang Zalo thật với phiên giả, chưa đối chiếu trên tài khoản thật.
- [x] Ảnh và video dạng danh sách, không tải ảnh thu nhỏ, xếp được (0.13.0). `ordered` trong `src/library/browse.ts`.
- [x] Nhãn dán (0.15.0): hình ở `media/stickers/`, chữ và tên bộ ở `stickers.json`, hiện trong Thư viện và khung xem trong Zalo, tìm được theo chữ. Lần đầu xét cả nhãn trong các tin đã lưu, tra theo mục lục Thư viện (mục lục bản 1 chỉ đọc lại những ngày có nhãn dán). `src/engine/stickers.ts`, `src/core/image/frames.ts`, lệnh `stickers` của bộ đọc. Đã chạy cả lượt backup trong trang Zalo thật với phiên giả; còn phải xem trên tài khoản thật ô chữ của nhãn thường ghi gì.
- [ ] Tải bản ảnh sạch (gỡ metadata), xuất ZIP.
- [ ] "Quét lại ảnh": dựng lại mục lục từ EXIF khi mất file ngày.

**Bỏ có chủ ý:** SQLite và thư mục `_index/` trong kho. File ngày đã đủ để dựng lại mục lục, thêm một bản nữa chỉ thêm chỗ có thể lệch. Xem lại nếu kho lớn tới mức lần mở đầu tiên trên máy mới quá chậm.

### Giai đoạn 7b: Xem tin cũ ngay trong Zalo

- [x] Cuộn tới tin cũ nhất Zalo có thì hiện lời mời; cuộn thêm hoặc bấm để xem tiếp từ bản backup.
- [x] Cuộn hết xuống, bấm Esc, hoặc "Về Zalo" thì quay lại đúng chỗ nối. Đổi cuộc trò chuyện thì tự đóng.
- [x] Lịch, tìm, xem ảnh; theo giao diện sáng hoặc tối của Zalo; tắt được trong Cài đặt.
- [x] Nút ở đầu cuộc trò chuyện (23/12/2026): xem đã lưu gì, backup ngay, xem cả bản backup. `src/zalo/card.ts`, `src/ui/Card.tsx`.
- [x] Nút "Bản backup" cạnh Phân loại, mở thẳng bản backup không cần cuộn (0.8.0). `src/zalo/opener.ts`.
- [x] Hết lỗi "Extension context invalidated" trong tab Zalo sau khi extension được tải lại (0.8.0). `src/zalo/alive.ts`.
- [ ] Dấu hiệu đã backup và menu ở danh sách chat. Để sau, vì Zalo vẽ lại danh sách liên tục khi cuộn.
- [x] Nội dung nằm trong khung của extension, trang Zalo không đọc được. Không ghi gì vào dữ liệu của Zalo.

**Vì sao không chép tin vào kho của Zalo:** Zalo mã hoá kho đó, tự dọn và tự đồng bộ. Tin lạ chép vào có thể làm hỏng đồng bộ của tài khoản hoặc bị xoá bất cứ lúc nào.

**Chờ tài khoản thật:** mới thử trên khung chat dựng lại theo mã của Zalo, vì phiên thử không đăng nhập được.

### Giai đoạn 7c: Live mode (0.14.0)

- [x] Lệnh nhẹ `last` và `recalled` trong `src/zalo/reader.ts`: tin cuối của từng cuộc, tin vừa bị thu hồi.
- [x] Bộ theo dõi: so với mục lục trong kho, gom gói, thử lại, chạy bù, nhường lượt khác. `src/app/live.ts`, test ở `tests/unit/live.test.ts`.
- [x] Backup từng phần dùng chung `src/engine/backup.ts` (`Options.part`), không ghi `_runs/`.
- [x] Offscreen document giữ mở lúc theo dõi, dùng chung với lượt thường; lượt thường luôn được ưu tiên.
- [x] Thư viện chỉ đọc lại cuộc vừa đổi (`refreshArchive`), giữ chỗ đang đọc, bộ lọc và chữ đang tìm.
- [x] Công tắc và dòng trạng thái. `src/ui/library/Live.tsx`.
- [x] Thử trên Chrome thật với phiên Zalo giả: tin mới hiện sau khoảng 4 giây; đóng Zalo, mở lại, chạy bù; tắt và bật; service worker bị tắt giữa chừng; backup thường và chuyển kho chen ngang; thu hồi; lượt thích.
- [x] Tự lưu theo nhịp chậm khi chỉ có Zalo đang mở (0.28.0). `PACE` trong `src/app/live.ts`, `stay` trong `src/zalo/bridge.ts`.
- [ ] Nghe sự kiện tin mới của Zalo để nhanh hơn 5 giây. Chưa làm, vì không có tài khoản thật để kiểm chứng sự kiện đó.

**Chờ tài khoản thật:** nhịp hỏi 5 giây với kho tin lớn, tin tới dồn dập, tin tới lúc tab Zalo bị ẩn lâu, và kho S3.

### Giai đoạn 9: Hoàn thiện và phát hành

- [ ] Tự kiểm tra tương thích mỗi lần Zalo ra bản mới; lớp A hỏng thì tự chuyển sang lớp C và báo.
- [ ] Hướng dẫn lần đầu: chọn kho → chọn root/prefix → backup thử hôm nay.
- [x] Trang hướng dẫn tạo khoá S3/R2/MinIO kèm policy mẫu.
- [ ] Rà soát bảo mật: khoá không lọt vào log, nhật ký, hay trang Zalo.
- [x] Nút xoá mục lục Thư viện trên máy.
- [x] Mục Dung lượng: bản backup theo từng loại, và phần extension chiếm trên máy (0.9.0). `src/ui/Usage.tsx`, `src/core/usage.ts`.
- [x] Dung lượng theo từng nơi lưu, và chỗ trống của Google Drive (0.22.0). `src/ui/UsedPlaces.tsx`, `src/ui/room.ts`. Mới thử với Google giả, chưa thử với tài khoản thật.
- [ ] Nâng cấp `schemaVersion`.
- [ ] Đọc **điều khoản sử dụng của Zalo** (chưa rà trong tài liệu này) và quyết định cách phát hành.
- [x] Đóng gói: `npm run pack` ra file zip cho Web Store, có kiểm tra manifest (0.12.0). `pack.mjs`.
- [x] CI trên GitHub: kiểm tra kiểu, test, đóng gói. `.github/workflows/ci.yml`. Năm test S3 thật không chạy ở đây vì cần máy chủ MinIO.
- [x] Chính sách riêng tư, cam kết Limited Use, giải trình từng quyền: [PRIVACY.md](PRIVACY.md). Ảnh cho trang giới thiệu: [docs/store](docs/store).
- [x] Trang giới thiệu và trang chính sách trên GitHub Pages: `site/`, `site.mjs`, `.github/workflows/pages.yml`. Nút Cài đặt lấy link Web Store từ `STORE` trong `site.mjs`.
- [x] Nội dung từng ô của Web Store: [docs/store/ho-so.md](docs/store/ho-so.md).
- [x] Màn hình xin đồng ý ở lần mở đầu, nói rõ đọc gì, để làm gì và lưu ở đâu (0.12.1). Chính sách Web Store bắt buộc, và không chấp nhận chỉ ghi trong mô tả hay chính sách riêng tư. Chưa đồng ý thì `src/zalo/bridge.ts` chặn mọi câu hỏi tới trang Zalo. `src/app/consent.ts`, `src/ui/Agree.tsx`. Đọc thêm loại dữ liệu mới hay gửi tới nơi mới thì sửa nội dung và tăng `CONSENT` để hỏi lại; lần gần nhất là khi bật Google Drive (0.16.0).
- [ ] Tên và biểu tượng không gây nhầm với Zalo.
- [ ] Google OAuth: xác minh thương hiệu cho màn hình đồng ý.

**Xong khi:** dùng thử thật 2 tuần liên tục không mất ngày nào, rồi mới gửi duyệt.

---

## 4. Kiểm thử

| Tầng | Nội dung |
|---|---|
| Đơn vị | Toàn bộ `src/core` với dữ liệu mẫu ẩn danh |
| Tích hợp | Thư mục tạm trên máy; S3 với MinIO; Drive với tài khoản thử |
| Extension | Playwright chạy extension trên **trang Zalo giả** (cùng cấu trúc module và DOM), không cần đăng nhập |
| Thủ công | Danh sách kiểm tra trên tài khoản phụ trước mỗi bản phát hành |

Các tình huống bắt buộc: mất mạng giữa chừng, Chrome tắt đột ngột, máy ngủ, đổi múi giờ, nhóm đổi tên, tin bị thu hồi, ảnh hết hạn, hai máy cùng ghi, ổ đĩa đầy, token hết hạn, mất quyền thư mục, rút ổ cứng ngoài.

Không đưa tin nhắn thật vào repo.

---

## 5. Rủi ro

| Rủi ro | Khả năng | Ảnh hưởng | Giảm thiểu |
|---|---|---|---|
| Zalo đổi mã làm hỏng việc đọc dữ liệu | Cao | Cao | Tìm module theo đặc điểm, 3 lớp dự phòng, tự kiểm tra, gom phần phụ thuộc vào một thư mục |
| Tài khoản bị hạn chế do cuộn nhiều | Thấp–vừa | Cao | Không gọi API riêng, giãn nhịp, tự ngắt, khuyên thử bằng tài khoản phụ |
| Người dùng tưởng đã có đủ tin cũ | Cao | Vừa | Hiện ngày cũ nhất và lý do dừng cho từng cuộc trò chuyện |
| Mất quyền ghi thư mục (người dùng chọn "lần này", hoặc Windows khác Linux) | Vừa | Vừa | Đã đạt trên Linux ở 0.9; thử thêm Windows; hàng chờ, nút "Cho phép lại" |
| Hỏng ổ đĩa khi chỉ lưu trên máy | Thấp | Cao | Nói rõ khi chọn kho; gợi ý thư mục được Drive/Dropbox đồng bộ hoặc chép sang ổ khác |
| Lộ khoá S3 | Thấp | Cao | Khoá riêng giới hạn theo prefix, không cần quyền xoá, không đồng bộ |
| Vô tình gửi "Đã xem" hàng loạt | Vừa | Vừa | Chặn khi chạy, thử ở 0.5, cảnh báo trước |
| Web Store từ chối | Vừa | Vừa | Một mục đích, quyền tối thiểu, không mã từ xa; vẫn cài được bản unpacked |
| Ảnh hết hạn trước khi kịp lưu | Vừa | Vừa | Backup hàng ngày, tải media trước, đánh dấu `expired` |
| Mất tin khi hai máy cùng ghi | Thấp | Cao | S3 ghi có điều kiện; Drive kiểm tra trước và sau khi ghi; lệch thì gộp lại |

---

## 6. Cần bạn quyết định

Tất cả đã có mặc định, không chặn việc bắt đầu.

| # | Câu hỏi | Mặc định đề xuất |
|---|---|---|
| 1 | Dùng cá nhân hay phát hành công khai? | Cá nhân trước (bản unpacked), phát hành sau khi dùng ổn |
| 2 | Thứ tự làm các kho? | **Đã chốt:** thư mục trên máy, rồi S3, rồi Drive |
| 3 | Backup tin mã hoá đầu cuối? | Không, bật riêng khi cần |
| 4 | Tin đã thu hồi: giữ hay xoá nội dung? | Giữ bản đã lưu, đánh dấu đã thu hồi |
| 5 | EXIF có kèm đoạn chat ngữ cảnh không? | Có, để tìm được ảnh không chú thích. Kèm nút "Tải bản sạch" cho lúc gửi ảnh đi. Các trường EXIF khác mặc định bật |
| 6 | Ảnh để phẳng hay chia theo tháng? | Phẳng, đúng ý ban đầu là chung một thư mục |

## 7. Bước tiếp theo

1. Xem báo cáo của lượt "Backup tất cả" đầu tiên trên tài khoản thật.
2. Mở Zalo, cuộn một cuộc trò chuyện tới tin cũ nhất để thử phần xem tiếp từ bản backup.
3. So 5 cuộc trò chuyện trong bản backup với Zalo Web.
4. Mở Zalo giữa một lượt đang chạy ẩn, với tài khoản thật: Zalo phải dùng được ngay và lượt vẫn chạy xong.
5. Đưa 0.28.0 lên Web Store (đang là 0.25.0, tính tới 31/12/2026), theo mục 6 của [docs/store/ho-so.md](docs/store/ho-so.md).
6. Thử bản sao mã hoá và chỗ trống của Google Drive bằng tài khoản thật, và thử trên Windows.
