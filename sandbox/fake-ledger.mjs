/**
 * capture-ledger の代役。workbench のサンドボックス (docker-compose.yml の sandbox-ledger) の中で動く。
 *
 * workbench が capture-ledger に訊くエンドポイントと、IdP (手元は capture-ledger の Floci) のサインインに、台本 (scenario.json) と
 * WACZ の置き場から答える。応答の欄は capture-ledger の応答に合わせてある (出どころは
 * 各関数の注記)。認可は真似ない —— 名乗りは何でも通す。サインインは画面を出さずにすぐ戻す
 * (`/sandbox-pool/authorize`)。トークンは署名の無い見本で、名乗りの欄 (`username`・`cognito:groups`) だけを持つ。
 *
 * 署名付き URL の代わりに、置き場の `file://` の URL を返す。検証の daemon
 * (sandbox-validator) も同じ置き場を同じ path に mount しているので、それを読める。
 *
 * `POST /api/crawls` (workbench の新しいクロールの画面) にも答える。受けた行は代役が起きている間だけ在り、
 * 台本の `submit.runsSeconds` 秒走ってから完走になる (台本の行とは別に持つ)。走らせるもの
 * (`scripts`。登録済みの capture scripts の名指しと、このクロール専用の script) も capture-ledger と同じ形で受け、1 本の詳しい所に返す。
 *
 * 登録済みの capture scripts (台本の `catalog`) はバージョンの並びで、source は sandbox/catalog の写しから読む。スクリプトを読むエンドポイント
 * (バージョンの一覧・1 つのバージョン・受け皿の型) にも答える。対象サイト (`sites`) のあるバージョンはサイト用の capture scripts で、capture-ledger と同じく
 * 起点のホストで選び、合わない名指しは 400 で断る。
 *
 * クロールごとの値 (capture-ledger v0.67.0) も受ける。バージョンの `params` (宣言) を一覧と 1 つのバージョンのエンドポイントに出し、頼みの `variables` を
 * 宣言に照らして capture-ledger と同じ文で 400 を言う。宣言したシークレットは、台本の `windmillSecrets` (在る secret 変数の名前)
 * と `windmillVariables` (在るが secret でない変数の名前) を Windmill の代わりにして確かめ、受けた行に名前と path を持つ
 * (値はどこにも無い —— capture-ledger と同じ)。シークレットの宣言の `archive` (値を WARC に残すなら `"keep"`。capture-ledger v0.90.0) も
 * capture-ledger と同じく読み、行に写す。隠すシークレットを送るのに配備の形式 (台本の `captureFormats`) が値を置き換えられない物を
 * 頼むなら、capture-ledger と同じ文で 400。
 *
 * ページのエンドポイント (CAPTURE-18。capture-ledger v0.69.0 の `GET /api/crawls/:id/pages` と `…/pages/:page/log`) にも、台本の行の `pages` から
 * 答える。ログは台本のページの `log` (BrowserHive の答えの log の形) で、無ければ読めない理由を返す。
 *
 * 型で落ちた行の、型の誤りの取り直し (`GET /api/crawls/:id/diagnostics`。capture-ledger v0.69.0) と直し方
 * (`POST …/inline/:name/fix`。v0.71.0。CAPTURE-49) にも、台本の行の `diagnosed` と `fixes` から答える。**代役は Claude を呼ばない。**
 *
 * 検索のエンドポイント (`GET /api/search`。CAPTURE-53) にも、台本の `searchPages` から答える。**代役は OpenSearch を持たない** ——
 * 語を含む行を拾うだけで、点数も分かち書きも無い。
 *
 * クロールの合本 (CAPTURE-54。capture-ledger が段ごとに保管庫へ書く replay.json と pages.json) の欄も返す —— 行と詳しい所の
 * `replayBundle` (台本の行の `replayBundle` から。鍵は capture-ledger と同じ形に組む) と、ページの行の `capturedAt`・`bundledRev`
 * (台本のページから)。**代役は合本を書かない** —— 保管庫も replay も無いので、再生のリンクの先には何も無い。
 *
 * 経緯の答えの絵の欄 (CAPTURE-270 の第 4 部。capture-ledger v0.103.0・BrowserHive v30.2.0 から) も返す —— 取り込みの欄の `screenshots` (節目の
 * スクリーンショットの成り行き。筋書きの `capture` に書かれたまま) と `failureScreenshot` (失敗の時点の絵が在るかの真偽)。
 * 失敗の時点の絵そのもの (`GET /api/crawls/:id/pages/:page/trace/failure-screenshot`) は、筋書きのページの
 * `failureScreenshot` が名指す sandbox/ の下の WebP を、`{ contentType, base64 }` で返す。
 *
 * 断りの答えの `hints` (CAPTURE-294 の段 5。capture-ledger が `hints` を足したバージョン) も返す —— 人に見せる文 (`hint`。今までと同じ字) に
 * 並べて、文ごとの鍵と値の組 (`{ key?, params?, text }`)。workbench は鍵で自分の辞書 (`ledger.hint.<鍵>`) を引いて訳す。
 * 鍵の一覧は下の `HINT_KEYS` (capture-ledger の表の写し)。
 *
 * URL の履歴 (CAPTURE-462) の 3 つのエンドポイントにも、scenario.json の `history` から答える —— 同じ URL の取り込みの一覧
 * (`GET /api/history`)・2 本の差分 (`GET /api/archives/:id/changes`)・その差分の要約 (`POST …/changes/summary`)。
 * **代役は比べも要約もしない** —— 差分と要約は scenario.json に書いた物で、書いていない 2 本は、文字の digest が同じなら「同じ」、
 * 違えば「WACZ が保管庫に無い」と答える。
 *
 * robots.txt の例外 (t-6bc6。capture-ledger v0.116.0) の 3 つのエンドポイントにも、scenario.json の `exemptions` から答える —— 一覧
 * (`GET /api/robots-exemptions`)・登録 (`POST /api/robots-exemptions`)・取り消し (`POST …/:id/revoke`)。画面から足した行と
 * 取り消しは、代役が起きている間だけ覚える。**認可は真似ない**ので、編集の権限が無い・機械の主体・ヘッダの経路の 403 も、
 * 権限を決められない 503 も出ない。名乗りの答え (`GET /api/me`) も返し、例外の権限 (`robotsExemptions`。capture-ledger の
 * CAPTURE-509 段 7a) は、名乗りの組織のどれも見られて編集でき、authzdesk の区分も管理できる (`meOf`。manage と区分の名
 * area は CAPTURE-522)。
 * ページの行の `robotsExemptionId` と、判断の答えの `robotsOverridden` (どちらも v0.117.0 から) も、台本から返す。
 *
 * 試験から関数を import できるように、server は直に走らせたときだけ立てる。
 */
import { createHash, randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** WACZ の置き場。compose の中では /samples (daemon も同じ path で読む)。 */
const SAMPLES = process.env.SANDBOX_SAMPLES ?? "/samples";
const SCENARIO = new URL("./scenario.json", import.meta.url);

/** 台本が `file` で名指すファイル (sandbox/ からの相対)。 */
const readBeside = (file) => readFileSync(new URL(`./${file}`, SCENARIO), "utf8");
const sha256Of = (text) => createHash("sha256").update(text, "utf8").digest("hex");

/**
 * 台本の時刻の基準。代役が起きた時刻に固定する —— 要求のたびの「いま」を基準にすると、
 * 走行中の行はいつ引いても startedSecondsAgo 秒前に始まったことになり、かかった時間が伸びない。
 */
const STARTED = Date.now();

/** capture-ledger と同じ UUID の形の id を、名前から決める (何度起こしても同じ id になる)。 */
export const idOf = (name) =>
  createHash("sha1")
    .update(name)
    .digest("hex")
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12}).*/, "$1-$2-$3-$4-$5");

/**
 * 行の合本の欄 (`replayBundle`)。形は capture-ledger の src/api/crawls.ts の replayBundleOf (v0.73.0。CAPTURE-56) と同じ形 ——
 * 署名の 3 欄 (`signedRev`・`digestKey`・`signError`。v0.74.0 から。workbench は署名の 1 行に読む。CAPTURE-78) は、台本が書かなければ null
 * (署名の設定の無い配備と同じ形)。書けたバージョンも、書けなかった記録も無ければ null。台本の行の `replayBundle` は `{ rev, pages, builtSecondsAgo, error, signedRev, digestKey, signError }` で
 * （`builtAt` は `scenarioAt` が組む）、鍵は capture-ledger と同じ置き場 (`org/<orgId>/crawls/<crawlId>/r<rev>/replay.json`) に組む。`rev` を省いた行は失敗だけの行
 * (鍵・バージョン・ページの数・時刻が null)。受けた行 (`submittedRow`) は null を持つ。
 */
export const replayBundleOf = (c) => {
  const said = c.replayBundle ?? null;
  const rev = said?.rev ?? null;
  const error = said?.error ?? null;
  if (rev === null && error === null) return null;
  return {
    key: rev === null ? null : `org/${c.orgId ?? "acme"}/crawls/${c.crawlId}/r${String(rev)}/replay.json`,
    rev,
    pages: rev === null ? null : said.pages,
    builtAt: rev === null ? null : said.builtAt,
    error,
    signedRev: said?.signedRev ?? null,
    digestKey: said?.digestKey ?? null,
    signError: said?.signError ?? null,
  };
};

/**
 * 台本の行に、時刻を入れる。台本の時刻は「何秒前」で、now (代役が起きた時刻) を基準に組む。走行中は終わりが無い。一覧の行と
 * 詳しい所が同じ時刻を返すように、どちらもこれを通す。workbench は `builtAt` と `finishedAt` を比べて途中のバージョンを見分ける
 * ので、片方だけを固定の日付にできない。
 */
export const scenarioAt = (c, now) => ({
  ...c,
  finishedAt:
    c.state === "running"
      ? null
      : new Date(now - (c.startedSecondsAgo - c.tookSeconds) * 1000).toISOString(),
  ...(typeof c.replayBundle?.builtSecondsAgo === "number" && {
    replayBundle: {
      ...c.replayBundle,
      builtAt: new Date(now - c.replayBundle.builtSecondsAgo * 1000).toISOString(),
    },
  }),
});

/**
 * 始めた時の名前・app client・申告の名前 (capture-ledger v0.112.0。CAPTURE-450)。台本に無い行は null ——
 * 本物でも、それより前の行・定期の回・名前を書いていない app client は null。一覧と 1 本が同じ形で返す。
 * 申告のセッション名は v0.126.0 から `requestedSessionName` (CAPTURE-525)。
 */
const requesterNamesOf = (c) => ({
  requestedByName: c.requestedByName ?? null,
  requestedClient: c.requestedClient ?? null,
  requestedSessionName: c.requestedSessionName ?? null,
});

/** 定期の回の「いま撮る」を押した主体と名前 (capture-ledger v0.113.0)。期限の回と手で始めた行は null。 */
const runRequesterOf = (c) => ({
  runRequestedBy: c.runRequestedBy ?? null,
  runRequestedByName: c.runRequestedByName ?? null,
});

/**
 * /api/crawls が返す本数の上限。capture-ledger の src/api/crawls.ts の `CRAWLS_PAGE`（50）と同じ —— 一覧に出ない古い
 * クロールも、/api/crawls/:id では引ける。台本は 50 本に足りないので、上限の外の行（workbench の「一覧の外」）を
 * 見るときは、代役を host で起こして `SANDBOX_CRAWLS_PAGE` で小さくする（docs の「開発」の「サンドボックスで開く」。
 * container-compose 1.2.0 は environment の値を展開しないので、compose からは渡せない）。
 */
const asked = Number(process.env.SANDBOX_CRAWLS_PAGE);
/** 正の整数の時だけ受ける（空・数でない値で一覧を空にしない）。 */
export const CRAWLS_PAGE = Number.isInteger(asked) && asked > 0 ? asked : 50;
/**
 * capture-ledger と同じく、始めた時刻の新しい順で `page` 本を残す。**並びは台本のまま** —— 並べ替えると docs の絵が
 * 替わる（capture-ledger の並びとは前から違う）。残すかどうかだけを capture-ledger に合わせる。
 */
export const crawlsPage = (rows, page = CRAWLS_PAGE) => {
  const keep = new Set(
    [...rows]
      .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
      .slice(0, page)
      .map((row) => row.crawlId),
  );
  return rows.filter((row) => keep.has(row.crawlId));
};

/**
 * capture-ledger が自分で訳す文 (クロールの失敗の文。capture-ledger の src/i18n/locales の写し。t-evv8)。capture-ledger は、行に
 * 文の鍵と埋めた値 (`errorKey`・`errorParams`) を持ち、頼みの `Accept-Language` の言語で `error` を組んで返す。
 * 鍵の無い行 (flow が報告した文・人が打った字) は、保存された字のまま返す。
 */
const LEDGER_MESSAGES = {
  ja: {
    "crawl.nothingCaptured": "1 枚も撮れませんでした（取れず {failed}・見送り {skipped}）。",
    "crawl.nothingCapturedBecause": "1 枚も撮れませんでした（取れず {failed}・見送り {skipped}）。最初の理由: {reason}",
    "crawl.nothingCapturedBackfilled": "1 枚も撮れませんでした（030 で直した過去の行）",
  },
  en: {
    "crawl.nothingCaptured": "No pages were captured ({failed} failed, {skipped} skipped).",
    "crawl.nothingCapturedBecause": "No pages were captured ({failed} failed, {skipped} skipped). First reason: {reason}",
    "crawl.nothingCapturedBackfilled": "No pages were captured (a past row fixed by migration 030).",
  },
};

/**
 * 頼みの言語。capture-ledger は `Accept-Language` を重みの順に読むが、workbench の中継が運ぶのは `ja` か `en` ちょうどだけ
 * なので、代役はその 2 つだけを見る。**付いていなければ英語** (capture-ledger の既定)。
 */
export const spokenIn = (headers) => (headers["accept-language"] === "ja" ? "ja" : "en");

/** 行の `error` を、その言語で組む。鍵の無い行・知らない鍵の行は、保存された字のまま。 */
export const spoken = (row, lang) => {
  const pattern = typeof row.errorKey === "string" ? LEDGER_MESSAGES[lang][row.errorKey] : undefined;
  if (pattern === undefined) return row;
  return { ...row, error: pattern.replace(/\{(\w+)\}/gu, (_, name) => String(row.errorParams?.[name] ?? "")) };
};

/**
 * 走らせた登録済みの capture scripts の id を、走った順に (capture-ledger v0.134.0 の一覧の `scriptIds`。t-pj3r)。
 * このクロール専用の script (id が `inline-` で始まる物) は除く。
 */
const scriptIdsOf = (scripts) =>
  (scripts ?? []).map((script) => script.id).filter((id) => typeof id === "string" && !id.startsWith("inline-"));

/**
 * /api/crawls の 1 行。欄は capture-ledger の src/api/crawls.ts (v0.107.0) と同じ。v0.57.4 の欄に、合本の欄
 * (`replayBundle`) が v0.73.0 から、`pagesFailed` が v0.77.0 から (capture-ledger と同じく、ページの行の failed を数える)、
 * 定期の回の欄が v0.87.0 から、`dispatch` が v0.98.0 から、`linksRecorded` が v0.99.0 から、始めた者の名前と出どころ
 * (`requestedByName`・`requestedClient`) と申告の名前が v0.112.0 から、「いま撮る」を押した者
 * (`runRequestedBy`・`runRequestedByName`) が v0.113.0 から足された (CAPTURE-450)。申告の名前の欄
 * (`requestedSessionName`) は v0.126.0 からこの名 (CAPTURE-525)。走らせた capture scripts の id (`scriptIds`) は v0.134.0 から (t-pj3r)。
 * 時刻は台本の「何秒前」から、now (代役が起きた時刻) を基準に組む。走行中は終わりが無い。
 */
export const crawlRow = (c, now) => ({
  crawlId: c.crawlId,
  state: c.state,
  stopReason: c.stopReason ?? null,
  seeds: c.seeds,
  scriptIds: scriptIdsOf(c.scripts),
  requestedBy: c.requestedBy ?? "sandbox",
  ...requesterNamesOf(c),
  orgId: c.orgId ?? "acme",
  startedAt: new Date(now - c.startedSecondsAgo * 1000).toISOString(),
  finishedAt: scenarioAt(c, now).finishedAt,
  maxDepth: c.maxDepth ?? 2,
  pagesDiscovered: c.pagesDiscovered ?? 0,
  // リンクを 1 本ずつ残したクロールか (capture-ledger CAPTURE-246)。台本の行が `linkPages` を持てば true
  linksRecorded: c.linkPages !== undefined,
  pagesCaptured: c.pagesCaptured ?? 0,
  pagesFailed: (c.pages ?? []).filter((page) => page.state === "failed").length,
  error: c.error ?? null,
  // 文の鍵と埋めた値 (capture-ledger v0.118.0 から。t-evv8)。capture-ledger が自分で書いた文にだけ在る
  errorKey: c.errorKey ?? null,
  errorParams: c.errorParams ?? null,
  waczCount: c.waczCount ?? 0,
  lastJob: c.lastJobId === undefined ? null : { id: c.lastJobId, depth: c.lastJobDepth ?? 0 },
  // 一番新しい段を Windmill に投げた様子 (capture-ledger CAPTURE-180)。台本に無い行は null (段の行を入れる前の形)
  dispatch: c.dispatch ?? null,
  replayBundle: replayBundleOf(scenarioAt(c, now)),
  // 定期の回の欄 (capture-ledger CAPTURE-173)。手で始めた行は null と 0
  schedule: c.schedule ?? null,
  scheduledFor: c.scheduledSecondsAgo === undefined ? null : new Date(now - c.scheduledSecondsAgo * 1000).toISOString(),
  scheduleMissed: c.scheduleMissed ?? 0,
  ...runRequesterOf(c),
});

/**
 * /api/crawls/:id の、走らせたもの 1 本。欄は capture-ledger v0.61.0 の src/api/crawls.ts と同じ ——
 * 登録済みの capture scripts は身元と対象サイトだけ、そのクロール専用の物にだけ `inline` が付く。**source は載せない**（名前・phase・バイト数）。
 */
const detailScript = (s, i, all) => ({
  id: s.id,
  version: s.version,
  phase: s.phase,
  sha256: s.sha256,
  // 対象サイト。このクロール専用の script と、対象サイトの無い物は空
  sites: s.sites ?? [],
  jsSha256: s.jsSha256 ?? null,
  compiledWith: s.compiledWith ?? null,
  // アーカイブに残す物と、中身を隠した物の別名 (capture-ledger v0.130.0。CAPTURE-74)。番号は、隠した物だけを走る順に数える
  archive: s.archive ?? "source",
  alias:
    s.archive === "digest" ? `hidden-${String(all.slice(0, i + 1).filter((x) => x.archive === "digest").length)}` : null,
  ...(s.inline !== undefined && {
    inline: {
      name: s.inline.name,
      phase: s.inline.phase,
      bytes: Buffer.byteLength(s.inline.source, "utf8"),
    },
  }),
});

/**
 * /api/crawls/:id/inline/:name。欄は capture-ledger v0.59.0 の src/api/crawls.ts と同じ ——
 * このクロール専用の script 1 本の source を返す（workbench の「欄に戻す」が使う）。登録済みの capture scripts と、知らない名前は 404。
 */
export const inlineSource = (scripts, name) => {
  const script = (scripts ?? []).find((x) => x.inline?.name === name);
  if (script === undefined) return { status: 404, body: { error: "not found" } };
  const { phase, source } = script.inline;
  return { status: 200, body: { name, phase, source, sha256: script.sha256 } };
};

/**
 * /api/crawls/:id/diagnostics (CAPTURE-49)。台本の行の `diagnosed` (capture-ledger の答えの本文そのまま) を返す。無い行は、
 * いまの組み合わせが型を通る答え (`diagnostics` が空。capture-ledger は hostTypes も添える)。行が無ければ 404。
 */
export const diagnosticsOf = (c) =>
  c === undefined
    ? { status: 404, body: { error: "not found" } }
    : { status: 200, body: c.diagnosed ?? { typescript: "6.0.3", hostTypes: "v0.7.0", diagnostics: [] } };

/**
 * POST /api/crawls/:id/inline/:name/fix (CAPTURE-49)。台本の行の `fixes` の、その名前の答え (`{ status, body }`。
 * capture-ledger の答えの本文そのまま) を返す。**Claude は呼ばない** —— 台本に無い行・名前は 404。
 */
export const fixOf = (c, name) => {
  const answer = c?.fixes?.[name];
  return answer === undefined
    ? { status: 404, body: { error: "not found" } }
    : { status: answer.status, body: answer.body };
};

/**
 * クロールごとの値 (capture-ledger v0.67.0 の行の `variables`・`secrets`。v0.79.0 の `userAgent` と、v0.105.0 の `recordRandom` も)。
 * 台本の行に無ければ、何も渡さなかったクロール。
 */
const valuesIn = (c) => ({
  variables: c.variables ?? {},
  secrets: c.secrets ?? [],
  userAgent: c.userAgent ?? null,
  recordRandom: c.recordRandom === true,
});

/** 1 本の答えに、一覧の行と同じ「走った回の欄」を足す (capture-ledger の 1 本の答えも持つ)。 */
export const RUN_FIELDS = Object.freeze(["startedAt", "lastJob", "schedule", "scheduledFor", "scheduleMissed"]);
export const withRunFields = (detail, row) => ({
  ...detail,
  ...Object.fromEntries(RUN_FIELDS.map((name) => [name, row[name]])),
});

/**
 * /api/crawls/:id。capture-ledger の答え (v0.107.0) のうち、workbench が読まない `perHostDelayMs`・`hostParallelism` は
 * 返さない (ほかの欄は capture-ledger と同じ名前)。走った回の欄 (`startedAt`・`lastJob`・`schedule`・`scheduledFor`・
 * `scheduleMissed`) は一覧の行と同じ値で、エンドポイントが `withRunFields` で足す (workbench の「一覧の外」の行が読む)。
 * 始めた主体と組織・名前と出どころ・「いま撮る」を押した者は、v0.112.0・v0.113.0 から 1 本の答えにも在る (CAPTURE-450)。受けた行は走らせたものと値を行に
 * 持たない (行の欄は一覧と揃えて試験が固定している) ので、`scripts` と `values` で渡す。規則は行に無ければ capture-ledger の既定。
 * `replayBundle` は一覧の行と同じ形 (capture-ledger も同じ関数で組む)。
 * `secrets` は capture-ledger v0.90.0 と同じく `{ name, path, editedAt, rotated, archive }` の列で、値は無い (`archive` は宣言の
 * 写しで、`"keep"` か null。台本の行も、この形で書く)。`failures` の要素は
 * `{ url, depth, reason, page }` (page はページの行の id。CAPTURE-18。capture-ledger v0.69.0 から)。
 */
export const crawlDetail = (c, scripts = c.scripts ?? [], rules = c.rules ?? DEFAULT_RULES, values = valuesIn(c)) => ({
  crawlId: c.crawlId,
  seeds: c.seeds,
  rules,
  state: c.state,
  stopReason: c.stopReason ?? null,
  // 誰が・どこから始めたか (開いた行の 1 行が読む。CAPTURE-450)。一覧と同じ欄
  requestedBy: c.requestedBy ?? "sandbox",
  ...requesterNamesOf(c),
  orgId: c.orgId ?? "acme",
  ...runRequesterOf(c),
  // 上限と数 (リンクの構成の画面の頭が読む。CAPTURE-246)。capture-ledger の 1 本の答えと同じ欄
  maxDepth: c.maxDepth ?? 2,
  maxPages: c.maxPages ?? 30,
  pagesDiscovered: c.pagesDiscovered ?? 0,
  linksRecorded: c.linkPages !== undefined,
  pagesCaptured: c.pagesCaptured ?? 0,
  pagesFailed: (c.pages ?? []).filter((page) => page.state === "failed").length,
  finishedAt: c.finishedAt ?? null,
  error: c.error ?? null,
  errorKey: c.errorKey ?? null,
  errorParams: c.errorParams ?? null,
  scripts: scripts.map(detailScript),
  replayBundle: replayBundleOf(c),
  dispatch: c.dispatch ?? null,
  failures: (c.failures ?? []).map((f) => ({ url: f.url, depth: f.depth, reason: f.reason ?? null, page: f.page })),
  variables: values.variables,
  secrets: values.secrets,
  userAgent: values.userAgent ?? null,
  // ページの JS が受け取った乱数を記録するよう頼んだか (capture-ledger v0.105.0。CAPTURE-378)。頼まなければ false
  recordRandom: values.recordRandom === true,
});

/**
 * /api/crawls/:id/decisions。欄は capture-ledger v0.62.0 の src/api/crawls.ts と同じで、v0.117.0 から `robotsOverridden`。
 * `robots` の行の `limited` と `robotsOverridden` の行の `failed` も v0.117.0 から (台本が省けば 0)。
 * 台本の行は `decisions`・`robots`・`robotsOverridden` を持てる (無ければ空)。受けた行は何も辿っていないので空。
 * v0.136.0 から (CAPTURE-475) `robots` と `robotsOverridden` の行は当たった行ごとの数 `lines` を、答えは段とホストごとに
 * robots.txt を読んだ結果 `robotsFetches` を持つ (台本が書かなければ空)。
 */
export const decisionsOf = (c, rules = c.rules ?? DEFAULT_RULES) => ({
  crawlId: c.crawlId,
  rules,
  decisions: c.decisions ?? [],
  // `limited` は、そのうち例外の行の上限で止まった数 (v0.117.0。`pages` に含まれる)。台本が書かなければ 0
  robots: (c.robots ?? []).map((row) => ({ ...row, limited: row.limited ?? 0, lines: row.lines ?? [] })),
  // robots.txt が断ったが、例外の行で外したページ (capture-ledger v0.117.0。t-6bc6)。例外とホスト名ごと。無ければ空。
  // `pages` は撮れた数、`failed` は外して撮りに行き、撮れなかった数 (`pages` に入らない)。台本が書かなければ 0
  robotsOverridden: (c.robotsOverridden ?? []).map((row) => ({ ...row, failed: row.failed ?? 0, lines: row.lines ?? [] })),
  robotsFetches: c.robotsFetches ?? [],
});

/**
 * 撮った時の robots.txt の本文 (capture-ledger v0.137.0 の `GET /api/crawls/:id/robots-txt/:sha256`)。台本の行の `robotsTxt`
 * (sha256 → 本文) から、そのクロールの読み (`robotsFetches`) が指す本文だけを返す。ほかは undefined (404)。
 */
export const robotsTxtOf = (c, sha256) =>
  (c?.robotsFetches ?? []).some((read) => read.bodySha256 === sha256) ? c.robotsTxt?.[sha256] : undefined;

/** `pages[].out` の鍵 (capture-ledger の src/crawl/links-read.ts の `KEY`)。 */
const OUT_KEY = {
  followed: "followed",
  known: "known",
  max_pages: "maxPages",
  max_depth: "maxDepth",
  closed: "closed",
  skip: "skip",
  nofollow: "nofollow",
};
const noLinks = () => ({ followed: 0, known: 0, maxPages: 0, maxDepth: 0, closed: 0, skip: 0, nofollow: 0 });

/**
 * /api/crawls/:id/links (capture-ledger CAPTURE-246・src/crawl/links-read.ts の `readLinkGraph` と同じ形)。台本の行の
 * `linkPages` (ページと親と、そのページにあったリンク `[URL, 文字, どうなったか]`) から、数・束・ホスト・木に無い辺を
 * 組む。**数は URL ごと**: 行の在る URL はページの結末、行の無い URL は最初に見つけたリンク (浅い段 → ページの id →
 * ページの中の順。nofollow より規則を当てた物が先) のどうなったかで数える。
 *
 * `linkPages` の無い行は、リンクの記録が無いクロール (`recorded: false`): ページ (台本の `pages`) と親だけで、数は null。
 */
export const linkGraphOf = (c) => {
  if (c.linkPages === undefined) {
    return {
      crawlId: c.crawlId,
      recorded: false,
      summary: null,
      pages: (c.pages ?? []).map((p) => ({
        id: p.id,
        parent: p.parent ?? null,
        depth: p.depth ?? 0,
        url: p.url,
        title: null,
        state: p.state,
        reason: p.reason ?? null,
        out: null,
        in: null,
      })),
      bundles: [],
      hosts: [],
      cross: [],
      crossTruncated: false,
    };
  }
  const pages = [...c.linkPages].sort(byId);
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  const edges = pages.flatMap((p) =>
    p.links.map(([url, text, outcome], seq) => ({ from: p, seq, url, text, outcome, to: byUrl.get(url) })),
  );
  const summary = { pending: 0, captured: 0, failed: 0, skipped: 0, maxPages: 0, maxDepth: 0, closed: 0, skip: 0, nofollow: 0, hosts: 0 };
  for (const p of pages) if ((p.parent ?? null) !== null) summary[p.state] += 1;
  // 行の無い URL を、URL ごとに最初の 1 本にする
  const first = new Map();
  const order = (a, b) =>
    Number(a.outcome === "nofollow") - Number(b.outcome === "nofollow") ||
    a.from.depth - b.from.depth ||
    byId(a.from, b.from) ||
    a.seq - b.seq;
  for (const edge of edges.filter((e) => e.to === undefined).sort(order)) {
    if (!first.has(edge.url)) first.set(edge.url, edge);
  }
  const bundles = new Map();
  const hosts = new Map();
  for (const edge of first.values()) {
    if (edge.outcome === "skip") {
      summary.skip += 1;
      const hostname = new URL(edge.url).hostname;
      hosts.set(hostname, (hosts.get(hostname) ?? 0) + 1);
    } else if (edge.outcome === "nofollow") {
      summary.nofollow += 1;
    } else {
      summary[OUT_KEY[edge.outcome]] += 1;
      const key = `${edge.from.id} ${edge.outcome}`;
      const at = bundles.get(key) ?? { from: edge.from.id, outcome: edge.outcome, urls: 0 };
      at.urls += 1;
      bundles.set(key, at);
    }
  }
  summary.hosts = hosts.size;
  return {
    crawlId: c.crawlId,
    recorded: true,
    summary,
    pages: pages.map((p) => {
      const out = noLinks();
      for (const [, , outcome] of p.links) out[OUT_KEY[outcome]] += 1;
      return {
        id: p.id,
        parent: p.parent ?? null,
        depth: p.depth,
        url: p.url,
        title: p.title ?? null,
        state: p.state,
        reason: p.reason ?? null,
        out,
        in: edges.filter((e) => e.to === p && e.from !== p).length,
      };
    }),
    bundles: [...bundles.values()].sort((a, b) => Number(a.from) - Number(b.from) || a.outcome.localeCompare(b.outcome)),
    hosts: [...hosts.entries()]
      .map(([hostname, urls]) => ({ hostname, urls }))
      .sort((a, b) => b.urls - a.urls || a.hostname.localeCompare(b.hostname)),
    cross: edges.filter((e) => e.outcome === "known" && e.to !== undefined && e.to !== e.from).map((e) => [e.from.id, e.to.id]),
    crossTruncated: false,
  };
};

/**
 * /api/crawls/:id/links/:page (capture-ledger の `readPageLinksOf` と同じ形)。そのページにあったリンクを 1 本ずつと、
 * そのページへのリンクを持つページ。台本の行に無いページは 404。`linkPages` の無い行のページは、出入りとも空。
 */
export const pageLinksOf = (c, pageId) => {
  if (!PAGE_ID.test(pageId)) return schemaError('params/page must match pattern "^[0-9]{1,18}$"');
  const pages = c.linkPages ?? c.pages ?? [];
  const page = pages.find((p) => p.id === pageId);
  if (page === undefined) return { status: 404, body: { error: "not found" } };
  if (c.linkPages === undefined) return { status: 200, body: { out: [], in: [] } };
  const byUrl = new Map(pages.map((p) => [p.url, p]));
  return {
    status: 200,
    body: {
      out: page.links.map(([url, text, outcome, rule], seq) => ({
        seq,
        url,
        text,
        rule: outcome === "nofollow" ? null : (rule ?? (outcome === "skip" ? 0 : 1)),
        outcome,
        to: byUrl.get(url)?.id ?? null,
      })),
      in: [...pages]
        .sort(byId)
        .flatMap((p) =>
          p === page ? [] : p.links.filter(([url]) => url === page.url).map(([, text]) => ({ from: p.id, text })),
        ),
    },
  };
};

/** BrowserHive の 4 つの level。台本の log に counts が無ければ、行をこれで数える。 */
const LEVELS = ["debug", "info", "warn", "error"];

const countsOf = (log) =>
  log.counts ?? Object.fromEntries(LEVELS.map((level) => [level, log.lines.filter((line) => line.level === level).length]));

/**
 * ページの 1 行。欄は capture-ledger の `pageOf` (src/api/crawls.ts。v0.69.0 から。CAPTURE-18) と同じ (id は数字だけの文字列)。
 * `logCounts` は台本の `log` から組み (level ごとの数と dropped)、`log` の無いページは null (数を読んでいない)。
 * `capturedAt` と `bundledRev` (CAPTURE-56) は WACZ の撮った時刻と、その WACZ が最初に入った合本のバージョンで、台本の
 * ページから (WACZ の無いページ・どのバージョンにも入っていないページは null)。`screenshot` は読み込みの後の節目のスクリーンショット
 * (capture-ledger の src/api/stage-screenshot.ts の `screenshotOf`。CAPTURE-432) で、筋書きのページが書いたまま。書かないページは
 * null (記録が無い —— 絵の欄の無い WACZ・WACZ の無いページ)。
 */
export const pageRow = (p) => ({
  id: p.id,
  url: p.url,
  depth: p.depth ?? 0,
  state: p.state,
  reason: p.reason ?? null,
  taskId: p.taskId ?? null,
  archiveId: p.archiveId ?? null,
  capturedAt: p.capturedAt ?? null,
  bundledRev: p.bundledRev ?? null,
  logCounts: p.log === undefined ? null : { ...countsOf(p.log), dropped: p.log.dropped ?? 0 },
  screenshot: p.screenshot ?? null,
  // robots.txt が断っていて、例外の行で外したページの、行の番号 (capture-ledger v0.117.0。t-6bc6)。外していなければ null
  robotsExemptionId: p.robotsExemptionId ?? null,
  // robots.txt の当たった行 (capture-ledger v0.136.0。CAPTURE-475)。robots.txt と関わらないページは null
  robotsMatch: p.robotsMatch ?? null,
});

/** ページの id の綴り (capture-ledger の src/api/crawls.ts の `PAGE_ID`。v0.69.0 から。bigserial を 18 桁までの字で持つ)。 */
const PAGE_ID = /^[0-9]{1,18}$/;

/** capture-ledger の id の並び (bigserial を文字列で持つので、数として比べる)。 */
const byId = (a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : BigInt(a.id) > BigInt(b.id) ? 1 : 0);

/**
 * /api/crawls/:id/pages。台本の行 `c` の `pages` を id の昇順で、`after` の後から `limit` 件 (既定 100・最大 500)。
 * `next` は続きが在れば返した最後の id、無ければ null。limit が整数でない・範囲の外、after が数字だけでなければ、
 * 行を探す前に 400 (Fastify の schema の形と文。id の綴りは capture-ledger の `PAGE_ID`)。行が無ければ 404。
 */
export const pageList = (c, query) => {
  const after = query.get("after");
  const limit = query.get("limit");
  if (after !== null && !PAGE_ID.test(after)) return schemaError('querystring/after must match pattern "^[0-9]{1,18}$"');
  if (limit !== null && !/^-?[0-9]+$/.test(limit)) return schemaError("querystring/limit must be integer");
  if (limit !== null && Number(limit) < 1) return schemaError("querystring/limit must be >= 1");
  if (limit !== null && Number(limit) > 500) return schemaError("querystring/limit must be <= 500");
  if (c === undefined) return { status: 404, body: { error: "not found" } };
  const size = limit === null ? 100 : Number(limit);
  const rest = [...(c.pages ?? [])].sort(byId).filter((p) => after === null || BigInt(p.id) > BigInt(after));
  const pages = rest.slice(0, size).map(pageRow);
  return { status: 200, body: { pages, next: rest.length > size ? pages[pages.length - 1].id : null } };
};

/**
 * /api/crawls/:id/pages/:page/log。ページの id が数字だけでなければ 400、行かページが無ければ 404 (ほかの行の
 * ページも)。読めれば `{ page, log, reason: null }`、読めなければ `{ page, log: null, reason }` —— 理由は台本の
 * `logReason`、省けば taskId の無いページは not-captured、在れば no-log (ログを残す前の BrowserHive の取り込み)。
 */
export const pageLog = (c, raw) => {
  if (!PAGE_ID.test(raw)) return schemaError('params/page must match pattern "^[0-9]{1,18}$"');
  const p = (c?.pages ?? []).find((x) => x.id === raw);
  if (p === undefined) return { status: 404, body: { error: "not found" } };
  if (p.log === undefined) {
    const reason = p.logReason ?? (p.taskId === undefined || p.taskId === null ? "not-captured" : "no-log");
    return { status: 200, body: { page: pageRow(p), log: null, reason } };
  }
  const log = { lines: p.log.lines, counts: countsOf(p.log), dropped: p.log.dropped ?? 0 };
  return { status: 200, body: { page: pageRow(p), log, reason: null } };
};

/**
 * 取り込みの欄。capture-ledger の `captureOf` (src/api/trace.ts。v0.100.0 から) が `.result.json` から選ぶ欄と同じ名前で
 * (`screenshots` は v0.103.0、`random` は v0.105.0 から)、
 * 台本に無い欄は鍵ごと出さない。下位の object は台本に書かれたまま。
 *
 * `screenshots` (節目のスクリーンショットの成り行き。CAPTURE-270 の第 4 部) は、BrowserHive v30.2.0 からの答えが持つ欄で、
 * それより前の取り込みのページには書かない (鍵ごと出ない)。`failureScreenshot` はここに並べない —— `.result.json` では
 * 絵の場所で、capture-ledger は場所を返さずに真偽にする (下の `pageTrace`)。
 */
const CAPTURE_FIELDS = [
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
  "screenshots",
  // ページの JS が受け取った乱数の記録の要約 (BrowserHive WACZ Profile 1.26.0 の `browserhive:capture.random`。capture-ledger
  // v0.105.0 が通す。CAPTURE-378)。それより前の取り込みのページには書かない (鍵ごと出ない)
  "random",
];

/** 失敗の時点の絵の形式。BrowserHive が置くのは WebP だけ。 */
const FAILURE_SCREENSHOT_TYPE = "image/webp";

/**
 * /api/crawls/:id/pages/:page/trace (capture-ledger v0.100.0。CAPTURE-270)。断り方はログのエンドポイントと同じ。
 * 答えは `{ page, archive, capture, log, trace, reason }` で、`page` はページの行に、flow が測った `submittedAt` と
 * `finishedAt` (台本のページから。無ければ null) を足した物。`archive` は WACZ の在るページで `{ id, objectKey }` ——
 * 鍵は、置き場に在る名前の id のときだけ (ほかの id は null。capture-ledger が、閲覧権限のない archive に返す形と同じ)。
 * 取り込みの欄は台本の `capture` から。**`capture` の無いページは読めない** —— 理由は台本の `traceReason`、省けば
 * taskId の無いページは not-captured、在れば no-manifest (代役の省略)。`trace` は BrowserHive v30.0.0 から載る欄で、
 * capture-ledger v0.101.0 と同じく、台本のページが持てば書かれたまま返し、持たなければ null。`log` の無い取り込みは
 * `log: null` で、取り込みの欄は返す。
 *
 * 取り込みの欄の `failureScreenshot` は、失敗の時点の絵が在るかの真偽 (筋書きのページが `failureScreenshot` で
 * 絵のファイルを名指していれば true)。場所は返さない。
 */
export const pageTrace = (c, raw, names = []) => {
  if (!PAGE_ID.test(raw)) return schemaError('params/page must match pattern "^[0-9]{1,18}$"');
  const p = (c?.pages ?? []).find((x) => x.id === raw);
  if (p === undefined) return { status: 404, body: { error: "not found" } };
  const page = { ...pageRow(p), submittedAt: p.submittedAt ?? null, finishedAt: p.finishedAt ?? null };
  const name = names.find((n) => idOf(n) === p.archiveId);
  const archive =
    p.archiveId === undefined || p.archiveId === null
      ? null
      : { id: p.archiveId, objectKey: name === undefined ? null : `sandbox/${name}` };
  if (p.capture === undefined) {
    const reason = p.traceReason ?? (p.taskId === undefined || p.taskId === null ? "not-captured" : "no-manifest");
    return { status: 200, body: { page, archive, capture: null, log: null, trace: null, reason } };
  }
  const capture = {
    ...Object.fromEntries(CAPTURE_FIELDS.filter((key) => p.capture[key] !== undefined).map((key) => [key, p.capture[key]])),
    failureScreenshot: typeof p.failureScreenshot === "string",
  };
  const log = p.log === undefined ? null : { lines: p.log.lines, counts: countsOf(p.log), dropped: p.log.dropped ?? 0 };
  return { status: 200, body: { page, archive, capture, log, trace: p.trace ?? null, reason: null } };
};

/**
 * /api/crawls/:id/pages/:page/trace/failure-screenshot (CAPTURE-270 の第 4 部)。失敗の時点の絵を
 * `{ contentType: "image/webp", base64 }` で返す。断り方は経緯のエンドポイントと同じ (ページの id が数字だけでなければ 400、
 * 行かページが無ければ 404) で、絵の無いページも 404。絵は、筋書きのページの `failureScreenshot` が名指すファイル
 * (sandbox/ からの相対)。`read` はファイルを Buffer で読む関数 (試験が偽物を渡せるように)。
 */
export const pageFailureScreenshot = (c, raw, read = (file) => readFileSync(new URL(`./${file}`, SCENARIO))) => {
  if (!PAGE_ID.test(raw)) return schemaError('params/page must match pattern "^[0-9]{1,18}$"');
  const p = (c?.pages ?? []).find((x) => x.id === raw);
  if (p === undefined || typeof p.failureScreenshot !== "string") return { status: 404, body: { error: "not found" } };
  return { status: 200, body: { contentType: FAILURE_SCREENSHOT_TYPE, base64: read(p.failureScreenshot).toString("base64") } };
};

/** 撮った時刻の新しい順。同じ時刻なら名前の順 (capture-ledger は `capturedAt` の降順だけで、同じ時刻の並びは決めない)。 */
const byCapturedAt = (a, b) =>
  Date.parse(b.row.capturedAt) - Date.parse(a.row.capturedAt) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0);

/**
 * /api/archives の行。欄は capture-ledger の src/api/routes.ts と同じ (`screenshot` は CAPTURE-432 から。読み込みの後の
 * 節目のスクリーンショットで、形はページの行と同じ。書かない行は null)。
 * 置き場の WACZ に、台本の「見えない」行 (hidden) を足し、台本の archives で欄を上書きする。並びは capture-ledger と同じく
 * 撮った時刻の新しい順 (同じなら名前の順)。
 * 見えない行は一覧に出るが、署名は出ない (capture-ledger の、閲覧権限のない archive と同じ 404 になる)。
 */
export const archiveRows = (names, s) =>
  [...names, ...(s.hidden ?? [])]
    .map((name) => ({
      name,
      row: {
        id: idOf(name),
        taskId: idOf(`task:${name}`),
        sourceUrl: `https://sandbox.test/${name}`,
        labels: ["sandbox"],
        waczComplete: true,
        capturedAt: s.capturedAt,
        objectKey: `sandbox/${name}`,
        screenshot: null,
        ...(s.archives?.[name] ?? {}),
      },
    }))
    .sort(byCapturedAt)
    .map(({ row }) => row);

/** 一覧 1 ページの行数 (capture-ledger の `ARCHIVES_PAGE_SIZE`)。台本の `archivesPageSize` で縮められる (続きを見るため)。 */
export const ARCHIVES_PAGE_SIZE = 50;

/**
 * `GET /api/archives` の答え (capture-ledger の src/api/archive-list.ts。CAPTURE-25)。`rows` は `archiveRows` の並び。
 *
 * - 絞り: `url` (含む字。大文字と小文字を区別しない)・`since` (含む)・`until` (含まない)・`complete` (`yes`・`no`・`unknown`)
 * - 続き: 答えの `next` (`{ before, beforeId }`。ページの最後の行) を `before`・`beforeId` に渡す。代役は、印の行の後ろから
 *   続ける (並びは `archiveRows` のまま。capture-ledger は撮った時刻と id の組で比べる)
 * - 門: クロールを頼めない人 (`canSubmit` が false) が絞りか `beforeId` を渡すと、空と `next: null`。渡さなければ頭の 1 ページで、
 *   `next` はいつも null
 */
export const archivesAnswer = (rows, query, { canSubmit = true, pageSize = ARCHIVES_PAGE_SIZE } = {}) => {
  const url = query.get("url");
  const since = query.get("since");
  const until = query.get("until");
  const complete = query.get("complete");
  const beforeId = query.get("beforeId");
  const filtered = url !== null || since !== null || until !== null || complete !== null || beforeId !== null;
  if (!canSubmit && filtered) return { archives: [], next: null };
  const before = query.get("before");
  let found = rows;
  if (canSubmit && beforeId !== null) {
    const at = found.findIndex((row) => row.id === beforeId);
    found = at < 0 ? found.filter((row) => Date.parse(row.capturedAt) < Date.parse(before)) : found.slice(at + 1);
  } else if (before !== null) {
    found = found.filter((row) => Date.parse(row.capturedAt) < Date.parse(before));
  }
  if (canSubmit) {
    if (url !== null) found = found.filter((row) => row.sourceUrl.toLowerCase().includes(url.toLowerCase()));
    if (since !== null) found = found.filter((row) => Date.parse(row.capturedAt) >= Date.parse(since));
    if (until !== null) found = found.filter((row) => Date.parse(row.capturedAt) < Date.parse(until));
    if (complete !== null) {
      const want = { yes: true, no: false, unknown: null }[complete];
      found = found.filter((row) => row.waczComplete === want);
    }
  }
  const page = found.slice(0, pageSize);
  const last = page[page.length - 1];
  return {
    archives: page,
    next: canSubmit && found.length > pageSize && last !== undefined ? { before: last.capturedAt, beforeId: last.id } : null,
  };
};

/** 節目のスクリーンショットの時点 (BrowserHive WACZ Profile の `#screenshots`。capture-ledger の schema の enum と同じ)。 */
const SCREENSHOT_STAGES = ["after-load", "after-capture-scripts"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 節目のスクリーンショットの答えの見出し (capture-ledger の `GET /api/archives/:id/screenshots/:stage` と同じ 4 つ)。 */
export const SCREENSHOT_HEADERS = Object.freeze({
  "content-type": "image/webp",
  "x-content-type-options": "nosniff",
  "content-security-policy": "sandbox",
  "cache-control": "private, max-age=300, immutable",
});

/**
 * /api/archives/:id/screenshots/:stage (capture-ledger CAPTURE-432)。絵は、筋書きの `stageScreenshots` (アーカイブ → 時点 →
 * sandbox/ からの相対のファイル) が名指す WebP を、そのまま返す。アーカイブは置き場の名前 (id は名前から決まる) か、id の
 * 字そのもので書く (置き場に無いページの WACZ のため)。id が UUID でない・知らない時点は 400 (Fastify の schema の形)、
 * 名指していなければ 404 —— capture-ledger は、閲覧権限がない・行が無い・残さなかった時点・位置を引けなかった時点を分けずに
 * 404 で言う。`read` はファイルを Buffer で読む関数 (試験が偽物を渡せるように)。
 */
export const stageScreenshotOf = (s, id, stage, read = (file) => readFileSync(new URL(`./${file}`, SCENARIO))) => {
  if (!UUID.test(id)) return schemaError('params/id must match format "uuid"');
  if (!SCREENSHOT_STAGES.includes(stage)) return schemaError("params/stage must be equal to one of the allowed values");
  const named = Object.entries(s.stageScreenshots ?? {}).find(([key]) => key === id || idOf(key) === id)?.[1];
  const file = named?.[stage];
  if (typeof file !== "string") return { status: 404, body: { error: "not found" } };
  return { status: 200, picture: read(file) };
};

/**
 * 当たった所の断片。OpenSearch の highlight と同じく、本文の当たった所を `<em>` で包み、前後を少し残す
 * （1 断片・前後 30 字）。題だけに当たったなら無し（capture-ledger の highlight は本文だけ）。
 */
const fragmentOf = (text, q) => {
  const at = text.toLowerCase().indexOf(q.toLowerCase());
  if (at < 0) return undefined;
  const from = Math.max(0, at - 30);
  const to = Math.min(text.length, at + q.length + 30);
  return `${text.slice(from, at)}<em>${text.slice(at, at + q.length)}</em>${text.slice(at + q.length, to)}`;
};

/**
 * 検索のエンドポイント（GET /api/search）の答え。欄は capture-ledger の src/api/search.ts（CAPTURE-53 の後）と同じ:
 * `{ hits, total }` で、total は返した当たりの数。台本の `searchPages` を、capture-ledger と同じ決まりで引く ——
 * 写しの行が在るアーカイブでは写しの行だけ（文書の行は引かない。CAPTURE-48）、見えない行（`hidden`）は
 * 答えに出さない（capture-ledger は OpenFGA の can_view で落とす）。当たりは題か本文に、大小を問わず語を含む行。
 * capture-ledger は 400 で `q` の無い・空の・ほかの欄のある問いを断る（v0.107.0 の src/api/search.ts の schema。Fastify の文で、
 * 見る順は q の有無 → ほかの欄 → q の長さ）。
 */
export const searchOf = (names, s, params) => {
  const keys = [...params.keys()];
  const q = params.get("q");
  if (q === null) return schemaError("querystring must have required property 'q'");
  if (keys.some((k) => k !== "q")) return schemaError("querystring must NOT have additional properties");
  if (q === "") return schemaError("querystring/q must NOT have fewer than 1 characters");
  const hidden = new Set(s.hidden ?? []);
  const rows = archiveRows(names, s);
  const nameOf = (row) => [...names, ...(s.hidden ?? [])].find((n) => idOf(n) === row.id);
  const needle = q.toLowerCase();
  const hits = [];
  for (const archive of rows) {
    const name = nameOf(archive);
    if (name === undefined || hidden.has(name)) continue;
    const pages = s.searchPages?.[name] ?? [];
    const staged = pages.filter((p) => typeof p.stage === "string" && p.stage !== "");
    for (const page of staged.length > 0 ? staged : pages) {
      const title = page.title ?? "";
      const text = page.text ?? "";
      if (!title.toLowerCase().includes(needle) && !text.toLowerCase().includes(needle)) continue;
      const stage = typeof page.stage === "string" && page.stage !== "" ? page.stage : null;
      const fragment = fragmentOf(text, q);
      hits.push({
        archiveId: archive.id,
        stage,
        url: page.url ?? (stage === null ? archive.sourceUrl : `urn:browserhive:snapshot:${stage}:${archive.sourceUrl}`),
        title,
        text,
        textTruncated: page.textTruncated === true,
        textWithheld: page.textWithheld ?? null,
        objectKey: archive.objectKey,
        sourceUrl: archive.sourceUrl,
        labels: archive.labels,
        capturedAt: archive.capturedAt,
        ...(fragment !== undefined && { highlight: [fragment] }),
      });
    }
  }
  return { status: 200, body: { hits, total: hits.length } };
};

const httpUrl = (raw) => {
  try {
    const { protocol } = new URL(String(raw));
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};

// ── 規則（capture-ledger v0.62.0 の src/crawl/rules.ts と scope.ts の写し）────────────
/** 規則を省いた頼みの並び (capture-ledger と同じ)。 */
const DEFAULT_RULES = [{ follow: "same-origin" }];
const SCOPES = new Set(["same-origin", "same-host", "same-site", "any"]);
const ACTIONS = ["follow", "capture", "skip"];
const HOSTNAME = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;
const RANK = { "same-origin": 0, "same-host": 1, "same-site": 2, any: 3 };

/**
 * サイト (登録ドメイン)。**代役は Public Suffix List を持たない** —— ホスト名の最後の 2 ラベルで近似する。
 * `example.co.jp` を `co.jp` と読み違えるのは代役だけ (capture-ledger は tldts。docs の development に書いてある)。
 */
export const siteOf = (hostname) => hostname.split(".").slice(-2).join(".");

const parseUrl = (raw) => {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  url.hash = "";
  return { normalized: url.toString(), host: url.host, hostname: url.hostname, origin: url.origin };
};

const parsePattern = (raw) => {
  if (SCOPES.has(raw)) return { kind: "scope", scope: raw };
  if (HOSTNAME.test(raw)) return { kind: "domain", domain: raw };
  const url = parseUrl(raw);
  return url === undefined ? undefined : { kind: "prefix", url };
};

const under = (hostname, domain) => hostname === domain || hostname.endsWith(`.${domain}`);

const inScope = (url, seeds, scope) =>
  scope === "any" ||
  seeds.some((seed) =>
    scope === "same-site"
      ? siteOf(seed.hostname) === siteOf(url.hostname)
      : scope === "same-host"
        ? seed.host === url.host
        : seed.origin === url.origin,
  );

const matches = (url, pattern, seeds) =>
  pattern.kind === "scope"
    ? inScope(url, seeds, pattern.scope)
    : pattern.kind === "domain"
      ? under(url.hostname, pattern.domain)
      : url.normalized.startsWith(pattern.url.normalized);

/** 言い切れるときだけ覆いと言う (capture-ledger と同じ組)。 */
const covers = (a, b, seeds) => {
  if (a.kind === "scope" && a.scope === "any") return true;
  if (b.kind === "scope") return a.kind === "scope" && RANK[a.scope] >= RANK[b.scope];
  if (b.kind === "domain") {
    if (a.kind === "domain") return under(b.domain, a.domain);
    return a.kind === "scope" && a.scope === "same-site" && seeds.some((seed) => siteOf(seed.hostname) === siteOf(b.domain));
  }
  if (a.kind === "prefix") return b.url.normalized.startsWith(a.url.normalized);
  return b.url.normalized.startsWith(`${b.url.origin}/`) && matches(b.url, a, seeds);
};

const patternText = (pattern) =>
  pattern.kind === "scope" ? pattern.scope : pattern.kind === "domain" ? pattern.domain : pattern.url.normalized;

/** 上から当て、最初に当たった規則の動き。どれにも当たらなければ落とす。 */
const decide = (url, read, seeds) => read.find((rule) => matches(url, rule.pattern, seeds))?.action ?? "skip";

/**
 * 規則の並びを確かめる (capture-ledger の `checkRules`)。読めない行は覆いと起点の判定から外し、番号は頼まれたまま。
 */
export const checkRules = (rules, seeds) => {
  const read = rules.map((rule) => {
    const [action, raw] = Object.entries(rule)[0];
    const pattern = parsePattern(raw);
    return pattern === undefined ? undefined : { action, pattern };
  });
  const invalid = rules.flatMap((rule, i) =>
    read[i] === undefined ? [{ rule: i + 1, pattern: Object.values(rule)[0] }] : [],
  );
  const covered = read.flatMap((rule, j) => {
    if (rule === undefined) return [];
    const by = read.slice(0, j).findIndex((earlier) => earlier !== undefined && covers(earlier.pattern, rule.pattern, seeds));
    return by < 0 ? [] : [{ rule: j + 1, coveredBy: by + 1 }];
  });
  const usable = read.filter((rule) => rule !== undefined);
  const unfollowedSeeds = seeds.filter((seed) => decide(seed, usable, seeds) !== "follow").map((seed) => seed.normalized);
  return { read, invalid, covered, unfollowedSeeds };
};

/** `rules` の形を見る (capture-ledger の schema)。断るなら文を返す。 */
const rulesRefusal = (rules) => {
  if (!Array.isArray(rules)) return "body/rules must be array";
  if (rules.length < 1) return "body/rules must NOT have fewer than 1 items";
  if (rules.length > 32) return "body/rules must NOT have more than 32 items";
  for (const [i, rule] of rules.entries()) {
    const at = `body/rules/${String(i)}`;
    const keys = rule !== null && typeof rule === "object" ? Object.keys(rule) : [];
    if (keys.some((key) => !ACTIONS.includes(key))) return `${at} must NOT have additional properties`;
    if (keys.length > 1) return `${at} must NOT have more than 1 properties`;
    if (keys.length === 0) return `${at} must NOT have fewer than 1 properties`;
    const value = rule[keys[0]];
    if (typeof value !== "string" || value === "") return `${at}/${keys[0]} must NOT have fewer than 1 characters`;
    if (value.length > 2048) return `${at}/${keys[0]} must NOT have more than 2048 characters`;
  }
  return undefined;
};

/**
 * 始めるエンドポイントの規則の 400 (capture-ledger v0.62.0 と同じ順と文)。通れば、読んだ形で固定する規則を返す。
 */
const resolveRules = (rules, seeds) => {
  // 形は submitCrawl が先に見ている (schema の 400 は handler より前)
  const checked = checkRules(rules ?? DEFAULT_RULES, seeds);
  if (checked.invalid.length > 0) {
    return { status: 400, body: { error: "invalid rule patterns", rules: checked.invalid } };
  }
  if (checked.covered.length > 0) {
    return { status: 400, body: { error: "rules that can never match", rules: checked.covered } };
  }
  if (checked.unfollowedSeeds.length > 0) {
    return { status: 400, body: { error: "seeds the rules do not follow", seeds: checked.unfollowedSeeds } };
  }
  return { rules: checked.read.map(({ action, pattern }) => ({ [action]: patternText(pattern) })) };
};

/**
 * 確かめのエンドポイント (`GET /api/crawl-rules/check`)。答えの形は capture-ledger v0.62.0 と同じ。規則は「動き:当てる物」で、
 * 動きの名前が違えば schema の 400。
 */
export const crawlRulesCheck = (seedTexts, ruleTexts) => {
  const bad = ruleTexts.find((text) => !/^(follow|capture|skip):/.test(text));
  if (bad !== undefined || ruleTexts.length > 32) {
    return schemaError('querystring/rule/0 must match pattern "^(follow|capture|skip):"');
  }
  const asked = ruleTexts.map((text) => {
    const at = text.indexOf(":");
    return { [text.slice(0, at)]: text.slice(at + 1) };
  });
  const parsed = seedTexts.map(parseUrl).filter((seed) => seed !== undefined);
  const checked = checkRules(asked, parsed);
  const coveredBy = new Map(checked.covered.map((c) => [c.rule, c.coveredBy]));
  const unfollowed = new Set(checked.unfollowedSeeds);
  const seeds = seedTexts.map((raw) => {
    const url = parseUrl(raw);
    return url === undefined
      ? { url: raw, valid: false }
      : { url: url.normalized, valid: true, site: siteOf(url.hostname), followed: !unfollowed.has(url.normalized) };
  });
  const rules = asked.map((rule, i) => {
    const [action, raw] = Object.entries(rule)[0];
    const read = checked.read[i];
    const by = coveredBy.get(i + 1);
    return {
      rule: i + 1,
      action,
      kind: read === undefined ? "invalid" : read.pattern.kind,
      pattern: read === undefined ? raw : patternText(read.pattern),
      ...(by === undefined ? {} : { coveredBy: by }),
    };
  });
  return {
    status: 200,
    body: {
      seeds,
      rules,
      ok: checked.invalid.length === 0 && checked.covered.length === 0 && seeds.every((seed) => seed.valid && seed.followed === true),
    },
  };
};

/** このクロール専用の script の名前の綴り (capture-ledger の schema と同じ。`inline-` と合わせて 64 字まで)。 */
const INLINE_NAME = /^[a-z][a-z0-9-]*$/;
/**
 * クロールごとの値の名前の綴り (capture-ledger v0.67.0 の schema と capture-scripts の check.mjs と同じ。64 字まで)。**綴りは同じだが、
 * 長すぎる名前の文は写していない** —— capture-ledger の Ajv は長さ (`must NOT have more than 64 characters`) を綴りより先に見る。
 * 代役は綴りの文で断る (このクロール専用の script の名前の 57 字も同じ)。`variables` の名前の誤りも、capture-ledger は
 * `must match pattern …, body/variables property name must be valid` の 2 文で言うが、代役は後ろの 1 文だけ。
 */
const VALUE_NAME = /^[a-z][a-z0-9_]*$/;
/** 宣言したシークレットを置く Windmill のフォルダ (capture-ledger と capture-scheduler の決まり)。 */
const SECRETS_FOLDER = "f/waggle_secrets/";
/**
 * `POST /api/crawls` の body の鍵 (capture-ledger の src/crawl/prepare.ts の `CRAWL_BODY_SCHEMA`。`additionalProperties: false`)。
 * 外の鍵は 400。v0.67.0 の鍵に、`userAgent` が v0.79.0 から、`recordRandom` が v0.105.0 から足された。
 */
const BODY_KEYS = ["userAgent", "recordRandom", "seeds", "rules", "maxDepth", "maxPages", "perHostDelayMs", "hostParallelism", "scripts", "variables"];
/** Windmill の代わり (台本の `windmillSecrets`・`windmillVariables`)。試験が渡さなければ、何も置いていない Windmill。 */
const NO_WINDMILL = { secrets: [], variables: [], editedAt: null };
/**
 * 配備の形式 (capture-ledger の `CAPTURE_LEDGER_CAPTURE_FORMATS`) の代わり (台本の `captureFormats`。小文字の名前の並び)。
 * 試験と台本が渡さなければ、capture-ledger の既定と同じ `wacz` だけ。
 */
const DEFAULT_FORMATS = ["wacz"];
/** 隠すシークレットの値を置き換えられない形式 (capture-ledger v0.90.0 の `FORMATS_WITHOUT_REPLACEMENT`。この順で名指す)。 */
const FORMATS_WITHOUT_REPLACEMENT = ["webp", "html", "mhtml"];

/**
 * 断りの文の鍵 → その文に埋める値の名前。**capture-ledger の `src/types/hint.ts` の `HINT_KEYS` の写し** ——
 * CAPTURE-294 の段 5 で写し、capture-ledger v0.107.0 の hint.ts と鍵と値の名前が同じことを照らした (hints は v0.102.0 から)。
 * 鍵と値の名前は capture-ledger との約束で、workbench の辞書 (`public/i18n/*.json` の `ledger.hint.<鍵>`) はこの一覧と
 * 両方向で一致する (`test/ledger-text.test.mjs`)。capture-ledger が鍵を足したら、ここと辞書の両方に足す。
 * 代役が実際に返すのは、このうち `variables.*`・`formats.cannotHideSecrets`・`inlineParams.secretsOnly`・
 * `params.duplicateName` (ほかの宣言の誤りは代役では schema の 400 になり、直し方の案は Claude を呼ばないので断らない)。
 */
export const HINT_KEYS = Object.freeze({
  // 宣言 (`params`) の読み
  "params.notArray": [],
  "params.tooMany": ["max"],
  "params.entryNotObject": [],
  "params.invalidName": ["name", "max"],
  "params.invalidKind": ["name", "kind"],
  "params.requiredNotBoolean": ["name"],
  "params.summaryNotString": ["name"],
  "params.summaryEmpty": ["name"],
  "params.unknownKeys": ["name", "keys"],
  "params.duplicateName": ["name"],
  "params.schemaOnlyForVariable": ["name"],
  "params.archiveOnlyForSecret": ["name"],
  "params.invalidArchive": ["name", "value"],
  // 変数の値の形 (`schema`) の読み
  "params.schemaMissing": ["name"],
  "params.schemaUnknownKeys": ["name", "keys"],
  "params.schemaTypeNotString": ["name"],
  "params.schemaInvalidLength": ["name"],
  "params.schemaInvalidEnum": ["name"],
  // 頼みの変数の値が、宣言の形に合わない
  "variables.notInEnum": ["name", "values"],
  "variables.tooShort": ["name", "min"],
  "variables.tooLong": ["name", "max"],
  // 隠すシークレットと、値を置き換えられない形式
  "formats.cannotHideSecrets": ["formats"],
  // このクロール専用の script の `params` に変数の宣言
  "inlineParams.secretsOnly": [],
  // 直し方の案を断る理由
  "fix.noEdits": [],
  "fix.invalidRange": ["from", "to"],
  "fix.outOfRange": ["line", "lines"],
  "fix.overlappingEdits": ["firstFrom", "firstTo", "secondFrom", "secondTo"],
  "fix.suppressedCheck": [],
  "fix.usedAny": [],
  "fix.addedModuleSyntax": [],
  "fix.tooManyLines": ["lines", "max"],
  "fix.unreadableAnswer": [],
});

/**
 * 鍵つきの組を作る (capture-ledger の `hint()`)。値を埋めない文は `params` の欄ごと付けない。表に無い鍵・表と違う値の
 * 名前は投げる (capture-ledger は型で落とす)。
 */
const hintOf = (key, text, params) => {
  const names = HINT_KEYS[key];
  const given = Object.keys(params ?? {});
  if (names === undefined || given.length !== names.length || !names.every((name) => given.includes(name))) {
    throw new Error(`hint ${key}: 鍵か値の名前が HINT_KEYS と違う (${given.join(", ")})`);
  }
  return { key, ...(params === undefined ? {} : { params }), text };
};

/** 鍵の付かない組 (命令の例やスクリプトの id の並びのように、訳す物でない文)。 */
const plainHints = (texts) => texts.map((text) => ({ text }));

/** スクリプトを省いた頼みを断る文の終わりに添える案内 (capture-ledger の `RUN_NOTHING_ON_PURPOSE`)。 */
const RUN_NOTHING_ON_PURPOSE = "(run nothing on purpose: send scripts: [])";

/**
 * Fastify が schema の誤りで返す本文の形 (capture-ledger の 400 と同じ。workbench は `message` を出す)。
 * 文は capture-ledger v0.58.0 の実物から写した —— 要素は鍵が 1 つの object なので、誤りの場所だけが出る。capture-ledger は
 * 数・真偽の読み替え (Ajv の coerceTypes) で、`userAgent: 5` や `recordRandom: "true"` も通すが、代役は断る。
 */
const schemaError = (message) => ({
  status: 400,
  body: { statusCode: 400, code: "FST_ERR_VALIDATION", error: "Bad Request", message },
});

/** `scripts` の 1 要素の形を見る。断るなら文を返す。 */
const elementRefusal = (element, i) => {
  const at = `body/scripts/${String(i)}`;
  const keys = element !== null && typeof element === "object" ? Object.keys(element) : [];
  if (keys.some((key) => key !== "catalog" && key !== "inline")) {
    return `${at} must NOT have additional properties`;
  }
  if (keys.length > 1) return `${at} must NOT have more than 1 properties`;
  if (keys.length === 0) return `${at} must NOT have fewer than 1 properties`;
  if ("catalog" in element) {
    return typeof element.catalog === "string" && element.catalog !== ""
      ? undefined
      : `${at}/catalog must NOT have fewer than 1 characters`;
  }
  const { name, phase, source, params, archive } = element.inline ?? {};
  if (typeof name !== "string" || !INLINE_NAME.test(name) || name.length > 57) {
    return `${at}/inline/name must match pattern "^[a-z][a-z0-9-]*$"`;
  }
  if (phase !== "behavior" && phase !== "preload") {
    return `${at}/inline/phase must be equal to one of the allowed values`;
  }
  if (typeof source !== "string" || source === "") {
    return `${at}/inline/source must NOT have fewer than 1 characters`;
  }
  if (archive !== undefined && archive !== "digest") {
    return `${at}/inline/archive must be equal to one of the allowed values`;
  }
  return paramsRefusal(params, `${at}/inline`);
};

/**
 * 宣言 (`params`) の形を見る (capture-ledger v0.90.0 の schema)。断るなら文を返す。名前は `^[a-z][a-z0-9_]*$` で 64 字まで、
 * kind は variable か secret、required は真偽値、summary は文字列 (このクロール専用の script では省ける)、archive は `"keep"` だけ
 * (値を WARC に残す。省けば隠す)、知らない鍵は断る。
 * kind: variable と、同じ名前が 2 度ある宣言は schema では見ず、`paramsReading` が capture-ledger の handler と同じ文で断る。
 */
const paramsRefusal = (params, at) => {
  if (params === undefined) return undefined;
  if (!Array.isArray(params)) return `${at}/params must be array`;
  if (params.length > 32) return `${at}/params must NOT have more than 32 items`;
  for (const [i, p] of params.entries()) {
    const here = `${at}/params/${String(i)}`;
    if (p === null || typeof p !== "object" || Array.isArray(p)) return `${here} must be object`;
    for (const key of ["name", "kind"]) {
      if (!(key in p)) return `${here} must have required property '${key}'`;
    }
    if (Object.keys(p).some((key) => !["name", "kind", "required", "summary", "archive"].includes(key))) {
      return `${here} must NOT have additional properties`;
    }
    if (typeof p.name !== "string" || !VALUE_NAME.test(p.name) || p.name.length > 64) {
      return `${here}/name must match pattern "^[a-z][a-z0-9_]*$"`;
    }
    if (p.kind !== "variable" && p.kind !== "secret") return `${here}/kind must be equal to one of the allowed values`;
    if (p.required !== undefined && typeof p.required !== "boolean") return `${here}/required must be boolean`;
    if (p.summary !== undefined && typeof p.summary !== "string") return `${here}/summary must be string`;
    // capture-ledger の Ajv は数・真偽・null を文字列に読み替えてから enum で断る。読み替えられないのは object だけ
    if (typeof p.archive === "object" && p.archive !== null) return `${here}/archive must be string`;
    if (p.archive !== undefined && p.archive !== "keep") return `${here}/archive must be equal to one of the allowed values`;
  }
  return undefined;
};

/**
 * このクロール専用の script の宣言を、capture-ledger の handler (schema の後) と同じく読む。`params` に書けるのはシークレットだけで、変数なら 400、
 * 同じ名前が 2 度あれば 400 (どちらも `{ error: "invalid params", script, hint, hints }`。文と鍵は capture-ledger と同じ)。
 * 通れば、省いた required を false にした宣言。`archive` は書いたときだけ写す (capture-ledger の readParams。写し忘れると、
 * 残すつもりの値が黙って隠れる)。
 */
const paramsReading = (inline) => {
  if (inline.params === undefined) return { params: undefined };
  const refuse = (refused) => ({
    status: 400,
    body: { error: "invalid params", script: `inline-${inline.name}`, hint: refused.text, hints: [refused] },
  });
  if (inline.params.some((p) => p.kind === "variable")) {
    return refuse(
      hintOf("inlineParams.secretsOnly", "params に書けるのはシークレットだけ。変数は source の defineParams で宣言する"),
    );
  }
  const out = [];
  for (const p of inline.params) {
    if (out.some((q) => q.name === p.name)) {
      return refuse(hintOf("params.duplicateName", `params に ${p.name} が 2 度ある`, { name: p.name }));
    }
    out.push({
      name: p.name,
      kind: p.kind,
      required: p.required ?? false,
      ...(p.summary === undefined ? {} : { summary: p.summary }),
      ...(p.archive === undefined ? {} : { archive: "keep" }),
    });
  }
  return { params: out };
};

/**
 * `variables` の形を見る (capture-ledger の schema)。断るなら文を返す。名前は宣言と同じ綴りで 32 個まで、値は文字列で 4,096 字まで。
 */
const variablesRefusal = (variables) => {
  if (variables === undefined) return undefined;
  if (variables === null || typeof variables !== "object" || Array.isArray(variables)) return "body/variables must be object";
  const names = Object.keys(variables);
  if (names.length > 32) return "body/variables must NOT have more than 32 properties";
  for (const name of names) {
    if (!VALUE_NAME.test(name) || name.length > 64) return "body/variables property name must be valid";
    if (typeof variables[name] !== "string") return `body/variables/${name} must be string`;
    if (variables[name].length > 4096) return `body/variables/${name} must NOT have more than 4096 characters`;
  }
  return undefined;
};

/** `defineParams(z.object({ … }))` の中身。 */
const DEFINE_PARAMS = /defineParams\(\s*z\.object\(\{([\s\S]*?)\}\)\s*,?\s*\)/;
/** 中身の 1 行: 名前と、`string()` か `enum([…])` と、続く呼び出しの列。 */
const DECLARED_FIELD =
  /([a-z][a-z0-9_]*)\s*:\s*z\s*\.\s*(?:string\(\)|enum\(\[([^\]]*)\]\))((?:\s*\.\s*[a-z]+\((?:"(?:[^"\\]|\\.)*"|\d*)\))*)/g;
const DECLARED_CALL = /\.\s*([a-z]+)\(("(?:[^"\\]|\\.)*"|\d*)\)/g;

/**
 * このクロール専用の script の `defineParams(z.object({ … }))` を読む。**代役だけの近道** —— 本物は ts-compile-service が構文木を歩き、
 * 呼べる形を外れれば読めないと言う。ここは見本と docs に出てくる形 (`"` の文字列と数のリテラル) だけを正規表現で読む。
 * 答えの形は本物と同じで、鍵は name・kind・required・summary (`.describe` が無ければ無い)・schema
 * (type・minLength・maxLength・enum)。`/api/capture-scripts/check` と `submitCrawl` の両方がここを読む。
 */
export const readDeclared = (source) =>
  [...(DEFINE_PARAMS.exec(source)?.[1] ?? "").matchAll(DECLARED_FIELD)].map(([, name, list, chain]) => {
    const schema = { type: "string" };
    if (list !== undefined) schema.enum = [...list.matchAll(/"([^"]*)"/g)].map((m) => m[1]);
    let required = true;
    let summary;
    for (const [, method, argument] of chain.matchAll(DECLARED_CALL)) {
      if (method === "min" || method === "length") schema.minLength = Number(argument);
      if (method === "max" || method === "length") schema.maxLength = Number(argument);
      if (method === "optional") required = false;
      if (method === "describe") summary = JSON.parse(argument);
    }
    return { name, kind: "variable", required, ...(summary === undefined ? {} : { summary }), schema };
  });

/**
 * POST /api/capture-scripts/check。書いている途中の「このクロール専用の script」が宣言した変数を返す (capture-ledger の `src/api/scripts.ts`)。行は立たない。
 * 本物は TS の誤りも `diagnostics` に返す (`BH0001` は除く) が、代役は型を検査しないので、欄が出ない理由の 2 つだけを言う。
 */
export const checkInline = (body) => {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return schemaError("body must be object");
  if (Object.keys(body).some((key) => key !== "source" && key !== "phase")) {
    return schemaError("body must NOT have additional properties");
  }
  for (const key of ["source", "phase"]) {
    if (!(key in body)) return schemaError(`body must have required property '${key}'`);
  }
  if (typeof body.source !== "string") return schemaError("body/source must be string");
  if (body.phase !== "preload" && body.phase !== "behavior") {
    return schemaError("body/phase must be equal to one of the allowed values");
  }
  const declares = /\bdefineParams\(/.test(body.source);
  const said = (code, message) => ({ file: "inline-check.ts", code, message });
  return {
    status: 200,
    body: {
      params: readDeclared(body.source),
      diagnostics: [
        ...(declares && !DEFINE_PARAMS.test(body.source)
          ? [said("BH0002", "defineParams の引数を読めない (z.object({ … }) をその場に書く)")]
          : []),
        ...(declares && body.phase === "preload"
          ? [said("BH0004", "preload では defineParams を使えない (受け皿が無い)")]
          : []),
      ],
    },
  };
};

/**
 * 値が宣言の形に合わないなら、人に見せる文と鍵と値の組 (capture-ledger の `crawl/values.ts` の `shapeProblem`)。
 * 長さは code point で数える。
 */
const shapeProblem = (name, value, schema) => {
  const length = [...value].length;
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    return hintOf("variables.notInEnum", `${name} は ${schema.enum.join("・")} のどれか`, { name, values: schema.enum });
  }
  if (schema.minLength !== undefined && length < schema.minLength) {
    return hintOf("variables.tooShort", `${name} は ${String(schema.minLength)} 字以上`, { name, min: schema.minLength });
  }
  if (schema.maxLength !== undefined && length > schema.maxLength) {
    return hintOf("variables.tooLong", `${name} は ${String(schema.maxLength)} 字まで`, { name, max: schema.maxLength });
  }
  return undefined;
};

/**
 * クロールごとの値を、capture-ledger の route と `checkValues`・`resolveSecrets` と同じ順で解く: 必須の変数が無い (capture-ledger は compile の
 * 答えの `BH0001` で断る。行も立たない) → 同じ名前を別の種類か別の形で宣言している、WARC に残すかが食い違う → シークレットの
 * 名前を変数で渡している → 知らない変数 → 値が宣言の形に合わない → シークレットが多すぎる → 宣言したシークレットが
 * Windmill に在るか → 在るが secret でない → 隠すシークレットを送るのに、配備の形式 (`formats`) が値を置き換えられない
 * 物を頼む (capture-ledger v0.90.0 の `formatsRefusal`)。
 * 宣言は走らせるものから集める。登録済みの capture scripts はバージョンの `params`、このクロール専用の script は変数が source の `defineParams`
 * (`readDeclared`) でシークレットが `inline.params`。同じ名前の宣言は 1 つにまとめる (名前順)。required でないシークレットが
 * Windmill に無ければ、渡さないだけで断らない (スクリプトは undefined を読む)。形式の 400 が見るのも、Windmill に在って
 * 送る物だけ。通れば、行に固定する `variables` と `secrets` (名前・path・確かめたときの edited_at・途中で替わったか・
 * WARC に残すか) を返す。
 *
 * `BH0001` の誤りに行と列は無い (代役は構文木を読まない)。本物には在る。
 */
const resolveValues = (variables = {}, run, windmill, formats = DEFAULT_FORMATS) => {
  const declared = new Map();
  const lacking = [];
  for (const s of run) {
    const params = s.inline === undefined ? (s.params ?? []) : [...readDeclared(s.inline.source), ...(s.inline.params ?? [])];
    for (const p of params) {
      const entry = declared.get(p.name) ?? {
        kinds: new Set(),
        schemas: new Map(),
        archives: new Set(),
        required: false,
        declaredBy: [],
      };
      entry.kinds.add(p.kind);
      if (p.schema !== undefined) entry.schemas.set(JSON.stringify(p.schema), p.schema);
      // 省いた宣言は隠す。変数は archive を持てないので、いつも隠す側 (種類の違いは kinds が先に言う)
      entry.archives.add(p.archive ?? "hide");
      entry.required = entry.required || p.required === true;
      entry.declaredBy.push(s.id);
      declared.set(p.name, entry);
      if (p.kind === "variable" && p.required === true && !(p.name in variables)) {
        lacking.push({ file: `${s.id}.ts`, code: "BH0001", message: `必須の変数 ${p.name} が渡されていない`, name: p.name });
      }
    }
  }
  const names = [...declared.keys()].sort();
  const refuse = (body) => ({ status: 400, body });
  if (lacking.length > 0) {
    return refuse({
      error: "missing variables",
      names: [...new Set(lacking.map((d) => d.name))],
      diagnostics: lacking.map(({ file, code, message }) => ({ file, code, message })),
    });
  }
  const conflicting = names.filter((name) => {
    const { kinds, schemas, archives } = declared.get(name);
    return kinds.size > 1 || schemas.size > 1 || archives.size > 1;
  });
  if (conflicting.length > 0) return refuse({ error: "conflicting params", names: conflicting });
  const ofKind = (kind) => names.filter((name) => declared.get(name).kinds.has(kind));
  const given = Object.keys(variables).sort();
  const secretNames = ofKind("secret");
  const asVariable = given.filter((name) => secretNames.includes(name));
  if (asVariable.length > 0) return refuse({ error: "secrets cannot be passed as variables", names: asVariable });
  const variableNames = ofKind("variable");
  const unknown = given.filter((name) => !variableNames.includes(name));
  if (unknown.length > 0) return refuse({ error: "unknown variables", names: unknown });
  const misfits = given.flatMap((name) => {
    const [schema] = declared.get(name).schemas.values();
    const problem = schema === undefined ? undefined : shapeProblem(name, variables[name], schema);
    return problem === undefined ? [] : [{ name, problem }];
  });
  if (misfits.length > 0) {
    return refuse({
      error: "invalid variables",
      names: misfits.map((m) => m.name),
      hint: misfits.map((m) => m.problem.text).join(" / "),
      hints: misfits.map((m) => m.problem),
    });
  }
  if (secretNames.length > 32) return refuse({ error: "too many secrets", count: secretNames.length, max: 32 });
  const wanted = secretNames.map((name) => ({
    name,
    path: `${SECRETS_FOLDER}${name}`,
    required: declared.get(name).required,
    declaredBy: declared.get(name).declaredBy,
    ...(declared.get(name).archives.has("keep") && { archive: "keep" }),
  }));
  const named = ({ name, path, declaredBy }) => ({ name, path, declaredBy });
  const absent = wanted.filter((s) => !windmill.secrets.includes(s.name));
  const plain = absent.filter((s) => windmill.variables.includes(s.name));
  const unknownSecrets = absent.filter((s) => s.required && !windmill.variables.includes(s.name));
  if (unknownSecrets.length > 0) {
    // 命令の例は訳す物でないので、組に鍵を付けない (capture-ledger の `resolveSecrets`)
    const commands = unknownSecrets.map((s) => `wmill variable add <value> ${s.path} --secret`);
    return refuse({
      error: "unknown secrets",
      secrets: unknownSecrets.map(named),
      hint: commands.join(" / "),
      hints: plainHints(commands),
    });
  }
  if (plain.length > 0) return refuse({ error: "not a secret variable", secrets: plain.map(named) });
  const secrets = wanted
    .filter((s) => windmill.secrets.includes(s.name))
    .map((s) => ({ name: s.name, path: s.path, editedAt: windmill.editedAt, rotated: null, archive: s.archive ?? null }));
  // 隠す物が在るのに、配備の形式が値を置き換えられない物を頼む。通すと BrowserHive が取り込みのたびに 400 で断る
  const hidden = secrets.filter((s) => s.archive !== "keep").map((s) => s.name);
  const asked = FORMATS_WITHOUT_REPLACEMENT.filter((format) => formats.includes(format));
  if (hidden.length > 0 && asked.length > 0) {
    const withheld = hintOf(
      "formats.cannotHideSecrets",
      `CAPTURE_LEDGER_CAPTURE_FORMATS の ${asked.join("・")} は値を置き換えられない (BrowserHive が断る)。` +
        `形式から外すか、値を BrowserHive WARC に残すなら宣言に archive: "keep" と書く`,
      { formats: asked },
    );
    return refuse({
      error: "formats that cannot hide secrets",
      formats: asked,
      names: hidden,
      hint: withheld.text,
      hints: [withheld],
    });
  }
  return { variables, secrets };
};

/**
 * 走らせるものを、capture-ledger (v0.61.0) と同じ順で解く: 形 (schema) → 重ね → 登録されていない id →
 * 起点に合わないサイト用の capture scripts。省けば既定の顔ぶれ (`defaultSet`) で、それが空なら 400。
 * このクロール専用の script は `inline-<name>`・バージョン 1 で、sha256 は source から打つ (capture-ledger と同じ)。対象サイトは持たない。
 */
const resolveRun = (scripts, versions, hosts) => {
  if (scripts === undefined) {
    const chosen = defaultSet(versions, hosts);
    return chosen.length > 0 ? { scripts: chosen } : emptyDefault(versions);
  }
  if (!Array.isArray(scripts)) return schemaError("body/scripts must be array");
  for (const [i, element] of scripts.entries()) {
    const refused = elementRefusal(element, i);
    if (refused !== undefined) return schemaError(refused);
  }
  // このクロール専用の script の宣言を読む (capture-ledger の readParams。schema の後、名指しを解く前)。省いた required は false に
  const read = [];
  for (const element of scripts) {
    if (!("inline" in element)) {
      read.push(element);
      continue;
    }
    const reading = paramsReading(element.inline);
    if (reading.status !== undefined) return reading;
    read.push({ inline: { ...element.inline, ...(reading.params === undefined ? {} : { params: reading.params }) } });
  }
  scripts = read;
  const ids = scripts.map((r) => ("catalog" in r ? r.catalog : `inline-${r.inline.name}`));
  const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (twice.length > 0) {
    return { status: 400, body: { error: "duplicate script ids", ids: twice } };
  }
  // 名指しは有効かどうかを見ない（capture-ledger v0.64.0 の resolveScripts）—— 既定に入らないスクリプトも、名指せば最新バージョンが走る
  const catalog = latestOf(versions);
  const missing = [
    ...new Set(
      scripts
        .filter((r) => "catalog" in r && !catalog.some((c) => c.id === r.catalog))
        .map((r) => r.catalog),
    ),
  ];
  if (missing.length > 0) {
    return { status: 400, body: { error: "unknown script ids", ids: missing } };
  }
  const run = scripts.map((r) =>
    "catalog" in r
      ? catalog.find((c) => c.id === r.catalog)
      : {
          id: `inline-${r.inline.name}`,
          version: 1,
          phase: r.inline.phase,
          sha256: sha256Of(r.inline.source),
          inline: r.inline,
          ...(r.inline.archive !== undefined && { archive: r.inline.archive }),
        },
  );
  const offsite = run.filter((s) => !onSeed(s.sites ?? [], hosts));
  if (offsite.length > 0) {
    const theirSites = offsite.map((s) => `${s.id}: ${s.sites.join(", ")}`);
    return {
      status: 400,
      body: {
        error: "site scripts need a seed on their site",
        ids: offsite.map((s) => s.id),
        hint: theirSites.join(" / "),
        hints: plainHints(theirSites),
      },
    };
  }
  // 同じ中身を、隠す物と隠さない物の両方で頼む (capture-ledger v0.130.0)。残す側の行に中身が残る
  const both = run.filter((s) => run.some((o) => o.sha256 === s.sha256 && (o.archive === "digest") !== (s.archive === "digest")));
  if (both.length > 0) {
    return { status: 400, body: { error: "the same source is both hidden and not hidden", ids: both.map((s) => s.id) } };
  }
  return { scripts: run };
};

/**
 * 既定を頼まれたのに、既定が空。文は capture-ledger v0.61.3 から同じ (いまは src/crawl/prepare.ts。v0.86.1 で移った) —— スクリプトは在るのに
 * 全部が別のサイト用なら、「スクリプトが無い」とは言わない (取り込み直しても直らない)。
 * `hints` は capture-ledger の `crawl/prepare.ts` と同じ形: 鍵の無い組で、終わりの案内も 1 つの組。**`hint` は終わりの
 * 案内を空白 1 つで繋ぐ**ので、`hints` を ` / ` で繋いだ字とは違う。
 */
const emptyDefault = (versions) => {
  const enabled = latestEnabled(versions);
  if (enabled.length > 0) {
    const theirSites = enabled.map((s) => `${s.id}: ${s.sites.join(", ")}`);
    return {
      status: 400,
      body: {
        error: "no default scripts for these seeds",
        hint: `${theirSites.join(" / ")} ${RUN_NOTHING_ON_PURPOSE}`,
        hints: plainHints([...theirSites, RUN_NOTHING_ON_PURPOSE]),
      },
    };
  }
  const command = "pnpm run capture-scripts import .upstream/capture-scripts";
  return {
    status: 400,
    body: {
      error: "no scripts are registered",
      hint: `${command} ${RUN_NOTHING_ON_PURPOSE}`,
      hints: plainHints([command, RUN_NOTHING_ON_PURPOSE]),
    },
  };
};

/**
 * 台本のスクリプト（バージョンの並び）に source を読み込む。source は sandbox/catalog の写し（capture-scripts のファイル）で、
 * sha256 と bytes は capture-ledger と同じく source から数える（手で書いた sha256 は、本物の
 * 中身と結び付かない）。欄は capture-ledger の 1 つのバージョンのエンドポイント（`GET /api/capture-scripts/:id/versions/:version`。v0.61.0 から。
 * `params` は v0.67.0 から）と同じ。
 */
export const catalogOf = (s, read = readBeside) =>
  (s.catalog ?? []).map((v) => {
    const source = read(v.file);
    return {
      id: v.id,
      version: v.version,
      phase: v.phase,
      sha256: sha256Of(source),
      sites: v.sites ?? [],
      enabled: v.enabled ?? true,
      bytes: Buffer.byteLength(source, "utf8"),
      createdAt: v.createdAt,
      source,
      options: v.options ?? {},
      // 宣言 (catalog.json の params)。capture-ledger v0.67.0 はバージョンごとに持ち、一覧と 1 つのバージョンのエンドポイントに出す。無ければ空
      params: v.params ?? [],
      // アーカイブに残す物 (capture-ledger v0.130.0)
      archive: v.archive ?? "source",
      // 分類 (capture-ledger v0.135.0。catalog の category。t-pj3r)。id の性質で、無ければ null (分類なし)
      category: v.category ?? null,
    };
  });

/**
 * 各 id の最新バージョンを、台本の `catalog` に現れた順で（capture-ledger の既定の実行順。capture-scripts の catalog.json の並びの写し）。
 * 有効かどうかは見ない（capture-ledger の resolveScripts の名指しの側）。
 */
export const latestOf = (versions) =>
  [...new Set(versions.map((v) => v.id))].map((id) =>
    versions.filter((v) => v.id === id).reduce((a, b) => (b.version > a.version ? b : a)),
  );

/**
 * 有効な各 id の最新バージョンを同じ順で。サイト用の capture scripts も入る（capture-ledger の enabledLatest。既定の顔ぶれの元）。順は
 * 無効なバージョンも数えて決める —— capture-ledger の順は id に 1 つなので、一覧のエンドポイントと既定の順はずれない。
 */
export const latestEnabled = (versions) => pickable(versions).filter((v) => v.enabled);

/**
 * 一覧のエンドポイント（`GET /api/capture-scripts`）の顔ぶれ。各 id に 1 行で、既定で走るバージョン（有効なバージョンの中の最新）があればそれ、
 * 無ければ最新バージョンを `enabled: false` で（capture-ledger v0.64.0 の pickable）。既定に入らないスクリプトも、名指せば
 * 走るので載せる。
 */
export const pickable = (versions) =>
  latestOf(versions).map((latest) => latestOf(versions.filter((v) => v.id === latest.id && v.enabled))[0] ?? latest);

/**
 * `GET /api/capture-scripts` の行。身元と対象サイトと enabled に、宣言 `params` を添える（capture-ledger v0.67.0。新しいクロールの画面が
 * 変数の欄をこれから描く）。source・options・bytes は一覧に無い（capture-ledger と同じ）。
 */
export const scriptRows = (versions) =>
  pickable(versions).map(({ id, version, phase, sha256, sites, enabled, params, archive, category }) => ({
    id,
    version,
    phase,
    sha256,
    sites,
    enabled,
    params,
    archive,
    // 分類 (capture-ledger v0.135.0。t-pj3r)。新しいクロールの画面が「ほかから選ぶ」をこれで畳む
    category,
  }));

/** 対象サイトの無いスクリプトはいつでも、サイト用の capture scripts は対象サイトのどれかが起点のホストにあるとき（capture-ledger の onSeed）。 */
const onSeed = (sites, hosts) => sites.length === 0 || sites.some((site) => hosts.has(site));

/**
 * 既定の顔ぶれ: 有効な各 id の最新バージョンのうち、対象サイトの無い物と、起点に合うサイト用の物（カタログの順）。
 * **最新バージョンを選んでから対象サイトで絞る** —— capture-ledger の resolveScripts と同じ順。逆にすると、対象サイトを付け直した id の
 * 対象サイトの無い古いバージョンが出てくる。
 */
export const defaultSet = (versions, hosts) => latestEnabled(versions).filter((v) => onSeed(v.sites, hosts));

/** GET /api/capture-scripts/:id/versions。新しい順、**source は返さない**。無い id は 404。 */
export const versionsOf = (versions, id) => {
  const mine = versions.filter((v) => v.id === id).sort((a, b) => b.version - a.version);
  if (mine.length === 0) return { status: 404, body: { error: "not found" } };
  return {
    status: 200,
    body: {
      id,
      versions: mine.map(({ version, phase, sha256, sites, params, archive, enabled, bytes, createdAt }) => ({
        version,
        phase,
        sha256,
        sites,
        params,
        archive,
        enabled,
        bytes,
        createdAt,
      })),
    },
  };
};

/**
 * GET /api/capture-scripts/:id/versions/:version。バージョンが 1 以上の整数でなければ 400（文は capture-ledger v0.60.0 の実物から
 * 写した。ただし負の数は、capture-ledger が `must be >= 1` で言うのを、代役は `must be integer` で言う）、無ければ 404。
 * 有効かどうかは見ない。
 */
export const versionOf = (versions, id, raw) => {
  if (!/^\d+$/.test(raw)) return schemaError("params/version must be integer");
  if (Number(raw) < 1) return schemaError("params/version must be >= 1");
  const one = versions.find((v) => v.id === id && v.version === Number(raw));
  return one === undefined ? { status: 404, body: { error: "not found" } } : { status: 200, body: one };
};

/** GET /api/host-types。台本の `hostTypes` の file を読む。台本に無ければ 404（取り込んでいない capture-ledger）。 */
export const hostTypesOf = (s, read = readBeside) => {
  if (s.hostTypes === undefined) return { status: 404, body: { error: "not found" } };
  const source = read(s.hostTypes.file);
  return {
    status: 200,
    body: {
      version: s.hostTypes.version,
      sha256: sha256Of(source),
      createdAt: s.hostTypes.createdAt,
      source,
      bytes: Buffer.byteLength(source, "utf8"),
    },
  };
};

/**
 * `POST /api/crawls` を真似る。受けたら `rows` の先頭に足す (新しい順)。
 *
 * 答えの文と形は capture-ledger から写した (v0.58.0。対象サイトの 400 と既定が空の 400 は v0.61.0。試験が固定する。確かめる所は
 * v0.86.1 で src/api/crawls.ts から src/crawl/prepare.ts の `prepareCrawl` に移った)。**写していない物**: `Idempotency-Key` の
 * 無い頼みの 400 (v0.97.0。代役は鍵を見ない)、乱数を記録する頼みに配備の形式の wacz が無いときの 400 (v0.105.0)。
 * 順も一部違う —— capture-ledger は schema の誤り (userAgent の型・起点が空・scripts の形) を `seeds is required` より先に言う。
 * **走行中の 1 本は、受けた行だけで数える** —— 台本の走行中の行は飾りで、それで 409 に
 * すると何も始められない。409 を見たいなら、走っている間にもう 1 度始める。
 *
 * `versions` はスクリプトのバージョンの並び (`catalogOf`)。起点のホスト (capture-ledger と同じく `hostname`。ポートは見ない) で
 * 既定を選び、名指しを照らす。走らせたものと値は受けた行の `scripts`・`variables`・`secrets` に持ち、一覧の行
 * (`submittedRow`) には出さない。`windmill` は Windmill の代わり (台本の `windmillSecrets`・`windmillVariables`)、
 * `formats` は配備の形式の代わり (台本の `captureFormats`)。
 */
export const submitCrawl = (rows, body, now, runsSeconds, versions, windmill = NO_WINDMILL, formats = DEFAULT_FORMATS) => {
  // 知らない鍵 (消した scriptIds・scope も) は、schema の 400 (capture-ledger は additionalProperties: false)
  if (body !== null && typeof body === "object" && Object.keys(body).some((key) => !BODY_KEYS.includes(key))) {
    return schemaError("body must NOT have additional properties");
  }
  if (body !== null && typeof body === "object" && "rules" in body) {
    const refused = rulesRefusal(body.rules);
    if (refused !== undefined) return schemaError(refused);
  }
  if (body !== null && typeof body === "object" && "variables" in body) {
    const refused = variablesRefusal(body.variables);
    if (refused !== undefined) return schemaError(refused);
  }
  if (!Array.isArray(body?.seeds)) {
    return { status: 400, body: { error: "seeds is required" } };
  }
  // capture-ledger と同じ文 (schema は文字列だけを見て、形は handler が読める文で断る。順の違いは submitCrawl の注記)
  if ("userAgent" in body && typeof body.userAgent !== "string") return schemaError("body/userAgent must be string");
  const userAgent = (body.userAgent ?? "").trim();
  if (userAgent !== "" && !/^[\x20-\x7e]{1,512}$/.test(userAgent)) {
    return { status: 400, body: { error: "userAgent must be printable ASCII, at most 512 characters" } };
  }
  // ページの JS が受け取った乱数を記録するか (capture-ledger v0.105.0。schema は真偽だけを受け、省けば false)
  if ("recordRandom" in body && typeof body.recordRandom !== "boolean") return schemaError("body/recordRandom must be boolean");
  if (body.seeds.length === 0) return schemaError("body/seeds must NOT have fewer than 1 items");
  if (!body.seeds.every(httpUrl)) {
    return { status: 400, body: { error: "every seed must be an http(s) URL" } };
  }
  // 規則の誤りは起点の次 (capture-ledger と同じ順)。走らせるものの誤りも、走行中でも 400 が先 —— capture-ledger は解いてから
  // 行を立て、409 は行を立てる所で出る
  const ruled = resolveRules(body.rules, body.seeds.map(parseUrl));
  if (ruled.status !== undefined) return ruled;
  const hosts = new Set(body.seeds.map((seed) => new URL(seed).hostname));
  const run = resolveRun(body.scripts, versions, hosts);
  if (run.status !== undefined) return run;
  // 値の誤り (必須の変数が無い・知らない変数・形に合わない値・Windmill に無いシークレット・隠せない形式) も、行を立てる前 ——
  // 走行中でも 409 より先
  const valued = resolveValues(body.variables, run.scripts, windmill, formats);
  if (valued.status !== undefined) return valued;
  const running = rows.find((row) => now < row.startedAt + row.runsSeconds * 1000);
  if (running !== undefined) {
    return {
      status: 409,
      body: {
        error: "a crawl is already in progress",
        crawlId: running.crawlId,
        startedAt: new Date(running.startedAt).toISOString(),
      },
    };
  }
  const row = {
    crawlId: randomUUID(),
    seeds: body.seeds,
    startedAt: now,
    runsSeconds,
    scripts: run.scripts,
    rules: ruled.rules,
    variables: valued.variables,
    secrets: valued.secrets,
    userAgent: userAgent === "" ? null : userAgent,
    recordRandom: body.recordRandom === true,
    maxDepth: body.maxDepth ?? 2,
  };
  rows.unshift(row);
  return { status: 202, body: { crawlId: row.crawlId } };
};

/** 受けた行を /api/crawls の 1 行に (欄は crawlRow と同じ)。runsSeconds の間は走行中、その後は完走。 */
export const submittedRow = (row, now) => {
  const end = row.startedAt + row.runsSeconds * 1000;
  const done = now >= end;
  return {
    crawlId: row.crawlId,
    state: done ? "succeeded" : "running",
    stopReason: done ? "completed" : null,
    seeds: row.seeds,
    scriptIds: scriptIdsOf(row.scripts),
    requestedBy: "sandbox",
    // 画面の「始める」で受けた行。本物では、サインインした人の名前と、画面の app client の名前が残る
    requestedByName: "sandbox",
    requestedClient: "workbench",
    requestedSessionName: null,
    orgId: "acme",
    startedAt: new Date(row.startedAt).toISOString(),
    finishedAt: done ? new Date(end).toISOString() : null,
    maxDepth: row.maxDepth,
    pagesDiscovered: 0,
    // 受けた行は、まだ段の報告が無い (リンクの記録は最初の段の報告で始まる)
    linksRecorded: false,
    pagesCaptured: done ? row.seeds.length : 0,
    pagesFailed: 0,
    error: null,
    errorKey: null,
    errorParams: null,
    waczCount: 0,
    lastJob: null,
    dispatch: null,
    // 受けた行は WACZ を持たないので、合本も無い
    replayBundle: null,
    schedule: null,
    scheduledFor: null,
    scheduleMissed: 0,
    runRequestedBy: null,
    runRequestedByName: null,
  };
};

/** 署名の代わりの URL。置き場に在る名前だけ。見えない行と、知らない id は undefined。 */
export const signedUrlOf = (id, names) => {
  const name = names.find((n) => idOf(n) === id);
  return name === undefined
    ? undefined
    : { url: pathToFileURL(resolve(SAMPLES, name)).href, expiresIn: 300 };
};

/** IdP の代役のプール。workbench の `sandbox/sandbox.env` の WORKBENCH_OIDC_ISSUER と同じ。 */
const SANDBOX_POOL = "/sandbox-pool";
/** ホストから見た代役の在り処 (docker-compose.yml が 127.0.0.1:17070 に出す)。 */
const SANDBOX_ORIGIN = "http://127.0.0.1:17070";
/** 代役のトークンの組織。`/api/me` も同じ組織を返す。 */
const SANDBOX_GROUPS = ["acme"];
/** 見本のトークン。署名は無い —— 名乗りの欄だけを workbench の上の行に出すため。 */
const SANDBOX_TOKEN = `sandbox.${Buffer.from(
  JSON.stringify({ username: "sandbox", "cognito:groups": SANDBOX_GROUPS, token_use: "access" }),
).toString("base64url")}.unsigned`;

/**
 * `GET /api/me` の答え (capture-ledger の src/api/me.ts)。名乗りは代役のトークンの物 (`sandbox`・組織は `groups`)。認可は真似ないので、
 * クロールを始められ、例外はどの組織でも見られて編集できる。組織が無ければ、capture-ledger と同じく例外の権限は空。
 */
export const meOf = (groups, canSubmit = true) => ({
  subject: "sandbox",
  organizations: groups,
  canSubmit,
  name: "sandbox",
  client: null,
  machine: false,
  robotsExemptions: {
    state: "ok",
    organizations: Object.fromEntries(
      groups.map((org) => [org, { view: true, edit: true, manage: true, area: `webcapture/${org}/robots-exemptions` }]),
    ),
  },
});

/** 落とす GET だけを 503 で断る行（HEAD には 200）。HEAD と GET の間に断られた時の画面を見るため（CAPTURE-33）。 */
const PACK_BUSY_ON_GET = new Set(["5b0c0003-6a1e-4000-8000-000000000003"]);

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(body));
};

/** 置き場の WACZ の名前。並びは名前順。 */
const samples = () =>
  readdirSync(SAMPLES)
    .filter((name) => name.endsWith(".wacz"))
    .sort();

/**
 * 読み直す関数を包み、**読めない間が短ければ、前に読めたもので答える**。
 *
 * host で rename して置き換えたファイル (`sed -i` や、多くの editor の保存) は、コンテナの中からは
 * 置き換えの直後のしばらく ENOENT に見える (container 1.5.0 で実測)。その場で書き直す editor
 * なら、空や途中の JSON が読める。どちらもすぐ終わるので、その間は前のもので答える。
 * 読めないのが graceMs より続いたら投げる —— 台本の書き損じは、画面の上の赤い文で言う。
 */
export const readingLastGood = (read, graceMs, now = Date.now) => {
  let last;
  let failingSince;
  return () => {
    try {
      last = read();
      failingSince = undefined;
      return last;
    } catch (err) {
      failingSince ??= now();
      if (last !== undefined && now() - failingSince < graceMs) return last;
      throw err;
    }
  };
};

/** /api/changes の回のまとめ (CAPTURE-167)。台本の `changes.runs` をそのまま (新しい順に書いておく)。 */
export const changeRuns = (s) => s.changes?.runs ?? [];

/** /api/crawls/:id/changes (CAPTURE-167)。台本の `changes.details` のその id。無ければ undefined (404)。 */
export const changeDetail = (s, crawlId) => s.changes?.details?.[crawlId];

// ── URL の履歴 (CAPTURE-462) ─────────────────────────────────────────────
/** 一覧の 1 回分の行数 (capture-ledger と同じ)。 */
const HISTORY_PAGE = 50;
/** `before` の形 (schema の `format: date-time`)。 */
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

/**
 * 代役が知っている取り込み (`{ url, row }`)。行の欄は capture-ledger の `GET /api/history` の 1 行と同じ:
 * `id`・`capturedAt`・`objectKey`・`crawlId`・`origin` (`kind`・`scheduleId`・`scheduleName`)・`recipeSha256`・
 * `browserhiveVersion`・`text` (`stage`・`sha256`・`chars`。比べられない行は null)・`notComparable`。
 * scenario.json の `history.urls` の行と、置き場の WACZ の行 (見えない行は出さない —— capture-ledger は can_view で落とす)。
 * 置き場の行は、クロールに繋がらない、まだ検めていない取り込みとして出す (アーカイブの行の「履歴」から、その 1 本が出る)。
 */
export const historyArchives = (names, s) => {
  const hidden = new Set((s.hidden ?? []).map(idOf));
  const stored = archiveRows(names, s)
    .filter((archive) => !hidden.has(archive.id))
    .map((archive) => ({
      url: archive.sourceUrl,
      row: {
        id: archive.id,
        capturedAt: archive.capturedAt,
        objectKey: archive.objectKey,
        crawlId: null,
        origin: { kind: "unknown", scheduleId: null, scheduleName: null },
        recipeSha256: null,
        browserhiveVersion: null,
        text: null,
        notComparable: "not_inspected",
      },
    }));
  const written = Object.entries(s.history?.urls ?? {}).flatMap(([url, rows]) => rows.map((row) => ({ url, row })));
  return [...written, ...stored];
};

/**
 * `GET /api/history?url=&before=`。同じ URL の取り込みを、撮った時刻の新しい順に `pageSize` 行ずつ。URL は capture-ledger と
 * 同じく正規化してから引き (`parseUrl`。ホスト名を小文字に・空の path を `/` に・`#` より後ろを落とす)、正規化した URL を
 * 答えに載せる。続きが在れば `next` は返した最後の行の `capturedAt` (次に `before` に渡す値)、無ければ null。
 * `url` の無い・空の・ほかの欄のある問いと、形の違う `before` は schema の 400、http(s) の URL として読めなければ
 * 400 `invalid url`。**代役は認可を真似ない** —— capture-ledger は、クロールを頼めない人に空の一覧を返す。
 */
export const historyOf = (names, s, params, pageSize = HISTORY_PAGE) => {
  const raw = params.get("url");
  if (raw === null) return schemaError("querystring must have required property 'url'");
  if ([...params.keys()].some((k) => k !== "url" && k !== "before")) return schemaError("querystring must NOT have additional properties");
  if (raw === "") return schemaError("querystring/url must NOT have fewer than 1 characters");
  const before = params.get("before");
  if (before !== null && !DATE_TIME.test(before)) return schemaError('querystring/before must match format "date-time"');
  const url = parseUrl(raw)?.normalized;
  if (url === undefined) return { status: 400, body: { error: "invalid url" } };
  const rows = historyArchives(names, s)
    .filter((archive) => archive.url === url)
    .map((archive) => archive.row)
    .filter((row) => before === null || Date.parse(row.capturedAt) < Date.parse(before))
    .sort((a, b) => Date.parse(b.capturedAt) - Date.parse(a.capturedAt));
  const archives = rows.slice(0, pageSize);
  return { status: 200, body: { url, archives, next: rows.length > pageSize ? archives.at(-1).capturedAt : null } };
};

/** 差分の答えの `before`・`after` (capture-ledger と同じ欄)。`stage` は比べた行の時点で、比べる行が無ければ null。 */
const changeRef = ({ url, row }) => ({
  archiveId: row.id,
  objectKey: row.objectKey,
  sourceUrl: url,
  capturedAt: row.capturedAt,
  browserhiveVersion: row.browserhiveVersion,
  stage: row.text?.stage ?? null,
});

const samePair = (beforeId, afterId) => (one) => one.before === beforeId && one.after === afterId;

/**
 * 2 本の差分 (`beforeId` が前、`afterId` が今)。答えの形は capture-ledger の `GET /api/archives/:id/changes` と同じ。
 * どちらかが無ければ 404、URL が違えば 422 `different url`。比べられない行が在れば、今を先に見て、その訳で
 * `not_comparable`。文字の digest が同じなら `same` (`sameBy: "digest"`)。違えば scenario.json の `history.changes` の差分
 * (`made` に在る要約か、書いてある要約つきで)。**書いていない 2 本は比べない** —— `not_comparable` の `wacz_missing`。
 */
const changeBetween = (names, s, beforeId, afterId, made) => {
  const known = historyArchives(names, s);
  const before = known.find((archive) => archive.row.id === beforeId);
  const after = known.find((archive) => archive.row.id === afterId);
  if (before === undefined || after === undefined) return { status: 404, body: { error: "not found" } };
  if (before.url !== after.url) return { status: 422, body: { error: "different url" } };
  const recipes = [before.row.recipeSha256, after.row.recipeSha256];
  const answer = (over) => ({
    status: 200,
    body: {
      url: after.url,
      state: "not_comparable",
      reason: null,
      sameBy: null,
      added: 0,
      removed: 0,
      hunks: [],
      recipeDiffers: recipes.includes(null) ? null : recipes[0] !== recipes[1],
      stageDiffers: before.row.text !== null && after.row.text !== null && before.row.text.stage !== after.row.text.stage,
      before: changeRef(before),
      after: changeRef(after),
      summary: null,
      significance: null,
      headline: null,
      quotes: [],
      ...over,
    },
  });
  const reason = after.row.notComparable ?? before.row.notComparable;
  if (reason !== null) return answer({ reason });
  if (before.row.text.sha256 === after.row.text.sha256) return answer({ state: "same", sameBy: "digest" });
  const written = (s.history?.changes ?? []).find(samePair(beforeId, afterId));
  if (written === undefined) return answer({ reason: "wacz_missing" });
  const { before: _before, after: _after, ...diff } = written;
  const { before: _b, after: _a, ...summary } = made.find(samePair(beforeId, afterId)) ?? {};
  return answer({ state: "diffed", ...diff, ...summary });
};

/**
 * `GET /api/archives/:id/changes?since=<前の取り込みの id>`。`:id` が今、`since` が前。id が UUID でない・`since` の無い・
 * ほかの欄のある問いは schema の 400。`made` は、代役が動いている間に要約を頼まれた組 (`summarizeChange` が足す)。
 */
export const archiveChangeOf = (names, s, id, params, made = []) => {
  if (!UUID.test(id)) return schemaError('params/id must match format "uuid"');
  const since = params.get("since");
  if (since === null) return schemaError("querystring must have required property 'since'");
  if ([...params.keys()].some((k) => k !== "since")) return schemaError("querystring must NOT have additional properties");
  if (!UUID.test(since)) return schemaError('querystring/since must match format "uuid"');
  return changeBetween(names, s, since, id, made);
};

/**
 * `POST /api/archives/:id/changes/summary` (本文 `{ since }`)。答えは差分の答えに `reused` を足した物。断り方は
 * capture-ledger と同じ順: 差分と同じ 404・422 → 差分が無ければ 422 `nothing to summarize` → 今の取り込みがクロールに
 * 繋がらなければ 422 `no organization` → 要約が既に在れば、それを返す (`reused: true`)。**代役は Claude を呼ばない** ——
 * 返すのは scenario.json の `history.summaries` に書いた要約で、書いていない組は 502 `claude failed`。返した要約は `made` に
 * 足し、その後は差分の答えにも載る。月の上限 (429) は真似ない。
 */
export const summarizeChange = (names, s, id, body, made = []) => {
  if (!UUID.test(id)) return schemaError('params/id must match format "uuid"');
  if (body === null || typeof body !== "object" || Array.isArray(body)) return schemaError("body must be object");
  if (!("since" in body)) return schemaError("body must have required property 'since'");
  if (Object.keys(body).some((k) => k !== "since")) return schemaError("body must NOT have additional properties");
  if (typeof body.since !== "string" || !UUID.test(body.since)) return schemaError('body/since must match format "uuid"');
  const change = changeBetween(names, s, body.since, id, made);
  if (change.status !== 200) return change;
  if (change.body.state !== "diffed") return { status: 422, body: { error: "nothing to summarize" } };
  const now = historyArchives(names, s).find((archive) => archive.row.id === id);
  if (now.row.crawlId === null) return { status: 422, body: { error: "no organization" } };
  if (change.body.summary !== null) return { status: 200, body: { ...change.body, reused: true } };
  const written = (s.history?.summaries ?? []).find(samePair(body.since, id));
  if (written === undefined) return { status: 502, body: { error: "claude failed" } };
  made.push(written);
  const { before: _before, after: _after, ...summary } = written;
  return { status: 200, body: { ...change.body, ...summary, reused: false } };
};

/**
 * /api/schedules の 1 行。欄は capture-ledger の src/api/schedules.ts と同じ。状態の語 (`health`) の判定は capture-ledger の物なので、
 * 台本に語を書く。時刻は絶対の時刻のまま (画面の絵が撮るたびに変わらないように)。
 */
export const scheduleRow = (c) => ({
  id: c.id,
  name: c.name,
  orgId: c.orgId ?? "acme",
  cron: c.cron,
  timezone: c.timezone ?? "Asia/Tokyo",
  enabled: c.enabled ?? true,
  health: c.health ?? "ok",
  blockedBy: c.blockedBy ?? null,
  nextRunAt: c.nextRunAt,
  runRequestedAt: c.runRequestedAt ?? null,
  seeds: c.seeds ?? [],
  maxDepth: c.maxDepth ?? 0,
  maxPages: c.maxPages ?? 30,
  scripts: c.scripts ?? [],
  outdated: c.outdated ?? false,
  pinnedAt: c.pinnedAt ?? "2026-11-01T00:00:00.000Z",
  createdBy: c.createdBy ?? "sandbox",
  createdAt: c.createdAt ?? "2026-11-01T00:00:00.000Z",
  // capture-ledger は、まだ比べていない回にも change を null で返す (v0.93.0・CAPTURE-167)
  // 回も、文の鍵と埋めた値を持つ (capture-ledger v0.118.0 から。無ければ null)
  recentRuns: (c.recentRuns ?? []).map((run) => ({
    ...run,
    errorKey: run.errorKey ?? null,
    errorParams: run.errorParams ?? null,
    change: run.change ?? null,
  })),
});

/** 予定の答えの回の `error` を、その言語で組む (capture-ledger は、予定の答えを返すどのエンドポイントでも同じに組む)。 */
export const spokenSchedule = (schedule, lang) => ({
  ...schedule,
  recentRuns: schedule.recentRuns.map((run) => spoken(run, lang)),
});

/**
 * 予定の操作。台本は読むだけなので、画面から頼んだ変化は代役が起きている間だけ覚える (id → 上書きする欄)。
 * 作った予定も同じ所に置く。周回は無いので、「いま撮る」は頼みが立つだけで回は増えない。
 */
const scheduleEdits = new Map();
const createdSchedules = [];
const deletedSchedules = new Set();

const schedulesIn = (s) =>
  [...(s.schedules ?? []), ...createdSchedules]
    .filter((row) => !deletedSchedules.has(row.id))
    .map((row) => ({ ...row, ...scheduleEdits.get(row.id) }));

/**
 * `POST /api/schedules`。cron の確かめは capture-ledger の決まりの写しで、欄の数と周期の下限だけを見る。
 * `invalid cron` の理由は英語の決まった文 (capture-ledger では cron の library の文のこともある) で、組に鍵は付かない。
 */
export const createSchedule = (rows, body, now = Date.now()) => {
  if (typeof body?.name !== "string" || body.name.trim() === "") {
    return { status: 400, body: { error: "name must not be blank" } };
  }
  const cron = String(body.cron ?? "").trim();
  if (cron.split(/\s+/).length !== 5) {
    const reason = "cron must have 5 fields";
    return { status: 400, body: { error: "invalid cron", hint: reason, hints: plainHints([reason]) } };
  }
  if (cron.startsWith("*/")) {
    return { status: 400, body: { error: "cron runs too often", gapMinutes: 5, minIntervalMinutes: 60 } };
  }
  if (rows.some((row) => row.name === body.name.trim())) {
    return { status: 409, body: { error: "a schedule with this name already exists" } };
  }
  const row = {
    id: randomUUID(),
    name: body.name.trim(),
    cron,
    seeds: body.request?.seeds ?? [],
    maxDepth: body.request?.maxDepth ?? 2,
    scripts: [],
    nextRunAt: new Date(now + 3_600_000).toISOString(),
    recentRuns: [],
    createdAt: new Date(now).toISOString(),
    pinnedAt: new Date(now).toISOString(),
  };
  return { status: 201, row };
};

const DAY_MS = 86_400_000;

/**
 * robots.txt の例外の 1 行 (t-6bc6)。欄は capture-ledger v0.116.0 の src/api/robots-exemptions.ts の `answerOf` と同じ。
 * 台本の時刻は「何日前・何日後」(`createdDaysAgo`・`expiresInDays`・`revokedDaysAgo`) で、now を基準に組む —— 絶対の時刻で
 * 書くと、効いている見本が日が経つと切れる。画面から足した行は絶対の時刻 (`createdAt`・`expiresAt`・`revokedAt`) を持つ。
 * 状態は capture-ledger の `exemptionState` と同じ決め方 (取り消しが期限切れより先)。
 */
export const exemptionRow = (c, now) => {
  const expiresAt = c.expiresAt ?? new Date(now + (c.expiresInDays ?? 30) * DAY_MS).toISOString();
  const revokedAt =
    c.revokedAt ?? (c.revokedDaysAgo === undefined ? null : new Date(now - c.revokedDaysAgo * DAY_MS).toISOString());
  return {
    id: c.id,
    orgId: c.orgId ?? "acme",
    host: c.host,
    pathPattern: c.pathPattern ?? "/",
    scope: c.scope,
    appliesTo: c.appliesTo ?? "all",
    userAgent: c.userAgent,
    reason: c.reason,
    dailyLimit: c.dailyLimit ?? 100,
    linkLimit: c.linkLimit ?? 20,
    createdBy: c.createdBy ?? "sandbox",
    createdByName: c.createdByName ?? null,
    createdAt: c.createdAt ?? new Date(now - (c.createdDaysAgo ?? 0) * DAY_MS).toISOString(),
    expiresAt,
    revokedAt,
    revokedBy: c.revokedBy ?? null,
    revokedByName: c.revokedByName ?? null,
    state: revokedAt !== null ? "revoked" : Date.parse(expiresAt) > now ? "active" : "expired",
  };
};

/**
 * `GET /api/robots-exemptions` の行の並び。capture-ledger と同じく登録の新しい順 (同じ時刻なら番号の大きい順) で、一覧の行だけが
 * `usedLast24h` (24 時間の内に、この行で robots.txt を外して撮りに行ったページの数。撮れなかった物も含む —— 上限と同じ数え方。
 * v0.117.0 から) を持つ。台本に無ければ 0。
 */
export const exemptionList = (rows, now) =>
  rows
    .map((c) => ({ ...exemptionRow(c, now), usedLast24h: c.usedLast24h ?? 0 }))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || Number(BigInt(b.id) - BigInt(a.id)));

/** 登録の本文の鍵 (capture-ledger の schema の `properties`)。ほかの鍵は capture-ledger と同じ文で 400。 */
const EXEMPTION_BODY_KEYS = ["orgId", "host", "pathPattern", "scope", "appliesTo", "userAgent", "reason", "expiresAt", "dailyLimit", "linkLimit"];
/** 例外の番号の綴り (capture-ledger の revoke の params の pattern)。 */
const EXEMPTION_ID = /^[1-9][0-9]{0,17}$/;
/** 名乗る User-Agent の形 (capture-ledger の src/exemptions/validate.ts の `USER_AGENT_FORM`)。 */
const EXEMPTION_USER_AGENT = /^BrowserHive\/[0-9A-Za-z.+-]{1,32}(?: \(\+(https?:\/\/[\x21-\x27\x2a-\x7e]+)\))?$/;
/** offset つきの ISO 8601 (同じファイルの `DATE_TIME`)。 */
const EXEMPTION_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

/** ホストを `url.host` の形に整える (capture-ledger の `normalizeHost` の写し)。整えられない字は undefined。 */
const exemptionHost = (input) => {
  const text = String(input).trim();
  if (text === "" || text.length > 255 || /[\s*/\\@?#]/.test(text) || text.endsWith(".")) return undefined;
  let url;
  try {
    url = new URL(`https://${text}`);
  } catch {
    return undefined;
  }
  return url.username !== "" || url.password !== "" || url.pathname !== "/" || url.search !== "" || url.hash !== "" || url.host === ""
    ? undefined
    : url.host;
};

/**
 * `POST /api/robots-exemptions`。欄の確かめは capture-ledger v0.116.0 の `checkExemption` の写しで、同じ順に見て、最初の 1 つを
 * 同じ句 (`error`) と欄の名前 (`field`) で断る。**写していない確かめが 2 つ在る** —— User-Agent の中のブラウザやほかの
 * クローラの名前 (語の一覧) と、URL の中の製品の印の形。代役はどちらも通す。重なり (同じ組織・ホスト・path の型で効いている
 * 行) と、同じホストの効いている行と違う User-Agent は、capture-ledger と同じ句の 409。認可は真似ない (403 は出ない)。
 */
export const createExemption = (rows, body, now = Date.now()) => {
  if (body === null || typeof body !== "object" || Object.keys(body).some((key) => !EXEMPTION_BODY_KEYS.includes(key))) {
    return schemaError("body must NOT have additional properties");
  }
  // 欄の型は schema が先に見る (字の欄は string、上限は integer)。代役は capture-ledger の読み替え (coerceTypes) を真似ず、断る
  for (const key of EXEMPTION_BODY_KEYS) {
    if (body[key] === undefined) continue;
    const limit = key === "dailyLimit" || key === "linkLimit";
    if (limit ? !Number.isInteger(body[key]) : typeof body[key] !== "string") {
      return schemaError(`body/${key} must be ${limit ? "integer" : "string"}`);
    }
  }
  const invalid = (field, error) => ({ status: 400, body: { error, field } });
  const host = exemptionHost(body.host ?? "");
  if (host === undefined) {
    return invalid("host", "host must be a host name (with an optional port), without scheme, path, userinfo or wildcard");
  }
  const pathPattern = body.pathPattern ?? "/";
  if (!pathPattern.startsWith("/")) return invalid("pathPattern", "pathPattern must start with /");
  if (pathPattern.length > 256) return invalid("pathPattern", "pathPattern must be at most 256 characters");
  if (!/^[\x21-\x7e]+$/.test(pathPattern) || pathPattern.includes("#")) {
    return invalid("pathPattern", "pathPattern must be one line of printable ASCII without spaces or #");
  }
  if (body.scope !== "seeds" && body.scope !== "links") return invalid("scope", "scope must be seeds or links");
  const appliesTo = body.appliesTo ?? "all";
  if (appliesTo !== "all" && appliesTo !== "human") return invalid("appliesTo", "appliesTo must be all or human");
  const userAgent = body.userAgent ?? "";
  if (userAgent === "") return invalid("userAgent", "userAgent is required");
  if (userAgent.length > 512) return invalid("userAgent", "userAgent must be at most 512 characters");
  if (!EXEMPTION_USER_AGENT.test(userAgent)) {
    return invalid(
      "userAgent",
      "userAgent must be BrowserHive/<version>, optionally followed by (+https://…) naming a page that describes it",
    );
  }
  const reason = String(body.reason ?? "").trim();
  if (reason === "") return invalid("reason", "reason must not be blank");
  if ([...reason].length > 500) return invalid("reason", "reason must be at most 500 characters");
  const expiresText = body.expiresAt ?? "";
  const expires = EXEMPTION_DATE_TIME.test(expiresText) ? Date.parse(expiresText) : Number.NaN;
  if (Number.isNaN(expires)) return invalid("expiresAt", "expiresAt must be an ISO 8601 date-time with an offset");
  if (expires <= now) return invalid("expiresAt", "expiresAt must be in the future");
  if (expires > now + 90 * DAY_MS) return invalid("expiresAt", "expiresAt must be within 90 days");
  const within = (value, max) => Number.isInteger(value) && value >= 1 && value <= max;
  const dailyLimit = body.dailyLimit ?? 100;
  if (!within(dailyLimit, 10_000)) return invalid("dailyLimit", "dailyLimit must be an integer between 1 and 10000");
  const linkLimit = body.linkLimit ?? 20;
  if (!within(linkLimit, 1000)) return invalid("linkLimit", "linkLimit must be an integer between 1 and 1000");

  const orgId = body.orgId ?? "acme";
  const active = rows.map((c) => exemptionRow(c, now)).filter((row) => row.state === "active" && row.orgId === orgId && row.host === host);
  const overlap = active.find((row) => row.pathPattern === pathPattern);
  if (overlap !== undefined) {
    return { status: 409, body: { error: "an active robots exemption already covers this host and path pattern", id: overlap.id } };
  }
  const other = active.find((row) => row.userAgent !== userAgent);
  if (other !== undefined) {
    return { status: 409, body: { error: "active robots exemptions for this host use a different user agent", userAgent: other.userAgent } };
  }
  const last = rows.reduce((max, c) => (BigInt(c.id) > max ? BigInt(c.id) : max), 0n);
  const row = {
    id: String(last + 1n),
    orgId,
    host,
    pathPattern,
    scope: body.scope,
    appliesTo,
    userAgent,
    reason,
    dailyLimit,
    linkLimit,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(expires).toISOString(),
  };
  return { status: 201, row };
};

/**
 * `POST /api/robots-exemptions/:id/revoke`。番号の綴りが違えば 400 (Fastify の schema の形)、行が無ければ 404、もう取り消した行と
 * 期限の過ぎた行は capture-ledger と同じ句の 409。取り消せたら、行に足す欄を `edit` で返す (覚えるのは呼び手)。
 */
export const revokeExemption = (rows, id, now = Date.now()) => {
  if (!EXEMPTION_ID.test(id)) return schemaError('params/id must match pattern "^[1-9][0-9]{0,17}$"');
  const c = rows.find((one) => one.id === id);
  if (c === undefined) return { status: 404, body: { error: "not found" } };
  const state = exemptionRow(c, now).state;
  if (state === "revoked") return { status: 409, body: { error: "robots exemption is already revoked" } };
  if (state === "expired") return { status: 409, body: { error: "robots exemption has already expired" } };
  const edit = { revokedAt: new Date(now).toISOString(), revokedBy: "sandbox" };
  return { status: 200, edit, body: exemptionRow({ ...c, ...edit }, now) };
};

/** 画面から足した例外と、取り消し (番号 → 上書きする欄)。台本は読むだけなので、代役が起きている間だけ覚える。 */
const createdExemptions = [];
const exemptionEdits = new Map();

const exemptionsIn = (s) =>
  [...(s.exemptions ?? []), ...createdExemptions].map((row) => ({ ...row, ...exemptionEdits.get(row.id) }));

/** 台本は要求のたびに読む。書き換えると、代役を起こし直さずに画面に出る。 */
const scenario = readingLastGood(() => JSON.parse(readFileSync(SCENARIO, "utf8")), 3000);

/** workbench の欄から受けた行。代役が起きている間だけ在る (台本には書かない)。 */
const submitted = [];

/** 要約を頼まれた 2 本の組 (CAPTURE-462)。代役が動いている間だけ在り、その間は差分の答えにも要約が載る。 */
const summarized = [];

/** 台本のスクリプトのバージョンの並び。`emptyCatalog` なら空 (スクリプトが無い capture-ledger。読む所には受け皿の型だけが残る)。 */
const versionsIn = (s) => (s.emptyCatalog === true ? [] : catalogOf(s));

/** 台本の Windmill の代わり。edited_at は台本の撮った時刻 (capture-ledger は Windmill の答えの edited_at を写す)。 */
const windmillOf = (s) => ({
  secrets: s.windmillSecrets ?? [],
  variables: s.windmillVariables ?? [],
  editedAt: s.capturedAt,
});

const handle = (req, res, raw) => {
  const { pathname } = new URL(req.url ?? "/", "http://sandbox");
  const s = scenario();
  // IdP の代役。discovery・サインイン (画面を出さずにすぐ戻す)・token endpoint。
  if (req.method === "GET" && pathname === `${SANDBOX_POOL}/.well-known/openid-configuration`) {
    const issuer = `${SANDBOX_ORIGIN}${SANDBOX_POOL}`;
    send(res, 200, {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
    });
    return;
  }
  if (req.method === "GET" && pathname === `${SANDBOX_POOL}/authorize`) {
    const query = new URL(req.url ?? "/", "http://sandbox").searchParams;
    const back = query.get("redirect_uri") ?? "";
    // 戻すのは loopback の workbench にだけ。代役でも、よそへ code を渡す形にはしない。
    if (!back.startsWith("http://127.0.0.1:")) {
      send(res, 400, { error: "redirect_uri は http://127.0.0.1:<ポート>/callback だけ" });
      return;
    }
    const to = new URL(back);
    to.searchParams.set("code", "sandbox-code");
    to.searchParams.set("state", query.get("state") ?? "");
    res.writeHead(302, { location: to.href });
    res.end();
    return;
  }
  if (req.method === "POST" && pathname === `${SANDBOX_POOL}/token`) {
    send(res, 200, {
      access_token: SANDBOX_TOKEN,
      refresh_token: "sandbox-refresh",
      token_type: "Bearer",
    });
    return;
  }
  if (req.method === "POST" && pathname === "/api/crawls") {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      send(res, 400, { error: "body is not valid JSON" });
      return;
    }
    const answer = submitCrawl(
      submitted,
      body,
      Date.now(),
      s.submit?.runsSeconds ?? 15,
      versionsIn(s),
      windmillOf(s),
      s.captureFormats ?? DEFAULT_FORMATS,
    );
    send(res, answer.status, answer.body);
    return;
  }
  if (req.method === "GET" && pathname === "/api/schedules") {
    send(res, 200, { schedules: schedulesIn(s).map((c) => spokenSchedule(scheduleRow(c), spokenIn(req.headers))) });
    return;
  }
  if (req.method === "POST" && pathname === "/api/schedules") {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      send(res, 400, { error: "body is not valid JSON" });
      return;
    }
    const answer = createSchedule(schedulesIn(s), body);
    if (answer.row === undefined) {
      send(res, answer.status, answer.body);
      return;
    }
    createdSchedules.push(answer.row);
    send(res, answer.status, spokenSchedule(scheduleRow(answer.row), spokenIn(req.headers)));
    return;
  }
  const acted = /^\/api\/schedules\/([^/]+)\/(pause|resume|run|repin|delete)$/.exec(pathname);
  if (req.method === "POST" && acted !== null) {
    const row = schedulesIn(s).find((one) => one.id === acted[1]);
    if (row === undefined) {
      send(res, 404, { error: "not found" });
      return;
    }
    if (acted[2] === "delete") {
      deletedSchedules.add(row.id);
      send(res, 200, { deleted: true });
      return;
    }
    const edit = {
      pause: { enabled: false, health: "paused" },
      resume: { enabled: true, health: "ok", nextRunAt: new Date(Date.now() + 3_600_000).toISOString() },
      run: { runRequestedAt: new Date().toISOString(), health: "blocked" },
      repin: { outdated: false, scripts: row.scripts?.map((script) => ({ ...script, version: script.latest ?? script.version })) },
    }[acted[2]];
    scheduleEdits.set(row.id, { ...scheduleEdits.get(row.id), ...edit });
    send(res, acted[2] === "run" ? 202 : 200, spokenSchedule(scheduleRow({ ...row, ...edit }), spokenIn(req.headers)));
    return;
  }
  if (req.method === "GET" && pathname === "/api/me") {
    send(res, 200, meOf(SANDBOX_GROUPS, s.viewer !== true));
    return;
  }
  // robots.txt の例外 (t-6bc6)。一覧・登録・取り消し。足した行と取り消しは、代役が起きている間だけ覚える
  if (req.method === "GET" && pathname === "/api/robots-exemptions") {
    send(res, 200, { exemptions: exemptionList(exemptionsIn(s), Date.now()) });
    return;
  }
  if (req.method === "POST" && pathname === "/api/robots-exemptions") {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      send(res, 400, { error: "body is not valid JSON" });
      return;
    }
    const now = Date.now();
    const answer = createExemption(exemptionsIn(s), body, now);
    if (answer.row === undefined) {
      send(res, answer.status, answer.body);
      return;
    }
    createdExemptions.push(answer.row);
    send(res, answer.status, exemptionRow(answer.row, now));
    return;
  }
  const revoked = /^\/api\/robots-exemptions\/([^/]+)\/revoke$/.exec(pathname);
  if (req.method === "POST" && revoked !== null) {
    const answer = revokeExemption(exemptionsIn(s), revoked[1]);
    if (answer.edit !== undefined) exemptionEdits.set(revoked[1], answer.edit);
    send(res, answer.status, answer.body);
    return;
  }
  // 走ったままの行を締める (capture-ledger の /failed と同じ本文)。代役の台本の行は書き換えないので、閉じたとだけ答える
  if (req.method === "POST" && /^\/api\/crawls\/[^/]+\/failed$/.test(pathname)) {
    send(res, 200, { closed: true });
    return;
  }
  if (req.method === "POST" && pathname === "/api/capture-scripts/check") {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      send(res, 400, { error: "body is not valid JSON" });
      return;
    }
    const answer = checkInline(body);
    send(res, answer.status, answer.body);
    return;
  }
  if (req.method === "GET" && pathname === "/api/crawls") {
    const now = Date.now();
    const lang = spokenIn(req.headers);
    send(res, 200, {
      crawls: crawlsPage([...submitted.map((row) => submittedRow(row, now)), ...s.crawls.map((c) => crawlRow(c, STARTED))]).map(
        (row) => spoken(row, lang),
      ),
    });
    return;
  }
  // 1 つの WACZ に包んで落とす（capture-ledger v0.133.0 の GET /api/crawls/:id/replay-bundle/wacz。CAPTURE-33）。
  // 代役は中身を作らず、小さな作り物のバイト列を attachment で返す。PACK_BUSY_ON_GET の行は、HEAD には 200 で答え、
  // GET を 503（busy）で断る —— HEAD と GET の間にほかの落としが始まった時の、画面の扱いを手で見るため
  const packed = /^\/api\/crawls\/([^/]+)\/replay-bundle\/wacz$/.exec(pathname);
  if ((req.method === "GET" || req.method === "HEAD") && packed !== null) {
    const crawl = s.crawls.find((x) => x.crawlId === packed[1]);
    if (crawl?.replayBundle === undefined) {
      send(res, 404, { error: "not found" });
      return;
    }
    if (req.method === "GET" && PACK_BUSY_ON_GET.has(packed[1])) {
      res.writeHead(503, { "content-type": "application/json; charset=utf-8", "retry-after": "30" });
      res.end(JSON.stringify({ error: "busy", retryAfterSeconds: 30 }));
      return;
    }
    const bytes = Buffer.from("sandbox: not a real WACZ\n");
    res.writeHead(200, {
      "content-type": "application/wacz",
      "content-length": String(bytes.length),
      "content-disposition": `attachment; filename="crawl-${packed[1]}-r${String(crawl.replayBundle.rev)}.multi.wacz"`,
      "cache-control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : bytes);
    return;
  }
  // このクロール専用の script 1 本（「欄に戻す」のエンドポイント）。受けた行と台本の行のどちらからでも引く
  const back = /^\/api\/crawls\/([^/]+)\/inline\/([^/]+)$/.exec(pathname);
  if (req.method === "GET" && back !== null) {
    const mine = submitted.find((row) => row.crawlId === back[1]);
    const scripts = mine?.scripts ?? s.crawls.find((x) => x.crawlId === back[1])?.scripts;
    const answer = inlineSource(scripts, decodeURIComponent(back[2]));
    send(res, answer.status, answer.body);
    return;
  }
  // 前回からの変化 (CAPTURE-167)。台本の changes を、capture-ledger の src/api/changes.ts と同じ形のまま返す
  if (req.method === "GET" && pathname === "/api/changes") {
    send(res, 200, { runs: changeRuns(s) });
    return;
  }
  const changed = /^\/api\/crawls\/([^/]+)\/changes$/.exec(pathname);
  if (req.method === "GET" && changed !== null) {
    const detail = changeDetail(s, changed[1]);
    if (detail === undefined) send(res, 404, { error: "not found" });
    else send(res, 200, detail);
    return;
  }
  // URL の履歴 (CAPTURE-462)。同じ URL の取り込みの一覧・2 本の差分・その差分の要約
  if (req.method === "GET" && pathname === "/api/history") {
    const answer = historyOf(samples(), s, new URL(req.url ?? "/", "http://sandbox").searchParams);
    send(res, answer.status, answer.body);
    return;
  }
  const compared = /^\/api\/archives\/([^/]+)\/changes$/.exec(pathname);
  if (req.method === "GET" && compared !== null) {
    const answer = archiveChangeOf(samples(), s, compared[1], new URL(req.url ?? "/", "http://sandbox").searchParams, summarized);
    send(res, answer.status, answer.body);
    return;
  }
  const summary = /^\/api\/archives\/([^/]+)\/changes\/summary$/.exec(pathname);
  if (req.method === "POST" && summary !== null) {
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      send(res, 400, { error: "body is not valid JSON" });
      return;
    }
    const answer = summarizeChange(samples(), s, summary[1], body, summarized);
    send(res, answer.status, answer.body);
    return;
  }
  // 型の誤りの取り直しと直し方 (CAPTURE-49)。受けた行は型で落ちていないので、取り直しは型を通る答え、直し方は 404
  const diagnosed = /^\/api\/crawls\/([^/]+)\/diagnostics$/.exec(pathname);
  if (req.method === "GET" && diagnosed !== null) {
    const mine = submitted.find((row) => row.crawlId === diagnosed[1]);
    const answer = diagnosticsOf(mine === undefined ? s.crawls.find((x) => x.crawlId === diagnosed[1]) : { crawlId: mine.crawlId });
    send(res, answer.status, answer.body);
    return;
  }
  const fix = /^\/api\/crawls\/([^/]+)\/inline\/([^/]+)\/fix$/.exec(pathname);
  if (req.method === "POST" && fix !== null) {
    const answer = fixOf(s.crawls.find((x) => x.crawlId === fix[1]), decodeURIComponent(fix[2]));
    send(res, answer.status, answer.body);
    return;
  }
  // 規則が何を決めたか (capture-ledger v0.62.0)。受けた行は何も辿っていないので空
  const decided = /^\/api\/crawls\/([^/]+)\/decisions$/.exec(pathname);
  if (req.method === "GET" && decided !== null) {
    const mine = submitted.find((row) => row.crawlId === decided[1]);
    const c = mine ?? s.crawls.find((x) => x.crawlId === decided[1]);
    send(res, c === undefined ? 404 : 200, c === undefined ? { error: "not found" } : decisionsOf(mine === undefined ? c : { crawlId: mine.crawlId }, c.rules));
    return;
  }
  // 撮った時の robots.txt の本文 (capture-ledger v0.137.0。CAPTURE-475 の段 2)。そのクロールの読みが指す本文だけを text/plain で
  const robotsTxtAsked = /^\/api\/crawls\/([^/]+)\/robots-txt\/([0-9a-f]{64})$/.exec(pathname);
  if (req.method === "GET" && robotsTxtAsked !== null) {
    const body = robotsTxtOf(s.crawls.find((x) => x.crawlId === robotsTxtAsked[1]), robotsTxtAsked[2]);
    if (body === undefined) {
      send(res, 404, { error: "not found" });
      return;
    }
    res.writeHead(200, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" });
    res.end(body);
    return;
  }
  // 失敗の時点の絵 (CAPTURE-270 の第 4 部)。受けた行は何も撮っていないので 404
  const pictured = /^\/api\/crawls\/([^/]+)\/pages\/([^/]+)\/trace\/failure-screenshot$/.exec(pathname);
  if (req.method === "GET" && pictured !== null) {
    const answer = pageFailureScreenshot(s.crawls.find((x) => x.crawlId === pictured[1]), decodeURIComponent(pictured[2]));
    send(res, answer.status, answer.body);
    return;
  }
  // ページの一覧と、1 ページのログ (CAPTURE-18)・経緯 (CAPTURE-270)。受けた行は何も撮っていないので、一覧は空
  const listed = /^\/api\/crawls\/([^/]+)\/pages$/.exec(pathname);
  const logged = /^\/api\/crawls\/([^/]+)\/pages\/([^/]+)\/log$/.exec(pathname);
  const traced = /^\/api\/crawls\/([^/]+)\/pages\/([^/]+)\/trace$/.exec(pathname);
  if (req.method === "GET" && (listed !== null || logged !== null || traced !== null)) {
    const crawlId = (listed ?? logged ?? traced)[1];
    const mine = submitted.find((row) => row.crawlId === crawlId);
    const c = mine === undefined ? s.crawls.find((x) => x.crawlId === crawlId) : { crawlId };
    const answer =
      listed !== null
        ? pageList(c, new URL(req.url ?? "/", "http://sandbox").searchParams)
        : logged !== null
          ? pageLog(c, decodeURIComponent(logged[2]))
          : pageTrace(c, decodeURIComponent(traced[2]), samples());
    send(res, answer.status, answer.body);
    return;
  }
  // リンクの構成と、1 ページの出入りのリンク (capture-ledger CAPTURE-246)。受けた行は何も撮っていないので、記録なし
  const graphed = /^\/api\/crawls\/([^/]+)\/links(?:\/([^/]+))?$/.exec(pathname);
  if (req.method === "GET" && graphed !== null) {
    const mine = submitted.find((row) => row.crawlId === graphed[1]);
    const c = mine === undefined ? s.crawls.find((x) => x.crawlId === graphed[1]) : { crawlId: mine.crawlId };
    if (c === undefined) {
      send(res, 404, { error: "not found" });
      return;
    }
    if (graphed[2] === undefined) {
      send(res, 200, linkGraphOf(c));
      return;
    }
    const answer = pageLinksOf(c, decodeURIComponent(graphed[2]));
    send(res, answer.status, answer.body);
    return;
  }
  if (req.method === "GET" && pathname === "/api/crawl-rules/check") {
    const query = new URL(req.url ?? "/", "http://sandbox").searchParams;
    const answer = crawlRulesCheck(query.getAll("seed"), query.getAll("rule"));
    send(res, answer.status, answer.body);
    return;
  }
  const one = /^\/api\/crawls\/([^/]+)$/.exec(pathname);
  if (req.method === "GET" && one !== null) {
    const mine = submitted.find((row) => row.crawlId === one[1]);
    const detail =
      mine === undefined
        ? (() => {
            const c = s.crawls.find((x) => x.crawlId === one[1]);
            return c === undefined ? undefined : withRunFields(crawlDetail(scenarioAt(c, STARTED)), crawlRow(c, STARTED));
          })()
        : (() => {
            const row = submittedRow(mine, Date.now());
            const detail = crawlDetail(row, mine.scripts, mine.rules, {
              variables: mine.variables,
              userAgent: mine.userAgent,
              recordRandom: mine.recordRandom,
              secrets: mine.secrets,
            });
            return withRunFields(detail, row);
          })();
    send(res, detail === undefined ? 404 : 200, detail === undefined ? { error: "not found" } : spoken(detail, spokenIn(req.headers)));
    return;
  }
  if (req.method === "GET" && pathname === "/api/archives") {
    // 台本の viewer が true なら、クロールを頼めない人 (見るだけ) として答える。archivesPageSize で 1 ページを縮められる
    const query = new URL(req.url, "http://sandbox.invalid").searchParams;
    send(res, 200, archivesAnswer(archiveRows(samples(), s), query, {
      canSubmit: s.viewer !== true,
      pageSize: s.archivesPageSize ?? ARCHIVES_PAGE_SIZE,
    }));
    return;
  }
  // アーカイブ 1 本 (capture-ledger の GET /api/archives/:id。CAPTURE-25)。一覧に在る行だけ。無ければ 404
  const oneArchive = /^\/api\/archives\/([^/]+)$/.exec(pathname);
  if (req.method === "GET" && oneArchive !== null) {
    const id = decodeURIComponent(oneArchive[1]);
    const row = archiveRows(samples(), s).find((r) => r.id === id);
    send(res, row === undefined ? 404 : 200, row === undefined ? { error: "not found" } : { archive: row });
    return;
  }
  // 節目のスクリーンショット (capture-ledger CAPTURE-432)。絵は WebP のバイト列で、見出しは capture-ledger と同じ 4 つ
  const shot = /^\/api\/archives\/([^/]+)\/screenshots\/([^/]+)$/.exec(pathname);
  if (req.method === "GET" && shot !== null) {
    const answer = stageScreenshotOf(s, decodeURIComponent(shot[1]), decodeURIComponent(shot[2]));
    if (answer.picture === undefined) {
      send(res, answer.status, answer.body);
      return;
    }
    res.writeHead(200, { ...SCREENSHOT_HEADERS, "content-length": String(answer.picture.length) });
    res.end(answer.picture);
    return;
  }
  if (req.method === "GET" && pathname === "/api/search") {
    const answer = searchOf(samples(), s, new URL(req.url ?? "/", "http://sandbox").searchParams);
    send(res, answer.status, answer.body);
    return;
  }
  if (req.method === "GET" && pathname === "/api/capture-scripts") {
    // 各 id に 1 行、対象サイトと enabled と宣言つきで（capture-ledger v0.64.0。既定で走るのは、enabled の物のうち対象サイトの無い物と起点に合う物）
    send(res, 200, { scripts: scriptRows(versionsIn(s)) });
    return;
  }
  // スクリプトを読むエンドポイント（capture-ledger v0.60.0）。id は % を解いてから引く
  const versions = /^\/api\/capture-scripts\/([^/]+)\/versions(?:\/([^/]+))?$/.exec(pathname);
  if (req.method === "GET" && versions !== null) {
    const id = decodeURIComponent(versions[1]);
    const answer =
      versions[2] === undefined
        ? versionsOf(versionsIn(s), id)
        : versionOf(versionsIn(s), id, versions[2]);
    send(res, answer.status, answer.body);
    return;
  }
  if (req.method === "GET" && pathname === "/api/host-types") {
    const answer = hostTypesOf(s);
    send(res, answer.status, answer.body);
    return;
  }
  const sign = /^\/api\/archives\/([^/]+)\/url$/.exec(pathname);
  if (req.method === "POST" && sign !== null) {
    const signed = signedUrlOf(sign[1], samples());
    send(res, signed === undefined ? 404 : 200, signed ?? { error: "not found" });
    return;
  }
  send(res, 404, { error: "not found" });
};

if (import.meta.main) {
  const port = Number(process.env.SANDBOX_PORT ?? "7070");
  // コンテナの中では外向きに待つ。host へのポートは compose が 127.0.0.1 にだけ出す
  const host = process.env.SANDBOX_HOST ?? "0.0.0.0";
  createServer((req, res) => {
    // 本文を読み切ってから答える (始めるエンドポイントだけが使う。workbench の欄が送る本文は小さい)
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      // 台本の書き損じで代役ごと落とさない。何が読めないかを、画面の上の赤い文で言う
      try {
        handle(req, res, Buffer.concat(chunks).toString("utf8"));
      } catch (err) {
        send(res, 500, { error: `sandbox: ${err instanceof Error ? err.message : String(err)}` });
      }
    });
  }).listen(port, host, () => {
    process.stdout.write(`sandbox-ledger http://${host}:${String(port)}/  WACZ: ${SAMPLES}\n`);
  });
}
