(() => {
if (globalThis.UdemyJaModel) return;

const SETTINGS_KEY = "uatSettings";

const DEFAULT_SETTINGS = {
  overlay: true,
  transcript: true,
};

function lectureIdFromUrl(url) {
  try {
    const { pathname } = new URL(url);
    const match = pathname.match(/\/learn\/lecture\/(\d+)/);
    return match ? match[1] : null;
  } catch {
    return null;
  }
}

function lectureStorageKey(lectureId) {
  return `lecture:${lectureId}`;
}

function parseTranslationSet(input) {
  let data = input;
  if (typeof input === "string") {
    const trimmed = input.trim();
    if (!trimmed) {
      throw new Error("JSONを貼り付けてください。");
    }
    try {
      data = JSON.parse(trimmed);
    } catch {
      throw new Error("JSONとして読み取れません。");
    }
  }

  if (!Array.isArray(data)) {
    throw new Error("トップレベルは配列にしてください。");
  }
  if (data.length === 0) {
    throw new Error("訳が1件もありません。");
  }

  return data.map((item, index) => {
    const line = index + 1;
    if (!item || typeof item !== "object") {
      throw new Error(`${line}件目がオブジェクトではありません。`);
    }
    const original = typeof item.original === "string" ? item.original.trim() : "";
    const ja = typeof item.ja === "string" ? item.ja.trim() : "";
    if (!original) {
      throw new Error(`${line}件目には original が必要です。`);
    }
    return { original, ja };
  });
}

globalThis.UdemyJaModel = {
  SETTINGS_KEY,
  DEFAULT_SETTINGS,
  lectureIdFromUrl,
  lectureStorageKey,
  parseTranslationSet,
};
})();
