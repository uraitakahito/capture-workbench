/**
 * robots.txt の当たった行と、robots.txt を読んだ結果の字（CAPTURE-475。capture-ledger v0.136.0 から）。capture-ledger の答えの
 * `lines`・`robotsMatch`・`robotsFetches` を字にするだけで、判断は持たない（読んだのは capture-scheduler、残したのは
 * capture-ledger）。ブラウザは `/robots.js` として読み、試験は `node --test` から import する。robots.txt の字（行・組）は
 * 相手のサイトの物なので訳さず、そのまま出す。
 */
import { dateTime, t } from "./i18n.js";

/**
 * 当たった行 1 つの字。`head` は行の番号と字、`note` は組の頭の `User-agent` の行と照らした名。番号の空（`null`）は
 * このバージョンより前の記録、-1 は「断られたが当たった行が無い」（robots.txt と scheme の違う URL。capture-scheduler の穴 2）で、
 * どちらも `note` は空。組の `User-agent` の行が 2 行以上なら ` / ` で継ぐ。
 */
export const robotsLineText = (match) => {
  const line = match?.line;
  if (line === null || line === undefined) return { head: t("robots.line.unrecorded"), note: "" };
  if (line === -1) return { head: t("robots.line.none"), note: "" };
  const head = t("robots.line.hit", { line, rule: String(match.rule ?? "") });
  const note =
    match.groupLine === null || match.groupLine === undefined
      ? ""
      : t("robots.line.group", {
          groupLine: match.groupLine,
          agents: String(match.agents ?? "").split("\n").join(" / "),
          token: String(match.token ?? ""),
        });
  return { head, note };
};

/**
 * ページの結末に添える字（当たった行の番号と字だけ）。`robotsMatch` の無いページ（欄の無い古い capture-ledger・robots.txt と
 * 関わらないページ）は undefined。
 */
export const robotsMatchNote = (page) =>
  page?.robotsMatch === null || page?.robotsMatch === undefined
    ? undefined
    : t("robots.line.paren", { line: robotsLineText(page.robotsMatch).head });

/**
 * robots.txt を読んだ結果 1 つの字。`said` は何が起きたか、`treatment` はどう撮ったか、`kind` は画面の色（読めずに全部撮った
 * 時は bad、読まなかった時は warn）。4xx を「無かった」、5xx と届かないを「読めなかった」に分けるのは、RFC 9309 が 4xx を
 * 「制限なし」、5xx と届かない時を「全部禁止」とするから —— capture-scheduler はどちらも制限なしとして撮る（扱いは変えない）。
 * 知らない結果は、capture-ledger の字のまま出す。
 */
export const robotsFetchText = (read) => {
  const status = read.httpStatus ?? "";
  switch (read.outcome) {
    case "fetched":
      return { said: t("robots.read.fetched", { status }), treatment: t("robots.read.obeyed"), kind: undefined };
    case "missing":
      return { said: t("robots.read.missing", { status }), treatment: t("robots.read.noRules"), kind: undefined };
    case "server-error":
      return { said: t("robots.read.serverError", { status }), treatment: t("robots.read.anyway"), kind: "bad" };
    case "unreachable":
      return { said: t("robots.read.unreachable"), treatment: t("robots.read.anyway"), kind: "bad" };
    case "not-read":
      return { said: t("robots.read.notRead"), treatment: t("robots.read.unread"), kind: "warn" };
    default:
      return { said: String(read.outcome), treatment: "", kind: undefined };
  }
};

/**
 * 撮った時の robots.txt の本文を読むエンドポイント（capture-ledger v0.137.0 から・CAPTURE-475 の段 2）。`text/plain` で返る。
 */
export const robotsTxtPath = (crawlId, sha256) =>
  `/api/crawls/${encodeURIComponent(crawlId)}/robots-txt/${encodeURIComponent(sha256)}`;

/**
 * 本文を行に分け、当たった行と組の `User-agent` の行に印を付ける。行は robots-parser と同じ式（`/\r\n|\r|\n/`）で分ける
 * —— capture-ledger が持つ行の番号はこの分け方の物理の行。組の印は、組の頭の行（`groupLine`）から当たった行の前までの、
 * 字が組の `User-agent` の行のどれかと同じ行（間のコメントや Crawl-delay には付けない）。`match` の無い時（全文を開いた時）は
 * 印を付けない。本文の終わりの改行の後の空の行は出さない。
 */
export const robotsTxtLines = (text, match) => {
  const lines = String(text).split(/\r\n|\r|\n/);
  if (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
  const hit = typeof match?.line === "number" && match.line > 0 ? match.line : undefined;
  const agents = new Set(String(match?.agents ?? "").split("\n").filter((agent) => agent !== ""));
  const from = typeof match?.groupLine === "number" ? match.groupLine : undefined;
  return lines.map((line, i) => {
    const n = i + 1;
    const kind =
      n === hit ? "hit" : from !== undefined && hit !== undefined && n >= from && n < hit && agents.has(line.trim()) ? "group" : undefined;
    return { n, text: line, kind };
  });
};

/**
 * 全文の頭の 1 行: どの robots.txt を、いつ・どの名乗りで取り・何で照らしたか（段とホストの読み `robotsFetches` の 1 つ）。
 * 500 KiB で切った本文には、切った事と元の大きさを添える。`withDepth` が偽なら段を出さない —— 当たった行の束は段を跨ぐので、
 * 行がどの段の読みかは 1 つに決まらない（時刻は、同じ本文を読んだ最初の段の物）。
 */
export const robotsTxtHead = (read, withDepth = true) => {
  const values = {
    url: `${String(read.origin ?? "")}/robots.txt`,
    depth: read.depth,
    at: read.fetchedAt ? dateTime(new Date(read.fetchedAt)) : "",
    status: read.httpStatus ?? "",
    token: String(read.token ?? ""),
  };
  const head = withDepth ? t("robots.text.head", values) : t("robots.text.headAnyLevel", values);
  return read.truncated === true
    ? t("robots.text.withTruncated", { head, truncated: t("robots.text.truncated", { bytes: read.bodyBytes ?? 0 }) })
    : head;
};
