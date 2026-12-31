# Mã hoá bản backup

Bật mã hoá thì tin nhắn, ảnh, tệp và cả tên file được mã hoá trên máy bạn trước khi gửi lên Google Drive hoặc kho S3. Ai vào được kho cũng chỉ thấy số file, dung lượng và giờ ghi.

Đổi lại, bạn chỉ xem được bản backup bằng ZaloKeep Pro (hoặc công cụ `rclone`), không mở trực tiếp trên điện thoại hay trên trang web của Drive.

Bật hay tắt riêng cho từng nơi lưu, kể cả [bản sao](ban-sao.md). Hiện dùng được với Google Drive và S3. Với thư mục trên máy, hãy bật mã hoá ổ đĩa của hệ điều hành (BitLocker, FileVault).

## Bật

1. Mở **Cài đặt → Nơi lưu**, bấm **Nối thêm nơi lưu**, chọn Google Drive hoặc Kho S3, điền như thường và tích **Mã hoá trước khi gửi đi**.
2. Đặt mật khẩu, ít nhất 12 ký tự, hoặc bấm **Tạo giúp tôi**.
3. Cất **mã khôi phục**: chép vào trình quản lý mật khẩu, tải file `.txt`, hoặc in ra giấy. Gõ lại 4 ký tự cuối để xác nhận.
4. Ở thẻ của nơi vừa nối, bấm **Đặt làm bản sao** hoặc **Đặt làm kho chính**. Nơi đầu tiên bạn nối thì tự thành kho chính.

Từ đó extension tự chạy, không hỏi mật khẩu nữa. Nhiều nơi dùng chung được một mật khẩu và một mã khôi phục.

Nơi đang để thường thì không bật mã hoá tại chỗ được: nối thêm một nơi có mã hoá rồi đặt vai trò cho nó.

> **Mất máy mà không còn mật khẩu lẫn mã khôi phục thì bản mã hoá coi như mất.** Không ai mở giúp được, kể cả tác giả ZaloKeep Pro. Gỡ extension cũng làm mất khoá trên máy này, nên hãy kiểm tra là bạn còn giữ mật khẩu hoặc mã trước khi gỡ.

| | Mật khẩu | Mã khôi phục |
|---|---|---|
| Ai tạo | Bạn đặt | Máy tạo, 28 ký tự |
| Dùng khi | Mở kho trên máy khác | Quên mật khẩu, hoặc mở bằng `rclone` |
| Đổi được không | Đổi lúc nào cũng được, không phải ghi lại dữ liệu | Không đổi |

Mã khôi phục không đổi, nên lộ mã thì đổi mật khẩu không giúp được gì. Khi đó phải chép sang một chỗ mới với khoá mới rồi xoá chỗ cũ.

## Chỗ đó đang có bản backup thường

Bản mã hoá nằm riêng trong thư mục con `ma-hoa`, và là một nơi riêng trong danh sách. Bấm **Đặt làm kho chính** ở đó: extension chép hết bản đang có sang, kiểm tra đủ file rồi mới đổi. Hai bản nằm lồng vào nhau nên không làm bản sao cho nhau được.

**Bản thường ở chỗ cũ vẫn còn**, và ai vào được kho vẫn đọc được nó. Extension không tự xoá bản này, nên bạn cần tự xoá: các thư mục tên toàn số và thư mục `_logs`. Mục Nơi lưu nhắc tới khi không còn thấy bản đó nữa.

- S3 có bật versioning thì phải xoá cả các phiên bản cũ.
- Google Drive giữ file đã xoá trong Thùng rác 30 ngày.
- Dùng nhiều máy thì chuyển hết các máy rồi mới xoá.

## Mở trên máy khác

Cài extension, nối đúng nơi lưu như máy cũ. Extension tự nhận ra bản mã hoá và hỏi mật khẩu hoặc mã khôi phục, chỉ một lần.

## Lấy bản thường ra

Vào **Nơi lưu**, nối một thư mục trên máy, rồi bấm **Chép sang…** ở nơi có mã hoá và chọn thư mục đó. Extension chép cả kho ra đấy ở dạng thường, còn các vai trò vẫn như cũ. Ai mở được thư mục đó thì đọc được tin nhắn.

## Mở khi không có extension

Kho dùng định dạng của [`rclone crypt`](https://rclone.org/crypt/), một công cụ mã nguồn mở. Khai báo kho S3 hoặc Google Drive của bạn trong `rclone` trước, rồi chạy hai lệnh. Mật khẩu ở đây là mã khôi phục, bỏ dấu gạch nối. File `.txt` tải về lúc bật có sẵn hai lệnh này với đúng kho của bạn.

```bash
rclone config create zalo crypt remote=s3:my-bucket/ca-nhan/zalo/ma-hoa filename_encoding=base64 password=K7MF2Q9XT4WB8N3HRC6VJ5YPDG3J --obscure
```

```bash
rclone copy zalo: ./ZaloKeep
```

- Gõ sai mã thì `rclone` không báo lỗi mà chỉ thấy kho trống.
- Chỉ nên đọc bằng `rclone`. File do `rclone` ghi vào thì extension không nhận.
- Tệp có tên rất dài được lưu bằng tên rút ngắn. **Chép sang…** trả lại tên đầy đủ, còn `rclone` thì không.

## Mã hoá không che được gì

- Số file, dung lượng và giờ ghi.
- Những gì nằm trên máy bạn: mục lục Thư viện, ảnh thu nhỏ của những ảnh, video và tệp đã xem trong Thư viện, phần giữ tạm, và khoá. Hãy đặt mật khẩu cho máy và bật mã hoá ổ đĩa.
- Người có quyền ghi vào kho vẫn xoá được file, hoặc đưa lại bản cũ của một file.

Cách làm bên trong: [ma-hoa.md](ma-hoa.md).
