import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { joinPages } from "./hooks.ts";
import { PlaceSection } from "./PlaceSection.tsx";
import { SettingsForm } from "./SettingsForm.tsx";

joinPages();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <main>
      <h1>Cài đặt Kho Chat</h1>
      <PlaceSection />
      <SettingsForm />
      <footer>Kho Chat không phải sản phẩm của Zalo. Backup chứa cả tin của người khác, hãy giữ nơi lưu này riêng tư.</footer>
    </main>
  </StrictMode>,
);
