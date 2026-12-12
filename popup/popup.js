import "../content/model.js";

const { lectureIdFromUrl, lectureStorageKey } = globalThis.UdemyJaModel;

const summary = document.getElementById("summary");
const openButton = document.getElementById("open");
const SCRIPT_FILES = ["content/model.js", "content/matcher.js", "content/content.js"];

const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const lectureId = lectureIdFromUrl(tab?.url || "");

function explain(error) {
  const detail = error instanceof Error ? error.message : String(error);
  return `登録パネルを開けませんでした。chrome://extensions でこの拡張の再読み込みを押してから、講義ページも再読み込みしてください。（${detail}）`;
}

async function openRegistrationPanel(tabId) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type: "open-panel" });
  } catch (error) {
    await chrome.scripting.insertCSS({ target: { tabId }, files: ["content/content.css"] });
    await chrome.scripting.executeScript({ target: { tabId }, files: SCRIPT_FILES });
    try {
      return await chrome.tabs.sendMessage(tabId, { type: "open-panel" });
    } catch (retryError) {
      const first = error instanceof Error ? error.message : String(error);
      const second = retryError instanceof Error ? retryError.message : String(retryError);
      throw new Error(`${second} / ${first}`);
    }
  }
}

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
    openButton.disabled = true;
    try {
      const response = await openRegistrationPanel(tab.id);
      if (!response?.ok) {
        summary.textContent = response?.error || explain(new Error("応答がありません"));
        openButton.disabled = false;
        return;
      }
      window.close();
    } catch (error) {
      summary.textContent = explain(error);
      openButton.disabled = false;
    }
  });
}
