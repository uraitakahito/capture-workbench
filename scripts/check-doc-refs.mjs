/**
 * docs-site と repo の中身がずれていないかを見る。`npm run site:check` (build ＋ これ) で走る。
 *
 * `astro build` は守りにならない —— .md のページは Starlight の docs loader が描画の例外を握り潰して
 * exit 0 で終わる (Web Capture の他の repo で実測)。だから機械の守りはここに置く。見るのは:
 *
 *   1. en と ja の対: docs/*.md と docs/ja/*.md が同じ file 名で揃っている (見出しの構造は見ない ——
 *      同じ見出しを強制すると日本語が悪くなる)
 *   2. 本文の [x](/page/) が、同じ locale に在るページを指す
 *   3. 本文が code span で名指しする repo の path (`src/…` `public/…` `scripts/…` …) が実在する
 *   4. routes.md の `/wacz/` の表が src/wacz.mjs の `OPS` と一致する (**両方向**: 表に無いエンドポイントも、
 *      OPS に無い行も赤)
 *   5. configuration.md の環境変数の表・src/server.mjs の `optional()`・.env.example の 3 者で、
 *      名前の集合と既定値が一致する
 *   6. README の Documentation の 2 本の URL が、docs-site/astro.config.ts の `site` ＋ `BASE` から
 *      組んだものと一致する (base を変えた日に、README だけが 404 を指し続けないように)
 *   7. 「画面」の絵 (`docs-site/src/assets/screens/`) が shots.json の一覧と揃い、ja・en の screens.md が
 *      全部を載せている。どれも DPR 1 の lossless の WebP で、予算 (下の `BUDGET`) の中。
 *      wide (本文に縮めて載せる表) でない絵は、本文の幅 (`COLUMN`) 以内。絵の元 (`public/`・`sandbox/`・
 *      撮る道具) が、撮ったときから変わっていない
 *
 *   8. Archify の図: 原稿の印 `<figure data-archify="<名>"></figure>` ごとに docs-site/src/figures/<名>.svg が在り、
 *      SVG の注の hash が元 (下書き `<名>.draft` と位置を直した `<名>.json`) の今の hash と同じで、注の Archify のバージョンが
 *      .archify-version と同じで、印のすぐ下に読み上げの段落 (`<p class="sr-only">図: …` / `Figure: …`) が在る。
 *      build した後なら、ページの図の数が印の数と同じ。どの印も指さない SVG・どの SVG の元でもない file も赤
 *   9. build したどのページにも、capture-deck に移行中の案内の帯 (docs-site/src/routeData.ts) が在る
 *
 * 4 と 5 が要るのは、表が手で写した物だから。エンドポイントや変数を足しても、表は誰かが直すまで古いまま ——
 * README に表があった頃、workbench が読まなくなったエンドポイントが書かれたまま残っていた。それをこの検査が PR で止める。
 *
 * 効いているのを見るには: ja のページを 1 枚 `.ja.md` に改名する → 赤。本文に `src/nope.mjs` → 赤。
 * routes.md から 1 行消す → 赤。.env.example の既定値を 1 つ変える → 赤。README の URL を綴り違える → 赤。
 * public/app.css に 1 行足す → 撮り直すまで赤。
 *
 * 8 が要るのは、図を CI で描かず、手元で描いた SVG を commit するため (CI は Archify を取りに行かない)。元を直して
 * 描き直し忘れた図・Archify を上げて描き直し忘れた図と、plugin が黙って埋めなかった図を止める。hash の作り方は
 * roster の `roster figure svg` (cli/src/commands/figure.ts の figureSourceHash) と同じで、同じ見本で確かめる。
 * 効いているのを見るには: architecture.draft の字を 1 つ変える → 描き直すまで赤。
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { COLUMN, SHOT_SOURCES, shotsSource } from "./shots-source.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DOCS = resolve(ROOT, "docs-site/src/content/docs");
const problems = [];

const pages = (dir) =>
  readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.endsWith(".md"))
    .map((e) => e.name)
    .sort();
const en = pages(DOCS);
const ja = pages(join(DOCS, "ja"));

// ─── 1. en と ja の対 ─────────────────────────────────────────────────────
for (const f of en) if (!ja.includes(f)) problems.push(`docs/ja/${f} が無い (en には在る)`);
for (const f of ja) if (!en.includes(f)) problems.push(`docs/${f} が無い (ja には在る)`);

for (const [locale, f] of [...en.map((f) => ["", f]), ...ja.map((f) => ["ja/", f])]) {
  const rel = `docs/${locale}${f}`;
  const text = readFileSync(join(DOCS, locale, f), "utf8");

  // ─── 2. 内部リンク → 同じ locale のページ ────────────────────────────────
  // code (fence と span) の中はリンクではない。`[link](/page/)` と書いた説明文を実リンクと読まないように
  const prose = text.replace(/```[\s\S]*?```/g, "").replace(/`[^`\n]*`/g, "");
  for (const [, slug] of prose.matchAll(/\]\(\/([a-z0-9-]+)\/(?:#[^)]*)?\)/g)) {
    if (slug !== "api-reference" && !existsSync(join(DOCS, locale, `${slug}.md`))) {
      problems.push(`${rel}: リンク /${slug}/ の先のページが無い`);
    }
  }

  // エンドポイントの見出しへのリンクは、ビルド後の実際の id を見る。
  const routes = readFileSync(join(ROOT, "docs-site/dist", locale, "routes/index.html"), "utf8");
  for (const [, anchor] of prose.matchAll(/\]\(\/(?:ja\/)?routes\/#([^)]+)\)/g)) {
    if (!routes.includes('id="' + decodeURIComponent(anchor) + '"')) {
      problems.push(rel + ": routes に見出し #" + anchor + " が無い");
    }
  }

  // ─── 3. 名指した path の実在 ─────────────────────────────────────────
  // root の file は名前で見る。素の `package.json` は root のもの (docs-site のものは `docs-site/package.json`)
  for (const [, path] of text.matchAll(
    /`((?:src|public|test|scripts|sandbox|docs-site|highlighter|\.github)\/[A-Za-z0-9_./-]+|\.env\.example|package\.json|\.nvmrc|docker-compose\.yml)`/g,
  )) {
    if (!existsSync(resolve(ROOT, path)))
      problems.push(`${rel}: \`${path}\` が無い (移した? 消した?)`);
  }
}

// 表を持つページを locale ごとに読む。無ければ 1 で既に赤なので、ここでは名指しだけする
const tablePage = (name) =>
  ["", "ja/"].flatMap((locale) => {
    const rel = `docs/${locale}${name}`;
    const file = join(DOCS, locale, name);
    if (existsSync(file)) return [{ rel, text: readFileSync(file, "utf8") }];
    problems.push(`${rel} が無い (表の検査ができない)`);
    return [];
  });

// ─── 4. エンドポイントの表 ⇔ src/wacz.mjs の OPS ─────────────────────────────────
// wacz.mjs は副作用が無いので import してよい。行の形は | [`GET /wacz/:id/lines?path=…` | …
const { OPS } = await import("../src/wacz.mjs");
for (const { rel, text } of tablePage("routes.md")) {
  const documented = new Set(
    [...text.matchAll(/^\|\s*\[`(?:GET|POST) \/wacz\/:id\/([a-z/]+)[`?]/gm)].map((m) => m[1]),
  );
  for (const op of OPS) {
    if (!documented.has(op)) problems.push(`${rel}: エンドポイント ${op} の行が無い (src/wacz.mjs の OPS には在る)`);
  }
  for (const op of documented) {
    if (!OPS.includes(op)) problems.push(`${rel}: src/wacz.mjs の OPS に無いエンドポイント ${op} が表に在る`);
  }
}

// ─── 5. 環境変数の表 ⇔ src/server.mjs ⇔ .env.example ──────────────────────
// server.mjs は import しない (読み込んだ時点で待ち受けが始まる)。名前と既定値を文字から読む。
// 既定値は「文字列の literal で書いてある物」だけを比べる
const sides = [
  {
    rel: "src/server.mjs",
    vars: new Map(
      [
        ...readFileSync(resolve(ROOT, "src/server.mjs"), "utf8").matchAll(
          /optional\("(WORKBENCH_[A-Z_]+)",\s*(?:"([^"]*)")?/g,
        ),
      ].map((m) => [m[1], m[2]]),
    ),
  },
  {
    rel: ".env.example",
    vars: new Map(
      [
        ...readFileSync(resolve(ROOT, ".env.example"), "utf8").matchAll(
          /^#?(WORKBENCH_[A-Z_]+)=(.*)$/gm,
        ),
      ].map((m) => [m[1], m[2]]),
    ),
  },
  ...tablePage("configuration.md").map(({ rel, text }) => ({
    rel,
    // 行の形は | `WORKBENCH_PORT` | `7080` | …。既定値の cell が code でなければ (ユーザー名など) 比べない
    vars: new Map(
      [...text.matchAll(/^\|\s*`(WORKBENCH_[A-Z_]+)`\s*\|\s*([^|]*?)\s*\|/gm)].map((m) => [
        m[1],
        /^`[^`]*`$/.test(m[2]) ? m[2].slice(1, -1) : undefined,
      ]),
    ),
  })),
];
const [code] = sides;
const names = new Set(sides.flatMap((side) => [...side.vars.keys()]));
for (const name of names) {
  for (const side of sides) {
    if (!side.vars.has(name)) problems.push(`${side.rel}: ${name} が無い (他の側には在る)`);
  }
  const fallback = code.vars.get(name);
  // 空文字は「既定値が無い」(WORKBENCH_OIDC_* は dev:up が渡す)。表では「無い」と書くので比べない。
  if (fallback === undefined || fallback === "") continue;
  for (const side of sides.slice(1)) {
    const value = side.vars.get(name);
    if (side.vars.has(name) && value !== fallback) {
      problems.push(`${side.rel}: ${name} の既定値が ${JSON.stringify(value ?? "(code でない)")} —— src/server.mjs は ${JSON.stringify(fallback)}`);
    }
  }
}

// ─── 6. README の URL ⇔ astro.config.ts の site ＋ BASE ─────────────────────
const config = readFileSync(resolve(ROOT, "docs-site/astro.config.ts"), "utf8");
const site = /^\s*site:\s*"([^"]+)"/m.exec(config)?.[1];
const base = /^const BASE = "([^"]+)";/m.exec(config)?.[1];
if (site === undefined || base === undefined) {
  problems.push("docs-site/astro.config.ts: site か BASE が読めない (書き方を変えたなら、ここも直す)");
} else {
  const readme = readFileSync(resolve(ROOT, "README.md"), "utf8");
  for (const url of [`${site}${base}/`, `${site}${base}/ja/`]) {
    if (!readme.includes(`<${url}>`)) {
      problems.push(`README.md: <${url}> へのリンクが無い (astro.config.ts の site と BASE から組んだ URL)`);
    }
  }
}

// ─── 7. 「画面」の絵 ⇔ shots.json ⇔ いまの絵の元 ───────────────────────────────
// 絵は npm run docs:shots (docs-site/scripts/docs-shots.mjs) の生成物。CI では撮らない (代役のコンテナが
// 要る) ので、撮った物のほうを見る。予算があるのは、撮り直すたびに git に積もるから。幅の上限があるのは、
// 本文より広い絵が縮んで字が読めなくなるから (窓 1280 で 960px の絵が 0.66 になった)。古さの物差しと本文の
// 幅は、撮る道具と同じ物 (scripts/shots-source.mjs)。この赤は撮り直して消す —— shots.json の source を手で
// 写すと、絵が古いまま緑になる
const SHOTS_REL = "docs-site/src/assets/screens";
const SHOTS = resolve(ROOT, SHOTS_REL);
// 全部の枠は 2026-11-05 に 200 → 224 KB（CAPTURE-53 で検索の画面の絵 22.5 KB を足したとき。既存の絵はどれも docs の
// 番号の印の所まで切ってあり、詰めれば本文が指す所が消える。足した 1 枚ぶんだけ上げた）。2026-11-06 に 224 → 226 KB
// （状態の欄に「完走・1 枚取れず」が出て、クロールの画面の絵が 1.7 KB 増えたとき。理由は同じ）。2026-11-06 に
// 226 → 234 KB（CAPTURE-116 で新しいクロールの左の列に User-Agent の枠が、開いた行に 1 行が増えたとき。理由は同じ）。同じ日に
// 234 → 235 KB（User-Agent の欄の注記を替えて、新しいクロールの絵が 0.2 KB はみ出したとき。理由は同じ）。2026-11-07 に
// 235 → 260 KB（CAPTURE-174 で定期実行の画面の絵 23.6 KB を足し、クロールの行の印で 1 枚が少し増えたとき。理由は同じ）。
// 2026-11-11 に 1 枚の枠を 32 → 35 KB、全部の枠を 260 → 264 KB（CAPTURE-166 で開いた行の使ったシークレットに、WARC で隠すか
// 残すかの印と、残すシークレットの行が増え、開いた行の絵が 31.1 → 34.7 KB になったとき。印だけでも 32.0 KB で枠に届いた。
// 開いた行の絵は ④⑤ の印まで切ってあり、詰めれば本文が指す所が消える）
// 2026-11-12 に全部の枠を 264 → 268 KB（CAPTURE-186 の言い換えで、capture-ledger・登録済みのと字が伸びた 6 枚で
// 264.1 KB になったとき。利用者の判断）。
// 2026-11-12 に全部の枠を 268 → 298 KB（CAPTURE-167 でタブ「変化」の絵 33.6 KB を足し、タブと定期実行の絵が少し増えて
// 297.4 KB になったとき。計画で決めた上げ方。1 枚の枠は上げず、絵を開いた回だけに切って 35 KB に収めた）。
// 2026-11-12 に全部の枠を 298 → 306 KB（CAPTURE-102 で再生の link が 2 つになり、クロール・ページの表・変化・アーカイブ・
// 検索の絵が伸びて 304.8 KB になったとき。計画で決めた上げ方。1 枚の枠は上げていない）。
// 2026-11-12 に 1 枚の枠を 35 → 39 KB、全部の枠を 306 → 311 KB（CAPTURE-236 でタブ「変化」の絵が目次と 1 ページの 2 段に
// なり 34.9 → 38.6 KB になったとき。重さの大半は字で、右の余白を 840px で切っても縮まなかった。撮り方の直し（窓に収まる
// 絵は窓を縮めずに撮る）で start-read が 0.7 KB 伸び、全部で 310.0 KB。計画で決めた上げ方）。
// 2026-11-12 に全部の枠を 311 → 312 KB（CAPTURE-245 でクロールの表に「リンクなし」の行を足し、crawls が 22.8 → 24.3 KB、
// 全部で 311.3 KB になったとき。Chief of Staff が決めた上げ方。1 枚の枠は上げていない）。
// 2026-11-13 に全部の枠を 312 → 333 KB（CAPTURE-246 でリンクの構成の画面の絵 links を 1 枚足したとき。残りは 0.1 KB で、
// 数の内訳の帯と図だけ・幅 632 の絵でも約 20 KB。上げずに収める手は「絵を載せない」しか無く、利用者が上げると決めた。
// 1 枚の枠は上げていない）。
// 2026-11-13 に全部の枠を 333 → 359 KB（CAPTURE-270 で経緯の画面の絵 trace を 1 枚足したとき。trace は 21.6 KB。代役に
// 経緯の見本のクロールと WACZ を 1 つずつ足したので、crawls が +2.9 KB・archives が +0.4 KB・「経緯」の link で
// crawl-pages が +1.2 KB。全部で 358.1 KB。上げると決めたのは計画の既定で、1 枚の枠は上げていない）。
// 2026-11-13 に全部の枠を 359 → 361 KB（CAPTURE-270 で経緯の画面の要求を棒にしたとき。要求の並びに長さの列・棒・
// 並べ方と絞り込みの行が増えて trace が 21.6 → 23.9 KB、全部で 360.5 KB。利用者が上げると決めた。1 枚の枠は
// 上げていない）。
// 2026-11-14 に全部の枠を 361 → 366 KB（CAPTURE-378 でクロールを始める画面に乱数の欄を足し、start が
// 31.1 → 35.9 KB、全部で 365.6 KB。利用者が「増えた分を KB に切り上げて上げる」と決めた。1 枚の枠は上げていない）。
// 2026-11-22 に全部の枠を 366 → 403 KB（CAPTURE-462 で URL の履歴の画面の絵 history 36.5 KB を 1 枚足し、「履歴」の link が
// 入った archives が +0.2 KB・crawl-pages が +0.7 KB・search が +0.4 KB で、全部で 402.3 KB。Product Manager が
// 「増えた分だけ上げる・1 枚の枠は上げない」と決めた。history は差分の行まで入れると 50.0 KB なので、Claude の要約の
// 下で切って 1 枚の枠に収めた。changes は、再生の link の行に「履歴」を足すと 39.3 KB で 1 枚の枠を超えたので、
// 字を足さず見出しの URL を link にして 38.6 KB のまま）。
// 2026-11-22（同じ日・CAPTURE-462 の続き）: 枠はどちらも上げていない。差分の見出しに要約の重さを出し、2 本の差分の枠の
// 薄い字を変化の画面に揃えて濃くしたので、history が 36.5 → 34.3 KB、全部で 400.1 KB。変化の画面の側を薄くする向きに
// 揃えると、changes が 40.0〜40.8 KB で 1 枚の枠を超えた（その向きにするなら、1 枚の枠を上げる判断が要る）。
// 2026-11-28 に全部の枠を 403 → 406 KB（CAPTURE-450 でクロールの一覧の「始めた人」に名前・app client・申告の席の印を足し、
// 開いた行に「始めた人:」の 1 行を足したので、crawls が 23.0 → 26.2 KB・crawl-detail が 34.5 → 36.8 KB、全部で 405.7 KB。
// 前の 2 回と同じ「増えた分を KB に切り上げて上げる・1 枚の枠は上げない」に従った。2 枚とも 1 枚の枠の中）。
// 2026-12-11 に全部の枠を 406 → 408 KB（CAPTURE-525 で申告の印を「席 swe-seat-1（申告）」から「セッション
// capture-525-swe.1（申告）」にしたので、crawls が 24.6 → 25.8 KB、全部で 407.1 KB。同じ「増えた分を KB に切り上げて上げる・
// 1 枚の枠は上げない」に従った）。
// 2026-12-25 に全部の枠を 408 → 413 KB（CAPTURE-25 でアーカイブの画面に絞り込みの欄を足し、絵に欄の段を写したので、
// archives が 16.8 → 21.8 KB、全部で 412.8 KB。同じ「増えた分を KB に切り上げて上げる・1 枚の枠は上げない」に従った）。
// 2026-12-25 に全部の枠を 413 → 417 KB（CAPTURE-78 でクロールの詳しい所に合本の署名の 1 行を足し、その絵
// crawl-signature 3.3 KB を足したので、全部で 416.1 KB。同じ「増えた分を KB に切り上げて上げる・1 枚の枠は上げない」に従った）。
// 2026-12-25 に全部の枠を 417 → 418 KB（CAPTURE-33 でクロールの行の行き先に「1 つの WACZ ↓」を足したので、crawls が
// 横に伸びて 26.6 → 27.6 KB、全部で 417.0 KB。同じ「増えた分を KB に切り上げて上げる・1 枚の枠は上げない」に従った）。
// 2026-12-25 に全部の枠を 418 → 423 KB（t-pj3r で新しいクロールの Capture scripts の欄を「走る列・勧め・畳んだ組」にしたので、
// 左の列の絵 start が 37.8 → 40.3 KB で 1 枚の枠を超えた。1 枚の枠は上げず、start（起点・Capture scripts・クロールごとの値、
// 25.6 KB）と start-more（User-Agent から下、17.9 KB）の 2 枚に分けたので、全部で 422.6 KB。同じ「増えた分を KB に切り上げて
// 上げる・1 枚の枠は上げない」に従った）。
// 2026-12-26 に全部の枠を 423 → 443 KB（CAPTURE-475 で robots.txt の当たった行と読んだ結果の絵 crawl-robots 19.4 KB を
// 1 枚足したとき。開いた行の絵 crawl-detail は 1 枚の枠に余りが無いので大きくせず、別の絵にした。同じ「増えた分を KB に
// 切り上げて上げる・1 枚の枠は上げない」に従った）。
// 2026-12-26 に全部の枠を 443 → 451 KB（CAPTURE-475 の段 2 で、撮った時の robots.txt の全文の絵 crawl-robots-txt 6.1 KB を
// 足し、当たった行に「robots.txt を開く」が付いて crawl-robots が 19.4 → 21.2 KB になり、全部で 450.2 KB になったとき。同じ
// 「増えた分を KB に切り上げて上げる・1 枚の枠は上げない」に従った）。
// 2027-01-02 に全部の枠を 451 → 452 KB（CAPTURE-620 で、画面の字を version の意味の「バージョン」に替えて字が伸び、start-read・
// script-read・schedules の 3 枚が替わって、全部で 451.5 KB になったとき。同じ「増えた分を KB に切り上げて上げる・
// 1 枚の枠は上げない」に従った）。
// 上の「全部で …」と 1 枚ごとの KB は、どれもその回の値で、後の撮り直しで変わる（枠を上げない撮り直しは、ここに書かない）。
// 今の合計は、site:check が最後の行（「絵 N 枚で … KB」）に出す。
const BUDGET = { one: 39 * 1024, all: 452 * 1024 };
const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;
const manifest = JSON.parse(readFileSync(join(SHOTS, "shots.json"), "utf8"));
const isShot = (name) => Object.hasOwn(manifest.shots, name);

// docs は絵を画素の大きさのまま載せる (Astro の passthrough)。DPR 2 で撮ると、どの絵も倍の幅で載る
if (manifest.dpr !== 1) problems.push(`${SHOTS_REL}/shots.json: dpr ${String(manifest.dpr)} —— DPR 1 で撮る`);

// 置き場に在るのは shots.json と、そこに名の在る WebP だけ (撮らない絵・手で撮った絵を残さない)
for (const f of readdirSync(SHOTS)) {
  if (f !== "shots.json" && !(f.endsWith(".webp") && isShot(basename(f, ".webp"))))
    problems.push(`${SHOTS_REL}/${f}: shots.json に無い (撮る道具の生成物でない)`);
}
let shotBytes = 0;
for (const name of Object.keys(manifest.shots)) {
  const rel = `${SHOTS_REL}/${name}.webp`;
  if (!existsSync(join(SHOTS, `${name}.webp`))) {
    problems.push(`${rel} が無い (shots.json には在る)`);
    continue;
  }
  const webp = readFileSync(join(SHOTS, `${name}.webp`));
  shotBytes += webp.length;
  // lossless の WebP は RIFF・大きさ・WEBPVP8L で始まる (非可逆は VP8 、拡張の形は VP8X)
  if (webp.toString("latin1", 0, 4) !== "RIFF" || webp.toString("latin1", 8, 16) !== "WEBPVP8L") {
    problems.push(`${rel}: lossless の WebP でない (VP8L で始まらない)`);
  } else if (manifest.shots[name].wide !== true) {
    // 幅は絵そのものから読む (VP8L の頭: 署名 0x2f の後の 14 bit が幅 − 1)。shots.json の申告は使わない
    const width = (webp.readUInt32LE(21) & 0x3fff) + 1;
    if (width > COLUMN)
      problems.push(`${rel}: 幅 ${String(width)}px —— 本文の ${String(COLUMN)}px まで (縮めて載せる表は wide)`);
  }
  if (webp.length > BUDGET.one)
    problems.push(`${rel}: ${kb(webp.length)} —— 1 枚 ${kb(BUDGET.one)} まで`);
}
if (shotBytes > BUDGET.all)
  problems.push(`${SHOTS_REL}: 絵が全部で ${kb(shotBytes)} —— ${kb(BUDGET.all)} まで`);
if (shotsSource(ROOT) !== manifest.source) {
  problems.push(
    `${SHOTS_REL}/shots.json: 絵の元 (${SHOT_SOURCES.join("・")}) が、撮ったときと違う。npm run docs:shots で撮り直す`,
  );
}

// screens.md は ja・en とも、全部の絵を載せる。載せた絵の path の誤りは build が落とす (ImageNotFound。
// .md でも握り潰されない —— 段を 1 つ数え違えて確かめた)
for (const locale of ["", "ja/"]) {
  const file = join(DOCS, locale, "screens.md");
  if (!existsSync(file)) continue; // 1 で既に赤
  const shown = new Set(
    [...readFileSync(file, "utf8").matchAll(/assets\/screens\/([^/)\s]+)\.webp\)/g)].map((m) => m[1]),
  );
  for (const name of Object.keys(manifest.shots)) {
    if (!shown.has(name)) problems.push(`docs/${locale}screens.md: 絵 ${name} を載せていない`);
  }
}

// ─── 8. Archify の図 ⇔ 元 ⇔ 印 ─────────────────────────────────────────────
const FIGURES = resolve(ROOT, "docs-site/src/figures");
const FIGURES_REL = "docs-site/src/figures";
const DIST = resolve(ROOT, "docs-site/dist");
// 印の形は docs-site/src/plugins/hast-archify-figure.ts の FIGURE_MARK と同じ (行の前後の空白は許す)
const FIGURE_MARK = /^[ \t]*<figure data-archify="([a-z0-9-]+)"><\/figure>[ \t]*$/gm;
/** 元の file ({ name, text }) の hash。名の順に「名・改行・中身・改行」をつないだ物の sha256 (roster figure svg と同じ)。 */
const figureSourceHash = (files) => {
  const h = createHash("sha256");
  for (const f of [...files].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)))
    h.update(`${f.name}\n${f.text}\n`);
  return h.digest("hex");
};
// roster の docs-site/scripts/check-refs.mjs と同じ見本。作り方がずれたら、ここで止める
if (
  figureSourceHash([
    { name: "b.json", text: "B" },
    { name: "a.draft", text: "A" },
  ]) !== "8f61f519a14d8eb87c5a6c92d469f028a9851f3e0792d6e4a35bde0540fd9551"
)
  throw new Error("check-doc-refs の図の hash の作り方が roster figure svg の見本と合わない");
const archifyTag = existsSync(resolve(ROOT, ".archify-version"))
  ? readFileSync(resolve(ROOT, ".archify-version"), "utf8").trim().split("@")[0]
  : undefined;
const marked = new Set();
let figureCount = 0;
for (const [locale, f] of [...en.map((f) => ["", f]), ...ja.map((f) => ["ja/", f])]) {
  const rel = `docs/${locale}${f}`;
  const body = readFileSync(join(DOCS, locale, f), "utf8").replace(/```[\s\S]*?```/g, "");
  const marks = [...body.matchAll(FIGURE_MARK)];
  for (const m of marks) {
    const name = m[1];
    marked.add(name);
    figureCount++;
    const after = body.slice(m.index + m[0].length).trimStart();
    if (!/^<p class="sr-only">(図: |Figure: )/.test(after))
      problems.push(`${rel}: 図 ${name} の印のすぐ下に、読み上げの段落 (<p class="sr-only">図: …) が無い`);
    const svgRel = `${FIGURES_REL}/${name}.svg`;
    if (!existsSync(join(FIGURES, `${name}.svg`))) {
      problems.push(`${rel}: 図 ${name} の SVG が無い: ${svgRel}`);
      continue;
    }
    const svg = readFileSync(join(FIGURES, `${name}.svg`), "utf8");
    const src = /<!-- 元: ([^>]*?) sha256:([0-9a-f]{64}) -->/.exec(svg);
    const version = /<!-- 作図: Archify (\S+)（Apache-2\.0） -->/.exec(svg)?.[1];
    if (!src) {
      problems.push(`${svgRel}: 注に元の hash が無い (roster figure svg で描く)`);
      continue;
    }
    const names = src[1].split(" ");
    const missing = names.filter((n) => !existsSync(join(FIGURES, n)));
    if (missing.length > 0) problems.push(`${svgRel}: 元の file が無い: ${missing.join(" ")}`);
    else if (
      figureSourceHash(names.map((n) => ({ name: n, text: readFileSync(join(FIGURES, n), "utf8") }))) !== src[2]
    )
      problems.push(`${svgRel}: 元 (${names.join(" ")}) が SVG を描いた後に変わった (roster figure svg で描き直す)`);
    if (version !== archifyTag)
      problems.push(
        `${svgRel}: Archify のバージョン (${version ?? "無し"}) が .archify-version (${archifyTag ?? "無し"}) と違う (roster figure svg で描き直す)`,
      );
  }
  // build した後 (site:check) なら、埋めた図の数を印の数と比べる。plugin が黙って埋めなかった図を止める
  if (existsSync(DIST)) {
    const slug = f.replace(/\.md$/, "");
    const html = join(DIST, locale, slug === "index" ? "" : slug, "index.html");
    // ─── 9. 移行中の案内の帯 ─────────────────────────────────────────────
    const banner = existsSync(html)
      ? /<div class="sl-banner[^>]*>(.*?)<\/div>/s.exec(readFileSync(html, "utf8"))?.[1]
      : undefined;
    if (!banner?.includes('href="https://github.com/uraitakahito/capture-deck"') || banner.includes("移行中") !== (locale === "ja/"))
      problems.push(`${rel}: build したページに、capture-deck に移行中の案内の帯が無いか、言語が違う (docs-site/src/routeData.ts)`);
    const drawn = existsSync(html)
      ? (readFileSync(html, "utf8").match(/<svg [^>]*data-fig="archify"/g) ?? []).length
      : 0;
    if (drawn !== marks.length)
      problems.push(`${rel}: build したページの図が ${String(drawn)} 個で、印の ${String(marks.length)} 個と合わない`);
  }
}
if (existsSync(FIGURES)) {
  const files = readdirSync(FIGURES);
  const sourced = new Set();
  for (const f of files.filter((f) => f.endsWith(".svg"))) {
    if (!marked.has(f.replace(/\.svg$/, ""))) problems.push(`${FIGURES_REL}/${f}: どの原稿の印も指していない`);
    for (const n of /<!-- 元: ([^>]*?) sha256:/.exec(readFileSync(join(FIGURES, f), "utf8"))?.[1]?.split(" ") ?? [])
      sourced.add(n);
  }
  for (const f of files.filter((f) => !f.endsWith(".svg")))
    if (!sourced.has(f)) problems.push(`${FIGURES_REL}/${f}: どの SVG の元でもない (使わない元は消す)`);
}

// ─── 報告 ─────────────────────────────────────────────────────────────────
if (problems.length > 0) {
  console.error(`✗ docs と repo がずれている (${problems.length} 件):`);
  for (const p of problems) console.error(`  - ${p}`);
  console.error("\ndocs が指す物が無いか、表がコードと違う。docs を直すか、消した物を戻すこと。");
  process.exit(1);
}
console.log(
  `✓ docs と repo は揃っている (${en.length} ページ × 2 locale、エンドポイント ${OPS.length}、環境変数 ${names.size}、絵 ${Object.keys(manifest.shots).length} 枚で ${kb(shotBytes)}、図 ${String(figureCount)})`,
);
