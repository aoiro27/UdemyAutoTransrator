import { alignCues } from "./matcher.js";
import {
  DEFAULT_SETTINGS,
  SETTINGS_KEY,
  lectureIdFromUrl,
  lectureStorageKey,
  parseTranslationSet,
} from "../shared/model.js";

const CUE_SELECTOR = '[data-purpose="transcript-cue"], [data-purpose="transcript-cue-active"]';
const ACTIVE_SELECTOR = '[data-purpose="transcript-cue-active"]';

let lectureId = null;
let items = [];
let settings = { ...DEFAULT_SETTINGS };
let cueKey = "";
let alignment = [];
let overlayEl = null;
let loadToken = 0;
let seenTranscript = false;
let savedText = "";
let draftDirty = false;
let inTick = false;

function cueText(element) {
  const span = element.querySelector('[data-purpose="cue-text"]');
  const source = span || element;
  if (span) return source.textContent.replace(/\s+/g, " ").trim();
  const clone = element.cloneNode(true);
  clone.querySelectorAll(".uat-ja").forEach((node) => node.remove());
  return clone.textContent.replace(/\s+/g, " ").trim();
}

function listCues() {
  const panel = document.querySelector('[data-purpose="transcript-panel"]');
  const root = panel || document;
  return [...root.querySelectorAll(CUE_SELECTOR)];
}

function findActive(cues) {
  const marked = (document.querySelector('[data-purpose="transcript-panel"]') || document).querySelector(
    ACTIVE_SELECTOR,
  );
  if (marked) return marked;
  const highlighted = document.querySelector(
    '[data-purpose="cue-text"][class*="highlight"], [data-purpose="transcript-cue"][class*="highlight"]',
  );
  if (!highlighted) return null;
  return highlighted.closest(CUE_SELECTOR);
}

function annotate(element, ja) {
  let note = element.querySelector(":scope > .uat-ja");
  if (!ja) {
    note?.remove();
    return;
  }
  if (!note) {
    note = document.createElement("span");
    note.className = "uat-ja";
    note.lang = "ja";
    element.appendChild(note);
  }
  if (note.textContent !== ja) note.textContent = ja;
}

function clearAnnotations() {
  document.querySelectorAll(".uat-ja").forEach((node) => node.remove());
}

function translatedCount() {
  return items.reduce((count, item) => count + (item.ja ? 1 : 0), 0);
}

function lectureHeading() {
  if (!lectureId) return "講義の再生ページを開いてください。";
  const title = document.title.replace(/\s*\|\s*Udemy\s*$/i, "").trim();
  const count = items.length
    ? `${translatedCount()}/${items.length}件の訳`
    : "未登録";
  return `${title} ・ ${count}`;
}

function setStatus(message, isError = false) {
  const status = document.getElementById("uat-status");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function setLive(message) {
  const live = document.getElementById("uat-live");
  if (live) live.textContent = message;
}

function ensureOverlay() {
  if (overlayEl) return overlayEl;
  overlayEl = document.createElement("div");
  overlayEl.id = "uat-overlay";
  overlayEl.hidden = true;
  const text = document.createElement("p");
  text.className = "uat-overlay-text";
  overlayEl.append(text);
  return overlayEl;
}

function placeOverlay() {
  const overlay = ensureOverlay();
  const video = document.querySelector("video");
  const fullscreen = document.fullscreenElement;
  let mount = null;
  if (fullscreen && video && fullscreen.contains(video)) mount = fullscreen;
  else if (video?.parentElement) mount = video.parentElement;

  if (mount) {
    overlay.classList.remove("is-fixed");
    if (overlay.parentElement !== mount) {
      if (getComputedStyle(mount).position === "static") mount.style.position = "relative";
      mount.append(overlay);
    }
  } else if (overlay.parentElement !== document.body) {
    overlay.classList.add("is-fixed");
    document.body.append(overlay);
  } else {
    overlay.classList.add("is-fixed");
  }

  const width = (mount || document.documentElement).clientWidth || window.innerWidth;
  overlay.style.fontSize = `${Math.round(Math.max(16, Math.min(28, width / 36)))}px`;
}

function showOverlay(text, hint = false) {
  placeOverlay();
  const node = overlayEl.querySelector(".uat-overlay-text");
  node.textContent = text;
  node.classList.toggle("is-hint", hint);
  node.classList.toggle("is-long", !hint && text.length > 80);
  overlayEl.hidden = false;
}

function hideOverlay() {
  if (overlayEl) overlayEl.hidden = true;
}

function syncTranscript(cues) {
  const texts = cues.map(cueText);
  const key = `${lectureId}:${items.length}:${translatedCount()}:${texts.join("\u0001")}:${settings.transcript}`;
  if (key === cueKey) return;
  cueKey = key;
  alignment = alignCues(texts, items);
  if (!settings.transcript) {
    clearAnnotations();
    return;
  }
  cues.forEach((element, index) => annotate(element, alignment[index]?.ja || ""));
  document.querySelectorAll(".uat-ja").forEach((node) => {
    if (!cues.includes(node.parentElement)) node.remove();
  });
}

function tick() {
  if (inTick) return;
  inTick = true;
  try {
    const nextId = lectureIdFromUrl(location.href);
    if (nextId !== lectureId) {
      lectureId = nextId;
      cueKey = "";
      seenTranscript = false;
      draftDirty = false;
      alignment = [];
      items = [];
      clearAnnotations();
      hideOverlay();
      void loadLecture();
    }
    if (!lectureId) {
      hideOverlay();
      document.getElementById("uat-root")?.setAttribute("hidden", "");
      return;
    }
    ensureChrome();
    document.getElementById("uat-root")?.removeAttribute("hidden");
    if (!items.length) {
      clearAnnotations();
      hideOverlay();
      setLive("この講義の対訳JSONを登録すると、再生中の行に日本語を表示します。");
      return;
    }

    const cues = listCues();
    if (!cues.length) {
      clearAnnotations();
      cueKey = "";
      if (settings.overlay && !seenTranscript) {
        showOverlay("トランスクリプトを開くと、再生中の行に日本語訳を表示します。", true);
      } else {
        hideOverlay();
      }
      setLive("トランスクリプトパネルを開いて、動画を再生してください。");
      return;
    }
    seenTranscript = true;

    syncTranscript(cues);
    const active = findActive(cues);
    if (!active) {
      hideOverlay();
      setLive("再生が始まると、今の行の訳を表示します。");
      return;
    }

    const index = cues.indexOf(active);
    const ja = index >= 0 ? alignment[index]?.ja || "" : "";
    if (settings.overlay && ja) showOverlay(ja);
    else hideOverlay();
    setLive(ja ? `表示中: ${ja}` : `対応なし: ${cueText(active).slice(0, 90)}`);
  } catch (error) {
    console.error("[Udemy日本語訳]", error);
  } finally {
    inTick = false;
  }
}

function syncControls() {
  const heading = document.getElementById("uat-lecture");
  if (heading) heading.textContent = lectureHeading();
  const overlayToggle = document.getElementById("uat-overlay-toggle");
  const transcriptToggle = document.getElementById("uat-transcript-toggle");
  if (overlayToggle) overlayToggle.checked = settings.overlay;
  if (transcriptToggle) transcriptToggle.checked = settings.transcript;
}

async function loadLecture() {
  const token = ++loadToken;
  const id = lectureId;
  if (!id) {
    items = [];
    syncControls();
    return;
  }
  const key = lectureStorageKey(id);
  const stored = await chrome.storage.local.get([key, SETTINGS_KEY]);
  if (token !== loadToken || id !== lectureId) return;
  settings = { ...DEFAULT_SETTINGS, ...(stored[SETTINGS_KEY] || {}) };
  const storedItems = stored[key]?.items;
  items = Array.isArray(storedItems) ? storedItems : [];
  cueKey = "";
  const text = items.length ? JSON.stringify(items, null, 2) : "";
  savedText = text;
  const textarea = document.getElementById("uat-json");
  if (textarea && !draftDirty) textarea.value = text;
  syncControls();
  if (!items.length) clearAnnotations();
  tick();
}

async function saveSettings(partial) {
  settings = { ...settings, ...partial };
  cueKey = "";
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

function openPanel() {
  ensureChrome();
  const panel = document.getElementById("uat-panel");
  panel.hidden = false;
  document.getElementById("uat-launcher").setAttribute("aria-expanded", "true");
  syncControls();
}

function closePanel() {
  const panel = document.getElementById("uat-panel");
  if (panel) panel.hidden = true;
  document.getElementById("uat-launcher")?.setAttribute("aria-expanded", "false");
}

function previewDraft() {
  const textarea = document.getElementById("uat-json");
  const raw = textarea.value.trim();
  if (!raw) {
    setStatus(items.length ? `${translatedCount()}件を表示中。差し替えるときはJSONを貼り付けて登録します。` : "対訳JSONを貼り付けてください。");
    return;
  }
  try {
    const parsed = parseTranslationSet(textarea.value);
    const filled = parsed.filter((item) => item.ja).length;
    setStatus(`${parsed.length}件として登録できます（訳あり ${filled}件）。`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

async function saveDraft() {
  if (!lectureId) {
    setStatus("講義の再生ページで登録してください。", true);
    return;
  }
  try {
    const textarea = document.getElementById("uat-json");
    const parsed = parseTranslationSet(textarea.value);
    const pretty = JSON.stringify(parsed, null, 2);
    textarea.value = pretty;
    await chrome.storage.local.set({
      [lectureStorageKey(lectureId)]: { items: parsed, updatedAt: Date.now() },
    });
    if (textarea.value === pretty) {
      draftDirty = false;
      savedText = pretty;
    }
    const filled = parsed.filter((item) => item.ja).length;
    setStatus(`${parsed.length}件を登録しました（訳あり ${filled}件）。`);
  } catch (error) {
    setStatus(error.message, true);
  }
}

function fillTemplate() {
  const cues = listCues();
  const texts = cues.map(cueText).filter(Boolean);
  if (!texts.length) {
    setStatus("トランスクリプトを開いてから、ひな形を取り込んでください。", true);
    return;
  }
  const aligned = items.length ? alignCues(texts, items) : [];
  const draft = texts.map((original, index) => ({
    original,
    ja: aligned[index]?.ja || "",
  }));
  const textarea = document.getElementById("uat-json");
  textarea.value = JSON.stringify(draft, null, 2);
  draftDirty = true;
  textarea.focus();
  const filled = draft.filter((item) => item.ja).length;
  setStatus(`${draft.length}行を取り込みました。空欄の ja を埋めて登録してください（既存の訳 ${filled}件）。`);
}

async function deleteLecture() {
  if (!lectureId) return;
  await chrome.storage.local.remove(lectureStorageKey(lectureId));
  draftDirty = false;
  savedText = "";
  const textarea = document.getElementById("uat-json");
  if (textarea) textarea.value = "";
  setStatus("この講義の訳を削除しました。");
}

function ensureChrome() {
  if (document.getElementById("uat-root")) return;

  const root = document.createElement("div");
  root.id = "uat-root";
  root.innerHTML = `
    <button id="uat-launcher" type="button" aria-expanded="false" aria-controls="uat-panel">訳</button>
    <section id="uat-panel" hidden aria-label="日本語訳の登録">
      <header class="uat-head">
        <div>
          <p class="uat-kicker">講義の対訳</p>
          <h2>日本語訳</h2>
        </div>
        <button type="button" data-action="close" aria-label="閉じる">閉じる</button>
      </header>
      <p id="uat-lecture" class="uat-lecture"></p>
      <textarea id="uat-json" spellcheck="false" autocomplete="off" autocapitalize="off" placeholder='[\n  { "original": "再生される文", "ja": "日本語訳" }\n]'></textarea>
      <div class="uat-actions">
        <button type="button" data-action="save" class="is-primary">登録する</button>
        <button type="button" data-action="template">ひな形を取り込む</button>
        <button type="button" data-action="file">JSONを開く</button>
        <button type="button" data-action="delete" class="is-quiet">削除</button>
      </div>
      <input id="uat-file" type="file" accept="application/json,.json,.txt" hidden>
      <label class="uat-check"><input id="uat-overlay-toggle" type="checkbox"> 動画の上に表示</label>
      <label class="uat-check"><input id="uat-transcript-toggle" type="checkbox"> トランスクリプトの行の下に表示</label>
      <p id="uat-status" class="uat-status"></p>
      <p id="uat-live" class="uat-live"></p>
      <p class="uat-note">original がトランスクリプトの行と同じ順・同じ区切りだと、そのまま対応します。区切りが違っても、近い行をまとめて探します。訳はブラウザの中だけに保存します。</p>
    </section>
  `;
  document.body.append(root);

  root.querySelector("#uat-launcher").addEventListener("click", () => {
    const panel = document.getElementById("uat-panel");
    if (panel.hidden) openPanel();
    else closePanel();
  });
  root.querySelector('[data-action="close"]').addEventListener("click", closePanel);
  root.querySelector('[data-action="save"]').addEventListener("click", () => void saveDraft());
  root.querySelector('[data-action="template"]').addEventListener("click", fillTemplate);
  root.querySelector('[data-action="delete"]').addEventListener("click", () => void deleteLecture());
  root.querySelector('[data-action="file"]').addEventListener("click", () => {
    document.getElementById("uat-file").click();
  });
  root.querySelector("#uat-file").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    document.getElementById("uat-json").value = await file.text();
    draftDirty = true;
    previewDraft();
  });
  root.querySelector("#uat-json").addEventListener("input", () => {
    draftDirty = true;
    previewDraft();
  });
  root.querySelector("#uat-overlay-toggle").addEventListener("change", (event) => {
    void saveSettings({ overlay: event.target.checked });
  });
  root.querySelector("#uat-transcript-toggle").addEventListener("change", (event) => {
    void saveSettings({ transcript: event.target.checked });
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closePanel();
  });

  const textarea = document.getElementById("uat-json");
  if (savedText && !draftDirty) textarea.value = savedText;
  syncControls();
  previewDraft();
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type === "open-panel") {
    const id = lectureIdFromUrl(location.href);
    if (!id) {
      sendResponse({ ok: false });
      return;
    }
    if (id !== lectureId) {
      lectureId = id;
      cueKey = "";
      seenTranscript = false;
      draftDirty = false;
      alignment = [];
      items = [];
      clearAnnotations();
      hideOverlay();
    }
    openPanel();
    void loadLecture();
    sendResponse({ ok: true });
    return;
  }
  if (message?.type === "status") {
    sendResponse({
      lectureId: lectureIdFromUrl(location.href),
      count: items.length,
      translated: translatedCount(),
    });
  }
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !lectureId) return;
  if (changes[lectureStorageKey(lectureId)] || changes[SETTINGS_KEY]) {
    cueKey = "";
    void loadLecture();
  }
});

document.addEventListener("fullscreenchange", () => {
  if (overlayEl && !overlayEl.hidden) placeOverlay();
});

tick();
setInterval(tick, 250);
