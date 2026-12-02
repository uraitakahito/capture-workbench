/**
 * robots.txt の例外の画面（t-6bc6）の、画面に依らない部分。capture-ledger の `GET /api/robots-exemptions` の行を並べて
 * 字にし、登録の本文を組み、答えを 1 行の文にするだけで、判断はしない —— 行が効いているか（`state`）も、欄の字の
 * 決まりも、誰が見て登録してよいかも、決めるのは capture-ledger（権限は capture-ledger が authzdesk に訊く。CAPTURE-509）。
 * 画面は `GET /api/me` の `robotsExemptions` を読んで、押せないボタンを先に隠すだけ（`exemptionsAccess`）。ブラウザは `/exemptions.js` として読み、試験は
 * `node --test` から import する。字は辞書（`i18n/*.json`）に在る。capture-ledger の断りの句は `errorText` が訳す
 * （`ledger.error.<句>`）。
 */
import { count } from "./format.js";
import { dateTime, errorText, t } from "./i18n.js";

export const EXEMPTIONS_PATH = "/api/robots-exemptions";

/** 取り消しのエンドポイント。本文は無い（`postJson` が `{}` を送る）。 */
export const revokePath = (id) => `${EXEMPTIONS_PATH}/${encodeURIComponent(id)}/revoke`;

/**
 * 画面の URL（`/exemptions[/<例外の番号>]`）。番号を載せると、その行に印が付く —— クロールの画面の「例外 #N」から来る。
 * 画面でなければ undefined。番号の形は見ない（一覧に無い番号は、画面がそう言う）。
 */
export const parseExemptionsHref = (pathname) => {
  const m = /^\/exemptions(?:\/([^/]+))?$/.exec(pathname);
  return m === null ? undefined : { id: m[1] };
};

/** `parseExemptionsHref` の逆。 */
export const exemptionsHref = (id) => (id === undefined ? "/exemptions" : `/exemptions/${encodeURIComponent(id)}`);

/** 状態の並び。効いている行が上、切れた行と取り消した行はその下。 */
const ORDER = ["active", "expired", "revoked"];
const rankOf = (row) => {
  const at = ORDER.indexOf(row.state);
  return at === -1 ? ORDER.length : at;
};

/**
 * 行を並べる。**状態の中の順は capture-ledger のまま**（登録の新しい順）—— 動かすのは状態の間だけ。知らない状態
 * （新しい capture-ledger）は、いちばん下に。
 */
export const sortExemptions = (rows) => [...rows].sort((a, b) => rankOf(a) - rankOf(b));

/** 人の名前。読める名前が無ければ、主体の ID。 */
const whoOf = (name, subject) => (typeof name === "string" && name !== "" ? name : String(subject ?? ""));

/** 登録した人。 */
export const createdByText = (row) => whoOf(row.createdByName, row.createdBy);

/**
 * 状態の字と色。**字で言い分ける**（色は添えるだけ）。取り消した行は、いつ・誰が取り消したかを `title` に持つ（欄の字は
 * 短いまま —— 状態は表の左の端に置き、狭い窓でも見えるようにする）。知らない状態は、届いた字のまま警告の色で。
 */
export const stateOf = (row) => {
  switch (row.state) {
    case "active":
      return { kind: "ok", text: t("exemptions.state.active") };
    case "expired":
      return { kind: "muted", text: t("exemptions.state.expired") };
    case "revoked":
      return {
        kind: "muted",
        text: t("exemptions.state.revoked"),
        ...(typeof row.revokedAt === "string" && {
          title: t("exemptions.state.revokedAt", {
            time: dateTime(new Date(row.revokedAt)),
            by: whoOf(row.revokedByName, row.revokedBy),
          }),
        }),
      };
    default:
      return { kind: "warn", text: String(row.state) };
  }
};

/** 範囲の字。知らない値は届いた字のまま。 */
export const scopeText = (scope) =>
  scope === "seeds" ? t("exemptions.scope.seeds") : scope === "links" ? t("exemptions.scope.links") : String(scope);

/** 当たるクロールの字。知らない値は届いた字のまま。 */
export const appliesText = (appliesTo) =>
  appliesTo === "all" ? t("exemptions.applies.all") : appliesTo === "human" ? t("exemptions.applies.human") : String(appliesTo);

/** 上限の字（1 日 / 1 クロールのリンク）。何の数かは列の見出しが言う。 */
export const limitsText = (row) => `${count(row.dailyLimit)} / ${count(row.linkLimit)}`;

/**
 * 24 時間で外した数の列を出すか。数は、外して撮りに行ったページで、撮れなかった物も含む（1 日の上限と同じ数え方 ——
 * 列の見出しと title がそう言う）。`usedLast24h` は capture-ledger v0.117.0 から —— どの行にも無ければ（それより前の
 * capture-ledger）、列ごと出さない。
 */
export const hasUsed = (rows) => rows.some((row) => typeof row.usedLast24h === "number");

/** 行の組織が 2 つ以上あるか。あるときだけ組織の列を出す（重なりと名乗りの決まりは組織ごと —— 同じホストの行が並んでも別の組織の物と分かるように）。 */
export const hasOrgs = (rows) => new Set(rows.map((row) => row.orgId)).size > 1;

/** 24 時間で外した枚数の字。数の無い行は「—」（0 とは別のこと）。 */
export const usedText = (row) => (typeof row.usedLast24h === "number" ? count(row.usedLast24h) : "—");

/** 期限の既定（30 日後）と、capture-ledger が受ける長さ（登録から 90 日まで。`src/exemptions/validate.ts`）。 */
const EXPIRES_DAYS = 30;
const EXPIRES_MAX_DAYS = 90;

const DAY_MS = 86_400_000;
const two = (n) => String(n).padStart(2, "0");
/** 日付の欄の字（`2026-11-28`）。この端末の時刻で読む。 */
const dateOf = (ms) => {
  const at = new Date(ms);
  return `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
};

/**
 * 期限の日付の欄の、選べる範囲と既定（`<input type="date">` の `min`・`value`・`max`）。既定は 30 日後。**上限は、
 * 90 日後の 1 日前** —— 送るのは選んだ日の終わり（`expiresAtOf`）なので、90 日後の日付を選ばせると、その日の終わりが
 * capture-ledger の「登録から 90 日まで」を超える。
 */
export const expiryDates = (now = Date.now()) => ({
  min: dateOf(now),
  value: dateOf(now + EXPIRES_DAYS * DAY_MS),
  max: dateOf(now + (EXPIRES_MAX_DAYS - 1) * DAY_MS),
});

/**
 * 選んだ日付を、capture-ledger に送る時刻にする。**その日の終わり**（この端末の時刻の 23:59:59）を、UTC の
 * ISO 8601（`…Z`）で —— capture-ledger は offset の無い字を受けない。日付として読めなければ undefined。
 */
export const expiresAtOf = (date) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(date));
  if (m === null) return undefined;
  const at = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59);
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString();
};

/** 数の欄。空なら送らない（capture-ledger の既定になる）。 */
const numberOf = (name, text) => (String(text).trim() === "" ? {} : { [name]: Number(text) });

/**
 * 登録の本文。`fields` は欄の字そのもの（`expires` は日付の欄の字）。**検査しない** —— 前後の空白を落とし、空の欄を
 * 送らないだけで、字の決まりは capture-ledger が 400 で言う（どの欄かは答えの `field`）。
 */
export const exemptionBody = (fields) => {
  const pathPattern = fields.pathPattern.trim();
  const expiresAt = expiresAtOf(fields.expires);
  return {
    orgId: fields.orgId,
    host: fields.host.trim(),
    ...(pathPattern !== "" && { pathPattern }),
    scope: fields.scope,
    appliesTo: fields.appliesTo,
    userAgent: fields.userAgent.trim(),
    reason: fields.reason.trim(),
    ...(expiresAt !== undefined && { expiresAt }),
    ...numberOf("dailyLimit", fields.dailyLimit),
    ...numberOf("linkLimit", fields.linkLimit),
  };
};

/**
 * capture-ledger が権限を決められなかったこと（authzdesk が答えない・混んでいる・設定が無い）の文。`state` は `/api/me` の
 * `robotsExemptions.state` の字。知らない字は「届かない」にする —— 見せない・書かせないとは言い切らない。
 */
const undecidedText = (state) =>
  state === "overloaded"
    ? t("exemptions.authz.overloaded")
    : state === "unconfigured"
      ? t("exemptions.authz.unconfigured")
      : t("exemptions.authz.unavailable");

/** 503 の本文の `code`（`authzUnavailable`・`authzOverloaded`・`authzUnconfigured`）を `undecidedText` の字に。ほかは undefined。 */
const UNDECIDED_CODES = { authzUnavailable: "unavailable", authzOverloaded: "overloaded", authzUnconfigured: "unconfigured" };
const undecidedOf = (answer) =>
  Object.hasOwn(UNDECIDED_CODES, answer?.code) ? undecidedText(UNDECIDED_CODES[answer.code]) : undefined;

/** 答えの文。決められなかった 503 は `code` で、ほかは capture-ledger の句（`errorText`）で。 */
const saidOf = (answer) => undecidedOf(answer) ?? errorText(answer) ?? t("common.noText");

/**
 * 断りの 1 行。capture-ledger の句は辞書に在れば訳し（`errorText`）、無ければ届いた字のまま。`named` は capture-ledger が
 * 名指した物で、文の後ろに添える。`status` が 0 なのは、workbench のサーバ自身に届かなかったとき。
 */
const refusedText = (status, answer, named) => {
  const said = saidOf(answer);
  if (status === 0) return t("common.unreachable", { said });
  return named === undefined
    ? t("exemptions.error.statusSaid", { status: String(status), said })
    : t("exemptions.error.statusSaidNamed", { status: String(status), said, named });
};

/**
 * 登録の答えの 1 行。断り（400・403・409）は、状態の数と capture-ledger の句の文で言う。403 の句は、編集の権限が無い
 * （`no permission to edit robots exemptions`。CAPTURE-509 から。前の capture-ledger は `not an organization admin`）か、
 * 機械の主体か、ヘッダで名乗る capture-ledger。権限を決められなかった 503 は `code` で言う。400 は、どの欄かを `field` で
 * 返す（画面が、その欄の下に文を出す）。409 は、重なった行の番号か、そのホストの効いている行の User-Agent を後ろに添える。
 */
export const registerAnswer = (status, answer) => {
  if (status === 201) return { kind: "ok", text: t("exemptions.register.done", { id: String(answer.id) }) };
  const named =
    typeof answer.id === "string"
      ? t("exemptions.ref", { id: answer.id })
      : typeof answer.userAgent === "string"
        ? answer.userAgent
        : undefined;
  return {
    kind: "bad",
    text: refusedText(status, answer, named),
    ...(typeof answer.field === "string" && { field: answer.field }),
  };
};

/** 取り消しの答えの 1 行。 */
export const revokeAnswer = (status, answer) =>
  status === 200 ? { kind: "ok", text: t("exemptions.revoke.done") } : { kind: "bad", text: refusedText(status, answer) };

/** エンドポイントの無い capture-ledger の 404（Fastify の既定の形）か。capture-ledger 自身の「見つからない」は `not found`。 */
export const noRoute = (status, body) => status === 404 && body?.error !== "not found";

/**
 * 一覧を読めなかったときの文。エンドポイントの無い capture-ledger（v0.116.0 より前）の 404 は、capture-ledger の
 * 「見つからない」（`not found`）と言い分ける。
 */
export const listError = (status, body) =>
  noRoute(status, body)
    ? t("exemptions.error.noRoute")
    : t("exemptions.error.statusSaid", { status: String(status), said: saidOf(body) });

/**
 * 一覧の答え。行が読めたら `{ rows }`、読めなければ `{ error, noRoute }`（文と、エンドポイントの無い capture-ledger か）。
 * **行の空（「まだありません」）は、行の並びの在る 200 だけ** —— 権限を決められなかった 503 は、見られる行が無いのとは違う。
 */
export const listAnswer = (status, body) =>
  status === 200 && Array.isArray(body?.exemptions)
    ? { rows: body.exemptions }
    : { error: listError(status, body), noRoute: noRoute(status, body) };

// ── 権限で出し分ける（CAPTURE-509 段 7b）──────────────────────────────

/** 名乗りの答え。`robotsExemptions` に、組織ごとの例外の閲覧（`view`）と編集（`edit`）が在る（capture-ledger の `api/me.ts`）。 */
export const ME_PATH = "/api/me";

/**
 * `GET /api/me` の答えから、例外の画面に何を出すか。`status` が undefined なのは、まだ読んでいない時（0 は workbench に
 * 届かなかった時）。返すのは:
 *
 * - `tab`: タブを出すか。隠すのは、見られる組織が 1 つも無いと**分かった**時だけ（決められない時は隠さない）
 * - `table`: 表（と空・番号の印の行）を出すか。見られる組織が無ければ、代わりに `note` の 1 行
 * - `editOrgs`: 登録と取り消しができる組織。空なら書き込みを出さない。**undefined は、権限の欄の無い capture-ledger**
 *   （CAPTURE-509 より前）—— 前のとおり名乗りの組織で欄とボタンを出し、断りは capture-ledger が書き込みの答えで言う
 * - `note`: 画面の上の 1 行（見られない・決められない・読めない）
 * - `formNote`: 登録の欄の代わりの 1 行（見られるが、どの組織も編集できない）
 * - `manage`: authzdesk の区分の画面へのリンクを出す組織と区分の名（`[{ org, area }]`。CAPTURE-522）。`/api/me` が
 *   `manage: true` と区分の名（`area`）を返した組織だけ —— authzdesk の区分の画面は、同じ `can_manage` で開ける人を決める。
 *   `manage` の無い capture-ledger（v0.123.0 まで）と、決められない・読めない時は空
 *
 * 押せないボタンを先に隠すだけで、守りではない —— 書き込みは capture-ledger が authzdesk に訊き直す（403・503 は答えの 1 行）。
 */
export const exemptionsAccess = (status, body) => {
  // 読む前と、サインインが切れた 401（workbench の答えで `login` を持つ。画面はサインインへ回る）は、まだ何も言わない。
  // 書き込みも、分かるまで出さない。`login` の無い 401（capture-ledger の断り）は、読めなかった 1 行にする
  if (status === undefined || (status === 401 && typeof body?.login === "string")) return { tab: true, table: true, editOrgs: [], manage: [] };
  if (status !== 200) {
    return { tab: true, table: true, editOrgs: [], manage: [], note: t("exemptions.access.meFailed", { said: refusedText(status, body ?? {}) }) };
  }
  const access = body?.robotsExemptions;
  if (access === undefined || access === null) return { tab: true, table: true, editOrgs: undefined, manage: [] };
  if (access.state !== "ok") return { tab: true, table: true, editOrgs: [], manage: [], note: undecidedText(access.state) };
  const orgs = Object.entries(access.organizations ?? {});
  const editOrgs = orgs.filter(([, can]) => can?.edit === true).map(([org]) => org);
  const manage = orgs
    .filter(([, can]) => can?.manage === true && typeof can.area === "string" && can.area !== "")
    .map(([org, can]) => ({ org, area: can.area }));
  if (!orgs.some(([, can]) => can?.view === true)) {
    return { tab: false, table: false, editOrgs: [], manage, note: t("exemptions.access.denied") };
  }
  return { tab: true, table: true, editOrgs, manage, ...(editOrgs.length === 0 && { formNote: t("exemptions.access.viewOnly") }) };
};

/**
 * authzdesk の区分の画面（`/area?name=<区分>`）の URL。`origin` は workbench が `/healthz` の `authzdeskOrigin` で配る
 * authzdesk の頭（`WORKBENCH_AUTHZDESK_URL`）。配らない workbench のサーバー（CAPTURE-522 より前）では undefined。区分の名は
 * `/` を含むので、authzdesk は道でなく query で受ける。
 */
export const manageHref = (origin, area) =>
  typeof origin === "string" && origin !== "" ? `${origin.replace(/\/+$/, "")}/area?name=${encodeURIComponent(area)}` : undefined;

/** 登録の欄で選べる組織。権限の欄の無い capture-ledger では、名乗りの組織（`groups`）のまま。 */
export const formOrgs = (access, groups) => access.editOrgs ?? groups;

/** その行に「取り消す」を出すか。効いている行で、行の組織を編集できる時だけ。 */
export const mayRevoke = (access, row) =>
  row.state === "active" && (access.editOrgs === undefined || access.editOrgs.includes(row.orgId));
