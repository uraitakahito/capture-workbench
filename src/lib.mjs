/**
 * サーバが使う、外と話さない部分。**ここだけは試験から直接呼べる。**
 *
 * http の側（`server.mjs`）に混ぜないのは、混ぜた部分が「動かしてみないと
 * 分からない」側に入ってしまうため。path の組み立てと content-type と門の判定は、
 * 動かさずに確かめられる。上流の答えの流し方（`pass`・`relay`）も、偽の応答を渡せば確かめられるので、ここに置く。
 */
import { normalize, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { MAX_READ_TARGET, isScreenPath, loginHref } from "../public/paths.js";

/**
 * 画面の JS（`public/`）が受け取る誤りの句。**server は文を書かず、句と値を返す**（`{ error: 句, params: { … } }`）。
 * 文にするのは画面の辞書（`public/i18n/*.json` の `workbench.error.<句>`）で、言語は画面が決める。
 *
 * 句は英語の短い語の並びで、鍵として使う（言い換えると辞書の鍵が外れる）。`check:i18n` が、この一覧と辞書を
 * 両方向で照らす —— 句を足したら、2 つの辞書に文を足す。値の名前は、句ごとに右の注記のとおり。
 *
 * 画面の JS を通らずにブラウザへ直に出る文（`/login`・`/callback` の失敗と、text/plain の答え）は、ここに無い ——
 * 言語を選ぶ画面が無いので、英語と日本語を並べて書く。
 */
export const ERROR_PHRASES = Object.freeze([
  "not the workbench host",
  "not from a workbench page",
  "json only",
  "not signed in",
  "sign-in expired",
  "ledger unreachable", // url・cause
  "validator unreachable", // url・cause
  "parameter required", // name
  "unknown op", // op
  "unknown locale", // locale
  "unknown profile", // profile
  "body too large", // limit
  "bad path", // 読み取りの行き先の形が違う（`isReadTarget`。capture-deck と同じ句）
]);

/**
 * 句と値を持つ誤り。`message` は句（英語）で、`params` は辞書の文に埋める値。知らない句は投げる ——
 * 辞書に文の無い句を、黙って返さない。
 */
export class Told extends Error {
  constructor(phrase, params = {}, options = undefined) {
    if (!ERROR_PHRASES.includes(phrase)) throw new Error(`unknown error phrase: ${phrase}`);
    super(phrase, options);
    this.name = "Told";
    this.params = params;
  }
}

/** 誤りを、答えの本文（JSON）にする。句を持つ誤りは値も載せる。ほかの誤りは、文をそのまま。 */
export const errorBody = (err) =>
  err instanceof Told
    ? { error: err.message, params: err.params }
    : { error: err instanceof Error ? err.message : String(err) };

/**
 * 環境変数を読む関数。**空文字は「無い」と同じに扱う**（POSIX の `${VAR:-word}` 側）。
 *
 * Web Capture の他の repo と同じ意味に揃えてある —— `??` は未設定のときしか既定値に
 * しないので、`NAME=` と書いた人が、名前の出ないエラーを遠くで踏む。
 */
export const optional = (name, fallback) => {
  const value = process.env[name];
  return value === undefined || value === "" ? fallback : value;
};

/** 配る content-type。**知らない拡張子は配らない**（undefined を返す）。 */
const TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".svg", "image/svg+xml"],
  [".png", "image/png"],
  [".ico", "image/x-icon"],
  [".json", "application/json; charset=utf-8"],
]);

export const contentType = (path) => {
  const dot = path.lastIndexOf(".");
  return dot === -1 ? undefined : TYPES.get(path.slice(dot));
};

/**
 * workbench の index.html を配る所の決め（API・サインイン・書き込みの経路の後、静的な file の前）。`server.mjs` はこの答えを配るだけ。
 *
 *   index   `public/index.html` を返す（画面の path。画面が `route` で path から開く —— 段 2（t-jfky）から。それまでは最初の画面）
 *   signin  `public/signin.html` を返す（サインインしていない時の `/`。server は hash を見られないので、画面の側で
 *           古い hash の URL（`/#trace/…`）を戻り先に替えてから `/login` へ回す）
 *   login   `302` でサインインへ回す（サインインしていない時の画面の path。戻り先を `?back=` に載せる。長すぎれば載せない）
 *   static  今までどおり `public/` の file（無ければ 404）
 *
 * サインインの設定が無ければ（`configured` が false）、どこも配る —— API の 401 が理由を言う（今と同じ）。
 *
 * @param {{ url: string, method: string | undefined, configured: boolean, signedIn: boolean }} request
 * @returns {{ kind: "index" | "signin" | "static" } | { kind: "login", location: string }}
 */
export const screenAnswer = ({ url, method, configured, signedIn }) => {
  const [pathname] = url.split("?");
  const gated = configured && !signedIn;
  if (pathname === "/" || pathname === "/index.html") return { kind: gated ? "signin" : "index" };
  if (method !== "GET" || !isScreenPath(url)) return { kind: "static" };
  return gated ? { kind: "login", location: loginHref(url) } : { kind: "index" };
};

/**
 * URL から、配ってよい絶対 path を作る。
 *
 * **外へ出る要求は、拒むのではなく根の中へ畳まれる。** `normalize` が `..` を根で
 * 食べるので、`/../etc/passwd` は `<root>/etc/passwd` になり、読めずに 404 で終わる。
 * 復号してから正規化するので、`%2e%2e` のような符号化の違いもここで消える ——
 * 生の文字列で `..` を探す形は、1 つ見落とした時点で破れる。
 *
 * 最後の `startsWith` は二重の守り。**いまの組み立てでは到達しない**（`.` を前に
 * 付けて根から解くので、必ず根の中に入る）。残してあるのは、この組み立てが
 * 「簡単にできる」と言って書き換えられる類のものだから。
 */
export const safePath = (root, url) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(url, "http://localhost").pathname);
  } catch {
    return undefined; // 壊れた符号化。開かない。
  }
  if (pathname.endsWith("/")) pathname += "index.html";
  const full = resolve(root, `.${normalize(pathname)}`);
  return full === root || full.startsWith(root + sep) ? full : undefined;
};

/**
 * Host が、workbench の host:port か。**全部のエンドポイントで見る** —— DNS rebinding（よそのドメインの名前を
 * 127.0.0.1 に向け直す手）で、別のサイトのページが workbench を自分のオリジンとして読むのを
 * 止める。書き込みのエンドポイントだけを守っても、読み取りのエンドポイントから一覧が漏れる。
 */
export const hostAllowed = (host, port) =>
  host === `127.0.0.1:${String(port)}` || host === `localhost:${String(port)}`;

/**
 * 書き込みのエンドポイント。**capture-ledger へそのまま渡す POST は、この形だけ**:
 *
 * - `/api/crawls` —— クロールを始める
 * - `/api/crawls/<id>/inline/<name>/fix` —— 型で落ちたクロールの、そのクロール専用の script の直し方を Claude に訊く
 *   （CAPTURE-49。capture-ledger は型の検査に通った案だけを返し、費用を数える）
 * - `/api/capture-scripts/check` —— 書いている途中の「このクロール専用の script」が宣言した変数を訊く。**書かない**が、source を本文で送るので
 *   POST で、JSON だけを通す門も要る（よそのページから叩かれると、ts-compile-service を働かせられる）
 * - `/api/schedules` —— 定期実行の予定を作る
 * - `/api/schedules/<id>/<操作>` —— 予定を操作する（`pause`・`resume`・`run`・`repin`・`delete`）
 * - `/api/crawls/<id>/failed` —— 走ったままのクロールを締める
 * - `/api/archives/<id>/changes/summary` —— 選んだ 2 本の取り込みの差分を、Claude に要約させる（CAPTURE-462。本文は
 *   前の取り込みの id。capture-ledger は費用を数え、同じ差分には 2 度払わない）。id は UUID の形だけを通す
 * - `/api/robots-exemptions` —— robots.txt の例外を登録する（t-6bc6。組織の admin の人だけ —— 断るのは capture-ledger）
 * - `/api/robots-exemptions/<id>/revoke` —— 例外を取り消す。id は capture-ledger の連番で、1〜18 桁の数字だけを通す
 *
 * **端を固めて照らす** —— 末尾の足し・query・`%`（`%2F` も `%2e%2e` も）・`.` を通さない。id と名前の字まで絞るのは、
 * fetch が URL の `..` を畳み、capture-ledger のほかのエンドポイントに届かせないため。判断は capture-ledger がする —— ここは中継する形を絞るだけ。
 */
const WRITE_ROUTES = [
  /^\/api\/crawls$/,
  /^\/api\/crawls\/[0-9a-f-]+\/inline\/[a-z0-9-]+\/fix$/,
  /^\/api\/capture-scripts\/check$/,
  /^\/api\/schedules$/,
  /^\/api\/schedules\/[0-9a-f-]+\/(?:pause|resume|run|repin|delete)$/,
  /^\/api\/crawls\/[0-9a-f-]+\/failed$/,
  /^\/api\/archives\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/changes\/summary$/,
  /^\/api\/robots-exemptions$/,
  /^\/api\/robots-exemptions\/[1-9][0-9]{0,17}\/revoke$/,
];

export const isWriteRoute = (url) => WRITE_ROUTES.some((route) => route.test(url));

/**
 * 節目のスクリーンショットのエンドポイント（capture-ledger の `GET /api/archives/:id/screenshots/:stage`。CAPTURE-432）。
 * **`/api/*` の読み取りの中で、字でなくバイト列を返すのはこの形だけ**（WebP）。中継は、この形だけをバイト列のまま通す
 * （`relayFor`）。id は capture-ledger の UUID の 36 字、時点は capture-ledger が話す 2 つ（古い記録の `after-behaviors`
 * も、capture-ledger は `after-capture-scripts` で答える。CAPTURE-506）。
 *
 * 端の固め方は `isWriteRoute` と同じ —— 末尾の足し・query・`%`・`.` を通さない。通らない形も、読み取りの行き先の形
 * （`isReadTarget`）に合えば素通しには残る（字として中継する）ので、ここで絞るのは「バイト列として通すか」だけ。判断は capture-ledger がする。
 */
const SCREENSHOT_ROUTE = /^\/api\/archives\/[0-9a-f-]{36}\/screenshots\/(?:after-load|after-capture-scripts)$/;

export const isScreenshotRoute = (url) => SCREENSHOT_ROUTE.test(url);

/**
 * クロールの合本を 1 つの WACZ に包んで落とすエンドポイント（capture-ledger の `GET /api/crawls/:id/replay-bundle/wacz`。
 * CAPTURE-33）。**スクリーンショットのほかに、バイト列を返すただ 1 つの形**（無圧縮の zip。数 GB になりうる）。中継は
 * バイト列のまま流し（`relayFor`）、落とす file の名（`content-disposition`）も通す。HEAD も通す（画面が、押した時に
 * 落とせるかを 1 度だけ訊く）。query はバージョン（`rev`）だけ。端の固め方は `isScreenshotRoute` と同じ。
 */
const PACK_ROUTE = /^\/api\/crawls\/[0-9a-f-]{36}\/replay-bundle\/wacz(?:\?rev=[1-9][0-9]{0,9})?$/;

export const isPackRoute = (url) => PACK_ROUTE.test(url);

/** 読み取りのエンドポイントとして中継する行き先の長さの上限（path と query）。画面も読むので `public/paths.js` に置く。 */
export { MAX_READ_TARGET };

/** 行き先の区切り 1 つに使ってよい字（capture-ledger の読み取りのエンドポイントの path は、これだけでできている）。 */
const READ_SEGMENT = /^[A-Za-z0-9._~-]+$/;

/**
 * 読み取りのエンドポイント（`/api/*` の GET と、包んだ WACZ の HEAD）として、capture-ledger へ中継してよい行き先か
 * （CAPTURE-610）。**通らない形は、上流へ送らずに 400 で断る。**
 *
 * fetch は URL の `..` と `.` を畳み（`%2e` も `.` と読み、`\` を `/` と読む）、`/api/crawls/../../healthz` を
 * `/healthz` にして、サインインした人のトークンを付けたまま、capture-ledger の `/api` の外へ送っていた。書き込みの
 * 形（`isWriteRoute`）は端を固めて照らすので当たらないが、読み取りは素通しなので、ここで path（`?` より前）を絞る:
 *
 * - `/api/` で始まる
 * - 区切りは、空でなく（`//` と末尾の `/` を持たない）、`.`・`..` でもない
 * - 字は、英数字と `-`・`_`・`.`・`~` だけ（`%` を通さないので、`%2e`・`%2f`・`%5c` の形で `..` や区切りを運べない）
 *
 * query は、印字できる ASCII だけ（`#` と `\` は通さない）。全体で `MAX_READ_TARGET` 字まで。
 *
 * 形は capture-deck の `is_read_target`（`crates/server/src/relay/routes.rs`）と同じ —— 片方だけを変えると、同じ
 * 要求に 2 つの server が違う答えを返す。判断は capture-ledger がする —— ここは中継する形を絞るだけ。
 */
export const isReadTarget = (url) => {
  if (url.length > MAX_READ_TARGET) return false;
  const at = url.indexOf("?");
  const path = at === -1 ? url : url.slice(0, at);
  const query = at === -1 ? "" : url.slice(at + 1);
  if (!path.startsWith("/api/")) return false;
  const plain = (part) => READ_SEGMENT.test(part) && part !== "." && part !== "..";
  return path.slice("/api/".length).split("/").every(plain) && /^[\x21-\x7e]*$/.test(query) && !/[#\\]/.test(query);
};

/**
 * 上流（capture-ledger か daemon）の答えから通す見出し。allowlist —— daemon の `date` や `connection` を workbench の
 * 応答に混ぜない。画像の実体（`/wacz/:id/record/body` と節目のスクリーンショット）は、上流が付けた印（`nosniff`・
 * `sandbox`・`cache-control`）ごと通す。
 */
export const PASS_HEADERS = Object.freeze([
  "content-type",
  "content-length",
  "x-content-type-options",
  "content-security-policy",
  "cache-control",
  // 1 つの WACZ に包んで落とす答え（`isPackRoute`）の file の名
  "content-disposition",
]);

/** 上流の答えを、状態と allowlist の見出しと本文のバイト列のまま流す（`reply` は node の http の応答）。 */
export const pass = async (reply, upstream) => {
  const headers = {};
  for (const name of PASS_HEADERS) {
    const value = upstream.headers.get(name);
    if (value !== null) headers[name] = value;
  }
  headers["content-type"] ??= "application/json; charset=utf-8";
  reply.writeHead(upstream.status, headers);
  if (upstream.body === null) {
    reply.end();
    return;
  }
  await pipeline(Readable.fromWeb(upstream.body), reply);
};

/**
 * capture-ledger の答えを、状態と content-type（と nosniff）と本文の字のまま返す。**字として読む**（`res.text()`）ので、
 * バイト列（絵）はこれで通さない —— UTF-8 として読めないバイトが置き換わり、絵が壊れる（`relayFor`）。
 */
export const relay = async (reply, res) => {
  // capture-ledger が付けた nosniff は運ぶ（撮った時の robots.txt の本文のように、相手のサイトの字を text/plain で返すエンドポイントがある。
  // URL をじかに開いた時に、ブラウザに型を推させない）
  const nosniff = res.headers.get("x-content-type-options");
  reply.writeHead(res.status, {
    "content-type": res.headers.get("content-type") ?? "application/json; charset=utf-8",
    ...(nosniff === null ? {} : { "x-content-type-options": nosniff }),
  });
  reply.end(await res.text());
};

/**
 * `/api/*` の GET の答えの返し方。節目のスクリーンショットと、1 つの WACZ に包んで落とす答えだけはバイト列のまま
 * （`pass`）、ほかは字（`relay`）。`pass` は流している途中で上流が切れると投げ、呼び手（`server.mjs` の `failed`）が
 * 答えを壊す —— 受け手は `content-length` より短い物を、完成した file にしない。
 */
export const relayFor = (url) => (isScreenshotRoute(url) || isPackRoute(url) ? pass : relay);

/** 画面が持つ言語。capture-ledger が自分で訳す文の言語（`ja`・`en`）と同じ。 */
export const SCREEN_LANGS = Object.freeze(["ja", "en"]);

/**
 * 中継で capture-ledger へ運ぶ、頼みの言語（t-evv8）。画面は、いまの画面の言語を `Accept-Language: ja` か `en` の形で
 * 付けて頼む（`public/app.js` の `ask`）。**値がちょうどその 2 つのどちらかのときだけ運ぶ** —— browser が自分で付ける値
 * （`ja,en-US;q=0.9` など）は browser の設定で、画面の言語（利用者の選び）とは違いうるので運ばない。
 *
 * 値の形で見分けるので、browser が言語を 1 つだけ送るとき（`en` だけ）は、画面が付けた物と見分けられない。
 * だから **capture-ledger の訳す答えを読む頼みは、必ず `ask` を通す**（`npm run check` の `check:ask` が見る）——
 * `ask` は browser の値を画面の言語で上書きする。運ばなかった頼みには、capture-ledger は英語で返す。
 */
export const spokenLanguage = (headers) => {
  const lang = headers["accept-language"];
  return SCREEN_LANGS.includes(lang) ? { "accept-language": lang } : {};
};

/**
 * 書き込みの中継で capture-ledger へ運ぶ、要求の見出し。`POST /api/crawls` の `Idempotency-Key`（CAPTURE-180）と、
 * 頼みの言語（`spokenLanguage`）。capture-ledger は鍵ごとに最初の答えを覚え、同じ鍵の送り直しには同じクロールを返す ——
 * 応答が切れた後に押し直しても、2 本目が始まらない。ほかの見出しは運ばない（中継は形を絞るだけ）。
 * 鍵の字は検査しない（capture-ledger が 400 で言う）。
 */
export const forwardedHeaders = (url, headers) => {
  const key = headers["idempotency-key"];
  return {
    ...(url === "/api/crawls" && typeof key === "string" ? { "idempotency-key": key } : {}),
    ...spokenLanguage(headers),
  };
};

/**
 * 書き込みのエンドポイントの門。workbench のページからの JSON だけを通す。断るなら `{ status, error }` を返す
 * （`error` は句。`ERROR_PHRASES`）。
 *
 * Origin を見るのは CSRF（別のサイトのページに、利用者のブラウザから POST させる手）のため。
 * JSON に限るのは、form が preflight なしで送れる形（text/plain など）を締め出すため。
 * Chrome の Private Network Access には頼らない —— バージョンで振る舞いが変わる。
 */
export const writeRefusal = (headers, port) => {
  if (!hostAllowed(headers.host, port)) return { status: 403, error: "not the workbench host" };
  if (headers.origin !== `http://${String(headers.host)}`) {
    return { status: 403, error: "not from a workbench page" };
  }
  const type = (headers["content-type"] ?? "").split(";")[0].trim();
  if (type !== "application/json") return { status: 415, error: "json only" };
  return undefined;
};

/**
 * 書き込みのエンドポイントが受ける本文の上限。起点の URL と、このクロール専用の script が入る。**capture-ledger の
 * `POST /api/crawls` の上限（`src/api/crawls.ts` の `CRAWL_BODY_LIMIT`）と同じ 1 MiB** —— 片方だけを
 * 変えると、workbench が通すのに capture-ledger が 413、の形になる。workbench は `/healthz` の `writeLimit` で知り、
 * 送る前に止める。超えたら 413（capture-ledger まで行かない）。
 */
export const WRITE_LIMIT = 1024 * 1024;

export class TooLarge extends Told {}

/**
 * 本文を読む。上限を超えたら**溜めるのをやめ**、読み切ってから TooLarge で断る ——
 * 途中で接続を切ると、413 を書く相手が居なくなる。
 */
export const readBody = (request, limit) =>
  new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size <= limit) chunks.push(chunk);
    });
    request.on("end", () => {
      if (size > limit) reject(new TooLarge("body too large", { limit }));
      else resolve(Buffer.concat(chunks).toString("utf8"));
    });
    request.on("error", reject);
  });
