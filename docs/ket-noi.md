# Nơi lưu theo kết nối

> **Bước 1 và 2 ở [mục 9](#9-thứ-tự-làm) đã có từ 0.21.0.** Hướng dẫn cho người dùng ở [ban-sao.md](ban-sao.md). Đã bấm thử trong Chrome trên Linux với kho S3 giả và dữ liệu bịa, chưa thử với Google Drive thật và S3 thật.

## 1. Trước đó vướng ở đâu

Màn hình của 0.20.0 bắt chọn **vai trò trước** (kho chính hay bản sao), rồi mới điền kết nối. Vì vậy cùng một việc có nhiều đường đi, và vài đường bị cụt:

- Muốn dùng bản sao làm kho chính thì không chọn được ở **Đổi nơi lưu**, phải tìm nút khác trong khung Bản sao. Đổi xong thì kho chính cũ bị quên luôn, muốn dùng lại phải điền từ đầu.
- Nơi mới đã có backup của cùng tài khoản thì chỉ được dùng luôn bản ở đó, không gộp được, dù phần chép bản sao đã biết gộp.
- Đang có bản sao, hoặc vừa bật mã hoá cho nơi mới, thì mất lựa chọn để nguyên tin cũ ở nơi cũ.
- Chép sang nơi khác có ba kiểu riêng: chuyển kho, chép bản sao, xuất bản thường.

## 2. Ba việc tách rời

1. **Nối.** Thêm một nơi vào danh sách. Chỉ thử kết nối và xem ở đó có gì, chưa lưu gì vào đấy. Nơi đầu tiên thì tự thành kho chính, vì lúc đó không có gì để chọn.
2. **Chọn vai trò.** Mỗi nơi đã nối có nút **Đặt làm kho chính** và **Đặt làm bản sao**.
3. **Chép.** Chép một lần từ nơi này sang nơi kia, không đổi vai trò nào.

Mỗi lúc có một kho chính và nhiều nhất một bản sao. Những nơi còn lại chỉ nằm trong danh sách, extension không tự đụng tới.

## 3. Trạng thái của một kết nối

Mỗi nơi hiện một dòng trạng thái và nút hợp với trạng thái đó.

**Có vào được không:**

| Trạng thái | Nút |
|---|---|
| Dùng được | Các nút ở mục 4 và 5 |
| Chrome cần cho phép lại (thư mục, S3) | **Cho phép lại** |
| Google cần đăng nhập lại | **Đăng nhập lại** |
| Không vào được: mất mạng, sai khoá, chưa cắm ổ | **Thử lại**, **Sửa kết nối** |

Nơi đã mã hoá mà máy này chưa có khoá thì hỏi mật khẩu ngay lúc nối, nên trong danh sách không có nơi nào thiếu khoá.

**Ở đó có gì:** còn trống; có backup của tài khoản Zalo này; hoặc chỉ có backup của tài khoản khác. Trường hợp cuối thì dùng như nơi còn trống, vì mỗi tài khoản nằm một thư mục riêng.

## 4. Chọn vai trò thì làm gì

**Đặt làm kho chính**

| Nơi được chọn | Extension làm gì |
|---|---|
| Chưa có kho chính nào | Dùng luôn |
| Đang là bản sao | **Đổi vai.** Chép nốt phần mới, rồi hai nơi đổi chỗ cho nhau. Kho chính cũ không vào được thì dùng luôn bản sao, và nói rõ nó đủ tới lúc nào |
| Có backup của tài khoản này | **Gộp** kho chính cũ vào đó, rồi mới đổi |
| Còn trống | Hỏi tin cũ: **để nguyên ở nơi cũ**, hay **chép hết sang** rồi mới đổi |

Kho chính cũ thành bản sao nếu chưa có bản sao nào. Đã có rồi thì nó ở lại danh sách, không còn vai trò. Hai trường hợp nữa nó cũng chỉ ở lại danh sách:

- Nó để thường trên mạng mà nơi mới có mã hoá: giữ làm bản sao thì vẫn còn một bản ai cũng đọc được.
- Nó chỉ giữ phần mới: bản sao phải có đủ như kho chính, nên muốn vậy thì phải chép hết phần cũ về đó đã.

Hai bản backup lập riêng thì cùng một nhóm có thể nằm ở hai thư mục khác tên, vì nhóm đổi tên ở giữa. Gộp xong thì dồn về một thư mục; thư mục kia không bị xoá, chỉ được ghi là đã dồn đi đâu.

**Đặt làm bản sao**

| Nơi được chọn | Extension làm gì |
|---|---|
| Còn trống | Chép hết kho chính sang |
| Có backup của tài khoản này | Chỉ chép phần thiếu, trùng ngày thì gộp |
| Trùng chỗ hoặc lồng vào kho chính | Không cho, nói lý do ngay cạnh nút |
| Đang có bản sao khác | Hỏi có thay không. Bản sao cũ ở lại danh sách, dữ liệu còn nguyên |

**Khi bản sao đang giữ thứ kho chính không có** (tin cũ để lại, ảnh đã dọn): không thay hay gỡ ngay được. Extension đề nghị chép phần đó sang nơi mới trước, xong mới cho thay.

## 5. Chép từ nơi này sang nơi kia

Nút **Chép sang…** ở mỗi nơi dùng được, chọn nơi nhận rồi chạy. Luật giống bản sao đang có:

- Nơi nhận có sẵn gì thì giữ nguyên, không xoá gì ở cả hai bên. Cùng một ngày thì gộp tin.
- Dừng được, lần sau chép tiếp. Chép xong thì đối chiếu lại.
- Chép từ nơi có mã hoá sang nơi để thường thì hỏi lại một câu, vì bản mới ai cũng đọc được.

Một nút này thay cho **Xuất bản thường**, và làm được hai việc trước đó chưa có: chép từ bản sao về kho chính để khôi phục, và lấy lại những ảnh đã dọn khỏi máy.

Trong lúc chép vào kho chính thì backup tự động đợi.

## 6. Bật mã hoá, gỡ kết nối

- **Mã hoá** chọn lúc nối, mỗi nơi một lần. Đang để thường mà muốn mã hoá thì nối thêm một nơi có mã hoá rồi đặt vai trò cho nó. Lời nhắc xoá bản thường vẫn giữ như nay.
- **Gỡ kết nối** chỉ quên địa chỉ và đăng nhập trên máy này. Dữ liệu ở đó còn nguyên. Khoá mã hoá vẫn được máy giữ. Kho chính thì không gỡ được, phải đặt nơi khác làm kho chính trước.

## 7. Chuỗi xác thực

Để nối cùng một kho ở máy khác, hoặc nối thêm một thư mục khác trong cùng kho, mà không phải điền lại từng ô.

- **Chép:** nút **Chép chuỗi xác thực** ở thẻ S3 và Google Drive. Bấm thì nói rõ trong chuỗi có gì, rồi mới chép vào bảng nhớ tạm.
- **Dán:** **Nối thêm nơi lưu → Từ chuỗi xác thực**. Dán đúng thì chuyển sang mẫu S3 hoặc Google Drive đã điền sẵn, sửa thư mục nếu cần rồi nối như thường.

| Nơi lưu | Trong chuỗi có | Dán xong phải làm gì |
|---|---|---|
| S3 | Địa chỉ, vùng, bucket, thư mục, Access key, Secret key | Bấm nối |
| Google Drive, Client ID riêng | Tên thư mục, email, Client ID, Client secret, refresh token | Bấm nối. Google không còn nhận lần đăng nhập cũ thì chuỗi không có refresh token, phải đăng nhập |
| Google Drive, tài khoản trong Chrome | Tên thư mục, email | Đăng nhập đúng tài khoản đó |

Chuỗi có ghi nơi đó có mã hoá không, để tích sẵn ô mã hoá, nhưng **không có mật khẩu hay khoá mã hoá**: máy mới vẫn phải gõ mật khẩu hoặc mã khôi phục.

Chuỗi có dạng `zalokeep1_…`, là JSON viết bằng base64url (`src/storage/ticket.ts`). Đó chỉ là cách viết gọn, **không phải mã hoá**: ai có chuỗi thì có khoá bên trong. Nó không được ghi vào `chrome.storage` hay nhật ký. Dán chuỗi của người khác thì backup của bạn được gửi tới kho của họ, nên mẫu luôn hiện địa chỉ để xem lại trước khi nối.

## 8. Phần mã

- **Danh sách và vai trò** (`src/storage/place.ts`) nằm trong IndexedDB, một bản ghi duy nhất, nên đổi vai trò là một lần ghi. Lần đầu mở bản mới thì cài đặt cũ tự chuyển sang, người dùng không phải nối lại và sổ chép cũ dùng tiếp được.
- Địa chỉ, khoá và email vẫn không vào `chrome.storage` hay nhật ký.
- Mở màn hình thì chỉ hỏi quyền và liệt kê thư mục gốc của từng nơi, không đếm cả kho.
- **Chọn vai trò thì phải làm gì** do `src/app/roles.ts` xem xét. Nó chỉ đọc, không đổi gì.
- **Làm việc đó** là `src/engine/shift.ts`: chép xong và đủ hết thì mới đổi vai trò. Việc đang dở được nhớ lại, dừng hay tắt máy thì vai trò vẫn như cũ và làm tiếp được.
- Chép và gộp đều dùng `src/engine/mirror.ts`. Mỗi cặp nơi lưu có một sổ chép riêng. Dồn thư mục trùng ở `src/engine/join.ts`.
- Màn hình: `src/ui/PlaceSection.tsx`, `src/ui/ConnCard.tsx`, `src/ui/PlaceForms.tsx`.
- Test: `tests/unit/shift.test.ts`, `tests/unit/sealed-place.test.ts`, `tests/unit/move.test.ts`.

## 9. Thứ tự làm

1. Danh sách kết nối, trạng thái, hai nút vai trò, tự chuyển cài đặt cũ. **Đã có, 0.21.0.**
2. Chép giữa hai nơi bất kỳ, lấy lại ảnh đã dọn, bỏ **Xuất bản thường** riêng. **Đã có, 0.21.0.**
3. Nhiều bản sao cùng lúc: để sau, khi thấy cần.
