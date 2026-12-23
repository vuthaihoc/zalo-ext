# Lưu backup lên Google Drive

> **Đang tạm tắt.** Bản build thường không có mục Google Drive. Hướng dẫn này dành cho bản thử, build bằng `node build.mjs --drive`.

Bạn cần một tài khoản Google và một lần tạo **Client ID** riêng. Miễn phí, không cần thẻ. Client ID giống như chìa khoá riêng của bạn: extension nói chuyện thẳng với Google, không qua máy chủ nào khác.

Tin nhắn và ảnh lưu lên Drive **không được mã hoá thêm**: ai vào được tài khoản Google của bạn, hoặc được bạn chia sẻ thư mục, đều đọc được.

## 1. Tạo Client ID

Làm bằng chính tài khoản Google sẽ dùng để lưu, hoặc tài khoản khác cũng được.

1. Mở [Google Cloud](https://console.cloud.google.com/projectcreate), tạo một dự án, ví dụ `zalokeep`. Các bước sau nhớ chọn đúng dự án này ở góc trên.
2. Mở trang [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), bấm **Enable**.
3. Mở [Google Auth Platform](https://console.cloud.google.com/auth/overview), bấm **Get started**. Điền tên ứng dụng và email của bạn. Phần **Audience** chọn **External**.
4. Vào [Audience](https://console.cloud.google.com/auth/audience), bấm **Publish app**, để trạng thái thành **In production**. Còn ở **Testing** thì cứ 7 ngày Google lại bắt đăng nhập lại. Extension chỉ xin quyền thường (`drive.file`) nên không phải gửi Google duyệt.
5. Trong extension, mở **Cài đặt → Nơi lưu → Google Drive**, bấm **Chép** ở bước 5 để lấy địa chỉ chuyển hướng. Địa chỉ có dạng `https://<mã extension>.chromiumapp.org/`.
6. Vào [Clients](https://console.cloud.google.com/auth/clients), bấm **Create client**, chọn loại **Web application**. Ở **Authorized redirect URIs**, bấm **Add URI** rồi dán địa chỉ vừa chép. Ô **Authorized JavaScript origins** để trống.
7. Bấm **Create**. Chép ngay **Client ID** và **Client secret**, vì Google chỉ hiện secret một lần.

## 2. Điền vào extension

| Ô | Điền gì |
|---|---|
| Client ID | Kết thúc bằng `.apps.googleusercontent.com` |
| Client secret | Chỉ cất trong extension trên máy này, không đồng bộ đi đâu |
| Tên thư mục trên Drive | Mặc định `ZaloKeep`. Nhập được nhiều cấp, ví dụ `Backup/Zalo` |

Bấm **Đăng nhập Google và dùng Drive**, chọn tài khoản, đánh dấu ô cho phép dùng Drive. Extension tạo thư mục, ghi thử một file nhỏ, rồi hỏi có chép bản backup đang có sang không.

- Extension **luôn tạo thư mục mới** và chỉ thấy những gì nó tạo ra, kể cả khi bạn đã có thư mục cùng tên.
- Tạo xong, bạn kéo thư mục đi chỗ khác hay đổi tên đều được. Đừng đổi tên hay chuyển những thứ **bên trong** nó.
- Chép một bản backup lớn lên Drive có thể mất vài giờ, vì Google giới hạn số file ghi mỗi giây. Dừng giữa chừng rồi chạy tiếp được.

## 3. Dùng trên nhiều máy

Điền **cùng Client ID, Client secret và tên thư mục**, đăng nhập cùng tài khoản Google. Extension sẽ nhận ra thư mục đã tạo và lưu tiếp vào đó. Client ID khác thì Google coi là ứng dụng khác và không cho thấy thư mục cũ.

Mỗi máy có thể có mã extension khác nhau. Khi đó thêm địa chỉ chuyển hướng của máy mới vào cùng Client ở bước 6.

## Khi có lỗi

| Thấy gì | Làm gì |
|---|---|
| Google báo `redirect_uri_mismatch` | Địa chỉ trong **Authorized redirect URIs** chưa đúng. Chép lại từ extension, có cả dấu `/` cuối. Vừa sửa xong thì đợi vài phút |
| "Dự án Google của bạn chưa bật Google Drive API" | Làm lại bước 2, rồi đợi vài phút |
| "Client secret không đúng" | Vào Client, tạo secret mới rồi dán lại |
| "Google không còn nhận lần đăng nhập trước" | Mở **Nơi lưu**, bấm **Đăng nhập lại**. Tin mới trong lúc đó vẫn được giữ tạm trên máy. Cứ 7 ngày bị một lần thì xem lại bước 4 |
| "Bạn chưa đánh dấu ô cho phép dùng Google Drive" | Đăng nhập lại và đánh dấu ô đó ở màn hình đồng ý của Google |
| "Thư mục backup đang nằm trong thùng rác" | Khôi phục thư mục trong thùng rác của Drive |

## Ngừng dùng

Đổi sang nơi lưu khác trong extension. Muốn thu quyền hẳn, vào [Kết nối với bên thứ ba](https://myaccount.google.com/connections) của tài khoản Google và xoá ứng dụng bạn đã đặt tên. Các file trên Drive vẫn còn.
