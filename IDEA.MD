# ZaloKeep Pro: sao lưu và tra cứu tin nhắn Zalo Web

> Tên tạm. Khi lên Chrome Web Store không nên đặt tên bắt đầu bằng "Zalo", để tránh bị hiểu là sản phẩm chính thức.
> Cập nhật: 22/12/2026. Kế hoạch triển khai nằm ở [PLAN.MD](PLAN.MD).

## 1. Tóm tắt

Chrome extension (Manifest V3) chạy cùng `chat.zalo.me`, làm ba việc:

1. **Side Panel**: mở Zalo và bảng điều khiển backup ngay cạnh trang đang xem.
2. **Backup** tin nhắn, ảnh, file vào **thư mục trên máy**, Google Drive hoặc S3 của chính người dùng, trong thư mục hoặc prefix tự chọn.
3. **Thư viện**: tìm và duyệt lại tin nhắn, ảnh đã lưu, kể cả khi Zalo không còn giữ.

Không có server trung gian. Dữ liệu đi thẳng từ trình duyệt đến kho của người dùng.

**Giới hạn cần biết trước:** extension chỉ lưu được những gì Zalo Web tải được. Tin nhắn nhóm cũ thường kéo thêm được từ cloud của Zalo. Tin nhắn cá nhân cũ thì phụ thuộc dữ liệu đã đồng bộ từ điện thoại (xem mục 3).

---

## 2. Khảo sát extension hiện có

Nguồn: 8 kết quả mà [trang tìm "zalo" trên Chrome Web Store](https://chromewebstore.google.com/search/zalo) trả về, cộng 1 extension tìm được qua web. Số liệu ngày 22/12/2026.

| Extension | Người dùng | Làm gì | Rút ra cho dự án |
|---|---|---|---|
| [ZaDark](https://chromewebstore.google.com/detail/llfhpkkeljlgnjgkholeppfnepmjppob) | ~7.000, 4,8★ | Dark mode, chống nhìn trộm, ẩn "đã xem/đang soạn", dịch, emoji | Mã nguồn mở (MPL-2.0). Học cách chặn "đã xem" bằng `declarativeNetRequest` và cách đọc id cuộc trò chuyện từ React |
| [Tự động dịch zalo](https://chromewebstore.google.com/detail/abeeejocabhdahopehakmmgmdfkbnemb) | ~3.000 | Dịch tin nhắn 2 chiều | Ngoài phạm vi |
| [Zalo Tool](https://chromewebstore.google.com/detail/gfbeladbhagkflpeihlkmledildhfhgk) | ~1.000 | Kết bạn/nhắn hàng loạt, nhiều tài khoản | **Không làm** phần spam. Có ghi nhận nhu cầu nhiều tài khoản |
| [zalo cookies](https://chromewebstore.google.com/detail/ncieaodaagbiemjpallkhhelkjkbkpmj) | ~1.000 | Xuất cookie + IMEI | **Không làm**: ai có hai thứ này có thể chiếm phiên đăng nhập |
| [akaBiz Zalo](https://chromewebstore.google.com/detail/lohmcmoemfdioaibnmajdhopcfmomkop) | 976 | Tự động hoá sale, chatbot | Ngoài phạm vi |
| [Hidey](https://chromewebstore.google.com/detail/nmiecgdmaopbdeaefjclblgklpagbmen) | 667 | Làm mờ tin nhắn khi chia sẻ màn hình | Nên có nút **làm mờ** trong Thư viện |
| [Zalo Translator](https://chromewebstore.google.com/detail/gkbbbbncjlgafdfcegpnlndgccoailoh) | 206 | Dịch dưới bong bóng chat | Ngoài phạm vi |
| [Zalo Web — Side Panel](https://chromewebstore.google.com/detail/nahdcdoohmmpcioihlmhcfmbgagbajdk) | 151 | Mở Zalo Web trong cột bên | Cho thấy nhu cầu side panel; ta thêm backup vào đó |
| [Hỗ Trợ Zalo](https://chromewebstore.google.com/detail/moohplegjkppcgpgepmjailkgnbcammk) | 60 | Kết bạn/nhắn theo danh sách | Học cách giãn nhịp thao tác giống người dùng |

**Khoảng trống:** không listing nào ở trên mô tả tính năng sao lưu tin nhắn ra Drive/S3 hay tra cứu lại kho đã lưu.

---

## 3. Zalo Web hoạt động thế nào

Kết quả đọc mã JavaScript công khai của `chat.zalo.me` (bản 21/12/2026), mã nguồn [zca-js](https://github.com/RFS-ADRENO/zca-js) và [ZaDark](https://github.com/ncdai/zadark). **Chưa chạy thử với tài khoản thật**; các điểm quyết định được kiểm chứng ở Giai đoạn 0 của PLAN.

| Điều tìm thấy | Ảnh hưởng đến thiết kế |
|---|---|
| Tin nhắn nằm trong IndexedDB, tên ghép từ `zdb` + id người dùng, bảng `message`, index `userId_sendDttm_msgId` (cuộc trò chuyện → thời gian → id) | Đọc theo khoảng ngày nhanh, không cần cuộn nếu dữ liệu đã có trên máy |
| Các trường nội dung `message`, `quote`, `dName` được mã hoá AES-CBC | Không tự giải mã. Gọi lớp đọc dữ liệu có sẵn của Zalo trong trang, lớp này trả về dữ liệu đã giải mã |
| Nhóm có API lịch sử trên cloud: `/api/cm/getrecentv2`, rồi `/api/cm/getoldv2`, 50 tin mỗi trang, có cờ `hasMore` | Cuộn lên trong nhóm sẽ kéo được tin cũ từ server |
| API cũ `/api/group/history` đã bị gỡ ([zca-js #356](https://github.com/RFS-ADRENO/zca-js/issues/356)) | Công cụ dựa trên API này không còn chạy |
| Không tìm thấy API lịch sử tương tự cho chat cá nhân | Tin cá nhân cũ chỉ có nếu đã **đồng bộ từ điện thoại** |
| Có sẵn tính năng "Đồng bộ tin nhắn" từ điện thoại | Nhắc người dùng đồng bộ **trước khi** bấm Backup tất cả |
| Có cấu hình dọn tin cũ `roll_msg`, hạn 14 ngày, mặc định tắt nhưng server bật được | Backup hàng ngày cần thiết: tin có thể biến mất khỏi trình duyệt |
| Id người dùng có 17–19 chữ số, lớn hơn 2^53 (id tin nhắn thấy có 13 chữ số) | **Luôn lưu mọi id dạng chuỗi**, nếu không sẽ sai số |
| Ảnh có `thumbUrl`, `normalUrl`, `hdUrl`, `oriUrl`; khoảng 80% bản gốc là JXL | Ưu tiên bản gốc → HD → thường; JXL là trường hợp chính, không phải ngoại lệ |
| Khoảng 70% cuộc trò chuyện không có tin nào trong máy | Backup tất cả phải nhờ Zalo tải lại tin cũ của từng cuộc; Backup hôm nay phải kiểm tra sót |
| Có tính năng "Chặn chia sẻ" theo từng cuộc trò chuyện | Tôn trọng: bỏ qua và ghi rõ trong báo cáo |
| Trang không gửi `X-Frame-Options`, CSP không có `frame-ancestors` | Nhúng được vào side panel. Cần quyền host `https://*.zalo.me/*`, thiếu thì không hiện mã QR và không dùng chung đăng nhập với tab |
| Khi chưa đăng nhập, lệnh đọc dữ liệu chờ mãi mà không báo lỗi | Mọi lệnh đọc đều có giới hạn thời gian và báo "Chưa đăng nhập Zalo" |
| Mỗi tài khoản chỉ giữ một kết nối nhận tin tại một thời điểm | Không mở Zalo ở tab và side panel cùng lúc |

### Cách lấy dữ liệu: ba lớp

| Lớp | Cách làm | Dùng khi |
|---|---|---|
| **A. Đọc kho cục bộ** | Gọi lớp dữ liệu của Zalo trong trang, chỉ đọc, theo khoảng thời gian | Mặc định. Backup hôm nay và hàng ngày chủ yếu dùng lớp này |
| **B. Cuộn để tải thêm** | Mở cuộc trò chuyện, cuộn lên đầu để chính Zalo tải tin cũ, rồi đọc lại bằng lớp A | Backup tất cả |
| **C. Đọc giao diện** | Lấy dữ liệu từ React/DOM của tin đang hiển thị | Dự phòng khi Zalo đổi cấu trúc làm hỏng lớp A |

**Không gọi thẳng API Zalo bằng cookie/IMEI.** zca-js cảnh báo cách này có thể khiến tài khoản bị khoá. Cuộn trong trang vẫn có rủi ro nhưng thấp hơn, nên phải giãn nhịp và dừng ngay khi có dấu hiệu lạ.

Đã xét lại ngày 25/12/2026 với [ctdozlite](https://github.com/ctdoteam1110/ctdozlite), một client thay hẳn Zalo PC: vẫn không tách phần API ra để hỏi tin mới. Theo tài liệu của dự án đó, chỉ nhóm và Cloud có API đọc lại tin cũ; chat cá nhân thì phải đang kết nối hoặc đồng bộ từ điện thoại. Muốn backup mà không phải mở Zalo thì chạy Zalo Web ẩn, xem 4.3.

---

## 4. Tính năng

### 4.1 Side Panel

Bốn tab: **Zalo · Backup · Chọn nhóm · Thư viện**, và nút bánh răng mở trang Cài đặt ở một tab riêng của trình duyệt.

- **Chọn nhóm**: bật/tắt từng cuộc trò chuyện, chọn lưu tin nhắn, ảnh, video, thoại, tệp; có icon mở cuộc đó trên Zalo.
- **Zalo**: nhúng `chat.zalo.me`, dùng luôn phiên đăng nhập có sẵn. Nếu Zalo đang mở ở một tab khác thì hiện hai nút "Chuyển đến tab đó" và "Dùng ở đây" (đóng tab kia) thay vì mở trùng.
- **Backup**: ba nút chính, tiến độ, lịch sử chạy.
- Backup không phụ thuộc bảng điều khiển: đóng panel thì vẫn chạy tiếp, miễn là trang Zalo còn mở ở một tab. Nếu Zalo chỉ mở *trong* panel thì đóng panel sẽ làm backup tạm dừng, nên extension báo điều này ngay khi bắt đầu và chạy tiếp từ mốc khi mở lại.
- Phím tắt mở panel, badge trên icon hiện trạng thái (đang chạy / lỗi / xong).

```
┌ ZaloKeep Pro ──────────────────────┐
│ Zalo [Backup] Chọn nhóm Thư viện  ⚙│
├────────────────────────────────────┤
│ Kho: S3 · my-bucket/ca-nhan/zalo  ✓│
│ Lần cuối: hôm nay 09:02 · 1.284 tin│
│                                    │
│ [ Backup hôm nay ]                 │
│ [ Backup cuộc trò chuyện này ]     │
│ [ Backup tất cả… ]                 │
│                                    │
│ Hàng ngày: BẬT · 09:00             │
│ ────────────────────────────────── │
│ Đang chạy: 12/87 cuộc trò chuyện   │
│ ▓▓▓▓░░░░░░  Nhóm gia đình          │
│ đã lùi đến 14/03/2025 · 3.420 tin  │
│ [Tạm dừng]  [Bỏ qua]  [Dừng]       │
└────────────────────────────────────┘
```

### 4.2 Backup hôm nay

- Phạm vi: 00:00 hôm nay đến hiện tại, mọi cuộc trò chuyện có tin mới trong ngày.
- Dùng lớp A, không cuộn, không mở từng cuộc trò chuyện.
- Bấm nhiều lần trong ngày không tạo bản trùng, chỉ bổ sung tin mới.

### 4.3 Tự động backup

- Chọn **mỗi ngày một lần** vào một giờ, hoặc **lặp lại** sau 30 phút, 1, 2, 3, 6 hay 12 giờ, tính từ lúc bắt đầu lượt trước.
- Khi lặp lại, báo cáo và nhật ký của các lượt sau lượt đầu trong ngày đặt tên theo giờ trong ngày (`repeat-1330-daily`), hôm sau ghi đè, nên không quá 48 file mỗi loại.
- Mỗi lần chạy lấy **hôm nay và bảy ngày trước đó**. Những ngày đã qua được chốt sổ (`closed: true`), hôm nay là bản tạm. Đọc lại cả tuần vì tin có thể về máy muộn, khi máy vừa ngủ dậy hoặc vừa có mạng lại.
- Nếu máy tắt vài ngày, lần chạy kế tiếp tự nới phạm vi **từ ngày chốt gần nhất đến hôm nay**. Quãng đó được đọc ở hai lượt khác ngày rồi mới chốt.
- Lịch mỗi ngày mặc định 09:00, đổi được. Chrome tắt đúng giờ đó thì chạy bù khi mở lại.
- **Zalo đang đóng thì chạy Zalo Web ẩn** (0.24.0): trang ngầm nhúng `chat.zalo.me` như side panel đang làm, nên dùng chung đăng nhập và dữ liệu với Zalo ở tab, đọc tin vẫn bằng cách cũ. Xong lượt thì gỡ khung ngay. Chỉ dành cho lượt tự động.
  - Zalo chỉ nhận tin ở một nơi mỗi lúc. Người dùng mở Zalo ở tab hay trong side panel thì khung ẩn bị gỡ ngay khi trang của họ bắt đầu tải, phần còn lại của lượt hỏi Zalo của họ. Có tab Zalo sẵn thì không bao giờ mở khung ẩn.
  - Khung ẩn không vào được Zalo: lượt đầu trong ngày thử lại bằng tab nền; các lượt lặp lại thì không, vì cứ vài phút lại bật một tab sẽ rất phiền.
  - Đo ở Chrome 157 trên Linux, 25/12/2026. Trang giả trong khung ẩn thấy cùng IndexedDB, localStorage và cookie với tab, đồng hồ không bị làm chậm, `visibilityState` là `visible`. Trang `chat.zalo.me` thật, chưa đăng nhập, tải được trong khung và sang trang đăng nhập sau khoảng 6 giây. Với tài khoản thật, cùng ngày và cùng máy: Zalo đóng hết, lượt tự động vẫn xong và icon có dấu xanh. **Chưa thử với tài khoản thật:** mở Zalo giữa lượt; Windows và macOS.
- Đã đăng xuất Zalo, hết quyền Drive hay sai khoá S3: gửi thông báo, không thử lại vô hạn.
- **Chưa sẵn sàng thì báo rõ.** Icon trên thanh công cụ có chấm đỏ; mục Backup liệt kê từng việc, việc nào xong có tick xanh, việc nào thiếu có cách làm và nút bấm (danh sách ở dưới).
- **Đang ổn thì cũng cho biết** (0.23.0): icon có dấu xanh 5 phút sau khi backup xong trọn vẹn, rồi đếm ngược tới lượt sau (`2h`, `20p`). Đang theo dõi Zalo (Live mode) thì có con mắt thay cho cả hai (0.28.0), vì lúc đó tin mới được lưu liên tục. Trong giờ cuối số đổi 5 phút một lần, 10 phút cuối mới từng phút, để khỏi đánh thức service worker suốt ngày.
- **Lượt lặp lại không vào được Zalo** thì không im lặng đếm lại như trước (0.23.1): icon hiện dấu `!` màu cam, mục Backup nói đã lỡ từ lúc nào kèm nút mở Zalo, và mỗi ngày có tối đa một thông báo. Zalo vừa mở, ở tab hay trong side panel, thì lượt đó chạy bù ngay.
- Những việc phải đủ:
  1. Đã chọn nơi lưu.
  2. Ghi được khi không mở trang nào của extension. Với thư mục, phải là "Cho phép mỗi lần truy cập". Với S3, Chrome phải cho kết nối tới máy chủ của kho.
  3. Đã kết nối được với Zalo, và Zalo không bị đăng xuất. Zalo chỉ đang đóng thì không tính là thiếu, vì lượt tự động tự mở được.
  4. Còn ít nhất một cuộc trò chuyện được bật.
  5. Đã bật lịch.
  6. Lượt tự động gần nhất không bị lỗi (chỉ hiện khi có lỗi, kèm lý do và nút chạy lại).
- Đủ hết thì hiện "✓ Tự động backup đã sẵn sàng" và giờ chạy tới. Nếu lúc đó không mở giao diện nào thì báo bằng thông báo của Chrome.
- Người chỉ muốn backup tay bấm "Tôi không cần tự động backup" thì thôi nhắc. Bật lịch lại thì xét như thường.
- Kho chưa ghi được (mất quyền thư mục, mất mạng): dữ liệu nằm ở **hàng chờ** trong extension, ghi tiếp khi kho sẵn sàng. Nhờ vậy tin và ảnh vẫn được lấy về trước khi hết hạn.

### 4.4 Backup tất cả

**Trước khi chạy**, hiện một màn hình chuẩn bị:

1. Nhắc đồng bộ tin nhắn từ điện thoại trước (quan trọng với chat cá nhân).
2. Chọn phạm vi và ngày xa nhất cần lấy (mặc định: xa nhất có thể).

Nhóm nào được lấy và lấy loại nội dung nào thì theo mục Chọn nhóm.

**Khi chạy**, với từng cuộc trò chuyện, đi lùi từ tin mới nhất:

```
đọc tin trên máy → nhờ Zalo tải đợt cũ hơn → đọc lại
      ↑                                        │
      └────────── còn tin cũ hơn ──────────────┘
                       │ hết, hoặc sau mỗi 10 đợt
                       ▼
          lưu media → lưu file ngày → ghi mốc
```

- **Nhờ Zalo tải:** gọi đúng hàm mà Zalo dùng khi người dùng cuộn lên, không mở cuộc trò chuyện. Nhờ vậy không gửi "Đã xem", không phải để Zalo hiện trên màn hình.
- **Dừng khi:** đến ngày giới hạn; Zalo báo hết dữ liệu; hoặc 3 lần liên tiếp không lùi thêm được.
- **Giãn nhịp:** chờ ngẫu nhiên 1,5 đến 3,5 giây giữa các lần tải, nghỉ 15 đến 30 giây sau mỗi 50 lần.
- **Tiếp tục được:** tắt máy giữa chừng thì chạy tiếp từ mốc đã lưu.
- **Tự dừng** khi bị đăng xuất, hoặc Zalo từ chối ở 3 cuộc liền nhau.
- **Chat cá nhân:** Zalo không giữ tin cũ trên máy chủ, nên chỉ lưu được phần đã có trên máy này.

**Kết thúc**, có báo cáo từng cuộc trò chuyện: lưu được từ ngày nào, bao nhiêu tin, vì sao dừng, cái nào bị bỏ qua.

> Đo với máy chủ giả: khoảng 850 đến 1.000 tin mỗi phút, chưa tính tải ảnh. Nhóm 10.000 tin mất khoảng 10 đến 12 phút.

### 4.5 Backup cuộc trò chuyện này

Backup riêng cuộc trò chuyện đang mở, chọn khoảng ngày. Hữu ích khi cần gấp một nhóm.

### 4.6 Thư viện (tìm và duyệt)

Mở trong side panel (gọn) hoặc tab toàn màn hình.

| Chế độ | Nội dung |
|---|---|
| **Tin nhắn** | Danh sách cuộc trò chuyện → dòng thời gian, lịch tháng tô đậm ngày có tin, nhảy đến ngày |
| **Ảnh và video** | Lưới chung mọi cuộc trò chuyện; bấm để xem lớn, rồi mở đoạn chat quanh nó |
| **Tệp** | Danh sách tệp và tin thoại; lọc theo đuôi tệp; mở xem ngay loại Chrome đọc được |
| **Link** | Mọi link, kể cả link gõ trong câu; lọc theo trang web; ảnh và tiêu đề từ thẻ xem trước của Zalo |
| **Tìm kiếm** | Không phân biệt dấu và hoa thường: gõ `hoa don` ra "hoá đơn" |

- **Bố cục theo bề rộng**: hẹp thì một cột; vừa thì danh sách và đoạn chat; rộng thì thêm cột thông tin (lịch, ảnh, tệp, link của cuộc đang mở). Khi chưa mở cuộc nào, chỗ giữa cho biết kho có gì.
- **Ba nút lọc** dùng chung cho cả bốn chế độ: cuộc trò chuyện, người gửi, thời gian. Người gửi chọn theo mã, nên đổi tên hay trùng tên vẫn đúng.
- **Đi giữa các kết quả** ngay trong đoạn chat. Nơi đang xem nằm trong địa chỉ trang, nên nút Quay lại của Chrome dùng được. Chữ đang tìm và bộ lọc thì không ghi vào địa chỉ, để không lọt vào lịch sử duyệt web.
- Tệp HTML và SVG không có nút Mở, vì mở ra là chạy mã trong đó với quyền của extension.
- Bộ lọc gõ nhanh: `người:"Trần B"`, `nhóm:"gia đình"`, `có:ảnh`, `trước:12/2026`, `từ:01/11/2026`, `ngày:22/12/2026`. Gõ không dấu, hoặc `from: in: has: before: after: on:` cũng được.
- **Ảnh và video có hai dạng**: lưới có ảnh thu nhỏ, và danh sách chỉ ghi loại tệp, không đọc file ảnh nào. Danh sách xếp theo ngày, dung lượng, người gửi, loại tệp, lượt thích; dạng đang chọn được nhớ lại.
- **Lưới ảnh nhiều nghìn tấm** (0.25.0), xem `src/library/grid.ts`, `src/ui/library/Grid.tsx`, `src/library/thumbs.ts`:
  - Nhóm theo tháng vẫn giữ đúng chiều cao, nhưng chỉ những hàng gần khung nhìn mới có ô thật, khoảng 120 ô dù kho có bao nhiêu ảnh. Đổi cỡ trang hay có ảnh mới tới thì ảnh đang xem vẫn ở chỗ cũ.
  - Ảnh thu nhỏ 256×256, WebP, tạo ở một luồng riêng khi ô được nhìn tới lần đầu, ảnh đang nhìn thấy làm trước. Cất trong IndexedDB `kho-chat-thumbs`, trần 200 MB. **Không cất vào kho**: kho dùng 10 năm sẽ thêm hàng vạn file nhỏ, và bản sao phải giống hệt kho chính.
  - Đo ở Chrome 157 trên Linux, trang 1300×900, kho bịa trên máy chủ S3 giả ở cùng máy, ảnh JPEG XL 5 triệu điểm ảnh khoảng 300 KB, ngày 31/12/2026. Kéo xuống nhanh: bản 0.24.1 từ 68 khung hình mỗi giây (120 ô) xuống 16 (1.000 ô) rồi 13 (3.000 ô); bản 0.25.0 khoảng 50 với cả 3.000 và 20.000 ảnh. Từ lúc cuộn tới lúc mọi ô có hình: 4,2 đến 4,8 giây xuống 0,1 đến 3,5 giây; quay lại chỗ đã xem thì dưới 0,1 giây.
  - Đo thời gian ảnh hiện thì phải nhìn ảnh chụp màn hình. `img.complete` và `img.decode()` báo xong trước khi ảnh thật sự được vẽ.
- **Ảnh thu nhỏ của video và tệp** (0.26.0), cất cùng chỗ với ảnh thu nhỏ của ảnh:
  - **Chỉ đọc phần cần.** Kho S3, Drive và kho mã hoá đọc được một đoạn của file (`partOf`). Kho mã hoá giải mã từng khối 64 KB, khối nào cũng có dấu xác thực nên đọc một đoạn vẫn biết đoạn đó còn nguyên. Trên máy thì Chrome vốn chỉ đọc phần được cắt ra.
  - **Video** (`src/core/film.ts`): đọc mục lục của MP4/MOV, lấy khung hình vẽ được một mình đầu tiên sau giây thứ nhất vì đầu video hay đen, rồi giải mã bằng WebCodecs. Đo với video bịa 37 MB, mục lục nằm ở cuối: tải 1,6 MB. HEVC tuỳ máy; WebM và video bị cắt cụt thì chỉ có nút phát.
  - **PDF** (`src/library/pdf.ts`): trang đầu, vẽ bằng PDF.js, chỉ nạp khi gặp file PDF đầu tiên. File trên 2 MB thì đọc từng đoạn: PDF bịa 13 MB tải 3,4 MB. Mở được trang quét kiểu fax, JBIG2 và JPEG 2000. Có mật khẩu thì chỉ có biểu tượng.
  - **docx, xlsx, pptx** (`src/office/`): đọc XML trong file rồi vẽ phác, không dùng thư viện ngoài. Không vẽ hình khối, biểu đồ, đầu trang và chân trang. PowerPoint cất sẵn ảnh bìa trong file nên dùng luôn ảnh đó; Word và Excel thì tự vẽ trước, vì ảnh cất sẵn hay là bản cũ. File do python-docx và python-pptx tạo ra mang theo ảnh trắng của mẫu, nên bị loại ra.
  - Đuôi `doc`, `xls`, `ppt` đời cũ không làm, theo lựa chọn của người dùng.
- **Link** (0.27.0):
  - **Không bao giờ mở link để lấy tiêu đề hay chụp ảnh trang.** Link đăng nhập một lần hay huỷ đăng ký có thể bị kích hoạt, trang đó biết bạn vừa vào, và phải xin quyền đọc mọi trang web. Chỉ dùng thứ Zalo đã có sẵn trong thẻ xem trước.
  - Ảnh của thẻ tải từ máy chủ của Zalo lúc backup, theo công tắc lưu ảnh của cuộc đó. Tên file theo nội dung nên link gửi vào nhiều nhóm chỉ lưu một lần. `link.image` là đường dẫn; `null` là đã thử mà không có, để khỏi thử lại. Địa chỉ ảnh ở Zalo không ghi vào kho.
  - Địa chỉ dễ đọc luôn để tên trang thật lên đầu và bỏ ký tự ẩn, để link giả dạng không lừa được.
  - YouTube: mặc định tắt. Bật thì hỏi `i.ytimg.com` và `www.youtube.com/oembed`, không cookie, mỗi video một lần khi cuộn tới, cất cùng ảnh thu nhỏ.
  - Không làm favicon, theo lựa chọn của người dùng. Cách có sẵn của Chrome đòi quyền kèm cảnh báo.
- **Ảnh đại diện** cạnh tin đầu tiên của mỗi người, ở danh sách cuộc trò chuyện và cột thông tin, đọc từ kho. Không có thì hiện chữ đầu của tên.
- **Nhãn dán** hiện bằng hình, tìm được theo chữ Zalo ghi cho nhãn hoặc tên bộ. Chưa có hình thì ghi "Nhãn dán".
- **Lượt thích** đè lên góc dưới của tin như Zalo, không chiếm riêng một dòng; bấm để xem ai đã thả. Nút "Nhiều lượt thích" lọc và xếp theo số lượt, gõ `có:thích` cũng được.
- **Ưu tiên, Khác, nhãn Phân loại**: danh sách cuộc trò chuyện lọc được như trong Zalo, cuộc đã ghim đứng đầu khi xếp theo mới nhất. Chỉ hiện mục và nhãn nào có cuộc nằm trong kho.
- Tìm ảnh theo **chữ đi kèm**: chú thích, tin nhắn ngay trước/sau, tên người gửi, tên nhóm.
- Chạy được trên máy mới: chọn cùng kho rồi mở Thư viện, không cần Zalo.
- Nút **làm mờ nội dung** khi chia sẻ màn hình.
- Chưa có: xuất kết quả đã chọn ra ZIP.

### 4.6b Xem tin cũ ngay trong Zalo

Dành cho lúc Zalo đã dọn tin cũ, hoặc vừa đăng nhập trên máy mới, mà bản backup vẫn còn.

- Cuộn tới tin cũ nhất Zalo có thì hiện lời mời: "Còn 5.420 tin cũ hơn trong bản backup, từ 02/07/2026. Xem tiếp".
- Cuộn thêm lên, hoặc bấm, thì tin từ bản backup hiện ngay trong vùng chat, nối đúng từ tin cũ nhất đang có trong Zalo. Cuộn hết xuống, Esc hoặc "Về Zalo" để quay lại.
- **Nút "Bản backup" dưới tên cuộc trò chuyện**, ngay trước icon Phân loại. Bấm thì mở thẳng bản backup trong vùng chat, có Lịch và Tìm; bấm lần nữa để về Zalo. Khung chat hẹp thì chỉ còn icon. Cuộc chưa lưu gì thì mở bảng nhỏ bên dưới.
- **Nút backup ở đầu cuộc trò chuyện**, đứng đầu hàng nút của Zalo. Bấm thì mở một bảng nhỏ: đã lưu bao nhiêu, từ ngày nào tới ngày nào, cập nhật lúc nào; **Backup ngay** (hôm nay và bảy ngày trước), **Lấy toàn bộ tin cũ**, **Xem bản backup** ngay trong vùng chat, **Tìm trong Thư viện**.
- Đang có lượt backup khác thì không bấm chồng được. Cuộc bật Chặn chia sẻ thì không backup, nhưng vẫn xem được phần đã lưu trước đó.
- **Chỉ để xem.** Không ghi gì vào dữ liệu của Zalo, vì kho đó được Zalo mã hoá, tự dọn và tự đồng bộ. Do đó không trả lời hay chuyển tiếp được các tin này.
- Tin hiện trong một khung của extension, mã của trang Zalo không đọc được.
- Lần đầu với thư mục trên máy, Chrome hỏi quyền ở một tab riêng. Chọn "Cho phép mỗi lần truy cập" thì không hỏi lại.
- Tắt được trong Cài đặt.

### 4.6c Dung lượng

- **Bản backup:** tổng và từng loại (ảnh, video, thoại, tệp, tin nhắn, nhật ký). Đếm từ danh sách file của nơi lưu, không đọc nội dung. File khác của người dùng nằm chung thư mục thì không tính.
- **Extension trên máy này:** mục lục Thư viện và ảnh thu nhỏ (xoá được), phần đang giữ tạm, chương trình, cài đặt.
- Nhớ lần đếm trước để hiện ngay, và tự đếm lại khi đã có lượt backup mới hơn.
- **Theo nơi lưu** (0.22.0), khi đã nối từ hai nơi: kho chính tự đếm; bản sao cộng từ sổ chép, không hỏi mạng; nơi khác bấm mới đếm rồi nhớ lại.
- **Chỗ trống của Google Drive** (0.22.0): hỏi `about.storageQuota` của [Drive API](https://developers.google.com/workspace/drive/api/reference/rest/v3/about), dùng được với quyền `drive.file`. Còn dưới 1 GB thì cảnh báo ngay tại đó. S3 không có cách hỏi chung, còn thư mục trên máy thì Chrome không cho biết.
- **Dọn máy** (0.20.0): kho chính trên máy và đã có bản sao thì bỏ được ảnh, video, tệp cũ khỏi máy. Xem 5.5. Từ 0.22.2 thẻ Kho chính có nút mở thẳng phần này và nút **Backup hôm nay**; phần này luôn hiện, chưa có gì để dọn thì nói rõ, vì ẩn đi thì không ai biết là có nó.

### 4.6d Live mode

Thư viện đang mở thì tin mới bên Zalo tự được backup và hiện ra, không phải bấm gì.

- **Nhịp nhanh khi có Thư viện đang mở** (tab, side panel hay trang Cài đặt). Mặc định bật, có công tắc ở đầu Thư viện.
- **Nhịp chậm khi chỉ có Zalo đang mở** (0.28.0): 20 giây xem một lần, ghi cách nhau 1 phút với thư mục trên máy, 5 phút với kho trên mạng. Công tắc ở mục Tự động backup (`daily.live`), chưa chọn thì theo công tắc tự động backup, để người chưa bật gì không bỗng dưng bị đọc suốt.
  - Trang Zalo giữ một đường nối tới service worker (`stay` trong `src/zalo/bridge.ts`), chỉ khi được bật. Còn nối là còn theo dõi, đóng Zalo thì service worker ngủ hẳn. Không đánh thức tab Zalo đang ngủ.
  - Vì sao phải chậm: mô phỏng nhóm nhắn liên tục 8 tiếng với kho trên mạng, nhịp chậm gọi kho 873 lần, nhịp nhanh khoảng 26.000 lần. File của ngày bị ghi lại cả file, nên kho bật lưu phiên bản cũ còn phình theo số lần ghi.
  - Đo ở Chrome 157 trên Linux với Zalo giả: phần nền chiếm khoảng 40 MB, CPU dưới 0,1%.
- **Nhận ra thay đổi:** 5 giây một lần hỏi tin cuối của từng cuộc rồi so với mục lục trong kho, chỉ đọc những cuộc đã đổi. Lượt thích và tin thu hồi không làm tin cuối đổi nên hỏi riêng, mỗi phút một lần. Zalo trả lời chậm thì tự hỏi thưa đi.
- **Gom lại rồi ghi:** thư mục trên máy cách nhau ít nhất 4 giây, S3 là 10 giây. Tin mình đang gửi thì đợi 2 giây rồi đọc, và đọc lại thưa dần cho tới khi gửi xong. Mỗi gói tối đa 20 cuộc, cuộc mới nhất trước. Không ghi báo cáo `_runs/`; nhật ký ở `_logs/live-<giờ>.jsonl`, nửa giờ một file, hôm sau ghi đè.
- **Chạy bù** khi vừa mở Thư viện và khi nối lại được với Zalo, tối đa bảy ngày. Xa hơn là việc của các lượt backup thường.
- **Không chồng lên việc khác:** có lượt backup hay chuyển kho thì nhường, xong mới làm tiếp phần còn dở.
- **Thư viện đứng yên khi cập nhật:** đang đọc ở giữa thì dòng đang nhìn không trôi, có nút "Có tin mới"; đang ở cuối thì đi theo tin mới. Bộ lọc, chữ đang tìm và chỗ cuộn của danh sách giữ nguyên.
- **Dòng trạng thái** nói đang theo dõi, lưu lần gần nhất lúc nào, hoặc vướng gì kèm nút để xử lý: chưa mở Zalo, chưa đăng nhập, chưa ghi được vào nơi lưu, Zalo đang mở tài khoản khác.
- Mọi luật khác như lượt backup thường: chưa đồng ý thì không đọc, theo luật từng nhóm, bỏ cuộc Chặn chia sẻ, tin mã hoá, tin tự xoá, không đánh dấu đã xem. Không tự mở tab Zalo, và không tự tạo kho cho tài khoản chưa backup lần nào.

### 4.7 Ngoài phạm vi

Nhắn/kết bạn hàng loạt, chatbot, xuất cookie, dịch, dark mode cho Zalo. Chính sách Chrome Web Store yêu cầu extension có một mục đích duy nhất, và nhóm spam làm tăng nguy cơ khoá tài khoản. Có thể dùng song song với ZaDark.

### 4.8 Ý tưởng, chưa làm

Ghi lại để xem sau (24/12/2026). Chưa có trong extension và chưa có lịch. Nếu làm thì cả hai nằm trong mục **Tính năng thử nghiệm**: mặc định tắt, mỗi cái một công tắc, bật lên thì nói rõ rủi ro và phải xác nhận.

**Gửi tin từ Thư viện**

- Cần Live mode chạy ổn trước, vì nhờ nó tin vừa gửi mới hiện lại trong Thư viện.
- Người dùng tự gõ, tự bấm gửi; extension gọi hàm gửi của Zalo ngay trong tab đang đăng nhập. Ô soạn tin ghi rõ gửi cho ai.
- Bản đầu chỉ gửi chữ, mỗi lần một cuộc. Không gửi hàng loạt, không hẹn giờ, không tự trả lời, không tự gửi lại khi lỗi. Bỏ qua cuộc mã hoá đầu cuối, vì đi đường gửi khác.
- Rủi ro: điều khoản Zalo (mục 4.7) không cho dùng phần mềm chưa được chấp thuận; Web Store đòi người dùng xác nhận nội dung và người nhận, và có thể hỏi về nguyên tắc một mục đích; Zalo đổi mã thì hỏng, phải báo rõ là chưa gửi được.
- Thử trước với "Cloud của tôi". Khi làm phải sửa README, vì đang ghi là không gửi tin.

**Xem Thư viện trên điện thoại qua WebRTC**

- Một trang tĩnh trên GitHub Pages làm client, nối thẳng tới extension, chỉ đọc. Không thêm máy chủ nào, để dữ liệu không đi qua bên thứ ba.
- Ghép bằng mã hai chiều: điện thoại quét QR trên máy tính, máy tính nhận lại mã bằng webcam hoặc dán. Một mã ngắn gõ tay thì không đủ nếu không có máy chủ.
- Vì không có máy chủ nên thực tế chỉ dùng được khi hai máy cùng Wi-Fi, và mất kết nối là phải ghép lại. Xem từ ngoài mạng nhà thì cách này không đáp ứng được.
- Rủi ro: ai cầm điện thoại đã ghép đọc được cả kho; tài khoản GitHub bị chiếm thì trang có thể bị sửa để lấy tin; mọi trang `vuthaihoc.github.io` dùng chung bộ nhớ trình duyệt.
- Giảm rủi ro: bấm đồng ý trên máy tính mỗi lần ghép, luôn hiện thiết bị đang xem kèm nút ngắt, tự ngắt khi để lâu, trang không lưu gì và không dùng mã của bên thứ ba.
- Nếu làm thì thử nhỏ trước: điện thoại có nối được với máy tính qua Wi-Fi nhà không, vì một số mạng chặn các máy thấy nhau.

---

## 5. Kho lưu trữ

Mỗi lần dùng một kho. Ba loại chung một cấu trúc file, nên đổi kho chỉ cần chép nguyên thư mục sang (extension tự làm được, xem 5.4).

| | Thư mục trên máy | Google Drive | S3 |
|---|---|---|---|
| Chuẩn bị | Chọn thư mục | Đăng nhập Google | Tạo bucket, khoá |
| Hợp với | Dùng một máy, xem ảnh bằng phần mềm sẵn có | Xem trên điện thoại, nhiều máy | Dung lượng lớn, tự chủ hạ tầng |
| Chạy tự động hàng ngày | Được, sau khi cho phép "mỗi lần truy cập" (xem 5.1) | Được | Được |
| Hỏng máy | **Mất**, trừ khi có bản sao khác | Còn | Còn |

### 5.1 Thư mục trên máy

- Bấm **Chọn thư mục**, ví dụ `~/ZaloBackup` hoặc một ổ cứng ngoài. Không cần tài khoản, không cần khoá, không có gì rời khỏi máy.
- Có thể chọn thư mục đang được Google Drive for desktop, Dropbox hay Syncthing đồng bộ. Đây là cách có bản sao trên cloud mà không phải cấu hình gì trong extension. Riêng **Dọn máy** thì đừng dùng ở đó: chương trình đồng bộ sẽ xoá theo ở bản của nó.
- **Thư mục không chọn được:** chính các thư mục Documents, Desktop, Downloads bị Chrome từ chối. Hãy tạo một thư mục con bên trong. Extension hiện gợi ý này ngay cạnh nút chọn.
- **Quyền ghi** thiết lập một lần, gồm hai bước, làm trong **tab cài đặt** (nút trong side panel sẽ mở tab này):
  1. Chọn thư mục và bấm Cho phép. Lúc này quyền chỉ có hiệu lực khi còn tab hoặc side panel của extension đang mở.
  2. Đóng và mở lại tab, bấm **"Cho phép lại"**, rồi chọn **"Cho phép mỗi lần truy cập"**. Từ đó extension tự ghi được cả khi không mở trang nào và sau khi khởi động lại Chrome.
- Chọn "Chỉ lần này" thì quyền mất ngay khi đóng hết trang của extension. Extension nhận ra và nhắc làm lại bước 2.
- **Khi mất quyền:** backup hàng ngày vẫn chạy, dữ liệu vào hàng chờ, icon hiện dấu `!`. Bấm **"Cho phép lại"** một lần là toàn bộ hàng chờ được ghi xuống. Hàng chờ giới hạn 2 GB (đổi được); gần đầy thì báo.
- Ổ cứng ngoài chưa cắm: xử lý giống mất quyền.
- Chrome chỉ ghi nội dung xuống đĩa khi file hoàn tất. Tắt máy giữa chừng có thể để lại file rỗng, nên file rỗng được coi là chưa lưu và lần chạy sau ghi lại.
- Trên Brave, tính năng này bị tắt sẵn và phải bật trong `brave://flags`. Extension tự phát hiện và báo.

> Đã thử trên Chrome 157, Linux (22/12/2026): quyền "mỗi lần truy cập" áp dụng cho extension và còn sau khi khởi động lại. Chưa thử Windows, macOS và bản cài từ Chrome Web Store. Chi tiết: [docs/spike.md](docs/spike.md). Trường hợp xấu nhất vẫn là bấm "Cho phép lại" một lần sau mỗi lần mở Chrome; trong lúc đó dữ liệu nằm ở hàng chờ, miễn là chưa đầy.

### 5.2 Google Drive

- Quyền `drive.file`: chỉ thấy file do extension tạo. Google xếp loại **không nhạy cảm**, nên không phải xin Google xác minh.
- **Đăng nhập** có hai cách, hướng dẫn ở [docs/drive.md](docs/drive.md). Cả hai đều không đi qua máy chủ nào của tác giả:
  - bằng tài khoản Google trong Chrome (`getAuthToken`), một nút là xong. Cần OAuth client loại Chrome Extension gắn với đúng mã của extension, và chỉ chạy trên Chrome;
  - bằng Client ID và Client secret của chính người dùng, mở cửa sổ đăng nhập hoặc dán sẵn refresh token. Dùng được với tài khoản khác và trình duyệt khác.
- **Thư mục gốc**: nhập đường dẫn, ví dụ `Backup/Zalo`, extension tự tạo. Nó không thấy thư mục cùng tên đã có, nên sẽ tạo thư mục mới. Tạo xong, người dùng kéo đi chỗ khác hay đổi tên đều được: extension nhận ra bằng dấu gắn trên thư mục (`appProperties.zalokeep`), không bằng tên.
- Drive cho phép hai file cùng tên. Để không tạo trùng: mã file xin trước nên gửi lại không thành hai file, và tạo xong thì xem lại; có hai file cùng tên thì file tạo trước là file thật.
- Tìm ảnh ngay trong Drive dựa vào tên file, vì tên đã có người gửi, nhóm và chú thích.
- Thư mục gốc nằm trong thùng rác thì dừng và báo, không ghi vào đó.
- Giới hạn liên quan: 500.000 mục mỗi thư mục, tải lên 750 GB/ngày, vượt hạn mức trả 403/429 thì chờ tăng dần rồi thử lại.

### 5.3 S3 và tương thích (AWS, Cloudflare R2, MinIO…)

Cấu hình:

| Trường | Ví dụ |
|---|---|
| Endpoint | để trống với AWS; `https://<account>.r2.cloudflarestorage.com` |
| Region | `ap-southeast-1`; R2 dùng `auto` |
| Bucket | `my-bucket` |
| **Prefix** | `ca-nhan/zalo/` |
| Access key / Secret key | khoá riêng cho extension |

- Nút **Kiểm tra kết nối**: ghi rồi đọc lại `<prefix>/_khochat.json`, cũng là dấu nhận ra kho.
- Chỉ xin quyền truy cập đúng tên miền của endpoint, tại lúc lưu cấu hình.
- Extension **không bao giờ xoá** trên kho, nên khoá không cần quyền `DeleteObject`. Nên bật versioning cho bucket.
- File trên 32 MB dùng multipart, mỗi phần 16 MB.
- Địa chỉ luôn ở dạng đường dẫn (`máy-chủ/bucket/...`), AWS và các dịch vụ tương thích đều nhận.
- Hai máy cùng ghi: ghi có điều kiện bằng `If-Match`; máy đến sau đọc lại rồi gộp.

Policy tối thiểu:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": "s3:ListBucket",
      "Resource": "arn:aws:s3:::my-bucket",
      "Condition": { "StringLike": { "s3:prefix": ["ca-nhan/zalo/*"] } }
    },
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:AbortMultipartUpload"],
      "Resource": "arn:aws:s3:::my-bucket/ca-nhan/zalo/*"
    }
  ]
}
```

---

### 5.4 Nối nhiều nơi, chép giữa các nơi

Từ 0.21.0. Nối, chọn vai trò và chép là ba việc riêng. Mỗi lúc có một kho chính, nhiều nhất một bản sao, những nơi khác chỉ nằm trong danh sách. Thiết kế: [docs/ket-noi.md](docs/ket-noi.md).

- **Đổi kho chính** thì hỏi tin cũ: **Để nguyên ở đó, không chép** (xem 5.5) hay **Chép hết sang đây**.
- **Chỉ đổi khi đã đủ.** Chép xong thì đọc lại danh sách file ở cả hai nơi, mọi file phải có mặt mới đổi vai trò. Còn file hỏng thì liệt kê ra, người dùng chọn thử lại hay vẫn đổi.
- **Không xoá gì** ở nơi nào. Gỡ kết nối chỉ quên địa chỉ trên máy này.
- **Dừng lúc nào cũng được.** Mỗi cặp nơi lưu có một cuốn sổ trong IndexedDB ghi file nào đã sang, nên tắt máy giữa chừng vẫn chép tiếp được.
- **Nơi nhận đã có backup thì gộp.** File nào nơi nhận giữ nhiều tin hơn thì tin đó ở lại.
- Chỉ mang theo thư mục tài khoản. `_logs/`, `_index/` và thứ khác người dùng để cùng chỗ thì không đụng tới.
- Trong lúc chép, backup tự động đợi. Với thư mục trên máy, phải giữ trang Cài đặt mở, trừ khi đã cho phép "mỗi lần truy cập".

### 5.5 Kho chính và bản sao

Có từ 0.18.0. Backup và Thư viện chỉ dùng kho chính; mỗi ngày một lần, phần mới được chép sang bản sao ở nền. Hai nơi bật mã hoá riêng.

- **Kho chính có gì thì bản sao có hết và giống hệt**, trừ nhật ký. Bản sao chỉ có thể nhiều hơn: thứ gì đã sang đó thì ở lại.
- **File có ở cả hai mà kho chính thiếu tin thì được bù lại.** File kho chính không có thì không tự chép về. Kho chính mất nhiều file cùng lúc thì dừng để hỏi.
- **Đổi kho chính mà không chép kho cũ.** Kho mới chỉ nhận danh sách ngày của từng cuộc, nơi cũ thành bản sao. File nào kho chính không có thì đọc từ đó; ghi thì luôn vào kho chính. Chữ của tin cũ được gói theo tháng ở kho chính để vẫn tìm được. Phần cũ khi đó chỉ có một bản, nên không gỡ bản sao ấy được; thay thì phải chép phần đó sang nơi mới trước. Thiết kế: [docs/muc-luc.md](docs/muc-luc.md).
- **Mỗi ngày chỉ xem phần vừa đổi** (0.20.0), lần theo giờ ghi trong `info.json`; mỗi tuần xem lại toàn bộ một lần. Lượt đó cũng thấy bản sao có bị mất gì: kho chính còn thì chép lại, không còn thì báo.
- **Dọn máy** (0.20.0). Chỉ chạy khi người dùng bấm và xác nhận. Chỉ xoá ảnh, video, tin thoại, tệp trong thư mục trên máy, sau khi so từng file với bản sao. `_index/da-don.json` ghi đã dọn tới ngày nào và chúng nằm ở đâu, để Thư viện đọc từ đó.
- Chi tiết: [docs/ma-hoa.md, mục 8](docs/ma-hoa.md#8-kho-chính-và-bản-sao).

## 6. Cấu trúc thư mục

`<root>` là thư mục trên máy, thư mục Drive hoặc `bucket/prefix` người dùng chọn. Cả ba loại kho dùng chung cấu trúc này.

```
<root>/
└── 1234567890123456789/                       ← id tài khoản Zalo (hỗ trợ nhiều tài khoản)
    ├── backup.json                            ← phiên bản cấu trúc, múi giờ, tuỳ chọn
    ├── conversations.json                     ← mục lục mọi cuộc trò chuyện
    ├── folders.json                           ← mục Khác, ghim, nhãn như trong Zalo
    ├── avatars.json                           ← ảnh đại diện nào của ai
    ├── stickers.json                          ← chữ, tên bộ và hình của từng nhãn dán
    ├── conversations/
    │   ├── u_2233445566778899001__nguyen-van-an/
    │   │   ├── info.json
    │   │   └── 2026/
    │   │       ├── 2026-12-21.json
    │   │       ├── 2026-12-21.md
    │   │       ├── 2026-12-22.json
    │   │       └── 2026-12-22.md
    │   └── g_9876543210987654321__nhom-gia-dinh/
    │       ├── info.json
    │       └── 2026/…
    ├── media/
    │   ├── images/                            ← MỌI ảnh, chung một thư mục
    │   │   ├── 20261222-143005__nhom-gia-dinh__tran-thi-b__hoa-don-tien-dien__6412345678901234567.jpg
    │   │   └── …
    │   ├── videos/
    │   ├── voices/
    │   ├── files/
    │   ├── avatars/                           ← ảnh đại diện, u_<id>__<mã nội dung>.jpg và g_<id>__….jpg
    │   ├── links/                             ← ảnh trong thẻ xem trước của link, <mã nội dung>.jpg
    │   └── stickers/                          ← nhãn dán, <mã bộ>_<mã nhãn>__<mã nội dung>.png
    │   ├── messages-2026-12.ndjson.gz
    │   └── media-2026-12.ndjson.gz
    └── _runs/
        └── 2026-12-22T090000-daily.json       ← nhật ký mỗi lần chạy
```

### 6.1 Thư mục cuộc trò chuyện

`<loại>_<id>__<ten-khong-dau>`

| Loại | Nghĩa |
|---|---|
| `u_` | Cá nhân |
| `g_` | Nhóm / cộng đồng |
| `me_` | Cloud của tôi |
| `oa_` | Official Account |

- **Id là khoá, tên chỉ để đọc.** Extension nhận thư mục bằng phần trước `__`.
- Tên bỏ dấu, chữ thường, tối đa 40 ký tự.
- Khi nhóm/người đổi tên: **giữ nguyên tên thư mục**, vì S3 không có lệnh đổi tên và phải chép lại toàn bộ. Tên mới và lịch sử tên nằm trong `info.json`, `conversations.json`.

### 6.2 Quy tắc chung

- Ngày tính theo múi giờ trong `backup.json` (mặc định `Asia/Ho_Chi_Minh`), không theo múi giờ của máy, để đi nước ngoài không làm lệch file ngày.
- JSON là **bản gốc**, MD là bản để đọc và luôn tạo lại được từ JSON. Cài đặt cho chọn JSON, hoặc JSON + MD (mặc định).
- Ngày không có tin thì không tạo file.
- Thứ tự ghi: media → JSON → MD → chỉ mục → mục lục. Đứt giữa chừng thì lần sau chạy lại an toàn.

---

## 7. Nội dung file

### 7.1 File ngày: `2026-12-22.json`

```json
{
  "schema": "khochat/day@1",
  "accountId": "1234567890123456789",
  "conversation": {
    "id": "9876543210987654321",
    "type": "group",
    "name": "Nhóm gia đình"
  },
  "date": "2026-12-22",
  "timezone": "Asia/Ho_Chi_Minh",
  "closed": false,
  "updatedAt": "2026-12-22T15:02:11+07:00",
  "stats": { "messages": 3, "images": 1, "files": 0 },
  "participants": {
    "1112223334445556667": { "name": "Trần Thị B" },
    "1234567890123456789": { "name": "Tôi", "self": true }
  },
  "messages": [
    {
      "id": "6412345678901234001",
      "cliMsgId": "1797924550123",
      "ts": 1797924550123,
      "time": "2026-12-22T14:29:10+07:00",
      "from": "1112223334445556667",
      "type": "text",
      "text": "Hoá đơn tiền điện tháng này đây nhé @Tôi",
      "mentions": [{ "uid": "1234567890123456789", "pos": 36, "len": 4 }]
    },
    {
      "id": "6412345678901234567",
      "cliMsgId": "1797924605456",
      "ts": 1797924605456,
      "time": "2026-12-22T14:30:05+07:00",
      "from": "1112223334445556667",
      "type": "image",
      "text": "",
      "media": [
        {
          "kind": "image",
          "status": "saved",
          "path": "media/images/20261222-143005__nhom-gia-dinh__tran-thi-b__hoa-don-tien-dien__6412345678901234567.jpg",
          "mime": "image/jpeg",
          "width": 1080,
          "height": 1920,
          "size": 284113,
          "sha256": "9f2c…",
          "quality": "hd"
        }
      ],
      "context": {
        "source": "same-sender-before",
        "messageIds": ["6412345678901234001"],
        "text": "Hoá đơn tiền điện tháng này đây nhé @Tôi"
      },
      "reactions": [{ "icon": "/-strong", "by": { "1112223334445556667": 2 } }]
    },
    {
      "id": "6412345678901235999",
      "cliMsgId": "1797925200789",
      "ts": 1797925200789,
      "time": "2026-12-22T14:40:00+07:00",
      "from": "1234567890123456789",
      "type": "text",
      "text": "Ok để tối chuyển khoản",
      "quote": {
        "id": "6412345678901234567",
        "from": "1112223334445556667",
        "text": "[Hình ảnh]"
      }
    }
  ]
}
```

(Các giá trị là ví dụ minh hoạ.)

**`type`:** `text`, `image`, `gif`, `video`, `voice`, `file`, `sticker`, `link`, `contact`, `location`, `poll`, `call`, `system`, `unknown`. Loại chưa nhận diện vẫn được lưu với `unknown` kèm trường `raw`, để sau này xử lý lại mà không mất dữ liệu.

**`media[].status`:**

| Giá trị | Nghĩa |
|---|---|
| `saved` | Đã lưu trên kho |
| `pending` | Chưa tải xong, lần sau thử lại |
| `expired` | Zalo không còn file |
| `skipped` | Bị loại do cài đặt (quá dung lượng, tắt loại này) |
| `failed` | Lỗi, có kèm lý do. Các lượt sau thử lại, tối đa 5 lần |

**Quy tắc gộp khi chạy lại:**

1. Đọc file ngày đang có, gộp theo `id` (nếu trống thì theo `cliMsgId`).
2. Tin đã có trên kho mà Zalo không còn thì **giữ nguyên**, không xoá.
3. Reaction, trạng thái media lấy bản mới nhất.
4. Tin bị thu hồi: thêm `recalled`, `recalledAt`; nội dung xử lý theo cài đặt (mục 9). Tin bị xoá với mọi người (`MSG_DEL_EVERYONE`, trong nhóm chỉ quản trị viên làm được với tin của người khác) thì thêm `deletedBy` là mã người xoá, để trống khi Zalo không ghi (0.24.1). Tin khác đang trích lại tin đó thì giữ chữ trích đã lưu, vì Zalo thay luôn chữ ở đó.
5. Tránh hai máy ghi đè nhau: S3 ghi có điều kiện bằng `If-Match`; Drive so phiên bản file trước và sau khi ghi. Nếu lệch thì đọc lại, gộp rồi ghi lại. Thư mục trên máy so thời điểm sửa cuối của file.

### 7.2 File ngày: `2026-12-22.md`

```markdown
# Nhóm gia đình, 22/12/2026

> Nhóm · id 9876543210987654321 · 3 tin · 1 ảnh · cập nhật 15:02

**14:29 · Trần Thị B**
Hoá đơn tiền điện tháng này đây nhé @Tôi

**14:30 · Trần Thị B**
![Ảnh](../../../media/images/20261222-143005__nhom-gia-dinh__tran-thi-b__hoa-don-tien-dien__6412345678901234567.jpg)

**14:40 · Tôi**
> Trả lời Trần Thị B: [Hình ảnh]

Ok để tối chuyển khoản
```

Đường dẫn ảnh là tương đối, nên tải cả thư mục về máy rồi mở bằng Obsidian hay VS Code vẫn thấy ảnh.

### 7.3 `info.json` (mỗi cuộc trò chuyện)

```json
{
  "schema": "khochat/conversation@1",
  "id": "9876543210987654321",
  "type": "group",
  "name": "Nhóm gia đình",
  "nameHistory": [{ "name": "Gia đình", "until": "2026-05-02" }],
  "dir": "g_9876543210987654321__nhom-gia-dinh",
  "coverage": [{ "from": "2025-03-14", "to": "2026-12-21" }],
  "oldest": {
    "id": "5900000000000000001",
    "time": "2025-03-14T08:11:02+07:00"
  },
  "history": { "from": "2025-03-14", "end": "end", "at": "2026-12-22", "kept": { "messages": true, "image": true } },
  "totals": { "messages": 18240, "images": 2210, "days": 402 }
}
```

`coverage` cho biết khoảng thời gian đã quét liên tục. Nhờ vậy Thư viện phân biệt được "ngày này không ai nhắn" với "ngày này chưa backup". Hôm nay chưa hết ngày nên không bao giờ nằm trong `coverage`.

`history` ghi lần lùi về tin cũ gần nhất: tới ngày nào (`from`), vì sao dừng (`end`), nối liền tới ngày nào (`at`) và lúc đó lưu những loại nội dung nào (`kept`). Lần sau chỉ lấy phần mới; nếu người dùng bật thêm loại nội dung hoặc nâng mức dung lượng thì đi lại từ đầu.

`reactedAt`: đã ghi mọi lượt thích tới lúc này (ms). Lượt sau chỉ hỏi Zalo những tin có lượt thích thay đổi từ một giờ trước mốc này.

`end`: `end` (hết tin trên máy chủ), `limit` (tới mốc ngày đã chọn), `local` (chỉ có tin trên máy này, như chat cá nhân), `stuck` (Zalo không trả thêm hoặc chưa nối liền).

### 7.4 `conversations.json`, `folders.json`, `avatars.json`, `stickers.json` và `backup.json`

- `conversations.json`: mảng rút gọn của mọi `info.json` (id, loại, tên, thư mục, tin cuối, khoảng đã lưu, tổng số). Mở Thư viện chỉ cần tải một file.
- `folders.json`: `other` (mục Khác), `pinned` (đã ghim), `labels` (nhãn: `id`, `name`, `color`, `conversations`), đều theo mã `g_…`, `u_…`. Ghi lại khi có thay đổi. Phần nào Zalo không cho đọc thì giữ như lần trước.
- `avatars.json`: `people` theo mã người, `groups` theo mã nhóm; mỗi mục có `path` (file trong `media/avatars/`), `src` (đường dẫn ở máy chủ Zalo, bỏ phần chữ ký sau dấu `?` vì Zalo đổi nó liên tục) và `tried` (ngày thử tải mà không được, mai mới thử lại). Tên file theo nội dung ảnh, nên đổi ảnh là thêm file mới, không ghi đè. `swept`: đã xét những người có tin trong kho từ trước.
- `stickers.json`: `stickers` theo khoá `<mã bộ>_<mã nhãn>`; mỗi mục có `text` (chữ Zalo ghi cho nhãn, `""` là không ghi gì), `pack` (tên bộ), `path` (file trong `media/stickers/`) và `tried` như trên. Tin nhắn chỉ ghi `sticker: { id, catId }`, còn chữ và hình tra ở đây, nên tin lưu từ trước cũng có mà không phải ghi lại file ngày. `swept`: đã xét những tin đó.
- `backup.json`: `schemaVersion`, `timezone`, định dạng (JSON/MD), kiểu chia ảnh, ngày tạo, danh sách máy đã ghi vào kho.

### 7.5 Mục lục tìm kiếm

Không lưu trong kho. Thư viện đọc file ngày, giữ mục lục trong IndexedDB của trình duyệt và chỉ đọc lại những ngày đã đổi. Mất mục lục thì dựng lại được từ các file ngày.

---

## 8. Ảnh: tên file, EXIF, ngữ cảnh

### 8.1 Tên file

```
<ngày-giờ>__<cuộc trò chuyện>__<người gửi>__<mô tả>__<id tin nhắn>[-<số thứ tự>].<đuôi>

20261222-143005__nhom-gia-dinh__tran-thi-b__hoa-don-tien-dien__6412345678901234567.jpg
```

| Phần | Quy tắc |
|---|---|
| Ngày-giờ | Giờ gửi, múi giờ của kho. Đứng đầu nên thư mục tự xếp theo thời gian, và S3 lọc được theo prefix `20261222` |
| Cuộc trò chuyện | Không dấu, tối đa 24 ký tự |
| Người gửi | Không dấu, tối đa 20 ký tự |
| Mô tả | Chú thích → ngữ cảnh gần nhất → `anh`. Tối đa 40 ký tự, cắt theo từ |
| Id tin nhắn | Đảm bảo không trùng, truy ngược được về tin gốc |
| Số thứ tự | Chỉ có khi một tin chứa nhiều ảnh: `-01`, `-02` |

Tên được chốt ở lần lưu đầu và không đổi về sau.

Mặc định mọi ảnh nằm phẳng trong `media/images/`. Cài đặt có tuỳ chọn chia theo tháng (`images/2026-12/`). Extension nhắc bật khi thư mục vượt 400.000 ảnh trên Drive (giới hạn là 500.000 mục), hoặc 50.000 ảnh trên máy, vì trình quản lý file thường mở rất chậm từ mức đó.

### 8.2 Ngữ cảnh cho ảnh gửi riêng lẻ

Ảnh gửi một mình, không chú thích, thì về sau rất khó tìm. Extension lấy ngữ cảnh theo thứ tự ưu tiên:

1. Chú thích của chính ảnh.
2. Tin nhắn **trả lời** ảnh đó.
3. Tin của **cùng người gửi** trong 2 phút trước hoặc sau.
4. Tin gần nhất của người khác trong 5 phút trước.

Lấy tối đa 3 tin, 300 ký tự. Ghi rõ nguồn trong `context.source`, vì ngữ cảnh là phỏng đoán chứ không phải chú thích thật.

### 8.3 EXIF / XMP

**Có ghi, mặc định bật.** EXIF và file ngày làm hai việc khác nhau, nên cần cả hai:

| | File ngày | EXIF/XMP trong ảnh |
|---|---|---|
| Dùng để | Tìm trong Thư viện: nhanh, lọc được theo người, nhóm, ngày | Ảnh **tự mang thông tin**, tách khỏi kho vẫn biết của ai, lúc nào, về việc gì |
| Ai đọc được | Extension này | Windows Explorer, digiKam, `exiftool` và phần mềm quản lý ảnh khác |
| Cập nhật sau khi lưu | Được (thêm reaction, ngữ cảnh đến muộn) | Không, chốt lúc lưu |
| Khi hỏng/mất | Dựng lại từ file ngày, hoặc **từ EXIF** | – |

Lưu trên máy thì EXIF có lợi nhất, vì phần mềm ảnh có thể tìm trực tiếp trong thư mục. Trên Drive, việc tìm dựa vào tên file. S3 không có tìm kiếm, nên chỉ dựa vào chỉ mục.

**Các trường ghi vào ảnh**

Nhóm 1, cho người đọc và phần mềm phổ thông:

| Thông tin | EXIF | XMP |
|---|---|---|
| Giờ gửi | `DateTimeOriginal` + `OffsetTimeOriginal` (chỉ ghi khi ảnh chưa có) | – |
| Người gửi | `Artist`, `XPAuthor` | `dc:creator` |
| Mô tả: chú thích, hoặc ngữ cảnh nếu không có chú thích | `ImageDescription`, `XPComment` | `dc:description` |
| Từ khoá: tên nhóm, tên người gửi, `zalo` | `XPKeywords` | `dc:subject` |

Nhóm 2, cho máy đọc khi lập chỉ mục, nằm trong XMP với tiền tố `khochat:`:

| Trường | Ví dụ |
|---|---|
| `khochat:v` | `1` (phiên bản định dạng) |
| `khochat:accountId` | `1234567890123456789` |
| `khochat:msgId` | `6412345678901234567` |
| `khochat:convId`, `khochat:convName` | `g_9876543210987654321`, `Nhóm gia đình` |
| `khochat:senderId`, `khochat:senderName` | `1112223334445556667`, `Trần Thị B` |
| `khochat:sentAt` | `2026-12-22T14:30:05+07:00` (luôn ghi) |
| `khochat:caption` | Chú thích thật, để trống nếu không có |
| `khochat:context`, `khochat:contextSource` | `Hoá đơn tiền điện tháng này…`, `same-sender-before` |

- **Tách `caption` với `context`**: một bên là lời người gửi viết, một bên là phỏng đoán. Khi tìm kiếm, kết quả khớp chú thích được xếp trên.
- `UserComment` chứa bản sao rút gọn dạng JSON (`msgId`, `convId`, `sentAt`), phòng khi phần mềm khác xoá XMP.
- Các trường `XP*` giúp Windows Explorer tìm được tiếng Việt có dấu.
- **Chỉ chèn metadata, không nén lại ảnh**, nên chất lượng không đổi. Mỗi ảnh nặng thêm vài KB.
- `sha256` tính trên ảnh gốc, trước khi chèn.
- Ảnh đã có EXIF sẵn (ví dụ gửi dạng file gốc) thì giữ nguyên các trường cũ, chỉ thêm trường còn thiếu.

| Định dạng | Cách xử lý |
|---|---|
| JPEG, PNG, WebP | Chèn EXIF + XMP |
| GIF | Giữ nguyên, thông tin nằm ở tên file và chỉ mục |
| JXL | Giữ bản gốc `.jxl`, vì đây là đa số ảnh. EXIF và XMP được chèn vào vỏ ngoài của file, không nén lại ảnh; đã kiểm tra: `exiftool` đọc được và Chrome giải mã ra đúng từng điểm ảnh. Thư viện kiểm tra trình duyệt có hiện được JXL không, nếu không thì dùng bản `normalUrl` |

**Dựng lại chỉ mục từ ảnh:** Thư viện có lệnh "Quét lại ảnh", đọc phần metadata của từng ảnh (không tải cả ảnh khi có thể) để khôi phục chỉ mục. Ảnh không có metadata thì lấy ngày, tên và id tin nhắn từ tên file.

**Lưu ý riêng tư:** ảnh đã gắn EXIF chứa tên người và một đoạn chat. Khi gửi tiếp ảnh đó cho người khác, thông tin đi theo. Thư viện có nút **"Tải bản sạch"** (bỏ metadata), và cài đặt cho tắt riêng phần ngữ cảnh hoặc tắt hẳn EXIF.

**Để sau: nhận dạng chữ trong ảnh (OCR)** chạy ngay trên máy, cho hoá đơn, ảnh chụp màn hình, giấy tờ. Kết quả lưu vào chỉ mục, không sửa lại file ảnh.

### 8.4 Media khác

| Loại | Tên file | Mặc định |
|---|---|---|
| Video | như ảnh, trong `media/videos/` | Lưu nếu ≤ 100 MB |
| Tin nhắn thoại | như ảnh, trong `media/voices/` | Lưu |
| File | `<ngày-giờ>__<cuộc>__<người gửi>__<tên gốc>__<id>.<đuôi>` | Lưu nếu ≤ 50 MB |
| Sticker | Hình lưu một lần cho mỗi nhãn, kèm chữ và tên bộ (0.15.0). Nhãn động chỉ lưu một hình tĩnh | – |

Tên gốc của file được làm sạch trước khi lưu: bỏ ký tự hệ điều hành không cho phép, emoji ghép, tên dành riêng của Windows (`CON`, `NUL`…). Tên nguyên bản vẫn nằm trong JSON.

Video và file trùng nội dung (cùng `sha256`) chỉ lưu một bản. Ảnh thì **không** gộp, vì mỗi lần gửi có ngữ cảnh riêng.

---

## 9. Bảo mật và riêng tư

- **Không server, không thu thập số liệu.** Chỉ kết nối Zalo và kho đã cấu hình. Dùng thư mục trên máy thì tin nhắn không đi đâu khác.
- **Khoá S3** nằm trong bộ nhớ extension trên máy, không đồng bộ qua tài khoản Google. Ai dùng được hồ sơ Chrome này thì đọc được khoá, nên hãy dùng khoá riêng, giới hạn theo prefix.
- **Thư mục trên máy, hàng chờ và chỉ mục tìm kiếm đều không mã hoá**: ai mở được máy là đọc được. Nên bật mã hoá ổ đĩa. Nút "Xoá dữ liệu trên máy này" xoá hàng chờ và chỉ mục, không đụng đến thư mục backup.
- **Chặn chia sẻ:** luôn bỏ qua cuộc trò chuyện đã bật, không có tuỳ chọn vượt qua.
- **Mã hoá đầu cuối:** lưu tin E2EE ra kho làm mất lớp bảo vệ đó. Mặc định bỏ qua, người dùng tự bật nếu muốn.
- **Tin tự xoá:** mặc định không lưu, vì người gửi đã chủ ý để tin biến mất.
- **Tin thu hồi:** mặc định giữ bản đã lưu trước đó và đánh dấu đã thu hồi. Có tuỳ chọn xoá nội dung theo người gửi.
- Bản backup chứa tin nhắn của **người khác**. Đặt kho ở chế độ riêng tư, không chia sẻ công khai.

Mã hoá kho bằng mật khẩu riêng: có từ 0.17.0 cho S3 và Google Drive, xem [docs/ma-hoa.md](docs/ma-hoa.md). Khi bật thì không tìm được ngay trong Drive, và mất cả mật khẩu lẫn mã khôi phục là mất dữ liệu.

---

## 10. Kiến trúc

```
┌───────────────── Trang chat.zalo.me (tab hoặc iframe trong side panel) ───────────────┐
│  script MAIN world      đọc kho Zalo, đọc React         (chỉ đọc, không giữ bí mật)   │
│         ⇅ thông điệp có mã phiên                                                      │
│  content script         chuyển câu hỏi, hiện khung xem tin cũ trong vùng chat         │
└─────────┬─────────────────────────────────────────────────────────────────────────────┘
          ▼
┌─ Service worker ──────────┐      ┌─ Offscreen document ─────────────────────────────┐
│ hẹn giờ, hàng đợi, mốc    │ ───► │ tải media, chèn EXIF, gộp file ngày, ghi vào kho │
│ chạy tiếp, thông          │      │ hàng chờ khi kho chưa ghi được                   │
│ báo                       │ ◄─── │                                                  │
└─────────┬─────────────────┘      └──────────────────────────────────────────────────┘
          ▼
   Side panel / tab Thư viện (chỉ hiển thị và gửi lệnh)
```

- **Ổ đĩa còn ít chỗ thì `blob()` của extension hỏng với file lớn**, và Chrome báo y như mất mạng. Đo ở Chrome 157 trên Linux, giả lập ổ 388 GB: file 40 MB hỏng khi còn 3,3 GB, được khi còn 12 GB. Đọc bằng `arrayBuffer()` thì vẫn được, nên từ 0.22.3 tải hỏng một lần thì tải lại theo cách đó.
- **Service worker bị Chrome tắt sau 30 giây rảnh**, nên không giữ trạng thái trong bộ nhớ: hàng đợi và mốc luôn ghi xuống đĩa.
- **Việc nặng nằm ở offscreen document**, vì nó không bị giới hạn thời gian như service worker.
- **Live mode** quyết định trong service worker, chỉ thức khi còn Thư viện nối vào. Bị Chrome tắt giữa chừng cũng không mất gì, vì lần sau so lại với mục lục trong kho. Offscreen document giữ mở suốt lúc theo dõi và dùng chung với lượt backup thường.
- **Khoá và token không bao giờ đi vào trang Zalo.**
- **Tìm kiếm quét chữ đã bỏ dấu ngay trong trang Thư viện**, không dùng cơ sở dữ liệu. Đơn giản hơn SQLite và vẫn đủ nhanh với 300.000 tin. Chữ `đ` phải tự đổi thành `d`.

### Quyền extension

| Quyền | Lý do |
|---|---|
| `sidePanel` | Side panel |
| `storage`, `unlimitedStorage` | Cài đặt, hàng đợi, chỉ mục |
| `alarms`, `notifications` | Backup hàng ngày, báo lỗi |
| `contextMenus` | Dòng phiên bản trong menu chuột phải của icon |
| `offscreen` | Xử lý ảnh, tải lên, chạy Zalo Web ẩn cho lượt tự động |
| `scripting` | Nạp lại phần đọc vào tab Zalo đang mở sau khi cài hoặc cập nhật |
| Host `*.zalo.me`, `*.zaloapp.com`, `*.zdn.vn`, `*.zadn.vn` và các CDN file của Zalo | Đọc trang, tải media |
| `identity` | Đăng nhập Google khi người dùng chọn kho Drive. Không cần quyền host: Google cho extension gọi thẳng |
| Host tuỳ chọn, xin khi cấu hình | Endpoint S3 |
| Thư mục trên máy | Không cần khai báo trong manifest; Chrome hỏi khi chọn thư mục |

Chrome tối thiểu: **122** (quyền ghi thư mục lâu dài; `sidePanel.open()` cần 116).

---

## 11. Nguồn tham khảo

- Chrome: [Side Panel](https://developer.chrome.com/docs/extensions/reference/api/sidePanel), [vòng đời service worker](https://developer.chrome.com/docs/extensions/develop/concepts/service-workers/lifecycle), [Offscreen](https://developer.chrome.com/docs/extensions/reference/api/offscreen), [Alarms](https://developer.chrome.com/docs/extensions/reference/api/alarms), [cookie và storage trong iframe](https://developer.chrome.com/docs/extensions/develop/concepts/storage-and-cookies), [làm chậm timer ở trang ẩn](https://developer.chrome.com/blog/timer-throttling-in-chrome-88), [quy định mã từ xa của MV3](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements)
- Google Drive: [phạm vi quyền](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [appProperties](https://developers.google.com/workspace/drive/api/guides/properties), [hạn mức](https://developers.google.com/workspace/drive/api/guides/limits), [giới hạn thư mục](https://developers.google.com/workspace/drive/api/guides/folder), [Picker qua OAuth URL](https://developers.google.com/workspace/drive/picker/guides/overview-desktop)
- Thư mục trên máy: [File System Access](https://developer.chrome.com/docs/capabilities/web-apis/file-system-access), [quyền lâu dài từ Chrome 122](https://developer.chrome.com/blog/persistent-permissions-for-the-file-system-access-api), [xin lại quyền cần cú bấm](https://developer.mozilla.org/en-US/docs/Web/API/FileSystemHandle/requestPermission), [kinh nghiệm dùng trong extension](https://dev.to/ashimanski/file-system-access-api-in-a-chrome-extension-8-things-that-broke-326m), [lỗi hộp chọn từng ghi nhận](https://github.com/WICG/file-system-access/issues/289)
- S3: [ghi có điều kiện](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html), [giới hạn multipart](https://docs.aws.amazon.com/AmazonS3/latest/userguide/qfacts.html), [aws4fetch với R2](https://developers.cloudflare.com/r2/examples/aws/aws4fetch)
- Zalo: [zca-js](https://github.com/RFS-ADRENO/zca-js) (MIT), [ZaDark](https://github.com/ncdai/zadark) (MPL-2.0)
