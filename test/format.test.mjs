/**
 * workbench が state をどう言葉にするか。
 *
 * **ここが嘘をつくと、workbench 全体が嘘になる。** 実機の 68 本のうち 41 本は「成功」だが
 * 打ち切りだった —— `state` だけを描く実装は、その 41 本を取り違える。
 */
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  resendOf, forgetMissing, linksNoteOf, linksOf, secretArchiveOf, stateOf, took } from "../public/format.js";

const crawl = (state, stopReason, pagesFailed = 0) => ({ state, stopReason, pagesFailed });

test("成功は「成功」と言い、完走と打ち切りを言い分ける", () => {
  assert.equal(stateOf(crawl("succeeded", "completed")).text, "成功・完走");
  assert.equal(stateOf(crawl("succeeded", "max_depth")).text, "成功・打ち切り (深さ)");
  assert.equal(stateOf(crawl("succeeded", "max_pages")).text, "成功・打ち切り (枚数)");
  // 色も分ける —— 完走だけが緑。
  assert.equal(stateOf(crawl("succeeded", "completed")).kind, "ok");
  assert.equal(stateOf(crawl("succeeded", "max_depth")).kind, "warn");
});

test("辿るよう頼んだのにリンクが無かったクロールは「成功・リンクなし」と言い、緑にしない", () => {
  assert.deepEqual(stateOf(crawl("succeeded", "no_links")), { text: "成功・リンクなし", kind: "warn" });
  assert.equal(stateOf(crawl("succeeded", "no_links", 1)).text, "一部成功・リンクなし・1 枚取れず");
});

test("知らない stopReason は、そのまま見せる（緑にしない）", () => {
  const odd = stateOf(crawl("succeeded", "なにか新しい理由"));
  assert.equal(odd.text, "成功 (なにか新しい理由)");
  assert.notEqual(odd.kind, "ok");
});

test("取れなかったページがあれば「一部成功」と言って数を添え、全部を辿っても緑にしない", () => {
  assert.deepEqual(stateOf(crawl("succeeded", "completed", 2)), {
    text: "一部成功・完走・2 枚取れず",
    kind: "warn",
  });
  assert.equal(stateOf(crawl("succeeded", "max_depth", 1)).text, "一部成功・打ち切り (深さ)・1 枚取れず");
  assert.equal(stateOf(crawl("succeeded", "max_pages", 3)).text, "一部成功・打ち切り (枚数)・3 枚取れず");
  assert.equal(stateOf(crawl("succeeded", "なにか新しい理由", 1)).text, "一部成功 (なにか新しい理由)・1 枚取れず");
});

test("取れなかったページが無ければ、緑の「成功・完走」", () => {
  assert.deepEqual(stateOf(crawl("succeeded", "completed", 0)), { text: "成功・完走", kind: "ok" });
});

test("リンクの数は、1 枚でも撮れていれば数のまま（0 も 0 と言う）", () => {
  assert.equal(linksOf({ pagesCaptured: 1, pagesDiscovered: 47 }), "47");
  assert.equal(linksOf({ pagesCaptured: 1, pagesDiscovered: 0 }), "0");
});

test("1 枚も撮れていなければ、リンクの数は − で、0 本だったとは言わない", () => {
  assert.equal(linksOf({ pagesCaptured: 0, pagesDiscovered: 0 }), "−");
});

test("深さ 0 のクロールは、理由によらず「成功・このページだけ」と言い、打ち切りと言わない", () => {
  // 辿らないと頼んだのだから、リンクが残っていても（max_depth）打ち切りではない
  const page = (stopReason, pagesFailed = 0) => ({ ...crawl("succeeded", stopReason, pagesFailed), maxDepth: 0 });
  assert.deepEqual(stateOf(page("max_depth")), { text: "成功・このページだけ", kind: "ok" });
  assert.deepEqual(stateOf(page("completed")), { text: "成功・このページだけ", kind: "ok" });
  // 取れなかった数は添え、緑にしない
  assert.deepEqual(stateOf(page("completed", 1)), { text: "一部成功・このページだけ・1 枚取れず", kind: "warn" });
});

test("深さが 1 以上なら、打ち切りと完走を言い分けたまま", () => {
  const followed = (stopReason) => ({ ...crawl("succeeded", stopReason), maxDepth: 1 });
  assert.equal(stateOf(followed("max_depth")).text, "成功・打ち切り (深さ)");
  assert.equal(stateOf(followed("completed")).text, "成功・完走");
});

test("深さ 0 でも、走行中と失敗はそのまま", () => {
  assert.equal(stateOf({ ...crawl("running", null), maxDepth: 0 }).text, "走行中");
  assert.equal(stateOf({ ...crawl("failed", "failed"), maxDepth: 0 }).text, "失敗");
});

test("走行中と失敗は stopReason を見ず、取れなかった数も添えない", () => {
  assert.equal(stateOf(crawl("running", null, 2)).text, "走行中");
  assert.equal(stateOf(crawl("failed", "failed", 2)).text, "失敗");
});

test("走行中は「いままで」を出す —— finishedAt の null は時間が無いことではない", () => {
  const started = "2026-09-21T00:00:00.000Z";
  const now = new Date("2026-09-21T00:00:42.000Z").getTime();
  assert.equal(took({ startedAt: started, finishedAt: null }, now), "42s");
});

test("90 秒を超えたら分で言う", () => {
  assert.equal(
    took({ startedAt: "2026-09-21T00:00:00.000Z", finishedAt: "2026-09-21T00:02:05.000Z" }),
    "2m 5s",
  );
});

test("知らない severity を「問題なし」に倒さない", async () => {
  const { severityKind } = await import("../public/format.js");
  assert.equal(severityKind("error"), "bad");
  assert.equal(severityKind("warning"), "warn");
  assert.equal(severityKind("info"), "muted");
  // 検証器が新しく言い始めたことを、黙って緑にしない。
  assert.notEqual(severityKind("なにか新しい severity"), "ok");
});

/**
 * 報告がどの条件で作られたか。**バージョンは報告のまま出す** —— 2026-09-26 まで、workbench は
 * 検証器のバージョンを出していなかった。v0.28.1 の daemon が 2 日動いていても、どの報告からも
 * 分からなかった。
 */
test("報告を作った検証器のバージョンと profile を、報告のまま出す", async () => {
  const { judgedUnder } = await import("../public/format.js");
  assert.deepEqual(
    judgedUnder({ validatorVersion: "0.31.0+3.gabcdef1", profile: { name: "browserhive" } }),
    ["wacz-validator 0.31.0+3.gabcdef1", "profile browserhive"],
  );
});

/**
 * **`stats` は best-effort で、無いことがある** —— WARC が統計を取れないほど壊れていても、
 * そう言う報告は出す (wacz-validator の約束)。workbench は在るものとして読み、無い報告では
 * 検証の行ごと「検証できず」に落ちていた。
 */
test("stats の無い報告でも、行を落とさない", async () => {
  const { statsOf } = await import("../public/format.js");
  assert.deepEqual(statsOf({}), []);
  assert.deepEqual(
    statsOf({ stats: { warcRecordCount: 3, hosts: ["a.test", "b.test"] } }),
    ["WARC 3 レコード", "a.test, b.test"],
  );
  assert.deepEqual(statsOf({ stats: { warcRecordCount: 0 } }), ["WARC 0 レコード"]);
});

test("一覧から消えた id だけを、覚えた答えから忘れる", () => {
  const map = new Map([["a", 1], ["b", 2], ["c", 3]]);
  forgetMissing(map, ["a", "c", "z"]);
  assert.deepEqual([...map.keys()], ["a", "c"]);
});

test("シークレットを WARC に残すか: keep は残す（warn）、null は隠す（*** とバージョンの注記は title）、archive を返さない capture-ledger の行は何も言わない", () => {
  assert.deepEqual(secretArchiveOf("keep"), {
    text: "WARC に残す（keep）",
    kind: "warn",
    title: "値は WARC の通信の記録（request・response・metadata と、その URL）に値のまま残る",
  });
  const hidden = secretArchiveOf(null);
  assert.equal(hidden.text, "WARC で隠す");
  assert.equal(hidden.kind, "muted");
  assert.match(hidden.title, /\*\*\* に置き換わる/);
  // capture-ledger は v29 より前の取り込みの行にも null を返す。隠したとは言い切らない
  assert.match(hidden.title, /BrowserHive v29\.0\.0 から/);
  assert.equal(secretArchiveOf(undefined), undefined);
});

test("知らない archive は、隠す・残すのどちらにも倒さず、そのまま見せる", () => {
  assert.deepEqual(secretArchiveOf("sealed"), { text: "WARC: sealed", kind: "warn" });
});

test("段の送り直し: 1 回で受け取られた段には何も言わない（dispatch の無い答えも）", () => {
  assert.equal(resendOf({ depth: 0, state: "reported", attempts: 1, lastError: null }), undefined);
  assert.equal(resendOf(null), undefined);
  assert.equal(resendOf(undefined), undefined);
});

test("段の送り直し: 送り直した回数は送った回数の 1 つ少ない数。最後の誤りも運ぶ", () => {
  assert.deepEqual(
    resendOf({ depth: 1, state: "accepted", attempts: 4, lastError: "crawl webhook → 502" }),
    { text: "段 1 を Windmill に送り直し 3 回", kind: "warn", error: "crawl webhook → 502" },
  );
});

test("段の送り直し: 諦めた段は「諦めた」と言い、赤", () => {
  assert.deepEqual(
    resendOf({
      depth: 2,
      state: "abandoned",
      attempts: 21,
      lastError: "The operation was aborted due to timeout",
    }),
    {
      text: "段 2 を Windmill に渡せず諦めた（21 回送った）",
      kind: "bad",
      error: "The operation was aborted due to timeout",
    },
  );
});

test("リンクの数の但し書き: 記録の無いクロールの数は延べだと言う。記録の在る行・数の無い行・欄の無い答えには付けない", () => {
  assert.match(linksNoteOf({ pagesCaptured: 30, pagesDiscovered: 62, linksRecorded: false }), /^延べの数/);
  assert.equal(linksNoteOf({ pagesCaptured: 30, pagesDiscovered: 60, linksRecorded: true }), undefined);
  // 1 枚も撮れていない行は `−` なので、但し書きも要らない
  assert.equal(linksNoteOf({ pagesCaptured: 0, pagesDiscovered: 0, linksRecorded: false }), undefined);
  // 欄を返さない古い capture-ledger: 分からないので何も言わない
  assert.equal(linksNoteOf({ pagesCaptured: 30, pagesDiscovered: 62 }), undefined);
});

// ── URL の欄の 2 行（CAPTURE-404・試作）──
import { siteLinesOf, urlLinesOf } from "../public/format.js";

test("URL は、上の行が path と query、下の行が origin", () => {
  assert.deepEqual(urlLinesOf("http://capture-fixtures.capture-ledger:8080/links/fan-out?n=30"), {
    top: "/links/fan-out?n=30",
    bottom: "http://capture-fixtures.capture-ledger:8080",
  });
});

test("path が無いか / だけの URL は、全文を上の行に出す（下の行は無い）", () => {
  assert.deepEqual(urlLinesOf("https://laws.e-gov.go.jp/"), { top: "https://laws.e-gov.go.jp/", bottom: undefined });
  assert.deepEqual(urlLinesOf("https://laws.e-gov.go.jp"), { top: "https://laws.e-gov.go.jp", bottom: undefined });
});

test("字を足しも直しもしない（下の行 + 上の行は、元の字）", () => {
  for (const url of [
    "HTTP://Example.TEST:80/A/b?Q=1#F",
    "http://[::1]:8080/x",
    "http://u:p@h.test/?a=/b",
    "http://h.test?x=1",
    "http://h.test#top",
  ]) {
    const { top, bottom } = urlLinesOf(url);
    assert.equal(`${bottom}${top}`, url);
  }
  assert.equal(urlLinesOf("http://h.test?x=1").top, "?x=1");
});

test("URL の形でない字は、そのまま上の行", () => {
  assert.deepEqual(urlLinesOf("urn:browserhive:snapshot:after-load:http://h.test/a"), {
    top: "urn:browserhive:snapshot:after-load:http://h.test/a",
    bottom: undefined,
  });
  assert.deepEqual(urlLinesOf(""), { top: "", bottom: undefined });
});

test("一覧の URL は、上の行がホスト（scheme 無し）、下の行が path と query", () => {
  assert.deepEqual(siteLinesOf("https://www.apple.com/jp/"), { top: "www.apple.com", bottom: "/jp/" });
  // CAPTURE-404: 同じ長い origin の起点でも、path は下の行に 1 行を持つ（0 字にならない）。port は残す
  assert.deepEqual(siteLinesOf("http://capture-fixtures.capture-ledger:8080/links/fan-out?n=30"), {
    top: "capture-fixtures.capture-ledger:8080",
    bottom: "/links/fan-out?n=30",
  });
  assert.deepEqual(siteLinesOf("http://h.test?x=1"), { top: "h.test", bottom: "?x=1" });
});

test("一覧の URL は、path が無いか / だけならホストだけの 1 行", () => {
  assert.deepEqual(siteLinesOf("https://laws.e-gov.go.jp/"), { top: "laws.e-gov.go.jp", bottom: undefined });
  assert.deepEqual(siteLinesOf("https://laws.e-gov.go.jp"), { top: "laws.e-gov.go.jp", bottom: undefined });
});

test("一覧の URL は、ホストの字を直さない（大文字・IDN・userinfo もそのまま）", () => {
  assert.deepEqual(siteLinesOf("https://WWW.Site.TEST/A"), { top: "WWW.Site.TEST", bottom: "/A" });
  assert.deepEqual(siteLinesOf("https://日本語.jp/ページ"), { top: "日本語.jp", bottom: "/ページ" });
  assert.deepEqual(siteLinesOf("https://xn--wgv71a119e.jp/"), { top: "xn--wgv71a119e.jp", bottom: undefined });
  // userinfo も外さない（字を直さない決まり。起点に書く使い方は稀で、全文は title にも在る）
  assert.deepEqual(siteLinesOf("https://u:p@site.test/a"), { top: "u:p@site.test", bottom: "/a" });
});

test("一覧の URL は、URL の形でない字とホストの無い URL を、そのまま上の行", () => {
  for (const text of ["urn:browserhive:snapshot:after-load:http://h.test/a", "", "file:///tmp/a.html"]) {
    assert.deepEqual(siteLinesOf(text), { top: text, bottom: undefined });
  }
});
