import assert from "node:assert/strict";
import "./matcher.js";

const { alignCues, normalize } = globalThis.UdemyJaMatcher;

const sample = [
  { original: "Welkom, iedereen.", ja: "皆さん、ようこそ。" },
  { original: "Welkom bij de Cucumber BGT met Java tutorial.", ja: "Javaを使ったCucumber BDDのチュートリアルへようこそ。" },
  { original: "OK.", ja: "いいですね。" },
  { original: "Dit is jullie instructeur, Rahul Shetty.", ja: "講師を務めるRahul Shettyです。" },
  { original: "OK.", ja: "よし。" },
  { original: "B staat echt voor gedragsgestuurde ontwikkeling.", ja: "BDDはビヘイビア駆動開発（振る舞い駆動開発）を意味します。" },
];

const exact = alignCues(sample.map((item) => item.original), sample);
assert.deepEqual(exact.map((row) => row.ja), sample.map((item) => item.ja));
assert.deepEqual(exact[2].itemIndexes, [2]);
assert.deepEqual(exact[4].itemIndexes, [4]);

const loosened = alignCues(
  ["welkom iedereen", "WELKOM BIJ DE CUCUMBER BGT MET JAVA TUTORIAL!", "ok", "Dit is jullie instructeur Rahul Shetty", "OK", "B staat echt voor gedragsgestuurde ontwikkeling"],
  sample,
);
assert.deepEqual(loosened.map((row) => row.ja), sample.map((item) => item.ja));

const merged = alignCues(
  [
    `${sample[0].original} ${sample[1].original}`,
    sample[2].original,
    sample[3].original,
    sample[4].original,
    sample[5].original,
  ],
  sample,
);
assert.equal(merged[0].ja, sample[0].ja + sample[1].ja);
assert.deepEqual(merged[0].itemIndexes, [0, 1]);
assert.equal(merged[1].ja, sample[2].ja);
assert.equal(merged[4].ja, sample[5].ja);

const withGarbage = alignCues(
  [
    sample[0].original,
    "asdf qwer zxcv nonsense line",
    sample[1].original,
    sample[2].original,
  ],
  sample.slice(0, 3),
);
assert.equal(withGarbage[0].ja, sample[0].ja);
assert.equal(withGarbage[1].ja, "");
assert.equal(withGarbage[2].ja, sample[1].ja);
assert.equal(withGarbage[3].ja, sample[2].ja);

const unrelated = alignCues(["this sentence is about something else entirely"], sample);
assert.equal(unrelated[0].ja, "");

assert.equal(normalize("Oké."), "oke");
assert.equal(normalize("OK."), "ok");

const many = Array.from({ length: 50 }, (_, index) => ({
  original: `Point ${index} explains cucumber step definitions and hooks.`,
  ja: `要点${index}`,
}));
const manyCues = many.map((item) => item.original);
manyCues.splice(10, 0, "side remark that should not match any registered line here");
const manyAligned = alignCues(manyCues, many);
assert.equal(manyAligned[9].ja, "要点9");
assert.equal(manyAligned[10].ja, "");
assert.equal(manyAligned[11].ja, "要点10");
assert.equal(manyAligned.at(-1).ja, "要点49");

const longItems = Array.from({ length: 180 }, (_, index) => ({
  original: `Sentence number ${index} talks about cucumber frameworks and selenium tests in some detail.`,
  ja: `文${index}`,
}));
const started = performance.now();
const longAligned = alignCues(longItems.map((item) => item.original), longItems);
const elapsed = performance.now() - started;
assert.equal(longAligned[0].ja, "文0");
assert.equal(longAligned[179].ja, "文179");
assert.ok(elapsed < 500, `alignment took ${elapsed}ms`);

console.log(`matcher ok (${elapsed.toFixed(1)}ms for 180 lines)`);
