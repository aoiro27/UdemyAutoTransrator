(() => {
if (globalThis.UdemyJaMatcher) return;

const MAX_CUE_GROUP = 3;
const MAX_ITEM_GROUP = 6;
const MIN_MATCH = 0.74;
const SKIP_COST = 0.12;
const ZIP_ACCEPT = 0.82;

let scratchCounts = new Uint16Array(4096);

function ensureScratch(id) {
  if (id < scratchCounts.length) return;
  scratchCounts = new Uint16Array(Math.max(id + 1024, scratchCounts.length * 2));
}

function normalize(text) {
  return String(text ?? "")
    .normalize("NFKC")
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

function tokenDiceIds(ta, tb) {
  const left = ta.length;
  const right = tb.length;
  if (!left || !right) return 0;

  for (let i = 0; i < left; i += 1) scratchCounts[ta[i]] += 1;
  let overlap = 0;
  for (let i = 0; i < right; i += 1) {
    const id = tb[i];
    if (scratchCounts[id] > 0) {
      overlap += 1;
      scratchCounts[id] -= 1;
    }
  }
  for (let i = 0; i < left; i += 1) scratchCounts[ta[i]] = 0;
  for (let i = 0; i < right; i += 1) scratchCounts[tb[i]] = 0;
  return (2 * overlap) / (left + right);
}

function similarityIds(ta, tb, na, nb) {
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const dice = tokenDiceIds(ta, tb);
  const shorter = na.length < nb.length ? na : nb;
  const longer = na.length < nb.length ? nb : na;
  if (shorter.length >= 12 && longer.includes(shorter)) {
    return Math.max(dice, 0.5 + (0.5 * shorter.length) / longer.length);
  }
  return dice;
}

function emptyAssignment(count) {
  return Array.from({ length: count }, () => ({ ja: "", itemIndexes: [] }));
}

function zipAlignment(cues, items) {
  if (cues.length !== items.length || cues.length === 0) return null;
  const scored = cues.map((cue, index) => similarityText(cue, items[index].original));
  const average = scored.reduce((sum, score) => sum + score, 0) / scored.length;
  if (average < ZIP_ACCEPT) return null;
  return scored.map((score, index) => ({
    ja: score >= MIN_MATCH ? items[index].ja : "",
    itemIndexes: score >= MIN_MATCH ? [index] : [],
  }));
}

function similarityText(a, b) {
  const na = normalize(a);
  const nb = normalize(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const dict = new Map();
  const toIds = (text) => {
    const parts = text.split(" ");
    const ids = new Uint16Array(parts.length);
    for (let i = 0; i < parts.length; i += 1) {
      let id = dict.get(parts[i]);
      if (!id) {
        id = dict.size + 1;
        ensureScratch(id);
        dict.set(parts[i], id);
      }
      ids[i] = id;
    }
    return ids;
  };
  return similarityIds(toIds(na), toIds(nb), na, nb);
}

function internTokens(dict, text) {
  if (!text) return new Uint16Array();
  const parts = text.split(" ");
  const ids = new Uint16Array(parts.length);
  for (let i = 0; i < parts.length; i += 1) {
    let id = dict.get(parts[i]);
    if (!id) {
      id = dict.size + 1;
      ensureScratch(id);
      dict.set(parts[i], id);
    }
    ids[i] = id;
  }
  return ids;
}

/**
 * 再生順のトランスクリプト行を、登録した対訳へ単調に対応付ける。
 * 行の区切りがずれているときは、連続する数行・数文をまとめて比べる。
 */
function alignCues(cues, items) {
  const zipped = zipAlignment(cues, items);
  if (zipped) return zipped;

  const n = cues.length;
  const m = items.length;
  if (!n) return [];
  if (!m) return emptyAssignment(n);

  const dict = new Map();
  const normCues = cues.map((cue) => normalize(cue));
  const normItems = items.map((item) => normalize(item.original));

  const cueText = Array.from({ length: n }, () => new Array(MAX_CUE_GROUP + 1));
  const cueIds = Array.from({ length: n }, () => new Array(MAX_CUE_GROUP + 1));
  for (let i = 0; i < n; i += 1) {
    let acc = "";
    for (let len = 1; len <= MAX_CUE_GROUP && i + len <= n; len += 1) {
      const piece = normCues[i + len - 1];
      if (piece) acc = acc ? `${acc} ${piece}` : piece;
      cueText[i][len] = acc;
      cueIds[i][len] = internTokens(dict, acc);
    }
  }

  const itemText = Array.from({ length: m }, () => new Array(MAX_ITEM_GROUP + 1));
  const itemIds = Array.from({ length: m }, () => new Array(MAX_ITEM_GROUP + 1));
  const itemJa = Array.from({ length: m }, () => new Array(MAX_ITEM_GROUP + 1));
  for (let j = 0; j < m; j += 1) {
    let acc = "";
    let ja = "";
    for (let len = 1; len <= MAX_ITEM_GROUP && j + len <= m; len += 1) {
      const piece = normItems[j + len - 1];
      if (piece) acc = acc ? `${acc} ${piece}` : piece;
      ja += items[j + len - 1].ja;
      itemText[j][len] = acc;
      itemIds[j][len] = internTokens(dict, acc);
      itemJa[j][len] = ja;
    }
  }

  const band = Math.max(30, Math.abs(n - m) + 16);

  function solve(useBand) {
    const dp = Array.from({ length: n + 1 }, () => new Float64Array(m + 1).fill(Number.NEGATIVE_INFINITY));
    const prev = Array.from({ length: n + 1 }, () => new Array(m + 1));
    dp[0][0] = 0;

    for (let i = 0; i <= n; i += 1) {
      let jStart = 0;
      let jEnd = m;
      if (useBand) {
        const center = Math.round((i * m) / n);
        jStart = Math.max(0, center - band);
        jEnd = Math.min(m, center + band);
      }

      for (let j = jStart; j <= jEnd; j += 1) {
        const base = dp[i][j];
        if (base === Number.NEGATIVE_INFINITY) continue;

        if (i < n) {
          const next = base - SKIP_COST;
          if (next > dp[i + 1][j]) {
            dp[i + 1][j] = next;
            prev[i + 1][j] = { i, j, cueCount: 1, itemCount: 0 };
          }
        }
        if (j < m) {
          const next = base - SKIP_COST;
          if (next > dp[i][j + 1]) {
            dp[i][j + 1] = next;
            prev[i][j + 1] = { i, j, cueCount: 0, itemCount: 1 };
          }
        }

        const maxCue = Math.min(MAX_CUE_GROUP, n - i);
        const maxItem = Math.min(MAX_ITEM_GROUP, m - j);
        for (let cueCount = 1; cueCount <= maxCue; cueCount += 1) {
          for (let itemCount = 1; itemCount <= maxItem; itemCount += 1) {
            if (cueCount > 1 && itemCount > 1) continue;
            const sim = similarityIds(
              cueIds[i][cueCount],
              itemIds[j][itemCount],
              cueText[i][cueCount],
              itemText[j][itemCount],
            );
            if (sim < MIN_MATCH) continue;
            const ni = i + cueCount;
            const nj = j + itemCount;
            const next = base + sim;
            if (next > dp[ni][nj]) {
              dp[ni][nj] = next;
              prev[ni][nj] = { i, j, cueCount, itemCount };
            }
          }
        }
      }
    }

    return { dp, prev };
  }

  let { dp, prev } = solve(n > 40);
  if (dp[n][m] === Number.NEGATIVE_INFINITY) {
    ({ dp, prev } = solve(false));
  }

  const assignment = emptyAssignment(n);
  let i = n;
  let j = m;
  let guard = (n + m) * (MAX_CUE_GROUP + MAX_ITEM_GROUP) + 2;
  while ((i > 0 || j > 0) && guard > 0) {
    guard -= 1;
    const step = prev[i][j];
    if (!step) break;
    if (step.cueCount > 0 && step.itemCount > 0) {
      const indexes = [];
      for (let offset = 0; offset < step.itemCount; offset += 1) {
        indexes.push(step.j + offset);
      }
      const ja = itemJa[step.j][step.itemCount];
      for (let offset = 0; offset < step.cueCount; offset += 1) {
        assignment[step.i + offset] = { ja, itemIndexes: indexes };
      }
    }
    i = step.i;
    j = step.j;
  }

  return assignment;
}

globalThis.UdemyJaMatcher = { alignCues, normalize };
})();
