/**
 * Extension được tải lại, cập nhật hay tắt thì phần đang chạy trong trang Zalo bị cắt khỏi nó: mọi lệnh gọi sang, kể cả ngắt kết nối,
 * đều ném lỗi "Extension context invalidated" ngay lập tức. Phần cũ phải tự dọn được mà không gọi sang nữa.
 */
type Port = Pick<chrome.runtime.Port, "disconnect" | "postMessage">;
export const alive = () => { try { return !!chrome.runtime?.id; } catch { return false; } };
export const drop = (p: Port | null) => { try { p?.disconnect(); } catch { /* đã bị cắt */ } };
export const say = (p: Port, m: unknown) => { try { p.postMessage(m); } catch { /* đã bị cắt */ } };
