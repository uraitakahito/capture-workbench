---
title: 開発
description: 依存の線、同梱した束、画面の文言と辞書、検査と試験が見るもの・見ないもの、サンドボックスで開く、docs を直す、画面の絵を撮り直す、リリース
---

## 依存の線

**capture-workbench（repo の根）は npm の依存を持ちません。**
在るのは node の http サーバ 1 本と、ブラウザで素のまま走る JS だけです。
framework は通さないので、workbench のためには install も lockfile も audit も要りません（[capture-scripts](https://github.com/uraitakahito/capture-scripts) と同じ判断）。
分割したくなるほど育ったら、そのとき入れます。
**例外は `public/vendor/` の束 2 つです。**
Capture scripts の色付け（`shiki.js`）と、辞書の文を画面の字にする library（`intl-messageformat.js`。[画面の文言](#画面の文言)）を、それぞれ 1 ファイルに束ねて commit した物で（[同梱した束](#同梱した束)）、workbench はそれを読むだけなので、install は今も要りません。

依存が在るのは 2 つで、どちらも npm の別 project にしてあります。
`docs-site/`（このサイトの原稿。Astro + Starlight と、画面の絵を撮る道具）と、`highlighter/`（`public/vendor/` の束を作る元）です。
lockfile も audit も Dependabot もそこに閉じ、root に `node_modules` を作りません。

| 打つもの | 何をするか |
| --- | --- |
| `npm run dev` | 画面（`public/`）を配り、`/api/*` を capture-ledger へ、`/wacz/*` を daemon へ中継する |
| `npm run check` | push の前に走らせる、workbench の検査の全部。中身と並びは `package.json` の `check`（CI の `ci.yml` が走らせるのも同じ） |
| `npm run site:check` | docs を build し、docs と repo のずれを見る（先に `npm ci --prefix docs-site`） |
| `npm run vendor` | `highlighter/` の lockfile から `public/vendor/`（束と、束ねた物の license の本文）を作り直す |
| `npm run vendor:check` | 作り直して、commit した物と 1 バイトでも違えば落ちる（CI の `vendor.yml` が走らせる） |

root の script は `pnpm run` で打っても同じです（[capture-ledger](https://github.com/uraitakahito/capture-ledger) の `dev:up` は、workbench を `pnpm run dev` で起こします）。
`check` に `site:check` は入れていません。
`check` が install なしで走ることも、workbench の性質の一部だからです。

## 同梱した束

Capture scripts の画面は、`public/vendor/shiki.js` で source に色を付けます。
[Shiki](https://shiki.style) を、TypeScript の文法と 2 つの配色（GitHub Light High Contrast と GitHub Dark Default）だけにして、esbuild で束ねた物です（何を入れるかは `highlighter/entry.mjs`）。
画面の字は、`public/vendor/intl-messageformat.js` が文にします。
[intl-messageformat](https://formatjs.github.io/docs/intl-messageformat/) と、それが使う parser を束ねた物です（`highlighter/entry-i18n.mjs`）。
どの束を何から作るかは、`highlighter/build.mjs` の `BUNDLES` の表に在ります。
束は詰めてあるので、差分を読んでレビューできません。
読むのは lockfile と `highlighter/build.mjs` にして、束がそこから作った物どおりかは `vendor.yml` に見させます。

- **`public/vendor/` を手で直さない。**
  書くのは `npm run vendor` です。Shiki か intl-messageformat のバージョンを上げたら走らせます。
- **`highlighter/` への Dependabot の PR は、`package.json` と lockfile しか変えない。**
  なので `vendor.yml` が赤になります。その枝で `npm run vendor` を走らせ、作り直した物を commit してから入れます。
- **束ねる物に、許していない license が混ざると、作り直しが止まる**（`highlighter/build.mjs`）。そのときは何も書きません。
  MIT は許します。ほかの license は、`BUNDLES` で名指した package の物だけです（いまは intl-messageformat の BSD-3-Clause）。
  束ねた物の license の本文は、束の隣に在ります（`public/vendor/shiki.LICENSES.txt`・`public/vendor/intl-messageformat.LICENSES.txt`）。
- **色は、画面の地に対して測る。**
  `test/highlight.test.mjs` が `public/app.css` の `--ground` を読み、capture scripts のファイルで使う色が明暗とも 4.5:1 以上かを見ます。地や配色を替えれば、測り直しになります。
- **`npm run check` は `innerHTML` の語を、`public/` の下の `.js` の全部で探す。** 束も含みます。
  `.html` のファイルと、ほかの API（`insertAdjacentHTML` など）は見ません。
- **色付けは worker で走る**（`public/highlight-worker.js`）。
  Shiki は最初の 1 本で文法を組むので、画面を描く thread で走らせると 100 ms を優に超えて止まります。
  色は描いてある行に、1 コマに数 ms ずつ塗ります。

## 画面の文言

画面の字は、描く所には書きません。
`public/*.js` と `public/index.html` には鍵だけを置き、文は言語ごとの辞書（`public/i18n/ja.json` と `public/i18n/en.json`）に置きます。
鍵を、いまの言語の文にするのは `public/i18n.js` です。

- **辞書は「鍵 → 文」の平らな JSON で、文は ICU MessageFormat で書く。**
  [wacz-validator](https://github.com/uraitakahito/wacz-validator) の辞書と同じ形です。
  値の埋め込みは `{name}`、英語の単数と複数は `{n, plural, one {{n} page} other {{n} pages}}`、要素が挟まる文は `<code>…</code>` のようなタグで書きます。
  字として書く波括弧は `'` で囲みます（`'{'chrome'}'`）。
  文にするのは、同梱した `public/vendor/intl-messageformat.js` です（[同梱した束](#同梱した束)）。
- **鍵は `<画面>.<まとまり>.<意味>`。**
  画面の名前はコードの名前（`crawls`・`start`・`schedules`・`changes`・`history`・`archives`・`search`・`scripts`・`exemptions`・`wacz`・`links`・`trace`・`check`）、いくつかの画面の一覧に出る「見た目」の絵は `looks`、どの画面にも出る物は `common`、workbench のサーバの誤りは `workbench.error.<句>` です（[失敗の形](/routes/#失敗の形)）。capture-ledger の断りの文は `ledger.error.<句>`・`ledger.hint.<鍵>`・`ledger.list.*` です（下に書きます）。
  **鍵は文字列をそのまま書き、組み立てません。**
  検査は、コードが名指す鍵と辞書を照らします。走らせたときに組み立てる鍵は、検査から見えません。
  値から字への対応は、鍵の表ではなく、字を返す関数で書きます（`public/start.js` の `actionText`）。
  データとして届いた句を `phraseText` で引く所のように、`t()` の外に鍵を書くときは `key("…")` で包みます（検査が、使っている鍵に数えます）。
  `ledger.` で始まる鍵だけは別です。`public/i18n.js` が capture-ledger の答えから組むので、コードは 1 つも名指しません。
- **JS は `t("鍵", { 値 })`。**
  要素が挟まる文は `tNodes("鍵", { code: (字) => 要素 })` が字と要素の並びを返すので、`append` に渡します。
  HTML を受ける API は、辞書の文にも使いません。
  **`public/index.html` には字を書きません。**
  中身は `data-i18n="鍵"`、属性は `data-i18n-placeholder`・`data-i18n-aria-label`・`data-i18n-title` で、ページを読み込んだときに入ります。
- **1 文に 1 鍵。**
  断片を並べて文を作りません。並べる順が、もう 1 つの言語では違うからです。
  複数形の枝の中では、`#` ではなく `{n}` と書きます。`#` は英語で桁を区切り（`1,234`）、日本語の文と字が変わります。
- **言語を決めるのは、ページを読み込んだときの 1 度だけ**（`public/i18n.js` の `chooseLang`）。
  順は、URL の `?lang=ja`・`?lang=en`（その回だけ）、画面の右上の切り替えで覚えた選び（`localStorage`）、ブラウザの言語の並びで最初に当たる日本語か英語、どれも無ければ英語です。
  描いた後に描き直すことはありません。切り替えは、選びを覚え、URL の `?lang=` を外してから（残すと、覚えた選びより勝つため）、ページを読み直します。
- **保存されるデータになる字は、文ではなく、決まった英語の句で送る。**
  定期実行の画面から走ったままの行を締めるときの理由は、クロールの `error` に残ります。
  出す所で `phraseText` が句を引きます（`crawls.reason.<句>`）。辞書に無い句（前に保存した字や、ほかのシステムが書いた字）は、届いたまま出します。
- **訳さない物。**
  保存された字と、ほかのシステムが書いてデータとして届く字です。`captured` のような状態、段の名前、ログの行、保存された失敗の理由（クロールの `error`・定期実行の回の理由・合本を書けなかった理由。上のとおり、引くのは workbench が自分で送った句だけです）が当たります。
  **クロールの `error` は、画面は訳しませんが、capture-ledger が訳して返すことがあります。**画面の頼みは、みな画面の言語を持ちます（`Accept-Language: ja` か `en`。`public/app.js` の `ask` が付け、server が運びます。[サーバの動き](/routes/#api--capture-ledger-へ素通し)）。言語を見る capture-ledger（v0.119.0 から）は、自分で書いた文（1 枚も撮れずに終わったクロールの文）を、その言語で返します。flow が報告した文・人が打った字と、言語を見ない capture-ledger の答えは、保存された字のまま届きます。
  capture-ledger は、言語の付かない頼みには英語で返すので、**頼みは `fetch` を直に呼ばず、`ask` を通します**（直に呼ぶと `npm run check` の `check:ask` が落ちます）。
  固有の名前（ReplayWeb.page ↗・run ↗・WACZ・User-Agent）、単位（`ms`・`KiB`）、Claude の要約も訳しません。要約は capture-ledger が日本語で書かせた物なので、英語の画面では、変化の画面がそう断ります。
  検証の報告も workbench は訳しません。daemon が、画面の頼んだ言語で書いて返します（[WACZ](/wacz/)）。
  capture-ledger が頼みを断るときの文は訳します（下の「capture-ledger の断りの文」）。
- **日時は言語で変え、機械向けの形は変えない。**
  `dateTime()` は、日本語なら今までと同じ `2026/1/5 4:00:00`、英語なら `Jan 5, 2026, 4:00:00 AM` と書きます。
  桁区切り（`1,234`）・`11-08 04:00`・`2026-11-13`・`1m 40s` は、どちらの言語でも同じです。
- **サーバの誤りは文ではなく、句と値で届く。**
  画面に出す文を決めるのは、`public/i18n.js` の `errorText()` の 1 か所です。読む順は、workbench のサーバの句（辞書の `workbench.error.<句>` で訳す）、capture-ledger の句（辞書に `ledger.error.<句>` が在れば訳す）、答えの `message`、届いたままの `error` です。
  Fastify の定型の答え（schema に合わない本文・capture-ledger が出していないエンドポイント）は、`error` が状態の名前（`Bad Request`）で、中身は `message` に在ります。なので、出るのは `message` です。状態の名前を `ledger.error.` の鍵にしないのは、このためです。
- **capture-ledger の断りの文は、辞書で訳す。**
  capture-ledger は、断るときに句を `error` に書きます。capture-ledger v0.102.0 からは、理由を `hints`（`{ key?, params?, text }` の並び）でも返します。今までの `hint`（文）も並べて返します。
  `ledger.error.<句>` は句の文です。値を埋めず、終わりに句点を付けません。呼び手が、capture-ledger の名指した物（id や名前）と理由を後ろに繋ぐからです。
  `ledger.hint.<鍵>` は理由 1 つの文で、`params` の値を埋めます（`hintText`・`hintsText`）。`ledger.list.*` は、値の並びと、いくつかの理由を繋ぐ区切りです。
  直し方の案を断った理由（`refusalHints`）も、同じ読み方です（`refusalTexts`）。
  訳せない物は、届いた字のまま出します。辞書に無い句と鍵（workbench より新しい capture-ledger）、鍵の無い理由（打つ命令の例・capture script の id の並び）、値の足りない理由、`hints` を返さない古い capture-ledger の `hint` です。
  **日本語の `ledger.hint.*` は、capture-ledger の文と同じ字にします。** だから日本語の画面は、capture-ledger が `hints` を返しても返さなくても、同じ字を出します。
- **capture-ledger が句や鍵を足したら、ここにも足す。**
  句は、両方の辞書に `ledger.error.<句>` で足します。
  鍵は、`sandbox/fake-ledger.mjs` の `HINT_KEYS`（capture-ledger の鍵の一覧の写し。鍵ごとに、埋める値の名前を持ちます）と、両方の辞書の `ledger.hint.<鍵>` に足します。日本語は capture-ledger の文と同じ字にし、`test/ledger-text.test.mjs` に、その鍵の capture-ledger の答えの見本も足します。
  この試験は、写しと辞書がどちらの向きにでも食い違うとき、文が埋める値の名前が写しと違うとき、見本から組んだ日本語が capture-ledger の文と違うときに赤になります。
  capture-ledger の句の一覧はどこにも無いので、辞書に足し忘れた句は検査に掛かりません。届いた英語の句のまま出ます。

この形は `npm run check:i18n` が守ります（`npm run check` の中で走ります）。赤になるのは次のときです。

1. 片方の辞書にしか無い鍵が在る
2. 鍵の埋め込みの名前が、言語の間で違う（`{n}` と `{m}`）。文として読めない文が在る
3. コードか `public/index.html` が名指す鍵が辞書に無い。辞書の鍵が、どこにも使われていない。`t()`・`tNodes()`・`key()` の最初の引数が文字列でない。
   `workbench.error.` の鍵は、`src/lib.mjs` の `ERROR_PHRASES` と両方向で照らします。
   `ledger.` の鍵は capture-ledger の答えから来るので、「使われているか」からは外します（`ledger.hint.*` は、`test/ledger-text.test.mjs` が capture-ledger の鍵の一覧の写しと照らします）
4. `public/*.js` か `public/index.html` の、コメントの外に日本語の字が在る（全角の句読点も）。1 行でも赤です

試験は、流す機械の言語の設定に関わらず、日本語で走ります。
`npm test` が `test/lang-ja.mjs` を先に読むからです。
英語の字の試験は、その中で `setLang("en")` を呼び、終わりに `"ja"` へ戻します。ブラウザでは、`setLang` を呼ぶ所はありません。

### 選んだ語

辞書の英語は、この docs が既に書いていた英語を元にしています。
docs が 1 つの物に 2 つの語を当てていた所は、辞書で 1 つにしました。

| 鍵・まとまり | 日本語 | 英語 | 添え書き |
| --- | --- | --- | --- |
| `common.tab.*` | クロール・新しいクロール・定期実行・変化・アーカイブ・検索・Capture scripts・robots.txt の例外 | Crawls・New crawl・Schedules・Changes・Archives・Search・Capture scripts・robots.txt exemptions | 見出しとボタンは、頭の 1 語だけ大文字 |
| `crawls.state.running` | 走行中 | Running | |
| `crawls.state.succeeded` | 成功・完走 | Succeeded · Completed | 成功で終わったクロールの頭。後ろに、下の `completed` などが入る |
| `crawls.state.completed` | 完走 | Completed | capture-ledger の `stopReason` が `completed`。finished は、終わった行の全部を指す |
| `crawls.state.maxDepth` | 打ち切り (深さ) | Cut (depth) | `crawls.state.maxPages` は Cut (pages) |
| `crawls.state.partly` | 一部成功・完走・2 枚取れず | Partial · Completed · 2 pages failed | 取れなかったページが在る成功。capture-ledger の欄が `pagesFailed` |
| `crawls.state.pageOnly` | このページだけ | This page only | |
| `archives.check.*` | 問題なし・失敗 1・警告 3・検証できず | No problems・1 failure・3 warnings・Could not validate | クロールは Failed、検証は failures |
| `start.tab.inline` | このクロール専用の script | Your script | inline は id（`inline-<名前>`）と API の話にだけ使う |
| `start.schedule.make` | 定期にする | Make a schedule | |
| `common.col.goto` | 行き先 | Open in | Links は「リンク」の列 |
| 段 | 段 | level（クロールの 1 巡）・step（取り込みと compile の区切り） | |
| 行 | 行 | row（表と規則）・line（source・ログ・差分） | |
| 回 | 回 | run（予定の 1 回）・times（数える回） | |
| 起点 | 起点 | seed | |
| 写し | 写し | snapshot | Copy はボタン「写す」 |
| `wacz.type.frameSnapshot` | 枠の写し | frame snapshot | 仕様の和訳は「フレームの写し」 |
| 例外 | 例外 | exemption | robots.txt の例外の行。capture-ledger の語（`robots-exemptions`） |
| `exemptions.state.*` | 効いている・期限切れ・取り消し済み | Active・Expired・Revoked | capture-ledger の `state` は `active`・`expired`・`revoked` |
| `exemptions.scope.*` | 起点だけ・辿ったリンクも | Seeds only・Followed links too | capture-ledger の `scope` は `seeds`・`links` |
| `exemptions.col.userAgent` | 名乗る User-Agent | User-Agent sent | 「名乗り」は、誰として見るかにだけ使うので、名詞にしない |
| `crawls.pages.robotsOverridden` | robots.txt を例外 #12 で外した | robots.txt lifted by exemption #12 | 外す ＝ lift。取り消す ＝ revoke |

## 試験が見るもの、見ないもの

試験（`test/`、`node --test`）が見るのは、外と話さない部分だけです。
経路の読み、引数の組み替え、署名が外に出ないこと、状態と数の描き方などです。
そういう部分は、試験から直接呼べるように `src/wacz.mjs` や `public/format.js` のようなファイルに切り出してあります。
`public/` のものは、ブラウザが読むのと同じファイルを試験も読むので、写しが腐りません。

**中継と、本物の IdP でのサインインは、CI では見ません。**
サインインの手順（`state`・PKCE・セッション）は偽の IdP で試します（`test/auth.test.mjs`）が、行って戻る道は capture-ledger と Floci が立っていないと確かめられないので、証拠は手で当てて PR に貼ります。

## サンドボックスで開く

capture-ledger のスタックを起こさずに、workbench を全部の状態で開く手です。
相手（capture-ledger の代役と、本物の検証の daemon）はコンテナで、workbench は host で動きます。

1. この repo の隣（`../wacz-validator`）に [wacz-validator](https://github.com/uraitakahito/wacz-validator) を置く。
   daemon の image は、その Dockerfile の daemon の段から建てます。
2. 起こして、開く。

   ```sh
   npm run sandbox       # 初回は daemon の image を建ててから起こす
   open http://127.0.0.1:7081/
   ```

3. 片付ける。
   workbench は Ctrl-C で止まり、コンテナは `npm run sandbox:down` で止まります。

ポート（待ち受けの番号）は `dev:up` が起こすものとずらしてあるので、並べて動かせます（ポートは `sandbox/sandbox.env`）。
workbench が読む設定は `sandbox/sandbox.env` だけで、あなたの `.env` は読みません。
コンテナの組み立ては、`docker-compose.yml` の頭に書いてあります。

何を見せるかは、台本（`sandbox/scenario.json`）と標本の WACZ（撮ったページをまとめたアーカイブ。`sandbox/samples/`）が決めます。
標本は、検証の結論が分かっている corpus から写した 5 本と、経緯の画面を見るための BrowserHive の取り込み（`trace-timeline.wacz` と、節目のスクリーンショットの見本の `with-screenshots.wacz`・`without-screenshots-*.wacz`）です。
出どころと、corpus の標本が受けるはずの結論は `sandbox/samples/SOURCE.md` に在ります。

| したいこと | すること |
| --- | --- |
| 見せるものを変える | 台本を書き換える。代役は要求のたびに読むので、起こし直さずに画面に出る |
| 登録済みの capture scripts が無いときを見る | 台本の `"emptyCatalog"` を `true` にする。Capture scripts の画面には受け皿の型だけが残る |
| Capture scripts を変える | 台本の `catalog` を書き換える。1 つのバージョンに 1 つで、id の現れる順が既定の実行順。`sandbox/catalog/` のファイル（capture scripts は capture-scripts v0.13.1 の、受け皿の型は v0.14.4 の写し。`egov-law-search` は `generated/` の物）を名指す。`sha256` と `bytes` は代役が capture-ledger と同じくファイルから数え、一覧は各 id に 1 行（有効なバージョンの中の最新、無ければ最新バージョンを `enabled: false` で）。autoscroll v2 は同じファイルで `options` だけが違うバージョン。autofetch は `enabled: false` —— カタログに `"default": false` と書いた capture scripts を capture-ledger が持つ姿で、名指したときだけ走る。`sites`（対象サイト）のあるバージョンはサイト用の capture scripts で、既定で走るのは起点のどれかが対象サイトのホストにあるときだけ。`egov-law-search`（対象サイト `laws.e-gov.go.jp`）も capture-scripts の写しで、本物の capture-ledger と同じバージョン。バージョンの `params` は宣言（capture-scripts の `catalog.json` の `params`）で、一覧と 1 つのバージョンのエンドポイント（HTTP の method と path の組）に出る —— `egov-law-search` は変数 `query` を宣言する。`hostTypes` は受け皿の型で、消すと型を取り込んでいない capture-ledger になる。写しは `check:terms` から外してある（別の repo の言葉で、直すと行番号が実物とずれる） |
| 別の WACZ を並べる | `SANDBOX_WACZ_DIR=<dir> npm run sandbox`（相対なら、この repo から。例: `../wacz-validator/samples`）。代役と daemon の両方に同じ置き場が入る |
| 一覧の外のクロールを開く | capture-ledger の一覧は新しい 50 本までで、台本はそれより少ないので、どの行も一覧に入る。一覧から外れたクロール（`/crawls/<id>` の URL なら開き、「一覧の外」の印が付く）を見るときは、代役を host で上限を小さくして起こし（例: `SANDBOX_CRAWLS_PAGE=5 SANDBOX_PORT=17071 SANDBOX_HOST=127.0.0.1 SANDBOX_SAMPLES=sandbox/samples node sandbox/fake-ledger.mjs`）、それに向けた workbench（`WORKBENCH_LEDGER_URL` と `WORKBENCH_OIDC_ISSUER` を 17071 に、`WORKBENCH_PORT` は別のポート）で `/crawls/5b0c0003-6a1e-4000-8000-000000000003` を開く。compose からは上限を渡せない（container-compose 1.2.0 は `environment` の値を展開しない） |
| wacz-validator の更新を daemon に入れる | `npm run sandbox:build`。`npm run sandbox` は、image が無いときにしか建てない |
| 新しいクロールの画面を試す | 新しいクロールの画面から始める。代役は受けた行を台本の `submit.runsSeconds` 秒だけ走らせてから完走にする。走っている間にもう 1 度押すと 409、読めない URL は 400。走らせるもの（capture scripts のチェックと、このクロール専用の script）も capture-ledger と同じ形で受け、知らない capture script の id・同じ id の重ね・名前の綴り・起点に合わないサイト用の capture scripts の名指し・既定が空（登録済みの capture scripts が無いか、全部が別のサイト用）は capture-ledger と同じ文で 400。capture-ledger の schema に無い鍵も capture-ledger と同じ文（`body must NOT have additional properties`）で 400。行を開くと走らせたものが出る。チェックの横の「読む」は右の列に開く（代役の autoscroll は v2 で設定つき、egov-law-search は起点に laws.e-gov.go.jp が無いと押せないが読める） |
| クロールごとの値を試す | 起点に `https://laws.e-gov.go.jp/` を書いて egov-law-search を選ぶと、必須の変数 `query` の欄が出る。書いた値は `variables` で送られ、行を開くと「渡した値」に出る。このクロール専用の script に `defineParams` を書いても欄が出る —— 代役は `POST /api/capture-scripts/check` に、source を正規表現で読んで答える（代役だけの近道で、本物は ts-compile-service が構文木を歩く。型を検査しないので、`diagnostics` は `BH0002` と `BH0004` だけ）。代役は capture-ledger と同じ順（v0.90.0 から）と文（v0.107.0 の字）で 400 を言う —— 必須の変数が無い（`missing variables`。ほかの値の誤りより先）・同じ名前を別の種類か別の形で宣言している、または WARC に残すか（`archive`）が食い違う（`conflicting params`）・シークレットの名前を変数で渡している（`secrets cannot be passed as variables`）・どの capture scripts も宣言していない変数（`unknown variables`）・宣言の形に合わない値（`invalid variables`。理由は `hint`）・宣言した必須のシークレットが Windmill に無い（`unknown secrets`。名前と path と `hint`）・在るが secret でない（`not a secret variable`）・隠すシークレットを送るのに、配備の形式が値を置き換えられない（`formats that cannot hide secrets`。名前と `hint`）。代役は `hint` に並べて、capture-ledger と同じ形の `hints` も返す（鍵は `sandbox/fake-ledger.mjs` の写し `HINT_KEYS`）ので、英語の画面ではこれらの理由が英語で出る。配備の形式の代わりは台本の `captureFormats`（既定は capture-ledger と同じ `["wacz"]`。`"webp"` などを足すと、この 400 を見られる）。このクロール専用の script の宣言の形は capture-ledger の schema と同じ文で、`inline.params` に書けるのはシークレットだけで、値を WARC に残すなら `"archive": "keep"`。変数を書くか、同じ名前が 2 度あれば `invalid params`。Windmill の代わりは台本の `windmillSecrets`（在る secret 変数の名前）と `windmillVariables`（在るが secret でない名前）。シークレットの宣言は、このクロール専用の script の `inline.params` を capture-ledger の API に直に送るときだけ試せる（画面には欄が無い）。台本のクロール `5b0c0007` は変数 `query` と、隠すシークレット `api_token`・残すシークレット `login`（`archive: "keep"`）を持ち、開いた行に「渡した値」と「使ったシークレット」（WARC で隠すか残すか）が出る。値は代役もどこにも書かない |
| User-Agent の箱を試す | 新しいクロールの画面で「Headless を外す型を入れる」を押すか、字を打つ。代役は字の形を capture-ledger と同じ文で断り、受けた字を開いた行に出す |
| 規則を試す | 新しいクロールの画面で「リンクを辿る」を選ぶ。代役は capture-ledger v0.62.0 と同じく規則を確かめる（同じ 3 つの 400 を同じ文で、`/api/crawl-rules/check` も同じ答え）し、`/api/crawls/:id/decisions` にも答える。台本のクロール `5b0c0007` は `rules`・`decisions`・`robots` を持ち、1 度も当たらない規則が 1 本ある。**`same-site` は近似**: 代役は Public Suffix List を持たず、ホスト名の最後の 2 ラベルをサイトとする。だから `example.co.jp` と `other.co.jp` を同じサイトと読む（capture-ledger は tldts で、そう読まない） |
| ページとログを見る | 台本のクロールに `pages` を書く（ページの行と、BrowserHive の答えの形の `log`。`counts` は省けば行から数える）。代役は capture-ledger の `/api/crawls/:id/pages`（`after` と `limit`。続きは本文の `next`）と `/api/crawls/:id/pages/:page/log` に答え、`failures` の要素に `page` を付ける。`after` が数字だけでない・`limit` が範囲の外なら 400。`log` の無いページは、ログを読めない理由を返す（台本の `logReason`。省けば taskId の無いページは `not-captured`、在れば `no-log`）。台本のクロール `5b0c0009` は、時間切れのページ（warn と error の行）・捨てた行と途中で切った行を持つページ・robots.txt で撮らなかったページを持つ。`pages` の無い行は一覧が空。「続きを読む」を見るなら、行に capture-ledger の 1 回分より多いページを書く（代役の 1 回分は capture-ledger と同じ既定で、`sandbox/fake-ledger.mjs` の `pageList` に在る） |
| 取り込みの経緯を見る | 台本のクロール `5b0c000b` を開き、ページの表の「経緯」を押す。ページ 1301 は標本の `trace-timeline.wacz` を指し、取り込みの欄（`capture`）・ログ・要求の行（`trace`）は、その WACZ を作った取り込み（BrowserHive v30.0.0）の本物の答え —— 帯と待ちはログと答えから、要求の棒は `trace` の行から出る（WACZ のレコードは読まない）。1302 は時間切れで WACZ が無く、止まった段と、終わらなかった要求の棒が出る。1303 は 1301 と同じ取り込みを `trace` の無い答えの形にした物で、要求の印は本物の daemon が読んだ WARC のレコードから出る（BrowserHive v30.0.0 より前の取り込みの読み方）。代役は capture-ledger の `/api/crawls/:id/pages/:page/trace` に、台本のページの `capture`・`log`・`trace`・`submittedAt`・`finishedAt` で答える。`capture` の無いページは、経緯を読めない理由を返す（台本の `traceReason`。省けば taskId の無いページは `not-captured`、在れば `no-manifest`）。`trace` は、台本のページが持てば書かれたまま、持たなければ null（capture-ledger v0.101.0 と同じ） |
| 節目のスクリーンショットと失敗の時点の絵を見る | 同じクロール `5b0c000b` のページ 1304〜1307 の「経緯」を押す。1304 は標本の `with-screenshots.wacz` を指し、絵が 2 枚出る（絵の位置は本物の daemon が読んだ WACZ の索引から、絵は WACZ の中のレコードから）。1305 と 1306 は絵を残さなかった取り込みで、理由（`withheld`・`secret`）が 1 行で出る（絵のために WACZ は読まない）。この 3 ページの絵の成り行き（`capture.screenshots`）・ログ・`trace` の行は、標本の WACZ の中に在るまま（BrowserHive v30.2.0 の取り込み）。1307 は文書が 503 を返した取り込みで、失敗の時点の絵が出る —— 代役は、経緯の答えの `capture.failureScreenshot` を真偽で返し（ページが `failureScreenshot` で絵のファイルを名指していれば true）、絵は capture-ledger の `/api/crawls/:id/pages/:page/trace/failure-screenshot` に `{ contentType, base64 }` で答える。**1307 の答えは本物の取り込みの物ではない**（BrowserHive の答えの形に組んだ物。絵の出どころは `sandbox/samples/SOURCE.md`）。ほかの理由（`disabled`・`task-budget`・`failed`）を見るなら、ページの `capture.screenshots` の `skipped` を書き換える |
| 撮った時の絵（「見た目」）を見る | アーカイブの画面を開く。代役の一覧は capture-ledger と同じく撮った時刻の新しい順で、頭に BrowserHive の見本 4 本（伏せた応答・シークレット・絵・記録なし）が並ぶ（台本の `archives` に、同じ WACZ を指すページの `capturedAt` と `screenshot` を書いてある）。ページの表では、クロール `5b0c0009` の 1201 に絵、1203 に「（伏せた応答）」、`5b0c000b` の 1301〜1306 に WACZ ごとの絵か箱が出る。行の `screenshot` は台本のアーカイブとページに書いた物（省けば null ＝ 記録なし）で、代役は capture-ledger の `GET /api/archives/:id/screenshots/:stage` に、台本の `stageScreenshots` が名指す WebP を capture-ledger と同じ見出しで返す（名指していなければ 404）。絵は `with-screenshots.wacz` の `after-load` のレコードの本文そのまま（`sandbox/screenshots/`。出どころは `sandbox/samples/SOURCE.md`）。ほかの箱を見るなら、`screenshot` を `{ "stage": "after-load", "skipped": "disabled" }` や `{ "stage": "after-load", "problem": "no-index-line" }` に書き換える |
| 走らせたものの在る行を見る | 台本のクロールに `scripts` を書く（そのクロール専用の物は `inline` つき）。同梱の台本には、このクロール専用の script で完走した行と、compile の段で落ちた行が在る。代役も capture-ledger と同じく、1 本の詳しい所には source を載せず、「欄に戻す」は名前で引くエンドポイント（`/api/crawls/:id/inline/:name`）から取る。クロール `5b0c0008` の autoscroll の `sha256` はわざと登録済みの v1 と違えてあり、バージョンの番号が使い回されたときに、クロールの「読む」が出す知らせを見られる |
| 検索を試す | 検索の画面で語を打つ（同梱の台本では「ランプ」で 2 件）。代役は台本の `searchPages`（アーカイブごとのページ一覧の行。`stage` の無い行が文書の行）から、capture-ledger と同じ決まりで答える —— 写しの行が在るアーカイブでは写しの行だけを引き、`hidden` のアーカイブは出さない。**代役は OpenSearch を持たない**: 題か本文に語を含む行を拾うだけで、点数も分かち書きも無い。`q` が無い・空・ほかの欄があれば、capture-ledger の schema と同じ文で 400 |
| クロールの合本を見る | 台本のクロール `5b0c0009` を開く。行の run ↗ の隣に ReplayWeb.page ↗・Web Capture ↗ が出て、ページの表では撮れたページの結末の後ろに ReplayWeb.page ↗・Web Capture ↗ が付く（行の `replayBundle` は r2、ページの `bundledRev` は 1 と 2）。時間切れのページと robots.txt で撮らなかったページには付かない。`5b0c0003` は r2 の次のバージョンを書けなかった行（ReplayWeb.page ↗・Web Capture ↗ は r2 を開き、開いた行が理由を言う）、`5b0c0002` は 1 度も書けなかった行（ReplayWeb.page ↗・Web Capture ↗ が出ず、開いた行が理由を言う）。台本の行に `replayBundle`（`rev`・`pages`・`builtAt`・`error`。失敗だけの行は `rev` を省く）を、ページに `capturedAt` と `bundledRev` を書く。鍵は代役が capture-ledger と同じ形（`org/<orgId>/crawls/<crawlId>/r<rev>/replay.json`）に組む。**代役は合本を書かない** —— ReplayWeb.page ↗・Web Capture ↗ の先には何も無い |
| 直し方を訊く | クロール `5b0c0008`（型の検査で落ちた行）を開く。代役は `/api/crawls/:id/diagnostics` に台本の行の `diagnosed`（capture-ledger の答えそのまま。無い行は型を通る答え）で、`POST /api/crawls/:id/inline/:name/fix` に `fixes`（このクロール専用の script の名前ごとの `{ status, body }`）で答える。**代役は Claude を呼ばない** —— `fixes` に無い名前は 404。`5b0c0008` は TS7006 の 1 件と、検査に通った直し（2〜3 行目。直したバージョンは TypeScript 6.0.3 の strict で通る）を持つ。ほかの答えを見るなら、`fixes` に 429 や 422 の `status` と capture-ledger の本文を書く |
| 定期実行 | タブ「定期実行」。回が失敗した予定（全部の画面に帯が出る）・順番待ちの予定・止めた予定が並ぶ。操作の結果は代役が起きている間だけ覚える。周回は無いので、「いま撮る」は頼みが立つだけ |
| 前回からの変化 | タブ「変化」。台本の `changes`（`runs` が一覧、`details` がクロールの id ごとの 1 本）を、capture-ledger と同じ形のまま返す。予定「毎時の確認」の直近の回の `change` から、その回を開ける。**代役は比べも要約もしない** |
| robots.txt の例外 | タブ「robots.txt の例外」。`sandbox/scenario.json` の `exemptions` から、capture-ledger の `GET /api/robots-exemptions`・`POST /api/robots-exemptions`・`POST /api/robots-exemptions/:id/revoke` と同じ形で答える（v0.116.0。一覧の `usedLast24h` は v0.117.0）。見本は、効いている行・期限の切れた行・取り消した行が 1 つずつ。見本の時刻は「何日前・何日後」で書いてあり、いつ開いても同じ状態で出る。登録は、欄の字を capture-ledger と同じ順に見て、同じ句と欄の名前で 400 を言う（理由を空にする・ホストに `https://` を付ける、など）。同じホストと path の型の効いている行が在れば 409、同じホストに別の User-Agent を書いても 409。**写していない確かめが 2 つ在る**: User-Agent の中のブラウザやほかのクローラの名前と、URL の中の製品の印の形（代役は通す）。登録した行と取り消しは、代役が起きている間だけ覚える。**403 は出ない**（代役は認可を真似ない）。クロール `5b0c0004` を開くと、ページの表に「robots.txt を例外 #1 で外した」（1402）と、理由 `robots-exemption-limit`（1403）・`robots`（1404）のページが在り、規則の判断に「robots.txt を例外で外して撮った物」と、robots.txt の行の「うち上限で止まった 1」が出る（ページの `robotsExemptionId` と、判断の `robotsOverridden`・`robots` の `limited`。v0.117.0 の形）。「撮れなかった N」を見るなら、台本のその行の `robotsOverridden` に `failed` を書く（見本は 0） |
| URL の履歴 | タブ「変化」の一覧の上の欄に `https://sandbox.test/pricing` を貼る。`sandbox/scenario.json` の `history` から、capture-ledger の `GET /api/history`・`GET /api/archives/:id/changes`・`POST /api/archives/:id/changes/summary` と同じ形で答える。見本の取り込みは、予定の回・手で始めたクロール・撮り方が替わる行・比べられない行を持つ。開いた時に選ばれる 2 本は要約つきの差分で、手で始めたクロールの行を「今」に選ぶと、要約なしの差分に「Claude に要約させる」が出る（押すと、`history` の `summaries` に書いた要約が返る）。**代役は比べも要約もしない** —— 差分を書いていない 2 本は、文字の digest が同じなら「同じ」、違えば「WACZ が保管庫に無い」と答える。置き場の WACZ の URL は、まだ検めていない 1 本だけの履歴を返す |

代役にできないこともあります。

- **認可を真似ない。**
  名乗りは何でも通るので、許可が無いときの画面はここでは出ません。
- **IdP のサインインを真似ない。**
  代役は IdP も務めます（`http://127.0.0.1:17070/sandbox-pool`。`sandbox/sandbox.env` が指す）。
  サインインは画面を出さずにすぐ戻し、トークンは署名の無い見本で、利用者は `sandbox`、組織は `acme` です。
- **ReplayWeb.page ↗・Web Capture ↗ と run ↗ の飛び先は、サンドボックスの外です。**
  開いても、代役の行（と合本）は向こうに在りません。
- 検証の報告のバージョンは `wacz-validator unknown` と出ます（image に `.git` を入れないため）。
- 画面の赤い文は、直し方に capture-ledger のコマンドを挙げます。
  サンドボックスでは、capture-ledger は代役、daemon は `sandbox-validator` のコンテナと読み替えてください。
- 代役の答えの形は、capture-ledger のコードから写したものです。
  capture-ledger が欄を変えても、代役はついてきません（写した欄の集合は `test/sandbox.test.mjs` が固定しています）。
  本物との突き合わせは、`dev:up` のスタックでします。

headless Chrome の `--dump-dom` で読もうとすると、終わりません。
workbench が一覧を引き続けるからです（止めたときには DOM は出ています）。
自動で押すなら puppeteer のような、ページを操作する道具を使います。

## docs を直す

```sh
npm ci --prefix docs-site   # 1 度だけ
npm run site:dev            # その場で見る
npm run site:check          # push の前に
```

- **`astro build` は守りにならない。**
  `.md` のページは、描画の中で何が落ちても Starlight が握り潰して終了コード 0 になります。
  だから `site:check` は build と `scripts/check-doc-refs.mjs` を一緒に走らせ、CI（`site.yml`）も同じものを走らせます。
  何を見ているかは、そのファイルの冒頭に書いてあります。
- **build したものは、preview で見る。**
  `npm run site:build && npm run site:preview` です。
  preview は裏に回って `http://localhost:4321/capture-workbench/` で配り続けるので、見終えたら `cd docs-site && npx astro preview stop` で止めます。
- **トップの「構成」の図と「WACZ の検証と中身」の図は、[Archify](https://github.com/tt-a1i/archify) で描いた SVG。**
  元は `docs-site/src/figures/` の下書き（日本語は `architecture.draft`、英語は `architecture-en.draft`）と、そこから作った JSON（`architecture.json`・`architecture-en.json`）です。
  CI は Archify を取りに行かず、commit した SVG（`architecture.svg`・`architecture-en.svg`）を `docs-site/src/plugins/hast-archify-figure.ts` がページに埋めるだけです。
  原稿には 1 行の印 `<figure data-archify="architecture"></figure>` を書き、すぐ下に読み上げの段落 `<p class="sr-only">図: …</p>` を書きます（SVG の読み上げは題だけなので、中身は段落で言います）。
  描き直すのは [roster](https://github.com/uraitakahito/roster) の CLI で、下書きの書き方は roster の [figures.md](https://github.com/uraitakahito/roster/blob/main/skill-sets/core/.claude/skills/_shared/figures.md) の「6. Archify で描く」にあります。
  `roster figure setup`（初めの 1 度）→ `roster figure draft docs-site/src/figures/architecture.draft`（隣に JSON を作る）→ `roster figure svg docs-site/src/figures/architecture.draft --out docs-site/src/figures/architecture.svg` の順に打ち、元と SVG を一緒に commit します。
  英語の図も、`architecture-en` で同じ順に打ちます。
  「構成」の図は、JSON の位置を手で直していません（直したら `roster figure draft` がそれを消すので、直した `roster figure nudge` の行をここに書き足します）。
  「WACZ の検証と中身」の図（`wacz-ledger-first`・`wacz-ledger-first-en`）は、Archify の sequence（呼ぶ順の図）で、下書きは無く、元は JSON（`wacz-ledger-first.sequence.json`・`wacz-ledger-first-en.sequence.json`）だけです。
  矢印の高さ（`y`）と枠（`segments`）は JSON に手で書いてあります。
  JSON を直したら `roster figure svg docs-site/src/figures/wacz-ledger-first.sequence.json --out docs-site/src/figures/wacz-ledger-first.svg` で描き直します（英語の図も `wacz-ledger-first-en` で同じ）。
  Archify のバージョンは repo の根の `.archify-version` で、roster の物と同じにします。
  元を直して描き直し忘れた図・バージョンの違う図は、`scripts/check-doc-refs.mjs` が止めます。
- **en と ja は同じ PR で直す。**
  対の検査が比べるのはファイル名だけで、中身は見ません。
  逐語訳でなくてよく、同じ事実をそれぞれの言葉で書きます。
- **本文のリンクは `[x](/page/)` と書く。**
  base（`/capture-workbench`）と `/ja` は `docs-site/src/plugins/hast-rebase-links.ts` が付けます。
  frontmatter の中のリンクだけはそこを通らないので、`/capture-workbench/…` と書きます。
- **日本語は、句読点の後で改行する。**
  文の途中で改行すると、表示で字の間に空白が出ます。
- **「名乗り」は、誰として見るかにだけ使う。**
  IdP が返す物はアクセストークンと書きます（英語版は access token）。
  2 つを混ぜた形は、`npm run check` の中の `scripts/check-terms.mjs` が見張ります。

## API リファレンスの更新

[API リファレンス](/api-reference/) は `model/` にある workbench 固有の操作と、capture-ledger に中継する操作をまとめたものです。
ledger の API は capture-ledger で変更します。リリースを取り込むときは
`npm run openapi:sync -- v0.128.0` のタグを対象のバージョンに替えて実行し、
`upstream/capture-ledger/source.json` のコミットと SHA-256、`src/lib.mjs` の POST の許可範囲を確認します。
固有の操作は Smithy ファイルを編集し、リポジトリのルートで次を実行します。初回は CLI と依存ファイルをダウンロードします。

```sh
npm run smithy:format
npm run smithy
npm run openapi:merge
npm run docs:routes
npm run smithy:check
npm run openapi:check
npm ci --prefix docs-site
npm run site:check
npm run site:api
```

Chrome の場所は `PUPPETEER_EXECUTABLE_PATH` で指定できます。
`generated/` の JSON と日英のルート表の差分を確認し、定義と一緒にコミットします。
WACZ の表は最初の列を生成します。daemon の列と説明は日英とも手で更新します。

## 画面の絵を撮り直す

[画面](/screens/)のページの絵は、`npm run docs:shots`（`docs-site/scripts/docs-shots.mjs`）が[サンドボックス](#サンドボックスで開く)を相手に撮った物です。
手で撮った絵は置きません。
CI では撮りません（代役のコンテナが要るので）。
撮るのは手元で、CI は撮った物を見張ります。

```sh
npm ci --prefix docs-site            # 1 度だけ（撮る道具は docs-site の依存）
npm run sandbox                      # 別の端末で。7081 が答えるまで待つ
npm run docs:shots                   # 全部。画素が前と同じ絵は書かない
npm run docs:shots -- start crawls   # 名指した絵だけ
```

- **workbench を変えたら、撮り直してから PR にする。**
  workbench（`public/`。束ねた色付けの `public/vendor/` も）、代役（`sandbox/`）、撮る道具のどれかを変えると、`site:check` が「絵の元が、撮ったときと違う」で落ちます。
  全部を撮り直すと、`shots.json` の控え（`source`）が今の中身の sha256 になり、絵は画素が変わった物だけが書かれます。
  見た目の変わらない直しなら、変わるのは控えだけです。
  控えを手で写して緑にしないこと —— 絵が古いまま残ります。
- **名指して撮っても、控えは変わらない。**
  控えを今に合わせるのは、全部を撮ったときだけです。
- **絵は lossless の WebP で、1 枚ごとと全部の合計に予算があります**（`scripts/check-doc-refs.mjs` の `BUDGET`）。
  撮り直すたびに git に積もるからです。
  超えると `site:check` が落ちます。
  そのときは `docs-shots.mjs` の `SHOTS` で、写す箱を小さくするか、高さの上限（`maxHeight`）を下げます。
- **読ませる絵は、本文の幅に収める。**
  docs は絵を画素の大きさのまま載せ、本文より広い絵は縮みます（窓 1280 で 960px の絵が 0.66 になり、字が読めませんでした）。
  そこで、絵は全部同じ窓（`docs-shots.mjs` の `WINDOW`）で、DPR（devicePixelRatio）1 で撮り、本文の幅（`scripts/shots-source.mjs` の `COLUMN`。窓 1280 の本文の幅）以内に切ります。
  超えてよいのは、本文に縮めて載せる表（`SHOTS` の `wide: true`）だけです。
  `site:check` は絵そのものの幅を読み、超えた絵で落ちます。
- **撮る道具は、撮れない絵を撮らずに止まる。**
  撮る前に 3 つを見ます。幅（wide でない絵は `COLUMN` 以内）、切り口（見えている字が、切る矩形の端をまたがない）、番号の丸（切る矩形の中にあり、字に重ならない）。
  workbench が自分で隠した字（読む所の長い行や省略）は、切れたと数えません。
  止まったら、`SHOTS` の切り方（`maxWidth`・`maxHeight`・`snap`）か丸の置き場を直すか、代役の台本（`sandbox/scenario.json`）の字を短くします。
  欄から字がはみ出しているなら、workbench の不具合です。
- **Chrome のバージョンは決めてある**（`docs-shots.mjs` の `CHROME_BUILD`）。
  無ければ、道具が最初に `~/.cache/puppeteer` へ入れます。
  字の形は OS のフォントでも変わるので、撮るのは macOS です。
- **絵を足すときは、`SHOTS` に 1 つ足して撮り、ja・en の両方の screens.md に載せる。**
  置き場に在るのに `shots.json` に無い物と、`shots.json` に在るのにどちらかの screens.md が載せていない物は、`site:check` が落とします。
  番号の丸は絵の中に置き、字は数字だけにして、絵ごとに 1 から振ります。
  ja・en で同じ絵を使い、何を指すかは各言語の本文に書きます。

## リリースと公開

1. 変更は枝で作り、main へ PR を出してマージする。squash でも merge commit でもよい（repo はどちらも許す）。
2. リリースするときは、題が `release: vX.Y.Z — 要約` の PR で `package.json` の `version` を `X.Y.Z` に上げ
   （2 つが食い違うと `.github/workflows/release-version.yml` が赤にする）、マージで main に入った commit（squash ならその
   commit、merge commit ならその merge commit）に、手で注釈タグを打つ（名は `vX.Y.Z`、注釈は `vX.Y.Z — 要約`。`git tag -a vX.Y.Z -m "vX.Y.Z — 要約" <merge の commit>`）。
3. タグの push で、`docs.yml` が docs を GitHub Pages に公開する。

main にマージしただけでは、Pages は変わりません。
公開する docs を、出したバージョンの docs にするためです（github-pages の環境も、`v*` のタグからの配備だけを許します）。
公開し直すときは、タグを指して `gh workflow run docs.yml --ref vX.Y.Z` です。
落ちた回の re-run は使いません（同じ回に 2 つ目の `github-pages` の artifact を上げるので、deploy が 2 つを見てまた落ちます）。

docs-site の依存は、Dependabot が週に 1 度、1 本の PR にまとめて上げます。
既知の脆弱性は、`audit.yml` が毎日 lockfile を見ます。
