/**
 * クロールの行を開いたときの「規則が何を決めたか」（`public/decisions.js`）。capture-ledger の
 * `GET /api/crawls/:id/decisions` の答え（capture-ledger v0.62.0 の形）を数え直すだけ。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import { dropsOf, fetchesOf, inspectHref, overriddenOf, robotsLinesOf, ruleTallies } from "../public/decisions.js";
import { robotsFetchText, robotsLineText, robotsMatchNote, robotsTxtHead, robotsTxtLines, robotsTxtPath } from "../public/robots.js";
import { count } from "../public/format.js";
import { setLang, t } from "../public/i18n.js";

/** 英語で 1 つ試し、終わりに日本語へ戻す（ほかの試験は日本語を期待する）。 */
const inEnglish = (fn) => {
  setLang("en");
  try {
    return fn();
  } finally {
    setLang("ja");
  }
};

const RULES = [
  { skip: "skipped.invalid" },
  { skip: "tracker.third-site.test" },
  { follow: "same-host" },
  { capture: "any" },
];
const row = (depth, rule, action, hostname, links, sample) => ({
  depth,
  rule,
  action,
  hostname,
  links,
  samples: [sample],
});
const DECIDED = [
  row(1, 1, "skip", "skipped.invalid", 1, "http://skipped.invalid/page"),
  row(1, 3, "follow", "capture-fixtures.capture-ledger", 1, "http://capture-fixtures.capture-ledger:8080/links/leaf/1"),
  row(1, 4, "capture", "outside.invalid", 1, "http://outside.invalid/page"),
  row(2, 1, "skip", "skipped.invalid", 2, "http://skipped.invalid/a"),
  row(2, 0, "skip", "nowhere.invalid", 1, "http://nowhere.invalid/"),
];

test("規則ごとの数は段を跨いで足し、0 回の規則も行にし、どれにも当たらない物を最後に置く", () => {
  assert.deepEqual(ruleTallies(RULES, DECIDED), [
    { rule: 1, action: "skip", pattern: "skipped.invalid", links: 3 },
    { rule: 2, action: "skip", pattern: "tracker.third-site.test", links: 0 },
    { rule: 3, action: "follow", pattern: "same-host", links: 1 },
    { rule: 4, action: "capture", pattern: "any", links: 1 },
    { rule: 0, action: "skip", pattern: "", links: 1 },
  ]);
});

test("どれにも当たらない物が無ければ、その行は足さない", () => {
  assert.equal(ruleTallies(RULES, DECIDED.filter((r) => r.rule !== 0)).length, RULES.length);
});

test("落とした物は、規則とホスト名ごとに段を跨いで足し、robots.txt の分を後ろに。辿った物と撮るだけは入れない", () => {
  const robots = [{ hostname: "capture-fixtures.capture-ledger", pages: 1, samples: ["http://capture-fixtures.capture-ledger:8080/links/hidden"] }];
  assert.deepEqual(dropsOf(DECIDED, robots), [
    { why: 1, hostname: "skipped.invalid", links: 3, sample: "http://skipped.invalid/page" },
    { why: 0, hostname: "nowhere.invalid", links: 1, sample: "http://nowhere.invalid/" },
    { why: "robots", hostname: "capture-fixtures.capture-ledger", links: 1, sample: "http://capture-fixtures.capture-ledger:8080/links/hidden", lines: [] },
  ]);
});

test("robots.txt を例外で外して撮った物は、例外とホスト名ごとの行のまま（例は最初の 1 本）。落とした物には混ぜない", () => {
  const robotsOverridden = [
    { exemptionId: "12", hostname: "site.test", pages: 3, failed: 2, samples: ["https://site.test/private/a", "https://site.test/private/b"] },
    { exemptionId: "12", hostname: "www.site.test", pages: 1, failed: 0, samples: [] },
    // failed の無い行（欄を足す前の答え）は 0
    { exemptionId: "15", hostname: "site.test", pages: 2, samples: ["https://site.test/members/"] },
  ];
  // pages は撮れた数、failed は外して撮りに行き撮れなかった数（pages に足さない）
  assert.deepEqual(overriddenOf(robotsOverridden), [
    { exemptionId: "12", hostname: "site.test", pages: 3, failed: 2, sample: "https://site.test/private/a", lines: [] },
    { exemptionId: "12", hostname: "www.site.test", pages: 1, failed: 0, sample: "", lines: [] },
    { exemptionId: "15", hostname: "site.test", pages: 2, failed: 0, sample: "https://site.test/members/", lines: [] },
  ]);
  // 欄の無い答え（capture-ledger v0.117.0 より前）と空の並びは、何も出さない
  assert.deepEqual(overriddenOf(undefined), []);
  assert.deepEqual(overriddenOf([]), []);
  // 落とした物は、外して撮った物を数えない（robots の行だけ）
  assert.deepEqual(dropsOf([], [{ hostname: "site.test", pages: 1, samples: ["https://site.test/admin/"] }]), [
    { why: "robots", hostname: "site.test", links: 1, sample: "https://site.test/admin/", lines: [] },
  ]);
});

test("robots.txt で落とした行は、例外の上限で止まった数（limited）が 1 以上のときだけ、それを持つ", () => {
  const robots = (limited) => [{ hostname: "site.test", pages: 3, ...(limited === undefined ? {} : { limited }), samples: ["https://site.test/admin/"] }];
  const plain = { why: "robots", hostname: "site.test", links: 3, sample: "https://site.test/admin/", lines: [] };
  // limited は pages に含まれる（数は足さない）
  assert.deepEqual(dropsOf([], robots(2)), [{ ...plain, limited: 2 }]);
  assert.deepEqual(dropsOf([], robots(0)), [plain]);
  // 欄の無い答え（capture-ledger v0.117.0 より前）
  assert.deepEqual(dropsOf([], robots(undefined)), [plain]);
});

test("外した束の行ごとの数は、撮れなかった物も数える字（束の「N 本」と分ける）", () => {
  assert.equal(t("crawls.decided.liftedUrls", { n: 3 }), "外した 3 本（撮れなかった物も）");
  assert.equal(inEnglish(() => t("crawls.decided.liftedUrls", { n: 1 })), "1 URL lifted (failed ones too)");
});

test("開いた行の字: 「うち上限で止まった N」と「撮れなかった N」", () => {
  assert.equal(t("crawls.decided.limited", { n: 1204 }), "うち上限で止まった 1,204");
  assert.equal(t("crawls.decided.overriddenFailed", { n: 2 }), "撮れなかった 2");
  assert.equal(inEnglish(() => t("crawls.decided.limited", { n: 1 })), "1 of them stopped by the limit");
  assert.equal(inEnglish(() => t("crawls.decided.overriddenFailed", { n: 2 })), "2 failed");
});

test("Windmill の走らせる画面は、hash に JSON の引数を置いて開く（id は全部）", () => {
  const href = inspectHref("http://127.0.0.1:8000", "crawler", "5b0c0007-6a1e-4000-8000-000000000007");
  assert.equal(
    href,
    "http://127.0.0.1:8000/scripts/get/f/waggle/inspect_crawl?workspace=crawler" +
      "#crawl=%225b0c0007-6a1e-4000-8000-000000000007%22",
  );
  // hash の値を戻すと、Windmill が読む JSON の文字列になる
  const value = decodeURIComponent(new URL(href).hash.slice("#crawl=".length));
  assert.equal(JSON.parse(value), "5b0c0007-6a1e-4000-8000-000000000007");
});

// ── 開いた行の字（app.js が描く。CAPTURE-294）。数は count() の字のまま、英語は単数と複数を言い分ける ───────

test("規則ごとの数と落とした物の数は「N 本」。英語は URL の単数と複数", () => {
  const urls = (n) => t("crawls.decided.urls", { n });
  assert.deepEqual([0, 1, 1204].map(urls), ["0 本", "1 本", "1,204 本"]);
  assert.deepEqual(inEnglish(() => [0, 1, 2, 1204].map(urls)), ["0 URLs", "1 URL", "2 URLs", "1,204 URLs"]);
});

test("走らせたものの行: 登録済みはバージョンと phase、そのクロール専用の物は phase と大きさ（phase は訳さない）", () => {
  const inline = (n) => t("crawls.detail.inline", { phase: "behavior", n });
  assert.equal(inline(1589), "このクロール専用・behavior・1,589 バイト");
  assert.equal(inEnglish(() => inline(1)), "your script · behavior · 1 byte");
  assert.equal(inEnglish(() => inline(1589)), "your script · behavior · 1,589 bytes");
  assert.equal(t("crawls.detail.registered", { version: 2, phase: "preload" }), "登録 v2・preload");
  assert.equal(inEnglish(() => t("crawls.detail.registered", { version: 2, phase: "preload" })), "registered v2 · preload");
});

// ── robots.txt の当たった行と、読んだ結果（CAPTURE-475。capture-ledger v0.136.0 の形）────────────────

const FIXTURES = "http://web-fixtures.capture-ledger:8080";
const HIDDEN_LINE = { line: 3, rule: "Disallow: /links/hidden", groupLine: 1, agents: "User-agent: *", token: "*" };

test("robots.txt の束は、当たった行ごとの数を lines に持つ（並びは capture-ledger のまま、例は最初の 1 本）", () => {
  const robots = [
    {
      hostname: "web-fixtures.capture-ledger",
      pages: 4,
      samples: [`${FIXTURES}/links/hidden`],
      lines: [
        { ...HIDDEN_LINE, pages: 1, samples: [`${FIXTURES}/links/hidden`] },
        { line: -1, rule: null, groupLine: null, agents: null, token: "*", pages: 2, samples: ["https://web-fixtures.capture-ledger:8080/x"] },
        { line: null, rule: null, groupLine: null, agents: null, token: null, pages: 1, samples: [] },
      ],
    },
  ];
  assert.deepEqual(dropsOf([], robots)[0]?.lines, [
    { ...HIDDEN_LINE, bodySha256: null, pages: 1, sample: `${FIXTURES}/links/hidden` },
    { line: -1, rule: null, groupLine: null, agents: null, token: "*", bodySha256: null, pages: 2, sample: "https://web-fixtures.capture-ledger:8080/x" },
    { line: null, rule: null, groupLine: null, agents: null, token: null, bodySha256: null, pages: 1, sample: "" },
  ]);
  // 外して撮った物も同じ形
  assert.deepEqual(
    overriddenOf([{ exemptionId: "7", hostname: "h", pages: 1, failed: 1, samples: ["u"], lines: [{ ...HIDDEN_LINE, pages: 2, samples: ["u"] }] }])[0]?.lines,
    [{ ...HIDDEN_LINE, bodySha256: null, pages: 2, sample: "u" }],
  );
  // 欄の無い束（v0.136.0 より前）は空
  assert.deepEqual(robotsLinesOf({ hostname: "h", pages: 1, samples: [] }), []);
});

test("当たった行の字: 番号と字、組の頭の行と照らした名。-1 と記録の無い行は組を持たない", () => {
  assert.deepEqual(robotsLineText(HIDDEN_LINE), {
    head: "3 行目 Disallow: /links/hidden",
    note: "組 1 行目 User-agent: *・照らした名 *",
  });
  // 組の User-agent の行が 2 行以上なら、 / で継ぐ
  assert.equal(robotsLineText({ ...HIDDEN_LINE, agents: "User-agent: a\nUser-agent: b" }).note, "組 1 行目 User-agent: a / User-agent: b・照らした名 *");
  assert.deepEqual(robotsLineText({ line: -1, token: "*" }), { head: "当たった行なし（robots.txt と scheme の違う URL）", note: "" });
  assert.deepEqual(robotsLineText({ line: null }), { head: "記録なし（このバージョンより前）", note: "" });
  assert.deepEqual(inEnglish(() => robotsLineText({ ...HIDDEN_LINE, line: 1204 })), {
    head: "line 1,204: Disallow: /links/hidden",
    note: "group at line 1: User-agent: * · matched as *",
  });
});

test("ページの結末に添える字は、当たった行の番号と字だけ。robotsMatch の無いページは undefined", () => {
  assert.equal(robotsMatchNote({ robotsMatch: HIDDEN_LINE }), "（3 行目 Disallow: /links/hidden）");
  assert.equal(robotsMatchNote({ robotsMatch: null }), undefined);
  assert.equal(robotsMatchNote({}), undefined);
});

test("robots.txt を読んだ結果の字と扱い。読めずに全部撮った時は bad、読まなかった時は warn", () => {
  const read = (outcome, httpStatus) => robotsFetchText({ outcome, httpStatus });
  assert.deepEqual(read("fetched", 200), { said: "取れた（200）", treatment: "規則のとおり", kind: undefined });
  assert.deepEqual(read("missing", 404), { said: "無かった（HTTP 404）", treatment: "制限なし（RFC 9309 のとおり）", kind: undefined });
  assert.deepEqual(read("server-error", 503), { said: "読めなかった（HTTP 503）", treatment: "制限なしとして撮った", kind: "bad" });
  assert.deepEqual(read("unreachable", null), { said: "届かなかった（時間切れ・接続の失敗）", treatment: "制限なしとして撮った", kind: "bad" });
  assert.deepEqual(read("not-read", null), { said: "読まなかった（設定）", treatment: "robots.txt を見ずに撮った", kind: "warn" });
  // 知らない結果は capture-ledger の字のまま
  assert.deepEqual(read("later", null), { said: "later", treatment: "", kind: undefined });
  assert.equal(inEnglish(() => read("server-error", 503).said), "Could not be read (HTTP 503)");
});

test("読んだ結果は、段とホストの並びのまま。欄の無い答え（v0.136.0 より前）は空", () => {
  const robotsFetches = [
    { depth: 0, hostname: "web-fixtures.capture-ledger", origin: FIXTURES, outcome: "fetched", httpStatus: 200, fetchedAt: "2026-12-26T10:00:00.000Z", userAgent: "UA", token: "*" },
    { depth: 1, hostname: "down.test", origin: "https://down.test", outcome: "unreachable", httpStatus: null, fetchedAt: "2026-12-26T10:00:01.000Z", userAgent: "UA", token: "*" },
  ];
  assert.deepEqual(fetchesOf(robotsFetches), [
    {
      depth: 0,
      hostname: "web-fixtures.capture-ledger",
      origin: FIXTURES,
      outcome: "fetched",
      httpStatus: 200,
      fetchedAt: "2026-12-26T10:00:00.000Z",
      token: "*",
      // v0.137.0 より前の答えには本文の欄が無い
      bodySha256: null,
      bodyBytes: null,
      truncated: null,
    },
    {
      depth: 1,
      hostname: "down.test",
      origin: "https://down.test",
      outcome: "unreachable",
      httpStatus: null,
      fetchedAt: "2026-12-26T10:00:01.000Z",
      token: "*",
      bodySha256: null,
      bodyBytes: null,
      truncated: null,
    },
  ]);
  assert.deepEqual(fetchesOf(undefined), []);
});

// ── 撮った時の robots.txt の全文（CAPTURE-475 の段 2。capture-ledger v0.137.0 の形）────────────────

const BODY = "# fixtures\r\nUser-agent: a\nCrawl-delay: 3\nUser-agent: *\nDisallow: /links/hidden\nDisallow: /exempt/\n";

test("全文の行: robots-parser と同じ分け方で、当たった行と組の User-agent の行に印（間の Crawl-delay とコメントには付けない）", () => {
  const match = { line: 5, groupLine: 2, agents: "User-agent: a\nUser-agent: *" };
  assert.deepEqual(robotsTxtLines(BODY, match), [
    { n: 1, text: "# fixtures", kind: undefined },
    { n: 2, text: "User-agent: a", kind: "group" },
    { n: 3, text: "Crawl-delay: 3", kind: undefined },
    { n: 4, text: "User-agent: *", kind: "group" },
    { n: 5, text: "Disallow: /links/hidden", kind: "hit" },
    { n: 6, text: "Disallow: /exempt/", kind: undefined },
  ]);
  // 全文を開いた時（当たった行が無い）は印を付けない。終わりの改行の後の空の行は出さない
  assert.ok(robotsTxtLines(BODY, undefined).every((line) => line.kind === undefined));
  assert.equal(robotsTxtLines(BODY, undefined).length, 6);
  assert.deepEqual(robotsTxtLines("", undefined), [{ n: 1, text: "", kind: undefined }]);
});

test("全文の頭の 1 行と、本文のエンドポイント", () => {
  const read = { depth: 1, origin: FIXTURES, fetchedAt: "2026-12-26T10:00:00.000Z", httpStatus: 200, token: "*", truncated: false, bodyBytes: 72 };
  const head = robotsTxtHead(read);
  assert.ok(head.startsWith(`${FIXTURES}/robots.txt — 段 1・`), head);
  assert.ok(head.endsWith("に取った・HTTP 200・照らした名 *"), head);
  assert.ok(robotsTxtHead({ ...read, truncated: true, bodyBytes: 700_000 }).endsWith("・500 KiB で切った（元は 700,000 バイト）"));
  // 当たった行から開いた時は段を出さない（束は段を跨ぐ）
  const anyLevel = robotsTxtHead(read, false);
  assert.ok(anyLevel.startsWith(`${FIXTURES}/robots.txt — `) && !anyLevel.includes("段"), anyLevel);
  assert.equal(robotsTxtPath("5b0c0004-x", "a".repeat(64)), `/api/crawls/5b0c0004-x/robots-txt/${"a".repeat(64)}`);
});
