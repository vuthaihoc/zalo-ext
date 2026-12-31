# ZaloKeep Pro

[![CI](https://github.com/vuthaihoc/zalo-ext/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/vuthaihoc/zalo-ext/actions/workflows/ci.yml)

**[Cài từ Chrome Web Store](https://chromewebstore.google.com/detail/zalokeep-pro/bgmelgmihbmnpfejejahjhfhpobnnkjk)**

Extension Chrome sao lưu tin nhắn, ảnh và file từ Zalo Web vào một thư mục trên máy bạn, Google Drive hoặc một kho S3, rồi tìm và xem lại từ đó. Không phải sản phẩm của Zalo.

![Đọc lại trò chuyện cũ trong Thư viện, dữ liệu minh hoạ](docs/store/1-doc-lai.png)

Trang giới thiệu: https://vuthaihoc.github.io/zalo-ext/. Extension đọc gì, lưu ở đâu, gửi đi đâu: xem [Chính sách riêng tư](PRIVACY.md).

**Đang có (0.28.0):**

- **Backup hôm nay**, **Tự động backup** (mỗi ngày một lần, hoặc 30 phút đến 12 giờ một lần), **Backup tất cả** (lùi về tin cũ nhất lấy được).
- Chọn từng nhóm, từng loại nội dung cần lưu.
- Lưu vào thư mục trên máy, Google Drive, hoặc S3 và các kho tương thích (R2, MinIO…). Nối được nhiều nơi, chọn nơi nào là kho chính, nơi nào là bản sao, và chép từ nơi này sang nơi kia.
- **Bản sao thứ hai**: mỗi ngày tự chép phần mới sang một nơi nữa, bật mã hoá riêng được. Kho chính lỡ mất tin thì bản sao không mất theo.
- **Lượt thích**: lưu ai đã thả biểu tượng gì, kể cả lượt thích tới sau cho tin cũ.
- **Ảnh đại diện** của người và nhóm, để Thư viện nhìn như trong Zalo mà không cần mở Zalo.
- **Nhãn dán**: lưu hình và chữ của từng nhãn, tìm được theo chữ đó.
- **Thư viện**: tìm tin nhắn, ảnh và video, tệp, link; lọc theo cuộc trò chuyện, người gửi, thời gian, lượt thích; xếp cuộc trò chuyện theo Ưu tiên, Khác và nhãn như trong Zalo; đọc theo dòng thời gian và lịch.
- **Mã hoá**: bật riêng cho Google Drive hoặc S3 thì cả nội dung lẫn tên file được mã hoá trước khi gửi đi. Mở lại bằng mật khẩu, mã khôi phục, hoặc `rclone`.
- **Live mode**: Thư viện đang mở thì tin mới bên Zalo tự được lưu và hiện ra sau vài giây. Chỉ mở Zalo thì cũng tự lưu, thưa hơn.
- **Xem tin cũ ngay trong Zalo**: bấm **Bản backup** dưới tên cuộc trò chuyện, hoặc cuộn tới chỗ Zalo hết tin thì hiện tiếp tin từ bản backup.

Việc còn lại: xem [PLAN.MD](PLAN.MD).

## Cài

Cần Chrome 122 trở lên trên máy tính.

Cách dễ nhất là cài từ [Chrome Web Store](https://chromewebstore.google.com/detail/zalokeep-pro/bgmelgmihbmnpfejejahjhfhpobnnkjk). Bản ở đó có thể cũ hơn mã trong kho này vài phiên bản.

Muốn dùng bản mới nhất thì tự build, cần Node 22:

```bash
npm ci
```

```bash
npm run build
```

Rồi mở `chrome://extensions`, bật **Developer mode**, bấm **Load unpacked**, chọn thư mục `dist`. Bản này và bản trên Web Store là hai extension riêng, mỗi bản có cài đặt riêng, nên chỉ bật một bản.

## Bắt đầu

1. Bấm biểu tượng ZaloKeep Pro trên thanh công cụ để mở side panel. Đọc phần extension sẽ đọc gì, rồi bấm **Đồng ý và tiếp tục**; chưa đồng ý thì extension không đọc gì từ Zalo.
2. Bấm **Chọn nơi lưu**. Với thư mục trên máy, tạo một thư mục như `Documents/ZaloKeep` rồi chọn nó; Chrome không cho chọn thẳng Documents, Downloads hay Desktop. Với Google Drive, xem [docs/drive.md](docs/drive.md); với S3, xem [docs/s3.md](docs/s3.md).
3. Mở Zalo Web và đăng nhập, ở tab hoặc trong mục **Zalo** của side panel.
4. Bấm **Backup hôm nay**.

Sau khi build lại, bấm nút tải lại của extension trong `chrome://extensions`, rồi tải lại tab Zalo đang mở.

## Đóng gói

```bash
npm run pack
```

Lệnh này build lại `dist/` rồi nén thành `release/zalokeep-pro-<phiên bản>.zip` để đưa lên Chrome Web Store. Mỗi lần đưa lên phải tăng số phiên bản trong `package.json` và `public/manifest.json`.

**Đăng nhập Google Drive bằng một nút** cần OAuth client loại Chrome Extension. Tải file JSON của client từ Google Cloud rồi để ngay ở thư mục gốc của kho mã này; git bỏ qua file đó, còn `build` và `pack` tự đọc. Google gắn mỗi client với đúng một mã extension, nên có thể cần hai file:

| File | Dùng cho | Item ID của client |
|---|---|---|
| `client_secret_….json`, giữ nguyên tên lúc tải | Bản trên Web Store, và cả `dist/` nếu chỉ có file này | `bgmelgmihbmnpfejejahjhfhpobnnkjk` |
| `client_secret_dist.json` | Riêng bản cài từ `dist/` | Mã của ZaloKeep Pro trong `chrome://extensions` |

Không có file nào thì vẫn build được, chỉ còn cách tự điền Client ID. `node build.mjs --no-drive` thì bỏ hẳn Google Drive.

GitHub Actions chạy kiểm tra kiểu, test và đóng gói cho mỗi lần push lên `main` và mỗi pull request; file zip tải được ở trang của lượt chạy. Ảnh cho trang giới thiệu nằm ở [docs/store](docs/store), chụp bằng dữ liệu tự nghĩ ra.

## Trang giới thiệu

```bash
npm run site
```

Lệnh này dựng trang trong `site/` vào `_site/`; trang chính sách lấy thẳng từ `PRIVACY.md`. Khi các file đó thay đổi trên `main`, GitHub Actions tự đăng lại lên GitHub Pages (Settings → Pages → Source phải là **GitHub Actions**). Có link Chrome Web Store thì điền vào `STORE` ở đầu `site.mjs`, nút Cài đặt tự đổi theo.

## Chọn nhóm cần lưu

Mục **Chọn nhóm** trong side panel liệt kê mọi cuộc trò chuyện:

- **Công tắc** bật hoặc tắt từng cuộc. Bấm vào tên để chọn lưu tin nhắn, ảnh, video, thoại hay tệp.
- **Mặc định** áp dụng cho các cuộc chưa chỉnh riêng, kể cả cuộc mới. Tắt mặc định thì chỉ những cuộc bạn bật mới được lưu.
- Tìm hoặc lọc rồi bấm **Bật cả** hay **Tắt cả** để chỉnh nhiều cuộc một lúc.
- **Icon chat** mở cuộc trò chuyện đó trên Zalo, giống như bạn tự bấm vào nó, nên Zalo sẽ báo đã xem.
- **Dấu ba chấm** để xem đã lưu được gì, backup riêng cuộc đó, lấy toàn bộ tin cũ của nó, hoặc mở tin đã lưu.

Tắt một cuộc không xoá gì đã lưu trong kho. Tắt riêng "Tin nhắn" thì ảnh, video và tệp vẫn được lưu kèm chú thích và tên người gửi, còn lời chat xung quanh thì không.

## Tự động backup

Bật ở mục **Backup**, rồi chọn mỗi ngày vào một giờ, hoặc lặp lại sau 30 phút, 1, 2, 3, 6 hay 12 giờ. Mỗi lượt lấy hôm nay và đọc lại bảy ngày trước, vì tin có thể về máy muộn; máy tắt lâu hơn thì tự lấy bù cả quãng đó. Chrome phải đang mở; lỡ giờ thì chạy bù khi mở lại. **Không cần mở Zalo:** Zalo đang đóng thì extension chạy Zalo Web ẩn ở nền, dùng đăng nhập sẵn có trong Chrome, xong lượt thì đóng. Với Zalo, đó cũng là một lần bạn mở Zalo Web. Bạn mở Zalo giữa lượt thì bản ẩn nhường ngay và lượt vẫn chạy tiếp.

Bản ẩn không vào được Zalo thì lượt đầu trong ngày thử lại bằng một tab ở nền. Các lượt lặp lại sau đó thì không, mà icon hiện dấu `!` màu cam, kèm tối đa một thông báo mỗi ngày; bạn mở Zalo là lượt đó chạy bù ngay.

Icon trên thanh công cụ có **chấm đỏ** nghĩa là tự động backup chưa chạy được, hoặc lượt gần nhất bị lỗi. Mở mục **Backup** sẽ thấy còn thiếu việc gì, cách làm và nút để làm luôn. Đủ hết thì hiện tick xanh "Tự động backup đã sẵn sàng". Không cần tự động backup thì bấm **Tôi không cần tự động backup**, chấm đỏ sẽ tắt.

Mọi thứ ổn thì icon có **dấu xanh** trong 5 phút sau khi backup xong, rồi **đếm ngược** tới lượt tự động kế tiếp: `2h` là khoảng 2 giờ, `20p` là 20 phút. **Con mắt** là đang theo dõi Zalo và tự lưu tin mới, hiện thay cho dấu xanh và số đếm ngược. Dấu `…` là đang chạy, dấu `!` đỏ là lượt vừa rồi có lỗi, dấu `!` cam là chưa backup được vì chưa vào được Zalo.

Lưu vào thư mục trên máy thì cần chọn **Cho phép mỗi lần truy cập** khi Chrome hỏi. Nếu lúc chạy chưa ghi được, tin và ảnh được giữ tạm trong extension và ghi bù sau.

## Backup tất cả

Zalo giữ tin cũ của **nhóm** và **Cloud của tôi** trên máy chủ, nên lấy lại được. **Chat cá nhân** thì Zalo không giữ, chỉ lưu được phần đã có trên máy này. Muốn có nhiều hơn, hãy đồng bộ tin nhắn từ điện thoại sang Zalo Web trước.

Extension nhờ chính Zalo tải tin cũ, với nhịp gần như người cuộn tay (khoảng 1.000 tin mỗi phút), nên nhóm lớn có thể mất hàng giờ. Dừng lúc nào cũng được, lần sau chạy tiếp từ chỗ dở. Bật thêm loại nội dung (ví dụ ảnh) sau khi đã chạy xong thì lần sau tự đi lại từ đầu để lấy cho đủ. Zalo từ chối nhiều lần liên tiếp thì tự dừng để an toàn cho tài khoản.

## Trang Cài đặt

Bấm nút bánh răng ở bảng bên cạnh, hoặc bấm chuột phải vào icon rồi chọn **Tùy chọn**. Cột bên trái có đủ các mục Backup, Chọn nhóm, Thư viện như bảng bên cạnh, và từng nhóm cài đặt. Menu chuột phải đó cũng cho biết phiên bản đang chạy.

## Nơi lưu

**Cài đặt → Nơi lưu** có danh sách những nơi bạn đã nối: thư mục, Google Drive, S3. Nối, chọn vai trò và chép là ba việc riêng:

1. **Nối thêm nơi lưu.** Chỉ thử kết nối và xem ở đó có gì, chưa lưu gì vào đấy. Nơi đầu tiên bạn nối tự thành kho chính.
2. **Đặt làm kho chính** hoặc **Đặt làm bản sao.** Backup ghi vào kho chính, Thư viện đọc từ kho chính. Bản sao mỗi ngày tự nhận phần mới; thứ gì đã sang đó thì ở lại, kể cả khi kho chính bị mất. Mỗi vai một nơi.
3. **Chép sang…** Chép một lần từ nơi này sang nơi kia, không đổi vai trò nào. Dùng để khôi phục kho chính từ bản sao, lấy lại ảnh đã dọn khỏi máy, hoặc lấy bản không mã hoá ra.

Đổi kho chính thì extension hỏi làm gì với tin cũ:

- **Để nguyên ở đó, không chép:** đổi được ngay. Tin mới lưu ở nơi mới, xem tin cũ thì đọc từ nơi cũ. Tin cũ vẫn chỉ có một bản nên đừng xoá nơi cũ.
- **Chép hết sang đây:** chép đủ, đối chiếu xong rồi mới đổi. Giữ trang Cài đặt mở cho tới khi xong. Bấm Dừng, mất mạng hay tắt máy thì lần sau bấm **Làm tiếp**, không phải chép lại từ đầu.

**Dùng cùng một kho ở máy khác:** ở thẻ S3 hoặc Google Drive, bấm **Chép chuỗi xác thực**. Sang máy kia bấm **Nối thêm nơi lưu**, chọn **Từ chuỗi xác thực** rồi dán vào: mẫu được điền sẵn, sửa thư mục nếu cần rồi nối. Với S3, và Google Drive dùng Client ID riêng, chuỗi có cả khoá, nên đừng gửi cho người khác. Mật khẩu mã hoá không nằm trong chuỗi.

Nơi mới đã có backup của cùng tài khoản thì hai bên được gộp lại, trùng ngày thì gộp tin. Không việc nào ở mục này xoá dữ liệu ở đâu. **Gỡ kết nối** cũng chỉ quên địa chỉ trên máy này.

Hướng dẫn đủ: [docs/ban-sao.md](docs/ban-sao.md).

## Dung lượng

Mục **Dung lượng** trong trang Cài đặt cho biết bản backup nặng bao nhiêu, chia theo ảnh, video, tệp, tin nhắn, và extension chiếm bao nhiêu trên máy này: mục lục Thư viện, phần giữ tạm, chương trình, cài đặt. Tab **Backup** cũng ghi tổng dung lượng đã lưu. Số được đếm lại khi bạn mở các mục này sau một lượt backup mới; bấm **Đếm lại** để đếm ngay.

Nối từ hai nơi trở lên thì có thêm bảng **Theo nơi lưu**. Số của bản sao lấy từ sổ chép trên máy nên hiện ngay. Những nơi khác chỉ được đếm khi bạn bấm **Đếm**, vì kho lớn thì Google Drive đếm rất lâu, còn S3 tính tiền theo lượt hỏi.

Nơi nào nằm trên Google Drive thì ghi thêm tài khoản còn trống bao nhiêu, và cảnh báo khi còn dưới 1 GB. Chỗ này dùng chung với Gmail và Google Photos. Kho S3 và thư mục trên máy thì extension không biết còn trống bao nhiêu.

Kho chính nằm trên máy thì ở đây có thêm **Dọn máy**, mở nhanh bằng nút **Dọn máy…** ở thẻ Kho chính trong mục Nơi lưu. Có bản sao rồi thì dọn được: bỏ khỏi máy những ảnh, video và tệp cũ mà bản sao đang giữ, lúc xem thì lấy từ bản sao. Xem [docs/ban-sao.md](docs/ban-sao.md#dọn-máy-cho-nhẹ).

## Tìm và xem lại

Mục **Thư viện** đọc thẳng từ kho, không cần Zalo. Ở trang rộng, danh sách nằm bên trái, đoạn chat ở giữa, còn lịch, ảnh, tệp và link của cuộc đang mở ở bên phải. Trong bảng bên cạnh thì mỗi lúc hiện một phần.

- **Bốn thẻ**: Tin nhắn, Ảnh và video, Tệp, Link. Số bên cạnh là số kết quả của mỗi thẻ.
- **Ba nút lọc**: Cuộc trò chuyện, Người gửi, Thời gian. Bấm × trên nút để bỏ lọc.
- **Lưới ảnh** chỉ vẽ những ô gần chỗ đang xem, nên mấy vạn ảnh vẫn cuộn nhẹ. Ảnh thu nhỏ được cất trong Chrome của máy này, tối đa 200 MB, đầy thì tự bỏ ảnh lâu không xem; xoá được ở mục **Dung lượng**. Kho của bạn không có thêm file nào.
- **Video** hiện một khung hình. **Tệp** PDF, `docx`, `xlsx`, `pptx` hiện trang đầu, có nhãn màu ghi loại tệp bên cạnh, rê chuột vào thì phóng to; ảnh và video gửi dạng tệp cũng có hình. Loại khác, kể cả `doc`, `xls`, `ppt` đời cũ và file có mật khẩu, thì có biểu tượng màu theo loại. Trang đầu của file Office là bản vẽ phác, đủ để nhận ra chứ không giống hệt. Kho trên mạng thì chỉ tải phần cần, không tải cả video.
- **Link** hiện tiêu đề và ảnh lấy từ thẻ xem trước của Zalo; ảnh chỉ có với tin backup từ bản 0.27.0. Link gõ trong câu thì hiện tên trang và địa chỉ rút gọn. Extension không mở link nào. Ảnh và tên video YouTube là tuỳ chọn, mặc định tắt: bật lên thì Google biết máy bạn vừa hỏi video nào.
- **Kho nhiều năm**: Thư viện mở sẵn vài năm gần đây cho nhẹ. Khi tìm, nó tự mở dần tới năm cũ nhất và ghi đang tìm tới đâu; khi xem ảnh, tệp hay link thì bấm **Xem cả năm …** ở cuối danh sách.
- **Đi giữa các kết quả** bằng hai nút mũi tên ở đầu đoạn chat, không phải quay lại danh sách. Nút Quay lại của Chrome cũng dùng được.
- **Bàn phím**: `/` để vào ô tìm, mũi tên lên xuống để đi trong danh sách, Enter để mở, Esc để xoá chữ đang tìm.
- **Mở** xem ngay tệp PDF, chữ, ảnh, nhạc và video ở tab mới. Loại khác thì tải về.

Gõ không dấu cũng tìm được. Cũng có thể lọc bằng cách gõ ngay trong ô tìm: `người:"Trần B"`, `nhóm:"gia đình"`, `có:ảnh`, `từ:01/12/2026`, `trước:12/2026`, `ngày:22/12/2026`. Trong lịch, ngày gạch chéo là ngày chưa backup, khác với ngày không ai nhắn; ngày viền đứt là ngày mới lưu được một phần.

### Live mode

Khi Thư viện đang mở, extension xem Zalo có gì mới khoảng 5 giây một lần, chỉ backup những cuộc vừa có tin, rồi hiện tin ra ngay. Lưu lên S3 thì gom lại, chừng 10 giây một lần. Tin bạn tự gửi cũng được lưu. Lượt thích và tin bị thu hồi thì chậm hơn, khoảng một phút.

**Chỉ mở Zalo, không mở Thư viện** thì tin mới cũng tự được lưu, mỗi phút với thư mục trên máy và 5 phút với kho trên mạng. Nhờ vậy giữ được nhiều tin trước khi bị thu hồi; tin bị thu hồi ngay trong lúc chờ thì có thể không kịp. Công tắc **Lưu tin mới khi đang dùng Zalo** nằm trong mục **Tự động backup**, bật sẵn nếu bạn đã bật tự động backup. Đóng Zalo thì dừng. Vẫn nên giữ lịch tự động, để lưu cả lúc Zalo đang đóng.

- **Mặc định bật.** Tắt bằng công tắc ở đầu Thư viện. Dòng chữ bên cạnh cho biết đang theo dõi, hay vướng gì: chưa mở Zalo, chưa đăng nhập, chưa ghi được vào nơi lưu.
- Cần Zalo Web đang mở và đã đăng nhập; extension không tự mở Zalo cho việc này. Mở Zalo sau thì phần còn thiếu trong bảy ngày gần nhất tự được lưu bù. Lâu hơn thì bấm **Backup hôm nay** hoặc để tự động backup lo.
- Đang đọc dở thì trang đứng yên, có nút **Có tin mới** để xuống cuối. Bộ lọc và chữ đang tìm giữ nguyên.
- Theo đúng những gì bạn đã chọn ở **Chọn nhóm**. Không đánh dấu đã xem, không gửi gì vào Zalo.
- Đang có lượt backup khác hoặc đang chuyển nơi lưu thì đợi xong mới làm tiếp.
- Đóng hết Thư viện là thôi theo dõi. Tài khoản chưa backup lần nào thì bấm **Backup hôm nay** một lần trước đã.

**Ảnh và video:** hai nút ở góc phải đổi giữa dạng lưới và dạng danh sách. Danh sách chỉ ghi loại tệp, không tải ảnh nào nên nhẹ hơn nhiều với kho lớn; xếp được theo ngày gửi, dung lượng, người gửi, loại tệp hoặc lượt thích, bấm nút bên cạnh để đảo chiều. Bấm vào một dòng thì mới tải và mở ảnh đó.

**Ảnh đại diện** được lưu trong mỗi lượt backup, chỉ tải lại khi ai đó đổi ảnh; ảnh cũ vẫn giữ trong kho. Ai chưa có ảnh thì hiện chữ đầu của tên.

**Nhãn dán** hiện bằng hình. Mỗi nhãn chỉ lưu một lần, dùng chung cho mọi cuộc trò chuyện. Nếu Zalo có ghi chữ cho nhãn thì tìm được theo chữ đó, còn không thì theo tên bộ nhãn; Markdown cũng ghi rõ, như `[Nhãn dán: Xin chào]`. Nhãn trong những tin lưu từ trước bản 0.15.0 được thêm hình ở lượt backup kế tiếp, miễn là đã mở Thư viện ít nhất một lần; file Markdown cũ thì giữ nguyên. Nhãn động chỉ lưu một hình tĩnh.

**Lượt thích:** ở góc dưới mỗi tin có các biểu tượng và số lượt, bấm vào để xem ai đã thả. Nút **Nhiều lượt thích** xếp những tin được thích nhiều nhất lên đầu; gõ `có:thích` cũng lọc được. Mỗi lượt backup xem lại cả tin cũ vừa có thêm lượt thích, và ai bỏ thích thì bản backup cũng bỏ theo. Zalo chỉ cho biết lượt thích mà máy này đã nhận, nên tin rất cũ lấy về bằng "Backup tất cả" có thể không có.

**Ưu tiên, Khác và nhãn:** danh sách cuộc trò chuyện lọc được theo mục Ưu tiên, Khác và các nhãn Phân loại như trong Zalo, cuộc đã ghim nằm trên cùng. Cách xếp được cập nhật theo mỗi lượt backup; muốn đổi thì đổi trong Zalo.

**Nút trong Zalo:** đầu mỗi cuộc trò chuyện có thêm một nút hình hộp lưu trữ. Bấm vào để biết đã lưu được gì, backup ngay cuộc đó (hôm nay và bảy ngày trước), lấy toàn bộ tin cũ, hoặc xem cả bản backup ngay trong khung chat.

**Xem tiếp tin cũ trong Zalo:** khi cuộn tới tin cũ nhất mà Zalo có, nếu bản backup còn tin cũ hơn thì hiện lời mời xem tiếp. Cuộn thêm lên, hoặc bấm vào lời mời, để xem; cuộn hết xuống hoặc bấm Esc để về. Phần này chỉ để xem: không ghi gì vào Zalo, người khác không biết, và không trả lời hay chuyển tiếp được các tin đó. Tắt được trong Cài đặt.

## Có gì trong kho

```
<id tài khoản>/
├── conversations.json                        danh sách cuộc trò chuyện
├── folders.json                              mục Khác, ghim và nhãn như trong Zalo
├── avatars.json                              ai đang dùng ảnh đại diện nào
├── stickers.json                             chữ, tên bộ và hình của từng nhãn dán
├── conversations/g_<id>__<ten-nhom>/
│   ├── info.json
│   └── 2026/2026-12-22.json, 2026-12-22.md   tin nhắn mỗi ngày
├── media/images, videos, voices, files       dùng chung cho mọi cuộc trò chuyện
├── media/avatars/                            ảnh đại diện của người và nhóm
├── media/stickers/                           hình nhãn dán, mỗi nhãn một file
├── media/links/                              ảnh trong thẻ xem trước của link, mỗi ảnh một file
└── _runs/                                    báo cáo từng lần chạy
_logs/                                        nhật ký chi tiết để tìm lỗi
```

`_logs/` có mã cuộc trò chuyện, số đếm và lỗi, không có tên hay nội dung tin; tắt được trong Cài đặt. `_runs/` có tên nhóm và tên file. Live mode không ghi báo cáo, chỉ ghi nhật ký `live-…` theo từng nửa giờ, hôm sau ghi đè.

Ảnh có sẵn người gửi, giờ gửi, tên cuộc trò chuyện và đoạn chat liên quan trong EXIF/XMP, nên tìm được bằng phần mềm quản lý ảnh. **Gửi ảnh từ kho này cho người khác là gửi kèm các thông tin đó.** Tắt được trong Cài đặt. Định dạng đầy đủ ở [IDEA.MD](IDEA.MD), mục 6 đến 8.

## Nên biết

- Không lưu: cuộc trò chuyện bật "Chặn chia sẻ", tin mã hoá đầu cuối, tin tự xoá.
- Tin bị thu hồi, hay bị quản trị viên nhóm xoá, sau khi đã backup thì vẫn còn nội dung trong kho, có đánh dấu và ghi rõ ai xoá. Tin mất trước lần backup đầu tiên thì chỉ còn dấu này.
- Backup không đánh dấu đã xem, không gửi tin, và không xoá file nào trong kho. Chỉ khi bạn tự bấm **Dọn máy** thì extension mới xoá ảnh, video và tệp cũ khỏi thư mục trên máy. Dữ liệu chỉ đi tới nơi lưu bạn chọn.
- File trong kho chỉ được mã hoá khi bạn bật, hiện có cho Google Drive và S3: xem [docs/dung-ma-hoa.md](docs/dung-ma-hoa.md). Khoá mã hoá, khoá S3, Client secret và refresh token của Google nằm trong bộ nhớ của extension trên máy này, không mã hoá thêm; hãy dùng khoá chỉ có quyền với đúng thư mục backup.
- Thư viện giữ một bản mục lục có chữ của tin nhắn trong trình duyệt để mở nhanh; xoá được ở mục **Dung lượng**.
- Extension dựa vào cách Zalo viết trang web của họ. Zalo đổi thì có thể phải cập nhật; khi đó extension báo rõ chứ không lưu sai.

## Phát triển

| Lệnh | Việc |
|---|---|
| `npm run dev` | Build lại mỗi khi sửa |
| `npm run check` | Kiểm tra kiểu |
| `npm test` | Test phần lõi, luồng backup, tìm kiếm, S3, Google Drive và kho mã hoá. Máy có cài `rclone` thì đối chiếu thêm với `rclone` thật |

Mọi thứ phụ thuộc vào cách Zalo viết trang nằm trong `src/zalo/`. Không đưa tin nhắn thật vào repo.

Test với kho S3 thật (ví dụ MinIO chạy trên máy) chỉ chạy khi có ba biến `KHOCHAT_S3`, `KHOCHAT_S3_KEY`, `KHOCHAT_S3_SECRET`.
