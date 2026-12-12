import { lectureIdFromUrl, lectureStorageKey } from "../shared/model.js";

const summary = document.getElementById("summary");
const openButton = document.getElementById("open");

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const lectureId = lectureIdFromUrl(tab?.url || "");

if (!tab?.id || !lectureId) {
  summary.textContent = "Udemyの講義再生ページで開いてください。";
} else {
  const key = lectureStorageKey(lectureId);
  const stored = await chrome.storage.local.get(key);
  const items = stored[key]?.items;
  const count = Array.isArray(items) ? items.length : 0;
  const translated = Array.isArray(items) ? items.filter((item) => item.ja).length : 0;
  summary.textContent = count
    ? `この講義は ${translated}/${count} 件登録済みです。`
    : "この講義はまだ未登録です。";
  openButton.hidden = false;
  openButton.addEventListener("click", async () => {
    try {
      const response = await chrome.tabs.sendMessage(tab.id, { type: "open-panel" });
      if (!response?.ok) {
        summary.textContent = "講義の再生ページを開いてから、もう一度押してください。";
        return;
      }
      window.close();
    } catch {
      summary.textContent = "ページを再読み込みしてから、もう一度開いてください。";
    }
  });
}
