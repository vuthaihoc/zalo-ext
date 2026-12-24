# Nơi lưu theo kết nối

> **Đề xuất, chưa làm.** Thay cho màn hình Nơi lưu hiện nay (0.20.0).

## 1. Đang vướng ở đâu

Màn hình hiện nay bắt chọn **vai trò trước** (kho chính hay bản sao), rồi mới điền kết nối. Vì vậy cùng một việc có nhiều đường đi, và vài đường bị cụt:

- Muốn dùng bản sao làm kho chính thì không chọn được ở **Đổi nơi lưu**, phải tìm nút khác trong khung Bản sao. Đổi xong thì kho chính cũ bị quên luôn, muốn dùng lại phải điền từ đầu.
- Nơi mới đã có backup của cùng tài khoản thì chỉ được dùng luôn bản ở đó, không gộp được, dù phần chép bản sao đã biết gộp.
- Đang có bản sao, hoặc vừa bật mã hoá cho nơi mới, thì mất lựa chọn để nguyên tin cũ ở nơi cũ.
- Chép sang nơi khác có ba kiểu riêng: chuyển kho, chép bản sao, xuất bản thường.

## 2. Ba việc tách rời

1. **Nối.** Thêm một nơi vào danh sách. Chỉ thử kết nối và xem ở đó có gì, chưa lưu gì vào đấy.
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
| Đã mã hoá, máy này chưa có khoá | **Nhập mật khẩu** |

**Ở đó có gì:** còn trống; có backup của tài khoản Zalo này; hoặc chỉ có backup của tài khoản khác. Trường hợp cuối thì dùng như nơi còn trống, vì mỗi tài khoản nằm một thư mục riêng.

## 4. Chọn vai trò thì làm gì

**Đặt làm kho chính**

| Nơi được chọn | Extension làm gì |
|---|---|
| Chưa có kho chính nào | Dùng luôn |
| Đang là bản sao | **Đổi vai.** Chép nốt phần mới, rồi hai nơi đổi chỗ cho nhau. Kho chính cũ không vào được thì dùng luôn bản sao, và nói rõ nó đủ tới lúc nào |
| Có backup của tài khoản này | **Gộp** kho chính cũ vào đó, rồi mới đổi |
| Còn trống | Hỏi tin cũ: **để nguyên ở nơi cũ**, hay **chép hết sang** rồi mới đổi |

Kho chính cũ thành bản sao nếu chưa có bản sao nào. Đã có rồi thì nó ở lại danh sách, không còn vai trò.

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

Một nút này thay cho **Xuất bản thường**, và làm được hai việc hiện chưa có: chép từ bản sao về kho chính để khôi phục, và lấy lại những ảnh đã dọn khỏi máy.

Trong lúc chép vào kho chính thì backup tự động đợi.

## 6. Bật mã hoá, gỡ kết nối

- **Mã hoá** chọn lúc nối, mỗi nơi một lần. Đang để thường mà muốn mã hoá thì nối thêm một nơi có mã hoá rồi đặt vai trò cho nó. Lời nhắc xoá bản thường vẫn giữ như nay.
- **Gỡ kết nối** chỉ quên địa chỉ và đăng nhập trên máy này. Dữ liệu ở đó còn nguyên. Khoá mã hoá vẫn được máy giữ. Kho chính thì không gỡ được, phải đặt nơi khác làm kho chính trước.

## 7. Phần mã

- Danh sách kết nối và vai trò nằm trong IndexedDB, cùng chỗ với `kind`, `root`, `s3`, `drive`, `copy` hiện nay. Hiện mỗi loại chỉ nhớ được một địa chỉ, nên phải đổi cách cất. Lần đầu mở bản mới thì tự chuyển sang, người dùng không phải nối lại.
- Địa chỉ, khoá và email vẫn không vào `chrome.storage` hay nhật ký.
- Mở màn hình thì chỉ hỏi quyền và liệt kê thư mục gốc của từng nơi, không đếm cả kho.
- Chép và gộp dùng lại `src/engine/mirror.ts`. Sổ chép hiện chỉ cho một cặp nơi lưu, phải tách theo từng cặp.
- `src/engine/move.ts` và phần hỏi chuyển kho trong `src/ui/Move.tsx` được thay dần.

## 8. Thứ tự làm

1. Danh sách kết nối, trạng thái, hai nút vai trò, tự chuyển cài đặt cũ.
2. Chép giữa hai nơi bất kỳ, lấy lại ảnh đã dọn, bỏ **Xuất bản thường** riêng.
3. Nhiều bản sao cùng lúc: để sau, khi thấy cần.
