# ZaloKeep Pro

Extension Chrome sao lưu tin nhắn, ảnh và file từ Zalo Web vào một thư mục trên máy bạn hoặc một kho S3, rồi tìm và xem lại từ đó. Không phải sản phẩm của Zalo.

**Đang có (0.8.0):**

- **Backup hôm nay**, **Tự động backup** (mỗi ngày một lần, hoặc 30 phút đến 12 giờ một lần), **Backup tất cả** (lùi về tin cũ nhất lấy được).
- Chọn từng nhóm, từng loại nội dung cần lưu.
- Lưu vào thư mục trên máy, hoặc S3 và các kho tương thích (R2, MinIO…).
- **Thư viện**: tìm tin nhắn, ảnh, tệp, link; xem theo dòng thời gian và lịch.
- **Xem tin cũ ngay trong Zalo**: bấm **Bản backup** dưới tên cuộc trò chuyện, hoặc cuộn tới chỗ Zalo hết tin thì hiện tiếp tin từ bản backup.

**Chưa có:** Google Drive. Xem [PLAN.MD](PLAN.MD).

## Cài

Cần Chrome 122 trở lên và Node 22.

```bash
npm ci
```

```bash
npm run build
```

1. Mở `chrome://extensions`, bật **Developer mode**, bấm **Load unpacked**, chọn thư mục `dist`.
2. Bấm biểu tượng ZaloKeep Pro trên thanh công cụ để mở side panel.
3. Bấm **Chọn nơi lưu**. Với thư mục trên máy, tạo một thư mục như `Documents/ZaloKeep` rồi chọn nó; Chrome không cho chọn thẳng Documents, Downloads hay Desktop. Với S3, xem [docs/s3.md](docs/s3.md).
4. Mở Zalo Web và đăng nhập, ở tab hoặc trong mục **Zalo** của side panel.
5. Bấm **Backup hôm nay**.

Sau khi build lại, bấm nút tải lại của extension trong `chrome://extensions`, rồi tải lại tab Zalo đang mở.

## Chọn nhóm cần lưu

Mục **Chọn nhóm** trong side panel liệt kê mọi cuộc trò chuyện:

- **Công tắc** bật hoặc tắt từng cuộc. Bấm vào tên để chọn lưu tin nhắn, ảnh, video, thoại hay tệp.
- **Mặc định** áp dụng cho các cuộc chưa chỉnh riêng, kể cả cuộc mới. Tắt mặc định thì chỉ những cuộc bạn bật mới được lưu.
- Tìm hoặc lọc rồi bấm **Bật cả** hay **Tắt cả** để chỉnh nhiều cuộc một lúc.
- **Icon chat** mở cuộc trò chuyện đó trên Zalo, giống như bạn tự bấm vào nó, nên Zalo sẽ báo đã xem.
- **Dấu ba chấm** để xem đã lưu được gì, backup riêng cuộc đó, lấy toàn bộ tin cũ của nó, hoặc mở tin đã lưu.

Tắt một cuộc không xoá gì đã lưu trong kho. Tắt riêng "Tin nhắn" thì ảnh, video và tệp vẫn được lưu kèm chú thích và tên người gửi, còn lời chat xung quanh thì không.

## Tự động backup

Bật ở mục **Backup**, rồi chọn mỗi ngày vào một giờ, hoặc lặp lại sau 30 phút, 1, 2, 3, 6 hay 12 giờ. Mỗi lượt lấy hôm nay và đọc lại bảy ngày trước, vì tin có thể về máy muộn; máy tắt lâu hơn thì tự lấy bù cả quãng đó. Chrome phải đang mở; lỡ giờ thì chạy bù khi mở lại. Zalo chưa mở thì extension mở một tab ở nền rồi tự đóng; khi chạy lặp lại thì chỉ lượt đầu trong ngày làm vậy, các lượt sau đợi tới khi bạn mở Zalo.

Icon trên thanh công cụ có **chấm đỏ** nghĩa là tự động backup chưa chạy được, hoặc lượt gần nhất bị lỗi. Mở mục **Backup** sẽ thấy còn thiếu việc gì, cách làm và nút để làm luôn. Đủ hết thì hiện tick xanh "Tự động backup đã sẵn sàng". Không cần tự động backup thì bấm **Tôi không cần tự động backup**, chấm đỏ sẽ tắt.

Lưu vào thư mục trên máy thì cần chọn **Cho phép mỗi lần truy cập** khi Chrome hỏi. Nếu lúc chạy chưa ghi được, tin và ảnh được giữ tạm trong extension và ghi bù sau.

## Backup tất cả

Zalo giữ tin cũ của **nhóm** và **Cloud của tôi** trên máy chủ, nên lấy lại được. **Chat cá nhân** thì Zalo không giữ, chỉ lưu được phần đã có trên máy này. Muốn có nhiều hơn, hãy đồng bộ tin nhắn từ điện thoại sang Zalo Web trước.

Extension nhờ chính Zalo tải tin cũ, với nhịp gần như người cuộn tay (khoảng 1.000 tin mỗi phút), nên nhóm lớn có thể mất hàng giờ. Dừng lúc nào cũng được, lần sau chạy tiếp từ chỗ dở. Bật thêm loại nội dung (ví dụ ảnh) sau khi đã chạy xong thì lần sau tự đi lại từ đầu để lấy cho đủ. Zalo từ chối nhiều lần liên tiếp thì tự dừng để an toàn cho tài khoản.

## Trang Cài đặt

Bấm nút bánh răng ở bảng bên cạnh, hoặc bấm chuột phải vào icon rồi chọn **Tùy chọn**. Cột bên trái có đủ các mục Backup, Chọn nhóm, Thư viện như bảng bên cạnh, và từng nhóm cài đặt. Menu chuột phải đó cũng cho biết phiên bản đang chạy.

## Đổi nơi lưu

Vào **Cài đặt → Nơi lưu** rồi chọn nơi mới, là thư mục khác hoặc S3. Extension hỏi có chép bản backup đang có sang không:

- **Chép sang rồi chuyển:** chép hết, đối chiếu đủ file và đúng dung lượng, rồi mới dùng nơi mới. Trước đó backup vẫn thuộc về nơi cũ. Giữ trang Cài đặt mở cho tới khi xong. Bấm Dừng, mất mạng hay tắt máy thì lần sau bấm **Chép tiếp**, không phải chép lại từ đầu.
- **Chuyển luôn, không chép:** từ giờ lưu vào nơi mới, tin cũ ở lại nơi cũ.

Bản cũ không bao giờ bị xoá; khi thấy nơi mới ổn, bạn tự xoá. Nếu nơi mới đã có backup của cùng tài khoản thì không chép được, vì hai bản sẽ ghi đè lên nhau; chỉ có thể dùng luôn bản ở đó.

## Tìm và xem lại

Mục **Thư viện** đọc thẳng từ kho, không cần Zalo. Gõ không dấu cũng tìm được. Có thể lọc ngay trong ô tìm: `người:"Trần B"`, `nhóm:"gia đình"`, `có:ảnh`, `từ:01/12/2026`, `trước:12/2026`, `ngày:22/12/2026`. Trong lịch, ngày gạch chéo là ngày chưa backup, khác với ngày không ai nhắn; ngày viền đứt là ngày mới lưu được một phần.

**Nút trong Zalo:** đầu mỗi cuộc trò chuyện có thêm một nút hình hộp lưu trữ. Bấm vào để biết đã lưu được gì, backup ngay cuộc đó (hôm nay và bảy ngày trước), lấy toàn bộ tin cũ, hoặc xem cả bản backup ngay trong khung chat.

**Xem tiếp tin cũ trong Zalo:** khi cuộn tới tin cũ nhất mà Zalo có, nếu bản backup còn tin cũ hơn thì hiện lời mời xem tiếp. Cuộn thêm lên, hoặc bấm vào lời mời, để xem; cuộn hết xuống hoặc bấm Esc để về. Phần này chỉ để xem: không ghi gì vào Zalo, người khác không biết, và không trả lời hay chuyển tiếp được các tin đó. Tắt được trong Cài đặt.

## Có gì trong kho

```
<id tài khoản>/
├── conversations.json                        danh sách cuộc trò chuyện
├── conversations/g_<id>__<ten-nhom>/
│   ├── info.json
│   └── 2026/2026-12-22.json, 2026-12-22.md   tin nhắn mỗi ngày
├── media/images, videos, voices, files       dùng chung cho mọi cuộc trò chuyện
└── _runs/                                    báo cáo từng lần chạy
_logs/                                        nhật ký chi tiết để tìm lỗi
```

`_logs/` có mã cuộc trò chuyện, số đếm và lỗi, không có tên hay nội dung tin; tắt được trong Cài đặt. `_runs/` có tên nhóm và tên file.

Ảnh có sẵn người gửi, giờ gửi, tên cuộc trò chuyện và đoạn chat liên quan trong EXIF/XMP, nên tìm được bằng phần mềm quản lý ảnh. **Gửi ảnh từ kho này cho người khác là gửi kèm các thông tin đó.** Tắt được trong Cài đặt. Định dạng đầy đủ ở [IDEA.MD](IDEA.MD), mục 6 đến 8.

## Nên biết

- Không lưu: cuộc trò chuyện bật "Chặn chia sẻ", tin mã hoá đầu cuối, tin tự xoá.
- Tin bị thu hồi sau khi đã backup vẫn còn nội dung trong kho, có đánh dấu.
- Backup không đánh dấu đã xem, không gửi tin, và không bao giờ xoá file trong kho. Dữ liệu chỉ đi tới nơi lưu bạn chọn.
- File trong kho không mã hoá. Khoá S3 nằm trong bộ nhớ của extension trên máy này, không mã hoá thêm; hãy dùng khoá chỉ có quyền với đúng thư mục backup.
- Thư viện giữ một bản mục lục có chữ của tin nhắn trong trình duyệt để mở nhanh; xoá được trong Cài đặt.
- Extension dựa vào cách Zalo viết trang web của họ. Zalo đổi thì có thể phải cập nhật; khi đó extension báo rõ chứ không lưu sai.

## Phát triển

| Lệnh | Việc |
|---|---|
| `npm run dev` | Build lại mỗi khi sửa |
| `npm run check` | Kiểm tra kiểu |
| `npm test` | Test phần lõi, luồng backup, tìm kiếm và S3 |

Mọi thứ phụ thuộc vào cách Zalo viết trang nằm trong `src/zalo/`. Không đưa tin nhắn thật vào repo.

Test với kho S3 thật (ví dụ MinIO chạy trên máy) chỉ chạy khi có ba biến `KHOCHAT_S3`, `KHOCHAT_S3_KEY`, `KHOCHAT_S3_SECRET`.
