/**
 * docs の「画面」のページの絵を撮る。`docs-site/src/assets/screens/` の WebP は全部この script の
 * 生成物で、手で撮った絵は 1 枚も無い。相手は代役（`npm run sandbox`・7081）で、台本
 * （`sandbox/scenario.json`）が見せる物を決める。CI では走らせない —— 代役のコンテナが要る。
 *
 *   npm run docs:shots                  # 全部。画素が前と同じ絵は書かない
 *   npm run docs:shots -- start crawls  # 名指した絵だけ（古さの控え source は替えない）
 *
 * ## 小さく
 *
 * 撮り直すたびに git に積もるので、1 枚を小さくし、変わらない絵は 1 バイトも増やさない（2026-10-24 に実測）。
 *
 *   - lossless WebP。PNG の 32%・パレット PNG より 15% 小さい。非可逆の q80 にしても、合計は可逆より大きい
 *   - 部品の箱だけを切り抜き、高さに上限を付ける。DPR 1
 *   - 画素が前の絵と同じなら書かない（sharp のバージョンが替わってバイト列だけが変わっても、何も足さない）
 *
 * 予算（1 枚の上限と全部の上限。数は `scripts/check-doc-refs.mjs` の `BUDGET`）と幅の上限は、同じファイルの規則 7 が見る。
 *
 * ## 縮めずに読める絵に
 *
 * docs の本文の幅は、窓の幅で 468〜720px に変わる（2026-10-26 に実測）。本文より広い絵は縮んで、13px の字が
 * 8px 台になった。縮めても、絵のバイト数は減らない。
 *
 *   - 窓は全部 `WINDOW`。読ませる絵は、本文の幅 `COLUMN` 以内に切る。縮めて載せてよいのは、wide の表だけ
 *   - 撮る前に、撮れない理由が無いかを見る（`refusals`）。幅・切り口で切れる字・字に重なる丸。有れば撮らずに止まる
 *
 * ## 毎回同じ絵に
 *
 *   - workbench の時計を止める。代役の時刻の基準は代役が起きた時刻なので、走行中の行の startedAt ＋ 100 秒に
 *     止めれば、「かかった」はいつ撮っても 1m 40s（止めないと、撮るたびに絵が変わった）
 *   - 引き直しを止める。workbench の setTimeout は、引き直し（2 秒・30 秒）と「写しました」の戻し（1.5 秒）
 *     だけなので、2 秒以上の物を落とす（引き直しは表を作り直すが、検証の答えは `checks` に覚えて付け直す。止めるのは、撮る間に表が動かないため）
 *   - 明るい色・日本語の画面（URL の `?lang=ja`。Chrome の `--lang` は、workbench が見る `navigator.languages` を
 *     変えない）・Asia/Tokyo（撮った時刻は日本語の形）・字のカーソルと動きを消す・スクロールバーを隠す
 *   - Chrome のバージョンを決める（`CHROME_BUILD`）。字の形は OS のフォントで変わるので、撮るのは macOS
 *   - DPR は整数（1.5 は、時計を止めても字の縁の画素が揺れた）
 *   - GPU で描かない（`--disable-gpu`）。GPU の描き方は、同じ状態でも撮るたびに番号の丸や字の縁が揺れ、
 *     見た目の同じ絵を書き直した（2026-11-05 に同じ状態を撮り直して数えた: 旗なしは crawl-pages が回に
 *     よって 40 画素違い、`--disable-gpu` は 11 回 × 11 枚が画素まで同じ）
 *   - 撮る前に、その状態でしか出ない字があるかを見る（`ready`）。無ければ撮らずに止まる —— 違う状態の
 *     絵を、正しい名前で保存しないため
 *
 * 番号の丸は画面の中に置いてから写す。字は数字だけなので、ja・en で同じ絵を使える（説明は各言語の本文）。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Browser, computeExecutablePath, install } from "@puppeteer/browsers";
import puppeteer from "puppeteer-core";
import sharp from "sharp";
import { COLUMN, shotsSource } from "../../scripts/shots-source.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const OUT = join(ROOT, "docs-site/src/assets/screens");
const MANIFEST = join(OUT, "shots.json");
const BASE = "http://127.0.0.1:7081";
/** 撮る Chrome（Chrome for Testing）。替えると全部の絵が替わりうる。shots.json にも書く */
const CHROME_BUILD = "152.0.7977.54";
const CACHE = join(homedir(), ".cache", "puppeteer");
const DPR = 1;
/**
 * 撮る窓の幅。絵は全部この幅で撮る（どの絵も同じ縮尺の workbench）。Capture scripts の画面の読む所
 * （窓 − 一覧 300 − 間 24 − 余白 40）が、ちょうど COLUMN になる。workbench の組み方が変われば、幅の見張りが言う
 */
const WINDOW = 996;
/** 新しいクロールの欄に入れる TS。placeholder と同じ物を、本当に書いた状態で写す */
const INLINE = '(() => {\n  document.querySelector<HTMLButtonElement>("#accept")?.click();\n})();\n';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** 欄に書いて input を出す（workbench は input で、起点のチェックや大きさの行を合わせる）。 */
const fill = (page, id, value) =>
  page.evaluate(
    (i, v) => {
      const box = document.getElementById(i);
      box.value = v;
      box.dispatchEvent(new Event("input", { bubbles: true }));
    },
    id,
    value,
  );

/** 文字で選んで押す（scope の中の button）。 */
const press = (page, scope, text) =>
  page.evaluate(
    (s, t) => {
      [...document.querySelectorAll(`${s} button`)].find((b) => b.textContent === t)?.click();
    },
    scope,
    text,
  );

/**
 * アーカイブの 1 行（「撮れたもの」の欄の title ＝ sourceUrl の終わりで選ぶ）の「検証」を押して検証の画面に入り（CAPTURE-457）、
 * 結論が出たら一覧へ戻る。結論は行の「仕様どおりか」に残る。
 */
const validateVia = async (page, file) => {
  await page.evaluate((f) => {
    const row = [...document.querySelectorAll("#archives tr")].find((tr) =>
      tr.querySelector("td.url")?.title.endsWith(`/${f}`),
    );
    [...row.querySelectorAll("a")].find((a) => a.textContent === "検証").click();
  }, file);
  await page.waitForFunction(() => document.querySelector("#check-body .check-band") !== null);
  await page.evaluate(() => {
    document.querySelector('#tabs button[data-face="archives"]').click();
  });
  await page.waitForFunction(() => !document.getElementById("face-archives").hidden);
};

/**
 * 撮った時の絵（「見た目」。CAPTURE-432）を、窓の中へ送ってから描き終えるまで待つ。絵は `loading=lazy` なので、窓の外に
 * あるうちは引かれない。`decode()` は、引いた絵を描ける形にし終えたときに返る（読めなかった絵は投げる）。
 */
const decodeLooks = async (page, scope) => {
  await page.evaluate(async (s) => {
    const imgs = [...document.querySelectorAll(`${s} .look img`)];
    for (const img of imgs) img.scrollIntoView({ block: "nearest" });
    await Promise.all(imgs.map((img) => img.decode()));
  }, scope);
};

/** 新しいクロールの左の列（起点）と右の列（このクロール専用の script）に書く。start と start-js は同じ状態の両側。 */
const writeStart = async (page) => {
  await fill(page, "start-seeds", "https://laws.e-gov.go.jp/");
  await fill(page, "start-inline-name", "close-banner");
  await fill(page, "start-inline-source", INLINE);
};

/** 左の列を全部撮るときは、列を流さず伸ばす。変数の欄と User-Agent の箱が揃うと、窓の高さでは「始める」が切れる。 */
const writeStartWhole = async (page) => {
  // このクロール専用の script は書かない（箱は右の列の絵 start-js が見せる）。書くと走る列に 1 行増え、1 枚の枠を超える
  await fill(page, "start-seeds", "https://laws.e-gov.go.jp/");
  await page.addStyleTag({
    // 窓の高さに収めるのをやめる。タブが増えて上の帯が 2 行になり、足元の行が「始める」の高さに重なった
    content:
      'body[data-face="start"]{height:auto!important}body[data-face="start"] main{overflow:visible!important}' +
      "#face-start,.start{height:auto!important}.start-side{overflow:visible!important}",
  });
};

/**
 * 撮る絵。box は切り抜く要素（並べれば和の箱）で、pad はその外の余白。右端は maxWidth の上限で切る。下端は
 * until の要素の下端か、maxHeight の上限で切り、snap があれば上限の中の最後の行の下端で切る（行の途中で
 * 切らない）。wide は COLUMN より広くてよい絵（本文に縮めて載せる表だけ）。prepare は撮る前の操作、ready は
 * その状態でしか出ない字（無ければ止まる）、marks は番号の丸。at の字の終わりの右に置く（edge: "box" は要素の箱
 * の右、"inside" は要素の右上の内側）。
 */
const SHOTS = [
  {
    name: "tabs",
    path: "/start",
    // タブが増えて、題と並べると本文の幅を超えた。タブだけを撮る。タブ「変化」（CAPTURE-167）でタブだけでも本文の幅を超えたので、
    // 表と同じく縮めて載せる（字は 1 割ほど縮むだけで読める）
    box: "#tabs",
    pad: 10,
    wide: true,
    ready: () => document.getElementById("tab-start").classList.contains("on"),
  },
  {
    name: "crawls",
    path: "/crawls",
    box: "#face-crawls table",
    // 起点の欄が 2 行で行が高い（CAPTURE-404）。11 行を全部写すと絵の予算を超えるので、8 行（見出し 36.6 ＋ 59.8 × 7 ＋ 41.4）で切る。
    // 走行中・打ち切り・失敗・完走の行と、番号の丸の 2 つは、この中に入る
    maxHeight: 500,
    // 表は折り返さない欄で、中身の幅に伸びる。開いた行は crawl-detail。合本の在る行は run ↗ の後に ReplayWeb.page ↗ と Web Capture ↗（先頭の走行中の行は途中のバージョン）
    wide: true,
    // 撮る窓より表が広いと、main の中で横に流れて右端が切れる。絵には表の全部を写す
    prepare: async (page) => {
      await page.evaluate(() => {
        document.querySelector("main").style.overflowX = "visible";
      });
    },
    ready: () =>
      document.querySelector("#crawls tr.head td:nth-child(8)")?.textContent === "1m 40s" &&
      document.querySelector("#crawls tr.head td:last-child a + a")?.textContent === "ReplayWeb.page r1（途中）↗",
    marks: [
      { n: 1, at: "#crawls tr.head:first-child td:first-child" },
      // 合本の無い行の run ↗。先頭の走行中の行は、隣に再生の link があって丸が重なる
      { n: 2, at: "#crawls tr.head:nth-child(4) td:last-child a" },
    ],
  },
  {
    name: "schedules",
    path: "/schedules",
    // 帯と、最初の予定（失敗が並ぶ）。帯は全部の画面に出るので、絵はここの 1 枚に任せる
    box: "#schedule-band, #schedules article:first-child",
    wide: true,
    ready: () =>
      document.querySelector("#schedules article h2")?.textContent.includes("毎朝の 5 サイト") === true &&
      document.getElementById("schedule-band")?.hidden === false,
  },
  {
    // 前回からの変化（CAPTURE-167・目次と 1 ページは CAPTURE-236）。開いた回（台本の「毎時の確認」の直近の回）。左に目次、
    // 右に既定のページ（目次の先頭）の差分・Claude の 1 行・引用・前と今の再生の link。回を開くと一覧の表は隠れる
    name: "changes",
    path: "/changes/5c0d0006-6a1e-4000-8000-000000000006",
    box: "#change-detail",
    // 目次と 1 ページの 2 段は COLUMN より広い。本文に縮めて載せる。右は差分の行の帯だけなので 840 で切る
    // （切らないと 956px で 38.6 KB になった。1 枚の枠は `scripts/check-doc-refs.mjs` の `BUDGET.one`）
    wide: true,
    maxWidth: 840,
    ready: () =>
      document.querySelector("#change-pane h3") !== null &&
      document.querySelectorAll("#change-toc li").length === 4 &&
      document.getElementById("changes-list")?.hidden === true,
  },
  {
    // URL の履歴（CAPTURE-462）。同じ URL の取り込みの表（前と今の丸・1 つ前から・撮り方）と、選んだ 2 本の差分と
    // Claude の要約。開いた直後は、いちばん新しい比べられる行と、その 1 つ前が選ばれている
    name: "history",
    path: "/history/https%3A%2F%2Fsandbox.test%2Fpricing",
    box: "#history-detail",
    // 7 欄の表は COLUMN より広い。本文に縮めて載せる（変化の絵と同じ）
    wide: true,
    maxWidth: 840,
    // 引用と差分の行は入れず、Claude の要約の下で切る（その下は変化の絵と同じ部品。差分まで入れると 50.0 KB、
    // 引用まででも 41.2 KB で、1 枚の枠 `scripts/check-doc-refs.mjs` の `BUDGET.one` を超えた）
    until: "#history-change .history-summary",
    ready: () =>
      document.querySelectorAll("#history-list tr[data-archive]").length === 6 &&
      document.querySelector("#history-change .change-diff") !== null &&
      document.getElementById("changes-list")?.hidden === true,
  },
  {
    name: "crawl-detail",
    path: "/crawls",
    box: "#crawls tr.detail td",
    // 開いた行は表の幅に伸びる。左の COLUMN を切り、「規則ごと」と Windmill の 1 行まで入れる
    maxWidth: COLUMN,
    until: "#crawls tr.detail .decided",
    prepare: async (page) => {
      await page.evaluate(() => {
        [...document.querySelectorAll("#crawls tr.head")]
          .find((tr) => tr.textContent.includes("5b0c0007"))
          .click();
      });
      await page.waitForFunction(() =>
        [...document.querySelectorAll("#crawls tr.detail button")].some((b) => b.textContent === "欄に戻す"),
      );
    },
    ready: () =>
      document.querySelector("#crawls tr.detail")?.textContent.includes("走らせたもの") &&
      document.querySelector("#crawls tr.detail .values .vals") !== null &&
      document.querySelector("#crawls tr.detail .decided a") !== null,
    marks: [
      { n: 1, at: "#crawls tr.detail p" },
      { n: 2, at: "#crawls tr.detail button", edge: "box" },
      { n: 3, at: "#crawls tr.detail .values p" },
      { n: 4, at: "#crawls tr.detail .decided p" },
      { n: 5, at: "#crawls tr.detail .decided > p:last-child" },
    ],
  },
  {
    // robots.txt の当たった行と、読んだ結果（CAPTURE-475）。robots の見本のクロール（5b0c0004）を開き、「規則が何を決めたか」の
    // 箱だけを撮る（開いた行の絵 crawl-detail は大きくしない —— 1 枚の枠に余りが無い）
    name: "crawl-robots",
    path: "/crawls",
    box: "#crawls tr.detail .decided",
    maxWidth: COLUMN,
    until: "#crawls tr.detail .decided .robots-fetches",
    prepare: async (page) => {
      await page.evaluate(() => {
        [...document.querySelectorAll("#crawls tr.head")]
          .find((tr) => tr.textContent.includes("5b0c0004"))
          .click();
      });
    },
    ready: () => document.querySelector("#crawls tr.detail .decided .robots-fetches tr") !== null,
    marks: [
      { n: 1, at: "#crawls tr.detail .decided td.robots-lines" },
      { n: 2, at: "#crawls tr.detail .decided .robots-fetches" },
    ],
  },
  {
    // 撮った時の robots.txt の全文（CAPTURE-475 の段 2）。robots の見本のクロール（5b0c0004）を開き、3 行目（/admin/）の
    // 「robots.txt を開く ▾」を押して、全文の箱だけを撮る
    name: "crawl-robots-txt",
    path: "/crawls",
    box: "#crawls tr.detail .robots-txt",
    maxWidth: COLUMN,
    until: "#crawls tr.detail .robots-txt .robots-row.hit",
    prepare: async (page) => {
      await page.evaluate(() => {
        [...document.querySelectorAll("#crawls tr.head")]
          .find((tr) => tr.textContent.includes("5b0c0004"))
          .click();
      });
      await page.waitForFunction(() => document.querySelector("#crawls tr.detail .robots-line button") !== null);
      await page.evaluate(() => {
        [...document.querySelectorAll("#crawls tr.detail .robots-line")]
          .find((line) => line.textContent.includes("/admin/"))
          .querySelector("button")
          .click();
      });
    },
    ready: () => document.querySelector("#crawls tr.detail .robots-txt .robots-row.hit") !== null,
    marks: [
      { n: 1, at: "#crawls tr.detail .robots-txt p" },
      { n: 2, at: "#crawls tr.detail .robots-txt .robots-row.hit" },
    ],
  },
  {
    // 合本の署名の 1 行（CAPTURE-78）。いまのバージョンに署名の在る行（5b0c0009）の詳しい所の頭を、署名の行の下端で切る。
    // 前のバージョンまでの行（5b0c0003）は capture-ledger の理由の文が長く、本文の幅で切れる
    name: "crawl-signature",
    path: "/crawls",
    box: "#crawls tr.detail td",
    maxWidth: COLUMN,
    until: "#crawls tr.detail p.signature",
    prepare: async (page) => {
      await page.evaluate(() => {
        [...document.querySelectorAll("#crawls tr.head")]
          .find((tr) => tr.textContent.includes("5b0c0009"))
          .click();
      });
      await page.waitForFunction(() => document.querySelector("#crawls tr.detail p.signature") !== null);
    },
    ready: () =>
      document.querySelector("#crawls tr.detail p.signature.ok")?.textContent.includes("合本 r2 に署名があります") === true,
    marks: [{ n: 1, at: "#crawls tr.detail p.signature" }],
  },
  {
    name: "links",
    // リンクの構成（CAPTURE-246）。代役の 5b0c0003（深さ 1・8 ページ）で、ガイドのページ（304）を選んだ所。
    // 数の内訳の帯から図まで。図は列 3 本で COLUMN に収まる（`public/links.js` の SIZE）
    path: "/links/5b0c0003-6a1e-4000-8000-000000000003/304",
    box: "#links-split, .links-frame",
    maxWidth: COLUMN,
    ready: () =>
      document.querySelectorAll("#links-graph .lg-n").length === 8 &&
      document.querySelector("#links-graph .lg-n.sel") !== null &&
      document.querySelectorAll("#links-graph .lg-x.hi").length === 4 &&
      document.querySelector("#links-split .links-legend")?.textContent.includes("深さで切った 9"),
    marks: [
      { n: 1, at: "#links-split .links-split-title" },
      { n: 2, at: "#links-graph .lg-n.sel", edge: "box" },
      { n: 3, at: "#links-graph .lg-b", edge: "box" },
    ],
  },
  {
    name: "crawl-pages",
    path: "/crawls",
    box: "#crawls tr.detail .pages",
    // 開いた行の「ページ」の表（台本の 5b0c0009）。時間切れのページのログを開いて写す。表は中身の幅で、COLUMN に収まる
    // （URL の欄は、左に撮った時の絵、右に 2 行の URL。CAPTURE-432。URL が 1 行のままでは約 719px になった）。
    // 合本に入った 2 ページは、結末の後ろに ReplayWeb.page ↗ と Web Capture ↗
    maxWidth: COLUMN,
    prepare: async (page) => {
      await page.evaluate(() => {
        [...document.querySelectorAll("#crawls tr.head")].find((tr) => tr.textContent.includes("5b0c0009")).click();
      });
      await page.waitForFunction(() => document.querySelector("#crawls tr.detail .pagelist") !== null);
      // URL の欄は 2 行（字が path と origin に分かれる）。行は欄の title（URL の全文）で選ぶ
      await page.evaluate(() => {
        [...document.querySelector("#crawls tr.detail .pagelist").rows]
          .find((tr) => tr.cells[0]?.title.endsWith("/slow"))
          .querySelector("button")
          .click();
      });
      await page.waitForFunction(() => document.querySelector("#crawls tr.detail .logbox .loglines") !== null);
      await decodeLooks(page, "#crawls tr.detail .pagelist");
    },
    ready: () =>
      document.querySelector("#crawls tr.detail .logbox .chip.on")?.textContent === "すべて 4" &&
      document.querySelectorAll("#crawls tr.detail .logbox .loglines tr").length === 4 &&
      // 合本に入った 2 ページ × 2 つの再生（ReplayWeb.page ↗・Web Capture ↗）と、取り込みの答えが在る 3 ページの「経緯」
      document.querySelectorAll("#crawls tr.detail .pagelist .outcome a:not(.trace-link):not(.history-link)").length === 4 &&
      document.querySelectorAll("#crawls tr.detail .pagelist .outcome a.trace-link").length === 3 &&
      // 撮った時の絵: 読めた絵が 1 枚（1201。撮った viewport は 1280×800）と、伏せた応答の点線の箱が 1 つ（1203）
      [...document.querySelectorAll("#crawls tr.detail .pagelist .look img")].filter((i) => i.complete && i.naturalWidth === 1280).length === 1 &&
      document.querySelectorAll("#crawls tr.detail .pagelist .look.none").length === 1,
    marks: [
      { n: 1, at: "#crawls tr.detail .pagelist th:nth-child(2)" },
      { n: 2, at: "#crawls tr.detail .pagelist tr:nth-child(2) td:nth-child(3)" },
      { n: 3, at: "#crawls tr.detail .pagelist th:nth-child(5)" },
      { n: 4, at: "#crawls tr.detail .logbox .chips button:last-of-type", edge: "box" },
    ],
  },
  {
    name: "trace",
    // 取り込み 1 回の経緯（CAPTURE-270）。代役の 5b0c000b のページ 1301 —— BrowserHive v30.0.0 が web-fixtures（当時の capture-fixtures）の
    // /charset/ を撮った本物の答え（取り込みの欄・ログ・要求の行）。題の行から要求の並びまで（注記とログは写さない）。
    // 時間軸は窓の幅いっぱいに伸びるので、表と同じく縮めて載せる（狭く切ると、軸の右が欠ける）
    path: "/trace/5b0c000b-6a1e-4000-8000-00000000000b/1301",
    box: "#trace-head, #trace-chart, #trace-requests",
    wide: true,
    ready: () =>
      // 帯はログから（段 5 本）、要求の印と並びは答えの trace の行から（11 行。どれも読み終えていて、棒になる）
      document.querySelectorAll("#trace-chart .bar.step").length === 5 &&
      document.querySelectorAll("#trace-chart .tick.ok").length === 11 &&
      document.querySelectorAll("#trace-requests .trace-req").length === 11 &&
      document.querySelectorAll("#trace-requests .trace-req .bar.req").length === 11 &&
      document.querySelector("#trace-requests .trace-tally")?.textContent.startsWith("要求 11") === true,
    marks: [
      { n: 1, at: "#trace-chart .trace-row:nth-child(2) .lab" },
      { n: 2, at: "#trace-chart .trace-row:nth-child(4) .lab" },
      { n: 3, at: "#trace-chart .trace-row:nth-child(5) .lab" },
      { n: 4, at: "#trace-requests .trace-tally" },
    ],
  },
  {
    name: "start",
    path: "/start",
    box: ".start-side",
    // 左の列は 2 枚に分ける（Capture scripts の欄が伸びて、1 枚では 1 枚の枠（scripts/check-doc-refs.mjs の BUDGET）を
    // 超えた）。こちらは起点・Capture scripts・クロールごとの値まで。User-Agent から下は start-more。畳んだ組は閉じたまま（初めの形）
    until: "#start-values",
    prepare: writeStartWhole,
    ready: () => {
      // 起点が e-Gov なので、egov-law-search は「この起点に勧める」に出て、チェックが付いている
      const site = [...document.querySelectorAll("#start-suggest label.pick")].find((l) =>
        l.textContent.startsWith("egov-law-search"),
      );
      // egov-law-search が宣言する変数 query の欄が出ている（宣言の無い capture-ledger では fieldset ごと隠れる）
      return (
        site?.querySelector("input").checked === true &&
        document.getElementById("start-var-query") !== null &&
        !document.getElementById("start-go").disabled
      );
    },
    marks: [
      { n: 1, at: 'label[for="start-seeds"]' },
      { n: 2, at: ".start-run legend" },
      { n: 3, at: ".start-values legend" },
    ],
  },
  {
    name: "start-more",
    path: "/start",
    box: "#start-ua, #start-random-box, #start-go",
    pad: 4,
    prepare: writeStartWhole,
    ready: () => document.getElementById("start-var-query") !== null && !document.getElementById("start-go").disabled,
    marks: [
      { n: 1, at: "#start-ua legend" },
      { n: 2, at: "#start-random-box legend" },
      { n: 3, at: "#start-go", edge: "box" },
    ],
  },
  {
    name: "start-js",
    path: "/start",
    box: ".start-code",
    maxHeight: 300,
    prepare: writeStart,
    ready: () => document.getElementById("start-size").textContent.startsWith("4 行"),
    marks: [
      { n: 1, at: "#start-tab-js", edge: "box" },
      { n: 2, at: 'label[for="start-inline-name"]' },
      { n: 3, at: ".start-editor", edge: "inside" },
    ],
  },
  {
    name: "start-rules",
    path: "/start",
    box: ".start-code",
    until: "#start-said",
    prepare: async (page) => {
      await fill(page, "start-seeds", "https://sandbox.example/news");
      await page.click("#start-follow");
      await press(page, "#start-presets", "サイトの中＋外は 1 歩");
      // 落とす行は上に入り、当てる物に字の位置が来る
      await page.click("#start-add-skip");
      await page.keyboard.type("ads.sandbox.example");
      // 下に足した落とす行は「どこでも撮るだけ」に覆われる —— 印と、始められない文が出る
      await page.click("#start-add-row");
      await page.select("#start-rule-rows tr:last-child select", "skip");
      await page.focus("#start-rule-rows tr:last-child input");
      await page.keyboard.type("tracker.example.net");
      await fill(page, "start-max-depth", "3");
      await fill(page, "start-max-pages", "200");
      await page.waitForFunction(() => document.querySelector("#start-rule-rows tr:last-child td.mark.bad") !== null);
      await page.evaluate(() => document.activeElement?.blur());
    },
    ready: () =>
      document.getElementById("start-said").textContent.includes("覆われて当たりません") &&
      document.getElementById("start-go").disabled,
    marks: [
      { n: 1, at: "#start-tab-rules", edge: "box" },
      { n: 2, at: "#start-presets .muted" },
      { n: 3, at: ".rules th:nth-child(2)" },
      { n: 4, at: ".rules th:nth-child(4)" },
      { n: 5, at: "#start-add-skip", edge: "box" },
      { n: 6, at: "#start-said" },
    ],
  },
  {
    name: "start-read",
    path: "/start",
    box: ".start-code",
    snap: "#start-read-lines li",
    maxHeight: 300,
    prepare: async (page) => {
      // 走る列の行の「読む」（候補の行は、畳んだ組の中に在って押せないことがある）
      const read = await page.evaluateHandle(() => document.querySelector('#start-run .pick-row[data-id="autoscroll"] a.read'));
      await read.asElement().click();
      await page.waitForFunction(() => document.querySelectorAll("#start-read-lines .t span").length > 0);
    },
    ready: () =>
      document.getElementById("start-tab-read").textContent === "autoscroll v2" &&
      document.querySelector("#start-read-head .rmeta")?.textContent.includes("既定で走るバージョン"),
  },
  {
    name: "archives",
    path: "/archives",
    // 表の上の絞り込みの欄（CAPTURE-25）も写す。欄の段（約 60px）の分だけ上限を足す
    box: "#face-archives",
    // 頭の 5 行の下で切る（行の下の端に合わせる）。行は撮った時の絵（60px。CAPTURE-432）で約 69px になり、欄と見出し（約 36px）と
    // 5 行で約 450px。上限はそこに少し足した値で、6 行目は入らない。代役の並びは撮った時刻の新しい順で、頭の 5 行に
    // 伏せた応答・シークレット・絵・記録なし 2 本が並ぶ（sandbox/samples/SOURCE.md）
    snap: "#archives > tr",
    maxHeight: 460,
    wide: true,
    // 検証の答えは行に残る（検証は画面で。CAPTURE-457）。検証するのは、写る 5 行の中の 2 本
    // （with-screenshots は問題なし、cdxj-length-mismatch は落ちた rule 1）。
    // 行き先の欄に再生の link が 2 つ並ぶと（CAPTURE-102）、表が main の中で横に流れて右端が切れる。crawls と同じく止めて撮る
    prepare: async (page) => {
      await page.evaluate(() => {
        document.querySelector("main").style.overflowX = "visible";
        // 箱は欄と表を包む section。表は section より広いので、section の幅を表に合わせる（右の列を切らない）
        document.getElementById("face-archives").style.width = "max-content";
      });
      for (const file of ["with-screenshots.wacz", "cdxj-length-mismatch.wacz"]) await validateVia(page, file);
      await decodeLooks(page, "#archives");
      // 絵の所まで送った窓を頭へ戻す（切り口は、ページの座標で組む）
      await page.evaluate(() => window.scrollTo(0, 0));
    },
    ready: () => {
      const head = [...document.querySelectorAll("#archives > tr")].slice(0, 5);
      const verdicts = head.map((tr) => tr.querySelector("td.verdict")?.textContent ?? "");
      return (
        // 結論は「仕様どおりか」の欄に在る（rule で数える）
        verdicts.includes("問題なし") &&
        verdicts.includes("落ちた rule 1") &&
        // 撮った時の絵が読めている（撮った viewport は 1280×800）。ほかの 4 行は点線の箱
        head.filter((tr) => {
          const img = tr.querySelector(".look img");
          return img !== null && img.complete && img.naturalWidth === 1280;
        }).length === 1 &&
        head.filter((tr) => tr.querySelector(".look.none") !== null).length === 4
      );
    },
  },
  {
    name: "search",
    // 台本の searchPages を「ランプ」で引く。good.wacz は写しの行（after-capture-scripts）、datapackage-bad-hash.wacz は
    // 写しの無い取り込みの文書の行が当たり、見えない ghost.wacz は出ない
    path: `/search?${new URLSearchParams({ q: "ランプ" })}`,
    box: "#face-search",
    maxWidth: COLUMN,
    ready: () =>
      document.querySelectorAll("#search-hits tr").length === 2 &&
      document.querySelector("#search-hits mark") !== null,
  },
  {
    name: "scripts",
    path: "/capture-scripts/autoscroll",
    box: "#reading-list",
    ready: () =>
      document.querySelector("#reading-list a.ritem.on")?.textContent.startsWith("autoscroll") === true &&
      document.querySelector('#reading-list a.ritem[href^="/capture-scripts/types/host.d.ts"]') !== null,
  },
  {
    name: "script-read",
    path: "/capture-scripts/autoscroll",
    box: "#face-scripts .vmain",
    snap: "#reading-lines li",
    maxHeight: 300,
    prepare: (page) => page.waitForFunction(() => document.querySelectorAll("#reading-lines .t span").length > 0),
    ready: () => document.querySelector("#reading-head .rtitle b")?.textContent === "autoscroll v2",
  },
];

/**
 * workbench の時計と引き直しを止める（どのスクリプトよりも先に走る）。Date は引数の無い new Date() と
 * Date.now() だけを止め、日付を組む new Date(x) はそのまま。setTimeout は 2 秒以上の物だけを落とす。
 */
const freeze = (now) => {
  const RealDate = Date;
  class FrozenDate extends RealDate {
    constructor(...args) {
      super(...(args.length === 0 ? [now] : args));
    }
    static now() {
      return now;
    }
  }
  globalThis.Date = FrozenDate;
  const realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (fn, ms, ...rest) => (ms >= 2000 ? 0 : realSetTimeout(fn, ms, ...rest));
};

/**
 * 番号の丸を置き、丸の矩形（ページの座標・白い縁まで）を返す。字の終わり（edge: "box" なら要素の箱）の右に、
 * 切る矩形に入らなければ左に。"inside" は要素の右上の内側。
 */
const placeMarks = (marks, clip) => {
  const size = 16;
  const ring = 2;
  /** 字の終わり（最後の字の行の矩形）。折り返す文でも、丸は文の後に付く */
  const endOf = (el) => {
    const range = document.createRange();
    let last;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      if (node.textContent.trim() === "") continue;
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) if (r.width > 0) last = r;
    }
    return last;
  };
  return marks.map(({ n, at, edge = "text" }) => {
    const el = document.querySelector(at);
    if (el === null) throw new Error(`丸 ${String(n)} の置き場が無い: ${at}`);
    const inside = edge === "inside";
    const rect = (edge === "text" ? endOf(el) : undefined) ?? el.getBoundingClientRect();
    let x = scrollX + (inside ? rect.right - size - 6 : rect.right + 3);
    if (!inside && x + size + ring > clip.x + clip.width) x = scrollX + rect.left - size - 3;
    const y = scrollY + (inside ? rect.top + 6 : rect.top + (rect.height - size) / 2);
    const mark = document.createElement("span");
    mark.textContent = String(n);
    mark.style.cssText =
      `position:absolute;left:${String(x)}px;top:${String(y)}px;width:${String(size)}px;` +
      `height:${String(size)}px;border-radius:50%;background:#0d6b6b;color:#ffffff;` +
      "font:700 11px/16px -apple-system,BlinkMacSystemFont,sans-serif;text-align:center;" +
      `box-shadow:0 0 0 ${String(ring)}px #ffffff;z-index:9999;pointer-events:none`;
    document.body.append(mark);
    return { n, left: x - ring, top: y - ring, right: x + size + ring, bottom: y + size + ring };
  });
};

/**
 * 見えている字の矩形（ページの座標）。字の node の行ごとの矩形を、overflow で切る祖先の箱で削る —— 読む所の
 * 長い行や省略（…）は workbench が自分で隠した所で、切り口で切れた字ではない。欄（input・textarea）の中の
 * 字は node でないので見えない。丸を置く前に読む。
 */
const visibleText = () => {
  const cuts = new Map();
  const cutOf = (el) => {
    if (el === null) return { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
    if (cuts.has(el)) return cuts.get(el);
    const cut = { ...cutOf(el.parentElement) };
    const style = getComputedStyle(el);
    // inline の箱に overflow は効かない（clientWidth も 0）
    if (style.display !== "inline" && style.display !== "contents") {
      const box = el.getBoundingClientRect();
      const left = box.left + el.clientLeft;
      const top = box.top + el.clientTop;
      if (style.overflowX !== "visible") {
        cut.left = Math.max(cut.left, left);
        cut.right = Math.min(cut.right, left + el.clientWidth);
      }
      if (style.overflowY !== "visible") {
        cut.top = Math.max(cut.top, top);
        cut.bottom = Math.min(cut.bottom, top + el.clientHeight);
      }
    }
    cuts.set(el, cut);
    return cut;
  };
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const text = node.textContent.trim();
    if (text === "") continue;
    // 見えない字は数えない。閉じた details の中身は content-visibility: hidden で描かれないが、配置の矩形は残り、
    // 下の欄の字と重なって見える（新しいクロールの「ほかから選ぶ」の閉じた組）
    if (!node.parentElement.checkVisibility()) continue;
    const cut = cutOf(node.parentElement);
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      const left = Math.max(r.left, cut.left);
      const top = Math.max(r.top, cut.top);
      const right = Math.min(r.right, cut.right);
      const bottom = Math.min(r.bottom, cut.bottom);
      if (right - left < 1 || bottom - top < 1) continue;
      out.push({ text, left: left + scrollX, top: top + scrollY, right: right + scrollX, bottom: bottom + scrollY });
    }
  }
  return out;
};

/**
 * 撮れない理由（空なら撮ってよい）。どれも 1px までは丸めの誤差として見逃す。
 *   幅      wide でない絵は COLUMN 以内（本文に縮まない）
 *   切り口  見えている字が、切る矩形の端をまたがない
 *   丸      切る矩形の中にあり、見えている字に重ならない
 */
const refusals = ({ clip, wide = false, texts, marks }) => {
  const box = { left: clip.x, top: clip.y, right: clip.x + clip.width, bottom: clip.y + clip.height };
  const meets = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
  const within = (a, b) =>
    a.left >= b.left - 1 && a.top >= b.top - 1 && a.right <= b.right + 1 && a.bottom <= b.bottom + 1;
  const quote = (text) => `「${text.length > 40 ? `${text.slice(0, 40)}…` : text}」`;
  const out = [];
  if (!wide && clip.width > COLUMN) {
    out.push(`幅 ${String(clip.width)}px —— 本文の ${String(COLUMN)}px を超える（縮めて載せる表なら wide）`);
  }
  const cut = [...new Set(texts.filter((t) => meets(t, box) && !within(t, box)).map((t) => t.text))];
  if (cut.length > 0) {
    const more = cut.length > 3 ? ` ほか ${String(cut.length - 3)} 個` : "";
    out.push(`切り口で ${cut.slice(0, 3).map(quote).join("・")}${more} が切れる`);
  }
  for (const mark of marks) {
    if (!within(mark, box)) out.push(`丸 ${String(mark.n)} が切り口の外に出る`);
    const hit = texts.find((t) => meets(t, mark));
    if (hit !== undefined) out.push(`丸 ${String(mark.n)} が ${quote(hit.text)} に重なる`);
  }
  return out;
};

/** 切り抜く矩形（ページの座標・整数）。shot の box・pad・maxWidth・until・maxHeight・snap から組む。 */
const clipOf = ({ box, pad = 0, maxWidth = Infinity, until, maxHeight = Infinity, snap }) => {
  const rects = [...document.querySelectorAll(box)].map((e) => e.getBoundingClientRect());
  const left = Math.min(...rects.map((r) => r.left)) - pad;
  const top = Math.min(...rects.map((r) => r.top)) - pad;
  const right = Math.max(...rects.map((r) => r.right)) + pad;
  let bottom = Math.max(...rects.map((r) => r.bottom)) + pad;
  if (until !== undefined) bottom = document.querySelector(until).getBoundingClientRect().bottom + 4;
  bottom = Math.min(bottom, top + maxHeight);
  if (snap !== undefined) {
    const whole = [...document.querySelectorAll(snap)]
      .map((e) => e.getBoundingClientRect().bottom)
      .filter((b) => b <= bottom);
    if (whole.length > 0) bottom = Math.max(...whole) + 4;
  }
  const x = Math.floor(left + scrollX);
  const y = Math.floor(top + scrollY);
  // 端数を外へ丸めても maxWidth を超えない
  const width = Math.min(Math.ceil(right + scrollX) - x, maxWidth);
  return { x, y, width, height: Math.ceil(bottom + scrollY) - y };
};

/** 前の絵と画素が同じか（大きさ・色の数・画素の全部）。 */
const samePixels = async (file, webp) => {
  if (!existsSync(file)) return false;
  const [before, now] = await Promise.all([
    sharp(file).raw().toBuffer({ resolveWithObject: true }),
    sharp(webp).raw().toBuffer({ resolveWithObject: true }),
  ]);
  return (
    before.info.width === now.info.width &&
    before.info.height === now.info.height &&
    before.info.channels === now.info.channels &&
    before.data.equals(now.data)
  );
};

const named = process.argv.slice(2);
const unknown = named.filter((name) => !SHOTS.some((shot) => shot.name === name));
if (unknown.length > 0) {
  console.error(`知らない絵: ${unknown.join(", ")}（在るのは ${SHOTS.map((s) => s.name).join(", ")}）`);
  process.exit(1);
}
const health = await fetch(`${BASE}/healthz`).catch(() => undefined);
if (health?.ok !== true) {
  console.error(`代役（${BASE}）が答えない。先に npm run sandbox で起こす`);
  process.exit(1);
}
/**
 * workbench はサインインしないと capture-ledger の答えを返さない（CAPTURE-185）。代役の IdP は画面を出さずにすぐ戻すので、
 * リダイレクトを手で辿れば cookie が取れる。絵を撮るページのほうは、Chrome がリダイレクトを辿って自分でサインインする。
 */
const signIn = async () => {
  let url = `${BASE}/login`;
  for (let hop = 0; hop < 5; hop++) {
    const res = await fetch(url, { redirect: "manual" });
    const cookie = res.headers.get("set-cookie");
    if (cookie !== null) return cookie.split(";")[0];
    const next = res.headers.get("location");
    if (next === null) break;
    url = new URL(next, url).href;
  }
  console.error(`代役（${BASE}）にサインインできない。sandbox/sandbox.env の WORKBENCH_OIDC_* を見る`);
  process.exit(1);
};
const cookie = await signIn();
const running = (await (await fetch(`${BASE}/api/crawls`, { headers: { cookie } })).json()).crawls.find(
  (c) => c.state === "running",
);
if (running === undefined) {
  console.error("台本に走行中のクロールが無い（時計を止める基準にする）。sandbox/scenario.json を見る");
  process.exit(1);
}
const NOW = Date.parse(running.startedAt) + 100_000;

const executablePath = computeExecutablePath({ browser: Browser.CHROME, buildId: CHROME_BUILD, cacheDir: CACHE });
if (!existsSync(executablePath)) {
  console.log(`Chrome ${CHROME_BUILD} を ${CACHE} に入れます`);
  await install({ browser: Browser.CHROME, buildId: CHROME_BUILD, cacheDir: CACHE });
}

mkdirSync(OUT, { recursive: true });
const manifest = existsSync(MANIFEST)
  ? JSON.parse(readFileSync(MANIFEST, "utf8"))
  : { "//": "", chrome: CHROME_BUILD, dpr: DPR, source: "", shots: {} };
const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ["--hide-scrollbars", "--lang=ja-JP", "--disable-gpu"],
});
try {
  // 先に 1 度サインインを済ませる。サインインに回る（/login → IdP → /callback → /）と、URL の ?lang= が落ちる
  const first = await browser.newPage();
  await first.goto(`${BASE}/`, { waitUntil: "networkidle0" });
  await first.close();
  for (const shot of SHOTS.filter((s) => named.length === 0 || named.includes(s.name))) {
    const page = await browser.newPage();
    await page.setViewport({ width: WINDOW, height: 900, deviceScaleFactor: DPR });
    await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: "light" }]);
    await page.emulateTimezone("Asia/Tokyo");
    await page.evaluateOnNewDocument(freeze, NOW);
    // 画面の URL（path）に ?lang=ja を足す（検索の画面は ?q= の後ろに）
    await page.goto(`${BASE}${shot.path}${shot.path.includes("?") ? "&" : "?"}lang=ja`, { waitUntil: "networkidle0" });
    await page.addStyleTag({
      content:
        "*{caret-color:transparent!important;animation:none!important;transition:none!important}" +
        // 代役の見本には失敗の予定が在り、帯は全部の画面に出る。写すのは定期実行の絵だけ（ほかの絵の切り口を動かさない）
        (shot.name === "schedules" ? "" : "#schedule-band{display:none!important}"),
    });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    if (shot.prepare !== undefined) await shot.prepare(page);
    await sleep(300); // 色を塗る worker の最後のコマを待つ
    if (!(await page.evaluate(shot.ready))) {
      throw new Error(`${shot.name}: 撮る前の字が無い（違う状態のまま撮らない）。代役の台本を見る`);
    }
    const { box, pad, maxWidth, until, maxHeight, snap } = shot;
    const clip = await page.evaluate(clipOf, { box, pad, maxWidth, until, maxHeight, snap });
    const texts = await page.evaluate(visibleText);
    const marks = await page.evaluate(placeMarks, shot.marks ?? [], clip);
    const why = refusals({ clip, wide: shot.wide, texts, marks });
    if (why.length > 0) throw new Error(`${shot.name}: 撮らない —— ${why.join("／")}`);
    // 窓に収まる絵は、窓を広げずに撮る。広げて撮ると（puppeteer の captureBeyondViewport）撮る間に窓が一瞬 1×1 に
    // 縮み、狭い窓の CSS（タブの折り返しなど）が一瞬効いて、sticky の行番号が描き直されないまま写る（2026-11-12）
    const inWindow = clip.x + clip.width <= WINDOW && clip.y + clip.height <= (await page.evaluate(() => scrollY + innerHeight));
    const png = await page.screenshot({ clip, type: "png", captureBeyondViewport: !inWindow });
    const webp = await sharp(png).webp({ lossless: true, effort: 6 }).toBuffer();
    const file = join(OUT, `${shot.name}.webp`);
    const same = await samePixels(file, webp);
    if (!same) writeFileSync(file, webp);
    // wide は、本文に縮めて載せる絵の印（規則 7 が幅の例外をこれで数える）
    manifest.shots[shot.name] = { width: clip.width, height: clip.height, ...(shot.wide ? { wide: true } : {}) };
    const kept = same ? readFileSync(file).length : webp.length;
    console.log(
      `${shot.name.padEnd(12)} ${String(clip.width)}×${String(clip.height)}  ${(kept / 1024).toFixed(1)} KB  ${same ? "同じ（書かない）" : "書いた"}`,
    );
    await page.close();
  }
} finally {
  await browser.close();
}

manifest["//"] =
  "npm run docs:shots の生成物。手で直さない —— source を直して緑にすると、絵は古いまま残る";
manifest.chrome = CHROME_BUILD;
manifest.dpr = DPR;
// 名指して撮ったときは控えを替えない（撮っていない絵まで新しいことになる）
if (named.length === 0 || manifest.source === "") manifest.source = shotsSource(ROOT);
manifest.shots = Object.fromEntries(
  SHOTS.filter((s) => manifest.shots[s.name] !== undefined).map((s) => [s.name, manifest.shots[s.name]]),
);
const text = `${JSON.stringify(manifest, null, 2)}\n`;
if (!existsSync(MANIFEST) || readFileSync(MANIFEST, "utf8") !== text) writeFileSync(MANIFEST, text);
