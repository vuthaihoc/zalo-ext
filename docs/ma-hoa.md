# Mã hoá nơi lưu: thiết kế

> Bản thiết kế ngày 24/12/2026. Giai đoạn A và B đã có mã và test: bật được cho S3 và Google Drive. Hướng dẫn cho người dùng ở [dung-ma-hoa.md](dung-ma-hoa.md). Phần còn lại xem [mục 14](#14-các-giai-đoạn-và-test). Màn hình ở mục 12 là của 0.17.0 đến 0.20.0; từ 0.21.0 thì theo [ket-noi.md](ket-noi.md). Mọi mã, tên và khoá trong tài liệu là ví dụ bịa.

## 1. Tóm tắt

**Khuyến nghị**

1. Mã hoá trên máy trước khi ghi, **bật riêng cho từng nơi lưu**. Kho chính và bản sao mỗi bên một công tắc.
2. Dùng **đúng định dạng của `rclone crypt`**, không tự đặt ra định dạng mới. Nếu một ngày extension không còn, bạn vẫn mở được kho bằng `rclone`, một công cụ mã nguồn mở phổ biến. Đã viết mã thử: file ghi ra thì `rclone` đọc đúng, và ngược lại.
3. Đặt thành **một lớp bọc quanh `ListedStore`**. Engine, Thư viện và khung xem trong Zalo không phải biết gì. Đã cho `move.ts` hiện tại chạy qua lớp bọc thử: chép đi, chép tiếp, chép ngược đều đúng mà **không sửa `move.ts`**.
4. Khoá là một **mã khôi phục 28 ký tự** do máy tạo. Mật khẩu của người dùng chỉ để mở mã đó, nên đổi mật khẩu không phải mã hoá lại kho.
5. **Làm mã hoá trước khi phát hành bản sao.** Kho không có hàm xoá, nên bản sao đã lỡ đưa lên S3 ở dạng thường thì extension không gỡ xuống được.

**Đổi lại mất gì**

- Không mở được ảnh và Markdown ngay trên Drive, điện thoại hay ổ đĩa. Không tìm được trong Drive, và phần mềm ảnh không đọc được EXIF.
- **Mất cả máy, mật khẩu lẫn mã khôi phục là mất hẳn bản mã hoá.** Tác giả cũng không cứu được.
- Chậm hơn một chút: khoảng 2 giây xử lý cho mỗi 100 MB.
- Thêm một thư viện mật mã viết bằng JavaScript (16 KB sau khi nén), vì WebCrypto không có thuật toán mà rclone dùng.

**Các quyết định** (đầy đủ ở [mục 15](#15-cần-bạn-chốt))

- **Đã chốt 24/12/2026: dùng định dạng `rclone crypt`.** Extension tự mã hoá và giải mã trong Chrome; không ai phải cài `rclone` để dùng hằng ngày.
- **Đã chốt 24/12/2026: người dùng có cả mật khẩu và mã khôi phục.**
- **Đã chốt 24/12/2026: giao diện ở [mục 12](#12-giao-diện).** Bản sao thì ô mã hoá tích sẵn, kho chính thì để người dùng tự tích.

Các câu nhỏ còn lại đều có đề xuất, không câu nào chặn việc bắt đầu làm.

---

## 2. Chống ai, không chống ai

| Ai | Mã hoá có chống được không |
|---|---|
| Nhà cung cấp S3, Google, hoặc người vào được tài khoản Google của bạn | **Có.** Họ chỉ thấy tên vô nghĩa và nội dung không đọc được |
| Khoá S3 bị lộ, loại chỉ đọc | **Có** |
| Bucket hoặc thư mục Drive lỡ để công khai | **Có** |
| Khoá S3 bị lộ, loại ghi được | **Một phần.** Không đọc được. Sửa, tráo hay cắt bớt file thì extension phát hiện. Nhưng họ vẫn ghi đè để **phá** được, nên cần bật versioning |
| Kẻ đưa lại một bản cũ của chính file đó | **Không.** Bản cũ vẫn là bản thật, chỉ là cũ |
| Người ngồi ở máy đã mở khoá, hoặc phần mềm độc hại trên máy | **Không.** Khoá và mục lục nằm ngay trên máy |
| Mất máy, mất ổ cứng | **Không**, trừ khi ổ đĩa được BitLocker, FileVault hoặc LUKS mã hoá |
| Zalo, người cùng cuộc trò chuyện | Không liên quan |

Chính Chrome cũng nói rõ là [không chống được người đã vào được tài khoản máy của bạn](https://chromium.googlesource.com/chromium/src/+/main/docs/security/faq.md#TOC-Why-aren-t-physically-local-attacks-in-Chrome-s-threat-model-), và khuyên mã hoá cả ổ đĩa.

**Vẫn lộ dù đã mã hoá**

- Số file, và cỡ của từng file (chính xác tới từng byte).
- Giờ ghi từng file, tức là biết lúc nào bạn backup và ngày nào có nhiều tin.
- Hình dạng cây thư mục: có bao nhiêu cuộc trò chuyện, mỗi cuộc bao nhiêu ngày.
- Hai mục trùng tên ở hai thư mục cho ra cùng một tên mã hoá. Ví dụ, thấy được hai cuộc cùng có file của một ngày, dù không biết là ngày nào.
- File `_khochat-khoa.json` ở gốc cho biết đây là kho ZaloKeep Pro có mã hoá.

Che nốt những thứ này phải độn file hoặc gộp file, vừa tốn chỗ vừa mất khả năng dùng `rclone`. Không làm.

### Mã hoá thư mục trên máy: thường không đáng

Khoá, mục lục Thư viện và phần giữ tạm đều nằm trong hồ sơ Chrome ở cùng máy. Vì vậy mã hoá thư mục trên **ổ trong máy** gần như không chống thêm được ai, mà lại mất khả năng mở ảnh trực tiếp. Mã hoá cả ổ đĩa mới đúng việc.

Mã hoá thư mục đáng làm khi thư mục đó nằm trên **ổ cứng rời, NAS, hoặc được Dropbox, Google Drive, Syncthing đồng bộ** đi nơi khác. Tình huống "mã hoá cả hai" vẫn được hỗ trợ, nhưng giao diện nên nói rõ điều này.

---

## 3. Chọn định dạng

| | **rclone crypt** (đã chốt) | Tự làm bằng WebCrypto | Cryptomator | age |
|---|---|---|---|---|
| Nội dung | XSalsa20-Poly1305, khối 64 KB | AES-256-GCM | AES-256-GCM, khối 32 KB | ChaCha20-Poly1305 |
| Tên file | Mã hoá, tra ngược được | Tự thiết kế | Mã hoá, gắn với thư mục cha | **Không mã hoá tên** |
| Mở không cần extension | `rclone`, một lệnh cho cả kho; có trên Windows, macOS, Linux | **Chỉ công cụ của ta** | App máy tính và điện thoại, dễ dùng nhất | `age`, từng file một |
| Chống tráo file | Không có sẵn; ta thêm được (mục 5) | Có, tự làm | Có, trong nội bộ file và thư mục | Không |
| Chạy bằng WebCrypto | Không, cần thư viện | Có | Một phần | Không, cần thư viện |
| Hợp với cách xếp file của ta | Mỗi file một file, cây giữ nguyên | Tuỳ ta | Mỗi thư mục cần thêm file mã thư mục, cây bị đảo | Phải tự lo phần tên |
| Cỡ việc | M | M, cộng thêm công cụ giải mã bắt buộc | L | M |

**Vì sao chọn rclone crypt**

- Đây là bản backup để dành nhiều năm. Extension có thể bị gỡ khỏi Web Store, Zalo có thể đổi, dự án có thể dừng. Định dạng phải sống lâu hơn extension.
- Không tự chế mật mã. Định dạng này [có tài liệu đầy đủ](https://rclone.org/crypt/), mã nguồn mở và nhiều người dùng.
- Kiểm chứng được bằng chương trình của người khác: CI cho `rclone` thật đọc kho do ta ghi. Tự làm định dạng thì không có gì để so.
- Người biết dùng `rclone` còn gắn kho thành một ổ đĩa bằng `rclone mount`.

**Vì sao không chọn những cái kia**

- **WebCrypto tự làm** nhanh hơn từ 7 lần trở lên và không cần thư viện, nhưng chỉ công cụ của ta mở được. Tốc độ không phải chỗ nghẽn (xem bảng đo), còn việc bị khoá vào một công cụ thì không sửa được về sau.
- **Cryptomator** hợp với người không rành máy tính và xem được trên điện thoại. Đổi lại, [mỗi thư mục có một file mã riêng](https://docs.cryptomator.org/security/vault/) phải đọc trước: mở Thư viện trên S3 tốn thêm một lần gọi cho mỗi cuộc trò chuyện và mỗi năm, và hai máy cùng tạo một thư mục thì dễ hỏng. Việc lớn hơn hẳn.
- **age** chỉ mã hoá [nội dung file](https://c2sp.org/age). Tên người và tên nhóm nằm trong tên file, nên vẫn phải tự làm phần khó nhất.

### Thư viện cần thêm

[WebCrypto](https://www.w3.org/TR/webcrypto/) không có XSalsa20-Poly1305 và scrypt. Bản nháp [Modern Algorithms](https://wicg.github.io/webcrypto-modern-algos/) thêm ChaCha20-Poly1305 và Argon2 nhưng cũng không có hai thuật toán này.

- Dùng [`@noble/ciphers`](https://github.com/paulmillr/noble-ciphers) và [`@noble/hashes`](https://github.com/paulmillr/noble-hashes): JavaScript thuần, giấy phép MIT, không kéo theo gói nào khác. Cure53 đã kiểm định bản 1.0.0 của cả hai (2024 và 2022); bản hiện nay là 2.5, **mới hơn bản được kiểm định**. Vì vậy khoá cứng phiên bản và dùng test đối chiếu với `rclone`.
- Phần mã hoá tên (EME) không có trong thư viện nào ở trên, phải tự viết khoảng 40 dòng theo đúng bản của rclone.
- Tổng cộng thêm 43 KB sau khi thu gọn, 16 KB sau khi nén.

**Ảnh hưởng tới duyệt Web Store: thấp.** Thư viện được đóng thẳng vào gói nên không phải [mã từ xa](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements). [Thu gọn mã được phép, làm rối mã thì không](https://developer.chrome.com/docs/webstore/program-policies/code-readability). Không dùng WASM: nó [bị tắt theo mặc định](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy), muốn dùng phải nới `wasm-unsafe-eval` trong manifest, mà ở đây không cần. Không xin thêm quyền nào.

### Số đo

Đo bằng mã thử trong Chrome 157 (headless) trên Linux, Core i7-1280P, lúc máy đang chạy nhiều việc khác. Mỗi số là trung vị của 3 đến 200 lần.

| Việc | Định dạng rclone (JavaScript) | AES-GCM (WebCrypto, khối 64 KB) |
|---|---|---|
| File ngày 20 KB | 0,7 ms mã hoá, 1 ms giải mã | 0,1 ms |
| Ảnh 3 MB | 80 ms mã hoá, 60 ms giải mã | 7 ms |
| Video 100 MB | **2,0 giây** mã hoá, 1,9 giây giải mã | 0,27 giây |
| Tốc độ với file lớn | 51 đến 54 MB/giây | 376 MB/giây |
| 5.000 tên ảnh | 0,3 giây mỗi chiều | – |
| Mở khoá từ mật khẩu (scrypt 2^17) | 1,3 giây, chỉ khi nhập mật khẩu | – |
| Từ mã khôi phục ra khoá (scrypt 2^14) | 0,27 giây, một lần rồi nhớ | – |

Đường tải lên 100 Mbit/giây chỉ đưa được khoảng 12 MB/giây, nên phần mã hoá không phải chỗ chậm. Cần tránh là chiếm máy 2 giây liền: xử lý từng đoạn 1 MB rồi nhường, để nút Dừng và tiến độ vẫn chạy.

---

## 4. Khoá

### Hai thứ người dùng thấy

| | Mã khôi phục | Mật khẩu |
|---|---|---|
| Ai tạo | Máy, ngẫu nhiên | Người dùng đặt |
| Trông ra sao | `K7MF-2Q9X-T4WB-8N3H-RC6V-J5YP-DG3J` | Tuỳ ý, ít nhất 12 ký tự |
| Là gì | **Chính là khoá của kho**, và cũng là mật khẩu điền vào `rclone` | Chỉ để mở mã khôi phục khi sang máy khác |
| Đổi được không | Không. Muốn đổi thì chép sang kho mới | Đổi lúc nào cũng được, xong ngay |
| Khi nào cần | Quên mật khẩu, hoặc không còn extension | Dùng trên máy thứ hai |

Mã khôi phục gồm 26 ký tự ngẫu nhiên (130 bit) và 2 ký tự kiểm tra để bắt lỗi gõ sai. Bảng chữ là base32 kiểu Crockford, không có I, L, O, U cho khỏi nhầm. Gõ chữ thường, thừa thiếu gạch nối đều nhận.

### Bên trong

```
mật khẩu ──scrypt──► khoá bọc ──AES-256-GCM──► mã khôi phục   (nằm trong _khochat-khoa.json)
                                                    │
                             scrypt như của rclone ─┤
                                                    ├─► khoá nội dung   32 byte
                                                    ├─► khoá tên        32 byte
                                                    ├─► tweak tên       16 byte
                                                    ├─► khoá gắn đường dẫn   32 byte
                                                    └─► id của khoá      8 byte
```

rclone chỉ lấy 80 byte đầu mà scrypt sinh ra. Hai phần cuối lấy từ các byte sau đó (96 đến 136), nên độc lập với khoá của rclone mà không làm ba khoá đầu đổi.

File khoá nằm ở **gốc của kho**, dạng JSON đọc được, cạnh `_khochat.json`:

```json
{
  "schema": "khochat/key@1",
  "id": "5f0c1a9be2d47733",
  "format": "rclone-crypt",
  "nameEncoding": "base64",
  "maxName": 175,
  "kdf": { "name": "scrypt", "N": 131072, "r": 8, "p": 1, "salt": "…" },
  "sealed": "…"
}
```

- `id` suy ra từ khoá, để biết máy này đang cầm đúng khoá hay không. Không lộ gì về khoá.
- Tham số scrypt theo mức [OWASP khuyên](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) khi không có Argon2id (N = 2^17, r = 8, p = 1).
- Kho có thể do người khác ghi được, nên các số trong file này được kiểm tra trước khi dùng: `N` quá lớn sẽ làm treo máy. Phần không mã hoá của file cũng được AES-GCM xác thực, sửa là mật khẩu không mở được nữa.
- Mật khẩu được chuẩn hoá Unicode (NFC) trước khi dùng, để gõ tiếng Việt có dấu trên máy khác vẫn khớp.
- Mỗi máy giữ thêm một bản của file này. File trong kho bị mất thì ghi lại được.

**Điểm yếu phải biết:** ai lấy được file khoá thì dò mật khẩu thoải mái ở máy họ. Vì vậy mật khẩu phải từ 12 ký tự, chặn những mật khẩu quá phổ biến, và có nút **Tạo giúp tôi**. Mã khôi phục 130 bit thì không dò được.

### Trả lời từng câu hỏi

**Một mật khẩu cho mọi kho hay mỗi kho một cái?** Một mật khẩu và một mã khôi phục cho cả kho chính và bản sao. Hai kho chứa cùng nội dung, nên tách khoá không an toàn hơn mà người dùng phải giữ gấp đôi. Bật mã hoá cho kho thứ hai thì tự dùng khoá đang có. Mỗi kho vẫn có file khoá riêng nên đứng một mình được, và nối vào một kho cũ có khoá khác vẫn được.

**Đổi mật khẩu?** Mã khôi phục giữ nguyên, tờ giấy đã cất vẫn dùng được, và màn hình đổi mật khẩu phải nói rõ điều này. Chỉ ghi lại `_khochat-khoa.json` ở mỗi kho. Kho nào lúc đó không tới được thì ghi bù sau, và giao diện báo kho đó còn dùng mật khẩu cũ. Nói thẳng: đổi mật khẩu **không cứu được** nếu kẻ khác đã có file khoá cũ và biết mật khẩu cũ; bucket bật versioning thì file khoá cũ vẫn còn trong đó. Khi đó phải tạo kho mới với khoá mới rồi chép sang.

**Lộ mã khôi phục?** Mã là khoá thật nên không đổi tại chỗ được. Phải tạo kho mới với mã mới, chép sang, rồi tự xoá kho cũ.

**Máy thứ hai?** Chọn đúng nơi lưu đó. Extension thấy file khoá, hỏi mật khẩu hoặc mã khôi phục, rồi dùng như thường.

**Chạy lúc không có ai ngồi máy?** Khoá phải nằm sẵn trên máy. Để trong IndexedDB `kho-chat`, cùng chỗ với khoá S3, **không** để trong `chrome.storage` vì mã chạy trong trang Zalo đọc được chỗ đó. Khoá không được vào nhật ký, không gửi qua tin nhắn tới trang Zalo. Rủi ro: ai chép được hồ sơ Chrome thì mở được kho. Nhưng người đó cũng đã đọc được mục lục Thư viện, có đủ chữ trong tin nhắn, nên rủi ro không tăng thêm bao nhiêu.

Đã xét và bỏ cách hỏi mật khẩu mỗi lần mở Chrome: trong lúc chờ mật khẩu, tin mới phải nằm ở phần giữ tạm dạng thường, tức là không kín hơn mà lại hay lỡ lượt.

**Quên mật khẩu?**

| Còn gì | Làm được gì |
|---|---|
| Còn máy đang dùng | Đặt mật khẩu mới ngay, không cần mật khẩu cũ. Xem lại được mã khôi phục |
| Mất máy, còn mã khôi phục | Mở được trên máy khác, hoặc bằng `rclone` |
| Mất máy, còn mật khẩu | Mở được trên máy khác |
| **Mất cả ba** | **Bản mã hoá coi như mất. Không ai mở được, kể cả tác giả** |

Vì mã khôi phục quan trọng như vậy, chưa xác nhận đã cất thì chưa bật được mã hoá.

---

## 5. Định dạng file

Đúng như [rclone mô tả](https://rclone.org/crypt/#file-formats):

```
"RCLONE\0\0"   8 byte     dấu nhận dạng, cũng là phiên bản của định dạng
nonce          24 byte
khối 1         16 byte xác thực + tới 65.536 byte dữ liệu
khối 2         …          nonce của khối sau bằng khối trước cộng 1
```

- Mỗi lần ghi dùng nonce mới, nên ghi lại cùng nội dung cũng ra file khác.
- Mỗi khối tự xác thực: sai một bit là báo lỗi, không bao giờ trả ra dữ liệu hỏng.
- File nặng thêm 32 byte, cộng 16 byte cho mỗi 64 KB (0,03%). **Từ cỡ file mã hoá tính ngược ra đúng cỡ gốc.** Mục 8 dựa vào điều này.
- Video 100 MB: đọc từng đoạn 1 MB, mã hoá 16 khối, ghép thành Blob. Với S3, phần chia 16 MB vẫn làm sau đó như cũ, trên bản đã mã hoá.
- Khối 64 KB cho phép sau này xem video mà không phải tải hết. Bản đầu vẫn tải cả file như hiện nay.
- Phiên bản: định dạng của rclone không đổi. Nếu sau này ta đổi cách làm, trường `schema` và `format` trong file khoá cho biết kho thuộc loại nào. Gặp loại lạ thì dừng và báo cần cập nhật, không ghi gì.

### Gắn nội dung với đường dẫn

`rclone crypt` có hai chỗ hở: đem ruột file A đặt vào chỗ file B, hoặc cắt file đúng ranh giới khối, thì nó không biết. Đã thử: `rclone` đọc ra 65.536 byte từ một file bị cắt mà không báo lỗi. Với ta, tráo file ngày của hai cuộc trò chuyện sẽ làm lượt backup gộp nhầm tin.

Cách vá mà vẫn đọc được bằng `rclone`: giấu dấu kiểm tra vào nonce. Định dạng chỉ cần nonce không trùng, không quan tâm nó được tạo ra sao.

```
nonce = r ‖ HMAC-SHA256(khoá gắn, r ‖ cỡ gốc ‖ đường dẫn gốc)[0..12]     r là 12 byte ngẫu nhiên
```

- Khi đọc, tính lại 12 byte sau. Không khớp nghĩa là file bị đem sang chỗ khác hoặc bị cắt: **báo lỗi, không trả nội dung, không ghi đè**.
- Với người không có khoá, nonce này trông ngẫu nhiên như của rclone, và khả năng trùng cũng nhỏ không đáng kể.
- Đã thử cả ba trường hợp tráo, cắt, sửa một bit: đều phát hiện được. `rclone` vẫn đọc bình thường.
- Hệ quả: kho chỉ nên **đọc** bằng `rclone`. File do `rclone` ghi vào thì extension từ chối vì không có dấu.

Đây là phần duy nhất do ta nghĩ thêm. Nên nhờ một người biết mật mã xem lại trước khi phát hành. Nếu không yên tâm thì bỏ đi, dùng nonce ngẫu nhiên như rclone, và chấp nhận hai chỗ hở trên.

---

## 6. Tên file và thư mục

Mỗi đoạn giữa hai dấu `/` được mã hoá riêng bằng AES-256 kiểu EME, rồi viết bằng base64 dạng URL. Cùng một tên luôn ra cùng một kết quả, và có khoá thì giải ngược được. Ví dụ cho dễ hình dung:

```
1234567890123456789/conversations/g_9876543210987654321__nhom-gia-dinh/2026/2026-12-22.json
Qm3v…(43)/tX0a…(22)/9bKe…(64)/wP5s…(22)/h7Lc…(22)
```

**Vẫn tìm được cuộc trò chuyện.** Engine gọi `list("<tài khoản>/conversations")`. Lớp bọc mã hoá đường dẫn, liệt kê kho thật, giải mã từng tên rồi trả về. Engine lấy phần trước `__` như cũ. Vì cây thư mục giữ nguyên, S3 vẫn liệt kê theo prefix, Drive vẫn theo thư mục.

**Tên không giải được** (như `_khochat.json`, `.DS_Store`, file của người khác) thì bỏ qua. `rclone` cũng làm vậy.

### Độ dài

Base64 dài hơn tên gốc khoảng một phần ba, và làm tròn lên bội của 16 byte.

| Đường dẫn | Dạng thường | Đã mã hoá | Đoạn dài nhất |
|---|---|---|---|
| Ảnh, tên thường gặp (86 byte) | 119 | 218 | 128 |
| Ảnh, tên dài nhất có thể | 167 | 282 | 192 |
| Tệp, tên dài nhất có thể (202 byte) | 234 | 368 | **278** |

| Nơi | Giới hạn | Kết quả |
|---|---|---|
| S3 | [1.024 byte cho cả đường dẫn](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-keys.html), [R2 cũng vậy](https://developers.cloudflare.com/r2/platform/limits/) | Dư nhiều |
| Google Drive | Tài liệu API không ghi giới hạn tên | Phải thử với tên 278 ký tự |
| Ổ đĩa trên máy | [Thường 255 ký tự mỗi đoạn](https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation) | Tên gốc trên **175 byte** thì không ghi được (đã thử trên ext4) |
| Windows | [260 ký tự cho cả đường dẫn](https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation), trừ khi được nới | Ảnh thường gặp đã mất 218, cộng thư mục gốc là **dễ vượt** |

**Xử lý:** đoạn nào dài hơn `maxName` thì lớp bọc rút ngắn theo quy tắc cố định trước khi mã hoá: giữ phần đầu, thêm `~` và 12 ký tự băm của tên đầy đủ, giữ đuôi. Quy tắc cố định nên đọc lại vẫn ra đúng file.

- `maxName` là 175 cho mọi kho. Chỉ những tệp có tên gốc rất dài mới chạm tới. Trong kho đang dùng thử, tên dài nhất là 144 byte.
- Thư mục trên máy ở **Windows** dùng 63: đường dẫn dài nhất còn 199 ký tự (file ngày) và 176 (ảnh), chừa khoảng 50 cho thư mục gốc, đã tính cả đuôi file tạm `.crswap` của Chrome. Con số này ghi trong file khoá để máy nào cũng rút giống nhau.
- File bị rút ngắn mà lấy ra bằng `rclone` thì mang tên ngắn, nên link trong Markdown của riêng file đó bị gãy. Nút **Chép sang…** của extension tra tên đầy đủ trong file ngày rồi đặt lại đúng.

**Vì sao base64 chứ không phải base32 mặc định của rclone:** base32 chỉ cho tên gốc tới 143 byte. [Tài liệu rclone](https://rclone.org/crypt/#file-name-encryption-modes) khuyên base64 cho nơi phân biệt chữ hoa thường, nêu đích danh Google Drive; S3 cũng phân biệt. Ổ đĩa Windows và macOS không phân biệt, nhưng khả năng hai tên chỉ khác nhau chữ hoa thường là không đáng kể. Cryptomator cũng dùng base64 trên mọi hệ điều hành.

---

## 7. Đặt lớp mã hoá ở đâu

```
engine · Thư viện · khung trong Zalo · đếm dung lượng · chép kho
                         │  tên thường, nội dung thường
                    SealedStore            ← mới, src/storage/sealed.ts
                         │  tên và nội dung đã mã hoá
          LocalStore · S3Store · DriveStore
```

`Place.open()` là cửa duy nhất mà mọi nơi lấy kho, nên chỉ bọc ở đó:

```ts
class SealedStore implements ListedStore {
  constructor(raw: ListedStore, keys: Keys, file: KeyFile)   // file: bản của file khoá mà máy này đang giữ
}
```

Mã nằm ở `src/storage/sealed.ts` (lớp bọc), `src/seal/rclone.ts` (định dạng) và `src/seal/key.ts` (mã khôi phục, mật khẩu, file khoá). `files()` trả về cỡ gốc tính ngược từ cỡ mã hoá và giữ nguyên `mark` của kho thật. `has` và `peek` chỉ có khi kho thật có.

**Nhiều việc chạy cùng lúc.** Lớp này không nhớ gì về từng file, chỉ giữ khoá và bảng tên thư mục đã tính, nên bao nhiêu lượt đọc ghi song song cũng được. `peek(dirs)` của phần tăng tốc (0.16.1) được chuyển tiếp bằng tên đã mã hoá; `sure` thì truyền thẳng cho kho thật lúc mở. Phần tính toán dùng chung một luồng, nên tổng tốc độ mã hoá vẫn là khoảng 40 đến 50 MB/giây dù có mấy làn.

**Phát hiện máy khác ghi đè: vẫn đúng, vì lớp bọc nằm trên kho thật.** S3 so ETag (`If-Match`) và Drive so `sha256Checksum` của những byte thật nằm trong kho, tức là bản mã hoá. Lớp bọc không đụng vào.

### Những chỗ phải sửa theo

1. **`drive.ts` đang đoán theo đường dẫn, và sẽ đoán sai.** Đây là chỗ dễ sót nhất. `shared()` nhìn đuôi `.json` để biết file nào cần giữ khỏi bị ghi đè, `huge()` nhìn `media`, `_runs`, `_logs` để khỏi liệt kê thư mục hàng chục nghìn file. Tên đã mã hoá thì cả hai luôn sai: mất phần phát hiện hai máy cùng ghi, và lượt backup liệt kê cả kho ảnh. Cách sửa: `DriveStore` nhận thêm một hàm đổi tên mã hoá về tên thật để xét.
2. **Loại file.** *Đã làm.* Lớp bọc gắn lại loại theo tên gốc sau khi giải mã, vì Thư viện cần để hiện ảnh. Trên kho, file mã hoá tự thành `application/octet-stream`.
3. **Kiểm tra khoá trước khi làm gì** (hàm `ready()`). Đọc `_khochat-khoa.json` và so `id`. Bỏ bước này rất nguy hiểm: cầm sai khoá thì mọi tên đều không giải được, kho trông như trống, và lượt backup sẽ tạo một bản thứ hai song song. Sai khoá thì báo lỗi mã `key`; lượt tự chạy sẽ tự chuyển sang giữ tạm như khi sai khoá S3. *Đã làm*, gồm cả ba trường hợp khác: nơi đang có bản backup thường, mất file khoá mà tên trong kho không giải được, và file khoá bị sửa.
4. **`checkS3` và `checkDrive`** đếm tài khoản ở gốc kho nên không thấy gì trong kho mã hoá. Phải tìm file khoá trước, có thì hỏi mật khẩu. Có file khoá mà chưa mở được thì **không cho** dùng kho đó ở dạng thường.
5. **`place.ts`**: `Spot` có thêm mã khoá, và `id` của kho đổi theo khoá.
6. **`SavedInfo.tsx`** hiện đường dẫn thư mục; với kho mã hoá phải ghi rõ đó là tên trước khi mã hoá.

---

## 8. Kho chính và bản sao

**Đã có mã từ 0.18.0**, ở `src/engine/mirror.ts` và `src/engine/union.ts`; hướng dẫn cho người dùng ở [ban-sao.md](ban-sao.md). Backup ghi vào kho chính, mỗi ngày chép phần mới sang bản sao ở nền.

| Tình huống | Kho chính | Bản sao | Lúc chép |
|---|---|---|---|
| **1** | Thư mục, để thường | S3, mã hoá | Đọc thường, lớp bọc mã hoá khi ghi |
| **2** | Thư mục, mã hoá | S3, mã hoá | Giải mã rồi mã hoá lại. Cùng khoá nên sau này có thể chép thẳng cho nhanh |
| Ngược lại | S3, mã hoá | Thư mục, để thường | Dùng được luôn, và là cách lấy bản thường về máy |

**So cỡ file: không phải sửa `move.ts`.** Cỡ hai bên khác nhau thật, nhưng từ cỡ mã hoá tính ngược ra đúng cỡ gốc, nên `SealedStore.files()` trả về cỡ gốc và mọi phép so vẫn đúng. Đã chạy `move.ts` thật qua lớp bọc thử với 361 file, trên kho giả trong bộ nhớ:

- chép lần đầu đủ, chạy lại không ghi thêm gì;
- đổi một file và thêm một file thì chỉ ghi đúng hai file;
- chép ngược ra kho thường giống hệt từng byte.

**Luật: chép xong thì file nào kho chính có, bản sao cũng có và giống hệt; bản sao chỉ có thể nhiều hơn.** Kho chính có thể mất tin: ổ hỏng, lỡ tay xoá, trỏ nhầm thư mục, hay cài máy mới. Nhìn cỡ file không đoán được, vì một ngày có thể vừa mất tin cũ vừa thêm tin mới. Nên trước khi ghi đè một file ngày, `info.json` hay `conversations.json`, luôn đọc bản đang có ở bản sao rồi gộp:

- Tin, ngày, cuộc trò chuyện chỉ có ở bản sao thì ở lại. Cùng một tin có ở cả hai thì theo kho chính.
- Hai ngoại lệ, vì máy mới đọc lại từ Zalo không còn lấy được: nội dung của tin đã thu hồi, và ảnh Zalo đã xoá. Bản sao còn giữ thì giữ.
- **Bản gộp được ghi vào kho chính trước** (`src/engine/mend.ts`), kèm ảnh của những tin vừa thêm vào, rồi mới chép nguyên file đó sang bản sao. File kho chính không có thì vẫn chỉ nằm ở bản sao.
- Thư mục trên máy không tự phát hiện hai bên cùng ghi một file, nên lúc bù thì backup và Live mode phải đợi. Đang có lượt backup thì chỉ gộp ở bản sao, lượt chép sau mới bù cho kho chính.
- File của kho chính hỏng, không đọc ra được, thì để yên cả hai bên.
- Kho chính thiếu hơn 20 file và hơn 10% so với lần trước, hoặc mất hẳn một tài khoản, thì dừng để hỏi.

**Những thứ khác bản sao tự lo**

- **Sổ ghi riêng, giữ lâu dài** (`kho-chat-copy`). Hai bản mã hoá của cùng một file luôn khác nhau, không so trực tiếp được, nên phải nhớ file nào đã sang.
- **Mất sổ thì nhận lại được.** File trong `media/` cùng cỡ thì coi là đã có; file khác thì đọc ra so rồi gộp theo luật trên. Nhờ vậy nối vào một bản backup cũ cũng được.
- **Mở thử.** Đủ file và đúng cỡ chưa chứng minh là mở được. Mỗi lượt chép đọc lại 3 file ngẫu nhiên từ bản sao, giải mã rồi so với kho chính; sai thì chép lại.
- **Chạy song song với backup**, trừ lúc ghi vào kho chính như trên. Phần đổi trong lúc chép để lượt sau. Chuyển kho thì dừng chép trước.
- **Khôi phục.** Bản sao mang đúng cách xếp file như kho chính, nên chỉ cần chọn nó làm kho, nhập mật khẩu là dùng tiếp được ngay.

**Thứ tự làm:** mã hoá trước, bản sao sau. Nếu phát hành ngược lại, người dùng sẽ có bản sao dạng thường nằm trên S3 mà extension không xoá được.

---

## 9. Bật cho kho đang có dữ liệu thường

Nguyên tắc: **một kho hoặc thường hết, hoặc mã hoá hết.** Không trộn trong cùng một gốc.

Cách làm: coi như **chuyển sang nơi lưu mới**, dùng lại luồng "Chép sang rồi chuyển" đang có.

1. Người dùng tích **Mã hoá** ở kho đang dùng. Extension đề nghị thư mục con `ma-hoa` trong đúng chỗ đó, ví dụ `ca-nhan/zalo/ma-hoa`. Khoá S3 giới hạn theo thư mục như trong [hướng dẫn S3](s3.md) vẫn dùng được, không phải sửa quyền. Drive tự tạo thư mục con; thư mục trên máy thì để người dùng tự chọn.
2. Chép hết sang, kiểm tra đủ, rồi mới chuyển.
3. Nhắc xoá bản cũ. Lời nhắc **ở lại màn hình** tới khi extension nhìn vào chỗ cũ và không còn thấy bản thường.

Tạm thời tốn gấp đôi dung lượng. Với tình huống 1 thì không phải làm gì ở mục này, vì bản sao trên S3 là kho mới.

> **Bản cũ chưa mã hoá vẫn còn ở S3 my-bucket/ca-nhan/zalo.**
> Còn bản đó thì ai vào được kho vẫn đọc được tin nhắn. ZaloKeep Pro không tự xoá bản này, nên bạn cần tự xoá: thư mục `1234567890123456789` và thư mục `_logs`. Hãy mở Thư viện xem thử bản mới trước khi xoá.
> [Cách xoá] [Kiểm tra lại]

Phần "Cách xoá" khác nhau theo nơi:

- **S3**: nếu bucket bật versioning thì xoá thường [chỉ thêm dấu xoá](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html), bản cũ vẫn còn. Phải xoá cả các phiên bản.
- **Drive**: file vào thùng rác và [còn ở đó 30 ngày](https://support.google.com/drive/answer/2375102). Hãy dọn thùng rác nếu muốn mất ngay.
- **Trên máy**: dọn cả Thùng rác. File đã xoá có thể vẫn khôi phục được bằng công cụ chuyên dụng nếu ổ đĩa không mã hoá.

**Nhiều máy cùng dùng một kho:** máy nào chưa chuyển thì vẫn ghi bản thường vào chỗ cũ. Phải chuyển hết các máy rồi mới xoá, và lời nhắc cần nói điều này.

**Tắt mã hoá** cũng đi đường này theo chiều ngược lại.

---

## 10. Lấy lại dữ liệu

Từ dễ tới khó:

1. **Extension trên máy khác.** Chọn nơi lưu, nhập mật khẩu hoặc mã khôi phục.
2. **Nút "Xuất bản thường ra thư mục".** Chép cả kho ra một thư mục, giải mã hết, có ảnh và Markdown như bản thường. Dùng lại `move.ts` nên rẻ.
3. **Không có extension: `rclone`.** Đã chạy thử với `rclone` 1.69.1 trên một thư mục mã hoá:

   ```bash
   rclone config create zalo crypt remote=s3:my-bucket/ca-nhan/zalo/ma-hoa filename_encoding=base64 password=K7MF2Q9XT4WB8N3HRC6VJ5YPDG3J --obscure
   ```

   ```bash
   rclone copy zalo: ./ZaloKeep
   ```

   Ở đây `s3:` là kho S3 đã khai báo sẵn trong `rclone`. Mật khẩu là mã khôi phục viết hoa, bỏ gạch nối. Gõ sai thì `rclone` không báo lỗi mà chỉ thấy kho trống, nên hướng dẫn phải nói trước. Với Google Drive, `rclone` phải đăng nhập bằng quyền [đọc mọi file](https://rclone.org/drive/#drive-readonly), vì quyền `drive.file` của nó không thấy file do extension tạo.
4. **Trang giải mã chạy offline** (làm sau). Một file HTML duy nhất: chọn thư mục đã tải về, nhập mã, chọn chỗ ghi ra. Dành cho người không dùng dòng lệnh. Đăng ở trang Releases của GitHub, **không** đặt trong kho, vì ai ghi được vào kho có thể thay nó bằng trang lấy cắp mã.

Khi bật mã hoá, người dùng tải về `ZaloKeep-ma-khoi-phuc.txt`: mã khôi phục, ngày tạo, kho nào, và hai lệnh ở trên.

---

## 11. Những chỗ vẫn ở dạng thường trên máy

| Chỗ | Có gì | Đề xuất |
|---|---|---|
| Mục lục Thư viện (`kho-chat-library`) | Toàn bộ chữ trong tin nhắn | Giữ nguyên |
| Ảnh thu nhỏ (`kho-chat-thumbs`, từ 0.25.0) | Bản nhỏ của những ảnh, video đã xem, và trang đầu của tệp đã xem (từ 0.26.0), tối đa 200 MB | Giữ nguyên, có nút xoá |
| Phần giữ tạm (`kho-chat-outbox`) | Tin và ảnh chờ ghi, tới 2 GB | Giữ nguyên, tự xoá khi ghi xong |
| `chrome.storage` | Danh sách cuộc trò chuyện, kết quả lượt gần nhất (có tên) | Giữ nguyên |
| Khoá mã hoá, khoá S3 (`kho-chat`) | Khoá | Giữ nguyên |
| File tạm của Chrome | Video lớn vừa giải mã có thể được [Chrome ghi tạm ra đĩa](https://chromium.googlesource.com/chromium/src/+/main/storage/browser/blob/README.md) | Không can thiệp được |
| `_logs` và `_runs` trong kho | Nhật ký chỉ có mã số; báo cáo có tên cuộc trò chuyện | Mã hoá cùng kho |

Mã hoá những chỗ trên bằng một khoá nằm ngay bên cạnh thì chỉ trông có vẻ an toàn. Đúng việc là mã hoá ổ đĩa, và giao diện nên nói vậy. Nút **Xoá mục lục** đã có sẵn cho người cần.

`_logs` bị mã hoá thì xem nhật ký để tìm lỗi khó hơn, nên cần thêm nút **Tải nhật ký** trong Cài đặt.

---

## 12. Giao diện

**Đã chốt 24/12/2026 theo bản vẽ thử.** Mục Nơi lưu có hai khung xếp chồng, kho chính ở trên, bản sao ở dưới. Mỗi khung có nhãn "Có mã hoá" hoặc "Không mã hoá" riêng.

### Tình huống 1: thư mục để thường, bản sao S3 mã hoá

```
┌ Kho chính ─────────────────────────────────────────────┐
│ Thư mục Documents/ZaloKeep               Không mã hoá  │
│ Lưu lần cuối 21:02 hôm nay. Mở được ảnh và tin nhắn    │
│ bằng phần mềm khác.                                    │
│ [Đổi nơi lưu]                                          │
└────────────────────────────────────────────────────────┘
┌ Bản sao ───────────────────────────────────────────────┐
│ S3 my-bucket/ca-nhan/zalo                 🔒 Có mã hoá │
│ ✓ Đủ như kho chính, chép xong 21:04 hôm nay            │
│ 3.518 file, 6,4 GB. Đã mở thử 3 file: đọc được.        │
│ [Chép ngay] [Đổi hoặc gỡ bản sao]                      │
└────────────────────────────────────────────────────────┘
┌ Mật khẩu và mã khôi phục ──────────────────────────────┐
│ Dùng cho bản sao S3.                                   │
│ [Đổi mật khẩu] [Xem lại mã] [Xuất bản thường]          │
└────────────────────────────────────────────────────────┘
```

### Tình huống 2: mã hoá cả hai

Vẫn ba khung đó, khác ba chỗ:

- Kho chính là `Documents/ZaloKeep-ma-hoa`, nhãn "Có mã hoá".
- Dòng phụ của kho chính: "Lưu lần cuối 21:02 hôm nay. Chỉ xem được bằng ZaloKeep Pro."
- Khung mật khẩu: "Dùng chung cho kho chính và bản sao."

### Các trạng thái khác của khung bản sao

| Lúc | Khung bản sao hiện gì |
|---|---|
| Chưa có bản sao | "Chưa có. Hỏng máy này là mất hết backup." [Thêm bản sao] |
| Đang thêm | Chọn Kho S3, Google Drive hoặc Thư mục khác (ổ cứng rời, NAS). Ô mã hoá **tích sẵn**, kèm câu "Chỉ bản sao được mã hoá. Kho chính trên máy vẫn để như cũ." Bỏ tích thì hiện "Ai mở được kho S3 này thì đọc được tin nhắn." |
| Chép lần đầu | "Đang chép lần đầu: 1.204 / 3.518 file, 2,1 / 6,4 GB", thanh tiến độ, "Đóng trang này cũng được. Tắt Chrome thì lần sau chép tiếp từ chỗ dở." [Dừng]. Khung kho chính: "Backup vẫn chạy bình thường trong lúc chép." |
| Không chép được | Chỉ khung này đổi màu: "3 ngày chưa chép được: kho S3 không nhận khoá truy cập. Còn 42 file đợi chép." [Sửa kết nối] [Thử lại]. Khung kho chính: "Vẫn đủ tin." |

Bản sao được chép mỗi ngày một lần sau lượt backup, nên có thể chậm hơn kho chính tới một ngày.

### Chỉ dùng một kho S3, có mã hoá

```
┌ Nơi lưu ───────────────────────────────────────────────┐
│ Đang lưu vào S3 my-bucket/ca-nhan/zalo      🔒 Mã hoá  │
│                                                        │
│ Mật khẩu                              [Đổi mật khẩu]   │
│ Dùng khi mở kho trên máy khác                          │
│ Mã khôi phục                          [Xem lại mã]     │
│ Dùng khi quên mật khẩu                                 │
│ Bản thường                            [Xuất bản thường]│
│ Chép cả kho ra một thư mục, mở được không cần extension│
│                                                        │
│ Mục lục Thư viện trên máy này không mã hoá. Hãy đặt    │
│ mật khẩu cho máy tính và bật mã hoá ổ đĩa.             │
└────────────────────────────────────────────────────────┘
```

Lần đầu bật đi qua ba bước: điền kho và tích ô mã hoá, đặt mật khẩu, cất mã khôi phục. Bỏ tích thì nút là "Kiểm tra và dùng kho này" như hiện nay.

### Công tắc trong mẫu của từng nơi lưu

S3 và Drive:

```
☑ Mã hoá trước khi gửi đi
  Nhà cung cấp kho không đọc được tin nhắn, ảnh hay tên file.
  Đổi lại, bạn chỉ xem được bằng ZaloKeep Pro, không mở trực
  tiếp trên Drive hay điện thoại.
```

Thư mục trên máy:

```
☐ Mã hoá thư mục này
  Nên dùng khi thư mục nằm trên ổ cứng rời hoặc được đồng bộ
  lên mạng. Với ổ trong máy, hãy bật BitLocker hoặc FileVault:
  bảo vệ được nhiều hơn mà vẫn mở ảnh bình thường.
```

### Đặt mật khẩu

```
┌ Đặt mật khẩu cho bản mã hoá ───────────────────────────┐
│ Mật khẩu           [••••••••••••••]  [Tạo giúp tôi]    │
│ Nhập lại           [••••••••••••••]                    │
│ Ít nhất 12 ký tự. Đừng dùng lại mật khẩu Zalo, email   │
│ hay ngân hàng.                                         │
│                                                        │
│ Bạn chỉ cần mật khẩu này khi mở bản backup trên máy    │
│ khác. Hằng ngày extension tự chạy, không hỏi.          │
│                                             [Tiếp tục] │
└────────────────────────────────────────────────────────┘
```

### Cất mã khôi phục

```
┌ Cất mã khôi phục ──────────────────────────────────────┐
│        K7MF-2Q9X-T4WB-8N3H-RC6V-J5YP-DG3J              │
│                      [Chép] [Tải file .txt] [In]       │
│                                                        │
│ ⚠ Mất máy mà không còn mật khẩu và mã này thì bản      │
│   mã hoá coi như mất. Không ai mở giúp được, kể cả     │
│   tác giả ZaloKeep Pro.                                │
│                                                        │
│ Cất ở nơi khác với bản backup: trình quản lý mật khẩu, │
│ hoặc in ra giấy. Ai có mã này đọc được toàn bộ backup. │
│                                                        │
│ Gõ lại 4 ký tự cuối để chắc là bạn đã cất: [____]      │
│                                        [Bật mã hoá]    │
└────────────────────────────────────────────────────────┘
```

### Mở bản backup trên máy khác

```
Tìm thấy bản backup ở S3 my-bucket/ca-nhan/zalo
Có mã hoá, lưu lần cuối 21:04 ngày 24/12/2026.

Mật khẩu hoặc mã khôi phục  [                         ]

◉ Chép về một thư mục trên máy này
  Thư mục thành kho chính, S3 vẫn là bản sao như trước.
○ Dùng thẳng S3 làm kho chính
  Không cần chép về. Chưa có bản sao.
                                       [Mở bản backup]
Sai:  Không mở được. Kiểm tra lại mật khẩu, hoặc dùng mã khôi phục.
```

Hiện mới có cách thứ hai. Chọn cách đầu thì máy mới chưa có sổ ghi của bản sao, nên phải nhận lại bản sao theo luật ở [mục 8](#8-kho-chính-và-bản-sao).

### Khi có chuyện

| Lúc | Câu báo |
|---|---|
| Khoá không khớp | Kho này dùng khoá mã hoá khác. Hãy mở Nơi lưu và nhập mật khẩu của kho. Tin mới đang được giữ tạm trên máy. |
| Mất file khoá trong kho | Tự ghi lại, chỉ ghi vào nhật ký |
| Một file bị sửa, tráo hoặc cắt | Có 1 file trong kho không còn nguyên vẹn nên đã bỏ qua, không ghi đè. |
| Đổi mật khẩu mà bản sao chưa tới được | Đã đổi mật khẩu ở kho chính, nhưng chưa đổi được ở bản sao. Ở đó vẫn dùng mật khẩu cũ. Kết nối lại được thì đổi một lần nữa. |

---

## 13. Chính sách riêng tư, hồ sơ Web Store và các chỗ khác

**[PRIVACY.md](../PRIVACY.md)**, cả bản tiếng Việt và tiếng Anh. Câu "Extension không mã hoá thêm những dữ liệu này" không còn đúng. Thay bằng:

> **Mã hoá là tuỳ chọn, bật riêng cho từng nơi lưu.** Khi bật, nội dung và tên file được mã hoá trên máy này trước khi ghi; nhà cung cấp kho chỉ thấy số file, dung lượng và giờ ghi. Khi tắt, ai mở được nơi lưu đó thì đọc được. Mật khẩu và khoá không được gửi cho tác giả. Trong kho có một bản khoá được khoá lại bằng mật khẩu của bạn.
>
> Dữ liệu trong bộ nhớ của extension trên máy này, kể cả mục lục của Thư viện và khoá mã hoá, **không** được mã hoá thêm. Ai dùng được máy hoặc hồ sơ Chrome của bạn thì đọc được.

> **Encryption is optional and set separately for each storage location.** When it is on, file contents and names are encrypted on this computer before they are written; the storage provider sees only the number, size and time of files. When it is off, anyone who can open that location can read the backup. Your password and key are never sent to the author. The storage location holds a copy of the key that is locked with your password.
>
> Data the extension keeps in this browser, including the Library index and the encryption key, is **not** additionally encrypted. Anyone who can use your computer or Chrome profile can read it.

Thêm vào danh sách "Bộ nhớ của extension": khoá mã hoá và mã khôi phục, nếu bạn bật mã hoá. Thêm vào mục gỡ extension: gỡ là mất khoá trên máy, nên phải có mật khẩu hoặc mã khôi phục trước khi gỡ.

**[Hồ sơ Web Store](store/ho-so.md)**

- Phần mô tả: bỏ dòng "Bản sao lưu không được mã hoá thêm". Thay bằng "Có thể mã hoá riêng từng nơi lưu bằng mật khẩu của bạn. Quên cả mật khẩu và mã khôi phục thì không ai mở lại được."
- Dòng "mở được mà không cần extension" thêm "khi không bật mã hoá; khi bật thì mở bằng công cụ rclone".
- Bảng Data usage, ô Authentication information: thêm mật khẩu và khoá mã hoá, chỉ lưu trên máy.
- Không thêm quyền, không đổi câu trả lời về mã từ xa.
- Ảnh chụp màn hình Nơi lưu nếu có thì chụp lại.

**Chỗ khác có câu "không mã hoá thêm":** `src/ui/Agree.tsx`, `src/ui/PlaceSection.tsx` (mẫu Drive), `docs/s3.md`, `docs/drive.md`, `README.md`, `site/index.html`, `IDEA.MD` mục 9.

Không cần xin đồng ý lại: extension không đọc thêm dữ liệu gì và không gửi đi đâu mới.

---

## 14. Các giai đoạn và test

Cỡ việc: **S** nhỏ, **M** vừa, **L** lớn, như trong [PLAN.MD](../PLAN.MD).

| Giai đoạn | Làm gì | Cỡ | Xong khi |
|---|---|---|---|
| **A. Lõi** (đã có mã, 24/12/2026) | `sealed.ts`, mã hoá tên và nội dung, file khoá, test đối chiếu với `rclone` | M | CI: `rclone` đọc đúng kho do ta ghi |
| **B. Dùng cho S3 và Drive** (đã có mã, 24/12/2026) | Sửa `drive.ts`, `place.ts`, `checkS3`, `checkDrive`; màn hình đặt mật khẩu, mã khôi phục, mở kho trên máy khác; chuyển kho thường sang kho mã hoá; xuất bản thường; sửa PRIVACY và hồ sơ | M | Một kho S3 mã hoá chạy hằng ngày, mở được ở máy thứ hai |
| **C. Bản sao** (đã có mã, 24/12/2026) | Kho chính + bản sao, có sẵn công tắc mã hoá | M đến L | **Tình huống 1 chạy** |
| **D. Thư mục trên máy** | Bật cho thư mục; ghi thử đường dẫn dài nhất lúc bật; test trên Windows và macOS bằng GitHub Actions | S đến M | **Tình huống 2 chạy** |
| **E. Trang giải mã offline** | Một file HTML | S đến M | Mở được kho tải về mà không cần extension |

Đổi mật khẩu nằm ở B. `lockCode` và `unlockCode` mất hơn một giây mỗi lần nhưng vẫn để Chrome vẽ màn hình, nên nút bấm chỉ cần hiện "Đang mở…".

**Giai đoạn B làm thêm hoặc khác bản thiết kế:**

- Khung **Mật khẩu và mã khôi phục** nằm ngay trên mẫu của nơi lưu.
- Máy đã có khoá thì khi bật cho nơi thứ hai được hỏi dùng chung hay đặt mật khẩu mới.
- Điền chỗ cũ mà ở đó chỉ còn thư mục con `ma-hoa` thì extension tự tìm vào trong, để máy khác không vô tình lập một kho mới.
- Kho mất file khoá: máy đang giữ khoá tự ghi lại; máy mới thì mở bằng mã khôi phục rồi đặt mật khẩu mới.
- Máy khác đổi mật khẩu thì máy này tự nhận file khoá mới, không hỏi lại.
- Mọi khoá từng dùng được giữ lại trên máy, vì đó có thể là nơi duy nhất còn khoá của một kho cũ.
- Tên bị rút ngắn (`src/engine/full-names.ts`): lúc chép ra, extension đọc file ngày để trả lại tên đầy đủ, nên link trong JSON và Markdown vẫn đúng. `rclone` thì chỉ thấy tên rút ngắn.
- Thêm nút **Tải nhật ký gần đây** ở mục Khác.
- Đã bấm thử cả chuỗi trong Chrome 157 trên Linux, với máy chủ S3 của `rclone serve s3`, trên dữ liệu bịa.

**Giai đoạn C làm thêm hoặc khác bản thiết kế:**

- Khung kho chính hiện email tài khoản Google đang dùng, và mẫu điền chỉ mở ra khi bấm **Đổi nơi lưu**.
- **Xuất bản thường** chỉ hiện khi kho chính được mã hoá. Kho chính để thường thì đã là bản thường rồi.
- Bản sao trùng hay lồng vào kho chính thì từ chối; chung bucket hoặc chung tài khoản Google thì chỉ nhắc.
- Mở bản backup trên máy khác vẫn là chọn thẳng nơi đó làm kho chính. Cách "chép về một thư mục trên máy này" ở mục 12 chưa làm.
- Thư mục làm bản sao chưa mã hoá được, đợi giai đoạn D.
- Đã bấm thử trong Chrome 157 trên Linux với dữ liệu bịa: thư mục để thường, bản sao S3 mã hoá trên `rclone serve s3`; có lúc kho chính mất tin, mất sạch, và máy chủ S3 chết rồi sống lại.

**Windows, khi không có máy để thử.** S3 và Drive không bị giới hạn đường dẫn của Windows, nên chỉ giai đoạn D phải lo. Ba lớp phòng:

1. Tên trong thư mục trên Windows được rút còn 63 byte (mục 6).
2. Lúc bật, extension ghi thử rồi đọc lại một file có đường dẫn dài bằng mức dài nhất có thể gặp. Không được thì báo ngay "Đường dẫn tới thư mục này quá dài. Hãy chọn thư mục ngắn hơn, ví dụ D:\\ZaloKeep", và không bật. File thử nằm lại trong kho như `_khochat.json` vì kho không có hàm xoá, nên dùng một tên cố định để chỉ có đúng một file.
3. GitHub Actions có máy Windows miễn phí cho repo công khai: chạy cả bộ test, và thử ghi đường dẫn dài bằng Chrome thật. Phần chọn thư mục cần người bấm, nên phải tìm cách cấp quyền sẵn cho Chrome lúc chạy tự động; chưa chắc làm được.

Trước khi phát hành B, nhờ một người biết mật mã xem lại mục 4 và mục 5.

### Test phải có

**Định dạng**
- `rclone` thật đọc được file và tên do ta ghi; ta đọc được của `rclone` (khi bỏ qua dấu gắn). Cỡ 0, 1, 65.535, 65.536, 65.537 byte và vài MB.
- Bộ mẫu cố định trong repo (khoá bịa), để đổi thư viện mà ra kết quả khác là biết ngay.
- Cỡ tính ngược đúng với mọi cỡ quanh ranh giới khối.
- Sửa một bit, tráo hai file, cắt ở giữa khối, cắt đúng ranh giới: đều báo lỗi, và engine **không ghi đè** file đó.

**Tên**
- Đi và về đúng với tiếng Việt có dấu, emoji, tên 1 đến 175 byte. Rút ngắn tên dài ra cùng kết quả ở mọi lần.
- Đường dẫn dài nhất dưới giới hạn của từng nơi.
- `list()` bỏ qua `_khochat.json`, file khoá, rác hệ điều hành.

**Khoá**
- Đúng và sai mật khẩu; mã khôi phục gõ thường, thiếu gạch nối, sai một ký tự.
- Đổi mật khẩu: file dữ liệu không đổi một byte nào, mật khẩu cũ hết tác dụng.
- **Sai khoá hoặc mất file khoá thì không ghi gì vào kho.** Test quan trọng nhất.
- Khoá, mật khẩu, mã khôi phục không xuất hiện trong `_logs`, `chrome.storage`, hay tin nhắn gửi tới trang Zalo.

**Chạy chung với phần còn lại**
- Toàn bộ test của `backup`, `library`, `shelf`, `flush`, `move`, `usage`, `stickers`, `faces` chạy lại qua `SealedStore`, kết quả phải y như kho thường.
- Hai máy cùng ghi một file ngày trên S3 giả và Drive giả có mã hoá: cuối cùng đủ tin của cả hai.
- Drive giả: lượt backup không liệt kê thư mục `media`.
- Nhiều cuộc ghi song song, có `peek` và `sure`.
- Chép thường sang mã hoá, mã hoá sang thường, mã hoá sang mã hoá; dừng giữa chừng rồi chạy tiếp.
- File 100 MB: nút Dừng vẫn phản hồi trong lúc mã hoá.

**Thử tay:** AWS hoặc R2 thật, Drive thật với tên dài, thư mục mã hoá trên Windows, và lấy lại dữ liệu bằng `rclone` theo đúng hướng dẫn trong file `.txt`.

---

## 15. Cần bạn chốt

| # | Câu hỏi | Đề xuất |
|---|---|---|
| 1 | Định dạng: `rclone crypt` hay tự làm bằng WebCrypto? | **Đã chốt 24/12/2026: `rclone crypt`** |
| 2 | Người dùng giữ mật khẩu và mã khôi phục, hay chỉ mã khôi phục? | **Đã chốt 24/12/2026: cả hai** |
| 3 | Bật sẵn mã hoá cho bản sao trên S3 và Drive? | **Đã chốt 24/12/2026: tích sẵn, bỏ được.** Kho chính thì tắt sẵn |
| 4 | Làm mã hoá trước hay bản sao trước? | Mã hoá trước |
| 5 | Kho chính và bản sao dùng chung khoá? | Dùng chung |
| 6 | Thêm dấu gắn đường dẫn vào nonce? | Có, sau khi có người biết mật mã xem lại |
| 7 | Trang giải mã offline làm ngay hay để sau? | Để sau, bản đầu dùng `rclone` và nút xuất |

---

## 16. Chưa chắc, phải kiểm tra khi làm

- **Đường dẫn dài trên Windows.** Chưa tìm được tài liệu nói Chrome có vượt được mức 260 ký tự khi ghi vào thư mục người dùng chọn hay không. Mức rút ngắn 63 ở mục 6 là phòng trường hợp xấu.
- **Tên dài trên Google Drive.** Tài liệu API không ghi giới hạn.
- **Mới chạy trên Linux**, với máy chủ S3 của `rclone` trên cùng máy và Google Drive giả trong test. Chưa thử AWS, R2 và Google Drive thật.
- **`rclone` trên CI** là bản của Ubuntu, có thể cũ hơn bản 1.69.1 đã thử ở máy. Tên kiểu base64 có từ [1.58.0](https://rclone.org/changelog/).
- **`filename_encoding`** được tài liệu rclone gọi là tuỳ chọn thử nghiệm. Bản 1.69.1 chạy đúng.
- **Xem trên điện thoại.** Có ứng dụng Android dùng được kho `rclone crypt`, ví dụ [Round Sync](https://github.com/newhinton/Round-Sync). Chưa thử, và là của bên thứ ba, nên không giới thiệu trong giao diện.
- **Pháp lý về mật mã dân sự: có vẻ không vướng, nhưng đây là cách đọc của người không phải luật sư.** [Nghị định 341/2026/NĐ-CP](https://luatnguyen.vn/van-ban-phap-luat/nghi-dinh-341-2026-nd-cp-ban-hanh-ngay-01-thang-9-nam-2026-nghi-dinh-quy-dinh-chi-tiet-mot-so-dieu-va-bien-phap-thi-hanh-luat-an-ninh-mang-ve-hoat-dong-mat-ma-dan-su-3915.html) (hiệu lực từ 1/9/2026; đọc từ bản đăng lại, chưa đối chiếu Công báo) đòi giấy phép với **doanh nghiệp kinh doanh** sản phẩm trong danh mục (Điều 4). ZaloKeep Pro miễn phí và không định thu phí. Phụ lục I còn loại khỏi danh mục phần mềm mà mã hoá không phải chức năng chính, được dùng rộng rãi và người dùng tự cài. Chỗ còn mơ hồ: "dùng rộng rãi" là tới mức nào, và điểm d khoản 2 Điều 12 bắt người dùng sản phẩm mật mã không do doanh nghiệp có phép cung cấp phải khai báo với Ban Cơ yếu Chính phủ, mà không nói rõ phần loại trừ trên có áp dụng ở đây không. Nếu sau này thu phí, hoặc quảng bá extension như một công cụ mã hoá, thì phải hỏi luật sư trước.

## 17. Nguồn

- Định dạng: [rclone crypt](https://rclone.org/crypt/) và [mã nguồn `cipher.go`](https://github.com/rclone/rclone/blob/master/backend/crypt/cipher.go), [NaCl secretbox](https://nacl.cr.yp.to/secretbox.html), [Cryptomator](https://docs.cryptomator.org/security/vault/), [age](https://c2sp.org/age).
- Khoá: [OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- S3: [tên đối tượng](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-keys.html), [ghi có điều kiện](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html), [versioning](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html), [giới hạn của R2](https://developers.cloudflare.com/r2/platform/limits/).
- Drive: [trường của file](https://developers.google.com/workspace/drive/api/reference/rest/v3/files), [thùng rác](https://support.google.com/drive/answer/2375102).
- Chrome: [yêu cầu với Manifest V3](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements), [mã dễ đọc](https://developer.chrome.com/docs/webstore/program-policies/code-readability), [CSP của extension](https://developer.chrome.com/docs/extensions/reference/manifest/content-security-policy), [câu hỏi về bảo mật](https://chromium.googlesource.com/chromium/src/+/main/docs/security/faq.md).
- Windows: [giới hạn độ dài đường dẫn](https://learn.microsoft.com/en-us/windows/win32/fileio/maximum-file-path-limitation).
