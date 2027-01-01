/**
 * サンドボックスの代役 (sandbox/fake-ledger.mjs) の、応答を組み立てる部分。
 *
 * 欄の集合を capture-ledger の応答と揃えておくことと、同梱の台本が画面の状態を全部出せることを固定する。
 * capture-ledger の欄は capture-ledger v0.57.4 から写し始め、v0.107.0 の実物と照らした —— capture-ledger が欄を足したら、ここと代役を直す。
 * スクリプトを読むエンドポイント（バージョンの一覧・1 つのバージョン・受け皿の型）は v0.60.0 から、対象サイト（`sites`）と起点で選ぶ既定は v0.61.0 から。
 * 規則の並び（`rules`・400 の 3 つ・確かめと判断のエンドポイント）は v0.62.0 から。既定に入らないスクリプト（一覧の
 * `enabled`・名指しは有効かどうかを見ない）は v0.64.0 から。クロールごとの値（バージョンの `params`・頼みの `variables`・
 * 行の `variables`/`secrets`・値の 400 の 4 つ）は v0.67.0 から。シークレットの宣言の `archive`（行の `secrets` の
 * `archive`・食い違いの `conflicting params`・隠せない形式の 400）は v0.90.0 から。ページのエンドポイント（`GET /api/crawls/:id/pages` と
 * `…/pages/:page/log`）と failures の `page` は v0.69.0 から（CAPTURE-18）。
 * 型の誤りの取り直し（`GET /api/crawls/:id/diagnostics`）は v0.69.0、直し方（`POST …/inline/:name/fix`）は v0.71.0 から（CAPTURE-49）。
 * 合本の欄（行と詳しい所の `replayBundle`・ページの行の `capturedAt` と `bundledRev`）は v0.73.0 から、署名の 3 欄は v0.74.0 から
 * （CAPTURE-56）。一覧の行の `screenshot` と絵のエンドポイントは v0.107.0 から（CAPTURE-432）。
 * URL の履歴の 3 つのエンドポイント（`GET /api/history`・`GET /api/archives/:id/changes`・`POST …/changes/summary`。CAPTURE-462）の
 * 欄は、capture-ledger と決めた約束から写した（実物の答えと照らすのは、capture-ledger の側が出た後）。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";

import { stateOf } from "../public/format.js";
import { outcomeOf } from "../public/pages.js";
import {
  axisOf,
  failureScreenshotSrc,
  hasFailureScreenshot,
  hasTrace,
  readsRecords,
  readsScreenshots,
  requestCountsOf,
  requestsOf,
  screenshotsOf,
  settleOf,
  snapshotsFromLog,
  stepsOf,
  stoppedStepOf,
} from "../public/timeline.js";
import { isPartialBundle, replayBundleHref } from "../public/players.js";
import { exemptionsAccess } from "../public/exemptions.js";
import { diagnosisOf, failedOnTypes, fixAnswer, hasErrorsIn } from "../public/fix.js";
import { asTemplate, defaultIds, seedHosts } from "../public/start.js";
import {
  archiveChangeOf,
  archiveRows,
  archivesAnswer,
  catalogOf,
  changeDetail,
  changeRuns,
  checkInline,
  crawlDetail,
  crawlRow,
  crawlRulesCheck,
  crawlsPage,
  createExemption,
  createSchedule,
  decisionsOf,
  defaultSet,
  diagnosticsOf,
  exemptionList,
  exemptionRow,
  fixOf,
  meOf,
  historyArchives,
  historyOf,
  hostTypesOf,
  idOf,
  inlineSource,
  latestEnabled,
  linkGraphOf,
  pageFailureScreenshot,
  pageLinksOf,
  pageList,
  pageLog,
  pageRow,
  pageTrace,
  pickable,
  readDeclared,
  readingLastGood,
  replayBundleOf,
  revokeExemption,
  RUN_FIELDS,
  scenarioAt,
  scheduleRow,
  SCREENSHOT_HEADERS,
  scriptRows,
  searchOf,
  signedUrlOf,
  spoken,
  spokenIn,
  spokenSchedule,
  stageScreenshotOf,
  submitCrawl,
  submittedRow,
  summarizeChange,
  versionOf,
  versionsOf,
  withRunFields,
  robotsTxtOf,
} from "../sandbox/fake-ledger.mjs";
import { marksOf as historyMarksOf, pickPair } from "../public/history.js";
import { warcRecord, zipEntry } from "./wacz-entry.mjs";
import { lookOf } from "../public/looks.js";

const scenario = JSON.parse(readFileSync(new URL("../sandbox/scenario.json", import.meta.url), "utf8"));
/** 台本のスクリプト（バージョンの並び。source は sandbox/catalog の写し —— capture-scripts のファイル）。 */
const versions = catalogOf(scenario);
/** バージョンを `id@バージョン` で並べる（既定の顔ぶれ・走らせたものを 1 行で比べる）。 */
const at = (list) => list.map((v) => `${v.id}@${String(v.version)}`);
const NOW = Date.parse("2026-10-12T12:00:00.000Z");

/**
 * capture-ledger の src/api/crawls.ts が /api/crawls の 1 行に返す欄 (v0.57.4 の欄に、`replayBundle` が v0.73.0、`pagesFailed` が v0.77.0、
 * 定期の回の欄が v0.87.0、`dispatch` が v0.98.0、`linksRecorded` が v0.99.0、始めた者の名前と出どころが v0.112.0、
 * 「いま撮る」を押した者が v0.113.0 から、文の鍵と埋めた値が v0.118.0 から、申告のセッション名が v0.126.0 から、走らせた capture scripts の
 * id が v0.134.0 から。v0.134.0 と同じ)。
 */
const LEDGER_CRAWL_KEYS = [
  "crawlId",
  "state",
  "stopReason",
  "seeds",
  // 走らせた登録済みの capture scripts の id (capture-ledger v0.134.0。t-pj3r)
  "scriptIds",
  "requestedBy",
  // 始めた時の名前・app client・申告の名前 (capture-ledger CAPTURE-450)
  "requestedByName",
  "requestedClient",
  // 申告のセッション名 (capture-ledger CAPTURE-525。前の名は v0.127.0 で消えた)
  "requestedSessionName",
  "orgId",
  "startedAt",
  "finishedAt",
  "maxDepth",
  "pagesDiscovered",
  // リンクを 1 本ずつ残したクロールか (capture-ledger CAPTURE-246)
  "linksRecorded",
  "pagesCaptured",
  "pagesFailed",
  "error",
  // 文の鍵と埋めた値 (capture-ledger v0.118.0 から。t-evv8)
  "errorKey",
  "errorParams",
  "waczCount",
  "lastJob",
  // 一番新しい段を Windmill に投げた様子 (capture-ledger CAPTURE-180)
  "dispatch",
  "replayBundle",
  "schedule",
  "scheduledFor",
  "scheduleMissed",
  // 定期の回の「いま撮る」を押した者 (capture-ledger CAPTURE-450)
  "runRequestedBy",
  "runRequestedByName",
].sort();
/**
 * 行と詳しい所の `replayBundle` の欄（null でなければ。capture-ledger の src/api/crawls.ts の replayBundleOf。v0.73.0 から、
 * 署名の 3 欄は v0.74.0 から）。
 */
const LEDGER_BUNDLE_KEYS = ["key", "rev", "pages", "builtAt", "error", "signedRev", "digestKey", "signError"].sort();

/** capture-ledger の src/api/routes.ts が /api/archives の 1 行に返す欄 (`screenshot` は v0.107.0 から。CAPTURE-432)。 */
const LEDGER_ARCHIVE_KEYS = [
  "id",
  "taskId",
  "sourceUrl",
  "labels",
  "waczComplete",
  "capturedAt",
  "objectKey",
  "screenshot",
].sort();
/**
 * 一覧の行の `screenshot` の形 (capture-ledger v0.107.0 の src/api/stage-screenshot.ts の `screenshotOf`)。null でなければ、
 * `stage` と、`bytes`・`skipped`・`problem` のどれか 1 つ。
 */
const LEDGER_SCREENSHOT_KEYS = [["stage", "bytes"], ["stage", "skipped"], ["stage", "problem"]].map((keys) => keys.sort().join(" "));
const screenshotShaped = (shot) => shot === null || LEDGER_SCREENSHOT_KEYS.includes(Object.keys(shot).sort().join(" "));

/** capture-ledger の src/api/schedules.ts が /api/schedules の 1 行に返す欄 (CAPTURE-173)。 */
const LEDGER_SCHEDULE_KEYS = [
  "id",
  "name",
  "orgId",
  "cron",
  "timezone",
  "enabled",
  "health",
  "blockedBy",
  "nextRunAt",
  "runRequestedAt",
  "seeds",
  "maxDepth",
  "maxPages",
  "scripts",
  "outdated",
  "pinnedAt",
  "createdBy",
  "createdAt",
  "recentRuns",
].sort();
const LEDGER_SCHEDULE_RUN_KEYS = [
  "crawlId",
  "state",
  "scheduledFor",
  "startedAt",
  "finishedAt",
  "scheduleMissed",
  "pagesCaptured",
  "pagesFailed",
  "error",
  // 文の鍵と埋めた値 (capture-ledger v0.118.0 から。t-evv8)
  "errorKey",
  "errorParams",
  "change",
].sort();

test("予定の 1 行は、capture-ledger の /api/schedules と同じ欄を持つ", () => {
  for (const c of scenario.schedules) {
    const row = scheduleRow(c);
    assert.deepEqual(Object.keys(row).sort(), LEDGER_SCHEDULE_KEYS, c.id);
    for (const run of row.recentRuns) {
      assert.deepEqual(Object.keys(run).sort(), LEDGER_SCHEDULE_RUN_KEYS, run.crawlId);
    }
  }
});

/**
 * capture-ledger の src/api/changes.ts の一覧の 1 行と、1 本の答え・ページの欄 (v0.93.0・CAPTURE-167)。v0.95.0 から
 * 前の回は prev、1 本の答えに同じだったページの unchanged (CAPTURE-236)。
 */
const LEDGER_CHANGE_RUN_KEYS = [
  "crawlId",
  "scheduleId",
  "scheduleName",
  "startedAt",
  "scheduledFor",
  "prev",
  "state",
  "pagesCompared",
  "pagesChanged",
  "significance",
  "headline",
  "error",
  "restricted",
].sort();
const LEDGER_CHANGE_PAGE_KEYS = [
  "url",
  "stage",
  "state",
  "added",
  "removed",
  "hunks",
  "significance",
  "headline",
  "quotes",
  "before",
  "after",
].sort();
const LEDGER_CHANGE_PREV_KEYS = ["crawlId", "startedAt", "scheduledFor"].sort();
const LEDGER_UNCHANGED_PAGE_KEYS = ["url", "stage", "before", "after"].sort();

test("前回からの変化の答えは、capture-ledger の /api/changes・/api/crawls/:id/changes と同じ欄を持つ", () => {
  const runs = changeRuns(scenario);
  assert.ok(runs.length > 0);
  for (const run of runs) {
    assert.deepEqual(Object.keys(run).sort(), LEDGER_CHANGE_RUN_KEYS, run.crawlId);
    if (run.prev !== null) assert.deepEqual(Object.keys(run.prev).sort(), LEDGER_CHANGE_PREV_KEYS, run.crawlId);
  }
  const details = runs.map((run) => changeDetail(scenario, run.crawlId)).filter((detail) => detail !== undefined);
  assert.ok(details.length > 1);
  assert.equal(details[0].summary.evidence, false);
  for (const detail of details) {
    assert.deepEqual(Object.keys(detail).sort(), [...LEDGER_CHANGE_RUN_KEYS, "summary", "pages", "unchanged"].sort());
    for (const page of detail.pages) assert.deepEqual(Object.keys(page).sort(), LEDGER_CHANGE_PAGE_KEYS, page.url);
    for (const page of detail.unchanged) assert.deepEqual(Object.keys(page).sort(), LEDGER_UNCHANGED_PAGE_KEYS, page.url);
    // 回の WACZ の全部に閲覧権限のある代役では、違ったページと同じだったページを足すと比べた数
    assert.equal(detail.pages.length + detail.unchanged.length, detail.pagesCompared, detail.crawlId);
  }
  assert.equal(changeDetail(scenario, "5c0d0000-0000-4000-8000-000000000000"), undefined);
});

test("同梱の台本は、定期実行の見本を 3 つ出す（失敗・順番待ち・止めた予定）", () => {
  assert.deepEqual(scenario.schedules.map((c) => c.health), ["failing", "blocked", "paused"]);
});

test("予定を作るエンドポイントは、capture-ledger と同じ文で断る", () => {
  assert.equal(createSchedule([], { name: " ", cron: "0 4 * * *" }).body.error, "name must not be blank");
  assert.deepEqual(createSchedule([], { name: "a", cron: "0 0 4 * * *" }).body, {
    error: "invalid cron",
    hint: "cron must have 5 fields",
    hints: [{ text: "cron must have 5 fields" }],
  });
  assert.equal(createSchedule([], { name: "a", cron: "*/5 * * * *" }).body.error, "cron runs too often");
  assert.equal(createSchedule([{ name: "a" }], { name: "a", cron: "0 4 * * *" }).status, 409);
  const made = createSchedule([], { name: " a ", cron: "0 4 * * *", request: { seeds: ["https://site.test/"] } });
  assert.equal(made.status, 201);
  assert.equal(made.row.name, "a");
  assert.deepEqual(made.row.seeds, ["https://site.test/"]);
});

test("申告のセッション名: 台本に書いた行はその名、書かない行は null で返す", () => {
  const byId = new Map(scenario.crawls.map((c) => [c.crawlId, crawlRow(c, NOW)]));
  assert.equal(byId.get("5b0c0002-6a1e-4000-8000-000000000002").requestedSessionName, "capture-525-swe.1");
  assert.equal(byId.get("5b0c0009-6a1e-4000-8000-000000000009").requestedSessionName, "capture-511-devops.1");
  assert.equal(byId.get("5b0c0001-6a1e-4000-8000-000000000001").requestedSessionName, null);
});

test("クロールの 1 行は、capture-ledger の /api/crawls と同じ欄を持つ", () => {
  for (const c of scenario.crawls) {
    assert.deepEqual(Object.keys(crawlRow(c, NOW)).sort(), LEDGER_CRAWL_KEYS, c.crawlId);
  }
});

// ── 始めるエンドポイント（POST /api/crawls）。文は capture-ledger v0.57.5 から写した（いまは src/crawl/prepare.ts）──

const RUNS = 15;

test("始めると 202 で、受けた行が走行中として先頭に出る", () => {
  // 台本には走行中の行が在るが、受けた行だけで数えるので塞がない
  assert.ok(scenario.crawls.some((c) => c.state === "running"));
  const rows = [];
  const answer = submitCrawl(rows, { seeds: ["https://site.test/"], maxDepth: 0 }, NOW, RUNS, versions);
  assert.equal(answer.status, 202);
  assert.deepEqual(Object.keys(answer.body), ["crawlId"]);
  assert.equal(rows[0].crawlId, answer.body.crawlId);
  const row = submittedRow(rows[0], NOW + 1000);
  assert.equal(row.state, "running");
  assert.equal(row.finishedAt, null);
  assert.equal(row.startedAt, "2026-10-12T12:00:00.000Z");
});

test("走っている間の 2 本目は 409 で、塞いでいる行を名指す", () => {
  const rows = [];
  const first = submitCrawl(rows, { seeds: ["https://site.test/"] }, NOW, RUNS, versions);
  const second = submitCrawl(rows, { seeds: ["https://other-site.test/"] }, NOW + 5000, RUNS, versions);
  assert.equal(second.status, 409);
  assert.deepEqual(second.body, {
    error: "a crawl is already in progress",
    crawlId: first.body.crawlId,
    startedAt: "2026-10-12T12:00:00.000Z",
  });
  assert.equal(rows.length, 1, "断った本は行にしない");
});

test("runsSeconds を過ぎると完走になり、次を受ける", () => {
  const rows = [];
  submitCrawl(rows, { seeds: ["https://site.test/", "https://site.test/docs/"] }, NOW, RUNS, versions);
  const done = submittedRow(rows[0], NOW + RUNS * 1000);
  assert.equal(done.state, "succeeded");
  assert.equal(done.stopReason, "completed");
  assert.equal(done.finishedAt, "2026-10-12T12:00:15.000Z");
  assert.equal(done.pagesCaptured, 2);
  assert.equal(stateOf(done).text, "成功・完走");
  const next = submitCrawl(rows, { seeds: ["https://other-site.test/"] }, NOW + RUNS * 1000, RUNS, versions);
  assert.equal(next.status, 202);
  assert.equal(rows[0].crawlId, next.body.crawlId, "新しい順の先頭");
});

test("読めない起点・空の起点・seeds の無い body は、capture-ledger と同じ文で 400", () => {
  const rows = [];
  const say = (body) => submitCrawl(rows, body, NOW, RUNS, versions);
  assert.deepEqual(say({}), { status: 400, body: { error: "seeds is required" } });
  assert.equal(say({ seeds: [] }).body.message, "body/seeds must NOT have fewer than 1 items");
  assert.equal(say({ fromTargets: {} }).status, 400);
  for (const seed of ["ftp://site.test/", "not a url", "site.test"]) {
    assert.deepEqual(say({ seeds: ["https://site.test/", seed] }), {
      status: 400,
      body: { error: "every seed must be an http(s) URL" },
    });
  }
  assert.equal(rows.length, 0, "断った本は行にしない");
});

test("失敗の文は、頼みの言語で返す（鍵の在る行だけ。付いていなければ英語）", () => {
  // capture-ledger の既定は英語。workbench の中継が運ぶのは ja か en ちょうどだけ
  assert.equal(spokenIn({ "accept-language": "ja" }), "ja");
  assert.equal(spokenIn({ "accept-language": "en" }), "en");
  assert.equal(spokenIn({}), "en");
  assert.equal(spokenIn({ "accept-language": "ja,en;q=0.5" }), "en");

  const nothing = scenario.crawls.find((c) => c.errorKey !== undefined);
  assert.ok(nothing, "台本に、鍵の在る失敗の行が要る");
  const row = crawlRow(nothing, NOW);
  // 日本語は、行に保存された字と 1 字も違わない（capture-ledger は、保存する字を同じ辞書で組む）
  assert.equal(spoken(row, "ja").error, nothing.error);
  assert.equal(spoken(row, "en").error, "No pages were captured (2 failed, 0 skipped). First reason: timeout");
  // 鍵と値は、言語で変わらない
  assert.deepEqual(spoken(row, "en").errorParams, { failed: 2, skipped: 0, reason: "timeout" });
  assert.equal(spoken(crawlDetail(nothing), "en").error, spoken(row, "en").error);

  // 鍵の無い行（flow の文・人が打った字）と、知らない鍵の行は、保存された字のまま
  const typed = crawlRow(scenario.crawls.find((c) => typeof c.error === "string" && c.errorKey === undefined), NOW);
  assert.equal(spoken(typed, "en"), typed);
  const unknown = { ...row, errorKey: "crawl.somethingNew" };
  assert.equal(spoken(unknown, "en"), unknown);

  // 予定の答えの回も同じ
  const schedule = { id: "s", recentRuns: [{ crawlId: "a", ...row }, { crawlId: "b", error: "windmill unreachable" }] };
  const said = spokenSchedule(schedule, "en");
  assert.equal(said.recentRuns[0].error, "No pages were captured (2 failed, 0 skipped). First reason: timeout");
  assert.equal(said.recentRuns[1].error, "windmill unreachable");
});

test("受けた行も、capture-ledger の /api/crawls と同じ欄を持つ", () => {
  const rows = [];
  submitCrawl(rows, { seeds: ["https://site.test/"] }, NOW, RUNS, versions);
  assert.deepEqual(Object.keys(submittedRow(rows[0], NOW)).sort(), LEDGER_CRAWL_KEYS);
  assert.deepEqual(Object.keys(submittedRow(rows[0], NOW + RUNS * 1000)).sort(), LEDGER_CRAWL_KEYS);
});

test("時刻は台本の何秒前から組み、走行中は終わりが無い", () => {
  const running = crawlRow({ crawlId: "r", state: "running", seeds: [], startedSecondsAgo: 40 }, NOW);
  assert.equal(running.startedAt, "2026-10-12T11:59:20.000Z");
  assert.equal(running.finishedAt, null);

  const done = crawlRow(
    { crawlId: "d", state: "succeeded", stopReason: "completed", seeds: [], startedSecondsAgo: 900, tookSeconds: 75 },
    NOW,
  );
  assert.equal(done.startedAt, "2026-10-12T11:45:00.000Z");
  assert.equal(done.finishedAt, "2026-10-12T11:46:15.000Z");
});

test("同梱の台本は、画面の状態の言い分けを全部出す", () => {
  // 言い分けの規則は public/format.js の stateOf。サンドボックスは、その全部の枝を画面に出すためにある
  const texts = new Set(scenario.crawls.map((c) => stateOf(crawlRow(c, NOW)).text));
  for (const text of [
    "走行中",
    "成功・完走",
    "成功・このページだけ",
    "成功・リンクなし",
    "成功・打ち切り (深さ)",
    "成功・打ち切り (枚数)",
    "一部成功・完走・1 枚取れず",
    "失敗",
  ]) {
    assert.ok(texts.has(text), text);
  }
  assert.ok([...texts].some((text) => text.startsWith("成功 (")), "知らない stopReason の行");
  assert.ok((scenario.hidden ?? []).length > 0, "見えない archive の行");
});

// ── 合本の欄（capture-ledger v0.73.0 の行の replayBundle。CAPTURE-56）────────────────────────────────

test("合本の欄は capture-ledger と同じ形で、行と詳しい所で同じ。鍵は capture-ledger と同じ置き場のバージョンを指す", () => {
  let seen = 0;
  for (const c of scenario.crawls) {
    const bundle = crawlRow(c, NOW).replayBundle;
    assert.deepEqual(crawlDetail(scenarioAt(c, NOW)).replayBundle, bundle, c.crawlId);
    if (bundle === null) continue;
    seen += 1;
    assert.deepEqual(Object.keys(bundle).sort(), LEDGER_BUNDLE_KEYS, c.crawlId);
    if (bundle.rev === null) {
      // 失敗だけの行は、鍵・ページの数・時刻を持たない（capture-ledger の replayBundleOf と同じ）
      assert.deepEqual([bundle.key, bundle.pages, bundle.builtAt], [null, null, null], c.crawlId);
      assert.equal(typeof bundle.error, "string", c.crawlId);
    } else {
      assert.equal(bundle.key, `org/acme/crawls/${c.crawlId}/r${String(bundle.rev)}/replay.json`, c.crawlId);
      assert.equal(typeof bundle.pages, "number", c.crawlId);
      assert.ok(Date.parse(bundle.builtAt) > 0, c.crawlId);
    }
  }
  assert.ok(seen > 0);
  // 書けたバージョンも失敗も無い行は null
  assert.equal(replayBundleOf({ crawlId: "x", replayBundle: {} }), null);
});

test("同梱の台本は、合本の 3 つの形（書けたバージョン・書けたバージョンの後の失敗・失敗だけ）と、合本の無い行を出す。受けた行は持たない", () => {
  const bundles = scenario.crawls.map((c) => crawlRow(c, NOW).replayBundle);
  assert.ok(bundles.some((b) => b?.key && b.error === null), "書けたバージョン");
  assert.ok(bundles.some((b) => b?.key && b.error !== null), "書けたバージョンの後の失敗（前のバージョンを開く）");
  assert.ok(bundles.some((b) => b !== null && b.key === null), "失敗だけ（再生のリンクが出ない）");
  assert.ok(bundles.some((b) => b === null), "合本の無い行");
  const rows = [];
  submitCrawl(rows, { seeds: ["https://site.test/"] }, NOW, RUNS, versions);
  assert.equal(submittedRow(rows[0], NOW).replayBundle, null);
  assert.equal(crawlDetail(submittedRow(rows[0], NOW), rows[0].scripts).replayBundle, null);
});

test("台本が少しの間だけ読めないときは、前に読めた台本で答える", () => {
  let t = 0;
  let broken;
  const read = readingLastGood(
    () => {
      if (broken !== undefined) throw broken;
      return { at: t };
    },
    3000,
    () => t,
  );
  assert.deepEqual(read(), { at: 0 });

  broken = Object.assign(new Error("ENOENT: no such file or directory"), { code: "ENOENT" });
  t = 1000;
  assert.deepEqual(read(), { at: 0 }, "置き換えの直後");
  t = 3999;
  assert.deepEqual(read(), { at: 0 }, "読めなくなってから 3 秒未満");
  t = 4000;
  assert.throws(read, /ENOENT/, "読めないのが続いたら投げる (書き損じを赤い文で言う)");

  broken = undefined;
  t = 5000;
  assert.deepEqual(read(), { at: 5000 }, "読めたら新しい台本");
});

test("1 度も読めていない台本は、待たずに投げる", () => {
  const read = readingLastGood(
    () => JSON.parse("{"),
    3000,
    () => 0,
  );
  assert.throws(read, SyntaxError);
});

test("同梱の台本の crawlId は、画面が出す頭の 8 字で見分けられる", () => {
  // 画面の id の欄は crawlId の頭の 8 字 (public/app.js)。頭が揃うと、全部の行が同じ id に見える
  const heads = scenario.crawls.map((c) => c.crawlId.slice(0, 8));
  assert.equal(new Set(heads).size, heads.length, heads.join(" "));
});

test("クロール 1 本は、workbench が読む seeds・error・scripts・failures を返す", () => {
  const failed = scenario.crawls.find((c) => c.state === "failed" && c.failures?.length > 0);
  const detail = crawlDetail(failed);
  assert.deepEqual(detail.seeds, failed.seeds);
  assert.equal(detail.error, failed.error);
  assert.ok(detail.failures.length > 0);
  // 走らせたものを持たない行は、空の並び（capture-ledger も、何も走らせなければ []）
  assert.deepEqual(detail.scripts, []);
});

test("同梱の台本に、このクロール専用の script で完走した行と、compile の段で落ちた行が在る", () => {
  const withInline = scenario.crawls.filter((c) => c.scripts?.some((s) => s.inline !== undefined));
  assert.deepEqual([...new Set(withInline.map((c) => c.state))].sort(), ["failed", "succeeded"]);
  assert.equal(withInline.filter((c) => c.state === "failed").length, 1, "compile の段で落ちた行は 1 本");
  const broken = crawlDetail(withInline.find((c) => c.state === "failed"));
  assert.match(broken.error, /compile 422 .*inline-close-banner\.ts/);
  // capture-ledger と同じく、そのクロール専用の物にだけ inline が付き、登録済みの capture scripts は身元だけ
  assert.equal(broken.scripts[0].id, "inline-close-banner");
  assert.equal(broken.scripts[0].inline.name, "close-banner");
  assert.equal("inline" in broken.scripts[1], false);
});

test("scripts を受けると、このクロール専用の script は inline- の id・バージョン 1 で写り、詳しい所には名前・phase・バイト数だけが出る", () => {
  const rows = [];
  const inline = { name: "close-banner", phase: "preload", source: "x;" };
  const answer = submitCrawl(
    rows,
    { seeds: ["https://site.test/"], scripts: [{ inline }, { catalog: "autofetch" }] },
    NOW,
    RUNS,
    versions,
  );
  assert.equal(answer.status, 202);
  const detail = crawlDetail(submittedRow(rows[0], NOW), rows[0].scripts);
  assert.deepEqual(
    detail.scripts.map((s) => [s.id, s.version, s.phase]),
    [
      ["inline-close-banner", 1, "preload"],
      ["autofetch", 1, "behavior"],
    ],
  );
  // source は運ばない（capture-ledger v0.59.0）。走行中の行は 2 秒ごとに引き直すので
  assert.deepEqual(detail.scripts[0].inline, { name: "close-banner", phase: "preload", bytes: 2 });
  assert.equal(JSON.stringify(detail).includes('"source":'), false);
  assert.equal("inline" in detail.scripts[1], false);
  // 一覧の行には出さない（欄は capture-ledger の一覧と揃えて固定している）
  assert.equal("scripts" in submittedRow(rows[0], NOW), false);
});

test("中身を残さないと頼んだ物だけに、走る順に数えた別名が付く。同じ中身を残す側でも頼めば 400", () => {
  const post = (scripts) => {
    const rows = [];
    const answer = submitCrawl(rows, { seeds: ["https://site.test/"], scripts }, NOW, RUNS, versions);
    return { answer, scripts: rows[0] && crawlDetail(submittedRow(rows[0], NOW), rows[0].scripts).scripts };
  };
  const inline = (name, source, archive) => ({ inline: { name, phase: "behavior", source, ...(archive && { archive }) } });
  assert.deepEqual(
    post([inline("a", "a;", "digest"), { catalog: "autofetch" }, inline("b", "b;", "digest"), inline("c", "c;")]).scripts.map(
      (s) => [s.id, s.archive, s.alias],
    ),
    [
      ["inline-a", "digest", "hidden-1"],
      ["autofetch", "source", null],
      ["inline-b", "digest", "hidden-2"],
      ["inline-c", "source", null],
    ],
  );
  const both = post([inline("a", "same;", "digest"), inline("b", "same;")]).answer;
  assert.equal(both.status, 400);
  assert.deepEqual(both.body, { error: "the same source is both hidden and not hidden", ids: ["inline-a", "inline-b"] });
  assert.equal(
    post([inline("a", "a;", "source")]).answer.body.message,
    "body/scripts/0/inline/archive must be equal to one of the allowed values",
  );
});

test("名前で引くエンドポイントは、受けた行と台本の行の両方で、このクロール専用の script を source ごと返す", () => {
  const rows = [];
  const inline = { name: "close-banner", phase: "preload", source: "x;" };
  submitCrawl(
    rows,
    { seeds: ["https://site.test/"], scripts: [{ inline }] },
    NOW,
    RUNS,
    versions,
  );
  const mine = inlineSource(rows[0].scripts, "close-banner");
  assert.equal(mine.status, 200);
  assert.deepEqual(mine.body, { ...inline, sha256: rows[0].scripts[0].sha256 });

  // 台本の行（compile の段で落ちた行）からも引ける。sha256 は詳しい所と同じ
  const failed = scenario.crawls.find(
    (c) => c.state === "failed" && c.scripts?.some((x) => x.inline !== undefined),
  );
  const theirs = inlineSource(failed.scripts, "close-banner");
  assert.equal(theirs.status, 200);
  assert.equal(theirs.body.sha256, crawlDetail(failed).scripts[0].sha256);
  assert.match(theirs.body.source, /close/);
});

test("名前で引くエンドポイントは、登録済みの capture scripts・知らない名前・知らない行には 404（capture-ledger と同じ文）", () => {
  const rows = [];
  submitCrawl(
    rows,
    {
      seeds: ["https://site.test/"],
      scripts: [{ inline: { name: "a", phase: "behavior", source: "x;" } }, { catalog: "autofetch" }],
    },
    NOW,
    RUNS,
    versions,
  );
  for (const name of ["autofetch", "nope"]) {
    assert.deepEqual(inlineSource(rows[0].scripts, name), {
      status: 404,
      body: { error: "not found" },
    });
  }
  assert.equal(inlineSource(undefined, "a").status, 404);
});

test("走行中でも、走らせるものの誤りは 409 より先に 400 —— capture-ledger と同じ順", () => {
  const rows = [];
  submitCrawl(rows, { seeds: ["https://site.test/"] }, NOW, RUNS, versions);
  const busy = submitCrawl(
    rows,
    { seeds: ["https://site.test/"], scripts: [{ catalog: "typo-scroll" }] },
    NOW + 1000,
    RUNS,
    versions,
  );
  assert.equal(busy.status, 400);
  // 形が合っていれば、走行中は 409（今までどおり）
  const ok = submitCrawl(rows, { seeds: ["https://site.test/"], scripts: [] }, NOW + 1000, RUNS, versions);
  assert.equal(ok.status, 409);
});

test("scripts を省くと、起点で選んだ既定を走らせたものとして返す —— 合うサイト用の capture scripts は対象サイトごと", () => {
  const ranFrom = (seed, variables) => {
    const rows = [];
    submitCrawl(rows, { seeds: [seed], ...(variables && { variables }) }, NOW, RUNS, versions);
    return crawlDetail(submittedRow(rows[0], NOW), rows[0].scripts).scripts;
  };
  assert.deepEqual(at(ranFrom("https://other-site.test/")), ["autoscroll@2"]);
  const onSite = ranFrom("https://laws.e-gov.go.jp/", { query: "個人情報" });
  assert.deepEqual(at(onSite), ["autoscroll@2", "egov-law-search@1"]);
  // 対象サイトは capture-ledger v0.61.0 と同じく詳しい所に出る。対象サイトの無い物は空の並び
  assert.deepEqual(
    onSite.map((s) => s.sites),
    [[], ["laws.e-gov.go.jp"]],
  );
});

/** バージョンを `id@バージョン:enabled` で並べる（一覧のエンドポイントの 1 行が既定に入るかまで比べる）。 */
const atOn = (list) => list.map((v) => `${v.id}@${String(v.version)}:${String(v.enabled)}`);

test("一覧のエンドポイントは各 id に 1 行で、カタログの順 —— 有効なバージョンの中の最新、無ければ最新バージョンを enabled: false で。サイト用も対象サイトつきで", () => {
  assert.deepEqual(atOn(pickable(versions)), ["autoscroll@2:true", "egov-law-search@1:true", "autofetch@1:false"]);
  assert.deepEqual(pickable(versions)[1].sites, ["laws.e-gov.go.jp"]);
  // 新しいバージョンだけを無効にすると、有効な古いバージョンが出る（バージョンごとの巻き戻し）
  const off = versions.map((v) => (v.id === "autoscroll" && v.version === 2 ? { ...v, enabled: false } : v));
  assert.deepEqual(atOn(pickable(off)), ["autoscroll@1:true", "egov-law-search@1:true", "autofetch@1:false"]);
  // 全てのバージョンを無効にすると、消えずに最新バージョンが enabled: false で出る
  const allOff = versions.map((v) => (v.id === "autoscroll" ? { ...v, enabled: false } : v));
  assert.deepEqual(atOn(pickable(allOff)), ["autoscroll@2:false", "egov-law-search@1:true", "autofetch@1:false"]);
});

test("既定の元（有効な各 id の最新バージョン）は、既定に入らない id を飛ばす", () => {
  assert.deepEqual(at(latestEnabled(versions)), ["autoscroll@2", "egov-law-search@1"]);
  const off = versions.map((v) => (v.id === "autoscroll" && v.version === 2 ? { ...v, enabled: false } : v));
  assert.deepEqual(at(latestEnabled(off)), ["autoscroll@1", "egov-law-search@1"]);
});

test("既定の顔ぶれは、有効な物のうち対象サイトの無い物と、起点に合うサイト用の物 —— autofetch は入らず、ポートは見ない", () => {
  assert.deepEqual(at(defaultSet(versions, new Set())), ["autoscroll@2"]);
  assert.deepEqual(at(defaultSet(versions, seedHosts("https://laws.e-gov.go.jp:8443/a"))), [
    "autoscroll@2",
    "egov-law-search@1",
  ]);
  // 完全一致。同じ e-Gov でも別のホスト（www.e-gov.go.jp）は合わない
  assert.deepEqual(at(defaultSet(versions, seedHosts("https://www.e-gov.go.jp/"))), ["autoscroll@2"]);
});

test("既定は最新バージョンを選んでから対象サイトで絞る —— 対象サイトを付け直した id の、対象サイトの無い古いバージョンは出てこない", () => {
  // capture-ledger v0.61.0 の resolveScripts と同じ順。逆にすると v1 が出てくる
  const resited = [
    ...versions,
    { ...versions[0], id: "google-results", version: 1, sites: [] },
    { ...versions[0], id: "google-results", version: 2, sites: ["www.google.com"] },
  ];
  assert.deepEqual(at(defaultSet(resited, seedHosts("https://other-site.test/"))), ["autoscroll@2"]);
});

test("代役の既定と、新しいクロールの画面の既定（public/start.js）は、同じ起点に同じ顔ぶれを出す", () => {
  // 決まりの正は capture-ledger。2 つの写しが食い違えば、workbench が「省いても同じ」と送った頼みで別の物が走る。
  // workbench が持つのは一覧のエンドポイントの答え（pickable）だけ —— バージョンごとに無効にした capture-ledger でも、それで同じ顔ぶれになる
  const off = versions.map((v) => (v.id === "autoscroll" && v.version === 2 ? { ...v, enabled: false } : v));
  const allOff = versions.map((v) => (v.id === "autoscroll" ? { ...v, enabled: false } : v));
  // バージョンが離れて並び、先に現れたバージョンが無効でも、id の順は最初に現れた所（capture-ledger の順は id に 1 つ）
  const [scroll1, scroll2, egov, fetch1] = versions;
  const apart = [{ ...scroll1, enabled: false }, egov, scroll2, fetch1];
  const seeds = [
    "",
    "https://other-site.test/",
    "https://laws.e-gov.go.jp/",
    "http://laws.e-gov.go.jp:8080/a\nhttps://other-site.test/",
    "https://www.e-gov.go.jp/",
    "not a url\nHTTPS://LAWS.E-GOV.GO.JP/",
  ];
  for (const list of [versions, off, allOff, apart]) {
    for (const text of seeds) {
      const hosts = seedHosts(text);
      assert.deepEqual(
        defaultSet(list, hosts).map((v) => v.id),
        defaultIds(pickable(list), hosts),
        JSON.stringify(text),
      );
    }
  }
});

test("既定に入らないスクリプトも、名指せば最新バージョンが走る（capture-ledger v0.64.0）", () => {
  const rows = [];
  const answer = submitCrawl(rows, { seeds: ["https://other-site.test/"], scripts: [{ catalog: "autofetch" }] }, NOW, RUNS, versions);
  assert.equal(answer.status, 202);
  assert.deepEqual(at(crawlDetail(submittedRow(rows[0], NOW), rows[0].scripts).scripts), ["autofetch@1"]);
});

test("起点に合わないサイト用の capture scripts を名指すと、capture-ledger と同じ文で 400 —— 走行中でも 409 より先", () => {
  const rows = [];
  const post = (seeds) =>
    submitCrawl(
      rows,
      { seeds, scripts: [{ catalog: "autofetch" }, { catalog: "egov-law-search" }], variables: { query: "個人情報" } },
      NOW,
      RUNS,
      versions,
    );
  assert.deepEqual(post(["https://other-site.test/"]), {
    status: 400,
    body: {
      error: "site scripts need a seed on their site",
      ids: ["egov-law-search"],
      hint: "egov-law-search: laws.e-gov.go.jp",
      hints: [{ text: "egov-law-search: laws.e-gov.go.jp" }],
    },
  });
  // 起点のどれかが合えば通る（ポートは見ない）
  assert.equal(post(["https://other-site.test/", "https://laws.e-gov.go.jp:8443/"]).status, 202);
  assert.equal(post(["https://other-site.test/"]).status, 400);
});

test("既定が空なら 400 —— 登録済みの capture scripts が無いのと、全部が別のサイト用とで文を分ける（capture-ledger と同じ文）", () => {
  const post = (list, body = {}) => submitCrawl([], { seeds: ["https://other-site.test/"], ...body }, NOW, RUNS, list);
  assert.deepEqual(post([]), {
    status: 400,
    body: {
      error: "no scripts are registered",
      hint: "pnpm run capture-scripts import .upstream/capture-scripts (run nothing on purpose: send scripts: [])",
      // 鍵の無い組。終わりの案内も 1 つの組（capture-ledger の crawl/prepare.ts と同じ）
      hints: [{ text: "pnpm run capture-scripts import .upstream/capture-scripts" }, { text: "(run nothing on purpose: send scripts: [])" }],
    },
  });
  const onlySite = versions.filter((v) => v.id === "egov-law-search");
  assert.deepEqual(post(onlySite), {
    status: 400,
    body: {
      error: "no default scripts for these seeds",
      hint: "egov-law-search: laws.e-gov.go.jp (run nothing on purpose: send scripts: [])",
      hints: [{ text: "egov-law-search: laws.e-gov.go.jp" }, { text: "(run nothing on purpose: send scripts: [])" }],
    },
  });
  // 「何も走らせない」は書ける
  assert.equal(post(onlySite, { scripts: [] }).status, 202);
});

test("バージョンの一覧は新しい順で、どのバージョンにも source が無い。知らない id は 404", () => {
  const answer = versionsOf(versions, "autoscroll");
  assert.equal(answer.status, 200);
  assert.deepEqual(
    answer.body.versions.map((v) => v.version),
    [2, 1],
  );
  for (const v of answer.body.versions) {
    assert.deepEqual(Object.keys(v).sort(), ["archive", "bytes", "createdAt", "enabled", "params", "phase", "sha256", "sites", "version"]);
  }
  assert.deepEqual(versionsOf(versions, "nope"), { status: 404, body: { error: "not found" } });
});

test("1 つのバージョンは source を持ち、sha256 と bytes は source から数える（写しは capture-scripts v0.13.1）", () => {
  const fetch1 = versionOf(versions, "autofetch", "1");
  assert.equal(fetch1.status, 200);
  assert.equal(fetch1.body.sha256.slice(0, 12), "f24100fd1c9b");
  assert.equal(fetch1.body.bytes, 4778);
  const scroll1 = versionOf(versions, "autoscroll", "1").body;
  assert.equal(scroll1.sha256.slice(0, 12), "f5379a5d3323");
  assert.equal(scroll1.bytes, 2700);
  assert.match(scroll1.source.split("\n")[32], /remainingMs < stepDelayMs \+ settleMs/);
  // v0.7.0 から report は id を取らない（写しが古いままなら、ここで分かる）
  assert.match(scroll1.source.split("\n")[47], /globalThis\.__bh\.report\(\{$/);
  // egov-law-search は v0.7.0 で途中の様子を log に書く形になり、v0.11.0 で必須の変数 query を defineParams で読む形になった。
  // v0.12.0 から capture-ledger が読むのは generated/ の物で、見分けの行に sites が書き込まれている
  const egov1 = versionOf(versions, "egov-law-search", "1").body;
  assert.equal(egov1.sha256.slice(0, 12), "09fddfea0306");
  assert.equal(egov1.bytes, 3376);
  assert.match(egov1.source.split("\n")[17], /const \{ query \} = defineParams\($/);
  assert.match(egov1.source.split("\n")[45], /__bh\.log\.warn\("検索窓が無い"/);
  assert.deepEqual(versionOf(versions, "autoscroll", "2").body.options, { maxSteps: 60 });
  assert.deepEqual(versionOf(versions, "autoscroll", "9"), { status: 404, body: { error: "not found" } });
  assert.equal(versionOf(versions, "autoscroll", "abc").body.message, "params/version must be integer");
  assert.equal(versionOf(versions, "autoscroll", "0").body.message, "params/version must be >= 1");
});

test("受け皿の型は台本の file の中身。台本に無ければ 404（型を取り込んでいない capture-ledger）", () => {
  const types = hostTypesOf(scenario);
  assert.equal(types.status, 200);
  assert.equal(types.body.version, 1);
  assert.equal(types.body.bytes, Buffer.byteLength(types.body.source, "utf8"));
  // 写しは capture-scripts v0.14.4（log が在り、report は data だけを取る。変数は defineParams で読み、__bh.vars は型に無い。
  // secrets の注記は、WARC から既定で隠す動きと keep を言う）
  assert.equal(types.body.sha256.slice(0, 12), "b9ccdffb005d");
  assert.equal(types.body.bytes, 4253);
  assert.match(types.body.source, /warn\(message: string, data\?: object\): void;/);
  assert.match(types.body.source, /report\(data: object\): void;/);
  assert.match(types.body.source, /declare function defineParams</);
  assert.doesNotMatch(types.body.source, /^\s*vars:/m);
  assert.match(types.body.source, /\*\*WARC からは既定で隠す\*\*/);
  assert.match(types.body.source, /`archive: "keep"` と書いたシークレットだけは/);
  const { hostTypes: _hostTypes, ...without } = scenario;
  assert.deepEqual(hostTypesOf(without), { status: 404, body: { error: "not found" } });
});

test("台本のクロールが走らせた登録済みの capture scripts は、capture-ledger のそのバージョンと同じ sha256（5b0c0008 の autoscroll だけはわざと違う）", () => {
  const MISMATCH = "5b0c0008-6a1e-4000-8000-000000000008 autoscroll@1";
  const seen = [];
  for (const c of scenario.crawls) {
    for (const s of (c.scripts ?? []).filter((x) => x.inline === undefined)) {
      const key = `${c.crawlId} ${s.id}@${String(s.version)}`;
      const same = versions.find((v) => v.id === s.id && v.version === s.version)?.sha256 === s.sha256;
      seen.push(key);
      assert.equal(same, key !== MISMATCH, key);
    }
  }
  assert.ok(seen.includes(MISMATCH));
});

test("下敷きを実物の写しに掛けると、替わるのは autoscroll の 9・18 行と autofetch の 14・17 行（report は id を取らない）", () => {
  const sourceOf = (id) => versionOf(versions, id, "1").body.source;
  assert.deepEqual(asTemplate(sourceOf("autoscroll"), "autoscroll", "my-autoscroll").changed, [9, 18]);
  assert.deepEqual(asTemplate(sourceOf("autofetch"), "autofetch", "my-autofetch").changed, [14, 17]);
});

test("知らないスクリプトの id・重ね・形の誤り・scriptIds は、capture-ledger と同じ文で 400", () => {
  const post = (body) =>
    submitCrawl([], { seeds: ["https://site.test/"], ...body }, NOW, RUNS, versions);
  const inline = (name) => ({ inline: { name, phase: "behavior", source: "x;" } });
  assert.deepEqual(post({ scripts: [{ catalog: "typo-scroll" }] }), {
    status: 400,
    body: { error: "unknown script ids", ids: ["typo-scroll"] },
  });
  assert.deepEqual(post({ scripts: [inline("a"), inline("a")] }).body, {
    error: "duplicate script ids",
    ids: ["inline-a"],
  });
  // 文は capture-ledger v0.58.0 が Fastify の schema で返す物（workbench は message を出す）
  assert.equal(
    post({ scripts: [inline("Probe")] }).body.message,
    'body/scripts/0/inline/name must match pattern "^[a-z][a-z0-9-]*$"',
  );
  assert.equal(
    post({ scripts: [{ catalog: "autofetch", ...inline("a") }] }).body.message,
    "body/scripts/0 must NOT have more than 1 properties",
  );
  assert.equal(post({ scripts: [{}] }).body.message, "body/scripts/0 must NOT have fewer than 1 properties");
  assert.equal(post({ scriptIds: ["autofetch"] }).body.message, "body must NOT have additional properties");
});

// ── クロールごとの値（capture-ledger v0.67.0 から。いまは src/crawl/prepare.ts と src/crawl/values.ts）──────────────

/** 台本の Windmill の代わり（windmillSecrets・windmillVariables）。edited_at は台本の撮った時刻。 */
const WINDMILL = { secrets: scenario.windmillSecrets, variables: scenario.windmillVariables, editedAt: scenario.capturedAt };
const probe = (params) => ({
  inline: { name: "probe", phase: "behavior", source: "x;", ...(params === undefined ? {} : { params }) },
});
/** `fields` を defineParams で宣言する「このクロール専用の script」。 */
const declaring = (name, fields) => ({
  inline: { name, phase: "behavior", source: `import { z } from "zod";\nconst v = defineParams(z.object({ ${fields} }));\n` },
});

test("一覧と 1 つのバージョンのエンドポイントは宣言（params）を運ぶ —— egov-law-search は必須の変数 query を宣言し、ほかは空", () => {
  const list = scriptRows(versions);
  assert.deepEqual(list.find((v) => v.id === "egov-law-search").params, [
    { name: "query", kind: "variable", required: true, summary: "法令名の検索語", schema: { type: "string", minLength: 1 } },
  ]);
  assert.deepEqual(list.find((v) => v.id === "autoscroll").params, []);
  // 一覧の行の欄は、身元と対象サイトと enabled と宣言と、アーカイブに残す物と分類だけ（source・options・bytes は 1 つのバージョンのエンドポイント）
  for (const row of list) {
    assert.deepEqual(Object.keys(row).sort(), ["archive", "category", "enabled", "id", "params", "phase", "sha256", "sites", "version"]);
  }
  assert.deepEqual(
    versionOf(versions, "egov-law-search", "1").body.params.map((p) => p.name),
    ["query"],
  );
});

test("知らない鍵は schema の 400 で、capture-ledger の鍵（maxDepth・variables）は通る。variables の形の誤りも schema の 400", () => {
  const post = (body) => submitCrawl([], { seeds: ["https://laws.e-gov.go.jp/"], ...body }, NOW, RUNS, versions, WINDMILL);
  assert.equal(post({ foo: 1 }).body.message, "body must NOT have additional properties");
  assert.equal(post({ maxDepth: 2, variables: { query: "個人情報" } }).status, 202);
  assert.equal(post({ variables: { query: "個人情報" } }).status, 202);
  assert.equal(post({ variables: [] }).body.message, "body/variables must be object");
  assert.equal(post({ variables: { Query: "x" } }).body.message, "body/variables property name must be valid");
  assert.equal(post({ variables: { query: 1 } }).body.message, "body/variables/query must be string");
  assert.equal(
    post({ variables: { query: "x".repeat(4097) } }).body.message,
    "body/variables/query must NOT have more than 4096 characters",
  );
});

test("必須の変数が無ければ、ほかの値の誤りより先に 400 で名指し、行を立てない —— 登録済みの capture scripts も、このクロール専用の script も", () => {
  const rows = [];
  const post = (body) => submitCrawl(rows, { seeds: ["https://laws.e-gov.go.jp/"], ...body }, NOW, RUNS, versions, WINDMILL);
  assert.deepEqual(post({}), {
    status: 400,
    body: {
      error: "missing variables",
      names: ["query"],
      diagnostics: [{ file: "egov-law-search.ts", code: "BH0001", message: "必須の変数 query が渡されていない" }],
    },
  });
  // 知らない名前を一緒に送っても、先に言うのは足りない名前
  assert.deepEqual(post({ variables: { qeury: "x" } }).body.names, ["query"]);
  const onSite = (body) => submitCrawl(rows, { seeds: ["https://site.test/"], ...body }, NOW, RUNS, versions, WINDMILL);
  assert.deepEqual(onSite({ scripts: [declaring("a", 'q: z.string()'), declaring("b", 'r: z.string(), q: z.string()')] }).body, {
    error: "missing variables",
    names: ["q", "r"],
    diagnostics: [
      { file: "inline-a.ts", code: "BH0001", message: "必須の変数 q が渡されていない" },
      { file: "inline-b.ts", code: "BH0001", message: "必須の変数 r が渡されていない" },
      { file: "inline-b.ts", code: "BH0001", message: "必須の変数 q が渡されていない" },
    ],
  });
  assert.equal(rows.length, 0, "断った本は行にしない");
  // .optional() は渡さなくてよい
  assert.equal(onSite({ scripts: [declaring("a", "q: z.string().optional()")] }).status, 202);
});

test("値は宣言に照らして capture-ledger と同じ順と文で 400 —— 別の種類か形の宣言 → シークレットの名前 → 知らない名前 → 形に合わない", () => {
  const post = (body) => submitCrawl([], { seeds: ["https://site.test/"], ...body }, NOW, RUNS, versions, WINDMILL);
  // 宣言の無い名前は渡せない。宣言の無い「このクロール専用の script」が在っても同じ（読むなら defineParams で宣言する）
  assert.deepEqual(post({ variables: { qeury: "x" } }), { status: 400, body: { error: "unknown variables", names: ["qeury"] } });
  assert.deepEqual(post({ scripts: [probe()], variables: { anything: "x" } }), {
    status: 400,
    body: { error: "unknown variables", names: ["anything"] },
  });
  // 同じ名前を別の種類か別の形で宣言している —— どちらにも渡せない
  const opt = "q: z.string().optional()";
  assert.deepEqual(post({ scripts: [declaring("a", opt), { inline: { ...declaring("b", "r: z.string().optional()").inline, params: [{ name: "q", kind: "secret" }] } }] }), {
    status: 400,
    body: { error: "conflicting params", names: ["q"] },
  });
  assert.deepEqual(post({ scripts: [declaring("a", opt), declaring("b", "q: z.string().min(1).optional()")] }), {
    status: 400,
    body: { error: "conflicting params", names: ["q"] },
  });
  // 同じ形なら 1 つの変数
  assert.equal(post({ scripts: [declaring("a", opt), declaring("b", opt)], variables: { q: "x" } }).status, 202);
  // シークレットの名前を変数で渡している（記録に値が残る）
  assert.deepEqual(post({ scripts: [probe([{ name: "api_token", kind: "secret" }])], variables: { api_token: "x" } }), {
    status: 400,
    body: { error: "secrets cannot be passed as variables", names: ["api_token"] },
  });
  // 形に合わない値。全部を名指し、理由は hint に、文ごとの鍵と値の組は hints に（hint は組の文を " / " で繋いだ字）
  const typed = declaring("a", 'level: z.enum(["low", "high"]), word: z.string().min(2).max(3), code: z.string().length(2)');
  assert.deepEqual(post({ scripts: [typed], variables: { level: "mid", word: "x", code: "abc" } }), {
    status: 400,
    body: {
      error: "invalid variables",
      names: ["code", "level", "word"],
      hint: "code は 2 字まで / level は low・high のどれか / word は 2 字以上",
      hints: [
        { key: "variables.tooLong", params: { name: "code", max: 2 }, text: "code は 2 字まで" },
        { key: "variables.notInEnum", params: { name: "level", values: ["low", "high"] }, text: "level は low・high のどれか" },
        { key: "variables.tooShort", params: { name: "word", min: 2 }, text: "word は 2 字以上" },
      ],
    },
  });
  assert.deepEqual(post({ scripts: [typed], variables: { level: "low", word: "abcd", code: "ab" } }).body.hint, "word は 3 字まで");
  // 長さは code point で数える（capture-ledger の Ajv の決まりと同じ）
  assert.equal(post({ scripts: [typed], variables: { level: "low", word: "𠮷野", code: "𠮷野" } }).status, 202);
});

test("このクロール専用の script の params に変数は書けない。宣言の形の誤りは schema の 400、同じ名前が 2 度あるのは capture-ledger の handler の 400", () => {
  const post = (body) => submitCrawl([], { seeds: ["https://site.test/"], ...body }, NOW, RUNS, versions, WINDMILL);
  assert.deepEqual(post({ scripts: [probe([{ name: "q", kind: "variable", required: true, summary: "語" }])] }), {
    status: 400,
    body: {
      error: "invalid params",
      script: "inline-probe",
      hint: "params に書けるのはシークレットだけ。変数は source の defineParams で宣言する",
      // 値を埋めない文は、params の欄ごと無い
      hints: [{ key: "inlineParams.secretsOnly", text: "params に書けるのはシークレットだけ。変数は source の defineParams で宣言する" }],
    },
  });
  assert.equal(
    post({ scripts: [probe([{ name: "Q", kind: "variable", summary: "語" }])] }).body.message,
    'body/scripts/0/inline/params/0/name must match pattern "^[a-z][a-z0-9_]*$"',
  );
  assert.equal(
    post({ scripts: [probe([{ name: "q", kind: "token", summary: "語" }])] }).body.message,
    "body/scripts/0/inline/params/0/kind must be equal to one of the allowed values",
  );
  assert.equal(
    post({ scripts: [probe([{ name: "q", kind: "secret", default: "x" }])] }).body.message,
    "body/scripts/0/inline/params/0 must NOT have additional properties",
  );
  assert.deepEqual(post({ scripts: [probe([{ name: "q", kind: "secret" }, { name: "q", kind: "secret" }])] }), {
    status: 400,
    body: {
      error: "invalid params",
      script: "inline-probe",
      hint: "params に q が 2 度ある",
      hints: [{ key: "params.duplicateName", params: { name: "q" }, text: "params に q が 2 度ある" }],
    },
  });
});

test("このクロール専用の script のシークレットの宣言は archive: \"keep\" を持てる。ほかの値は capture-ledger v0.90.0 の schema と同じ文で 400", () => {
  const post = (archive) =>
    submitCrawl([], { seeds: ["https://site.test/"], scripts: [probe([{ name: "q", kind: "secret", archive }])] }, NOW, RUNS, versions, WINDMILL);
  assert.equal(post("keep").status, 202);
  // 文は capture-ledger と同じ Fastify の設定（removeAdditional: false・既定の coerceTypes）で、capture-ledger の schema に当てて写した（2026-11-11）。
  // 数・真偽・null は文字列に読み替えられてから enum で断られ、読み替えられない object だけが型の文になる
  for (const archive of ["drop", "", 1, true, null]) {
    assert.equal(
      post(archive).body.message,
      "body/scripts/0/inline/params/0/archive must be equal to one of the allowed values",
      JSON.stringify(archive),
    );
  }
  assert.equal(post({}).body.message, "body/scripts/0/inline/params/0/archive must be string");
});

test("代役の読み手は、見本の形の defineParams を本物と同じ形の宣言にする", () => {
  // 本物の capture-scripts の egov-law-search と、台本の見本
  const egov = versionOf(versions, "egov-law-search", "1").body;
  assert.deepEqual(readDeclared(egov.source), egov.params);
  const sample = scenario.crawls.find((c) => c.crawlId.startsWith("5b0c0007")).scripts[0].inline.source;
  assert.deepEqual(readDeclared(sample), [
    { name: "query", kind: "variable", required: true, summary: "ニュースの検索語", schema: { type: "string", minLength: 1 } },
  ]);
  assert.deepEqual(
    readDeclared('const p = defineParams(\n  z.object({\n    level: z.enum(["low", "high"]).optional(),\n    word: z\n      .string()\n      .max(9)\n      .describe("語 \\"x\\""),\n    code: z.string().length(2),\n  }),\n);'),
    [
      { name: "level", kind: "variable", required: false, schema: { type: "string", enum: ["low", "high"] } },
      { name: "word", kind: "variable", required: true, summary: '語 "x"', schema: { type: "string", maxLength: 9 } },
      { name: "code", kind: "variable", required: true, schema: { type: "string", minLength: 2, maxLength: 2 } },
    ],
  );
  assert.deepEqual(readDeclared("x;"), []);
});

test("POST /api/capture-scripts/check は宣言を返し、行を立てない。欄が出ない理由は diagnostics で、形の誤りは schema の 400", () => {
  const source = declaring("a", 'word: z.string().describe("語")').inline.source;
  const word = { name: "word", kind: "variable", required: true, summary: "語", schema: { type: "string" } };
  assert.deepEqual(checkInline({ source, phase: "behavior" }), { status: 200, body: { params: [word], diagnostics: [] } });
  assert.deepEqual(checkInline({ source: "x;", phase: "behavior" }), { status: 200, body: { params: [], diagnostics: [] } });
  assert.deepEqual(checkInline({ source: "x;", phase: "preload" }).body.diagnostics, []);
  assert.deepEqual(checkInline({ source, phase: "preload" }).body.diagnostics, [
    { file: "inline-check.ts", code: "BH0004", message: "preload では defineParams を使えない (受け皿が無い)" },
  ]);
  assert.deepEqual(checkInline({ source: "const v = defineParams(schema);", phase: "behavior" }).body, {
    params: [],
    diagnostics: [{ file: "inline-check.ts", code: "BH0002", message: "defineParams の引数を読めない (z.object({ … }) をその場に書く)" }],
  });
  assert.equal(checkInline({ source: "x;" }).body.message, "body must have required property 'phase'");
  assert.equal(checkInline({ phase: "behavior" }).body.message, "body must have required property 'source'");
  assert.equal(checkInline({ source: 1, phase: "behavior" }).body.message, "body/source must be string");
  assert.equal(checkInline({ source: "x;", phase: "other" }).body.message, "body/phase must be equal to one of the allowed values");
  assert.equal(checkInline({ source: "x;", phase: "behavior", z: 1 }).body.message, "body must NOT have additional properties");
});

test("宣言したシークレットは Windmill の代わりに照らす —— 無い必須の物は path つきで 400、secret でなければ 400、在れば行に名前と path と WARC に残すか", () => {
  const rows = [];
  const secret = (name, required = true) => ({ name, kind: "secret", required, summary: "鍵" });
  const post = (params, now = NOW) =>
    submitCrawl(rows, { seeds: ["https://site.test/"], scripts: [probe(params)] }, now, RUNS, versions, WINDMILL);
  assert.deepEqual(post([secret("nope")]), {
    status: 400,
    body: {
      error: "unknown secrets",
      secrets: [{ name: "nope", path: "f/waggle_secrets/nope", declaredBy: ["inline-probe"] }],
      hint: "wmill variable add <value> f/waggle_secrets/nope --secret",
      hints: [{ text: "wmill variable add <value> f/waggle_secrets/nope --secret" }],
    },
  });
  assert.deepEqual(post([secret("plain_token")]), {
    status: 400,
    body: {
      error: "not a secret variable",
      secrets: [{ name: "plain_token", path: "f/waggle_secrets/plain_token", declaredBy: ["inline-probe"] }],
    },
  });
  // required でない物が Windmill に無ければ、渡さないだけ（スクリプトは undefined を読む）
  assert.equal(post([secret("nope", false)]).status, 202);
  assert.deepEqual(rows[0].secrets, []);
  const done = NOW + RUNS * 1000;
  assert.equal(post([secret("api_token"), { ...secret("login"), archive: "keep" }], done).status, 202);
  const detail = crawlDetail(submittedRow(rows[0], done), rows[0].scripts, rows[0].rules, {
    variables: rows[0].variables,
    secrets: rows[0].secrets,
  });
  // archive は宣言の写し。省いた宣言は null（隠す）
  assert.deepEqual(detail.secrets, [
    { name: "api_token", path: "f/waggle_secrets/api_token", editedAt: scenario.capturedAt, rotated: null, archive: null },
    { name: "login", path: "f/waggle_secrets/login", editedAt: scenario.capturedAt, rotated: null, archive: "keep" },
  ]);
  assert.deepEqual(detail.variables, {});
});

test("同じ名前のシークレットを、WARC に残す宣言と隠す宣言の両方ですると 400 conflicting params（capture-ledger v0.90.0 と同じ）", () => {
  const post = (scripts) => submitCrawl([], { seeds: ["https://site.test/"], scripts }, NOW, RUNS, versions, WINDMILL);
  const token = (name, archive) => ({ ...probe([{ name: "api_token", kind: "secret", ...(archive && { archive }) }]).inline, name });
  assert.deepEqual(post([{ inline: token("a", "keep") }, { inline: token("b") }]), {
    status: 400,
    body: { error: "conflicting params", names: ["api_token"] },
  });
  // 揃っていれば 1 つのシークレット
  assert.equal(post([{ inline: token("a", "keep") }, { inline: token("b", "keep") }]).status, 202);
  assert.equal(post([{ inline: token("a") }, { inline: token("b") }]).status, 202);
});

test("隠すシークレットを送るのに配備の形式が値を置き換えられない物を頼むなら、capture-ledger v0.90.0 と同じ文で 400。行は立たない", () => {
  const rows = [];
  const post = (params, formats) =>
    submitCrawl(rows, { seeds: ["https://site.test/"], scripts: [probe(params)] }, NOW, RUNS, versions, WINDMILL, formats);
  const token = { name: "api_token", kind: "secret" };
  const login = { name: "login", kind: "secret", archive: "keep" };
  assert.deepEqual(post([token, login], ["wacz", "webp", "mhtml", "links"]), {
    status: 400,
    body: {
      error: "formats that cannot hide secrets",
      formats: ["webp", "mhtml"],
      names: ["api_token"],
      hint:
        "CAPTURE_LEDGER_CAPTURE_FORMATS の webp・mhtml は値を置き換えられない (BrowserHive が断る)。" +
        '形式から外すか、値を BrowserHive WARC に残すなら宣言に archive: "keep" と書く',
      hints: [
        {
          key: "formats.cannotHideSecrets",
          params: { formats: ["webp", "mhtml"] },
          text:
            "CAPTURE_LEDGER_CAPTURE_FORMATS の webp・mhtml は値を置き換えられない (BrowserHive が断る)。" +
            '形式から外すか、値を BrowserHive WARC に残すなら宣言に archive: "keep" と書く',
        },
      ],
    },
  });
  assert.equal(rows.length, 0, "断った頼みは行にしない");
  // 残すシークレットだけなら、どの形式でも通る
  assert.equal(post([login], ["wacz", "webp", "html", "mhtml"]).status, 202);
  rows.length = 0;
  // 任意で Windmill に無いシークレットは送られないので、断る理由にならない
  assert.equal(post([{ name: "nope", kind: "secret" }, login], ["wacz", "webp"]).status, 202);
  rows.length = 0;
  // 形式を渡さなければ capture-ledger の既定（wacz だけ）で、台本も同じ
  assert.equal(post([token]).status, 202);
  assert.deepEqual(scenario.captureFormats, ["wacz"]);
});

test("値の 400 は、走行中でも 409 より先（capture-ledger と同じ順）", () => {
  const rows = [];
  submitCrawl(rows, { seeds: ["https://site.test/"] }, NOW, RUNS, versions, WINDMILL);
  const busy = submitCrawl(rows, { seeds: ["https://site.test/"], variables: { qeury: "x" } }, NOW + 1000, RUNS, versions, WINDMILL);
  assert.equal(busy.status, 400);
  assert.equal(submitCrawl(rows, { seeds: ["https://site.test/"] }, NOW + 1000, RUNS, versions, WINDMILL).status, 409);
});

test("行の詳しい所は variables と secrets を必ず持つ —— 台本の 5b0c0007 は変数 query と、隠すシークレット api_token・残すシークレット login、ほかの行は空", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0007"));
  const detail = crawlDetail(c);
  assert.deepEqual(detail.variables, { query: "個人情報" });
  assert.deepEqual(
    detail.secrets.map((s) => [s.name, s.path, s.rotated, s.archive]),
    [
      ["api_token", "f/waggle_secrets/api_token", null, null],
      ["login", "f/waggle_secrets/login", null, "keep"],
    ],
  );
  // 欄は capture-ledger v0.90.0 の secretsOf と同じ（archive は宣言の写しで、"keep" か null）
  for (const s of detail.secrets) {
    assert.deepEqual(Object.keys(s).sort(), ["archive", "editedAt", "name", "path", "rotated"]);
    assert.ok(Date.parse(s.editedAt) > 0);
  }
  // シークレットの宣言はこのクロール専用の script の params に在り、台本の Windmill に両方が置いてある（同じ頼みを送れば通る形）
  assert.deepEqual(
    c.scripts[0].inline.params.map((p) => [p.name, p.kind, p.archive]),
    [
      ["api_token", "secret", undefined],
      ["login", "secret", "keep"],
    ],
  );
  for (const name of ["api_token", "login"]) {
    assert.ok(scenario.windmillSecrets.includes(name), name);
    assert.match(c.scripts[0].inline.source, new RegExp(`__bh\\.secrets\\.${name}\\b`), name);
  }
  const resent = submitCrawl([], { seeds: c.seeds, scripts: [{ inline: c.scripts[0].inline }], variables: c.variables }, NOW, RUNS, versions, WINDMILL);
  assert.equal(resent.status, 202);
  // 台本の sha256 は source の本物の値
  assert.equal(c.scripts[0].sha256, createHash("sha256").update(c.scripts[0].inline.source).digest("hex"));
  const other = crawlDetail(scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0002")));
  assert.deepEqual([other.variables, other.secrets], [{}, []]);
  // 受けた行も同じ欄を持ち、値は一覧の行には出ない
  const rows = [];
  submitCrawl(rows, { seeds: ["https://laws.e-gov.go.jp/"], variables: { query: "個人情報" } }, NOW, RUNS, versions, WINDMILL);
  const mine = crawlDetail(submittedRow(rows[0], NOW), rows[0].scripts, rows[0].rules, {
    variables: rows[0].variables,
    secrets: rows[0].secrets,
  });
  assert.deepEqual(mine.variables, { query: "個人情報" });
  assert.deepEqual(mine.secrets, []);
  assert.equal("variables" in submittedRow(rows[0], NOW), false);
});

test("アーカイブの 1 行は、capture-ledger の /api/archives と同じ欄を持ち、台本で上書きできる", () => {
  const rows = archiveRows(["good.wacz", "datapackage-bad-hash.wacz"], scenario);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(), LEDGER_ARCHIVE_KEYS, row.objectKey);
    assert.ok(screenshotShaped(row.screenshot), row.objectKey);
  }
  const bad = rows.find((row) => row.objectKey === "sandbox/datapackage-bad-hash.wacz");
  assert.equal(bad.waczComplete, false);
});

test("一覧の答えは、capture-ledger と同じく絞り・続き・門を持つ（CAPTURE-25）", () => {
  const row = (n, over = {}) => ({
    id: `a0000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    sourceUrl: `https://Site.test/${String(n)}`,
    waczComplete: n % 3 === 0 ? null : n % 2 === 0,
    capturedAt: new Date(Date.UTC(2026, 11, 1) - n * 3_600_000).toISOString(),
    ...over,
  });
  const rows = Array.from({ length: 7 }, (_, i) => row(i + 1));
  const q = (text) => new URLSearchParams(text);
  // 絞り（大文字と小文字を区別しない・since は含み until は含まない・完全か）
  assert.deepEqual(archivesAnswer(rows, q("url=site.TEST/7")).archives.map((r) => r.sourceUrl), ["https://Site.test/7"]);
  const since = rows[2].capturedAt;
  assert.deepEqual(archivesAnswer(rows, q(`since=${since}`)).archives.length, 3);
  assert.deepEqual(archivesAnswer(rows, q(`until=${since}`)).archives.length, 4);
  assert.deepEqual(archivesAnswer(rows, q("complete=unknown")).archives.map((r) => r.waczComplete), [null, null]);
  // 続き: 印の行の後ろから。最後のページの next は null
  const first = archivesAnswer(rows, q(""), { pageSize: 3 });
  assert.equal(first.archives.length, 3);
  assert.deepEqual(first.next, { before: rows[2].capturedAt, beforeId: rows[2].id });
  const second = archivesAnswer(rows, q(new URLSearchParams(first.next).toString()), { pageSize: 3 });
  assert.deepEqual(second.archives.map((r) => r.id), [rows[3].id, rows[4].id, rows[5].id]);
  const third = archivesAnswer(rows, q(new URLSearchParams(second.next).toString()), { pageSize: 3 });
  assert.deepEqual(third, { archives: [rows[6]], next: null });
  // 門: 頼めない人の絞り・beforeId は空、絞らなければ頭のページで next は null
  for (const text of ["url=site", "complete=no", `before=${since}&beforeId=${rows[2].id}`]) {
    assert.deepEqual(archivesAnswer(rows, q(text), { canSubmit: false }), { archives: [], next: null }, text);
  }
  assert.deepEqual(archivesAnswer(rows, q(""), { canSubmit: false, pageSize: 3 }).next, null);
});

test("見えない行は一覧に出るが、署名は出ない", () => {
  const names = ["good.wacz"];
  const ghost = archiveRows(names, { ...scenario, hidden: ["ghost.wacz"] }).find(
    (row) => row.objectKey === "sandbox/ghost.wacz",
  );
  assert.ok(ghost);
  assert.equal(signedUrlOf(ghost.id, names), undefined);
  assert.equal(signedUrlOf("not-an-id", names), undefined);
});

/** capture-ledger の src/api/search.ts が当たり 1 件に返す欄（CAPTURE-53 の後。highlight は本文に当たったときだけ）。 */
const LEDGER_HIT_KEYS = [
  "archiveId",
  "capturedAt",
  "highlight",
  "labels",
  "objectKey",
  "sourceUrl",
  "stage",
  "text",
  "textTruncated",
  "textWithheld",
  "title",
  "url",
];
const SEARCH_NAMES = ["datapackage-bad-hash.wacz", "good.wacz"];
const ask = (params, s = scenario, names = SEARCH_NAMES) => searchOf(names, s, new URLSearchParams(params));

test("検索のエンドポイントは、写しの行が在るアーカイブでは写しの行だけ、無いアーカイブは文書の行を返し、見えないアーカイブは出さない", () => {
  const answer = ask({ q: "ランプ" });
  assert.equal(answer.status, 200);
  assert.deepEqual(
    answer.body.hits.map((hit) => [hit.objectKey, hit.stage]),
    [
      ["sandbox/datapackage-bad-hash.wacz", null],
      ["sandbox/good.wacz", "after-capture-scripts"],
    ],
  );
  // total は返した当たりの数（capture-ledger も見せてよい物だけを数える）
  assert.equal(answer.body.total, 2);
  // good.wacz の文書の行も同じ語を含むが、写しの行が在るので引かない。ghost.wacz は見えない
  assert.equal(answer.body.hits.some((hit) => hit.objectKey === "sandbox/ghost.wacz"), false);
});

test("検索の当たり 1 件は、capture-ledger と同じ欄を持ち、写しの URL は urn、文書の URL は取り込んだ URL", () => {
  const { hits } = ask({ q: "ランプ" }).body;
  for (const hit of hits) assert.deepEqual(Object.keys(hit).sort(), LEDGER_HIT_KEYS, hit.objectKey);
  const [doc, snapshot] = hits;
  assert.equal(doc.url, doc.sourceUrl);
  assert.match(snapshot.url, /^urn:browserhive:snapshot:after-behaviors:/);
  assert.match(snapshot.highlight[0], /<em>ランプ<\/em>/);
});

test("検索は題か本文に、大小を問わず語を含む行に当たり、題だけの当たりには highlight が無い", () => {
  const s = { ...scenario, hidden: [], searchPages: { "x.wacz": [{ title: "Desk Lamp", text: "a light" }] } };
  const { hits } = ask({ q: "LAMP" }, s, ["x.wacz"]).body;
  assert.equal(hits.length, 1);
  assert.equal("highlight" in hits[0], false);
  assert.equal(ask({ q: "nothing-here" }, s, ["x.wacz"]).body.total, 0);
});

test("検索のエンドポイントは、q の無い・空の・ほかの欄のある問いを 400 で断る（capture-ledger の schema と同じ）", () => {
  assert.equal(ask({}).status, 400);
  assert.equal(ask({ q: "" }).status, 400);
  assert.equal(ask({ q: "ランプ", size: "10" }).status, 400);
  assert.match(ask({ q: "" }).body.message, /must NOT have fewer than 1 characters/);
});

test("署名の代わりに、置き場の file:// の URL を返す", () => {
  assert.deepEqual(signedUrlOf(idOf("good.wacz"), ["good.wacz"]), {
    url: "file:///samples/good.wacz",
    expiresIn: 300,
  });
});

test("id は名前から決まり、UUID の形をしている", () => {
  assert.equal(idOf("good.wacz"), idOf("good.wacz"));
  assert.notEqual(idOf("good.wacz"), idOf("ghost.wacz"));
  assert.match(idOf("good.wacz"), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
});

// ── 規則の並び（capture-ledger v0.62.0 の src/crawl/rules.ts と src/api/crawls.ts から写した）──

test("規則を省けば、capture-ledger の既定（same-origin を辿る 1 本）で固定する", () => {
  const rows = [];
  submitCrawl(rows, { seeds: ["https://site.test/"] }, NOW, RUNS, versions);
  assert.deepEqual(rows[0].rules, [{ follow: "same-origin" }]);
  assert.deepEqual(crawlDetail(submittedRow(rows[0], NOW), [], rows[0].rules).rules, [{ follow: "same-origin" }]);
});

test("規則は読んだ形で固定する —— 前方一致は正規化した URL", () => {
  const rows = [];
  const answer = submitCrawl(
    rows,
    {
      seeds: ["https://www.site.test/"],
      rules: [{ skip: "HTTPS://WWW.Site.test:443/search" }, { skip: "ads.site.test" }, { follow: "same-site" }, { capture: "any" }],
    },
    NOW,
    RUNS,
    versions,
  );
  assert.equal(answer.status, 202);
  assert.deepEqual(rows[0].rules, [
    { skip: "https://www.site.test/search" },
    { skip: "ads.site.test" },
    { follow: "same-site" },
    { capture: "any" },
  ]);
});

test("規則の 400 は capture-ledger と同じ 3 つの文で、名指す物も同じ形。scope は知らない鍵", () => {
  const rows = [];
  const say = (body) => submitCrawl(rows, { seeds: ["https://www.site.test/"], ...body }, NOW, RUNS, versions);
  assert.deepEqual(say({ rules: [{ follow: "same-host" }, { skip: "ADS.site.test" }] }), {
    status: 400,
    body: { error: "invalid rule patterns", rules: [{ rule: 2, pattern: "ADS.site.test" }] },
  });
  assert.deepEqual(say({ rules: [{ follow: "same-site" }, { skip: "ads.site.test" }] }), {
    status: 400,
    body: { error: "rules that can never match", rules: [{ rule: 2, coveredBy: 1 }] },
  });
  assert.deepEqual(
    say({ seeds: ["https://www.site.test/", "https://ads.site.test/"], rules: [{ skip: "ads.site.test" }, { follow: "same-site" }] }),
    { status: 400, body: { error: "seeds the rules do not follow", seeds: ["https://ads.site.test/"] } },
  );
  assert.equal(say({ scope: "same-host" }).body.message, "body must NOT have additional properties");
  assert.equal(say({ rules: [] }).body.message, "body/rules must NOT have fewer than 1 items");
  assert.equal(say({ rules: [{ follow: "a", skip: "b" }] }).body.message, "body/rules/0 must NOT have more than 1 properties");
  assert.equal(say({ rules: [{ crawl: "any" }] }).body.message, "body/rules/0 must NOT have additional properties");
  assert.equal(rows.length, 0, "断った本は行にしない");
});

test("代役の same-site は、ホスト名の最後の 2 ラベルで近似する（Public Suffix List を持たない）", () => {
  const rows = [];
  // capture-ledger なら example.co.jp と other.co.jp は別のサイト。代役は co.jp で同じと読む —— docs の development に書いてある
  const answer = submitCrawl(
    rows,
    { seeds: ["https://www.example.co.jp/"], rules: [{ follow: "same-site" }, { skip: "other.co.jp" }] },
    NOW,
    RUNS,
    versions,
  );
  assert.deepEqual(answer.body, { error: "rules that can never match", rules: [{ rule: 2, coveredBy: 1 }] });
});

test("確かめのエンドポイントは、行ごとの読めた種類と覆い、起点ごとのサイトと辿るかを、capture-ledger と同じ形で返す", () => {
  const answer = crawlRulesCheck(
    ["https://www.site.test/", "not a url"],
    ["follow:same-site", "skip:ads.site.test", "skip:HTTPS://WWW.Site.test:443/a", "capture:*.x"],
  );
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body, {
    seeds: [
      { url: "https://www.site.test/", valid: true, site: "site.test", followed: true },
      { url: "not a url", valid: false },
    ],
    rules: [
      { rule: 1, action: "follow", kind: "scope", pattern: "same-site" },
      { rule: 2, action: "skip", kind: "domain", pattern: "ads.site.test", coveredBy: 1 },
      { rule: 3, action: "skip", kind: "prefix", pattern: "https://www.site.test/a", coveredBy: 1 },
      { rule: 4, action: "capture", kind: "invalid", pattern: "*.x" },
    ],
    ok: false,
  });
  assert.equal(crawlRulesCheck([], ["crawl:any"]).status, 400);
});

test("判断のエンドポイントは、台本の行の規則・判断・robots を返す（受けた行は空）", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0007"));
  const answer = decisionsOf(c);
  // robotsOverridden は capture-ledger v0.117.0 から（t-6bc6）、robotsFetches は v0.136.0 から（CAPTURE-475）
  assert.deepEqual(Object.keys(answer), ["crawlId", "rules", "decisions", "robots", "robotsOverridden", "robotsFetches"]);
  assert.ok(answer.decisions.length > 0 && answer.robots.length > 0, "画面の絵に出す行がある");
  // 台本の規則は capture-ledger が断らない並びであること（覆われた行を絵に載せない）
  const seeds = c.seeds.map((seed) => new URL(seed).href);
  assert.equal(submitCrawl([], { seeds, rules: c.rules, scripts: [] }, NOW, RUNS, versions).status, 202);
  assert.deepEqual(decisionsOf({ crawlId: "x" }), {
    crawlId: "x",
    rules: [{ follow: "same-origin" }],
    decisions: [],
    robots: [],
    robotsOverridden: [],
    robotsFetches: [],
  });
});

/** capture-ledger v0.117.0 の `robotsOverridden` の 1 行の欄（t-6bc6）。`lines` は v0.136.0 から（CAPTURE-475）。 */
const LEDGER_ROBOTS_OVERRIDDEN_KEYS = ["exemptionId", "hostname", "pages", "failed", "samples", "lines"].sort();
/** `robots` の 1 行の欄。`limited` は v0.117.0 から、`lines` は v0.136.0 から。 */
const LEDGER_ROBOTS_KEYS = ["hostname", "pages", "limited", "samples", "lines"].sort();
/** `lines` の 1 つの欄（capture-ledger v0.136.0。CAPTURE-475）。 */
const LEDGER_ROBOTS_LINE_KEYS = ["line", "rule", "groupLine", "agents", "token", "bodySha256", "pages", "samples"].sort();

test("例外で外した見本のクロールは、ページの robotsExemptionId と判断の robotsOverridden が同じ例外を指す", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0004"));
  const overridden = decisionsOf(c).robotsOverridden;
  assert.ok(overridden.length > 0);
  for (const row of overridden) assert.deepEqual(Object.keys(row).sort(), LEDGER_ROBOTS_OVERRIDDEN_KEYS);
  const pages = pageList(c, new URLSearchParams()).body.pages;
  const lifted = pages.filter((page) => page.robotsExemptionId !== null);
  // 外したページの数は、例外とホスト名ごとの撮れた数（pages）と撮れなかった数（failed）の合計と同じ。番号は台本の例外に在る
  assert.equal(lifted.length, overridden.reduce((n, row) => n + row.pages + row.failed, 0));
  assert.equal(lifted.filter((page) => page.state === "captured").length, overridden.reduce((n, row) => n + row.pages, 0));
  // robots の行は limited を持ち（台本が省いた行は 0）、上限で止まったページの数と同じ
  for (const one of scenario.crawls) for (const row of decisionsOf(one).robots) assert.deepEqual(Object.keys(row).sort(), LEDGER_ROBOTS_KEYS, one.crawlId);
  const robots = decisionsOf(c).robots;
  assert.equal(robots.reduce((n, row) => n + row.limited, 0), pages.filter((page) => page.reason === "robots-exemption-limit").length);
  assert.equal(robots.reduce((n, row) => n + row.pages, 0), pages.filter((page) => page.state === "skipped").length);
  for (const page of lifted) {
    assert.ok(overridden.some((row) => row.exemptionId === page.robotsExemptionId && row.samples.includes(page.url)), page.id);
    assert.ok(scenario.exemptions.some((row) => row.id === page.robotsExemptionId), page.id);
  }
  // 型に当たったが上限で止まったページと、robots.txt で撮らなかったページも 1 つずつ持つ（結末の字を見る場）
  assert.deepEqual(pages.filter((page) => page.state === "skipped").map((page) => page.reason).sort(), ["robots", "robots-exemption-limit"]);
  // 当たった行（v0.136.0）: 束の lines の和は、robots では束の pages、robotsOverridden では pages + failed。ページの robotsMatch の
  // 番号は、その束の lines に在る
  for (const row of [...robots, ...overridden]) {
    for (const at of row.lines) assert.deepEqual(Object.keys(at).sort(), LEDGER_ROBOTS_LINE_KEYS);
  }
  for (const row of robots) assert.equal(row.lines.reduce((n, at) => n + at.pages, 0), row.pages);
  for (const row of overridden) assert.equal(row.lines.reduce((n, at) => n + at.pages, 0), row.pages + row.failed);
  for (const page of pages.filter((p) => p.robotsMatch !== null)) {
    const rows = page.robotsExemptionId === null ? robots : overridden;
    assert.ok(rows.some((row) => row.lines.some((at) => at.line === page.robotsMatch.line)), page.id);
  }
  assert.equal(pages.filter((p) => p.robotsMatch !== null).length, 3);
  // 段とホストごとの読みは、読めなかったホストを 1 つ持つ（赤い行を見る場）
  assert.deepEqual(decisionsOf(c).robotsFetches.map((r) => r.outcome), ["fetched", "fetched", "server-error"]);
  // 撮った時の本文（v0.137.0）: 取れた読みと当たった行は同じ本文を指し、代役はその本文だけを返す。行の番号は本文の行に在る
  const sha = decisionsOf(c).robotsFetches[0].bodySha256;
  assert.match(sha, /^[0-9a-f]{64}$/);
  const body = robotsTxtOf(c, sha);
  assert.equal(typeof body, "string");
  for (const row of [...robots, ...overridden]) {
    for (const at of row.lines) {
      assert.equal(at.bodySha256, sha);
      assert.ok(body.split(/\r\n|\r|\n/)[at.line - 1] === at.rule, `${String(at.line)} ${at.rule}`);
    }
  }
  assert.equal(robotsTxtOf(c, "0".repeat(64)), undefined);
  assert.equal(robotsTxtOf(scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0007")), sha), undefined);
});

// ── ページのエンドポイント（capture-ledger v0.69.0 の GET /api/crawls/:id/pages と …/pages/:page/log の形。CAPTURE-18）────────

/** ページの 1 行の欄（一覧の pages[i] と、ログの答えの page）。 */
const LEDGER_PAGE_KEYS = [
  "id",
  "url",
  "depth",
  "state",
  "reason",
  "taskId",
  "archiveId",
  "capturedAt",
  "bundledRev",
  "logCounts",
  // 読み込みの後の節目のスクリーンショット (capture-ledger v0.107.0 の pageOf。CAPTURE-432)
  "screenshot",
  // robots.txt を外した例外の行の番号 (capture-ledger v0.117.0 の pageOf。t-6bc6)
  "robotsExemptionId",
  // robots.txt の当たった行 (capture-ledger v0.136.0 の pageOf。CAPTURE-475)
  "robotsMatch",
].sort();
/** ページの行の logCounts の欄（BrowserHive の答えの log.counts と dropped）。 */
const LOG_COUNTS_KEYS = ["debug", "info", "warn", "error", "dropped"].sort();
/** ログの 1 行で、必ず在る欄と、在ってよい欄（BrowserHive の答えの log.lines[i] をそのまま）。 */
const LINE_REQUIRED = ["at", "ms", "source", "level", "msg"];
const LINE_KEYS = new Set([...LINE_REQUIRED, "dpr", "script", "data", "truncated"]);
const crawlOf = (head) => scenario.crawls.find((c) => c.crawlId.startsWith(head));
const query = (text = "") => new URLSearchParams(text);

test("ページの一覧は { pages, next } で、1 行の欄と logCounts の欄は capture-ledger と同じ。id は数字だけの文字列", () => {
  for (const c of scenario.crawls.filter((x) => x.pages !== undefined)) {
    const answer = pageList(c, query());
    assert.equal(answer.status, 200);
    assert.deepEqual(Object.keys(answer.body), ["pages", "next"]);
    for (const row of answer.body.pages) {
      assert.deepEqual(Object.keys(row).sort(), LEDGER_PAGE_KEYS, `${c.crawlId} ${row.id}`);
      assert.match(row.id, /^[0-9]+$/);
      if (row.logCounts !== null) assert.deepEqual(Object.keys(row.logCounts).sort(), LOG_COUNTS_KEYS);
      assert.ok(screenshotShaped(row.screenshot), `${c.crawlId} ${row.id}`);
    }
  }
  // pages の無い行は空（代役の省略）
  assert.deepEqual(pageList(crawlOf("5b0c0001"), query()).body, { pages: [], next: null });
});

test("一覧は id の昇順で、after の後から limit 件（既定 100）。続きが在れば next は返した最後の id", () => {
  const c = crawlOf("5b0c0009");
  const ids = (text) => pageList(c, query(text)).body.pages.map((p) => p.id);
  assert.deepEqual(ids(""), ["1201", "1202", "1203", "1204"]);
  assert.equal(pageList(c, query()).body.next, null);
  assert.deepEqual(pageList(c, query("limit=2")).body, {
    pages: c.pages.slice(0, 2).map(pageRow),
    next: "1202",
  });
  assert.deepEqual(ids("after=1202&limit=2"), ["1203", "1204"]);
  assert.equal(pageList(c, query("after=1202&limit=2")).body.next, null);
  // id は数として比べる（bigserial を文字列で持つ）
  const wide = { crawlId: "x", pages: [{ id: "10", url: "https://a.test/", state: "pending" }, { id: "9", url: "https://b.test/", state: "pending" }] };
  assert.deepEqual(pageList(wide, query("after=8")).body.pages.map((p) => p.id), ["9", "10"]);
});

test("limit は 1〜500 の整数、after は数字だけ。違えば行を探す前に 400、行が無ければ 404", () => {
  const c = crawlOf("5b0c0009");
  for (const text of ["limit=0", "limit=501", "limit=1.5", "limit=x", "after=12a", "after=-1"]) {
    const answer = pageList(c, query(text));
    assert.equal(answer.status, 400, text);
    assert.match(answer.body.message, new RegExp(`querystring/${text.split("=")[0]}`), text);
    assert.equal(pageList(undefined, query(text)).status, 400, `${text}（行が無くても先に 400）`);
  }
  assert.equal(pageList(c, query("limit=500")).status, 200);
  assert.equal(pageList(c, query("limit=1")).status, 200);
  assert.deepEqual(pageList(undefined, query()), { status: 404, body: { error: "not found" } });
});

test("1 ページのログは { page, log, reason }。行は届いた順のまま、必ず在る欄と在ってよい欄だけ", () => {
  const c = crawlOf("5b0c0009");
  const answer = pageLog(c, "1202");
  assert.equal(answer.status, 200);
  assert.deepEqual(Object.keys(answer.body), ["page", "log", "reason"]);
  assert.deepEqual(answer.body.page, pageRow(c.pages[1]));
  assert.equal(answer.body.reason, null);
  assert.deepEqual(Object.keys(answer.body.log), ["lines", "counts", "dropped"]);
  assert.deepEqual(Object.keys(answer.body.log.counts).sort(), ["debug", "error", "info", "warn"]);
  for (const p of c.pages.filter((x) => x.log !== undefined)) {
    const lines = pageLog(c, p.id).body.log.lines;
    for (const line of lines) {
      for (const key of LINE_REQUIRED) assert.ok(key in line, `${p.id} ${key}`);
      for (const key of Object.keys(line)) assert.ok(LINE_KEYS.has(key), `${p.id} ${key}`);
      assert.equal(line.source === "script", typeof line.script === "string", `${p.id} script は script の行にだけ`);
    }
    const ms = lines.map((line) => line.ms);
    assert.deepEqual(ms, [...ms].sort((a, b) => a - b), `${p.id} ms が減らない`);
  }
});

test("読めないページは log: null と理由 —— taskId の無いページは not-captured、ログの無い取り込みは no-log", () => {
  assert.deepEqual(pageLog(crawlOf("5b0c0009"), "1204").body, {
    page: pageRow(crawlOf("5b0c0009").pages[3]),
    log: null,
    reason: "not-captured",
  });
  assert.equal(pageLog(crawlOf("5b0c0006"), "601").body.reason, "no-log");
  assert.equal(pageLog(crawlOf("5b0c0006"), "602").body.reason, "not-captured");
  // 台本で理由を名指せる（保管庫に無い・契約に合わない）
  const named = { crawlId: "x", pages: [{ id: "1", url: "https://a.test/", state: "captured", taskId: "t", logReason: "manifest-missing" }] };
  assert.equal(pageLog(named, "1").body.reason, "manifest-missing");
  // 数を読んでいないページの logCounts は null
  assert.equal(pageRow(crawlOf("5b0c0006").pages[0]).logCounts, null);
});

test("台本の途中のバージョン: 走行中の行と次のバージョンを書けなかった行は途中で、最後のバージョンまで書けた行は途中でない", () => {
  const row = (id) => crawlRow(crawlOf(id), NOW);
  assert.equal(isPartialBundle(row("5b0c0001")), true, "走行中");
  assert.equal(isPartialBundle(row("5b0c0003")), true, "次のバージョンを書けなかった");
  assert.equal(isPartialBundle(row("5b0c0009")), false, "最後のバージョンまで書けた");
  // 詳しい所も一覧の行と同じに読める（開いた行のページの表の再生のリンクが使う）
  for (const id of ["5b0c0001", "5b0c0003", "5b0c0009"]) {
    const detail = crawlDetail(scenarioAt(crawlOf(id), NOW));
    assert.equal(isPartialBundle(detail), isPartialBundle(row(id)), id);
    assert.equal(detail.finishedAt, row(id).finishedAt, id);
  }
});

test("5b0c0009 のページの表では、WACZ が capture-ledger の指す合本に入った 2 ページにだけ再生のリンクが付く", () => {
  const c = crawlOf("5b0c0009");
  const bundle = crawlDetail(c).replayBundle;
  const pages = pageList(c, query()).body.pages;
  const linked = pages.filter((p) => replayBundleHref("http://127.0.0.1:8899", bundle, p) !== undefined);
  assert.deepEqual(linked.map((p) => [p.id, p.bundledRev]), [["1201", 1], ["1203", bundle.rev]]);
  // バージョンに入ったページは WACZ と撮った時刻を持つ（合本の中で直に開く）。ほかのページは、どちらも持たない
  for (const p of pages) {
    const bundled = p.bundledRev !== null;
    assert.equal(p.archiveId !== null, bundled, p.id);
    assert.equal(p.capturedAt !== null, bundled, p.id);
    if (bundled) assert.match(replayBundleHref("http://127.0.0.1:8899", bundle, p), /#view=replay&/, p.id);
  }
});

test("ページの id が数字だけでなければ 400、ほかの行のページと、行が無ければ 404", () => {
  const c = crawlOf("5b0c0009");
  assert.equal(pageLog(c, "12a").status, 400);
  assert.equal(pageLog(undefined, "12a").status, 400);
  assert.deepEqual(pageLog(c, "601"), { status: 404, body: { error: "not found" } });
  assert.deepEqual(pageLog(undefined, "1202"), { status: 404, body: { error: "not found" } });
});

// ── 1 ページの経緯（capture-ledger v0.100.0 の GET /api/crawls/:id/pages/:page/trace。CAPTURE-270）──────
/** capture-ledger の `captureOf`（src/api/trace.ts）が `.result.json` から選ぶ欄。無い欄は鍵ごと出ない。 */
const LEDGER_CAPTURE_KEYS = new Set([
  "status",
  "timestamp",
  "captureProcessingTimeMs",
  "httpStatusCode",
  "errorDetails",
  "settle",
  "waczStats",
  "completeness",
  "document",
  "windowsNotOpened",
  // CAPTURE-270 の第 4 部: 節目のスクリーンショットの成り行き（BrowserHive v30.2.0 から）と、失敗の時点の絵が在るか
  "screenshots",
  "failureScreenshot",
  // CAPTURE-378: ページの JS が受け取った乱数の記録の要約（BrowserHive WACZ Profile 1.26.0。capture-ledger v0.105.0 から）
  "random",
]);
const TRACE_SAMPLE = "trace-timeline.wacz";
const SAMPLE_NAMES = readdirSync(new URL("../sandbox/samples/", import.meta.url)).filter((name) => name.endsWith(".wacz"));

test("経緯の答えは { page, archive, capture, log, trace, reason } で、page はページの行に submittedAt と finishedAt を足した物", () => {
  let read = 0;
  for (const c of scenario.crawls.filter((x) => x.pages !== undefined)) {
    for (const p of c.pages) {
      const answer = pageTrace(c, p.id, SAMPLE_NAMES);
      assert.equal(answer.status, 200, `${c.crawlId} ${p.id}`);
      assert.deepEqual(Object.keys(answer.body), ["page", "archive", "capture", "log", "trace", "reason"]);
      const { submittedAt, finishedAt, ...row } = answer.body.page;
      assert.deepEqual(row, pageRow(p));
      assert.deepEqual([submittedAt, finishedAt], [p.submittedAt ?? null, p.finishedAt ?? null]);
      // BrowserHive v30.0.0 から載る欄。台本のページが持てば書かれたまま、持たなければ null（capture-ledger v0.101.0 と同じ）
      assert.deepEqual(answer.body.trace, p.trace ?? null);
      if (answer.body.capture === null) assert.equal(answer.body.trace, null);
      // 読めたか読めないかのどちらか: 取り込みの欄が在れば理由は null、無ければ理由が在り、ログも無い
      assert.equal(answer.body.capture === null, answer.body.reason !== null, `${c.crawlId} ${p.id}`);
      if (answer.body.capture === null) {
        assert.equal(answer.body.log, null);
        continue;
      }
      read += 1;
      for (const key of Object.keys(answer.body.capture)) assert.ok(LEDGER_CAPTURE_KEYS.has(key), key);
      for (const key of ["status", "timestamp", "captureProcessingTimeMs"]) assert.ok(key in answer.body.capture, key);
      if (answer.body.log !== null) assert.deepEqual(Object.keys(answer.body.log), ["lines", "counts", "dropped"]);
    }
  }
  assert.ok(read > 0);
});

test("台本の 5b0c000b の 1301 は置き場の trace-timeline.wacz を指し、鍵が出るのは置き場に在る id のときだけ", () => {
  const c = crawlOf("5b0c000b");
  assert.ok(SAMPLE_NAMES.includes(TRACE_SAMPLE), "置き場に見本が在る");
  // id はファイル名から決まる。名前を変えたら、台本の archiveId も変える
  assert.equal(c.pages[0].archiveId, idOf(TRACE_SAMPLE));
  assert.deepEqual(pageTrace(c, "1301", SAMPLE_NAMES).body.archive, {
    id: idOf(TRACE_SAMPLE),
    objectKey: `sandbox/${TRACE_SAMPLE}`,
  });
  // 置き場に無い id（capture-ledger が、閲覧権限のない archive に返す形と同じ）は id だけ
  assert.deepEqual(pageTrace(c, "1301", ["good.wacz"]).body.archive, { id: idOf(TRACE_SAMPLE), objectKey: null });
  assert.deepEqual(pageTrace(crawlOf("5b0c0009"), "1201", SAMPLE_NAMES).body.archive, {
    id: crawlOf("5b0c0009").pages[0].archiveId,
    objectKey: null,
  });
  // WACZ の無いページは archive ごと null
  assert.equal(pageTrace(c, "1302", SAMPLE_NAMES).body.archive, null);
});

test("台本の 5b0c000b の答えから、画面は軸・段・待ちを組める。時間切れの 1302 は止まった段を言える", () => {
  const c = crawlOf("5b0c000b");
  const done = pageTrace(c, "1301", SAMPLE_NAMES).body;
  const axis = axisOf(done);
  assert.equal(axis.fromLog, true);
  // 軸の 0 は、最初の行の時刻からその行の ms を引いた所
  assert.equal(axis.originMs, Date.parse(done.log.lines[0].at) - done.log.lines[0].ms);
  assert.deepEqual(
    stepsOf(done.log.lines, axis.endMs).map((bar) => bar.step),
    ["check-address", "start-recording", "load-pages", "write-formats", "package-wacz"],
  );
  assert.equal(settleOf(done.capture.settle, done.log.lines).toMs - settleOf(done.capture.settle, done.log.lines).fromMs, done.capture.settle.waitedMs);
  assert.equal(stoppedStepOf(done), undefined);

  const timedOut = pageTrace(c, "1302", SAMPLE_NAMES).body;
  assert.equal(timedOut.capture.status, "timeout");
  assert.equal(timedOut.capture.errorDetails.timeoutMs, 30000);
  assert.equal(stoppedStepOf(timedOut), "load-pages");
  assert.ok(timedOut.log.lines.some((line) => line.level === "error"));
});

test("台本の 5b0c000b の 1301 と 1302 は trace を持ち、画面は要求を行から読む。1303 は同じ取り込みを trace の無い形で持つ", () => {
  const c = crawlOf("5b0c000b");
  const done = pageTrace(c, "1301", SAMPLE_NAMES).body;
  // 行の形は BrowserHive の契約のまま（代役は選び直さない）
  assert.deepEqual(Object.keys(done.trace), ["lines", "counts", "dropped"]);
  assert.equal(hasTrace(done), true);
  assert.equal(readsRecords(done), false);
  const requests = requestsOf(done.trace, axisOf(done).endMs);
  // 行の数は、同じ取り込みの記録の数（waczStats）と合う。どれも読み終えていて、棒になる
  assert.equal(requests.length, done.capture.waczStats.totalRecorded);
  assert.deepEqual([...new Set(requests.map((one) => `${one.kind} ${one.shape}`))], ["finished bar"]);
  assert.equal(requestCountsOf(done.trace).total, requests.length);
  // 写しの印は、ログの行から置ける（文書の URL は取り込みの答えの物）
  assert.deepEqual(snapshotsFromLog(done.log.lines, done.capture).map((one) => [one.stage, one.documentUrl]), [["after-load", done.capture.document.url]]);

  // 時間切れ: WACZ は無いが、行は在る。文書の要求が終わっていない
  const timedOut = pageTrace(c, "1302", SAMPLE_NAMES).body;
  assert.equal(timedOut.archive, null);
  assert.deepEqual(requestsOf(timedOut.trace, axisOf(timedOut).endMs).map((one) => [one.kind, one.shape]), [["pending", "open"]]);
  assert.equal(readsRecords(timedOut), false);

  // 1303: 同じ WACZ・同じ取り込みの欄とログで、trace だけが無い（BrowserHive v30.0.0 より前の答えの形）
  const before = pageTrace(c, "1303", SAMPLE_NAMES).body;
  assert.equal(before.trace, null);
  assert.deepEqual(before.archive, done.archive);
  assert.deepEqual(before.capture, done.capture);
  assert.deepEqual(before.log, done.log);
  assert.equal(readsRecords(before), true);
});

// ── 節目のスクリーンショットと、失敗の時点の絵（CAPTURE-270 の第 4 部。BrowserHive v30.2.0 から）──────
/** 筋書きのページと、その取り込みが作った置き場の WACZ（BrowserHive v30.2.0 の e2e の実物）。 */
const SHOT_SAMPLES = [
  ["1304", "with-screenshots.wacz"],
  ["1305", "without-screenshots-withheld.wacz"],
  ["1306", "without-screenshots-secret.wacz"],
];

test("筋書きの 5b0c000b の 1304〜1306 の答えは、置き場の WACZ の中に在るまま（絵の成り行き・ログ・trace の行）", () => {
  const c = crawlOf("5b0c000b");
  for (const [pageId, name] of SHOT_SAMPLES) {
    assert.ok(SAMPLE_NAMES.includes(name), `置き場に ${name} が在る`);
    const answer = pageTrace(c, pageId, SAMPLE_NAMES).body;
    // id はファイル名から決まる。名前を変えたら、筋書きの archiveId も変える
    assert.deepEqual(answer.archive, { id: idOf(name), objectKey: `sandbox/${name}` });
    const wacz = readFileSync(new URL(`../sandbox/samples/${name}`, import.meta.url));
    const inside = JSON.parse(zipEntry(wacz, "datapackage.json").toString("utf8"))["browserhive:capture"];
    const linesOf = (path) =>
      zipEntry(wacz, path).toString("utf8").split("\n").filter((line) => line !== "").map((line) => {
        const { profile: _profile, ...rest } = JSON.parse(line);
        return rest;
      });
    // BrowserHive は、同じ成り行きを答えと datapackage.json の両方に書く。標本は古い取り込み（時点の名 after-behaviors）で、
    // capture-ledger は stage だけを新しい名に寄せて答える（URI は撮った物のまま。CAPTURE-506）
    const renamed = inside.screenshots.map((shot) => (shot.stage === "after-behaviors" ? { ...shot, stage: "after-capture-scripts" } : shot));
    assert.deepEqual(answer.capture.screenshots, renamed, pageId);
    for (const key of ["settle", "completeness", "document"]) assert.deepEqual(answer.capture[key], inside[key], `${pageId} ${key}`);
    assert.deepEqual(answer.log.lines, linesOf("logs/capture.jsonl"), pageId);
    assert.deepEqual(answer.trace.lines, linesOf("trace/events.jsonl"), pageId);
    assert.equal(requestCountsOf(answer.trace).total, answer.trace.lines.length);
    assert.equal(answer.capture.failureScreenshot, false);
    assert.equal(stoppedStepOf(answer), undefined);
  }
});

test("筋書きの 1304 は絵が 2 枚、1305 と 1306 は理由つきで絵が無く、欄の無い 1301 には何も無い", () => {
  const c = crawlOf("5b0c000b");
  const answerOf = (pageId) => pageTrace(c, pageId, SAMPLE_NAMES).body;
  assert.deepEqual(screenshotsOf(answerOf("1304")).map((shot) => [shot.stage, shot.kept]), [["after-load", true], ["after-capture-scripts", true]]);
  assert.equal(readsScreenshots(answerOf("1304")), true);
  // 絵を残さなかった取り込み: 画面は理由を言い、絵のために WACZ を読まない
  assert.deepEqual(screenshotsOf(answerOf("1305")).map((shot) => [shot.stage, shot.kept, shot.skipped]), [["after-load", false, "withheld"], ["after-capture-scripts", false, "withheld"]]);
  assert.deepEqual(screenshotsOf(answerOf("1306")).map((shot) => [shot.stage, shot.kept, shot.skipped]), [["after-load", false, "secret"], ["after-capture-scripts", false, "secret"]]);
  assert.equal(readsScreenshots(answerOf("1305")), false);
  assert.equal(readsScreenshots(answerOf("1306")), false);
  // 伏せた文書（content-type の方針）と、渡したシークレットが、理由の出どころ
  assert.equal(answerOf("1305").capture.document.withheld, "content-type");
  // BrowserHive v30.0.0 の取り込み（1301）と、その trace の無い形（1303）: 絵の欄そのものが無い
  for (const pageId of ["1301", "1303"]) {
    assert.equal("screenshots" in answerOf(pageId).capture, false);
    assert.equal(screenshotsOf(answerOf(pageId)), undefined);
    assert.equal(answerOf(pageId).capture.failureScreenshot, false);
  }
});

test("筋書きの 1307 は文書が 503 を返した取り込みで、失敗の時点の絵が在る。答えは真偽だけを言い、絵は別のエンドポイントが返す", () => {
  const c = crawlOf("5b0c000b");
  const failed = pageTrace(c, "1307", SAMPLE_NAMES).body;
  // 失敗の時点の絵が在るのは、文書が届いた後の失敗（ここでは文書の 5xx）。WACZ は無い
  assert.deepEqual([failed.capture.status, failed.capture.httpStatusCode, failed.capture.errorDetails.type], ["http_error", 503, "http"]);
  assert.equal(failed.archive, null);
  assert.equal(stoppedStepOf(failed), "load-pages");
  assert.equal(failed.page.reason, `http: ${failed.capture.errorDetails.message}`);
  // 答えは、在るかどうかだけ（場所は返さない）
  assert.equal(failed.capture.failureScreenshot, true);
  assert.equal(hasFailureScreenshot(failed), true);
  assert.equal("screenshots" in failed.capture, false);
  // 絵そのもの: 1280×800 の WebP（VP8X の頭の、幅 − 1 と高さ − 1）
  const picture = pageFailureScreenshot(c, "1307");
  assert.equal(picture.status, 200);
  assert.deepEqual(Object.keys(picture.body), ["contentType", "base64"]);
  assert.equal(picture.body.contentType, "image/webp");
  const bytes = Buffer.from(picture.body.base64, "base64");
  assert.equal(`${bytes.subarray(0, 4).toString("latin1")} ${bytes.subarray(8, 16).toString("latin1")}`, "RIFF WEBPVP8X");
  assert.deepEqual([bytes.readUIntLE(24, 3) + 1, bytes.readUIntLE(27, 3) + 1], [1280, 800]);
  assert.equal(typeof failureScreenshotSrc(picture.body), "string");
  // 文書が届く前の時間切れ（1302）には、絵が無い
  const timedOut = pageTrace(c, "1302", SAMPLE_NAMES).body;
  assert.equal(timedOut.capture.failureScreenshot, false);
  assert.deepEqual(pageFailureScreenshot(c, "1302"), { status: 404, body: { error: "not found" } });
  // 断り方は経緯のエンドポイントと同じ: 数字でない id は 400、行かページが無ければ 404
  assert.equal(pageFailureScreenshot(c, "13a").status, 400);
  assert.deepEqual(pageFailureScreenshot(c, "1201"), { status: 404, body: { error: "not found" } });
  assert.deepEqual(pageFailureScreenshot(undefined, "1307"), { status: 404, body: { error: "not found" } });
  // 絵のファイルは、筋書きのページが名指す（読み手を差し替えられる）
  const read = (file) => Buffer.from(`read:${file}`);
  assert.equal(Buffer.from(pageFailureScreenshot(c, "1307", read).body.base64, "base64").toString(), `read:${c.pages.find((p) => p.id === "1307").failureScreenshot}`);
});

// ── 一覧の行の絵（capture-ledger v0.107.0 の行の screenshot と GET /api/archives/:id/screenshots/:stage。CAPTURE-432）──────
/** 置き場の WACZ の、節目のスクリーンショットのレコードの本文（索引の行から引く）。 */
const shotRecordOf = (name, stage) => {
  const wacz = readFileSync(new URL(`../sandbox/samples/${name}`, import.meta.url));
  const line = zipEntry(wacz, "indexes/index.cdxj")
    .toString("utf8")
    .split("\n")
    .find((l) => l.startsWith(`urn:browserhive:screenshot:${stage}:`));
  const at = JSON.parse(line.slice(line.indexOf("{")));
  return warcRecord(zipEntry(wacz, `archive/${at.filename}`), Number(at.offset), Number(at.length));
};

test("代役の絵は、見本の WACZ の after-load のレコードの本文と同じバイト列で、見出しは capture-ledger と同じ 4 つ", () => {
  const answer = stageScreenshotOf(scenario, idOf("with-screenshots.wacz"), "after-load");
  assert.equal(answer.status, 200);
  const record = shotRecordOf("with-screenshots.wacz", "after-load");
  assert.equal(record.headers.get("content-type"), "image/webp");
  assert.ok(answer.picture.equals(record.body), "レコードの本文と 1 バイトも違わない");
  // SOURCE.md に書いた大きさと sha256
  assert.equal(answer.picture.length, 5624);
  assert.equal(createHash("sha256").update(answer.picture).digest("hex"), "fcce557a46dcbd1e26c2a051683605e0541fa241089a4a24685621554480fca9");
  // 置き場に無い id（5b0c0009 の 1201 の WACZ）にも、同じ絵を充てる
  const other = stageScreenshotOf(scenario, crawlOf("5b0c0009").pages.find((p) => p.id === "1201").archiveId, "after-load");
  assert.ok(other.picture.equals(record.body));
  assert.deepEqual(SCREENSHOT_HEADERS, {
    "content-type": "image/webp",
    "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox",
    "cache-control": "private, max-age=300, immutable",
  });
  // 読み手を差し替えられる（筋書きが名指すファイルを読む）
  const read = (file) => Buffer.from(`read:${file}`);
  assert.equal(stageScreenshotOf(scenario, idOf("with-screenshots.wacz"), "after-load", read).picture.toString(), "read:screenshots/marked-search-after-load.webp");
});

test("代役の絵のエンドポイントは、行の screenshot が絵を言うアーカイブとページにだけ 200。ほかの時点と行は 404、形の違う id と時点は 400", () => {
  const rows = [
    ...archiveRows(SAMPLE_NAMES, scenario).map((row) => ({ at: row.objectKey, id: row.id, screenshot: row.screenshot })),
    ...scenario.crawls.flatMap((c) =>
      (c.pages ?? []).filter((p) => typeof p.archiveId === "string").map((p) => ({ at: `${c.crawlId} ${p.id}`, id: p.archiveId, screenshot: pageRow(p).screenshot })),
    ),
  ];
  for (const row of rows) {
    const pictured = typeof row.screenshot?.bytes === "number" && row.screenshot.skipped === undefined;
    assert.equal(stageScreenshotOf(scenario, row.id, "after-load").status, pictured ? 200 : 404, row.at);
    // 一覧に出すのは after-load だけ。筋書きは after-capture-scripts の絵を名指さない
    assert.equal(stageScreenshotOf(scenario, row.id, "after-capture-scripts").status, 404, row.at);
  }
  assert.ok(rows.some((row) => typeof row.screenshot?.bytes === "number"), "絵の在る行が在る");
  assert.deepEqual(stageScreenshotOf(scenario, idOf("good.wacz"), "after-load"), { status: 404, body: { error: "not found" } });
  assert.equal(stageScreenshotOf(scenario, "not-a-uuid", "after-load").status, 400);
  assert.equal(stageScreenshotOf(scenario, idOf("with-screenshots.wacz"), "during-load").status, 400);
});

test("BrowserHive の見本 4 本のアーカイブの行は、同じ WACZ を指す 5b0c000b のページと、撮った時刻と screenshot が同じ。絵の成り行きは WACZ の中のまま", () => {
  const rows = archiveRows(SAMPLE_NAMES, scenario);
  const pages = crawlOf("5b0c000b").pages.filter((p) => typeof p.archiveId === "string");
  for (const name of ["trace-timeline.wacz", "with-screenshots.wacz", "without-screenshots-withheld.wacz", "without-screenshots-secret.wacz"]) {
    const row = rows.find((r) => r.id === idOf(name));
    const same = pages.filter((p) => p.archiveId === row.id);
    assert.ok(same.length > 0, name);
    for (const page of same) {
      assert.equal(row.capturedAt, page.capturedAt, `${name} ${page.id}`);
      assert.deepEqual(row.screenshot, pageRow(page).screenshot, `${name} ${page.id}`);
    }
    // datapackage.json の after-load の項目と同じ（bytes か skipped）。欄の無い WACZ は null（記録が無い）
    const wacz = readFileSync(new URL(`../sandbox/samples/${name}`, import.meta.url));
    const inside = JSON.parse(zipEntry(wacz, "datapackage.json").toString("utf8"))["browserhive:capture"].screenshots;
    const item = inside?.find((one) => one.stage === "after-load");
    assert.deepEqual(
      row.screenshot,
      item === undefined ? null : item.skipped === undefined ? { stage: "after-load", bytes: item.bytes } : { stage: "after-load", skipped: item.skipped },
      name,
    );
  }
});

test("代役のアーカイブの一覧は撮った時刻の新しい順（同じなら名前の順）で、頭の 5 行に絵・残さなかった理由 2 つ・記録なしが並ぶ", () => {
  const rows = archiveRows(SAMPLE_NAMES, scenario);
  for (let i = 1; i < rows.length; i += 1) {
    const [a, b] = [rows[i - 1], rows[i]];
    assert.ok(Date.parse(a.capturedAt) > Date.parse(b.capturedAt) || (a.capturedAt === b.capturedAt && a.objectKey < b.objectKey), `${a.objectKey} → ${b.objectKey}`);
  }
  const head = rows.slice(0, 5).map((row) => {
    const look = lookOf({ screenshot: row.screenshot, archiveId: row.id });
    return look.kind === "picture" ? "絵" : look.why;
  });
  assert.deepEqual(head, ["（伏せた応答）", "（シークレット）", "絵", "（記録なし）", "（記録なし）"]);
  // 筋書きの 5b0c0009 の 1201 は絵、1203 は伏せた応答、WACZ の無い 1202・1204 には何も出さない
  const looks = pageList(crawlOf("5b0c0009"), query()).body.pages.map((p) => lookOf(p)?.kind ?? "-");
  assert.deepEqual(looks, ["picture", "-", "none", "-"]);
});

test("ページの id の綴りは capture-ledger の PAGE_ID（18 桁まで）。外れたら Fastify の schema の文で 400", () => {
  const c = crawlOf("5b0c0009");
  const said = 'params/page must match pattern "^[0-9]{1,18}$"';
  for (const raw of ["13a", "", "1".repeat(19)]) {
    for (const answer of [pageLog(c, raw), pageTrace(c, raw), pageFailureScreenshot(c, raw), pageLinksOf(c, raw)]) {
      assert.deepEqual([answer.status, answer.body.message], [400, said], raw);
    }
  }
  assert.equal(pageLog(c, "1".repeat(18)).status, 404);
  assert.equal(pageList(c, query(`after=${"1".repeat(19)}`)).body.message, 'querystring/after must match pattern "^[0-9]{1,18}$"');
});

test("検索の 400 は capture-ledger の schema の順と文（q の有無 → ほかの欄 → q の長さ）", () => {
  const ask = (q) => searchOf(["good.wacz"], scenario, new URLSearchParams(q));
  assert.equal(ask("").body.message, "querystring must have required property 'q'");
  assert.equal(ask("size=10").body.message, "querystring must have required property 'q'");
  assert.equal(ask("q=a&size=10").body.message, "querystring must NOT have additional properties");
  assert.equal(ask("q=").body.message, "querystring/q must NOT have fewer than 1 characters");
  assert.equal(ask("q=").body.code, "FST_ERR_VALIDATION");
});

test("経緯を読めないページは capture: null と理由 —— taskId の無いページは not-captured、capture の無いページは no-manifest", () => {
  const skipped = pageTrace(crawlOf("5b0c0009"), "1204", SAMPLE_NAMES).body;
  assert.deepEqual([skipped.capture, skipped.log, skipped.reason], [null, null, "not-captured"]);
  // ログを持つページでも、台本に取り込みの欄が無ければ読めない（代役の省略）
  assert.equal(pageTrace(crawlOf("5b0c0009"), "1201", SAMPLE_NAMES).body.reason, "no-manifest");
  // 台本が理由を名指せる
  const named = { crawlId: "x", pages: [{ id: "1", url: "https://a.test/", state: "captured", taskId: "t", traceReason: "manifest-invalid" }] };
  assert.equal(pageTrace(named, "1").body.reason, "manifest-invalid");
  // ログの無い取り込み（BrowserHive v24.0.0 より前）は、理由にならない: log だけが null
  const old = { crawlId: "x", pages: [{ id: "1", url: "https://a.test/", state: "captured", taskId: "t", capture: { status: "success", timestamp: "2026-10-12T08:40:00.000Z", captureProcessingTimeMs: 900, notPicked: 1 } }] };
  assert.deepEqual(pageTrace(old, "1").body, {
    page: { ...pageRow(old.pages[0]), submittedAt: null, finishedAt: null },
    archive: null,
    capture: { status: "success", timestamp: "2026-10-12T08:40:00.000Z", captureProcessingTimeMs: 900, failureScreenshot: false },
    log: null,
    trace: null,
    reason: null,
  });
});

test("経緯も、ページの id が数字だけでなければ 400、ほかの行のページと、行が無ければ 404", () => {
  const c = crawlOf("5b0c000b");
  assert.equal(pageTrace(c, "13a").status, 400);
  assert.equal(pageTrace(undefined, "13a").status, 400);
  assert.deepEqual(pageTrace(c, "1201"), { status: 404, body: { error: "not found" } });
  assert.deepEqual(pageTrace(undefined, "1301"), { status: 404, body: { error: "not found" } });
});

test("failures の要素は { url, depth, reason, page } で、page は同じ行の pages の、同じ URL の failed の行を指す", () => {
  let seen = 0;
  for (const c of scenario.crawls) {
    for (const f of crawlDetail(c).failures) {
      seen += 1;
      assert.deepEqual(Object.keys(f), ["url", "depth", "reason", "page"]);
      const p = (c.pages ?? []).find((x) => x.id === f.page);
      assert.ok(p !== undefined, `${c.crawlId} ${f.page}`);
      assert.deepEqual([p.url, p.state, p.reason], [f.url, "failed", f.reason], `${c.crawlId} ${f.page}`);
    }
  }
  assert.ok(seen > 0);
});

test("台本の 5b0c0009 は、時間切れのページ（warn と error の行）と、捨てた行・途中で切った行を持つ", () => {
  const c = crawlOf("5b0c0009");
  const rows = pageList(c, query()).body.pages;
  const timedOut = rows.find((p) => p.state === "failed" && p.reason.startsWith("timeout"));
  assert.ok(timedOut !== undefined, "時間切れのページ");
  assert.ok(timedOut.logCounts.error > 0, "時間切れのページにも error の行");
  assert.ok(rows.some((p) => p.logCounts?.warn > 0), "warn の行");
  assert.ok(rows.some((p) => p.logCounts === null), "数を読んでいないページ");
  const logs = rows.map((p) => pageLog(c, p.id).body.log).filter((log) => log !== null);
  assert.ok(logs.some((log) => log.dropped > 0), "捨てた行");
  assert.ok(logs.some((log) => log.lines.some((line) => line.truncated === true)), "途中で切った行");
  // 行が名指すスクリプトは、このクロールが走らせた物
  const ran = new Set(crawlDetail(c).scripts.map((s) => s.id));
  for (const log of logs) for (const line of log.lines) if (line.script !== undefined) assert.ok(ran.has(line.script), line.script);
});

test("代役は、型で落ちた 5b0c0008 に取り直した型の誤りを返し、このクロール専用の script に直し方を訊ける", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0008"));
  // 画面が取り直しに行くのは、失敗の文が型の検査で落ちたと言う行だけ
  assert.equal(failedOnTypes(crawlDetail(c).error), true);
  const answer = diagnosticsOf(c);
  assert.equal(answer.status, 200);
  const said = diagnosisOf(answer.status, answer.body);
  assert.equal(said.kind, "errors");
  assert.deepEqual(said.rows.map((r) => `${r.where}:${r.at} ${r.code}`), ["inline-close-banner:2:18 TS7006"]);
  assert.equal(hasErrorsIn(said, "inline-close-banner"), true);
  // 直し方は検査に通った案。差分を元の source に当てると、直したバージョンになる
  const fix = fixOf(c, "close-banner");
  assert.equal(fix.status, 200);
  assert.equal(fixAnswer(fix.status, fix.body).kind, "ok");
  const lines = c.scripts.find((x) => x.id === "inline-close-banner").inline.source.replace(/\n$/, "").split("\n");
  for (const edit of [...fix.body.edits].reverse()) {
    assert.deepEqual(lines.slice(edit.from - 1, edit.to), edit.before);
    lines.splice(edit.from - 1, edit.to - edit.from + 1, ...edit.after);
  }
  assert.equal(`${lines.join("\n")}\n`, fix.body.source);
});

test("代役は Claude を呼ばない —— 台本に無い行・名前の直し方は 404、型で落ちていない行の取り直しは型を通る答え", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0008"));
  assert.equal(fixOf(c, "other").status, 404);
  assert.equal(fixOf(undefined, "close-banner").status, 404);
  const passing = scenario.crawls.find((x) => x.state === "succeeded");
  assert.equal(fixOf(passing, "search").status, 404);
  assert.deepEqual(diagnosisOf(200, diagnosticsOf(passing).body).kind, "clean");
  assert.equal(diagnosticsOf(undefined).status, 404);
});

test("代役の 5b0c0008（型で落ちた行）は、起点のページを pending のまま持つ（capture-ledger と同じ。画面は報告なしと添える）", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0008"));
  const answer = pageList(c, new URLSearchParams());
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.pages.map((p) => [p.url, p.state]), [["https://sandbox.test/news", "pending"]]);
  assert.equal(outcomeOf(answer.body.pages[0], c.state), "pending（報告なし —— クロールが先に終わった）");
});

// ── クロールごとの User-Agent（capture-ledger v0.79.0 から。いまは src/crawl/prepare.ts）──────────────

test("User-Agent は打った字のまま行に残り、詳しい答えが返す。省けば null", () => {
  const start = (body) => {
    const rows = [];
    const answer = submitCrawl(rows, { seeds: ["https://site.test/"], ...body }, NOW, RUNS, versions, WINDMILL);
    return { answer, rows };
  };
  const asked = start({ userAgent: "{chrome} BrowserHive" });
  assert.equal(asked.answer.status, 202);
  assert.equal(crawlDetail(asked.rows[0]).userAgent, "{chrome} BrowserHive");
  const none = start({});
  assert.equal(none.answer.status, 202);
  assert.equal(crawlDetail(none.rows[0]).userAgent, null);
  const blank = start({ userAgent: "   " });
  assert.equal(crawlDetail(blank.rows[0]).userAgent, null);
  for (const userAgent of ["{chrome}", "curl/8.0", "NotBrowserHiveAtAll"]) {
    const unnamed = start({ userAgent });
    assert.equal(unnamed.answer.status, 202);
    assert.equal(crawlDetail(unnamed.rows[0]).userAgent, userAgent);
  }
});

test("User-Agent は capture-ledger と同じ文で断る。行は立たない", () => {
  const refused = (userAgent) => {
    const rows = [];
    const { status, body } = submitCrawl(rows, { seeds: ["https://site.test/"], userAgent }, NOW, RUNS, versions, WINDMILL);
    assert.equal(rows.length, 0);
    // 画面と同じ順で読む（`startAnswer`。schema の 400 は error と message の両方を持つ）
    return [status, body.message ?? body.error];
  };
  assert.deepEqual(refused("クローラー"), [400, "userAgent must be printable ASCII, at most 512 characters"]);
  assert.deepEqual(refused(1), [400, "body/userAgent must be string"]);
});

// ── 乱数を記録するか（capture-ledger v0.105.0 の recordRandom。CAPTURE-378）──────────────

test("recordRandom は行に残り、詳しい答えが真偽で返す。省けば false。真偽でなければ断り、行は立たない", () => {
  const start = (body) => {
    const rows = [];
    const answer = submitCrawl(rows, { seeds: ["https://site.test/"], ...body }, NOW, RUNS, versions, WINDMILL);
    return { answer, rows };
  };
  const asked = start({ recordRandom: true });
  assert.equal(asked.answer.status, 202);
  assert.equal(crawlDetail(asked.rows[0]).recordRandom, true);
  for (const body of [{}, { recordRandom: false }]) {
    const none = start(body);
    assert.equal(none.answer.status, 202);
    assert.equal(crawlDetail(none.rows[0]).recordRandom, false);
  }
  const refused = start({ recordRandom: "true" });
  assert.equal(refused.rows.length, 0);
  assert.equal(refused.answer.status, 400);
  assert.equal(refused.answer.body.message ?? refused.answer.body.error, "body/recordRandom must be boolean");
});

/**
 * capture-ledger の src/crawl/links-read.ts の `LinkGraph` と `PageLinks` の欄 (v0.99.0・CAPTURE-246)。
 */
const LEDGER_LINK_GRAPH_KEYS = ["crawlId", "recorded", "summary", "pages", "bundles", "hosts", "cross", "crossTruncated"].sort();
const LEDGER_LINK_SUMMARY_KEYS = ["pending", "captured", "failed", "skipped", "maxPages", "maxDepth", "closed", "skip", "nofollow", "hosts"].sort();
const LEDGER_LINK_PAGE_KEYS = ["id", "parent", "depth", "url", "title", "state", "reason", "out", "in"].sort();
const LEDGER_LINK_OUT_KEYS = ["followed", "known", "maxPages", "maxDepth", "closed", "skip", "nofollow"].sort();
const LEDGER_PAGE_LINK_KEYS = ["seq", "url", "text", "rule", "outcome", "to"].sort();

test("リンクの構成の答えは、capture-ledger の /api/crawls/:id/links と同じ欄を持つ", () => {
  const recorded = scenario.crawls.filter((c) => c.linkPages !== undefined);
  assert.ok(recorded.length >= 2, "リンクの記録の在る見本が要る");
  for (const c of scenario.crawls) {
    const graph = linkGraphOf(c);
    assert.deepEqual(Object.keys(graph).sort(), LEDGER_LINK_GRAPH_KEYS, c.crawlId);
    assert.equal(graph.recorded, c.linkPages !== undefined, c.crawlId);
    for (const page of graph.pages) {
      assert.deepEqual(Object.keys(page).sort(), LEDGER_LINK_PAGE_KEYS, `${c.crawlId} ${page.id}`);
      if (graph.recorded) assert.deepEqual(Object.keys(page.out).sort(), LEDGER_LINK_OUT_KEYS, page.id);
      else assert.deepEqual([page.out, page.in], [null, null], page.id);
    }
    if (graph.recorded) assert.deepEqual(Object.keys(graph.summary).sort(), LEDGER_LINK_SUMMARY_KEYS, c.crawlId);
    else assert.equal(graph.summary, null, c.crawlId);
  }
});

test("リンクの構成の数は、URL ごとに数えて足し算が合う（内訳 = 束 + ホスト + 行の在る URL。一覧の数とも合う）", () => {
  for (const c of scenario.crawls.filter((x) => x.linkPages !== undefined)) {
    const graph = linkGraphOf(c);
    const s = graph.summary;
    const bundled = graph.bundles.reduce((n, b) => n + b.urls, 0);
    const hosted = graph.hosts.reduce((n, h) => n + h.urls, 0);
    assert.equal(bundled, s.maxPages + s.maxDepth + s.closed, c.crawlId);
    assert.equal(hosted, s.skip, c.crawlId);
    assert.equal(graph.hosts.length, s.hosts, c.crawlId);
    // 行の在る URL (起点を除く) は、ページの数 − 起点
    const seeds = graph.pages.filter((p) => p.parent === null).length;
    assert.equal(s.pending + s.captured + s.failed + s.skipped, graph.pages.length - seeds, c.crawlId);
    // 一覧の「リンク」(規則が通した別々の URL・起点を除く) と合う
    assert.equal(crawlRow(c, NOW).pagesDiscovered, graph.pages.length - seeds + bundled, c.crawlId);
    assert.equal(crawlRow(c, NOW).linksRecorded, true, c.crawlId);
    // 親は、同じクロールのページか null。木に無い辺の両端もページ
    const ids = new Set(graph.pages.map((p) => p.id));
    for (const p of graph.pages) assert.ok(p.parent === null || ids.has(p.parent), `${c.crawlId} ${p.id}`);
    for (const [from, to] of graph.cross) assert.ok(ids.has(from) && ids.has(to) && from !== to, c.crawlId);
  }
});

test("docs の見本（5b0c0003）: 深さで切った 9 本が 4 つの束に、別のホストは 3 個・4 本", () => {
  const graph = linkGraphOf(scenario.crawls.find((c) => c.crawlId.startsWith("5b0c0003")));
  assert.deepEqual(graph.summary, { pending: 0, captured: 7, failed: 0, skipped: 0, maxPages: 0, maxDepth: 9, closed: 0, skip: 4, nofollow: 0, hosts: 3 });
  assert.deepEqual(graph.bundles, [
    { from: "303", outcome: "max_depth", urls: 3 },
    { from: "305", outcome: "max_depth", urls: 2 },
    { from: "306", outcome: "max_depth", urls: 1 },
    { from: "308", outcome: "max_depth", urls: 3 },
  ]);
  assert.deepEqual(graph.hosts[0], { hostname: "github.test", urls: 2 });
  const root = graph.pages[0];
  // 起点: 次の段に入れた 7・落とした 2。深さ 1 の 7 ページが全部、起点へ戻るリンクを持つ
  assert.deepEqual([root.out.followed, root.out.skip, root.in], [7, 2, 7]);
});

test("検索の見本（5b0c0009）: 行の在る URL は、ページの結末（撮れた・取れず・見送り）で数える", () => {
  const graph = linkGraphOf(scenario.crawls.find((c) => c.crawlId.startsWith("5b0c0009")));
  assert.deepEqual([graph.summary.captured, graph.summary.failed, graph.summary.skipped], [1, 1, 1]);
});

test("1 ページの出入りのリンクは、capture-ledger の /api/crawls/:id/links/:page と同じ欄を持つ", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0003"));
  const { status, body } = pageLinksOf(c, "304");
  assert.equal(status, 200);
  for (const link of body.out) assert.deepEqual(Object.keys(link).sort(), LEDGER_PAGE_LINK_KEYS);
  // ガイドのページ: 起点へ戻る 1・もう行がある 3・落とした 1。行き先のページの id が付く
  assert.deepEqual(body.out.map((link) => [link.outcome, link.to]), [
    ["known", "301"],
    ["known", "305"],
    ["known", "306"],
    ["known", "307"],
    ["skip", null],
  ]);
  assert.equal(body.out[4].rule, 0);
  // 入ってくるのは、起点だけ
  assert.deepEqual(body.in.map((link) => link.from), ["301"]);
  // 規則のページへは、起点とガイドから
  assert.deepEqual(pageLinksOf(c, "305").body.in.map((link) => link.from), ["301", "304"]);
  assert.equal(pageLinksOf(c, "999").status, 404);
  assert.equal(pageLinksOf(c, "abc").status, 400);
});

test("リンクの記録の無い行は、ページと親だけ。1 ページの出入りは空", () => {
  const c = scenario.crawls.find((x) => x.crawlId.startsWith("5b0c0006"));
  const graph = linkGraphOf(c);
  assert.equal(graph.recorded, false);
  assert.equal(graph.pages.length, c.pages.length);
  assert.deepEqual(pageLinksOf(c, c.pages[0].id).body, { out: [], in: [] });
});

// ── URL の履歴（CAPTURE-462）──────────────────────────────────────────

/**
 * capture-ledger の URL の履歴の 3 つのエンドポイントの欄（CAPTURE-462）。一覧（`GET /api/history`）の答えと 1 行、行の中の
 * `origin` と `text`、差分（`GET /api/archives/:id/changes`）の答えと、その中の `before`・`after`・`summary`・`quotes` の 1 件。
 * 要約（`POST …/changes/summary`）の答えは、差分の答えに `reused` を足した物。
 */
const LEDGER_HISTORY_KEYS = ["url", "archives", "next"].sort();
const LEDGER_HISTORY_ROW_KEYS = [
  "id",
  "capturedAt",
  "objectKey",
  "crawlId",
  "origin",
  "recipeSha256",
  "browserhiveVersion",
  "text",
  "notComparable",
].sort();
const LEDGER_HISTORY_ORIGIN_KEYS = ["kind", "scheduleId", "scheduleName"].sort();
const LEDGER_HISTORY_TEXT_KEYS = ["stage", "sha256", "chars"].sort();
const LEDGER_ARCHIVE_CHANGE_KEYS = [
  "url",
  "state",
  "reason",
  "sameBy",
  "added",
  "removed",
  "hunks",
  "recipeDiffers",
  "stageDiffers",
  "before",
  "after",
  "summary",
  "significance",
  "headline",
  "quotes",
].sort();
const LEDGER_ARCHIVE_CHANGE_REF_KEYS = ["archiveId", "objectKey", "sourceUrl", "capturedAt", "browserhiveVersion", "stage"].sort();
const LEDGER_ARCHIVE_CHANGE_SUMMARY_KEYS = ["evidence", "model", "promptVersion", "usd"].sort();
const LEDGER_QUOTE_KEYS = ["text", "verified"].sort();

const HISTORY_URL = "https://sandbox.test/pricing";
const HISTORY_NAMES = ["good.wacz"];
/** 見本の取り込みの id（`c01` がいちばん新しい）。 */
const pricing = (n) => `5c0d0c0${String(n)}-6a1e-4000-8000-000000000c0${String(n)}`;
const past = (params, s = scenario, pageSize = undefined) => historyOf(HISTORY_NAMES, s, new URLSearchParams(params), pageSize);
const compare = (beforeId, afterId, made = [], s = scenario) =>
  archiveChangeOf(HISTORY_NAMES, s, afterId, new URLSearchParams({ since: beforeId }), made);

/** 差分の答え 1 つの欄を、入れ子まで照らす。 */
const assertChangeShaped = (body, keys = LEDGER_ARCHIVE_CHANGE_KEYS) => {
  assert.deepEqual(Object.keys(body).sort(), keys, body.state);
  for (const ref of [body.before, body.after]) assert.deepEqual(Object.keys(ref).sort(), LEDGER_ARCHIVE_CHANGE_REF_KEYS, body.state);
  if (body.summary !== null) assert.deepEqual(Object.keys(body.summary).sort(), LEDGER_ARCHIVE_CHANGE_SUMMARY_KEYS, body.state);
  for (const quote of body.quotes) assert.deepEqual(Object.keys(quote).sort(), LEDGER_QUOTE_KEYS, body.state);
};

test("URL の履歴の一覧は、capture-ledger の /api/history と同じ欄を持つ（入れ子の origin と text も。text が null の行も在る）", () => {
  const { status, body } = past({ url: HISTORY_URL });
  assert.equal(status, 200);
  assert.deepEqual(Object.keys(body).sort(), LEDGER_HISTORY_KEYS);
  assert.equal(body.url, HISTORY_URL);
  assert.equal(body.next, null);
  assert.equal(body.archives.length, 6);
  for (const row of body.archives) {
    assert.deepEqual(Object.keys(row).sort(), LEDGER_HISTORY_ROW_KEYS, row.id);
    assert.deepEqual(Object.keys(row.origin).sort(), LEDGER_HISTORY_ORIGIN_KEYS, row.id);
    if (row.text !== null) assert.deepEqual(Object.keys(row.text).sort(), LEDGER_HISTORY_TEXT_KEYS, row.id);
    // 比べられない行は text が null、比べられる行は訳が null（capture-ledger の決まり）
    assert.equal(row.text === null, row.notComparable !== null, row.id);
    // 予定の名前と id は、予定の回の行にだけ在る
    if (row.origin.kind !== "schedule") assert.deepEqual([row.origin.scheduleId, row.origin.scheduleName], [null, null], row.id);
  }
  assert.equal(body.archives.filter((row) => row.text === null).length, 1);
  // 置き場の WACZ の行（アーカイブの行の「履歴」の行き先）も、同じ欄
  const stored = past({ url: "https://sandbox.test/good.wacz" }).body.archives;
  assert.equal(stored.length, 1);
  assert.deepEqual(Object.keys(stored[0]).sort(), LEDGER_HISTORY_ROW_KEYS);
  assert.deepEqual(Object.keys(stored[0].origin).sort(), LEDGER_HISTORY_ORIGIN_KEYS);
  assert.equal(stored[0].id, idOf("good.wacz"));
});

test("同梱の見本の履歴は、予定の回・手で始めたクロール・撮り方が替わる行・比べられない行を持ち、画面の印を全部出す", () => {
  const rows = past({ url: HISTORY_URL }).body.archives;
  for (let i = 1; i < rows.length; i += 1) assert.ok(Date.parse(rows[i - 1].capturedAt) > Date.parse(rows[i].capturedAt), rows[i].id);
  assert.deepEqual(rows.map((row) => row.id), [1, 2, 3, 4, 5, 6].map(pricing));
  assert.deepEqual(rows.map((row) => row.origin.kind), ["schedule", "schedule", "manual", "unknown", "schedule", "schedule"]);
  assert.equal(new Set(rows.filter((row) => row.origin.kind === "schedule").map((row) => row.origin.scheduleName)).size, 2);
  // 予定の名前は、定期実行の画面の見本の予定と同じ
  const schedules = new Map(scenario.schedules.map((schedule) => [schedule.id, schedule.name]));
  for (const row of rows.filter((one) => one.origin.kind === "schedule")) assert.equal(schedules.get(row.origin.scheduleId), row.origin.scheduleName, row.id);
  const marks = historyMarksOf(rows, false);
  assert.deepEqual(marks.map((mark) => mark.change), ["changed", "same", "changed", "not_comparable", "same", "first"]);
  assert.deepEqual(marks.map((mark) => mark.recipeChanged), [false, true, true, false, false, false]);
  // 開いた時に選ばれる 2 本は、要約つきの差分の組
  const picked = pickPair(rows);
  assert.deepEqual([picked.beforeId, picked.afterId], [pricing(2), pricing(1)]);
  assert.equal(compare(picked.beforeId, picked.afterId).body.summary.evidence, false);
});

test("履歴の見本を足しても、アーカイブの一覧に行は増えない（見本の取り込みは履歴のエンドポイントだけが返す）", () => {
  const rows = archiveRows(SAMPLE_NAMES, scenario);
  assert.equal(rows.length, SAMPLE_NAMES.length + scenario.hidden.length);
  assert.equal(rows.some((row) => row.sourceUrl === HISTORY_URL), false);
  // 見えない行は、履歴にも出ない
  assert.equal(historyArchives(SAMPLE_NAMES, scenario).some((archive) => archive.row.id === idOf("ghost.wacz")), false);
  assert.deepEqual(past({ url: "https://sandbox.test/ghost.wacz" }, scenario).body.archives, []);
});

test("履歴の一覧は URL を正規化して引き、新しい順に 1 回分ずつ。続きが在れば next は返した最後の行の時刻", () => {
  // ホスト名の大文字・# より後ろは落ちる。正規化した URL を答えに載せる
  const loose = past({ url: "https://SANDBOX.test/pricing#plans" });
  assert.equal(loose.body.url, HISTORY_URL);
  assert.equal(loose.body.archives.length, 6);
  // 空の path は / に
  assert.equal(past({ url: "https://nothing.test" }).body.url, "https://nothing.test/");
  assert.deepEqual(past({ url: "https://nothing.test" }).body, { url: "https://nothing.test/", archives: [], next: null });
  // 末尾の / の有無は揃えない（別の URL）
  assert.deepEqual(past({ url: `${HISTORY_URL}/` }).body.archives, []);
  // 2 行ずつ読む。next を before に渡すと続きが返り、最後の回は next が null
  const seen = [];
  let before;
  for (let turn = 0; turn < 3; turn += 1) {
    const { body } = past(before === undefined ? { url: HISTORY_URL } : { url: HISTORY_URL, before }, scenario, 2);
    assert.equal(body.archives.length, 2);
    seen.push(...body.archives.map((row) => row.id));
    assert.equal(body.next, turn < 2 ? body.archives[1].capturedAt : null);
    before = body.next;
  }
  assert.deepEqual(seen, [1, 2, 3, 4, 5, 6].map(pricing));
});

test("履歴の一覧は、url の無い・空の・ほかの欄のある問いと形の違う before を schema の 400、読めない URL を 400 invalid url で断る", () => {
  assert.equal(past({}).body.message, "querystring must have required property 'url'");
  assert.equal(past({ url: HISTORY_URL, limit: "5" }).body.message, "querystring must NOT have additional properties");
  assert.equal(past({ url: "" }).body.message, "querystring/url must NOT have fewer than 1 characters");
  assert.equal(past({ url: HISTORY_URL, before: "yesterday" }).body.message, 'querystring/before must match format "date-time"');
  for (const answer of [past({}), past({ url: "" }), past({ url: HISTORY_URL, before: "yesterday" })]) assert.equal(answer.status, 400);
  for (const url of ["not a url", "ftp://sandbox.test/pricing", "sandbox.test/pricing"]) {
    assert.deepEqual(past({ url }), { status: 400, body: { error: "invalid url" } }, url);
  }
});

test("2 本の差分は、capture-ledger の /api/archives/:id/changes と同じ欄を持つ（before・after・summary・quotes の中も）", () => {
  const states = [
    // 要約つきの差分・要約なしの差分（撮り方と比べた行が違う）・同じ・比べられない 2 つ
    [compare(pricing(2), pricing(1)), "diffed"],
    [compare(pricing(5), pricing(3)), "diffed"],
    [compare(pricing(3), pricing(2)), "same"],
    [compare(pricing(4), pricing(1)), "not_comparable"],
    [compare(pricing(6), pricing(1)), "not_comparable"],
  ];
  for (const [answer, state] of states) {
    assert.equal(answer.status, 200);
    assert.equal(answer.body.state, state);
    assert.equal(answer.body.url, HISTORY_URL);
    assertChangeShaped(answer.body);
    // 訳は比べられない答えにだけ、同じ訳は同じ答えにだけ。差分の行は差分の在る答えにだけ
    assert.equal(answer.body.reason !== null, state === "not_comparable");
    assert.equal(answer.body.sameBy !== null, state === "same");
    assert.equal(answer.body.hunks.length > 0, state === "diffed");
  }
  const [summarized, plain, same, uninspected, unwritten] = states.map(([answer]) => answer.body);
  assert.deepEqual([summarized.added, summarized.removed, summarized.recipeDiffers, summarized.stageDiffers], [2, 1, false, false]);
  assert.equal(summarized.summary.evidence, false);
  assert.equal(summarized.quotes.length, 2);
  assert.deepEqual([summarized.before.archiveId, summarized.after.archiveId], [pricing(2), pricing(1)]);
  // 引用は、差分の足した行に在る字（画面が、引用から差分の行へ動ける）
  for (const quote of summarized.quotes) assert.ok(summarized.hunks.flat().some((line) => line.startsWith("+") && line.includes(quote.text)), quote.text);
  assert.deepEqual([plain.summary, plain.significance, plain.headline, plain.quotes], [null, null, null, []]);
  assert.deepEqual([plain.recipeDiffers, plain.stageDiffers], [true, true]);
  assert.deepEqual([plain.before.stage, plain.after.stage], ["after-capture-scripts", null]);
  assert.deepEqual([plain.before.browserhiveVersion, plain.after.browserhiveVersion], ["29.0.1", "29.0.2"]);
  assert.equal(same.sameBy, "digest");
  // 比べられない訳は、今を先に見る。どちらかの撮り方が分からなければ recipeDiffers は null
  assert.deepEqual([uninspected.reason, uninspected.recipeDiffers], ["not_inspected", null]);
  assert.equal(compare(pricing(1), pricing(4)).body.reason, "not_inspected");
  // 代役は比べない: 差分を書いていない 2 本は「WACZ が保管庫に無い」
  assert.equal(unwritten.reason, "wacz_missing");
});

test("2 本の差分は、無い取り込みを 404、URL の違う 2 本を 422、形の違う問いを schema の 400 で断る", () => {
  const unknown = "5c0d0c99-6a1e-4000-8000-000000000c99";
  assert.deepEqual(compare(unknown, pricing(1)), { status: 404, body: { error: "not found" } });
  assert.deepEqual(compare(pricing(2), unknown), { status: 404, body: { error: "not found" } });
  assert.deepEqual(compare(idOf("good.wacz"), pricing(1)), { status: 422, body: { error: "different url" } });
  const ask = (id, params) => archiveChangeOf(HISTORY_NAMES, scenario, id, new URLSearchParams(params));
  assert.equal(ask("nope", { since: pricing(2) }).body.message, 'params/id must match format "uuid"');
  assert.equal(ask(pricing(1), {}).body.message, "querystring must have required property 'since'");
  assert.equal(ask(pricing(1), { since: pricing(2), x: "1" }).body.message, "querystring must NOT have additional properties");
  assert.equal(ask(pricing(1), { since: "nope" }).body.message, 'querystring/since must match format "uuid"');
});

test("要約を頼むと、差分の答えに reused を足した物が返る。2 度目は reused: true で、その後は差分の答えにも要約が載る", () => {
  const made = [];
  assert.equal(compare(pricing(5), pricing(3), made).body.summary, null);
  const first = summarizeChange(HISTORY_NAMES, scenario, pricing(3), { since: pricing(5) }, made);
  assert.equal(first.status, 200);
  assertChangeShaped(first.body, [...LEDGER_ARCHIVE_CHANGE_KEYS, "reused"].sort());
  assert.equal(first.body.reused, false);
  assert.equal(first.body.summary.evidence, false);
  assert.equal(first.body.state, "diffed");
  assert.equal(typeof first.body.headline, "string");
  assert.deepEqual(first.body.hunks, compare(pricing(5), pricing(3)).body.hunks);
  // 画面は答えをそのまま描く: 引用は差分の足した行に在る
  for (const quote of first.body.quotes) assert.ok(first.body.hunks.flat().some((line) => line.startsWith("+") && line.includes(quote.text)), quote.text);
  const again = summarizeChange(HISTORY_NAMES, scenario, pricing(3), { since: pricing(5) }, made);
  assert.equal(again.body.reused, true);
  assert.deepEqual(again.body.summary, first.body.summary);
  const reopened = compare(pricing(5), pricing(3), made).body;
  assertChangeShaped(reopened);
  assert.deepEqual([reopened.summary, reopened.headline, reopened.quotes], [first.body.summary, first.body.headline, first.body.quotes]);
  // 頼んでいない間（別の覚え）は、差分の答えに要約は無い
  assert.equal(compare(pricing(5), pricing(3), []).body.summary, null);
  // 前に作った要約が在る組は、頼んでも Claude を呼ばずに返す
  assert.equal(summarizeChange(HISTORY_NAMES, scenario, pricing(1), { since: pricing(2) }, []).body.reused, true);
});

test("要約の断りは capture-ledger と同じ句: 差分と同じ 404・422、差分が無ければ nothing to summarize、クロールに繋がらなければ no organization", () => {
  const summarize = (id, body, s = scenario) => summarizeChange(HISTORY_NAMES, s, id, body, []);
  assert.deepEqual(summarize("5c0d0c99-6a1e-4000-8000-000000000c99", { since: pricing(2) }), { status: 404, body: { error: "not found" } });
  assert.deepEqual(summarize(pricing(1), { since: idOf("good.wacz") }), { status: 422, body: { error: "different url" } });
  // 同じ・比べられない 2 本
  assert.deepEqual(summarize(pricing(2), { since: pricing(3) }), { status: 422, body: { error: "nothing to summarize" } });
  assert.deepEqual(summarize(pricing(1), { since: pricing(4) }), { status: 422, body: { error: "nothing to summarize" } });
  // 今の取り込みがクロールに繋がらない（費用を数える組織が無い）
  const orphan = structuredClone(scenario);
  orphan.history.urls[HISTORY_URL].find((row) => row.id === pricing(3)).crawlId = null;
  assert.deepEqual(summarize(pricing(3), { since: pricing(5) }, orphan), { status: 422, body: { error: "no organization" } });
  // 代役は Claude を呼ばない: 要約を書いていない差分は、Claude が答えないときと同じ 502
  const silent = structuredClone(scenario);
  silent.history.summaries = [];
  assert.deepEqual(summarize(pricing(3), { since: pricing(5) }, silent), { status: 502, body: { error: "claude failed" } });
  // 本文の形
  assert.equal(summarize(pricing(1), {}).body.message, "body must have required property 'since'");
  assert.equal(summarize(pricing(1), { since: pricing(2), force: true }).body.message, "body must NOT have additional properties");
  assert.equal(summarize(pricing(1), { since: "nope" }).body.message, 'body/since must match format "uuid"');
  assert.equal(summarize("nope", { since: pricing(2) }).body.message, 'params/id must match format "uuid"');
});

test("/api/crawls は capture-ledger と同じく、始めた時刻の新しい順で 50 本まで。並びは台本のまま", () => {
  const rows = Array.from({ length: 51 }, (_, i) => ({ crawlId: String(i), startedAt: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString() }));
  const kept = crawlsPage(rows, 50);
  assert.equal(kept.length, 50);
  assert.equal(kept.some((row) => row.crawlId === "0"), false); // いちばん古い行が外れる
  assert.deepEqual(kept.map((row) => row.crawlId), rows.slice(1).map((row) => row.crawlId)); // 並びは元のまま
  const few = crawlsPage(scenario.crawls.map((c) => crawlRow(c, NOW)), 5).map((row) => row.crawlId.slice(0, 8));
  assert.deepEqual(few, ["5b0c0001", "5b0c0002", "5b0c0007", "5b0c0008", "5b0c0009"]);
  assert.equal(crawlsPage(rows.slice(0, 11), 50).length, 11);
});

test("1 本の答えは、一覧の行と同じ走った回の欄（startedAt・lastJob・schedule…）を持つ（capture-ledger と同じ）", () => {
  for (const c of scenario.crawls) {
    const row = crawlRow(c, NOW);
    const detail = withRunFields(crawlDetail(scenarioAt(c, NOW)), row);
    for (const name of RUN_FIELDS) assert.deepEqual(detail[name], row[name], `${c.crawlId} ${name}`);
  }
});

// ── robots.txt の例外（capture-ledger v0.116.0 の src/api/robots-exemptions.ts の形。t-6bc6）────────────────────

/** 行 1 つの答えの欄（`answerOf`。登録と取り消しの答え）。一覧の行だけが、v0.117.0 から `usedLast24h` も持つ。 */
const LEDGER_EXEMPTION_KEYS = [
  "id",
  "orgId",
  "host",
  "pathPattern",
  "scope",
  "appliesTo",
  "userAgent",
  "reason",
  "dailyLimit",
  "linkLimit",
  "createdBy",
  "createdByName",
  "createdAt",
  "expiresAt",
  "revokedAt",
  "revokedBy",
  "revokedByName",
  "state",
].sort();

const DAY = 86_400_000;
const exemptionBody = (over = {}) => ({
  orgId: "acme",
  host: "Shop.Site.test",
  scope: "seeds",
  userAgent: "BrowserHive/1.0",
  reason: " 持ち主の許しを受けた ",
  expiresAt: new Date(NOW + 30 * DAY).toISOString(),
  ...over,
});

test("例外の行は capture-ledger と同じ欄を持ち、見本は効いている・切れた・取り消したを 1 つずつ持つ", () => {
  for (const c of scenario.exemptions) {
    assert.deepEqual(Object.keys(exemptionRow(c, NOW)).sort(), LEDGER_EXEMPTION_KEYS, c.id);
    assert.match(c.id, /^[1-9][0-9]{0,17}$/);
  }
  const list = exemptionList(scenario.exemptions, NOW);
  for (const row of list) assert.deepEqual(Object.keys(row).sort(), [...LEDGER_EXEMPTION_KEYS, "usedLast24h"].sort(), row.id);
  assert.deepEqual(list.map((row) => row.state).sort(), ["active", "expired", "revoked"]);
  // 並びは登録の新しい順（capture-ledger の listExemptions）
  assert.deepEqual(list.map((row) => row.id), ["1", "3", "2"]);
  // 取り消しが期限切れより先（取り消した行は、期限が過ぎても「取り消した」）
  assert.equal(exemptionRow({ id: "9", expiresInDays: -1, revokedDaysAgo: 2 }, NOW).state, "revoked");
  // 見本の行は、代役の登録の確かめを通る字（効いている行どうしは重ならず、同じホストは同じ User-Agent）
  for (const c of scenario.exemptions) {
    const body = exemptionBody({ host: c.host, pathPattern: c.pathPattern, scope: c.scope, userAgent: c.userAgent, reason: c.reason });
    assert.equal(createExemption([], body, NOW).status, 201, c.id);
  }
});

test("登録: 既定を埋めて 201。ホストは url.host の形に整え、理由は前後の空白を落とす。番号は続きの数", () => {
  const answer = createExemption(scenario.exemptions, exemptionBody(), NOW);
  assert.equal(answer.status, 201);
  const row = exemptionRow(answer.row, NOW);
  assert.deepEqual(Object.keys(row).sort(), LEDGER_EXEMPTION_KEYS);
  assert.deepEqual(
    [row.id, row.host, row.pathPattern, row.appliesTo, row.reason, row.dailyLimit, row.linkLimit, row.state],
    ["4", "shop.site.test", "/", "all", "持ち主の許しを受けた", 100, 20, "active"],
  );
  assert.equal(row.createdAt, new Date(NOW).toISOString());
});

test("登録の断り: 欄の名前と句は capture-ledger と同じ字で、見る順も同じ（最初の 1 つ）", () => {
  const refused = (over) => createExemption([], exemptionBody(over), NOW);
  const table = [
    [{ host: "https://site.test/" }, "host", "host must be a host name (with an optional port), without scheme, path, userinfo or wildcard"],
    [{ host: "*.site.test" }, "host", "host must be a host name (with an optional port), without scheme, path, userinfo or wildcard"],
    [{ pathPattern: "private" }, "pathPattern", "pathPattern must start with /"],
    [{ pathPattern: `/${"a".repeat(256)}` }, "pathPattern", "pathPattern must be at most 256 characters"],
    [{ pathPattern: "/a b" }, "pathPattern", "pathPattern must be one line of printable ASCII without spaces or #"],
    [{ pathPattern: "/a#b" }, "pathPattern", "pathPattern must be one line of printable ASCII without spaces or #"],
    [{ scope: "all" }, "scope", "scope must be seeds or links"],
    [{ appliesTo: "machine" }, "appliesTo", "appliesTo must be all or human"],
    [{ userAgent: "" }, "userAgent", "userAgent is required"],
    [{ userAgent: `BrowserHive/${"1".repeat(512)}` }, "userAgent", "userAgent must be at most 512 characters"],
    [
      { userAgent: "MyBot/1.0" },
      "userAgent",
      "userAgent must be BrowserHive/<version>, optionally followed by (+https://…) naming a page that describes it",
    ],
    [{ reason: "  " }, "reason", "reason must not be blank"],
    [{ reason: "あ".repeat(501) }, "reason", "reason must be at most 500 characters"],
    [{ expiresAt: "2026-12-01T00:00:00" }, "expiresAt", "expiresAt must be an ISO 8601 date-time with an offset"],
    [{ expiresAt: new Date(NOW).toISOString() }, "expiresAt", "expiresAt must be in the future"],
    [{ expiresAt: new Date(NOW + 90 * DAY + 1000).toISOString() }, "expiresAt", "expiresAt must be within 90 days"],
    [{ dailyLimit: 0 }, "dailyLimit", "dailyLimit must be an integer between 1 and 10000"],
    [{ linkLimit: 1001 }, "linkLimit", "linkLimit must be an integer between 1 and 1000"],
  ];
  for (const [over, field, error] of table) {
    assert.deepEqual(refused(over), { status: 400, body: { error, field } }, JSON.stringify(over));
  }
  // 2 つの欄が駄目なら、先に見る欄だけを言う
  assert.equal(refused({ host: "", reason: "" }).body.field, "host");
  // 断りの句は、どれも画面の辞書に訳が在る（辞書に無ければ、届いた英語の句のまま出る）
  const ja = JSON.parse(readFileSync(new URL("../public/i18n/ja.json", import.meta.url), "utf8"));
  for (const [, , error] of table) assert.ok(Object.hasOwn(ja, `ledger.error.${error}`), error);
  // schema が見る物: 知らない鍵と、欄の型
  assert.equal(refused({ note: "x" }).body.message, "body must NOT have additional properties");
  assert.equal(refused({ dailyLimit: 1.5 }).body.message, "body/dailyLimit must be integer");
  assert.equal(refused({ host: 5 }).body.message, "body/host must be string");
});

test("登録の 409: 同じ組織・ホスト・path の型で効いている行（番号つき）と、同じホストの別の User-Agent（その字つき）", () => {
  const active = scenario.exemptions.find((c) => exemptionRow(c, NOW).state === "active");
  const same = { host: active.host, pathPattern: active.pathPattern, userAgent: active.userAgent };
  assert.deepEqual(createExemption(scenario.exemptions, exemptionBody(same), NOW), {
    status: 409,
    body: { error: "an active robots exemption already covers this host and path pattern", id: active.id },
  });
  assert.deepEqual(createExemption(scenario.exemptions, exemptionBody({ ...same, pathPattern: "/other/", userAgent: "BrowserHive/2.0" }), NOW), {
    status: 409,
    body: { error: "active robots exemptions for this host use a different user agent", userAgent: active.userAgent },
  });
  // 切れた行・取り消した行とは重ならない（効いている行だけを見る）
  const expired = scenario.exemptions.find((c) => exemptionRow(c, NOW).state === "expired");
  assert.equal(createExemption(scenario.exemptions, exemptionBody({ host: expired.host, userAgent: "BrowserHive/2.0" }), NOW).status, 201);
  // 別の組織の行とも重ならない
  assert.equal(createExemption(scenario.exemptions, exemptionBody({ ...same, orgId: "other" }), NOW).status, 201);
});

test("取り消し: 効いている行は 200 で取り消した行を返し、もう取り消した行・切れた行は 409、無い行は 404、綴りの違う番号は 400", () => {
  const stateOfRow = (c) => exemptionRow(c, NOW).state;
  const id = (state) => scenario.exemptions.find((c) => stateOfRow(c) === state).id;
  const done = revokeExemption(scenario.exemptions, id("active"), NOW);
  assert.equal(done.status, 200);
  assert.deepEqual(Object.keys(done.body).sort(), LEDGER_EXEMPTION_KEYS);
  assert.deepEqual([done.body.state, done.body.revokedAt, done.body.revokedBy], ["revoked", new Date(NOW).toISOString(), "sandbox"]);
  // 覚えた取り消しを行に重ねると、次の一覧で取り消した行になる
  const after = scenario.exemptions.map((c) => (c.id === id("active") ? { ...c, ...done.edit } : c));
  assert.equal(exemptionList(after, NOW).find((row) => row.id === id("active")).state, "revoked");
  assert.deepEqual(revokeExemption(scenario.exemptions, id("revoked"), NOW), { status: 409, body: { error: "robots exemption is already revoked" } });
  assert.deepEqual(revokeExemption(scenario.exemptions, id("expired"), NOW), { status: 409, body: { error: "robots exemption has already expired" } });
  assert.deepEqual(revokeExemption(scenario.exemptions, "999", NOW), { status: 404, body: { error: "not found" } });
  assert.equal(revokeExemption(scenario.exemptions, "0x1", NOW).body.message, 'params/id must match pattern "^[1-9][0-9]{0,17}$"');
});

// ── 名乗りの答え（capture-ledger の GET /api/me。robots.txt の例外の権限は CAPTURE-509 段 7a から）────────────────

test("/api/me: capture-ledger と同じ欄を持ち、例外の権限は名乗りの組織ごとに見られて編集できる（代役は認可を真似ない）", () => {
  const me = meOf(["acme"]);
  assert.deepEqual(Object.keys(me).sort(), ["canSubmit", "client", "machine", "name", "organizations", "robotsExemptions", "subject"]);
  assert.deepEqual(me.organizations, ["acme"]);
  assert.deepEqual(me.robotsExemptions, {
    state: "ok",
    organizations: { acme: { view: true, edit: true, manage: true, area: "webcapture/acme/robots-exemptions" } },
  });
  assert.deepEqual(meOf(["acme", "globex"]).robotsExemptions.organizations, {
    acme: { view: true, edit: true, manage: true, area: "webcapture/acme/robots-exemptions" },
    globex: { view: true, edit: true, manage: true, area: "webcapture/globex/robots-exemptions" },
  });
  // 組織の無い名乗りは、capture-ledger と同じく訊かずに空
  assert.deepEqual(meOf([]).robotsExemptions, { state: "ok", organizations: {} });
  // 画面は、代役の答えから、表と登録の欄と取り消しを出す
  const access = exemptionsAccess(200, meOf(["acme"]));
  assert.equal(access.tab, true);
  assert.deepEqual(access.editOrgs, ["acme"]);
  assert.deepEqual(access.manage, [{ org: "acme", area: "webcapture/acme/robots-exemptions" }]);
});
