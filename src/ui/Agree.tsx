import type { ReactNode } from "react";
import { agree, isAgreed } from "../app/consent.ts";
import { useStored } from "./hooks.ts";

const POLICY = "https://vuthaihoc.github.io/zalo-ext/privacy/";
/** Trong bảng bên cạnh thì không có tab nào để đóng */
const close = async () => { const tab = await chrome.tabs.getCurrent(); if (tab?.id) await chrome.tabs.remove(tab.id); else window.close(); };

/** Mở lần đầu thì nói rõ sẽ đọc gì và hỏi ý kiến trước. Chưa đồng ý thì chưa hiện gì khác. */
export function AskFirst({ children }: { children: ReactNode }) {
  const saved = useStored<unknown>("local", "agreed");
  if (saved === undefined) return null;
  return isAgreed(saved) ? children : <Ask />;
}

function Ask() {
  return (
    <main className="agree">
      <div>
        <p className="brand"><img src="icons/icon-48.png" alt="" width="24" height="24" />ZaloKeep Pro</p>
        <h1>Trước khi bắt đầu, cần bạn đồng ý</h1>
        <p>Để sao lưu, ZaloKeep Pro phải đọc trò chuyện của bạn trong Zalo Web.</p>
        <section>
          <h2>Extension đọc gì</h2>
          <ul>
            <li>Tên, ảnh đại diện và mã tài khoản của bạn; danh sách bạn bè, nhóm và cuộc trò chuyện, cả cách bạn ghim và gắn nhãn.</li>
            <li>Tin nhắn: nội dung, người gửi, giờ gửi, lượt thích, nhãn dán, cả vị trí và danh thiếp được chia sẻ.</li>
            <li>Ảnh, video, tin thoại và tệp.</li>
            <li>Ảnh đại diện của những người và nhóm có trong bản sao lưu.</li>
          </ul>
          <p>Mặc định là mọi cuộc trò chuyện, <strong>kể cả cuộc ẩn bằng mã PIN</strong>. Bạn tắt được từng cuộc trong mục Chọn nhóm.</p>
          <p>Đọc khi bạn bấm backup, khi tới lịch, và khi Thư viện đang mở. Nếu bạn bật tự động backup thì cả trong lúc Zalo đang mở.</p>
        </section>
        <section>
          <h2>Dùng để làm gì</h2>
          <p>Chỉ để sao lưu, và để bạn tìm rồi xem lại. Không gửi cho tác giả, không bán, không dùng cho quảng cáo.</p>
        </section>
        <section>
          <h2>Lưu ở đâu</h2>
          <ul>
            <li><strong>Ở nơi bạn chọn:</strong> một thư mục trên máy, {__DRIVE__ && "Google Drive "}hoặc kho S3 của bạn. Thêm được một nơi làm bản sao, mỗi ngày tự nhận phần mới. Extension không ghi vào nơi nào bạn chưa chọn.</li>
            <li><strong>Mã hoá là tuỳ chọn,</strong> bật riêng cho từng nơi trên {__DRIVE__ && "Google Drive hoặc "}S3. Nơi nào không mã hoá thì ai mở được nơi đó cũng đọc được tin nhắn.</li>
            <li><strong>Trong trình duyệt này</strong> có mục lục để tìm nhanh, gồm cả chữ trong tin nhắn, cùng khoá kết nối và khoá mã hoá. Phần này không được mã hoá: ai dùng được hồ sơ Chrome của bạn thì xem được.</li>
          </ul>
        </section>
      </div>
      <footer>
        <div className="row">
          <button className="main" onClick={() => void agree()}>Đồng ý và tiếp tục</button>
          <button onClick={() => void close()}>Để sau</button>
        </div>
        <p>Chưa đồng ý thì extension không đọc gì từ Zalo. <a href={POLICY} target="_blank" rel="noreferrer">Chính sách riêng tư</a></p>
      </footer>
    </main>
  );
}
