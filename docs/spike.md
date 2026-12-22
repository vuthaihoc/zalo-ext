# Kết quả Giai đoạn 0

## 0.9 Quyền ghi thư mục trên máy — ĐẠT (Linux)

Ngày thử: 22/12/2026. Chrome 157.0.8103.78 bản chính thức, Ubuntu, hồ sơ trình duyệt mới tạo riêng cho việc thử. Mã thử: [spikes/local-folder](../spikes/local-folder).

**Kết luận:** sau khi người dùng chọn "Cho phép mỗi lần truy cập" (Allow on every visit), extension tự ghi được vào thư mục sau khi tắt mở Chrome, từ offscreen document, không có trang nào mở và không cần bấm. Đã xác nhận trên 3 hồ sơ độc lập.

### Đã quan sát được gì

| Tình huống | Kết quả |
|---|---|
| Mở hộp chọn thư mục từ tab của extension | Được. Chrome hỏi thêm một câu xác nhận cho sửa file |
| Mở hộp chọn thư mục từ side panel | Được. Không hỏi thêm |
| Chọn chính thư mục Downloads | Chrome từ chối, kèm nút chọn thư mục khác |
| Vừa chọn xong, còn tab hoặc side panel mở | Offscreen document ghi được |
| Vừa chọn xong, **đóng hết** tab và side panel | **Mất quyền ngay**, chưa cần khởi động lại Chrome |
| Đóng tab nhưng side panel còn mở, hoặc ngược lại | Còn quyền |
| Đã chọn "mỗi lần truy cập", đóng hết trang | Ghi được, theo hẹn giờ mỗi phút |
| Đã chọn "mỗi lần truy cập", tắt hẳn Chrome rồi mở lại | Ghi được ngay lúc khởi động và ở các lần hẹn giờ sau |

### Khi nào Chrome đưa ra lựa chọn "mỗi lần truy cập"

Lựa chọn này không hiện ở lần chọn thư mục đầu tiên. Nó chỉ hiện khi gọi `requestPermission()` **từ một tab**, sau khi quyền đã mất.

| Trình tự trước khi bấm "Cho phép lại" ở tab | Chrome hỏi |
|---|---|
| Chọn thư mục ở **tab** → đóng tab → mở lại tab | 3 lựa chọn, có "mỗi lần truy cập" |
| Chọn thư mục lần đầu ở **side panel** → đóng hết → mở tab | Chỉ Cho phép / Không |
| Mở tab rồi đóng mà **không** bấm "Cho phép lại" → mở lại tab | Chỉ Cho phép / Không |
| Mở rồi đóng side panel mà không xin lại → mở tab | 3 lựa chọn |
| Offscreen document thử ghi và thất bại → mở tab | 3 lựa chọn |
| Gọi `requestPermission()` từ **side panel** sau khi khởi động lại | Không hỏi gì, cấp quyền luôn, nhưng chỉ đến khi đóng panel |

Khi đã rơi vào câu hỏi hai lựa chọn: bấm Cho phép, đóng tab, mở lại rồi bấm "Cho phép lại" thì ba lựa chọn hiện trở lại.

### Áp dụng vào thiết kế

1. Nút "Chọn thư mục" trong side panel mở một **tab cài đặt**, không gọi hộp chọn ngay trong panel.
2. Thiết lập có hai bước: chọn thư mục, rồi đóng và mở lại tab để bấm "Cho phép lại" và chọn "mỗi lần truy cập".
3. Extension không đọc được người dùng đã chọn "lần này" hay "mỗi lần". Cách biết: kiểm tra quyền lúc không còn trang nào mở. Mất quyền nghĩa là chưa có quyền lâu dài, cần nhắc.
4. Khi đang thiếu quyền, tab nào của extension mở ra cũng phải hiện nút "Cho phép lại" ở chỗ dễ thấy, kể cả tab Thư viện, vì mở rồi đóng tab mà không bấm sẽ làm mất lựa chọn "mỗi lần truy cập" ở lần sau.
5. Side panel vẫn có nút "Cho phép lại" để ghi hàng chờ ngay. Không dựa vào việc nó không hỏi: hành vi này không có trong tài liệu Chrome và có thể đổi.
6. Vẫn giữ hàng chờ, vì người dùng có thể chọn "lần này" hoặc thu hồi quyền.

### Chưa thử

- Windows và macOS, Edge.
- Bản cài từ Chrome Web Store (mới thử bản "Load unpacked").
- Quyền còn sau nhiều ngày, sau khi cập nhật Chrome hoặc cập nhật extension.
- Ổ cứng ngoài bị rút ra rồi cắm lại.
- Cách bấm: phần lớn các lần bấm dùng chuột giả lập ở mức hệ thống; ở các phép so sánh loại câu hỏi, nút "Cho phép lại" được bấm qua công cụ gỡ lỗi của Chrome. Luồng khuyên dùng đã chạy trọn vẹn bằng chuột.

## Lõi Zalo (0.1, 0.2, 0.3, 0.4, 0.6, 0.8) — ĐÃ THỬ PHẦN KHÔNG CẦN ĐĂNG NHẬP

Extension thử: [spikes/zalo-core](../spikes/zalo-core/README.md). Thử ngày 22/12/2026, Chrome 157 trên Linux, hồ sơ trình duyệt trống, **chưa dùng tài khoản Zalo thật nào**. Tin nhắn trong các phép thử là tin giả, ghi vào kho của Zalo trên máy bằng chính hàm ghi của Zalo, với một phiên giả.

### Đã quan sát được gì

| Việc | Kết quả |
|---|---|
| Lấy hàm nạp module từ trang thật | Được. Tìm lớp dữ liệu theo đặc điểm ra đúng một module |
| Đọc tin theo ngày | Đúng số lượng, kể cả tin lúc đúng 0 giờ và tin trước đó 1 mili giây |
| Nội dung trong IndexedDB | `message` **bị mã hoá**; đọc qua lớp dữ liệu của Zalo thì ra chữ. Đọc thẳng IndexedDB là không đủ |
| Chưa đăng nhập | Mọi lệnh đọc **chờ mãi, không báo lỗi**. Phải tự đặt giới hạn thời gian |
| Không có `*.zalo.me` trong quyền host | Mã QR đăng nhập không hiện trong side panel, cookie không sang được khung nhúng |
| Có `*.zalo.me` trong quyền host | Mã QR hiện. Cookie thử (kể cả `SameSite=Strict`) và `localStorage` dùng chung giữa tab và side panel |
| Trang đăng nhập | Nhúng ngầm thêm một khung `chat.zalo.me`; phải bỏ qua khung này |
| Bề rộng 360 px | Trang đăng nhập bị cắt bên phải. Thu còn 60% thì khung có bề rộng 600 px |
| Cuộn | Thử trên trang giả lập: thêm 4 lượt 50 tin, rồi dừng sau 3 lần không có gì mới |
| Tải ảnh | Ảnh lỗi 404 thì chuyển sang cỡ kế tiếp. Mới thử với ảnh biểu tượng, chưa phải ảnh chat |

### Còn phải chạy với tài khoản thật

- 0.1: cấu trúc tin nhắn thật của từng loại tin.
- 0.2, 0.3: Zalo có ghi tin cũ vào kho khi cuộn không, lùi được đến đâu.
- 0.4: đăng nhập sẵn trong side panel, giao diện chat ở bề rộng hẹp.
- 0.6: tab nền có tải đủ tin mới không.
- 0.8: ảnh chat tải được không, sống bao lâu, bao nhiêu ảnh là JXL.

## 0.7 Chọn thư mục Google Drive có sẵn — TẠM DỪNG

Dừng ngày 22/12/2026 để ưu tiên tính năng khác; làm tiếp khi thêm kho Drive. Mã thử đã viết ở [spikes/drive-folder](../spikes/drive-folder) và chạy đúng với máy chủ Google giả. **Chưa chạy với Google thật**, nên câu hỏi chính (chọn thư mục rồi có tạo được file bên trong không) vẫn chưa có câu trả lời.

Điều đã biết từ tài liệu Google: Picker dạng này chỉ nhận quyền `drive.file`, không ghép với quyền khác. Khi màn hình đồng ý còn ở chế độ "Testing", refresh token hết hạn sau 7 ngày.
