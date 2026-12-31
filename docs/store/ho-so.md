# Hồ sơ đăng Chrome Web Store

Nội dung để chép vào từng ô trong [Developer Dashboard](https://chrome.google.com/webstore/devconsole). Phần giải trình viết bằng tiếng Anh vì chỉ người duyệt đọc. Thêm hay bớt quyền trong `public/manifest.json` thì sửa cả ở đây và trong [PRIVACY.md](../../PRIVACY.md).

## 1. Package

File: `release/zalokeep-pro-<phiên bản>.zip`, tạo bằng `npm run pack`. Tên và câu mô tả ngắn lấy từ manifest, không sửa được ở trang này.

## 2. Store listing

**Description**

```text
ZaloKeep Pro sao lưu tin nhắn, ảnh, video và tệp từ Zalo Web vào một thư mục trên máy, Google Drive hoặc kho S3 của bạn. Sau đó bạn tìm và đọc lại từ chính kho đó.

SAO LƯU
• Backup hôm nay: một nút để lưu tin trong ngày.
• Tự động backup: mỗi ngày một lần, hoặc cách nhau từ 30 phút đến 12 giờ. Lỡ giờ thì chạy bù khi bạn mở lại Chrome.
• Lưu tin mới khi đang dùng Zalo: cứ vài phút một lần, để kịp giữ nhiều tin trước khi bị thu hồi. Tắt được.
• Backup tất cả: lùi dần về tin cũ nhất còn lấy được. Dừng lúc nào cũng được, lần sau chạy tiếp.
• Chọn từng cuộc trò chuyện, và chọn riêng tin nhắn, ảnh, video, thoại hay tệp.

TÌM VÀ XEM LẠI
• Tìm trong tin nhắn, ảnh, tệp và link, không cần gõ dấu.
• Lọc theo cuộc trò chuyện, người gửi, thời gian và lượt thích.
• Xem trước ảnh, video, link và trang đầu của PDF, Word, Excel, PowerPoint ngay trong danh sách.
• Đọc theo dòng thời gian hoặc chọn ngày trên lịch.
• Mở Thư viện cạnh Zalo thì tin mới tự được lưu và hiện ra sau vài giây. Tắt được.
• Xem tiếp tin cũ từ bản sao lưu ngay trong khung chat.

NHIỀU NƠI LƯU, CÓ BẢN SAO
• Nối cùng lúc thư mục trên máy, Google Drive và kho S3. Chọn nơi nào là kho chính, nơi nào là bản sao.
• Bản sao tự nhận phần mới mỗi ngày. Kho chính lỡ mất tin thì bản sao vẫn giữ.
• Mã hoá riêng cho từng nơi trên Google Drive hoặc S3 bằng mật khẩu của bạn. Mở lại bằng extension, hoặc bằng công cụ rclone.
• Đổi kho chính mà không phải chép kho cũ: tin cũ để nguyên ở bản sao, Thư viện vẫn đọc và tìm được.
• Dọn máy: ảnh và tệp cũ đã có ở bản sao thì xoá bớt được khỏi máy, sau khi bạn xem lại và đồng ý.
• Xem mỗi nơi đang giữ bao nhiêu, và Google Drive còn trống bao nhiêu.

DỮ LIỆU THUỘC VỀ BẠN
• Không có máy chủ trung gian, không thu thập số liệu, không gửi gì cho tác giả.
• Không mở link trong tin nhắn. Ảnh và tên video YouTube là tuỳ chọn, mặc định tắt; bật lên thì extension mới hỏi YouTube.
• Tin nhắn lưu thành file JSON và Markdown theo ngày, ảnh và tệp giữ nguyên dạng file, mở được mà không cần extension nếu bạn không bật mã hoá.
• Luôn bỏ qua cuộc trò chuyện bật Chặn chia sẻ, tin mã hoá đầu cuối và tin tự xoá.

CẦN BIẾT TRƯỚC KHI CÀI
• Extension đọc nội dung các cuộc trò chuyện bạn để bật, gồm tên và ảnh đại diện của người gửi, tin nhắn, ảnh và tệp, chỉ để sao lưu và cho bạn tìm lại.
• Cuộc trò chuyện ẩn bằng mã PIN cũng được sao lưu. Không muốn thì tắt cuộc đó trong mục Chọn nhóm.
• Tin cũ của nhóm lấy lại được từ máy chủ. Chat cá nhân chỉ lưu được phần đang có trên máy, nên hãy đồng bộ tin nhắn từ điện thoại trước.
• Bản sao lưu chỉ được mã hoá khi bạn bật. Quên cả mật khẩu lẫn mã khôi phục thì không ai mở lại được.
• Chrome phải đang mở thì tự động backup mới chạy. Cần Chrome 122 trở lên trên máy tính.

ZaloKeep Pro là dự án độc lập, không phải sản phẩm của Zalo hay VNG. Mã nguồn công khai trên GitHub.
```

| Ô | Điền |
|---|---|
| Category | Tools (Công cụ) |
| Language | Vietnamese (Tiếng Việt) |
| Store icon | `public/icons/icon-128.png` |
| Screenshots | `1-doc-lai.png` đến `5-noi-luu.png` trong thư mục này, theo đúng thứ tự |
| Small promo tile | `gioi-thieu-440x280.png` |
| Marquee promo tile, YouTube video | Để trống |
| Official URL | None |
| Homepage URL | `https://vuthaihoc.github.io/zalo-ext/` |
| Support URL | `https://github.com/vuthaihoc/zalo-ext/issues` |
| Mature content | No |

## 3. Privacy

**Single purpose description**

```text
ZaloKeep Pro has one purpose: to back up the user's own Zalo Web (chat.zalo.me) conversations to storage locations the user chooses, and to let the user search and read that backup. A storage location is a folder on the user's computer, the user's own Google Drive, or the user's own S3-compatible bucket. The extension has no server of its own.
```

**Permission justification**

`sidePanel`

```text
The extension's main interface is a side panel, opened by clicking the toolbar icon. It shows backup controls, the list of conversations to include, and search over the saved backup.
```

`storage`

```text
Stores the user's settings on this device: the name of the chosen storage location, backup schedule, which conversations and content types to include, and the results of the last backup and the last copy to the second location.
```

`unlimitedStorage`

```text
The search index of the user's backup and any messages or photos waiting to be written (for example when the folder or bucket is temporarily unavailable) are kept in the browser, along with a list of files already copied between the user's storage locations and small previews (up to 200 MB) of photos, videos and document first pages the user has viewed. With years of chat history and photos this can exceed the default quota, and losing it would mean losing messages.
```

`offscreen`

```text
A backup can take from minutes to hours. The offscreen document downloads photos and files as blobs and writes them to the user's folder or bucket, which the service worker cannot do reliably because it is stopped when idle. It also copies the backup between the storage locations the user has connected. When a backup scheduled by the user is due and Zalo Web is not open, the document loads chat.zalo.me in a frame, using the user's existing sign-in, and removes it when that backup ends. It also saves new messages while the user has the Library page open, or has Zalo Web open with "Lưu tin mới khi đang dùng Zalo" (save new messages while using Zalo) switched on; it is closed when those pages are closed or the option is switched off.
```

`scripting`

```text
After the extension is installed or updated, Zalo tabs that are already open do not have the content scripts yet. The extension uses scripting to load its own packaged files (reader.js and bridge.js) into those chat.zalo.me tabs so the user does not have to reload them. No remote or generated code is injected.
```

`alarms`

```text
Runs the automatic backup on the schedule the user sets: once a day at a chosen time, or every 30 minutes to 12 hours. If the user adds a second copy of the backup, it also runs the daily copy to that location and retries it after a failure.
```

`notifications`

```text
Tells the user when a backup needs attention or has finished, for example when Zalo is signed out or the storage folder can no longer be written to. Notifications never contain message content.
```

`contextMenus`

```text
Adds one item to the right-click menu of the toolbar icon that shows the installed version number, which users need when reporting a problem.
```

`identity`

```text
Used only if the user connects Google Drive as a storage location. Clicking the sign-in button opens Google's sign-in, and the extension requests a single scope, drive.file, which gives access only to the files and folders the extension itself creates. Users can instead enter their own OAuth client; the extension then opens Google's sign-in with that client.
```

**Host permission justification**

```text
chat.zalo.me (*.zalo.me): reads the signed-in user's own conversations so they can be backed up. Content scripts run only on chat.zalo.me.

*.zdn.vn, *.zadn.vn, *.dlfl.vn, *.dlfl.me, *.dlmd.me, *.zaloapp.com: Zalo's file servers. The photos, videos, voice messages and files in those conversations are downloaded from here.

Optional https://*/* and http://*/*: never requested at install. S3-compatible storage can be at any address (AWS, Cloudflare R2, a self-hosted MinIO server), so it cannot be listed in advance. Only when the user connects S3 and enters their server address does the extension request access, and only to that single address.
```

**Remote code:** chọn *No, I am not using remote code*.

**Data usage**, đánh dấu những loại này:

| Loại | Đánh dấu | Vì sao |
|---|---|---|
| Personally identifiable information | Có | Tên, mã tài khoản, ảnh đại diện, danh thiếp trong tin nhắn; email Google nếu dùng Google Drive |
| Health information | Không | |
| Financial and payment information | Không | |
| Authentication information | Có | Khoá S3, Client secret và refresh token Google do người dùng nhập, chỉ lưu trên máy. Khoá mã hoá và mã khôi phục do extension tạo khi người dùng bật mã hoá; nơi lưu của họ chỉ có một bản khoá đã khoá lại bằng mật khẩu |
| Personal communications | Có | Tin nhắn |
| Location | Có | Tin chia sẻ vị trí nằm trong bản sao lưu |
| Web history | Không | |
| User activity | Không | |
| Website content | Có | Ảnh, video, tệp và link trong trò chuyện |

Dữ liệu chỉ nằm trên máy người dùng cũng phải khai, theo [câu hỏi số 3 của Google](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq). Đánh dấu cả ba cam kết ở dưới: không bán dữ liệu, không dùng ngoài mục đích chính, không dùng để xét tín dụng.

**Privacy policy URL:** `https://vuthaihoc.github.io/zalo-ext/privacy/`

## 4. Distribution

| Ô | Điền |
|---|---|
| Payments | Free of charge |
| Visibility | Public |
| Regions | All regions |

## 5. Test instructions

Ô tài khoản và mật khẩu để trống. Phần hướng dẫn thêm:

```text
Needs a Zalo account, tied to a phone number, so we cannot share a login.
1. Click the toolbar icon. Read the data disclosure and click "Đồng ý và tiếp tục" (agree). Nothing is read before this.
2. Click "Chọn nơi lưu" (choose storage), then "Chọn thư mục", and pick an empty folder.
3. Open chat.zalo.me and sign in.
4. In the panel, click "Backup hôm nay" (back up today).
5. Open "Thư viện" (library) to search and read the backup.
Optional, off by default: in "Thư viện" > "Link", the switch "Hiện ảnh và tên video YouTube" requests the public thumbnail and title of YouTube links the user scrolls to, from i.ytimg.com and www.youtube.com/oembed, without cookies. Links in messages are never opened.
Source code: https://github.com/vuthaihoc/zalo-ext
```

## 6. Mỗi lần đưa bản mới lên

1. Tăng phiên bản trong `package.json` và `public/manifest.json`, chạy `npm run pack`, xem dòng cuối có ghi "đăng nhập bằng một nút" không.
2. Đẩy mã lên GitHub trước, để trang chính sách riêng tư đã là bản mới lúc Google duyệt.
3. **Package** → Upload new package, chọn file zip.
4. **Store listing**: chép lại Description, thay ảnh nếu file trong thư mục này đã đổi.
5. **Privacy**: chép lại những ô đã đổi. `git log -p docs/store/ho-so.md` cho biết đổi gì từ lần trước.
6. Submit for review. Đang chờ duyệt thì người dùng vẫn dùng bản cũ.
