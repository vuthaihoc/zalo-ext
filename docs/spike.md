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

## Lõi Zalo (0.1, 0.2, 0.3, 0.4, 0.6, 0.8) — ĐỌC TIN VÀ TẢI ẢNH ĐẠT, CUỘN CÒN THIẾU

Extension thử: [spikes/zalo-core](../spikes/zalo-core/README.md). Thử ngày 22/12/2026, Chrome 157 trên Linux.

### Với một tài khoản Zalo thật

| Câu | Kết quả |
|---|---|
| 0.1 Đọc tin | **Đạt.** Đọc tin 7 ngày của mọi cuộc trò chuyện hết dưới 1 giây, tin hôm nay hết khoảng 0,1 giây. Không tin nào còn ở dạng mã hoá, không trùng id |
| 0.8 Ảnh | **Đạt.** 26/26 ảnh tải được bản gốc `oriUrl`, kể cả 5 ảnh trên 1 năm. **21/26 (81%) là JXL**, còn lại JPEG |
| 0.6 Tab nền | **Đạt.** Sau 10 phút tab đang ẩn vẫn đọc được trong khoảng 0,1 giây và vẫn nhận thêm tin mới |
| Sót tin | **Không sót trong 7 ngày gần nhất.** Mọi cuộc trò chuyện có tin hôm nay hoặc trong 2–7 ngày đều đã có tin cuối trong kho. Ở mức 8–30 ngày thiếu khoảng 40%, cũ hơn nữa thì gần như trống |
| 0.3 Chat cá nhân | **Mới thử một cuộc.** Hết tin có sẵn sau 2 lần cuộn, 3 lần cuộn tiếp không tải thêm được gì. Khớp với dự đoán: tin cá nhân cũ không có trên cloud |
| 0.2 Nhóm | **Chưa thử.** Bản 0.4.0 không cuộn nữa, xem mục "Tải tin cũ mà không cuộn" |
| 0.4 Side panel | **Chưa thử** khi đã đăng nhập |

Điều rút ra cho thiết kế:

- **Khoảng 70% cuộc trò chuyện không có tin nào trong máy.** "Backup tất cả" buộc phải mở và cuộn từng cuộc. "Backup hôm nay" cần kiểm tra sót: so tin cuối trong bảng xem trước với kho tin nhắn (phép thử `coverage`).
- Khoảng 10% cuộc trò chuyện không có tên trong bảng bạn bè và nhóm. Cần nguồn tên khác, và dùng id khi không tìm ra.
- `message` của tin chữ có lúc là chuỗi, có lúc là đối tượng với chữ nằm ở `title`. Phải đọc được cả hai.
- `fromUid` bằng `"0"` là tin của chính mình.
- Tin đã thu hồi vẫn còn một dòng, `message` không rỗng, đôi khi còn đường dẫn ảnh. Chưa rõ đó là nội dung gốc hay câu thông báo.
- `msgId` có 13 chữ số, còn id người dùng có 17–19 chữ số nên vẫn phải lưu dạng chuỗi.
- Trên màn hình, Zalo gắn tin theo `cliMsgId`, không phải `msgId`.
- Chrome 157 hiện được JXL trực tiếp (thử riêng bằng một ảnh mẫu).

### Trên hồ sơ trống, với tin giả

Tin giả được ghi vào kho của Zalo trên máy bằng chính hàm ghi của Zalo, với một phiên giả.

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
| Cuộn | Thử trên trang giả lập có 100 tin sẵn và 3 lượt tải thêm: nhận đúng lúc hết tin có sẵn, khớp 250/250 tin, tự dừng khi hết |
| Tải ảnh | Ảnh lỗi 404 thì chuyển sang cỡ kế tiếp. Thử với ảnh biểu tượng |

### Còn phải chạy với tài khoản thật

- 0.2: cuộn một nhóm nhiều tin, xem Zalo có tải thêm và ghi tin cũ vào kho không.
- 0.3: thêm vài chat cá nhân, trước và sau khi đồng bộ từ điện thoại.
- 0.4: đăng nhập sẵn trong side panel, giao diện chat ở bề rộng hẹp.

### Rút ra thêm khi viết bản 0.1.0

- Đối tượng tài khoản được xuất dưới tên rút gọn (`a`), không phải `default`, và tên này đổi theo bản. Tìm module phải xét mọi giá trị xuất ra.
- "Chặn chia sẻ": hàm hỏi của Zalo trả lời "không chặn" cho mọi cuộc khi cờ tính năng chưa nạp. Bộ đọc lấy thẳng danh sách chặn, không tìm thấy thì dừng.
- `e2eeStatus` của tin thường là `-1`; tin mã hoá đầu cuối là 3000 đến 3008.
- Thông báo nhóm do Zalo Web tự tạo có `msgId` không phải số.
- Khung Zalo bị ẩn trong side panel thì mỗi lần chờ ngắn nhất là một giây. Mọi thời hạn phải tính theo giờ thật, không theo số vòng lặp.
- Kích thước của `oriUrl`, `normalUrl` và `thumbUrl` ở ảnh JXL giống hệt nhau.
- Đang chạy mà đóng side panel thì lượt chạy 7 giây vẫn ghi xong. Chưa thử với lượt dài.

### Tải tin cũ mà không cuộn (0.4.0)

Tìm được khi đọc mã Zalo Web và thử trong trang thật với phiên giả và máy chủ giả. Tối 22/12/2026 đã chạy với tài khoản thật: máy chủ trả tin cũ, nhiều nhóm lùi được tới tin đầu tiên, không trùng, không sai ngày. **Chưa so với Zalo bằng mắt.**

- Khi người dùng cuộn lên, Zalo gọi `loadOldMessagesFromCloudForConversation`. Gọi thẳng hàm này thì không phải mở cuộc trò chuyện, nên không gửi "Đã xem".
- Chỉ nhóm và "Cloud của tôi" có tin cũ trên máy chủ. Chat cá nhân không có.
- Hàm trả lời **trước khi** Zalo ghi tin vào kho trên máy. Với cuộc chưa từng tải, việc ghi đi qua một hàng đợi có thể đứng yên, và tin không bao giờ xuất hiện trong kho. Đọc lại từ kho ngay sau đó sẽ thiếu tin mà không có lỗi nào. Vì vậy extension giữ luôn những tin Zalo vừa đưa (`src/zalo/fresh.ts`) rồi gộp với kho, và chỉ bỏ đi khi đã lưu xong đúng khoảng ngày đó.
- Zalo giữ một sổ các đoạn đã tải: `cloudSegmentCheck` (từng đoạn), `cloudFirstSmsLocalId` (tin cũ nhất đã tải), `hasMore` (máy chủ còn tin cũ hơn không). Hỏi từ một tin nằm trong đoạn đã tải thì Zalo nhảy thẳng xuống đáy đoạn rồi mới hỏi máy chủ.
- Hàm trả `undefined` khi không cần hỏi máy chủ, thường là đã hết tin. Lúc đó phải lấy mốc từ sổ, không được lấy tin cũ nhất có trên máy: một dòng thông báo lẻ nằm rất xa sẽ làm tưởng cả quãng giữa đã đủ.
- Sổ có thể ghi là đã tải trong khi tin không còn trên máy (chưa kịp ghi, hoặc đã bị dọn). Trước khi tin theo sổ, phải tìm thấy tin ở đáy đoạn. Không thấy thì gọi `getMoreTopFromCloud` của bộ tải để hỏi máy chủ từng trang, bỏ qua sổ.
- Người dùng chuyển sang cuộc khác thì Zalo bỏ bộ tải của cuộc cũ (`cacheMessageLoader`). Gọi lại hàm tải chính một lần là có lại.
- Tab bị ẩn quá 5 phút thì timer trong trang bị làm chậm. Bộ đọc không dùng vòng chờ trong trang, nhịp nghỉ tính ở offscreen document, nên tốc độ không đổi khi tab ẩn.

### Vùng chat của Zalo (cho phần xem tin cũ)

- `#messageView` bao ngoài, `#messageViewContainer` là khung cuộn tự vẽ, phần tử con đầu của nó mới là nơi cuộn thật, bên trong là `#messageViewScroll`.
- `header#header` gồm `.threadChat` (ảnh, tên) và `#headerBtns` (hàng nút, mỗi nút bọc trong `.rel.margin-right-4`). Cửa sổ rất hẹp thì không có `#headerBtns`, chỉ còn nút thông tin nằm cuối `#header`. Màu nút lấy từ biến `--button-tertiary-neutral-*`.
- Dòng dưới tên là `.threadChat__title > div.flx > div.flx.flx-al-c.w100`, các mục cách nhau bằng `div.new-separator`. Mục Phân loại là `div.flx.flx-al-c.flx-1`, bên trong có `i.label-ico-header` (chưa gắn nhãn) hoặc `.subtitle__label` (đã gắn). Mục này giãn hết phần còn lại của dòng, nên nút thêm vào phải đứng **trước** nó.
- Extension được tải lại thì mã cũ còn nằm trong tab Zalo và mất kết nối: `chrome.runtime.id` là `undefined`, mọi lệnh gọi `chrome.*` ném lỗi "Extension context invalidated." **ngay lập tức**, không qua Promise, kể cả `port.disconnect()`. `onDisconnect` không chạy. Vì vậy mọi lệnh gọi từ trang Zalo đi qua `src/zalo/alive.ts`.
- Khung nhúng cao 0 pixel hoặc bị ẩn thì Chrome ngưng vẽ bên trong, `ResizeObserver` không chạy. Muốn đo trước khi hiện thì để trong suốt.
- `#messageViewScroll` được tạo mới mỗi khi đổi cuộc trò chuyện, dùng để biết đã đổi.
- Lúc đang tải thêm có phần tử `.chat-list-delayed-loading-spinner`.
- Giao diện tối nhận ra bằng độ sáng của biến màu `--layer-background`.
- Khung của extension đặt trong trang Zalo không xin quyền thư mục được, Chrome báo lỗi. Phải mở một tab riêng để hỏi.
- Quyền "lần này" mất ngay khi tab cuối của extension đóng, khung trong trang Zalo không giữ được quyền. Vì vậy tab hỏi quyền không tự đóng.

### Lượt thích, mục Khác, ghim, nhãn (cho bản 0.11.0)

Tìm được khi đọc mã Zalo Web và thử trong trang thật với dữ liệu giả. Ngày 23/12/2026 người dùng đã chạy với tài khoản thật: lượt thích, lượt thích tới sau, mục Khác, ghim và nhãn đều khớp với Zalo.

- Lượt thích nằm ở bảng `Reaction.Reaction`, khoá là `rMsgId`, không nằm trong tin. Mỗi dòng có `reactions: { <uid>: { <loại>: <số lần> } }`; uid `0` là chính mình, loại `-1` là đã bỏ thích, số lần có thể là chữ như `"9k+"`.
- `rClientMsgId` là mã phía người gửi, cũng là giờ gửi, nên biết được tin nằm ở file ngày nào. Đồng hồ máy gửi lệch thì có thể sang ngày bên cạnh.
- `lastUpdate` đổi mỗi khi có người thả hay bỏ. Bản backup dựa vào đó để tìm lượt thích tới sau cho tin cũ.
- Tên biểu tượng lấy từ `reactionMsgInfo` trong cấu hình và bảng `Reaction.LiveEmoji`.
- Lượt thích chỉ tới qua luồng tin trực tiếp. Hàm tải tin cũ từ máy chủ không nhắc gì tới lượt thích, nên tin rất cũ có thể không có. Điều này chưa kiểm tra riêng.
- Mục Khác: đối tượng có `isArchivedChat` và `getCurrentListArchivedChat`. Hàm đầu báo lỗi khi Zalo chưa mở xong, nên mỗi phần phải đọc riêng.
- Ghim: `getListPinnedConversation`. Nhãn: bảng `Core.Label`, thành viên có thể là chữ hoặc đối tượng có `userId`, đôi khi thêm chữ `u` trước mã người.

### Biết cuộc nào vừa có tin (cho bản 0.14.0)

Đọc từ mã Zalo Web và thử trong trang thật với dữ liệu giả, ngày 24/12/2026. Chưa đối chiếu trên tài khoản thật.

- Bảng `Core.PreviewMsg` giữ tin cuối của từng cuộc, khoá là `convId`, có mục lục `messageTime`. Cột này là **chữ**, 13 chữ số, nên tìm theo khoảng bằng chữ cùng độ dài thì đúng thứ tự.
- Dòng trong bảng được Zalo mã hoá, nên đọc cả bảng nặng hơn nhiều so với đọc theo khoảng. Live mode hỏi theo khoảng, và mỗi phút đọc cả bảng một lần phòng khi có dòng ghi giờ kiểu khác.
- Tin bị thu hồi giữ nguyên `msgId`, chỉ đổi loại thành `MSG_UNDO`. Tin không phải tin cuối thì bảng này không đổi, nên phải tìm riêng trong bảng tin.
- Tin bị xoá với mọi người cũng giữ `msgId`, loại là `MSG_DEL_EVERYONE` (-27), thêm cột `uidSenderDel` là mã người xoá (`"0"` là chính mình). Zalo hiện là "‹Tên› đã xóa tin nhắn này". Trong nhóm, chỉ quản trị viên xoá được tin của người khác. Đọc từ mã Zalo Web ngày 28/12/2026; nhật ký backup thật có gặp loại này.
- `Conversation`, `Friend`, `Group` có khoá là `userId`. `getMulti` có thể báo lỗi khi thiếu khoá, `getMultiIfExists` thì bỏ qua khoá thiếu.
- Bảng tin cuối có thể đổi trước khi tin được ghi xuống máy, nên đọc không thấy tin thì phải đợi rồi đọc lại.
- Trong mã có sự kiện `ReceiveNewMsg`. **Không dùng**, vì phiên giả không nhận tin thật nên không kiểm chứng được nó báo lúc nào và có báo đủ không.

## 0.7 Chọn thư mục Google Drive có sẵn — BỎ

**Quyết định 23/12/2026 (0.12.0):** không dùng Picker. Extension tự tạo thư mục rồi người dùng kéo nó đi đâu trong Drive cũng được, nên việc chọn thư mục có sẵn không còn cần nữa. Mã thử vẫn để ở [spikes/drive-folder](../spikes/drive-folder), không dùng trong bản chính.

Đã xem với máy chủ thật của Google bằng mã giả (23/12/2026): `www.googleapis.com` (đọc, ghi, tải lên) và `oauth2.googleapis.com/token` đều nhận lời gọi thẳng từ trang của extension, nên không cần quyền host. **Chưa biết:** khi bắt đầu tải file lớn, phần đầu `Location` có đọc được không; mã đã có đường dự phòng ghép từ `X-GUploader-UploadID`.

Ghi chép cũ:

Dừng ngày 22/12/2026 để ưu tiên tính năng khác; làm tiếp khi thêm kho Drive. Mã thử đã viết ở [spikes/drive-folder](../spikes/drive-folder) và chạy đúng với máy chủ Google giả. **Chưa chạy với Google thật**, nên câu hỏi chính (chọn thư mục rồi có tạo được file bên trong không) vẫn chưa có câu trả lời.

Điều đã biết từ tài liệu Google: Picker dạng này chỉ nhận quyền `drive.file`, không ghép với quyền khác. Khi màn hình đồng ý còn ở chế độ "Testing", refresh token hết hạn sau 7 ngày.

### Nhãn dán (cho bản 0.15.0)

Tin nhãn dán chỉ có mã nhãn và mã bộ. Phần còn lại nằm ở nơi khác:

- **Chữ và địa chỉ hình:** bảng `Sticker` trong kho của Zalo trên máy, khoá `[cateId, id]`, có `text`, `stickerUrl`, `stickerWebpUrl`. Bảng chỉ có những nhãn Zalo đã từng hiện. Nhãn khác thì nhờ `getStickerDataById(cateId, id)`, đúng hàm Zalo gọi khi hiện nhãn: hàm này hỏi máy chủ rồi ghi vào bảng. Gặp lỗi nó trả về chính lỗi đó chứ không ném ra. Chưa biết `text` trên tài khoản thật thường ghi gì; bản thân Zalo chỉ hiện "[Sticker]".
- **Tên bộ:** `getStickerCategoriesV2()`. Không dùng `getStickerCateDataById` vì với bộ lạ nó ghi thêm vào danh sách bộ nhãn của người dùng.
- **Hình:** `https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=<mã nhãn>&size=240`, không cần đăng nhập. Nhãn thường trả về PNG. Nhãn động đời mới trả về một file zip gồm các khung PNG; khung đầu thường mới có một phần hình, vài bộ có nền đen ngay trong khung. Bộ Củ hành có sẵn (mã bộ 0) nằm ở `https://stc-chat.zdn.vn/images/stickers/default/thumb/<mã nhãn>.png`.
