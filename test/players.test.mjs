/**
 * 再生のリンク（「ReplayWeb.page ↗」「Web Capture ↗」）の行き先（`public/players.js`）。アーカイブの行は取り込んだ URL を撮った時刻で直に開く
 * （CAPTURE-48。replay は mainPageURL を読まず、一覧を新しい順に並べるので、行き先で名指す）。クロールの行と
 * ページの行はクロールの合本を開く（CAPTURE-54。`replayBundleHref`。WACZ 1 本の `replaywebHref` とは別に試す）。
 * `source` の綴りは 3 つの組み立て役（検索の当たりの `hitReplaywebHref` も）で同じ —— replay の server（v0.3.0 から）の
 * 読み方で鍵に戻るかを、3 つ全部で試す。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  awaitsFinalBundle,
  isPartialBundle,
  partialBundleNote,
  replayBundleFailure,
  replayBundleHref,
  replayBundleSignature,
  replayBundleText,
  replaywebHref,
  replaywebTs,
  VIEWERS,
  viewerText,
  PACK_LIMIT,
  PACK_SLOW,
  packOf,
  packRefusalFromBody,
  packRefusalText,
} from "../public/players.js";
import { hitReplaywebHref } from "../public/search.js";
import { setLang } from "../public/i18n.js";

/** 英語で 1 つ試し、終わりに日本語へ戻す（ほかの試験は日本語を期待する）。 */
const inEnglish = (fn) => {
  setLang("en");
  try {
    return fn();
  } finally {
    setLang("ja");
  }
};

const ORIGIN = "http://127.0.0.1:8899";
const ARCHIVE = {
  objectKey: "task-a_corr-b.wacz",
  sourceUrl: "https://www.apple.com/jp/",
  capturedAt: "2026-11-03T07:31:09.894Z",
};

const hashOf = (href) => new URLSearchParams(new URL(href).hash.slice(1));

test("取り込んだ URL を、撮った時刻で直に開く行き先になる", () => {
  const href = replaywebHref(ORIGIN, ARCHIVE);
  assert.ok(href.startsWith(`${ORIGIN}/?source=%2Fwacz%2Ftask-a_corr-b.wacz#`), href);
  const hash = hashOf(href);
  assert.equal(hash.get("view"), "replay");
  assert.equal(hash.get("url"), "https://www.apple.com/jp/");
  assert.equal(hash.get("ts"), "20261103073109");
});

test("URL の ? # & と日本語は、hash の中で符号化して運ぶ", () => {
  const sourceUrl = "https://laws.e-gov.go.jp/search?q=個人情報&x=1#top";
  const hash = hashOf(replaywebHref(ORIGIN, { ...ARCHIVE, sourceUrl }));
  assert.equal(hash.get("url"), sourceUrl);
  assert.equal([...hash.keys()].join(","), "view,url,ts");
});

test("時刻は UTC の 14 桁にそろえる（時差のある書き方でも）", () => {
  assert.equal(replaywebTs("2026-11-03T07:31:09.894Z"), "20261103073109");
  assert.equal(replaywebTs("2026-11-03T16:31:09+09:00"), "20261103073109");
});

test("時刻か URL が無ければ、いままでどおりページ一覧を開く", () => {
  const list = `${ORIGIN}/?source=%2Fwacz%2Ftask-a_corr-b.wacz`;
  assert.equal(replaywebHref(ORIGIN, { ...ARCHIVE, sourceUrl: undefined }), list);
  assert.equal(replaywebHref(ORIGIN, { ...ARCHIVE, sourceUrl: "" }), list);
  assert.equal(replaywebHref(ORIGIN, { ...ARCHIVE, capturedAt: null }), list);
  assert.equal(replaywebHref(ORIGIN, { ...ARCHIVE, capturedAt: "いつか" }), list);
  assert.equal(replaywebTs(null), undefined);
});

test("WACZ の鍵も合本と同じ綴り: 区切りごとに符号にした path を、source の値としてもう 1 度符号にする", () => {
  const href = replaywebHref(ORIGIN, { ...ARCHIVE, objectKey: "a b/c.wacz" });
  assert.ok(href.startsWith(`${ORIGIN}/?source=%2Fwacz%2Fa%2520b%2Fc.wacz#`), href);
  assert.equal(new URL(href).searchParams.get("source"), "/wacz/a%20b/c.wacz");
});

// ── クロールの合本（CAPTURE-54）。capture-ledger の `replayBundle` とページの行の `capturedAt`・`bundledRev` から組む ──────────

const CRAWL = "5b0c0009-6a1e-4000-8000-000000000009";
/** capture-ledger の行の `replayBundle`（書けたバージョン r2）。 */
const BUNDLE = {
  key: `org/acme/crawls/${CRAWL}/r2/replay.json`,
  rev: 2,
  pages: 6,
  builtAt: "2026-10-12T08:41:20.000Z",
  error: null,
};
/** 1 度も書けず、失敗だけの `replayBundle`。 */
const NEVER_WRITTEN = {
  key: null,
  rev: null,
  pages: null,
  builtAt: null,
  error: "could not write r1 to the store: The specified bucket does not exist",
};
/** ページの行（WACZ が r1 で合本に入った）。 */
const PAGE = { id: "1201", url: "https://site.test/search?q=個人情報", capturedAt: "2026-10-12T08:40:00.000Z", bundledRev: 1 };

const sourceOf = (href) => new URL(href).searchParams.get("source");

test("合本の鍵の / は区切りのまま、path ごと source の値として符号にする（クロールの行は一覧を開く）", () => {
  const href = replayBundleHref(ORIGIN, BUNDLE);
  assert.equal(href, `${ORIGIN}/?source=%2Fwacz%2Forg%2Facme%2Fcrawls%2F${CRAWL}%2Fr2%2Freplay.json#view=pages`);
  assert.equal(sourceOf(href), `/wacz/org/acme/crawls/${CRAWL}/r2/replay.json`);
});

/**
 * ReplayWeb.page の読み方で、行き先から保管庫の鍵の区切りを取り出す。ReplayWeb.page（wabac）が `source` の値を 1 度解き、
 * replayweb-player が `/wacz/` の後ろを区切りごとに 1 度だけ解く（replayweb-player の docs/replay-bundle.md の「`/wacz/` の鍵の綴り」）。
 */
const keySegmentsOf = (href) => {
  const source = sourceOf(href);
  assert.ok(source.startsWith("/wacz/"), source);
  return source.slice("/wacz/".length).split("/").map(decodeURIComponent);
};

test("% を含む鍵は、source を 1 度解いて path を区切りごとに 1 度解くと元の鍵に戻る（3 つの組み立て役とも）", () => {
  // BrowserHive はラベルを百分率の符号で鍵に入れる（replayweb-player の docs の例に、空白・日本語・/ の入ったラベルを足した）。
  // 鍵の中の %2F は区切りではない —— 区切りの数まで元の鍵と同じかを見る
  const wacz = "org/acme/2026-11/a_c1_hello%20world%2F%E3%83%A9%E3%83%B3%E3%83%97.wacz";
  const bundle = "org/a%2Fb c/crawls/x%25y/r1/replay.json";
  const hit = {
    stage: "after-capture-scripts",
    url: "urn:browserhive:snapshot:after-behaviors:https://shop.test/result",
    objectKey: wacz,
    sourceUrl: "https://shop.test/search?q=lamp",
    capturedAt: "2026-11-04T13:58:20.974Z",
  };
  const cases = [
    ["アーカイブの行（replaywebHref）", replaywebHref(ORIGIN, { ...ARCHIVE, objectKey: wacz }), wacz],
    ["アーカイブの行・一覧（replaywebHref）", replaywebHref(ORIGIN, { ...ARCHIVE, objectKey: wacz, capturedAt: null }), wacz],
    ["検索の写しの行（hitReplaywebHref）", hitReplaywebHref(ORIGIN, hit), wacz],
    ["検索の写しの行・一覧（hitReplaywebHref）", hitReplaywebHref(ORIGIN, { ...hit, capturedAt: "" }), wacz],
    ["検索の文書の行（hitReplaywebHref）", hitReplaywebHref(ORIGIN, { ...hit, stage: null }), wacz],
    ["クロールの行（replayBundleHref）", replayBundleHref(ORIGIN, { ...BUNDLE, key: bundle, rev: 1 }), bundle],
    ["ページの行（replayBundleHref）", replayBundleHref(ORIGIN, { ...BUNDLE, key: bundle, rev: 1 }, PAGE), bundle],
  ];
  for (const [name, href, key] of cases) assert.deepEqual(keySegmentsOf(href), key.split("/"), name);
});

test("source は replayweb-player と同じ origin の path で、.json で終わる（ReplayWeb.page は拡張子で合本と読む）", () => {
  for (const href of [replayBundleHref(ORIGIN, BUNDLE), replayBundleHref(ORIGIN, BUNDLE, PAGE)]) {
    const url = new URL(href);
    assert.equal(url.origin, ORIGIN);
    assert.equal(url.pathname, "/");
    assert.deepEqual([...url.searchParams.keys()], ["source"]);
    assert.ok(sourceOf(href).startsWith("/wacz/"), href);
    assert.ok(sourceOf(href).endsWith(".json"), href);
  }
});

test("ページは、合本の中で撮った時刻に直に開く（source はクロールの行と同じ）", () => {
  const href = replayBundleHref(ORIGIN, BUNDLE, PAGE);
  const hash = hashOf(href);
  assert.deepEqual([...hash.keys()], ["view", "url", "ts"]);
  assert.equal(hash.get("view"), "replay");
  assert.equal(hash.get("url"), PAGE.url);
  assert.equal(hash.get("ts"), "20261012084000");
  assert.equal(sourceOf(href), sourceOf(replayBundleHref(ORIGIN, BUNDLE)));
});

test("capture-ledger が合本を持たない行（replayBundle が null・欄の無い古い capture-ledger）には、行き先が無い", () => {
  assert.equal(replayBundleHref(ORIGIN, null), undefined);
  assert.equal(replayBundleHref(ORIGIN, undefined), undefined);
  assert.equal(replayBundleHref(ORIGIN, null, PAGE), undefined);
});

test("1 度も書けず失敗だけの行（key が無く error だけ）には行き先が無く、書けたバージョンの後の失敗なら前のバージョンを開く", () => {
  assert.equal(replayBundleHref(ORIGIN, NEVER_WRITTEN), undefined);
  assert.equal(replayBundleHref(ORIGIN, NEVER_WRITTEN, PAGE), undefined);
  const later = { ...BUNDLE, error: "could not write r3 to the store: socket hang up" };
  assert.equal(sourceOf(replayBundleHref(ORIGIN, later)), `/wacz/org/acme/crawls/${CRAWL}/r2/replay.json`);
});

test("ページの WACZ が capture-ledger の指すバージョンより後のバージョンに入ったなら（bundledRev > rev）、行き先が無い", () => {
  assert.equal(replayBundleHref(ORIGIN, BUNDLE, { ...PAGE, bundledRev: 3 }), undefined);
  assert.notEqual(replayBundleHref(ORIGIN, BUNDLE, { ...PAGE, bundledRev: 2 }), undefined, "指すバージョンで入った");
  assert.notEqual(replayBundleHref(ORIGIN, BUNDLE, { ...PAGE, bundledRev: 1 }), undefined, "前のバージョンで入った");
});

test("WACZ がどのバージョンにも入っていないページ（bundledRev が null）には、行き先が無い", () => {
  assert.equal(replayBundleHref(ORIGIN, BUNDLE, { ...PAGE, bundledRev: null }), undefined);
  // 欄の無い capture-ledger のページ
  assert.equal(replayBundleHref(ORIGIN, BUNDLE, { id: PAGE.id, url: PAGE.url }), undefined);
});

test("合本に入ったページでも、URL か撮った時刻が読めなければ合本の一覧を開く", () => {
  const list = replayBundleHref(ORIGIN, BUNDLE);
  assert.equal(replayBundleHref(ORIGIN, BUNDLE, { ...PAGE, capturedAt: null }), list);
  assert.equal(replayBundleHref(ORIGIN, BUNDLE, { ...PAGE, capturedAt: "いつか" }), list);
  assert.equal(replayBundleHref(ORIGIN, BUNDLE, { ...PAGE, url: "" }), list);
});

test("合本を書けなかった理由は 1 行で、capture-ledger の文のまま。書けたバージョンが在れば、前のバージョンを開くと添える", () => {
  assert.equal(replayBundleFailure(BUNDLE), undefined);
  assert.equal(replayBundleFailure(null), undefined);
  assert.equal(replayBundleFailure(undefined), undefined);
  assert.equal(
    replayBundleFailure({ ...BUNDLE, error: "could not write r3 to the store: socket hang up" }),
    "合本の新しいバージョンを書けませんでした（再生のリンクは前のバージョン r2 を開きます）: could not write r3 to the store: socket hang up",
  );
  assert.equal(
    replayBundleFailure(NEVER_WRITTEN),
    "合本を書けませんでした（再生で開けるバージョンはまだありません）: could not write r1 to the store: The specified bucket does not exist",
  );
});

// ── 2 つの再生（CAPTURE-102）─────────────────────────────────────────────────

const [REPLAYWEB, CAPTURE_PLAYER] = VIEWERS;

test("再生は 2 つで、ReplayWeb.page（replayweb-player）が先、Web Capture（capture-player）が後", () => {
  assert.deepEqual(
    VIEWERS.map((v) => [v.setting, viewerText(v)]),
    [
      ["replaywebPlayerOrigin", "ReplayWeb.page ↗"],
      ["capturePlayerOrigin", "Web Capture ↗"],
    ],
  );
});

test("2 つの再生の link は、同じ形の URL を違う origin に付ける", () => {
  const a = replaywebHref("http://127.0.0.1:8899", ARCHIVE);
  const b = replaywebHref("http://127.0.0.1:8897", ARCHIVE);
  assert.notEqual(a, b);
  assert.equal(b.replace("http://127.0.0.1:8897", "http://127.0.0.1:8899"), a);
});

// ── 途中のバージョン（CAPTURE-114）───────────────────────────────────────────────────

const FINISHED = "2026-10-12T08:41:20.000Z";
const beforeEnd = { ...BUNDLE, builtAt: "2026-10-12T08:40:50.000Z" };
const afterEnd = { ...BUNDLE, builtAt: "2026-10-12T08:41:20.144Z" };
const ended = (replayBundle) => ({ state: "succeeded", finishedAt: FINISHED, replayBundle });
const SOON = Date.parse(FINISHED) + 5_000;

test("走行中の行の合本は途中のバージョンで、字にバージョンの番号と「途中」を出す", () => {
  const running = { state: "running", finishedAt: null, replayBundle: { ...BUNDLE, rev: 1 } };
  assert.equal(isPartialBundle(running), true);
  assert.equal(replayBundleText(running, REPLAYWEB), "ReplayWeb.page r1（途中）↗");
  assert.equal(replayBundleText(running, CAPTURE_PLAYER), "Web Capture r1（途中）↗");
});

test("終わった行は、バージョンを書いた時刻が終わった時刻より前なら途中で、同じか後なら完成したバージョン", () => {
  assert.equal(isPartialBundle(ended(beforeEnd)), true);
  assert.equal(replayBundleText(ended(beforeEnd), REPLAYWEB), `ReplayWeb.page r${String(BUNDLE.rev)}（途中）↗`);
  assert.equal(isPartialBundle(ended(afterEnd)), false);
  assert.equal(replayBundleText(ended(afterEnd), REPLAYWEB), "ReplayWeb.page ↗");
  assert.equal(replayBundleText(ended(afterEnd), CAPTURE_PLAYER), "Web Capture ↗");
  assert.equal(isPartialBundle(ended({ ...BUNDLE, builtAt: FINISHED })), false, "同じ時刻は途中でない");
});

test("失敗で終わった行も、同じ決まりで途中かを言う", () => {
  assert.equal(isPartialBundle({ ...ended(beforeEnd), state: "failed" }), true);
  assert.equal(isPartialBundle({ ...ended(afterEnd), state: "failed" }), false);
});

test("開けるバージョンが無い行は、途中と言わない（link を出さない）", () => {
  for (const replayBundle of [null, undefined, NEVER_WRITTEN]) {
    assert.equal(isPartialBundle(ended(replayBundle)), false);
    assert.equal(isPartialBundle({ state: "running", finishedAt: null, replayBundle }), false);
  }
});

test("次のバージョンを書けなかった行は、前のバージョンを途中のバージョンとして開く", () => {
  const failedNext = ended({ ...beforeEnd, error: "could not write r3 to the store: socket hang up" });
  assert.equal(isPartialBundle(failedNext), true);
  assert.equal(sourceOf(replayBundleHref(ORIGIN, failedNext.replayBundle)), `/wacz/org/acme/crawls/${CRAWL}/r2/replay.json`);
});

test("終わった行は、最後のバージョンが見えるまで待つ。バージョンが古いか、まだ無いときだけ", () => {
  assert.equal(awaitsFinalBundle(ended(beforeEnd), SOON), true, "バージョンが古い");
  assert.equal(awaitsFinalBundle(ended(null), SOON), true, "1 段だけのクロールは、最初のバージョンがまだ無い");
  assert.equal(awaitsFinalBundle(ended(afterEnd), SOON), false, "最後のバージョンが見えた");
});

test("走行中の行は、最後のバージョンを待つ行に数えない（別に速く引いている）", () => {
  assert.equal(awaitsFinalBundle({ state: "running", finishedAt: null, replayBundle: BUNDLE }, SOON), false);
});

test("capture-ledger が書けなかったと言っている行は、待たない", () => {
  assert.equal(awaitsFinalBundle(ended(NEVER_WRITTEN), SOON), false, "1 度も書けなかった");
  assert.equal(awaitsFinalBundle(ended({ ...beforeEnd, error: "socket hang up" }), SOON), false, "次のバージョンを書けなかった");
});

test("終わってから 1 分を過ぎた行は、待たない（来ないバージョンを速く引き続けない）", () => {
  const end = Date.parse(FINISHED);
  assert.equal(awaitsFinalBundle(ended(beforeEnd), end + 59_999), true);
  assert.equal(awaitsFinalBundle(ended(beforeEnd), end + 60_000), false);
  assert.equal(awaitsFinalBundle(ended(null), end + 60_000), false);
});

test("終わった時刻の読めない行は、待たない", () => {
  assert.equal(awaitsFinalBundle({ state: "succeeded", finishedAt: null, replayBundle: null }, SOON), false);
  assert.equal(awaitsFinalBundle({ state: "succeeded", replayBundle: null }, SOON), false);
});

// ── 英語の字（CAPTURE-294）。再生の名前（ReplayWeb.page・Web Capture）は訳さない ───────────────

test("英語: 途中のバージョンの link の字と、添える説明（説明は、引くときの言語で引く）", () => {
  const running = { state: "running", finishedAt: null, replayBundle: { ...BUNDLE, rev: 1 } };
  assert.equal(inEnglish(() => replayBundleText(running, REPLAYWEB)), "ReplayWeb.page r1 (mid-crawl) ↗");
  assert.equal(inEnglish(() => replayBundleText(running, CAPTURE_PLAYER)), "Web Capture r1 (mid-crawl) ↗");
  assert.equal(inEnglish(() => replayBundleText(ended(afterEnd), REPLAYWEB)), "ReplayWeb.page ↗");
  assert.equal(partialBundleNote(), "走行中に書いた途中のバージョンです。まだ入っていないページは Not Found になります");
  assert.equal(
    inEnglish(() => partialBundleNote()),
    "A mid-crawl version, written while the crawl was running. Pages not in it yet come up as Not Found",
  );
});

test("英語: 合本を書けなかった理由。capture-ledger の文は訳さない", () => {
  assert.equal(
    inEnglish(() => replayBundleFailure({ ...BUNDLE, error: "could not write r3 to the store: socket hang up" })),
    "A new version of the bundle could not be written (the viewer links open the previous version, r2): could not write r3 to the store: socket hang up",
  );
  assert.equal(
    inEnglish(() => replayBundleFailure(NEVER_WRITTEN)),
    "The bundle could not be written (there is no version a viewer can open yet): could not write r1 to the store: The specified bucket does not exist",
  );
});

/** 署名の 3 欄を足した合本（capture-ledger v0.74.0 から。CAPTURE-78）。 */
const signedBundle = (signedRev, signError = null) => ({ ...BUNDLE, signedRev, digestKey: signedRev === null ? null : `org/acme/crawls/${CRAWL}/r${String(signedRev)}/replay-digest.json`, signError });
const NOT_INSPECTED = "not signed: 1 archive(s) of the crawl are not inspected yet, so r2 may not hold every WACZ of it (rebuild once they can be read)";
/** 終わったクロールの行。指すバージョン（BUNDLE.builtAt）は終わった後に書いた最後のバージョン。 */
const done = (replayBundle) => ({ state: "succeeded", finishedAt: "2026-10-12T08:41:00.000Z", replayBundle });
/** 走行中の行。 */
const running = (replayBundle) => ({ state: "running", replayBundle });

test("合本の署名: 状態を字で見分ける。capture-ledger の理由は言い換えない", () => {
  // いまのバージョンに署名が在る
  assert.deepEqual(replayBundleSignature(done(signedBundle(2))), {
    state: "signed",
    kind: "ok",
    text: "合本 r2 に署名があります（capture-ledger が署名して検めた replay-digest.json）",
  });
  // 前のバージョンまでしか無い（指すバージョンに署名しなかった訳: 理由・途中のバージョン・分からない）
  assert.deepEqual(replayBundleSignature(done(signedBundle(1, NOT_INSPECTED))), {
    state: "older",
    kind: "warn",
    text: `署名があるのは前のバージョン r1 までです。r2 には署名がありません（理由: ${NOT_INSPECTED}）`,
  });
  assert.equal(
    replayBundleSignature(running(signedBundle(1))).text,
    "署名があるのは前のバージョン r1 までです。r2 には署名がありません（途中のバージョンには署名しません）",
  );
  assert.equal(
    replayBundleSignature(done(signedBundle(1))).text,
    "署名があるのは前のバージョン r1 までです。r2 には署名がありません（署名の設定の無い配備か、署名が入る前に書いたバージョンです）",
  );
  // 終わったのに無い
  assert.deepEqual(replayBundleSignature(done(signedBundle(null, "signature does not cover this hash"))), {
    state: "missing",
    kind: "warn",
    text: "終わったのに、合本に署名がありません: signature does not cover this hash",
  });
  // 署名する時でない: 途中のバージョン（走行中・終わった直後で最後のバージョンがまだ届いていない）
  assert.deepEqual(replayBundleSignature(running(signedBundle(null))), {
    state: "partial",
    kind: "muted",
    text: "途中のバージョン r2 には署名しません（capture-ledger が署名するのは、クロールが終わった後に書くバージョンだけです）",
  });
  const lastNotYet = { ...done(signedBundle(null)), finishedAt: "2026-10-12T08:42:00.000Z" };
  assert.equal(replayBundleSignature(lastNotYet).state, "partial");
  // 終わった後のバージョンで署名も理由も無い: 署名の設定の無い配備か、署名が入る前に書いたバージョン（言い切らない）
  assert.deepEqual(replayBundleSignature(done(signedBundle(null))), {
    state: "unsigned",
    kind: "muted",
    text: "このバージョン r2 に署名はありません（署名の設定の無い配備か、署名が入る前に書いたバージョンです）",
  });
  assert.equal(replayBundleSignature({ ...done(signedBundle(null)), state: "failed" }).state, "unsigned");
});

test("合本の署名: 言える事が無ければ言わない", () => {
  assert.equal(replayBundleSignature(done(null)), undefined);
  assert.equal(replayBundleSignature({ state: "succeeded" }), undefined);
  assert.equal(replayBundleSignature(done({ ...NEVER_WRITTEN, signedRev: null, signError: null })), undefined);
  // 署名の欄を持たない capture-ledger（v0.74.0 より前）の答え
  assert.equal(replayBundleSignature(done(BUNDLE)), undefined);
});

test("英語: 合本の署名の状態", () => {
  assert.equal(
    inEnglish(() => replayBundleSignature(done(signedBundle(2))).text),
    "Bundle r2 is signed (replay-digest.json, signed and checked by capture-ledger)",
  );
  assert.equal(
    inEnglish(() => replayBundleSignature(done(signedBundle(1, NOT_INSPECTED))).text),
    `Only the earlier version r1 is signed. r2 has no signature (reason: ${NOT_INSPECTED})`,
  );
  assert.equal(
    inEnglish(() => replayBundleSignature(done(signedBundle(null, "signature does not cover this hash"))).text),
    "The crawl is over, but the bundle has no signature: signature does not cover this hash",
  );
  assert.equal(
    inEnglish(() => replayBundleSignature(running(signedBundle(null))).text),
    "Mid-crawl version r2 is not signed (capture-ledger signs only versions written after the crawl ends)",
  );
  assert.equal(
    inEnglish(() => replayBundleSignature(done(signedBundle(null))).text),
    "Version r2 has no signature (a deployment without signing, or a version written before signing existed)",
  );
});

// ── 合本を 1 つの WACZ に包んで落とす（CAPTURE-33）──────────────────────────
const PACK_CRAWL = { crawlId: "3f2a1b2c-0000-4000-8000-000000000033", replayBundle: { key: "org/acme/crawls/x/r4/replay.json", rev: 4 } };

test("落とす行き先は workbench の中継で、バージョンを今指すバージョンに固める", () => {
  assert.deepEqual(packOf({ ...PACK_CRAWL, waczCount: 30 }), {
    href: "/api/crawls/3f2a1b2c-0000-4000-8000-000000000033/replay-bundle/wacz?rev=4",
    kind: "ok",
    count: 30,
  });
});

test("合本の無い行には、落とす link を出さない", () => {
  assert.equal(packOf({ ...PACK_CRAWL, replayBundle: null, waczCount: 3 }), undefined);
  assert.equal(packOf({ ...PACK_CRAWL, replayBundle: { error: "x" }, waczCount: 3 }), undefined);
});

test("本数で出し分ける: 100 本まではそのまま・300 本までは開くのが遅い・301 本からは落とせない", () => {
  assert.equal(PACK_SLOW, 100);
  assert.equal(PACK_LIMIT, 300);
  assert.equal(packOf({ ...PACK_CRAWL, waczCount: 100 }).kind, "ok");
  assert.equal(packOf({ ...PACK_CRAWL, waczCount: 101 }).kind, "slow");
  assert.equal(packOf({ ...PACK_CRAWL, waczCount: 300 }).kind, "slow");
  assert.equal(packOf({ ...PACK_CRAWL, waczCount: 301 }).kind, "too-many");
  // 一覧の外の行は数を持たない。断るかは capture-ledger が決める
  assert.equal(packOf(PACK_CRAWL).kind, "ok");
});

test("断られた訳は、状態ごとの字（413 は上限の数と、再生は今までどおり）", () => {
  assert.match(packRefusalText(413, 400), /300/);
  assert.match(packRefusalText(413, 400), /再生/);
  assert.match(packRefusalText(404, 3), /閲覧権限のない WACZ/);
  assert.match(packRefusalText(503, 3), /ほかの落とし/);
  assert.match(packRefusalText(500, 3), /500/);
  inEnglish(() => assert.match(packRefusalText(413, 400), /at most 300/));
});

test("1 つの WACZ: 落とす GET が断りの本文で答えたら、本文の error から訳を出す（HEAD の後に断られた時）", () => {
  assert.equal(packRefusalFromBody(JSON.stringify({ error: "busy", retryAfterSeconds: 30 }), 3), packRefusalText(503, 3));
  assert.equal(packRefusalFromBody(JSON.stringify({ error: "not found" }), 3), packRefusalText(404, 3));
  assert.equal(packRefusalFromBody(JSON.stringify({ error: "too many WACZ" }), 400), packRefusalText(413, 400));
  // 知らない error は、落とせなかったとだけ言う
  assert.equal(packRefusalFromBody(JSON.stringify({ error: "store and ledger disagree" }), 3), "落とせませんでした（—）");
  // error を持つ JSON でない（保存になった答えでも load を出す browser の空の本文・読めなかった）は、断りにしない
  for (const body of ["", "<html>", "sandbox: not a real WACZ", JSON.stringify({ ok: true }), "null"]) {
    assert.equal(packRefusalFromBody(body, 3), undefined);
  }
  // prototype の名を error に当てない
  assert.equal(packRefusalFromBody(JSON.stringify({ error: "constructor" }), 3), "落とせませんでした（—）");
});
