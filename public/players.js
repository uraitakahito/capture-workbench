/**
 * 2 つの再生（replayweb-player の ReplayWeb.page 2.5.0 と、capture-player の Web Capture）への link の行き先。アーカイブの行と検索の当たりは WACZ 1 本を（CAPTURE-48）、
 * クロールの行とページの行はクロールの合本を開く（CAPTURE-54）。
 *
 * replay は、`?source=` だけで開くとページ一覧を出し、一覧を日付の新しい順に並べる。WACZ の `mainPageURL` は読まない。
 * BrowserHive v25 からの WACZ では、一覧に並ぶのは、取り込んだ文書の行（頼まれた URL。時刻は取り込みの始まり）と、その後に
 * 撮った DOM の写しの行（`urn:browserhive:snapshot:…`。時刻は写しのレコードの `WARC-Date`）で、新しい順の一覧では写しが
 * 文書より上に来る。写しにはページの script が無く、JS が出し入れする絵（apple.com/jp のヒーローなど）は、写しでは出ない
 * （CAPTURE-29）。だから取り込んだ URL を、撮った時刻で直に開く。写し（読み込みの後・スクリプトの後）は、replay の
 * Pages タブから開ける。
 *
 * link の字と説明は辞書（`i18n/*.json`）に在る。再生の名前（ReplayWeb.page・Web Capture）は固有の名前なので、訳さない。
 */
import { t } from "./i18n.js";

/**
 * replayweb-player が保管庫へ中継する path（`/wacz/<鍵>`）。鍵は `/` で区切り、区切りごとに符号にして繋ぐ —— replayweb-player
 * （v0.3.0 から）は区切りごとに 1 度だけ解く（replayweb-player の docs/replay-bundle.md の「`/wacz/` の鍵の綴り」）。
 * BrowserHive はラベルを百分率の符号で鍵に入れる（`hello world` → `hello%20world`）ので、鍵の `%` も `%25` にする。
 * 鍵ごと 1 度に符号にすると、`/` が区切りでなくなる。
 */
const waczSourcePath = (key) => `/wacz/${String(key).split("/").map(encodeURIComponent).join("/")}`;

/**
 * ReplayWeb.page を開く URL の hash の前まで（`<origin>/?source=…`）。`source` の値は `waczSourcePath` の path を、もう 1 度
 * query の値として符号にした物 —— replay（wabac）は `source` を 1 度解き、その path を自分の origin から引く。素の path を
 * 置くと、そこで 1 度解かれ、server がもう 1 度解いて、`%` を含む鍵が別の鍵になる。**どの再生の link もこれで組む**
 * （WACZ 1 本も合本も。綴りはここだけ）。
 */
export const replaywebSourceHref = (origin, key) => `${origin}/?source=${encodeURIComponent(waczSourcePath(key))}`;

/** 撮った時刻を、replay の `ts`（UTC の 14 桁 `YYYYMMDDhhmmss`）に。読めない時刻は undefined。 */
export const replaywebTs = (when) => {
  if (typeof when !== "string" || when === "") return undefined; // new Date(null) は 1970 年になる
  const date = new Date(when);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().replace(/[-:T]/g, "").slice(0, 14);
};

/**
 * 再生の link の行き先。取り込んだ URL（`sourceUrl`）と時刻（`capturedAt`）が在れば、そのページを直に開く
 * （`#view=replay&url=…&ts=…`）。どちらかが無ければ、いままでどおりページ一覧を開く。
 */
export const replaywebHref = (origin, { objectKey, sourceUrl, capturedAt }) => {
  const base = replaywebSourceHref(origin, objectKey);
  const ts = replaywebTs(capturedAt);
  if (typeof sourceUrl !== "string" || sourceUrl === "" || ts === undefined) return base;
  return `${base}#${new URLSearchParams({ view: "replay", url: sourceUrl, ts })}`;
};

/** capture-ledger が指す合本の鍵（`replayBundle.key`）。書けたバージョンが無ければ（null の欄・失敗だけの欄・欄の無い capture-ledger）undefined。 */
const bundleKeyOf = (replayBundle) => {
  const key = replayBundle?.key;
  return typeof key === "string" && key !== "" ? key : undefined;
};

/**
 * クロールの合本の再生の link の行き先。合本は、capture-ledger が段ごとに保管庫へ書く `replay.json`（と `pages.json`）で、replay は
 * クロールの WACZ を全部束ねた 1 つのアーカイブとして開く（リンクで別の WACZ のページへ行ける）。行き先が無ければ undefined
 * （link を出さない）。
 *
 * - **`source` は replayweb-player と同じ origin の path**（`/wacz/<鍵>`。replayweb-player が保管庫へ中継する）。ReplayWeb.page は JSON の
 *   中の `resources[].path` を JSON の URL から解くが、`pagesQueryUrl`（`/q/…`）は解かずにそのまま問うので、ページの問いは
 *   ReplayWeb.page の origin へ行く（wabac.js の `src/wacz/multiwacz.ts`）。JSON をほかの origin から配ると、ページの問いだけが
 *   ReplayWeb.page の側へ行き、JSON を配った側には届かない。綴りは WACZ 1 本と同じ（`replaywebSourceHref`）
 * - replay は `source` が `.json` で終わると合本（複数の WACZ）として開く（拡張子だけで決める）。capture-ledger の鍵は
 *   `replay.json` で終わる
 * - ページの行を渡さなければ一覧（`#view=pages`）。渡せば、そのページを撮った時刻で合本の中で直に開く
 *   （`#view=replay&url=…&ts=…`）。ただしページの WACZ が capture-ledger の指すバージョンに入っているときだけ —— `bundledRev`（その WACZ が
 *   最初に入ったバージョン）が無いか、指すバージョンより大きければ undefined（指すバージョンの合本で開いても、replay は見つけられない）。URL か
 *   時刻が読めなければ一覧
 */
export const replayBundleHref = (origin, replayBundle, page) => {
  const key = bundleKeyOf(replayBundle);
  if (key === undefined) return undefined;
  if (page !== undefined && !(typeof page.bundledRev === "number" && page.bundledRev <= replayBundle.rev)) {
    return undefined;
  }
  const base = replaywebSourceHref(origin, key);
  const ts = replaywebTs(page?.capturedAt);
  if (typeof page?.url !== "string" || page.url === "" || ts === undefined) return `${base}#view=pages`;
  return `${base}#${new URLSearchParams({ view: "replay", url: page.url, ts })}`;
};

/**
 * クロールの行（一覧か詳しい所の答え）の合本が、途中のバージョンか（CAPTURE-114）。途中のバージョンには後の段で撮るページが入っていないので、
 * そのページへのリンクは replay で Not Found になる。走行中なら途中。終わった行は、指すバージョンを書いた時刻（`builtAt`）が
 * 終わった時刻（`finishedAt`）より前なら途中 —— flow は report（ここでクロールが終わる）の後に replay_bundle（ここで最後の
 * バージョンを書く）を走らせるので、最後のバージョンは少し遅れて届く。次のバージョンを書けなかった行も、ここに入る。どちらの時刻も capture-ledger の時計。
 * 開けるバージョンが無ければ false（link を出さない）。
 */
export const isPartialBundle = (crawl) => {
  if (bundleKeyOf(crawl.replayBundle) === undefined) return false;
  if (crawl.state === "running") return true;
  return Date.parse(crawl.replayBundle.builtAt) < Date.parse(crawl.finishedAt);
};

/** 終わった行の最後のバージョンを待つ長さ。これを過ぎたら、来ないものとして速く引き直すのをやめる。 */
const FINAL_BUNDLE_WAIT_MS = 60_000;

/**
 * 終わったのに、最後のバージョンがまだ見えていないか。見えるまで速く引き直す（`app.js` の `pace`）。走行中でなくなると引き直しは
 * 30 秒ごとになるので、待たないと、最後のバージョンが書かれた後も古いバージョンを開く link が残る。走行中の行は終わった時刻が無いので
 * 待たない（別に速く引いている）。capture-ledger が書けなかったと言っている行と、終わってから `FINAL_BUNDLE_WAIT_MS` を過ぎた行も待たない。
 */
export const awaitsFinalBundle = (crawl, now = Date.now()) => {
  const finished = Date.parse(crawl.finishedAt);
  if (Number.isNaN(finished) || now - finished >= FINAL_BUNDLE_WAIT_MS) return false;
  if (replayBundleFailure(crawl.replayBundle) !== undefined) return false;
  return bundleKeyOf(crawl.replayBundle) === undefined || isPartialBundle(crawl);
};

/**
 * 2 つの再生（CAPTURE-102）。どちらも同じ形の URL（`?source=/wacz/<鍵>#view=…`）を、違う origin に付ける。
 * `setting` は `/healthz` の欄の名前。並びは画面に出る順。
 * - ReplayWeb.page — replayweb-player。改変していない ReplayWeb.page（互換の再生）
 * - Web Capture — capture-player。ReplayWeb.page を改変し、BrowserHive WACZ Profile の足した物も見せる再生
 */
export const VIEWERS = [
  { setting: "replaywebPlayerOrigin", label: "ReplayWeb.page" },
  { setting: "capturePlayerOrigin", label: "Web Capture" },
];

/** 再生の link の字。 */
export const viewerText = (viewer) => `${viewer.label} ↗`;

/**
 * 1 つの WACZ に包めるのは、この本数まで（capture-ledger の `DEFAULT_MAX_MEMBERS`。CAPTURE-33 の Product Manager の決め）。
 * 超えるバージョンは capture-ledger が断る（413）ので、画面は link の代わりに訳を出す。
 */
export const PACK_LIMIT = 300;
/** これを超える本数では、落とした file を開く時に待つことを添える（同じ決め）。 */
export const PACK_SLOW = 100;

/**
 * クロールの合本を 1 つの WACZ に包んで落とす（CAPTURE-33）。行き先は workbench の中継（`/api/crawls/<id>/replay-bundle/wacz?rev=…`）
 * で、バージョンは capture-ledger が今指すバージョンに固定する（押した後にバージョンが進んでも、見ていたバージョンを落とす）。合本の無い行は undefined。
 * 本数は行の WACZ の数（`waczCount`。合本は記録 0 の WACZ を外すので、合本の本数はこれ以下）で見分ける —— 上限で断るかを
 * 決めるのは capture-ledger。
 */
export const packOf = (crawl) => {
  const key = bundleKeyOf(crawl.replayBundle);
  if (key === undefined) return undefined;
  const count = typeof crawl.waczCount === "number" ? crawl.waczCount : undefined;
  const href = `/api/crawls/${encodeURIComponent(crawl.crawlId)}/replay-bundle/wacz?rev=${String(crawl.replayBundle.rev)}`;
  const kind = count !== undefined && count > PACK_LIMIT ? "too-many" : count !== undefined && count > PACK_SLOW ? "slow" : "ok";
  return { href, kind, count };
};

/** 落とそうとして断られた時の字（HEAD の状態から）。 */
export const packRefusalText = (status, count) => {
  if (status === 0) return t("crawls.pack.failed", { status: "—", n: count ?? "?" });
  if (status === 413) return t("crawls.pack.tooManyTitle", { limit: PACK_LIMIT });
  if (status === 404) return t("crawls.pack.notFound");
  if (status === 503) return t("crawls.pack.busy");
  if (status === 403) return t("crawls.pack.forbidden");
  return t("crawls.pack.failed", { status, n: count ?? "?" });
};

/** capture-ledger の断りの本文の `error` と状態の対応（`src/api/replay-bundle.ts`）。 */
const PACK_ERRORS = Object.freeze({ "not found": 404, "too many WACZ": 413, busy: 503 });

/**
 * 落とす GET が、file でなく断りの本文（JSON）で答えた時の訳（HEAD の後に断られた時）。`error` を持つ JSON でなければ
 * undefined —— 断りではない（保存になった答えでも load を出す browser では、iframe の本文は空）。知らない `error` なら、
 * 落とせなかったとだけ言う。
 */
export const packRefusalFromBody = (body, count) => {
  let error;
  try {
    error = JSON.parse(body)?.error;
  } catch {
    return undefined;
  }
  if (typeof error !== "string") return undefined;
  return packRefusalText(Object.hasOwn(PACK_ERRORS, error) ? PACK_ERRORS[error] : 0, count);
};

/** クロールの行の合本の link の字。途中のバージョンなら、番号と「途中」を言う。 */
export const replayBundleText = (crawl, viewer) =>
  isPartialBundle(crawl)
    ? t("crawls.bundle.partialLink", { viewer: viewer.label, rev: crawl.replayBundle.rev })
    : viewerText(viewer);

/** 途中のバージョンの link に添える説明（title）。**関数** —— 字は、引くときの言語で辞書から引く（読み込みのときに決めない）。 */
export const partialBundleNote = () => t("crawls.bundle.partialNote");

/**
 * 合本を書けなかった理由の 1 行（capture-ledger の `replayBundle.error`。文は言い換えない）。失敗が無ければ undefined。capture-ledger は指すバージョンを
 * 前へだけ進め、失敗の理由は次に書けたら消す —— 書けたバージョンが在れば、再生の link はその（前の）バージョンを開く。
 */
export const replayBundleFailure = (replayBundle) => {
  const error = replayBundle?.error;
  if (typeof error !== "string" || error === "") return undefined;
  return bundleKeyOf(replayBundle) === undefined
    ? t("crawls.bundle.neverWritten", { error })
    : t("crawls.bundle.newFailed", { rev: replayBundle.rev, error });
};

/**
 * クロールの合本の署名の 1 行（CAPTURE-78）。capture-ledger は、終わったクロールのバージョンの `replay.json` の sha256 に wacz-signer の
 * 署名を貰い、自分で検めてから同じ置き場に `replay-digest.json` を置く。言うのは「capture-ledger が署名して検めたバージョンが在るか」まで
 * で、workbench が署名を検めたのではない。見分ける物は capture-ledger の 3 欄（`signedRev` = 署名した最大のバージョン・`signError` =
 * 指すバージョンに署名しなかった理由・指すバージョン `rev`）と、途中のバージョンか（`isPartialBundle`）:
 *
 * - `signed` — 指すバージョンに署名が在る（`signedRev === rev`）
 * - `older` — 署名が在るのは前のバージョンまで（`signedRev < rev`）。指すバージョンに署名しなかった訳を添える（下の 3 つのどれか）
 * - `missing` — 終わったのに、どのバージョンにも署名が無い。理由（`signError`）を言い換えずに
 * - `partial` — 途中のバージョン（走行中か、最後のバージョンがまだ届いていない）。capture-ledger は走行中に書いたバージョンに署名しない（`signError` は null）
 * - `unsigned` — 終わった後のバージョンで、署名も理由も無い。署名の設定の無い配備か、署名が入る前（capture-ledger の migration 028 より前）に
 *   書いたバージョン —— どちらかは workbench からは分からないので、配備の設定を言い切らない
 *
 * 書けたバージョンが無い（合本の欄が無い・失敗だけの欄）か、署名の欄を持たない capture-ledger（v0.74.0 より前）の答えなら undefined ——
 * 言える事が無い。`kind` は色（`state ok|warn|muted`）を決める。
 */
export const replayBundleSignature = (crawl) => {
  const replayBundle = crawl.replayBundle;
  if (bundleKeyOf(replayBundle) === undefined || typeof replayBundle.rev !== "number") return undefined;
  if (replayBundle.signedRev === undefined && replayBundle.signError === undefined) return undefined;
  const { rev } = replayBundle;
  const signedRev = typeof replayBundle.signedRev === "number" ? replayBundle.signedRev : undefined;
  const signError =
    typeof replayBundle.signError === "string" && replayBundle.signError !== "" ? replayBundle.signError : undefined;
  if (signedRev !== undefined && signedRev >= rev) {
    return { state: "signed", kind: "ok", text: t("crawls.signature.signed", { rev }) };
  }
  const partial = isPartialBundle(crawl);
  if (signedRev !== undefined) {
    // 指すバージョンに署名が無い訳。理由の文が在れば言い換えない
    const why =
      signError !== undefined
        ? t("crawls.signature.why.error", { error: signError })
        : partial
          ? t("crawls.signature.why.partial")
          : t("crawls.signature.why.unsigned");
    return { state: "older", kind: "warn", text: t("crawls.signature.older", { signedRev, rev, why }) };
  }
  if (signError !== undefined) return { state: "missing", kind: "warn", text: t("crawls.signature.missing", { error: signError }) };
  return partial
    ? { state: "partial", kind: "muted", text: t("crawls.signature.partial", { rev }) }
    : { state: "unsigned", kind: "muted", text: t("crawls.signature.unsigned", { rev }) };
};
