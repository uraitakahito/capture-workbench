/**
 * アーカイブの画面の絞り込みと続き（CAPTURE-25）の、画面に依らない部分。DOM に触らない —— ブラウザは `/archives.js` として
 * 読み、試験は `node --test` から import する。
 *
 * - 画面の URL: `/archives?url=<字>&since=<日>&until=<日>&complete=<yes|no|unknown>`。日は `YYYY-MM-DD`。条件は query に
 *   置く（path は今のまま `/archives`。server が起動の時に読む `paths.js` を変えない）。
 * - capture-ledger への頼み: `GET /api/archives` の `url`・`since`・`until`・`complete` と、続きの `before`・`beforeId`
 *   （答えの `next`）。絞りと続きはクロールを頼める人だけで、頼めない人が渡すと capture-ledger は空で答える。
 * - **日の境は、見ている端末の暦**（日本の端末なら日本時間）。「から」の日の 0 時を `since`（含む）、「まで」の日の次の日の
 *   0 時を `until`（含まない）にして、ISO の字で送る。表の「撮った時刻」も端末の暦で出している（`i18n.js` の `dateTime`）
 *   ので、絞りの日と表の日付が揃う。
 */

/** 完全かの絞り（capture-ledger の `complete` と同じ字）。 */
export const COMPLETE_VALUES = Object.freeze(["yes", "no", "unknown"]);

/** URL の字の長さの上限（capture-ledger の `url` と同じ）。 */
export const URL_FILTER_MAX = 2048;

/** 条件の無い形。 */
export const NO_CONDITIONS = Object.freeze({ url: "", since: "", until: "", complete: "" });

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** `YYYY-MM-DD` が暦に在る日か（`2026-02-30` は無い）。 */
export const isDay = (text) => {
  const m = DAY.exec(String(text));
  if (m === null) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(y, mo - 1, d);
  return date.getFullYear() === y && date.getMonth() === mo - 1 && date.getDate() === d;
};

/** その日の端末の暦の 0 時（`Date`）。`after` 日だけ後の日にもできる。 */
const startOfDay = (day, after = 0) => {
  const [, y, mo, d] = DAY.exec(day);
  return new Date(Number(y), Number(mo) - 1, Number(d) + after);
};

/**
 * 画面の URL の query（`location.search`）から条件を読む。読めない値（形の違う日・知らない完全か・長すぎる字）は空にする
 * （画面は開き、その条件は掛けない）。URL の字は前後の空白を落とす。
 */
export const parseConditions = (search = "") => {
  const q = new URLSearchParams(search);
  const url = (q.get("url") ?? "").trim();
  const since = q.get("since") ?? "";
  const until = q.get("until") ?? "";
  const complete = q.get("complete") ?? "";
  return {
    url: url.length <= URL_FILTER_MAX ? url : "",
    since: isDay(since) ? since : "",
    until: isDay(until) ? until : "",
    complete: COMPLETE_VALUES.includes(complete) ? complete : "",
  };
};

/** 条件が 1 つでも在るか。 */
export const hasConditions = (c) => c.url !== "" || c.since !== "" || c.until !== "" || c.complete !== "";

/** 画面の URL。条件の無い時は `/archives`。並びは決めておく（同じ条件は同じ URL）。 */
export const archivesHref = (c) => {
  const q = new URLSearchParams();
  if (c.url !== "") q.set("url", c.url);
  if (c.since !== "") q.set("since", c.since);
  if (c.until !== "") q.set("until", c.until);
  if (c.complete !== "") q.set("complete", c.complete);
  const text = q.toString();
  return text === "" ? "/archives" : `/archives?${text}`;
};

/**
 * capture-ledger の一覧への頼み（path と query）。`next` は前の答えの続きの印（`{ before, beforeId }`）。条件が無く続きも無い
 * 時は、今までどおり `/api/archives`。
 */
export const ledgerPath = (c, next) => {
  const q = new URLSearchParams();
  if (c.url !== "") q.set("url", c.url);
  if (c.since !== "") q.set("since", startOfDay(c.since).toISOString());
  if (c.until !== "") q.set("until", startOfDay(c.until, 1).toISOString());
  if (c.complete !== "") q.set("complete", c.complete);
  if (next !== undefined && next !== null) {
    q.set("before", next.before);
    q.set("beforeId", next.beforeId);
  }
  const text = q.toString();
  return text === "" ? "/api/archives" : `/api/archives?${text}`;
};

/** 答えの続きの印。形が違えば null（続きを出さない）。 */
export const nextOf = (body) => {
  const next = body?.next;
  return next !== null &&
    typeof next === "object" &&
    typeof next.before === "string" &&
    typeof next.beforeId === "string"
    ? { before: next.before, beforeId: next.beforeId }
    : null;
};

/** 読んだ行を継ぐ。頭のページを読み直した時に重なった行は、新しい方（`head`）を残す。並びは `head` → 後のページ。 */
export const joinRows = (head, later) => {
  const seen = new Set(head.map((row) => row.id));
  return [...head, ...later.filter((row) => !seen.has(row.id))];
};

/**
 * 引き直しの周回で、頭のページが新しくなった時の「続きで読んだ行」。続きを読んだ後に新しいアーカイブが入ると、前の頭の
 * 終わりの行が新しい頭から押し出される。続きは前の頭の印の後ろから読んであるので、押し出された行はどちらにも無くなる ——
 * 前の頭に在って新しい頭に無い行を、続きの頭へ移して残す（撮った時刻の新しい順のまま。新しい頭と重なる行は落とす）。
 */
export const carryRows = (previousHead, head, later) => {
  const inHead = new Set(head.map((row) => row.id));
  return joinRows(
    previousHead.filter((row) => !inHead.has(row.id)),
    later.filter((row) => !inHead.has(row.id)),
  );
};
