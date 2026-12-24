# Đổi kho chính mà không phải chép kho cũ: thiết kế

> **Bước 1 đã có từ 0.18.0, bước 2 từ 0.19.0**, cách dùng ở [ban-sao.md](ban-sao.md#đổi-kho-chính-mà-vẫn-dùng-tiếp-nơi-cũ). Bước 3 chưa có mã. Số đo lấy từ một kho thử (53 cuộc trò chuyện, 3.531 tin, 1.174 file, 368 MB) trên máy Linux, chỉ đếm số và dung lượng. Số ghi "10 năm" là nhân lên theo nhịp 7 ngày cuối của kho đó.

## 1. Bài toán

Đã backup lên Google Drive một thời gian, nay muốn kho chính nằm trên máy cho nhanh, Drive ở lại làm bản sao. Chép kho cũ về thì vừa lâu vừa đầy máy:

| Sau 10 năm, 17 cuộc và 182 tin mỗi ngày | |
|---|---|
| File nhỏ (`.json`, `.md` của từng ngày) | 124.000 |
| Ảnh, video, tệp | 106.000 |
| Dung lượng | khoảng 73 GB, trong đó tin nhắn 0,5 GB |
| Thời gian chép từ Drive | khoảng 3 giờ, riêng file nhỏ đã 1,7 giờ (ước tính, giả sử mỗi file 0,3 giây và 6 luồng) |

## 2. Cách làm

**Không chép kho cũ.** Kho chính mới chỉ có ba thứ:

1. **Phần khung** của kho cũ: năm file chung của mỗi tài khoản (`backup.json`, `conversations.json`, `folders.json`, `avatars.json`, `stickers.json`) và `info.json` của từng cuộc. Số file bằng số cuộc trò chuyện, không tăng theo số năm.
2. **`_index/noi-luu.json`**: phần cũ đang nằm ở đâu, đổi kho ngày nào.
3. **Mọi thứ mới** từ lúc đổi trở đi.

Cần xem đồ cũ thì extension đọc thẳng từ bản sao, đúng file đó thôi.

### Vì sao phải có phần khung

`info.json` ghi khoảng ngày đã backup đủ. Thiếu nó thì backup tưởng chưa lưu gì. Đã thử với 20 ngày dữ liệu bịa, chạy **Backup tất cả** trên kho chính mới:

| Kho chính mới có gì | Số ngày phải lấy lại từ Zalo | Số ảnh cũ tải lại |
|---|---|---|
| Trống hẳn | cả 20 | cả 20 |
| Có phần khung | 2 ngày gần nhất | 2 |
| Có phần khung, và backup được hỏi bản sao khi thiếu một ngày | 0 | 0 |

Ba file `folders`, `avatars`, `stickers` cũng phải mang theo. Thiếu thì backup tạo bản mới chỉ có người và nhãn dán gần đây, rồi bản đó đè lên bản đủ ở bản sao.

## 3. Mục lục

```
_index/
  noi-luu.json          nơi giữ phần cũ, ngày đổi kho
  <tài khoản>/
    chu.json            tháng nào đã lập xong gói chữ
    chu/2025-03.json.gz chữ của tin cũ trong tháng đó, để tìm
```

- **Chỉ có ở kho chính**, không chép sang bản sao. Ngoài `_index` và nhật ký thì mọi file kho chính có, bản sao cũng có và giống hệt, kể cả `info.json`. Mỗi máy có kho chính riêng thì có mục lục riêng.
- **Không để tên `tmp`**, vì dễ bị xoá nhầm.
- Kho chính được mã hoá thì mục lục cũng được mã hoá.

**Không có bản đồ ngày riêng**, khác với bản đề xuất đầu. `info.json` của mỗi cuộc đã ghi đủ ngày nào có tin, mấy tin, mấy ảnh. Thêm một bản đồ nữa là thêm một chỗ có thể lệch. Ngày nào `info.json` có ghi mà kho chính không có file thì nằm ở bản sao; ngày `info.json` chưa ghi là ngày mới, không phải hỏi bản sao.

Không cần ghi riêng từng ảnh. File của mỗi ngày đã ghi tên và dung lượng mọi ảnh, video, tệp trong ngày đó: ở kho thử khớp **533/533**.

Chữ để tìm sau 10 năm ước tính 120 file, 193 MB khi mở ra, 55 MB đã nén.

## 4. Dùng hằng ngày

Số lượt gọi Drive dưới đây đo bằng mã thật (0.18.0) trên máy chủ Google giả, 40 cuộc và 1.200 ngày dữ liệu bịa.

| | Lượt gọi Drive |
|---|---|
| Lúc đổi kho, cả 40 cuộc | 51 |
| Mở ngày cũ đầu tiên | 7 |
| Ngày khác của cuộc đó | 1 |
| Ngày cũ của cuộc khác | 3 |
| Ảnh cũ đầu tiên trong một tháng | 3 |
| Ảnh khác cùng tháng | 2 |
| Ghi một ngày mới | 0 |

Tức là đồ cũ vẫn chậm như khi dùng Drive làm kho chính; đồ mới thì nhanh.

**Tìm.** Chữ của tin cũ gom theo tháng, mỗi tháng một gói nén ở kho chính. Thư viện mở gói ra rồi tìm như thường, không hỏi bản sao.

- **Lập gói** chạy ở nền ngay sau lần chép bản sao đầu tiên, từ tháng mới tới tháng cũ. Chữ lấy từ mục lục Thư viện đã cất sẵn trong trình duyệt; ngày nào không có mới đọc từ bản sao. Máy đã từng mở Thư viện thì gần như không gọi Drive lần nào.
- **Dừng được**, tháng nào xong là xong. Tắt Chrome hay mất mạng thì lần sau làm nốt. Thư viện ghi rõ đang tìm được từ ngày nào, và tự hiện thêm khi có tháng mới.
- **Không phải cập nhật gói.** Ngày cũ có thay đổi thì ngày đó đã được ghi đủ vào kho chính, nên Thư viện đọc thẳng ở đấy. Mỗi ngày trong gói có dấu lấy từ `info.json`; dấu lệch thì bỏ qua.
- **Gói mất hay hỏng** thì Thư viện thấy thiếu và nhờ lập lại đúng gói đó.
- Ngày nào ở bản sao không đọc được thì ghi là hỏng, và mỗi ngày thử lại một lần.

| Đo bằng mã thật, dữ liệu bịa | |
|---|---|
| Lấy chữ 1.200 ngày khi máy chưa có gì, máy chủ Google giả | 1.284 lượt gọi, một lần duy nhất |
| Những ngày sau đó | 0 lượt gọi |
| 10 năm, 673.000 tin, 120 gói: mở Thư viện trên máy mới | 4,4 giây |
| Tìm một chữ trong cả 10 năm | 0,16 giây |
| 10 năm: xem mỗi ngày còn thiếu gói nào không | 0,2 giây |

Ba dòng cuối đo bằng Node trên máy Linux này, kho nằm trong bộ nhớ. Thư viện vẫn nạp mọi tin vào bộ nhớ: mức đó tốn khoảng 700 MB cả chương trình đo. Bước 3 sẽ chỉ mở những tháng cần.

**Backup.** Chỉ hỏi bản sao khi có thay đổi ở một ngày cũ, ví dụ tin tới muộn hay lượt thích. Lúc đó đọc ngày ấy về, gộp, rồi ghi bản đủ vào kho chính. Không vào được bản sao thì để ngày đó lại cho lượt sau, không ghi bản thiếu, và lượt đó báo cuộc nào còn thiếu mấy ngày. Các ngày khác vẫn lưu như thường.

Hôm đổi kho là ca hay gặp nhất: tin buổi sáng ở nơi cũ, tin buổi chiều vừa tới. Lượt backup đầu tiên gộp lại thành một ngày đủ ở kho chính.

**Mất mạng.** Vẫn thấy có tin ngày nào, và vẫn tìm được mọi chữ đã có gói. Ngày cũ và ảnh cũ hiện "Đang ở Google Drive, cần có mạng". Đã không vào được thì nghỉ 30 giây rồi mới thử lại, để mở Thư viện không phải đợi từng ngày một.

## 5. Điều phải chấp nhận

**Phần cũ chỉ còn một bản, ở Drive.** Bản sao lúc này không còn là bản dự phòng cho phần cũ. Trước khi đổi cũng chỉ có một bản, nên không kém đi, nhưng phải nói rõ và phòng:

- Khung Bản sao ghi: "Tin cũ tới ngày 24/12/2026 chỉ có ở đây, kho chính không giữ".
- Không gỡ được bản sao đó. Muốn thay thì extension chép phần cũ sang nơi mới trước (từ 0.21.0). Riêng khi chính kho đó chuyển chỗ hoặc đổi địa chỉ thì nối lại được: extension xem mã của kho, vài ngày cũ nhất và vài ngày lưu sau cùng để chắc là đúng nó. Nơi đang giữ phần cũ mà còn vào được thì luôn chép từ đó sang trước, kể cả khi nơi mới đã có sẵn một bản chép từ lâu (từ 0.22.1; các bản 0.18.0 đến 0.22.0 chỉ xem ngày cũ nhất nên có thể nhận nhầm một bản còn thiếu).
- **Phát hiện mất** (đã có, 0.20.0). Mỗi tuần xem lại toàn bộ bản sao, so với sổ chép và với `info.json`, rồi mở thử một ngày cũ; thiếu thì báo ngay. Google xoá hẳn file trong thùng rác [sau 30 ngày](https://support.google.com/drive/answer/2375102), nên báo sớm thì còn lấy lại được.
- Muốn phần cũ có hai bản thì nối thêm một nơi rồi bấm **Chép sang…** (từ 0.21.0). Nơi đó không tự nhận phần mới; nhiều bản sao cùng lúc thì để sau.

## 6. Chạy lâu dài

### Chép bản sao mỗi ngày

Trước đây mỗi lượt liệt kê cả hai kho. Nay lượt hằng ngày chỉ đọc những `info.json` vừa đổi, lần theo giờ ghi của từng ngày tới file ngày, rồi tới ảnh có tên trong đó. Bản sao thì chỉ hỏi đúng những file sắp ghi. Mỗi tuần, hoặc khi bấm **Chép ngay**, mới xem toàn bộ.

Trước khi chép, extension ghi vào sổ là sắp chép những file nào. Lỡ đứt giữa chừng thì lượt sau vẫn biết còn thiếu gì, dù `info.json` đã sang trước.

Đo trên Google giả, 20 cuộc trong 10 năm, 7.222 file:

| | Lượt gọi Drive |
|---|---|
| Lần đầu | 10.192 |
| Không có gì mới, xem toàn bộ | 21 |
| Không có gì mới, lượt hằng ngày | 9 |
| 20 cuộc có tin mới, lượt hằng ngày | 217, để ghi 80 file |

Xem toàn bộ thì cứ mỗi 1.000 file thêm một lượt gọi, nên 370.000 file là khoảng 400 lượt. Lượt hằng ngày không tăng theo số năm.

### Thư viện mở theo năm

Mở sẵn năm mới nhất rồi lùi dần, tới khoảng 200.000 tin thì dừng; kho nhỏ hơn thì mở hết như trước. Cuộc nào cũng mở sẵn năm cuối của nó, để có tin mới nhất hiện dưới tên. Năm chưa mở vẫn thấy trong lịch và trong danh sách người gửi. Đang tìm thì mở dần từ mới tới cũ; mở một cuộc thì mở hết các năm của cuộc đó. Năm không còn cần thì sau một phút được bỏ khỏi bộ nhớ.

Chia theo năm chứ không theo tháng: một năm của người nhắn nhiều cũng chỉ vài chục nghìn tin, còn chia theo tháng thì phải mở và đóng 120 phần.

Đo trên Chrome với kho S3 giả trên cùng máy, dữ liệu bịa, 6 cuộc, 10 năm, 360.000 tin:

| | Thời gian | Bộ nhớ JavaScript |
|---|---|---|
| Mở lần đầu | 3,1 đến 3,5 giây | 80 MB |
| Mở những lần sau | 0,5 đến 0,6 giây | 112 MB |
| Tìm tới tận năm cũ nhất, lần đầu | 3,3 đến 4,4 giây | 167 đến 178 MB |

### Không chia `info.json`

Bản trước của tài liệu này định chia `info.json` theo năm, vì đoán là nó sẽ nặng 1 MB. Đo lại: 3.650 ngày là 456 KB, đọc ra mất 4,5 mili giây. Chia thì phải đổi định dạng ở cả kho chính lẫn bản sao, và máy chạy bản cũ sẽ không đọc được. Không đáng.

### Dọn máy

**Kho chính rồi cũng lớn dần**, khoảng 7 GB mỗi năm, gần như toàn ảnh và video. Nút **Dọn máy** ở mục Dung lượng:

- Chỉ xoá ảnh, video, tin thoại và tệp ở kho chính nằm trên máy. Không xoá tin nhắn, không bao giờ xoá gì ở bản sao.
- Người dùng bấm mới chạy, xem trước số file và dung lượng, mặc định giữ 12 tháng gần nhất.
- Hàm xoá nằm riêng ở `src/storage/remove.ts`, không thêm vào `Store`, nên backup và chép bản sao vẫn không có cách nào xoá được gì.

**So thế nào.** Mỗi file được so ngay trước khi xoá:

| Bản sao | Cách so |
|---|---|
| Google Drive, không mã hoá | Drive cho sẵn mã SHA-256, so với mã tính từ file trên máy |
| S3, không mã hoá | ETag là MD5 của nội dung khi file được [gửi một lần và không dùng SSE-C hay SSE-KMS](https://docs.aws.amazon.com/AmazonS3/latest/API/API_Object.html). Khớp thì thôi, không khớp thì tải về so |
| Kho mã hoá, thư mục, S3 gửi nhiều phần (trên 32 MB) | Đọc lại cả file rồi so từng byte |

Mã SHA-256 ghi trong file ngày thì không dùng được, vì nó được tính trước khi thông tin người gửi được thêm vào ảnh.

**Thứ tự.** Chép và xem toàn bộ hai nơi. Ghi `_index/da-don.json` ở kho chính, trong đó có nơi giữ và mốc ngày. Rồi với từng file: so, ghi sổ, xem lại file trên máy có vừa đổi không, xoá. Đứt ở bước nào thì file cũng còn ở nơi mà extension biết.

**Hai nơi thật ra là một chỗ** (cùng một ổ mạng nối bằng hai đường, chẳng hạn) thì dọn là mất cả hai. Kho chính có dấu riêng ở `_index/kho-chinh.json`, không bao giờ được chép đi; thấy dấu đó ở bản sao thì dừng. Dấu này không nhận ra được thư mục đang do Google Drive for desktop đồng bộ, vì extension chỉ thấy file do chính nó tạo ra. Trường hợp đó chỉ có lời nhắc lúc xác nhận.

Đo trên Google giả: dọn 2.140 file hết 10 lượt gọi.

## 7. Cách khác đã cân nhắc

| Cách | Vì sao không chọn |
|---|---|
| Chép hết về | Lâu và đầy máy. Vẫn giữ làm lựa chọn cho kho nhỏ |
| Chỉ chép tin nhắn, để ảnh lại | Nhẹ (0,8% dung lượng) nhưng vẫn là 124.000 file |
| Kho trống, không có phần khung | Backup tất cả sẽ tải lại từ đầu, Thư viện không thấy tin cũ |
| Mục lục chỉ nằm trong trình duyệt | Gỡ extension hay đổi máy là mất, và phải đọc lại cả kho cũ |
| Gộp kho cũ thành vài file lớn | Ít file, nhưng mất ưu điểm mở được từng ngày, từng ảnh mà không cần extension |

## 8. Thứ tự làm

1. **Đổi kho không chép** (đã có, 0.18.0). Phần khung, Thư viện và backup đọc được đồ cũ từ bản sao, cảnh báo phần cũ chỉ còn một bản. `src/engine/leave.ts` lập khung, `src/storage/reach.ts` đọc xuyên sang bản sao, test ở `tests/unit/reach.test.ts`.
2. **Tìm trong tin cũ** (đã có, 0.19.0). Gói chữ theo tháng, đọc bù ở nền. Dạng gói ở `src/library/pack.ts`, lập gói ở `src/library/gather.ts`, test ở `tests/unit/words.test.ts`.
3. **Chạy lâu dài** (đã có, 0.20.0). Lượt chép hằng ngày ở `src/engine/near.ts`, phát hiện mất ở `src/engine/lost.ts`, Thư viện theo năm ở `src/library/years.ts`, Dọn máy ở `src/engine/clean.ts`. Test ở `near`, `years` và `clean` trong `tests/unit/`.

**Chưa đo:** Google Drive thật (tốc độ mỗi lượt gọi, giới hạn [hạn mức](https://developers.google.com/workspace/drive/api/guides/quotas) khi đọc bù nhiều), kho thật đủ nhiều năm, dọn trên thư mục thật, và Windows.
