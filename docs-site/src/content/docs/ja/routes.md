---
title: サーバの動き
description: workbench のサーバが要求を渡す先、認証、capture-ledger へ中継するリクエストの条件、ヘッダ、WACZ の操作とエラー。
---

このページは、サーバが要求をどこへ渡し、何を通し、何を断るかを、理由と一緒に説明します。
操作ごとのパラメータと応答は、API の定義から生成した [API リファレンス](/api-reference/) に在ります。

サーバは稼働確認とサインイン、サインアウトを処理し、WACZ の操作を daemon に、`/api/` のリクエストを capture-ledger に中継します。
画面の処理はブラウザ側の `public/` にあります。

| 届く要求 | 答えるもの |
| --- | --- |
| [`GET /healthz`](/api-reference/#operation/GetWorkbenchHealth) | サーバ自身（生存と、workbench が要る設定） |
| [`GET /login`](/api-reference/#operation/Login)・[`GET /callback`](/api-reference/#operation/LoginCallback)・[`GET /logout`](/api-reference/#operation/Logout) | サーバ自身（IdP でのサインインと、サインアウト） |
| `/api/*` への `GET` | capture-ledger へ[素通し](#api--capture-ledger-へ素通し) |
| `/api/*` への `POST` | capture-ledger へ。中継するのは決まった操作だけ（[条件](#post-を中継する条件)） |
| `/wacz/:id/…` | capture-ledger に署名をもらい、daemon へ |
| 画面の path への `GET`（`/crawls`・`/crawls/<id>`・`/trace/…`・`/archive/…` など。頭の語は `public/paths.js` の `SCREENS`） | `public/index.html`。画面が path から開く（サインインの設定が在ってセッションが無ければ、`/login?back=<path>` へ回す） |
| それ以外 | `public/` のファイル |

エンドポイント（`POST /api/crawls` のような、HTTP の method と path の組）の振り分けは `src/server.mjs` に、`/wacz/` のエンドポイントの読みと組み替えは `src/wacz.mjs` に在ります。

どのエンドポイントも、要求の `Host` が `127.0.0.1:<ポート>` か `localhost:<ポート>` でなければ 403 で断ります。
よそのドメインの名前を 127.0.0.1 に向け直す手（DNS rebinding）で、別のサイトのページが workbench を自分のオリジンとして読むのを止めるためです。

## /healthz

生存と、workbench が要る設定を返します。

[応答の各項目](/api-reference/#operation/GetWorkbenchHealth)を参照してください。

workbench は開いたときにこれを読み、誰としてサインインしているかと、深いリンクの行き先を知ります。
`signedIn` は、アクセストークンの `username` と `cognito:groups` を、署名を確かめずに読んだ物です（確かめるのは capture-ledger）。
セッションが無ければ `null` です。
`writeLimit` は書き込みのエンドポイントが受ける本文の上限（バイト）で、新しいクロールの画面はこれを超える本文を送る前に止めます。
`/api/` の下には置きません。
あちらは capture-ledger へ素通しする場所で、こちらの答えを混ぜると、どちらが答えたのかが読めなくなります。

## /login・/callback・/logout —— サインイン

人は IdP（Identity Provider。手元は capture-ledger の compose のサービス `idp` の [Floci](https://github.com/floci-io/floci)）でサインインします。
流れは authorization code と PKCE（Proof Key for Code Exchange）です。
コードは `src/auth.mjs` に在ります。

- `GET /login` は、IdP の discovery（`<WORKBENCH_OIDC_ISSUER>/.well-known/openid-configuration`）を 1 度だけ読み、新しい `state` と PKCE の verifier を覚えて、IdP のサインインの画面へ回します。
  `?back=<path>` が在れば、サインインの後に戻す画面も `state` と一緒に覚えます（`/crawls/<id>` のような画面の path で 2,000 字までの物だけ。ほかは `/` に戻す）。
  `WORKBENCH_OIDC_ISSUER` と `WORKBENCH_OIDC_CLIENT_ID` が無ければ、その 2 つを名指す 503 を返します。
- `GET /callback` は、IdP が戻す先です。
  **`state` を照らし、1 つの `state` は 1 度だけ通す。**
  よそのページが作った戻り・時間が掛かりすぎた戻り・2 度目は 400 です。
  code を IdP の token endpoint でトークンに替え、メモリのセッションに持ち（dev で `WORKBENCH_SESSION_FILE` があれば file にも書き）、cookie `workbench_session`（HttpOnly・SameSite=Lax）を付けて、覚えた画面（無ければ `/`）へ回します。
- `GET /logout` は、セッションと cookie を消して、**IdP の logout のエンドポイント**（`…/logout?client_id=…&logout_uri=http://127.0.0.1:<WORKBENCH_PORT>/login`）へ回します。
  IdP は自分のサインイン（ブラウザの cookie）を消して `/login` へ戻すので、サインインのフォームに着きます —— 別の利用者でサインインし直せます。
  workbench のセッションだけを消すと、IdP のサインインが残り、フォームを出さずに同じ利用者で戻ってきます。
  IdP の logout のエンドポイントは discovery に載っていないので、authorize のエンドポイント（`…/oauth2/authorize`）から作ります（Cognito の形）。
  サインインの設定が無い・discovery に届かない・その形でないときは、前のとおり `/` へ回し、訳を標準エラーに書きます。
  IdP から出ても、出ているトークンは取り消されません（期限まで有効。workbench はメモリから捨て（file にあれば、その行も消し）、ブラウザには渡していません）。
- セッションが無いとき（サインインの設定が在るとき）、画面の path は `/login?back=<その path>` へ回します。
  `/` は、古い `/#…` のアドレスを path に替えて `/login?back=…` へ回す小さなページを返します（server は `#` の後ろを見られない）。

戻り先は `http://127.0.0.1:<WORKBENCH_PORT>/callback`、サインアウトの後の戻り先は `http://127.0.0.1:<WORKBENCH_PORT>/login` で、どちらも IdP の app client に登録した物と一字一句同じでなければなりません（query を足しても断られます）。
手元の Floci には capture-ledger の `pnpm run idp:bootstrap` が登録します（`dev:up` が毎回打つ）。
**Amazon Cognito を IdP にするときは、app client の「許可するサインアウト URL」に `http://127.0.0.1:<WORKBENCH_PORT>/login` を登録します。**
登録が無いと、「サインアウト」が IdP の `logout_uri is not registered for this client`（400）で止まります —— 手元で出たら、capture-ledger で `pnpm run idp:bootstrap` を打ち直します（プールは作り直されず、サインインもそのまま）。
IdP から戻る道は GET のリダイレクトなので、これらは GET で、書き込みのエンドポイントの門（`Origin`・JSON）は掛けません。
代わりに `state` と PKCE が、よそのページが作った戻りを断ります。
**`/logout` は守っていません。** GET のリンクのままなので、よそのページがブラウザを `/logout` へ飛ばすと、サインアウトさせられます（害は、サインインのし直しだけ。読める物・書ける物は増えません）。

## /api/* —— capture-ledger へ素通し

capture-ledger は CORS（Cross-Origin Resource Sharing。別のオリジンのページからの要求を許す仕組み）の答えを返しません（`OPTIONS /api/archives` は 404）。
ブラウザから直に叩く道が塞がっているので、同一オリジンにするために通します。

- path と query はそのままで、capture-ledger へは GET で通します。
  GET 以外は 405 です（書き込みのエンドポイントは、[下の条件](#post-を中継する条件)で中継する `POST` だけ）。
- **行き先の形が合わなければ、capture-ledger へ送らずに 400 で断ります**（CAPTURE-610。`src/lib.mjs` の `isReadTarget`）。
  path（`?` より前）は、`/api/` の後に、英数字と `-`・`_`・`.`・`~` だけの区切りが続く形だけを通します。空の区切り（`//`・末尾の `/`）・`.`・`..`・`%` を持つ形は通しません。
  query は印字できる ASCII だけ（`#` と `\` は通さない）で、全体で 8 KiB までです。
  fetch は URL の `..` を畳む（`%2e` も `.` と読み、`\` を `/` と読む）ので、絞らないと `/api/crawls/../../healthz` が、トークンを付けたまま capture-ledger の `/healthz` へ届きます。
  形は capture-deck の中継（`is_read_target`）と同じです。
  画面が組む形でも当たることがあります: 住所から取った id が ASCII の外（`/capture-scripts/%E6%97%A5…`）なら、画面はそれを `%` にして引くので 400 になり、画面は「読み取りの行き先の形が違う」と出します。新しいクロールの画面の規則の確かめ（起点と規則をみな query に載せる）は、8 KiB を超えると送らず、表の下に長さと上限を赤で出します（CAPTURE-611。上限は画面と server が `public/paths.js` の `MAX_READ_TARGET` を読む）。
- **頼みの言語は運びます。ブラウザのほかの見出しは運びません。**
  頼みの `Accept-Language` が、ちょうど `ja` か `en`（ページが付ける、画面の言語）のときだけ、capture-ledger へ運びます。
  言語を見るバージョンの capture-ledger（v0.119.0 から）は、自分で書く文（1 枚も撮れなかったクロールの `error`）を、その言語で返します。その前のバージョンは見出しを読まず、保存された字を返します。
  ブラウザが自分で付ける値（`ja,en-US;q=0.9`）は運びません。ブラウザの設定で、画面の言語ではないためです。
  言語を見るバージョンの capture-ledger は、言語の付かない頼みには英語で返します。下の `POST` のエンドポイントも、同じく運びます。
- そのセッションのアクセストークンを `Authorization: Bearer` で付けます。
  セッションが無ければ 401 `{"error":"not signed in","params":{},"login":"/login"}` を返し、ページは `/login` へ移ります。
- **capture-ledger から 401 を受けたら、refresh token で取得し直して 1 度だけやり直す。**
  寿命は数えません。
  IdP のプールを作り直すと鍵ごと変わるので、「まだ有効なはず」の時計は当てになりません。
  401 は、期限切れも鍵替わりも同じ形で言います。
  refresh token でも取れなければセッションを消し、401（`sign-in expired`。画面の字は「サインインが切れました」）でサインインし直してもらいます。
- capture-ledger の答えは、状態と `content-type` と本文をそのまま返します。
  本文は字として読んで返します。
- **例外は 2 つ: 節目のスクリーンショットの [`GET /api/archives/:id/screenshots/:stage`](/api-reference/#operation/GetScreenshot) と、クロールの合本を 1 つの WACZ に包んで落とす [`GET /api/crawls/:id/replay-bundle/wacz`](/api-reference/#operation/GetReplayBundleWacz)（バージョンの `rev` のほかに query の無い形）。**
  1 つの WACZ の答えは数 GB になりうるので、流したまま通し、capture-ledger が途中で切れたら、中継の答えも閉じずに壊します（受け手は `content-length` より短い物を、完成した file にしません）。HEAD も通します。
  スクリーンショットの答えは WebP のバイト列なので、字として読まず、状態と見出し（下の[通すヘッダ](#通すヘッダ)の allowlist）と本文のバイト列をそのまま流します。
  字として読むと、UTF-8 として読めないバイトが置き換わり、絵が壊れます。
  形は `src/lib.mjs` の `isScreenshotRoute` に在ります。id は 36 字の 16 進の数字とハイフン、時点は `after-load` と `after-capture-scripts` だけ（capture-ledger v0.120.0 から。古い取り込みの時点も、capture-ledger はこの名で答えます）で、query も末尾の足しも `%` も通しません（通らない形は、行き先の形が合えば、ほかと同じく字として素通しします）。
  アーカイブの一覧とページの表の「見た目」（[画面](/screens/)）が `<img>` で引きます。

読み取り先は画面（`public/app.js`）が決めます。サーバは GET の中継先を一覧で制限しません（絞るのは、上の行き先の形だけ）。

## POST を中継する条件

- 中継する POST は、[API リファレンス](/api-reference/) に載る `/api/` の POST だけです。`src/lib.mjs` の `isWriteRoute` が URL 全体を照合します。末尾の追加、クエリ、パーセント符号化、ドットを含むパスは通しません。ほかの POST は 405 です。
- `Origin` は workbench と同じオリジン、本文は JSON で 1 MiB までです。引数のない操作には `{}` を送ります。このクロール専用の script の宣言を訊く [`POST /api/capture-scripts/check`](/api-reference/#operation/CheckScript) は何も書きませんが、ソースを本文で送るため同じ条件です。
- クロールと予定の ID は小文字の十六進数字とハイフン、capture script の名前は英小文字・数字・ハイフンに限ります。差分の要約は小文字の UUID、例外の取り消しは先頭が 0 でない 1〜18 桁の数字を受け付けます。
- セッションのアクセストークン、401 の再試行、言語の扱いは GET と同じです。本文をそのまま渡し、内容の検査は capture-ledger が行います。
- `POST /api/crawls` だけは `Idempotency-Key` も転送します。画面は通信失敗や 5xx の後に同じ本文で再送するとき、同じ鍵を使います。本文の変更後や 202・4xx の後は新しい鍵を作ります。

## /wacz/:id/… —— WACZ の中身を読む

WACZ（撮ったページを 1 つの ZIP にまとめたアーカイブ）を検証し、中を読むエンドポイントです。
中の WARC（撮った要求と応答を順に記録するファイル）や索引は、窓に分けて読みます。

| workbench が呼ぶ | daemon へ | 返すもの |
| --- | --- | --- |
| [`POST /wacz/:id/validate?locale=&profile=`](/api-reference/#operation/ValidateWacz) | `POST /validate` | 検証の報告（画面の言語で。profile は `spec` か `browserhive`。送らなければ daemon の既定の `spec`） |
| [`GET /wacz/:id/lines?path=&from=&count=`](/api-reference/#operation/ListWaczLines) | `POST /lines` | 行の窓 |
| [`GET /wacz/:id/line?path=&n=`](/api-reference/#operation/GetWaczLine) | `POST /line` | 1 行を丸ごとと、割った fields |
| [`GET /wacz/:id/records?path=&from=&count=`](/api-reference/#operation/ListWaczRecords) | `POST /records` | WARC を頭から歩いたレコードの一覧 |
| [`GET /wacz/:id/record?path=&offset=&length=`](/api-reference/#operation/GetWaczRecord) | `POST /record` | 1 レコード（WARC の見出し・HTTP・本文） |
| [`GET /wacz/:id/record/body?path=&offset=&length=`](/api-reference/#operation/GetWaczRecordBody) | `POST /record/body` | 画像の実体。raster だけで、`nosniff` と `sandbox` つき。他は 415 |

この表は、`src/wacz.mjs` の `OPS` と突き合わされます（`npm run site:check`）。
エンドポイントを足すときは、`OPS` と `paramsFor` とこの表の 3 か所を直します。

- **どのエンドポイントも同じ 2 段。**
  capture-ledger の `POST /api/archives/:id/url` で署名をもらい、その URL を daemon に渡します（順番の意味は [WACZ の検証と中身](/wacz/)）。
- **`:id` は UUID の形（8-4-4-4-12 の、16 進の小文字）だけを読みます**（CAPTURE-611。`src/wacz.mjs` の `parseWaczRoute`。capture-deck と同じ形）。
  合わない形は capture-ledger へも daemon へも送らず、capture-deck と同じく 404 の `{"error":"not found"}` で答えます。
  id を `%` から解いて署名の頼みに組むと、`%2e%2e` が `..` になり、fetch が畳んで capture-ledger のほかのエンドポイントへ届くためです。画面が渡す id は、いつも capture-ledger の答えの id です。
- **workbench が呼ぶのは GET、daemon へは POST。**
  `<img src>` も GET なので、画像の実体も GET で呼べるようにしてあります。
  検証だけは workbench からも POST です（押したときだけ走らせる）。
- daemon へ送る本文は `{ "source": { "kind": "uri", "uri": "<署名付き URL>" }, …引数 }` です。
  検証では `profile` と `locale` を指定できます。画面の言語を表す `locale` は `ja` か `en` で、省略すると `ja` です。
  ほかの値は 400 で断り、黙って別の言語には倒しません。

## 通すヘッダ

上流（capture-ledger か daemon）の答えから通すヘッダは allowlist で、`src/lib.mjs` の `PASS_HEADERS` が決めます（`content-type`・`content-length`・`x-content-type-options`・`content-security-policy`・`cache-control`・`content-disposition`）。
daemon の `date` や `connection` は、workbench の応答に混ぜません。
画像の実体（`/wacz/:id/record/body`）は bytes のまま、daemon が付けた印（`nosniff`・`sandbox`・`no-store`）ごと通します。
節目のスクリーンショット（`GET /api/archives/:id/screenshots/:stage`）も bytes のまま、capture-ledger が付けた印（`nosniff`・`sandbox`・`private, max-age=300, immutable`）ごと通します。
1 つの WACZ に包んで落とす答え（`GET /api/crawls/:id/replay-bundle/wacz`）も bytes のまま、ファイルの名前（`content-disposition`）ごと通します。
ほかの `/api/*` の答えから通すのは `content-type` だけです。

## 失敗の形

失敗は、何が居ないかを言います。
「見えない」と「立っていない」を混ぜません。

**workbench のサーバ自身の JSON の失敗は、文ではなく、句と値です**（`{"error":"<句>","params":{…}}`）。
句は `src/lib.mjs` の `ERROR_PHRASES` に在ります。
ページが、句を自分の言語の文にします（辞書の鍵は `workbench.error.<句>`。[開発](/development/#画面の文言)）。どう直すかの 1 文も、辞書の側に在ります。
capture-ledger が自分で書いた断りは、capture-ledger の本文のまま通します。ページは、それも同じ辞書で読みます（鍵は `ledger.error.<句>` と `ledger.hint.<鍵>`）。辞書に無い句と理由は、届いたまま出します。クロールの `error` は、辞書では読みません。言語を見るバージョンの capture-ledger が、頼みの言語で返します（上記）。
ページを通らずにブラウザへ直に出る答え（`/login`・`/callback`・405 の text）は言語を選べないので、英語と日本語を並べて書いてあります（` / ` で区切るか、2 行に分ける）。

| 状態 | いつ | 本文 |
| --- | --- | --- |
| 400 | `/wacz/` のエンドポイントの引数が足りない、または数でない。検証の `locale` か `profile` が、画面の持たない物。capture-ledger へは行かない | `{"error":"parameter required","params":{"name":"from"}}`・`{"error":"unknown locale","params":{"locale":"fr"}}`・`{"error":"unknown profile","params":{"profile":"lenient"}}` |
| 400 | `/api/*` の読み取りの行き先の形が違う（`..`・`.`・`%`・空の区切りを持つ、など。[上記](#api--capture-ledger-へ素通し)）。capture-ledger へは行かない | `{"error":"bad path"}`（capture-deck と同じ） |
| 400 | `/callback` の `state` を知らない・もう使った、または IdP が code をトークンに替えない | `Could not sign in / サインインできませんでした: …`（text） |
| 401 | セッションの無い `/api/*` と `/wacz/` のエンドポイント、または capture-ledger がトークンを断り、refresh token でも取れなかった | `{"error":"not signed in","params":{},"login":"/login"}` か `sign-in expired`。ページは `/login` へ移る |
| 403 | `Host` が workbench の host:port でない（どのエンドポイントも）。書き込みのエンドポイントでは、`Origin` が workbench でないときも | `{"error":"not the workbench host"}`・`{"error":"not from a workbench page"}` |
| 405 | method が違う。`/wacz/` のエンドポイント（検証は POST、他は GET）と、`/api/*`（GET だけ。書き込みのエンドポイントを除く） | `POST only / POST だけ`・`GET only … / GET だけ …`（`Allow` ヘッダつき） |
| 413 | 書き込みのエンドポイントの本文が 1 MiB を超えた | `{"error":"body too large","params":{"limit":1048576}}` |
| 415 | 書き込みのエンドポイントの `content-type` が JSON でない | `{"error":"json only"}` |
| capture-ledger のまま | capture-ledger が断った（閲覧権限のない archive の 404 など） | capture-ledger の本文 |
| 502 | capture-ledger か daemon に届かない | `{"error":"ledger unreachable","params":{"url":"…","cause":"…"}}` か `validator unreachable`。直すコマンドは、辞書の文が言う |
| 502 | IdP に届かない、または IdP の discovery が失敗した | `{"error":"Cannot reach … / … に届かない (…)。…"}`。英語と日本語を並べ、直し方の 1 文つき |
| 503 | `WORKBENCH_OIDC_ISSUER` と `WORKBENCH_OIDC_CLIENT_ID` の無い `/login` | `Sign-in is not configured: …` と `サインインの設定が無い —— …`（text） |
| 404 | `/wacz/` の下で、WACZ のエンドポイントの形に合わない（id が UUID の形でない・知らない op。[上記](#waczid--wacz-の中身を読む)）。capture-ledger へも daemon へも行かない | `{"error":"not found"}`（capture-deck と同じ） |
| 404 | `public/` に無いファイル、または配らない拡張子 | `not found` |

答えを流している途中で上流が切れたら、頭はもう書けないので、接続を閉じます。
