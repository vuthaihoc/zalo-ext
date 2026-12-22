# Thử 0.9: quyền ghi thư mục

Extension thử, bỏ đi sau khi xong. Kết quả trên Linux: [docs/spike.md](../../docs/spike.md).

Để thử trên máy khác (nhất là Windows):

1. Mở `chrome://extensions`, bật **Developer mode**, bấm **Load unpacked**, chọn thư mục này.
2. Bấm icon "K" và làm theo 4 bước trên trang.
3. Xem `nhat-ky-0.9.json` trong thư mục đã chọn: có dòng `"trigger": "startup"` với `"ok": true` là đạt.

Extension ghi một file nhỏ mỗi phút, nên gỡ ra khi thử xong.
