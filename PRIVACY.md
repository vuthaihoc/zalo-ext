# Chính sách riêng tư của ZaloKeep Pro

[English version below](#privacy-policy-english)

Cập nhật: 31/12/2026. Áp dụng từ bản 0.28.0.

ZaloKeep Pro sao lưu trò chuyện từ Zalo Web vào nơi **do bạn chọn**. Extension không có máy chủ riêng, không thu thập số liệu và không gửi gì cho tác giả. ZaloKeep Pro không phải sản phẩm của Zalo.

## Extension đọc những gì

Lần mở đầu, extension nói rõ những điều này và hỏi ý kiến bạn. Bạn chưa bấm **Đồng ý và tiếp tục** thì extension không đọc gì từ Zalo.

Chỉ đọc trên trang `chat.zalo.me` mà bạn đã đăng nhập, và chỉ để sao lưu, tìm và xem lại:

- Mã tài khoản, tên hiển thị và ảnh đại diện của bạn.
- Danh sách cuộc trò chuyện: mã, tên, giờ của tin cuối, và cách bạn xếp chúng (ghim, nhãn, mục Khác). Để lấy tên, extension đọc danh bạ và danh sách nhóm trong Zalo.
- Tin nhắn trong các cuộc trò chuyện bạn để bật: nội dung, người gửi, giờ gửi, tin được trả lời, nhãn dán, link, vị trí, danh thiếp, bình chọn, lượt thích.
- Ảnh, video, tin thoại và tệp trong các cuộc trò chuyện đó.
- Ảnh đại diện của những nhóm và những người có trong các cuộc trò chuyện đó.

**Trong lúc Thư viện đang mở**, vài giây một lần extension xem cuộc nào vừa có tin mới rồi lưu ngay những cuộc đó, không đợi bạn bấm. Tắt việc theo dõi này bằng công tắc ở đầu Thư viện; đóng Thư viện thì cũng dừng.

**Trong lúc Zalo Web đang mở**, nếu bạn bật **Lưu tin mới khi đang dùng Zalo**, extension cũng xem và lưu những cuộc vừa có tin mới, chừng một đến năm phút một lần, dù Thư viện không mở. Công tắc này nằm trong Cài đặt, mục **Tự động backup**. Nó bật sẵn nếu bạn đã bật tự động backup, và tắt nếu bạn chưa bật. Đóng Zalo thì dừng.

Cuộc trò chuyện bạn ẩn bằng mã PIN trong Zalo **cũng được sao lưu** như các cuộc khác. Không muốn thì tắt cuộc đó trong mục **Chọn nhóm**.

Extension **không** đọc mật khẩu Zalo, không đọc trang web nào khác, và luôn bỏ qua:

- cuộc trò chuyện đã bật **Chặn chia sẻ**;
- tin mã hoá đầu cuối;
- tin tự xoá.

Tin bị thu hồi hoặc bị quản trị viên nhóm xoá sau khi đã sao lưu thì bản đã lưu vẫn còn, có đánh dấu là đã thu hồi, hoặc ai đã xoá.

## Dữ liệu được lưu ở đâu

**1. Nơi lưu do bạn chọn**: một thư mục trên máy, Google Drive của bạn, hoặc kho S3 của bạn. Nếu bạn thêm **bản sao thứ hai** thì extension chép cùng dữ liệu đó, trừ nhật ký, sang một nơi nữa cũng do bạn chọn. Bạn nối được nhiều nơi; extension chỉ ghi vào những nơi còn lại khi bạn bấm chép sang đó. Khi đổi nơi lưu mà để phần cũ ở lại, nơi mới có thêm một file ghi tên và địa chỉ nơi cũ, không có khoá hay mật khẩu, và chữ của tin cũ để tìm được; phần còn lại được đọc từ nơi cũ khi cần. Ở nơi lưu có toàn bộ bản sao lưu, báo cáo từng lượt chạy (có tên cuộc trò chuyện), và nhật ký để tìm lỗi. Nhật ký chỉ ghi mã cuộc trò chuyện, mã tin, số lượng, thời gian và lỗi, không ghi nội dung tin hay tên người; bạn tắt được trong Cài đặt.

Theo mặc định, ảnh được gắn thêm người gửi, giờ gửi, tên cuộc trò chuyện và đoạn chat liên quan, để tìm lại dễ hơn. Ai nhận được file ảnh đó cũng đọc được các thông tin này. Bạn tắt được trong mục **Thông tin trong ảnh**.

**2. Bộ nhớ của extension trong trình duyệt**, không đồng bộ sang máy khác:

- cài đặt, danh sách cuộc trò chuyện và kết quả lượt chạy gần nhất;
- mục lục của Thư viện, có cả chữ trong tin nhắn;
- ảnh thu nhỏ của những ảnh, video và tệp bạn đã xem trong Thư viện, gồm cả hình trang đầu của tài liệu, tối đa 200 MB;
- tin và ảnh giữ tạm khi chưa ghi được vào nơi lưu;
- địa chỉ của những nơi lưu bạn đã nối, và khoá S3 nếu bạn dùng S3, cho tới khi bạn bấm **Gỡ kết nối**;
- số file và dung lượng của từng nơi lưu trong lần đếm gần nhất;
- danh sách file đã chép giữa các nơi lưu, nếu bạn dùng bản sao thứ hai hoặc chép từ nơi này sang nơi kia; tên file có thể có tên người và tên cuộc trò chuyện;
- khoá mã hoá và mã khôi phục, nếu bạn bật mã hoá cho nơi lưu;
- địa chỉ email Google của những nơi đã nối, nếu bạn lưu lên Google Drive. Nếu bạn tự điền Client ID thì có thêm Client secret và refresh token. Đăng nhập bằng tài khoản Google trong Chrome thì Chrome giữ quyền, extension không cất.

Extension **không mã hoá thêm** những dữ liệu trong trình duyệt này, kể cả mục lục của Thư viện, ảnh thu nhỏ và khoá. Ai dùng được máy hoặc hồ sơ Chrome của bạn thì đọc được.

Khi bạn bấm **Chép chuỗi xác thực**, extension đưa địa chỉ của một nơi lưu vào bảng nhớ tạm của máy để bạn dán sang máy khác. Với Google Drive thì có thêm địa chỉ email. Với S3, và Google Drive dùng Client ID riêng, trong chuỗi có cả khoá để vào nơi đó. Extension không gửi chuỗi đi đâu; ai có chuỗi thì dùng được khoá bên trong. Mật khẩu và khoá mã hoá không nằm trong chuỗi.

**Mã hoá nơi lưu là tuỳ chọn**, bật riêng cho từng nơi, dùng được với Google Drive và kho S3. Khi bật, nội dung và tên file được mã hoá trên máy này trước khi gửi đi; nhà cung cấp kho chỉ thấy số file, dung lượng và giờ ghi. Khi tắt, ai mở được nơi lưu đó thì đọc được. Mật khẩu và mã khôi phục không được gửi cho tác giả hay bất kỳ ai. Trong kho có một bản của khoá, được khoá lại bằng mật khẩu của bạn, để bạn mở được trên máy khác.

## Dữ liệu được gửi đi đâu

Extension chỉ kết nối tới:

- **Máy chủ của Zalo**, để tải ảnh, video, tệp, nhãn dán, ảnh đại diện, ảnh trong thẻ xem trước của link và tin cũ của chính bạn, như khi bạn dùng Zalo Web.
- **Google**, nếu bạn chọn lưu lên Google Drive, kể cả chỉ để giữ bản sao thứ hai: để đăng nhập, và để ghi, đọc bản sao lưu trong Drive của chính bạn. Extension chỉ xin quyền `drive.file`, tức là chỉ thấy những thư mục và file do nó tạo ra. Mục **Dung lượng** có hỏi Google xem tài khoản còn trống bao nhiêu để hiện cho bạn xem, không lưu lại con số đó. Google xử lý dữ liệu theo chính sách của họ.
- **Máy chủ S3 bạn tự điền**, nếu bạn chọn lưu ở đó, kể cả chỉ để giữ bản sao thứ hai. Nhà cung cấp kho xử lý dữ liệu theo chính sách của họ.
- **YouTube**, chỉ khi bạn bật **Hiện ảnh và tên video YouTube** trong Thư viện, mục **Link**. Mặc định là tắt. Khi bật, mỗi video YouTube bạn cuộn tới thì extension hỏi YouTube ảnh và tên của video đó, một lần. YouTube nhận được mã video, địa chỉ mạng của bạn và mã của extension; không nhận được tài khoản Google, tin nhắn, hay ai đã gửi link. Tắt công tắc thì không hỏi nữa.

Extension không mở các link trong tin nhắn và không tải gì từ những trang đó.

Không có nơi nào khác. Tác giả không nhận được, không xem được, không bán và không chia sẻ dữ liệu của bạn. Dữ liệu không được dùng cho quảng cáo, xét tín dụng hay huấn luyện AI.

## Vì sao cần từng quyền

| Quyền | Dùng để |
|---|---|
| `chat.zalo.me` và các máy chủ của Zalo | Đọc trò chuyện, tải ảnh và tệp |
| Kết nối tới một địa chỉ khác (tuỳ chọn) | Chỉ hỏi khi bạn dùng S3, và chỉ cho đúng địa chỉ bạn điền |
| `identity` | Đăng nhập Google, chỉ khi bạn chọn lưu lên Google Drive |
| `storage`, `unlimitedStorage` | Cài đặt, mục lục, phần giữ tạm |
| `sidePanel` | Hiện extension ở bảng bên cạnh |
| `offscreen` | Chạy sao lưu ở nền, chạy Zalo Web ẩn khi tới giờ tự động mà Zalo đang đóng, và lưu tin mới khi Thư viện hoặc Zalo đang mở |
| `scripting` | Nạp lại phần đọc vào tab Zalo đang mở sau khi cài hoặc cập nhật |
| `alarms` | Tự động backup theo lịch bạn đặt, và chép sang bản sao thứ hai mỗi ngày |
| `notifications` | Báo kết quả và lỗi; không hiện nội dung tin nhắn |
| `contextMenus` | Hiện số phiên bản khi bấm chuột phải vào biểu tượng |

## Xem, tắt và xoá dữ liệu

- **Tắt** từng cuộc trò chuyện hoặc từng loại nội dung trong mục **Chọn nhóm**.
- **Tắt theo dõi** bằng công tắc ở đầu Thư viện, và công tắc **Lưu tin mới khi đang dùng Zalo** trong mục **Tự động backup**.
- **Tắt ảnh và tên video YouTube** bằng công tắc trong Thư viện, mục **Link**. Những gì đã lấy về được cất cùng ảnh thu nhỏ.
- **Xoá mục lục** và **Xoá ảnh thu nhỏ** trong mục **Dung lượng**.
- **Gỡ kết nối** trong mục **Nơi lưu** để extension quên địa chỉ, khoá S3 hoặc đăng nhập Google của nơi đó. File đã lưu ở đó vẫn còn. Khoá mã hoá vẫn được giữ trên máy này, vì có thể đó là chỗ duy nhất còn khoá.
- **Gỡ extension** thì Chrome xoá toàn bộ phần nằm trong trình duyệt, kể cả khoá S3 và đăng nhập Google.
- **Ngừng cho dùng Google Drive** ở trang [Kết nối với bên thứ ba](https://myaccount.google.com/connections) của tài khoản Google. Các file đã lưu trên Drive vẫn còn.
- **Bản sao lưu** là file của bạn. Extension không tự xoá chúng, kể cả khi bị gỡ. Nó chỉ xoá khi bạn bấm và xác nhận **Dọn máy**: ảnh, video, tin thoại và tệp cũ trong thư mục trên máy, sau khi so khớp với bản sao thứ hai. Nó không bao giờ xoá gì trên Google Drive hay S3. Muốn xoá thì bạn xoá trực tiếp ở thư mục, Google Drive hoặc kho S3. Nếu bạn bật mã hoá, gỡ extension cũng xoá khoá trên máy này, nên hãy giữ mật khẩu hoặc mã khôi phục trước khi gỡ.

Bản sao lưu có cả tin nhắn của người khác. Hãy giữ nơi lưu ở chế độ riêng tư và tôn trọng họ khi dùng.

## Cam kết về dữ liệu người dùng

Việc dùng thông tin nhận từ các API của Google tuân theo [Chính sách dữ liệu người dùng của Chrome Web Store](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) và [Chính sách dữ liệu người dùng của các dịch vụ API của Google](https://developers.google.com/terms/api-services-user-data-policy), gồm cả yêu cầu về Sử dụng giới hạn (Limited Use).

## Thay đổi và liên hệ

Trước khi thêm nơi lưu mới hoặc đổi cách dùng dữ liệu, chính sách sẽ được cập nhật tại đây. Mọi thay đổi xem được trong [lịch sử của file này](https://github.com/vuthaihoc/zalo-ext/commits/main/PRIVACY.md).

Câu hỏi hoặc báo lỗi: [GitHub Issues](https://github.com/vuthaihoc/zalo-ext/issues). Trang đó công khai, nên đừng gửi tin nhắn, ảnh chụp trò chuyện, khoá S3 hay thông tin đăng nhập Google vào đó.

---

# Privacy policy (English)

Last updated: 31 December 2026. Applies from version 0.28.0.

ZaloKeep Pro backs up your Zalo Web chats to a place **you choose**. The extension has no server of its own, collects no analytics, and sends nothing to its author. ZaloKeep Pro is not a Zalo product.

## What the extension reads

The first time you open it, the extension explains all this and asks for your consent. It reads nothing from Zalo until you click **Đồng ý và tiếp tục** (Agree and continue).

It reads only the `chat.zalo.me` page you are signed in to, and only to back up, search and show your chats:

- Your account ID, display name and profile picture.
- Your conversation list: IDs, names, time of the last message, and how you organise them (pins, labels, the "Other" tab). To get names, it reads your Zalo contacts and group list.
- Messages in the conversations you leave switched on: content, sender, time, quoted message, links, locations, contact cards, polls and reactions.
- Photos, videos, voice messages and files in those conversations.
- Profile pictures of the groups and people in those conversations.

**While the Library is open**, the extension checks every few seconds which conversations have new messages and saves those right away, without waiting for you to click. You can turn this tracking off with the switch at the top of the Library; closing the Library also stops it.

**While Zalo Web is open**, if **Lưu tin mới khi đang dùng Zalo** (Save new messages while using Zalo) is on, the extension also checks for and saves conversations with new messages, about every one to five minutes, even when the Library is closed. The switch is in Settings, under **Tự động backup** (Automatic backup). It is on by default if you have turned on automatic backup, and off if you have not. Closing Zalo stops it.

Conversations you hide with a PIN in Zalo **are backed up too**, like any other. To exclude one, switch it off under **Chọn nhóm** (Choose conversations).

The extension does **not** read your Zalo password or any other website, and it always skips:

- conversations with Zalo's sharing protection (**Chặn chia sẻ**) turned on;
- end-to-end encrypted messages;
- self-destructing messages.

If a message is recalled, or deleted by a group admin, after it was backed up, the saved copy stays and is marked as recalled, or with who deleted it.

## Where data is stored

**1. The place you choose**: a folder on your computer, your own Google Drive, or your own S3 storage. If you add a **second copy**, the extension copies the same data, except the log, to one more place that you also choose. You can connect several places; the extension writes to the others only when you tell it to copy there. If you change the storage location and leave the older part where it is, the new location also gets a file with the name and address of the old one, without any key or password, and the text of older messages so they can be searched; everything else is read from the old location when needed. The storage location holds the whole backup, a report of each run (which includes conversation names), and a troubleshooting log. The log holds only conversation IDs, message IDs, counts, times and errors, not message content or people's names. You can turn it off in Settings.

By default, photos are tagged with the sender, time, conversation name and related chat text, so they are easier to find later. Anyone who receives such a photo file can read those details. You can turn this off under **Thông tin trong ảnh** (Photo details).

**2. The extension's own storage in your browser**, which is not synced to other devices:

- settings, the conversation list and the result of the latest run;
- the Library index, which includes message text;
- small previews of the photos, videos and files you have viewed in the Library, including pictures of the first page of documents, up to 200 MB;
- messages and photos held temporarily while your chosen place cannot be written to;
- the addresses of the places you connected, and your S3 keys if you use S3, until you click **Gỡ kết nối** (Remove connection);
- the number of files and total size of each place when last counted;
- a list of the files already copied between your storage places, if you use a second copy or copy from one place to another; file names can include names of people and conversations;
- the encryption key and recovery code, if you turn on encryption for a storage location;
- the email address of the Google account for each connected place, if you store backups on Google Drive. If you enter your own client ID, the client secret and refresh token are kept too. If you sign in with the Google account in Chrome, Chrome holds the access and the extension does not store it.

The extension adds **no extra encryption** to the data it keeps in this browser, including the Library index, the previews and the key. Anyone who can use your computer or your Chrome profile can read it.

When you click **Chép chuỗi xác thực** (Copy connection string), the extension puts the address of one storage place on your clipboard so you can paste it on another computer. For Google Drive it also includes the email address. For S3, and for Google Drive with your own client ID, the string also contains the keys to that place. The extension does not send the string anywhere; anyone who has it can use the keys inside. Encryption passwords and keys are never in the string.

**Encrypting the storage location is optional** and set separately for each place; it works with Google Drive and S3. When it is on, file contents and names are encrypted on this computer before they are sent; the storage provider sees only the number, size and time of files. When it is off, anyone who can open that location can read the backup. Your password and recovery code are never sent to the author or anyone else. The storage location holds a copy of the key, locked with your password, so that you can open the backup on another computer.

## Where data is sent

The extension connects only to:

- **Zalo's servers**, to download your own photos, videos, files, stickers, profile pictures, link preview pictures and older messages, as Zalo Web does.
- **Google**, if you choose to store backups on Google Drive, including only for the second copy: to sign you in, and to write and read the backup in your own Drive. The extension requests only the `drive.file` scope, so it can see only the folders and files it creates. The **Dung lượng** (Storage) page asks Google how much space your account has left in order to show it to you, and does not store that figure. Google handles that data under its own policy.
- **The S3 server you enter**, if you choose to store backups there, including only for the second copy. Your storage provider handles that data under its own policy.
- **YouTube**, only if you turn on **Hiện ảnh và tên video YouTube** (Show YouTube pictures and titles) in the Library, under **Link**. It is off by default. When it is on, the extension asks YouTube once for the picture and title of each YouTube video you scroll to. YouTube receives the video ID, your network address and the extension's ID; it does not receive your Google account, your messages, or who sent the link. Turning the switch off stops this.

The extension never opens the links in your messages and downloads nothing from those sites.

Nowhere else. The author does not receive, see, sell or share your data. It is not used for advertising, creditworthiness or AI training.

## Why each permission is needed

| Permission | Used for |
|---|---|
| `chat.zalo.me` and Zalo's servers | Reading chats, downloading photos and files |
| Access to another address (optional) | Requested only if you use S3, and only for the address you enter |
| `identity` | Signing in to Google, only if you choose to store backups on Google Drive |
| `storage`, `unlimitedStorage` | Settings, index, temporarily held data |
| `sidePanel` | Showing the extension in the side panel |
| `offscreen` | Running backups in the background, running Zalo Web hidden when a scheduled backup is due and Zalo is closed, and saving new messages while the Library or Zalo is open |
| `scripting` | Reloading the reader into an open Zalo tab after an install or update |
| `alarms` | Automatic backups on the schedule you set, and the daily copy to the second copy |
| `notifications` | Reporting results and errors; never shows message content |
| `contextMenus` | Showing the version number when you right-click the icon |

## Viewing, stopping and deleting

- **Switch off** single conversations or content types under **Chọn nhóm**.
- **Turn off tracking** with the switch at the top of the Library, and **Lưu tin mới khi đang dùng Zalo** under **Tự động backup**.
- **Turn off YouTube pictures and titles** with the switch in the Library, under **Link**. What was already fetched is kept with the previews.
- **Delete the index** under **Dung lượng** (Storage).
- **Remove a connection** under **Nơi lưu** (Storage places) to make the extension forget that place's address, S3 keys or Google sign-in. Files saved there stay. The encryption key is kept on this computer, because it may be the only copy left.
- **Uninstalling** makes Chrome delete everything the extension kept in the browser, including S3 keys and Google sign-in details.
- **Stop Google Drive access** on the [third-party connections](https://myaccount.google.com/connections) page of your Google Account. Files already saved on Drive stay there.
- **Backups** are your files. The extension does not delete them on its own, even when it is uninstalled. It deletes only when you choose and confirm **Dọn máy** (Clean up this computer): old photos, videos, voice messages and files in the folder on your computer, after checking them against the second copy. It never deletes anything on Google Drive or S3. To delete backups, do it yourself in the folder, Google Drive or S3 storage. If you turned on encryption, uninstalling also removes the key from this computer, so keep your password or recovery code before you uninstall.

Backups contain other people's messages. Keep them private and treat those people with respect.

## User data commitment

The use of information received from Google APIs will adhere to the [Chrome Web Store User Data Policy](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) and the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements.

## Changes and contact

This policy will be updated here before a new storage option is added or the use of data changes. All changes are visible in [this file's history](https://github.com/vuthaihoc/zalo-ext/commits/main/PRIVACY.md).

Questions or problems: [GitHub Issues](https://github.com/vuthaihoc/zalo-ext/issues). That page is public, so please do not post messages, chat screenshots, S3 keys or Google sign-in details there.
