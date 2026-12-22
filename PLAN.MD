# Kế hoạch triển khai

> Cập nhật: 22/12/2026. Thiết kế tính năng và định dạng lưu trữ nằm ở [IDEA.MD](IDEA.MD).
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

- **Kho lưu trữ chỉ cần thư mục trên máy cho đến hết giai đoạn 7** (quyết định 22/12/2026). S3 và Drive làm sau, không chặn tính năng nào.
- Giai đoạn 2 và 3 không cần Zalo, làm song song với giai đoạn 0 được.
- Giai đoạn 7 có thể bắt đầu bằng dữ liệu mẫu, không phải chờ 6.
- **Lý do đặt Backup hàng ngày trước Backup tất cả:** tin mới có thể bị dọn khỏi trình duyệt, nên giữ được tin từ hôm nay trở đi là việc gấp hơn.

---

## 2. Công nghệ

| Phần | Chọn | Lý do |
|---|---|---|
| Khung build | WXT + TypeScript | Sinh manifest MV3, hỗ trợ script MAIN world, tự nạp lại khi sửa |
| Giao diện | React + Tailwind | Dùng chung cho side panel và tab Thư viện |
| Thư mục trên máy | File System Access API | Có sẵn trong Chrome, không cần cài thêm chương trình |
| S3 | `aws4fetch` | Nhỏ, chỉ ký SigV4 trên `fetch`; Cloudflare có hướng dẫn dùng với R2 |
| Google Drive | Gọi REST trực tiếp | Không cần thư viện Google; MV3 cấm nạp mã từ xa |
| Tìm kiếm | SQLite WASM + FTS5 trên OPFS | Không phải nạp toàn bộ chỉ mục vào RAM |
| Metadata ảnh | Tự viết phần chèn khối EXIF/XMP | Chỉ chèn byte, không nén lại ảnh |
| Test | Vitest, Playwright, MinIO (Docker) | Test lõi, test extension thật, test S3 trên máy |

Khoá phiên bản thư viện khi tạo dự án, chọn bản ổn định mới nhất lúc đó.

### Cấu trúc mã nguồn

```
zalo-ext/
├── IDEA.MD, PLAN.MD
├── wxt.config.ts
├── entrypoints/
│   ├── background.ts              # service worker: hẹn giờ, hàng đợi, token
│   ├── zalo-main.content.ts       # MAIN world: đọc kho Zalo, đọc React
│   ├── zalo.content.ts            # isolated: cuộn, chuẩn hoá, gửi lô
│   ├── offscreen/                 # media, EXIF, gộp file, tải lên, SQLite
│   ├── sidepanel/
│   └── library/                   # tab Thư viện toàn màn hình
├── src/
│   ├── core/                      # thuần TypeScript, không phụ thuộc Chrome
│   │   ├── schema.ts  normalize.ts  merge.ts  day.ts
│   │   ├── naming.ts  context.ts  markdown.ts
│   │   └── image-meta/{jpeg,png,webp,xmp}.ts
│   ├── zalo/                      # MỌI thứ phụ thuộc Zalo nằm ở đây
│   │   ├── store-reader.ts        # lớp A
│   │   ├── scroller.ts            # lớp B
│   │   ├── dom-reader.ts          # lớp C
│   │   ├── selectors.ts
│   │   └── health.ts              # tự kiểm tra còn tương thích không
│   ├── storage/{driver,local,s3,drive,memory,outbox}.ts
│   ├── engine/{jobs,checkpoint,runner,daily,crawl-all}.ts
│   ├── search/{db,query,rebuild}.ts
│   └── ui/
└── tests/{unit,integration,e2e,fixtures}/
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
  description?: string;            // chỉ Drive dùng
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

Không có hàm xoá trong `StorageDriver`. Đây là chủ ý: lỗi phần mềm không thể xoá mất kho.

Thư mục trên máy không có `etag`, nên driver ghép từ thời điểm sửa cuối và kích thước file.

---

## 3. Chi tiết từng giai đoạn

### Giai đoạn 0: Thử nghiệm kỹ thuật

Extension thử nghiệm nhỏ, mã bỏ đi sau khi xong. **Cần một tài khoản Zalo thật do bạn tự đăng nhập**; nên dùng tài khoản phụ.

| # | Câu hỏi | Cách thử | Nếu không được |
|---|---|---|---|
| 0.1 ◐ | Gọi được lớp dữ liệu của Zalo từ MAIN world, nội dung đã giải mã? | Lấy hàm nạp module qua `webpackJsonp`, tìm module theo **đặc điểm** (có `Core.Message.getAll`), không theo mã module vì mã đổi mỗi bản | Dùng lớp C (React/DOM) làm chính; phải cuộn cả khi backup hôm nay |
| 0.2 | Tin nhóm cũ tải từ cloud khi cuộn có được ghi vào kho cục bộ? | Cuộn một nhóm, đếm tin trước và sau bằng lớp A | Đọc tin từ React ngay trong lúc cuộn |
| 0.3 | Chat cá nhân cuộn được đến đâu, trước và sau khi đồng bộ điện thoại? | So ngày cũ nhất ở vài cuộc trò chuyện | Ghi rõ giới hạn trên giao diện |
| 0.4 ◐ | Zalo nhúng trong side panel có đăng nhập sẵn, dùng ổn ở bề rộng hẹp? | Nhúng iframe, thử khi có và không có tab Zalo khác | Side panel chỉ chứa Backup + Thư viện, Zalo mở ở tab |
| 0.5 | Chặn `seenv2` có thực sự ngăn "Đã xem", và gỡ chặn có gửi bù không? | Hai tài khoản thử với nhau | Cảnh báo rõ trước khi Backup tất cả |
| 0.6 | Tab Zalo mở nền có tải xong để lớp A đọc được? | Mở tab ẩn, đọc thử sau 10 phút | Backup hàng ngày mở cửa sổ nhỏ |
| 0.7 ⏸ | Picker qua OAuth URL có trả về id **thư mục**, và tạo file bên trong được với `drive.file`? | Thử với `allow_folder_selection=true` | Chỉ hỗ trợ nhập đường dẫn, extension tự tạo thư mục |
| 0.8 | URL ảnh tải được từ extension, sống bao lâu, bao nhiêu ảnh là JXL? | Tải 50 ảnh cũ/mới | Tải ngay khi gặp; điều chỉnh xử lý JXL |
| 0.9 ✅ | Quyền ghi thư mục "mỗi lần truy cập" có còn sau khi khởi động lại Chrome, với extension? Offscreen document ghi được mà không cần bấm? | Chọn thư mục ở side panel và ở tab riêng, tắt hẳn Chrome, mở lại, cho hẹn giờ tự ghi. Thử trên Linux và Windows | Dùng hàng chờ, bấm "Cho phép lại" một lần mỗi lần mở Chrome |

Câu 0.9 đã đạt trên Linux, còn thiếu Windows; xem [docs/spike.md](docs/spike.md). Câu 0.7 tạm dừng, chuyển sang giai đoạn 8. Ưu tiên 0.1, 0.2, 0.3, 0.4, 0.6 và 0.8: extension thử đã viết xong, phần không cần đăng nhập đã chạy đúng (◐), còn chờ chạy với tài khoản Zalo thật.

**Xong khi:** có `docs/spike.md` trả lời các câu trừ 0.7, kèm dữ liệu mẫu đã ẩn danh đưa vào `tests/fixtures/`.
**Điểm quyết định:** nếu 0.1 **và** lớp C đều không ổn định thì dừng lại bàn hướng khác trước khi làm tiếp.

### Giai đoạn 1: Khung extension

- [ ] Khởi tạo git, WXT, TypeScript strict, lint, Vitest, CI build.
- [ ] Manifest với quyền tối thiểu (IDEA mục 10), Chrome ≥ 122.
- [ ] Side panel 4 tab, mở bằng icon và phím tắt.
- [ ] Tab Zalo: nhúng iframe, phát hiện Zalo đang mở nơi khác, hai nút chuyển.
- [ ] Kênh thông điệp có kiểu giữa MAIN ⇄ content ⇄ service worker ⇄ offscreen; thông điệp với MAIN có mã phiên ngẫu nhiên.
- [ ] `health()`: báo từng khả năng (đọc kho / cuộn / DOM) còn chạy hay không.

**Xong khi:** cài bản unpacked, mở side panel thấy Zalo đã đăng nhập, tab Backup hiện đúng tên tài khoản và số cuộc trò chuyện.

### Giai đoạn 2: Lõi dữ liệu

- [ ] `schema.ts`: kiểu dữ liệu và kiểm tra hợp lệ cho mọi file JSON trong IDEA mục 7.
- [ ] `normalize.ts`: tin thô → tin chuẩn. Id luôn là chuỗi. Loại lạ → `unknown` + `raw`.
- [ ] `day.ts`: chia ngày theo múi giờ của kho.
- [ ] `merge.ts`: gộp theo quy tắc IDEA 7.1.
- [ ] `naming.ts`: bỏ dấu (cả `đ`), giới hạn độ dài, ký tự an toàn cho S3 và Windows.
- [ ] `context.ts`: chọn ngữ cảnh cho ảnh lẻ theo IDEA 8.2.
- [ ] `markdown.ts`: JSON → MD, thoát ký tự đặc biệt.
- [ ] `image-meta/` ghi: chèn EXIF/XMP theo bảng trường ở IDEA 8.3 vào JPEG, PNG, WebP; giữ EXIF có sẵn; hàm gỡ metadata cho "bản sạch".
- [ ] `image-meta/` đọc: lấy lại các trường `khochat:` từ ảnh. JPEG và PNG đặt metadata ở đầu file để chỉ cần đọc đoạn đầu; WebP đặt ở cuối nên phải dò theo khối.

**Xong khi**, bằng test tự động:

- Gộp cùng dữ liệu hai lần cho kết quả giống hệt; gộp khác thứ tự cũng vậy.
- Id 19 chữ số đi qua toàn bộ quy trình không sai một chữ số.
- Tin lúc 23:59 và 00:01 vào đúng hai ngày, kể cả khi máy ở múi giờ khác.
- Ảnh sau khi chèn metadata giải mã ra đúng từng pixel như trước; `exiftool` đọc được tiếng Việt.
- Ghi rồi đọc lại metadata cho đúng mọi trường, kể cả tên có dấu, emoji và ngữ cảnh 300 ký tự.

### Giai đoạn 3 và 8: Kho lưu trữ

Giai đoạn 3 chỉ làm phần **Thư mục trên máy** và phần chung. Các mục **S3** và **Google Drive** bên dưới thuộc giai đoạn 8.

**Thư mục trên máy**
- [ ] Chọn thư mục trong **tab cài đặt**, không gọi hộp chọn từ side panel (chọn ở panel thì lần xin lại đầu tiên không có lựa chọn "mỗi lần truy cập"). Gợi ý tạo thư mục con khi Chrome từ chối Documents/Desktop/Downloads.
- [ ] Bước hai của thiết lập: đóng và mở lại tab, bấm "Cho phép lại", chọn "Cho phép mỗi lần truy cập".
- [ ] Nhận biết quyền lâu dài bằng cách kiểm tra quyền khi không còn trang nào mở; chưa có thì nhắc làm bước hai.
- [ ] Khi thiếu quyền, mọi tab của extension đều hiện nút "Cho phép lại" ở chỗ dễ thấy.
- [ ] Lưu quyền truy cập thư mục trong IndexedDB; offscreen document đọc và ghi.
- [ ] Kiểm tra quyền trước mỗi lượt chạy; mất quyền thì hiện dấu `!` và nút "Cho phép lại".
- [ ] Phát hiện trình duyệt không hỗ trợ (Brave tắt sẵn), ổ ngoài chưa cắm, ổ đầy.
- [ ] Coi file rỗng là chưa lưu và ghi lại (Chrome tạo tên file trước, ghi nội dung sau).
- [ ] Làm sạch tên file gốc: ký tự cấm, `~`, emoji ghép, tên dành riêng của Windows, đuôi `.lnk`/`.local`.

**S3**
- [ ] Form cấu hình, xin quyền đúng tên miền endpoint, nút Kiểm tra kết nối.
- [ ] `get/put/list`, `If-Match`, `If-None-Match`, multipart cho file > 100 MB.
- [ ] Thông báo lỗi dễ hiểu: sai khoá, sai region, sai bucket, thiếu quyền, lệch giờ máy.

**Google Drive**
- [ ] Tạo Google Cloud project, OAuth client, quyền `drive.file`.
- [ ] Đăng nhập bằng `getAuthToken`; dự phòng `launchWebAuthFlow` cho trình duyệt nhân Chromium khác (cần thử trên Edge, Brave, Cốc Cốc).
- [ ] Chọn root: nhập đường dẫn, và Picker nếu 0.7 thành công.
- [ ] Bảng đường dẫn → `fileId` lưu trên máy, dựng lại được từ `appProperties.k`.
- [ ] Upload multipart cho file nhỏ, resumable cho file lớn.

**Chung**
- [ ] Hàng chờ (`outbox.ts`) lưu trong bộ nhớ riêng của extension trên đĩa: giữ dữ liệu khi kho chưa ghi được, giới hạn dung lượng, ghi tiếp đúng thứ tự khi kho sẵn sàng.
- [ ] Chạy song song có giới hạn, gặp 403/429/5xx thì chờ tăng dần.
- [ ] Bộ test chung chạy cho mọi driver: `memory`, thư mục trên máy, S3 (MinIO), Drive.

**Xong khi:**

- Ghi 1.000 file nhỏ và 1 file 200 MB vào cả ba kho.
- S3, Drive: ngắt mạng giữa chừng rồi nối lại vẫn đủ file, không trùng; hai máy cùng sửa một file ngày thì cuối cùng file có đủ tin của cả hai.
- Thư mục trên máy: thu hồi quyền giữa chừng, bấm "Cho phép lại", mọi file trong hàng chờ được ghi đủ.
- Chép nguyên thư mục trên máy lên S3 bằng công cụ khác, rồi trỏ extension sang S3: nhận ra kho cũ và chạy tiếp.

### Giai đoạn 4: Backup hôm nay ⭐

- [ ] `store-reader.ts`: danh sách cuộc trò chuyện, tin theo khoảng thời gian, tên người gửi.
- [ ] Bộ lọc: chặn chia sẻ, E2EE, tin tự xoá, loại media, dung lượng.
- [ ] Tải media: chọn bản tốt nhất, tính `sha256`, chèn EXIF, đặt tên, ghi vào kho.
- [ ] Ghi theo thứ tự media → JSON → MD → `_index` → `info.json` → `conversations.json`.
- [ ] Nút "Backup hôm nay" và "Backup cuộc trò chuyện này" (có chọn khoảng ngày, chưa cuộn).
- [ ] Tiến độ, nhật ký `_runs/`, báo cáo kết thúc.

**Xong khi:**

- Chạy trên tài khoản thử: số tin trong JSON khớp số tin thấy trên Zalo Web ở 5 cuộc trò chuyện chọn ngẫu nhiên.
- Bấm 3 lần liên tiếp: không có tin hay ảnh trùng.
- Tắt service worker giữa chừng: tự chạy tiếp đến hết.
- Mở file MD bằng VS Code thấy đúng ảnh.

### Giai đoạn 5: Backup hàng ngày

- [ ] Hẹn giờ bằng `chrome.alarms`, kiểm tra và tạo lại hẹn giờ mỗi lần service worker khởi động.
- [ ] Phạm vi: từ ngày chốt gần nhất, tối thiểu hôm qua, đến hôm nay. Chốt `closed: true` cho ngày đã qua.
- [ ] Khi mở Chrome: nếu lỡ giờ thì chạy bù sau 2 phút.
- [ ] Mở tab Zalo nền khi cần, đóng lại nếu do extension mở; chặn Chrome giải phóng tab trong lúc chạy.
- [ ] Khoá để hai lượt chạy không chồng nhau.
- [ ] Kho chưa ghi được thì vẫn lấy tin và ảnh về hàng chờ, không bỏ lượt chạy.
- [ ] Thông báo khi lỗi; im lặng khi thành công (đổi được).

**Xong khi:** giả lập tắt máy 4 ngày rồi mở lại, đủ file cho cả 4 ngày; thử đăng xuất Zalo, thu hồi quyền Drive và mất quyền thư mục đều có thông báo đúng.

### Giai đoạn 6: Backup tất cả

- [ ] Màn hình chuẩn bị (IDEA 4.4): nhắc đồng bộ, phạm vi, media, giới hạn ngày.
- [ ] Tách Zalo ra cửa sổ riêng, phát hiện khi cửa sổ bị ẩn và nhắc.
- [ ] `scroller.ts`: mở cuộc trò chuyện, cuộn lên, nhận biết "đã tải thêm / hết tin / lỗi".
- [ ] Mốc sau mỗi lô: cuộc trò chuyện, id và thời gian cũ nhất đã lưu.
- [ ] Chặn "Đã xem" trong lúc chạy; **luôn gỡ chặn** khi xong, lỗi, hoặc khi extension khởi động lại.
- [ ] Giãn nhịp ngẫu nhiên, nghỉ định kỳ, tự ngắt khi lỗi liên tiếp, captcha hoặc đăng xuất.
- [ ] Tạm dừng, tiếp tục, bỏ qua cuộc trò chuyện hiện tại, dừng.
- [ ] Ghi `coverage` và `stopReason`; báo cáo cuối, nút "Chạy lại các mục lỗi".

**Xong khi:**

- Chạy hết 20 cuộc trò chuyện của tài khoản thử không cần can thiệp.
- Tắt Chrome giữa chừng rồi mở lại: chạy tiếp từ mốc, không làm lại từ đầu.
- Một nhóm trên 5.000 tin: ngày cũ nhất lưu được bằng ngày cũ nhất cuộn tay được.
- Chạy lần hai trên kho đã đủ: chỉ kiểm tra và bỏ qua, không tải lại ảnh.

### Giai đoạn 7: Thư viện

- [ ] SQLite trong offscreen Worker: bảng tin, media, cuộc trò chuyện, FTS5 đã bỏ dấu. Chỉ một nơi mở database.
- [ ] Cập nhật chỉ mục ngay sau mỗi lần backup.
- [ ] "Nạp lại chỉ mục" từ `_index/`; dự phòng dựng lại từ file ngày.
- [ ] "Quét lại ảnh": khôi phục chỉ mục ảnh từ EXIF/XMP, thiếu thì lấy từ tên file.
- [ ] Xếp hạng kết quả ảnh: khớp chú thích thật trước, khớp ngữ cảnh phỏng đoán sau.
- [ ] Màn hình Tin nhắn: danh sách, dòng thời gian, lịch tháng, phân biệt "không có tin" với "chưa backup".
- [ ] Màn hình Ảnh: lưới cuộn mượt, lọc, xem đoạn chat quanh ảnh.
- [ ] Màn hình File & link.
- [ ] Tìm kiếm với bộ lọc `from: in: has: before: after:`.
- [ ] Cache ảnh có giới hạn dung lượng; tải bản sạch; làm mờ; xuất ZIP.

**Xong khi:** với 300.000 tin mẫu, tìm một từ ra kết quả dưới 0,5 giây; `hoa don` tìm được "hoá đơn" và `duong` tìm được "đường"; máy mới chỉ có thông tin kho vẫn duyệt và tìm được; xoá `_index/` và toàn bộ file ngày rồi "Quét lại ảnh" vẫn tìm được ảnh theo người gửi, nhóm và mô tả.

### Giai đoạn 9: Hoàn thiện và phát hành

- [ ] Tự kiểm tra tương thích mỗi lần Zalo ra bản mới; lớp A hỏng thì tự chuyển sang lớp C và báo.
- [ ] Hướng dẫn lần đầu: chọn kho → chọn root/prefix → backup thử hôm nay.
- [ ] Trang hướng dẫn tạo khoá S3/R2/MinIO kèm policy mẫu.
- [ ] Rà soát bảo mật: khoá không lọt vào log, nhật ký, hay trang Zalo.
- [ ] Nút xoá dữ liệu trên máy; nâng cấp `schemaVersion`.
- [ ] Đọc **điều khoản sử dụng của Zalo** (chưa rà trong tài liệu này) và quyết định cách phát hành.
- [ ] Hồ sơ Web Store: chính sách riêng tư, cam kết Limited Use, giải trình từng quyền, tên và biểu tượng không gây nhầm với Zalo.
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
| 2 | Thứ tự làm các kho? | **Đã chốt:** thư mục trên máy trước, S3 và Drive để sau các tính năng chính |
| 3 | Backup tin mã hoá đầu cuối? | Không, bật riêng khi cần |
| 4 | Tin đã thu hồi: giữ hay xoá nội dung? | Giữ bản đã lưu, đánh dấu đã thu hồi |
| 5 | EXIF có kèm đoạn chat ngữ cảnh không? | Có, để tìm được ảnh không chú thích. Kèm nút "Tải bản sạch" cho lúc gửi ảnh đi. Các trường EXIF khác mặc định bật |
| 6 | Ảnh để phẳng hay chia theo tháng? | Phẳng, đúng ý ban đầu là chung một thư mục |

## 7. Bước tiếp theo

1. Trả lời mục 6, hoặc đồng ý với các mặc định.
2. Chuẩn bị tài khoản Zalo phụ và một nhóm thử có nhiều tin cũ.
3. Làm tiếp Giai đoạn 0 với phần lõi Zalo: 0.1, 0.2, 0.3, 0.4, 0.6, 0.8 (0.9 đã đạt trên Linux, 0.7 tạm dừng). Kết quả 0.1 và 0.2 quyết định phần lớn cách viết giai đoạn 4 và 6.
