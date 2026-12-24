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
| Trống hẳn (nút **Bắt đầu kho trống**) | cả 20 | cả 20 |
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
- Không gỡ hay thay được bản sao đó. Muốn đổi thì dùng nó làm kho chính trước, rồi thêm bản sao mới. Riêng khi chính kho đó chuyển chỗ hoặc đổi địa chỉ thì nối lại được: extension xem mã của kho và vài ngày cũ nhất để chắc là đúng nó.
- **Phát hiện mất** (bước 3). Mỗi lần xem lại bản sao thì so với `info.json`; thiếu thì báo ngay. Google xoá hẳn file trong thùng rác [sau 30 ngày](https://support.google.com/drive/answer/2375102), nên báo sớm thì còn lấy lại được.
- Muốn phần cũ có hai bản thì thêm một nơi thứ ba. Việc đó để sau.

## 6. Hai chỗ khác cũng phải sửa cho 10 năm

- **Chép bản sao mỗi ngày** đang liệt kê lại cả hai kho. Có `info.json` thì mỗi ngày chỉ xem tháng này và tháng trước, mỗi tuần mới xem lại toàn bộ một lần.
- **Thư viện** đang nạp mọi tin vào bộ nhớ: 700.000 tin tốn khoảng 350 MB. Có gói theo tháng thì chỉ mở những tháng đang xem hoặc đang tìm.
- `info.json` của một cuộc ngày nào cũng có tin sẽ nặng khoảng 1 MB và bị ghi lại mỗi lượt. Vì `info.json` phải giống nhau ở hai nơi, nên chia danh sách ngày theo năm ở cả hai bên, năm đã qua thì không phải ghi lại.

**Kho chính rồi cũng lớn dần**, khoảng 7 GB mỗi năm, gần như toàn ảnh và video. Đề xuất nút **Dọn máy**, làm sau cùng:

- Chỉ xoá ảnh, video, tệp ở kho chính nằm trên máy. Không xoá tin nhắn, không bao giờ xoá gì ở bản sao.
- Chỉ xoá file đã chắc chắn có ở bản sao. File ngày có mã SHA-256 của từng ảnh, và Drive cho biết mã này mà không phải tải ảnh về. Bản sao mã hoá hoặc ở S3 thì phải đọc lại để so.
- Người dùng bấm mới chạy, xem trước số file và dung lượng, mặc định giữ 12 tháng gần nhất (khoảng 7 GB).
- Hàm xoá nằm riêng, không thêm vào `Store`, để backup và chép bản sao vẫn không có cách nào xoá được gì.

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
3. **Chạy lâu dài.** Chép mỗi ngày không liệt kê cả kho, phát hiện bản sao bị mất, Thư viện mở theo tháng, nút Dọn máy.

**Chưa đo:** Google Drive thật (tốc độ mỗi lượt gọi, giới hạn [hạn mức](https://developers.google.com/workspace/drive/api/guides/quotas) khi đọc bù nhiều), kho thật đủ nhiều năm, và Windows.
