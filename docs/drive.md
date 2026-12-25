# Lưu backup lên Google Drive

Mở **Cài đặt → Nơi lưu**, chọn **Google Drive** (đã có nơi khác thì bấm **Nối thêm nơi lưu** trước), rồi chọn một trong hai cách đăng nhập:

| | Tài khoản Google trong Chrome | Client ID của riêng bạn |
|---|---|---|
| Chuẩn bị | Không cần gì | Tạo Client ID trên Google Cloud, miễn phí |
| Dùng tài khoản nào | Tài khoản đang đăng nhập trong hồ sơ Chrome này | Tài khoản nào cũng được |
| Trình duyệt | Chrome | Chrome, và những trình duyệt khác không đăng nhập được bằng cách bên trái |

Tin nhắn và ảnh đi thẳng từ máy bạn lên Drive, không qua máy chủ nào khác. Chúng **chỉ được mã hoá khi bạn bật**, xem [Mã hoá bản backup](dung-ma-hoa.md). Không bật thì ai vào được tài khoản Google của bạn, hoặc được bạn chia sẻ thư mục, đều đọc được.

Dù chọn cách nào:

- Extension **luôn tạo thư mục mới**, mặc định tên `ZaloKeep`; nhập được nhiều cấp, ví dụ `Backup/Zalo`. Nó chỉ xin quyền `drive.file`, nên chỉ thấy những gì nó tạo ra, kể cả khi bạn đã có thư mục cùng tên.
- Tạo xong, bạn kéo thư mục đi chỗ khác hay đổi tên đều được. Đừng đổi tên hay chuyển những thứ **bên trong** nó.
- Đang có bản backup ở nơi khác thì extension hỏi có chép sang không. Chép một bản lớn có thể mất vài giờ, vì Google giới hạn số file ghi mỗi giây. Dừng giữa chừng rồi chạy tiếp được.

Nối cùng thư mục đó ở máy khác: bấm **Chép chuỗi xác thực** ở thẻ Google Drive, sang máy kia chọn **Từ chuỗi xác thực** rồi dán vào. Dùng tài khoản trong Chrome thì chuỗi chỉ có tên thư mục và email, bạn vẫn đăng nhập như thường. Dùng Client ID riêng thì chuỗi có cả Client secret và quyền đăng nhập, đừng gửi cho người khác.

## Cách 1: Tài khoản Google trong Chrome

Bấm **Đăng nhập Google và dùng Drive**, chọn tài khoản rồi đồng ý. Chrome giữ quyền này, extension không cất gì.

Dùng nhiều máy thì cài cùng bản extension, đăng nhập cùng tài khoản và điền cùng tên thư mục.

Bản tự build chỉ có cách này khi có OAuth client của extension, xem phần **Đóng gói** trong [README](../README.md).

## Cách 2: Client ID của riêng bạn

### Tạo Client ID

1. Mở [Google Cloud](https://console.cloud.google.com/projectcreate), tạo một dự án, ví dụ `zalokeep`. Các bước sau nhớ chọn đúng dự án này ở góc trên.
2. Mở trang [Google Drive API](https://console.cloud.google.com/apis/library/drive.googleapis.com), bấm **Enable**.
3. Mở [Google Auth Platform](https://console.cloud.google.com/auth/overview), bấm **Get started**. Điền tên ứng dụng và email của bạn. Phần **Audience** chọn **External**.
4. Vào [Audience](https://console.cloud.google.com/auth/audience), bấm **Publish app**, để trạng thái thành **In production**. Còn ở **Testing** thì cứ 7 ngày Google lại bắt đăng nhập lại. Extension chỉ xin quyền thường (`drive.file`) nên không phải gửi Google duyệt.
5. Trong extension, chọn **Client ID của riêng bạn**, bấm **Chép** ở bước 5 của hướng dẫn để lấy địa chỉ chuyển hướng. Địa chỉ có dạng `https://<mã extension>.chromiumapp.org/`.
6. Vào [Clients](https://console.cloud.google.com/auth/clients), bấm **Create client**, chọn loại **Web application**. Ở **Authorized redirect URIs**, bấm **Add URI** rồi dán địa chỉ vừa chép. Ô **Authorized JavaScript origins** để trống.
7. Bấm **Create**. Chép ngay **Client ID** và **Client secret**, vì Google chỉ hiện secret một lần.

### Điền vào extension

| Ô | Điền gì |
|---|---|
| Client ID | Kết thúc bằng `.apps.googleusercontent.com` |
| Client secret | Chỉ cất trong extension trên máy này, không đồng bộ đi đâu |
| Refresh token | Không bắt buộc. Để trống thì cửa sổ đăng nhập Google mở ra |
| Tên thư mục trên Drive | Mặc định `ZaloKeep` |

### Dán sẵn refresh token

Dành cho khi không mở được cửa sổ đăng nhập, hoặc bạn đã có token. Lấy token bằng [OAuth Playground](https://developers.google.com/oauthplayground) của Google:

1. Trong Client ở bước 6, thêm `https://developers.google.com/oauthplayground` vào **Authorized redirect URIs**.
2. Mở OAuth Playground, bấm biểu tượng bánh răng, đánh dấu **Use your own OAuth credentials**, điền Client ID và Client secret của bạn.
3. Ở ô nhập quyền, điền `https://www.googleapis.com/auth/drive.file`, bấm **Authorize APIs** rồi đăng nhập.
4. Bấm **Exchange authorization code for tokens**, chép **Refresh token** và dán vào extension.

Token phải lấy bằng đúng Client ID đã điền. Refresh token giống như chìa khoá vào phần Drive của extension, đừng gửi cho ai.

Quyền `drive` đầy đủ cũng dùng được, nhưng không nên: khi đó extension thấy cả Drive của bạn, và nếu đã có thư mục cùng tên thì nó lưu luôn vào thư mục đó.

### Dùng trên nhiều máy

Điền **cùng Client ID, Client secret và tên thư mục**, đăng nhập cùng tài khoản Google. Extension sẽ nhận ra thư mục đã tạo và lưu tiếp vào đó. Dùng Client ID khác thì có thể không thấy thư mục cũ.

Mỗi máy có thể có mã extension khác nhau. Khi đó thêm địa chỉ chuyển hướng của máy mới vào cùng Client ở bước 6.

## Khi có lỗi

| Thấy gì | Làm gì |
|---|---|
| "Google chưa nhận mã của bản extension này" | OAuth client của extension đang gắn với mã khác. Chỉ gặp ở bản tự build: xem phần **Đóng gói** trong [README](../README.md) |
| "Trình duyệt này không đăng nhập Google cho extension được" | Dùng Client ID của riêng bạn |
| "Chrome đang tắt đăng nhập" | Mở `chrome://settings/syncSetup`, bật mục cho phép đăng nhập vào Chrome, hoặc dùng Client ID của riêng bạn |
| Google báo `redirect_uri_mismatch` | Địa chỉ trong **Authorized redirect URIs** chưa đúng. Chép lại từ extension, có cả dấu `/` cuối. Vừa sửa xong thì đợi vài phút |
| "Dự án Google của Client ID đang dùng chưa bật Google Drive API" | Làm lại bước 2, rồi đợi vài phút |
| "Client secret không đúng" | Vào Client, tạo secret mới rồi dán lại |
| "Google không nhận refresh token này" | Token hết hạn, bị thu quyền hoặc chép thiếu. Lấy token mới, hoặc xoá ô đó để đăng nhập bằng cửa sổ Google |
| "Refresh token này không phải của Client ID đã điền" | Lấy lại token bằng đúng Client ID đó |
| "Google cần bạn đăng nhập lại" hoặc "Google không còn nhận lần đăng nhập trước" | Mở **Nơi lưu**, bấm **Đăng nhập lại**. Tin mới trong lúc đó vẫn được giữ tạm trên máy. Dùng Client ID riêng mà cứ 7 ngày bị một lần thì xem lại bước 4 |
| "Bạn vừa đăng nhập … còn thư mục backup nằm ở …" | Đăng nhập lại bằng đúng tài khoản ghi trong câu báo |
| "Bạn chưa đánh dấu ô cho phép dùng Google Drive" | Đăng nhập lại và đánh dấu ô đó ở màn hình đồng ý của Google |
| "Thư mục backup đang nằm trong thùng rác" | Khôi phục thư mục trong thùng rác của Drive |

## Còn trống bao nhiêu

Mục **Dung lượng** ghi tài khoản Google còn trống bao nhiêu, và cảnh báo khi còn dưới 1 GB. Con số này tính chung cả Gmail, Google Photos và Drive. Tài khoản cơ quan dùng chung dung lượng thì đó là số của cả tổ chức. Hết chỗ thì backup dừng và báo "Google Drive của bạn đã đầy".

## Ngừng dùng

Đặt nơi khác làm kho chính, rồi bấm **Gỡ kết nối** ở thẻ Google Drive. Muốn thu quyền hẳn, vào [Kết nối với bên thứ ba](https://myaccount.google.com/connections) của tài khoản Google rồi xoá ứng dụng. Các file trên Drive vẫn còn.
