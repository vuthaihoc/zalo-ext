# Bản sao thứ hai

Backup vẫn ghi vào **kho chính** như thường. Mỗi ngày một lần, sau lượt backup, extension chép phần mới sang **bản sao** ở một nơi khác. Hỏng máy hay mất một nơi thì vẫn còn nơi kia.

Kho chính và bản sao bật mã hoá riêng. Ví dụ hay dùng: thư mục trên máy để thường cho dễ mở, bản sao trên S3 thì mã hoá.

## Thêm

1. Mở **Cài đặt → Nơi lưu**, bấm **Nối thêm nơi lưu**.
2. Chọn Kho S3, Google Drive, hoặc một thư mục trên ổ cứng rời hay ổ mạng, rồi điền như khi nối kho chính.
3. Với S3 và Google Drive, ô **Mã hoá trước khi gửi đi** được tích sẵn. Xem [dung-ma-hoa.md](dung-ma-hoa.md). Thư mục trên máy thì chưa mã hoá được.
4. Ở thẻ của nơi vừa nối, bấm **Đặt làm bản sao**.

Lần đầu chép toàn bộ nên có thể lâu. Đóng trang cũng được, backup vẫn chạy trong lúc chép. Tắt Chrome thì lần sau chép tiếp từ chỗ dở.

Bản sao phải nằm ở chỗ khác kho chính: extension không cho đặt trùng hay lồng vào nhau. Chung bucket hoặc chung tài khoản Google thì vẫn dùng được, nhưng mất chỗ đó là mất cả hai.

## Hai bên có giống nhau không

**Chép xong thì mọi file kho chính có, bản sao cũng có và giống hệt.** Bản sao chỉ có thể nhiều hơn: thứ gì đã sang đó thì ở lại, kể cả khi kho chính không còn. Extension không bao giờ xoá gì ở bản sao; ở kho chính thì chỉ xoá khi bạn tự bấm [Dọn máy](#dọn-máy-cho-nhẹ).

| Kho chính | Khi chép |
|---|---|
| Có tin mới | Chép thêm sang |
| Một ngày bị thiếu tin mà bản sao còn giữ | Bù tin và ảnh của ngày đó lại cho kho chính, rồi hai bên giống nhau |
| Cùng một tin có ở cả hai | Dùng bản của kho chính, trừ khi nó đã mất nội dung thu hồi hoặc mất ảnh mà bản sao còn giữ |
| Mất hẳn một file | Bản sao vẫn giữ. Muốn kho chính có lại thì [chép về](#chép-từ-nơi-này-sang-nơi-kia) |
| Mất hơn 20 file và hơn 10%, hoặc mất hẳn một tài khoản | Dừng lại để hỏi, chưa chép gì |

Vì vậy, muốn bỏ hẳn một tin thì phải bỏ ở cả hai nơi. Chỉ sửa file ở kho chính thì lần chép sau tin đó được bù lại.

Vài chỗ hai bên khác nhau: nhật ký (`_logs`) và thư mục `_index` không được chép; giữa hai lần chép thì bản sao có thể chậm tới một ngày; bản sao mã hoá thì giống ở nội dung khi mở ra; và file bạn sửa tay thành sai định dạng thì để yên cả hai bên.

Gặp trường hợp cuối thì xem lại kho chính trước: có thể ổ đĩa chưa cắm, hoặc đang trỏ nhầm thư mục. Nếu bạn chủ ý xoá bớt thì bấm **Vẫn chép tiếp**.

**Thư viện chỉ đọc kho chính**, nên thứ gì chỉ còn ở bản sao thì chưa hiện ra, trừ phần cũ bạn để lại đó khi đổi kho và những ảnh đã dọn khỏi máy. Muốn xem thì [chép về kho chính](#chép-từ-nơi-này-sang-nơi-kia), hoặc đặt bản sao làm kho chính.

Nối vào một nơi đã có backup từ trước cũng theo luật này.

**Mỗi ngày chỉ xem phần vừa đổi, mỗi tuần xem lại toàn bộ một lần.** Nhờ vậy kho nhiều năm vẫn chép nhanh. Nếu bạn tự sửa hay chép tay file vào kho chính thì lượt mỗi tuần mới thấy; bấm **Chép ngay** để xem lại toàn bộ luôn.

## Bản sao bị mất file

Lượt xem lại mỗi tuần cũng kiểm tra bản sao. File nào kho chính còn thì được chép lại, không phải làm gì. File nào chỉ bản sao có mà nay mất thì có thông báo và dòng đỏ ở thẻ Bản sao, ghi mất bao nhiêu file, gửi từ ngày nào đến ngày nào.

- **Google Drive:** mở Thùng rác của Drive rồi khôi phục. Google [xoá hẳn sau 30 ngày](https://support.google.com/drive/answer/2375102).
- **S3:** khôi phục được nếu bucket có bật versioning từ trước.
- **Thư mục:** xem Thùng rác của máy, hoặc bản lưu khác của ổ đĩa đó.

Lấy lại xong thì bấm **Xem lại**. Không lấy lại được, hoặc bạn chủ ý xoá, thì bấm **Không cần nữa** để thôi nhắc.

## Đổi kho chính mà vẫn dùng tiếp nơi cũ

Ví dụ đang lưu trên Google Drive, nay muốn kho chính nằm trên máy cho nhanh. Vào **Cài đặt → Nơi lưu**, nối thư mục đó, bấm **Đặt làm kho chính** ở thẻ của nó, rồi chọn một trong hai cách:

| | Để nguyên ở đó, không chép | Chép hết sang đây |
|---|---|---|
| Lúc đổi | Nhanh, chỉ đọc danh sách ngày của từng cuộc | Kho lớn thì mất vài giờ |
| Chỗ trên máy | Gần như không tốn | Bằng cả kho cũ |
| Tin mới | Lưu ở máy, mỗi ngày chép sang Drive | Như bên |
| Xem tin cũ | Đọc từ Drive, cần có mạng | Đọc từ máy |
| Tin cũ có mấy bản | **Một**, ở Drive | Hai |

Cách nào thì Drive cũng thành bản sao, và những gì đang có ở đó được dùng tiếp, không phải tải lên lại. Đang có sẵn một bản sao khác thì bản sao đó giữ nguyên vai trò, tin cũ để lại ở đó, còn kho chính cũ ở lại danh sách mà không tự nhận tin mới nữa.

Nơi mới đã có backup của cùng tài khoản thì hai bên được gộp lại, trùng ngày thì gộp tin. Nhóm từng đổi tên nên nằm ở hai thư mục thì được dồn về một; thư mục kia vẫn còn đó nhưng không dùng nữa.

Chưa có nút để bắt đầu lại từ đầu mà bỏ hẳn tin cũ. Muốn vậy thì gỡ extension, cài lại rồi nối nơi mới; đang dùng mã hoá thì nhớ giữ mật khẩu hoặc mã khôi phục trước khi gỡ.

Khi để nguyên tin cũ ở đó:

- **Đừng xoá thư mục đó trên Drive.** Tin cũ chỉ có một bản ở đấy, giống như trước khi đổi.
- Không gỡ được bản sao này. Muốn dùng nơi khác thì nối nơi đó rồi bấm **Đặt làm bản sao**: extension chép phần cũ sang trước, đủ rồi mới thay.
- Tin tới muộn cho một ngày cũ thì extension đọc ngày đó về, gộp rồi ghi vào máy. Mất mạng thì để lại cho lượt sau, không ghi bản thiếu.
- Tìm được cả trong tin cũ, kể cả lúc mất mạng: chữ của tin cũ được gói theo tháng và cất ở kho chính, ngay sau khi đổi. Máy chưa từng mở Thư viện thì phải đọc chữ đó từ Drive một lần ở nền; trong lúc đợi, Thư viện ghi rõ đang tìm được từ ngày nào.
- **Chép sang…** từ kho chính vẫn ra đủ cả phần cũ.
- Trên máy khác, nối thẳng Google Drive làm kho chính cũng được. Còn nếu dùng thư mục này thì phải đặt Drive làm bản sao mới xem được tin cũ; khung Bản sao có nhắc.
- Vừa bật mã hoá cho nơi mới mà nơi cũ là Drive hay S3 để thường thì không có cách này, vì như vậy vẫn còn nguyên một bản ai cũng đọc được.

Vì sao làm như vậy và những bước sau: [muc-luc.md](muc-luc.md).

## Dọn máy cho nhẹ

Dùng khi kho chính là thư mục trên máy và bản sao đã chép xong. Vào **Nơi lưu**, bấm **Dọn máy…** ở thẻ Kho chính (hoặc vào thẳng **Dung lượng → Dọn máy**), chọn giữ lại 3 tháng, 6 tháng, 1 năm hay 2 năm gần nhất, xem trước số file và dung lượng, rồi bấm **Xoá khỏi máy**. Trên máy chưa có gì cũ hơn 3 tháng thì phần này ghi là chưa có gì để dọn.

- **Chỉ xoá ảnh, video, tin thoại và tệp** cũ hơn mốc đã chọn, và chỉ ở thư mục trên máy. Tin nhắn, ảnh đại diện, nhãn dán vẫn ở lại. Bản sao không bị đụng tới.
- **So trước khi xoá.** Extension chép và xem lại toàn bộ hai nơi trước, rồi so từng file với bản sao. File nào không giống hệt thì để lại, và lần sau chép lại. Bản sao có bật mã hoá, hoặc file trên 32 MB ở S3, thì phải tải về mới so được, nên lâu và có thể tốn phí tải.
- **Dọn xong thì những file đó chỉ còn một bản**, ở bản sao. Thư viện vẫn hiện, đọc từ đó nên cần có mạng, hoặc phải cắm ổ cứng rời.
- Từ đó không gỡ được bản sao này nữa, như khi để phần cũ ở lại. Thay thì được, extension chép phần đó sang nơi mới trước.
- File xoá đi không nằm trong Thùng rác của máy. Nếu thư mục này đang được Google Drive for desktop, Dropbox hay chương trình tương tự đồng bộ thì bản ở đó cũng bị xoá theo.
- Bấm **Dừng** lúc nào cũng được; phần chưa dọn còn nguyên.

Muốn lấy ảnh đã dọn về lại máy thì [chép từ bản sao về](#chép-từ-nơi-này-sang-nơi-kia).

## Chép từ nơi này sang nơi kia

Ở thẻ của một nơi, bấm **Chép sang…** rồi chọn nơi nhận. Chép một lần, không đổi vai trò nào.

| Muốn | Chép từ | Sang |
|---|---|---|
| Kho chính có lại những gì đã mất | Bản sao | Kho chính |
| Lấy ảnh đã dọn về máy | Bản sao | Kho chính |
| Có thêm một bản để cất | Kho chính | Nơi khác |
| Lấy bản không mã hoá ra | Nơi có mã hoá | Thư mục hay nơi để thường |

Nơi nhận đang có gì thì giữ nguyên, trùng ngày thì gộp tin. Nơi chép ra không bị đụng tới. Dừng được, lần sau làm tiếp từ chỗ dở. Trong lúc chép thì backup tự động đợi, và phải giữ trang Cài đặt mở.

## Kho chính hỏng

Ở thẻ Bản sao, bấm **Đặt làm kho chính**. Từ đó backup lưu vào đấy và Thư viện đọc từ đấy.

- **Còn vào được kho chính cũ** thì extension chép nốt phần mới sang trước, rồi hai nơi đổi vai cho nhau. Kho chính cũ chỉ giữ phần mới (đã để tin cũ ở lại, hoặc đã dọn máy) thì nó ở lại danh sách, không thành bản sao.
- **Không vào được nữa** thì dùng luôn bản sao, và extension nói bản đó đủ tới lúc nào. Kho cũ vẫn ở trong danh sách; ngày nào vào lại được thì bấm **Chép sang…** ở đó để gộp phần còn thiếu.

Mất cả máy thì cài extension trên máy mới rồi nối đúng nơi đang giữ bản sao. Nếu bản đó được mã hoá thì nhập mật khẩu hoặc mã khôi phục.

## Cần biết

- Bản sao có thể chậm hơn kho chính tới một ngày. Bấm **Chép ngay** nếu cần.
- Sau mỗi lần chép, extension mở thử 3 file ngẫu nhiên ở bản sao rồi so với kho chính.
- Không chép được thì thử lại sau 10 phút, 30 phút, 2 giờ, rồi 6 giờ một lần. Cần bạn xử lý, hoặc quá 3 ngày chưa chép được, thì có thông báo.
- **Gỡ kết nối** chỉ quên địa chỉ và cách đăng nhập trên máy này. Những gì đã lưu vẫn nằm ở đó, bạn tự xoá nếu không cần. Ở bản sao thì chọn được **Chỉ thôi làm bản sao** để vẫn giữ nó trong danh sách.
- Mỗi lúc có một kho chính và nhiều nhất một bản sao. Những nơi còn lại chỉ nằm trong danh sách, extension không tự đụng tới.
