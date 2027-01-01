/**
 * 人の名乗り —— IdP のサインイン（authorization code と PKCE）と、そのトークンを持つセッション。
 *
 * ## 手元の IdP は Floci（Cognito を真似るもの）
 *
 * capture-ledger はトークンを Cognito の形で確かめる。workbench は人の代わりに capture-ledger を叩くので、
 * 人に IdP のサインインの画面を通ってもらい、戻ってきた code を access token に替えて持つ。
 * 手元の IdP は capture-ledger の compose の Floci で、`pnpm run idp:bootstrap` が workbench 用の
 * app client（public・戻り先 `http://127.0.0.1:7080/callback`）を作る（CAPTURE-185）。
 *
 * ## この repo は秘密を持たない
 *
 * app client は **public**（secret を持たない）で、code の横取りは PKCE が防ぐ。トークンはメモリの
 * セッションに置き、ブラウザには HttpOnly の cookie（セッションの ID）しか渡さない。
 * workbench を起こし直すとセッションは消え（`WORKBENCH_SESSION_FILE` が無ければ）、次の要求でサインインの画面へ回る。
 *
 * **dev だけの例外: セッションを file にも置く**（`sessionStoreFor`。CAPTURE-604）。手元ではバージョンを上げるたびに 7080 を
 * 起こし直すので、そのたびにサインインし直すことになっていた。`WORKBENCH_SESSION_FILE` があり、**IdP の issuer が
 * loopback の時だけ**、セッション（cookie の値と access token・refresh token）をその file に書き、起動の時に読み戻す
 * （読み戻した access token が切れていれば、今までどおり 401 で refresh token から取り直す）。file を作るのは
 * workbench だが、置き場を決めて渡すのは capture-ledger の `dev:up`（`.dev/` の下）で、repo には何も残らない。
 * issuer が loopback でない（本番の Cognito など）なら、変数があっても file を使わない。path が絶対でなくても使わない
 * （相対だと workbench の根から解かれ、この repo の中に token を書きうる）。
 *
 * ## サインアウトは IdP からも出る
 *
 * workbench のセッションを消すだけでは、IdP の側のサインイン（ブラウザの cookie）が残る —— 次の `/login` が
 * フォームを出さずに同じ名で戻ってきて、「サインアウト」を押しても変わらないように見える（t-6nje）。
 * だから `/logout` は、セッションを消した後に IdP の logout のエンドポイント（`logoutUrl`）へ回す。IdP は自分のサインインを
 * 消して、登録した戻り先（`/login`）へ戻し、人はサインインのフォームに着く。**戻り先は app client に登録が要る**
 * （Cognito の「許可するサインアウト URL」。手元は capture-ledger の `pnpm run idp:bootstrap` が登録する）——
 * IdP は、登録した物と 1 字でも違う戻り先を 400 で断る。
 *
 * ## 入出力
 *
 * IdP と話すのは `fetch` だけで、引数で受ける —— 試験は偽物を渡す（`test/auth.test.mjs`）。
 *
 * ## 失敗の文は、英語と日本語を並べる
 *
 * ここの失敗は `/login`・`/callback` の答えとして、画面の JS を通らずにブラウザへ直に出る。言語を選ぶ画面が
 * 無いので、辞書（`public/i18n/`）を使わずに「英語 / 日本語」と並べて書く。
 */
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute } from "node:path";

import { isBackPath } from "../public/paths.js";

/** セッションの cookie の名前。 */
export const SESSION_COOKIE = "workbench_session";

/** サインインの途中（authorize へ回してから callback に戻るまで）を覚えておく長さ。 */
const PENDING_MS = 10 * 60 * 1000;

/**
 * file に置いたセッションを読み戻す長さ。refresh token の寿命の既定（Floci・Cognito とも 30 日）で、起点はサインインの
 * 時刻（refresh で refresh token は入れ替わらない）。過ぎた行は、取り直せないので読まない。
 */
const FILED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
/** file に残すセッションの数（新しい方から）。ブラウザを閉じて cookie を失ったセッションの行を溜めない。 */
const FILED_KEEP = 10;

const base64url = (bytes) => Buffer.from(bytes).toString("base64url");

/** PKCE の verifier と、その S256 の challenge（RFC 7636）。 */
export const pkcePair = () => {
  const verifier = base64url(randomBytes(32));
  const challenge = base64url(createHash("sha256").update(verifier).digest());
  return { verifier, challenge };
};

/** `Cookie` の見出しから 1 つ読む。 */
export const cookieValue = (header, name) => {
  if (typeof header !== "string") return undefined;
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return undefined;
};

/** セッションの cookie。HttpOnly・SameSite=Lax（IdP から戻る GET には付く）。消すときは maxAge 0。 */
export const sessionCookie = (id, maxAge = undefined) =>
  `${SESSION_COOKIE}=${id}; Path=/; HttpOnly; SameSite=Lax${maxAge === undefined ? "" : `; Max-Age=${String(maxAge)}`}`;

/**
 * JWT の中身を読む（**検証しない**）。画面に「誰としてサインインしているか」を出すためだけに使う ——
 * 署名を確かめるのは、トークンを受ける capture-ledger。
 */
export const claimsOf = (jwt) => {
  try {
    return JSON.parse(Buffer.from(String(jwt).split(".")[1] ?? "", "base64url").toString("utf8"));
  } catch {
    return {};
  }
};

/** 画面に出す名乗り。Cognito の access token の `username` と `cognito:groups`。 */
export const whoOf = (accessToken) => {
  const claims = claimsOf(accessToken);
  return {
    user: typeof claims.username === "string" ? claims.username : String(claims.sub ?? "?"),
    groups: Array.isArray(claims["cognito:groups"]) ? claims["cognito:groups"].map(String) : [],
  };
};

/**
 * IdP の logout のエンドポイント。**discovery には載っていない**（Cognito も Floci も `end_session_endpoint` を出さない）ので、
 * authorize のエンドポイントから作る —— Cognito の形は `…/oauth2/authorize` と `…/logout`。その形でなければ undefined。
 */
export const logoutEndpoint = (authorize) => {
  let url;
  try {
    url = new URL(authorize);
  } catch {
    return undefined;
  }
  const tail = "/oauth2/authorize";
  if (!url.pathname.endsWith(tail) || url.search !== "" || url.hash !== "") return undefined;
  url.pathname = `${url.pathname.slice(0, -tail.length)}/logout`;
  return url.href;
};

/**
 * IdP とセッション。
 *
 * `store` は dev だけのセッションの置き場（`sessionStoreFor` が作る）。渡せば、その中身から始め、セッションが変わる
 * たびに `save` を呼ぶ。渡さなければメモリだけ。
 *
 * @param {{ issuer: string, clientId: string, redirectUri: string, fetch?: typeof fetch, now?: () => number,
 *   store?: { initial: Map<string, Session>, save: (sessions: Map<string, Session>) => void } }} options
 */
export const createAuth = ({ issuer, clientId, redirectUri, fetch: send = fetch, now = Date.now, store }) => {
  /** @type {Map<string, { verifier: string, at: number, back: string }>} state → verifier と戻り先 */
  const pending = new Map();
  /** @type {Map<string, Session>} */
  const sessions = new Map(store?.initial ?? []);
  const changed = () => store?.save(sessions);
  let discovery;

  const configured = issuer !== "" && clientId !== "";

  /** discovery を 1 度だけ読む（authorize と token のエンドポイント）。 */
  const endpoints = async () => {
    if (discovery !== undefined) return discovery;
    let res;
    try {
      res = await send(`${issuer}/.well-known/openid-configuration`);
    } catch (err) {
      const cause = err instanceof Error ? err.message : String(err);
      throw new Error(
        `Cannot reach ${issuer} (${cause}). Look at the IdP line of pnpm run dev:status in capture-ledger / ` +
          `${issuer} に届かない (${cause})。capture-ledger で pnpm run dev:status の IdP の行を見る`,
        { cause: err },
      );
    }
    if (!res.ok) {
      throw new Error(
        `The discovery of ${issuer} answered ${String(res.status)}. If the Floci pool was recreated, ` +
          "run pnpm run dev:up --from idp in capture-ledger / " +
          `${issuer} の discovery が ${String(res.status)} —— Floci のプールが作り直されたなら、` +
          "capture-ledger で pnpm run dev:up --from idp",
      );
    }
    const body = await res.json();
    if (typeof body.authorization_endpoint !== "string" || typeof body.token_endpoint !== "string") {
      throw new Error(
        `The discovery of ${issuer} has no authorization_endpoint or token_endpoint / ` +
          `${issuer} の discovery に authorization_endpoint か token_endpoint が無い`,
      );
    }
    discovery = {
      authorize: body.authorization_endpoint,
      token: body.token_endpoint,
      logout: logoutEndpoint(body.authorization_endpoint),
    };
    return discovery;
  };

  /**
   * サインインの画面の URL。state と verifier と、サインインの後に戻す画面の path（`back`）を覚える。
   * **戻り先は画面の path だけ**（`public/paths.js` の `isBackPath`）—— ほかは捨てて `/`（よそへ回さない・
   * `Location` に入れられない字を持ち込まない）。
   */
  const beginLogin = async (back) => {
    const { authorize } = await endpoints();
    for (const [state, entry] of pending) if (now() - entry.at > PENDING_MS) pending.delete(state);
    const state = base64url(randomBytes(16));
    const { verifier, challenge } = pkcePair();
    pending.set(state, { verifier, at: now(), back: isBackPath(back) ? back : "/" });
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: "openid",
      state,
      code_challenge: challenge,
      code_challenge_method: "S256",
    });
    return `${authorize}?${query.toString()}`;
  };

  const tokenRequest = async (params) => {
    const { token } = await endpoints();
    const res = await send(token, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: clientId, ...params }).toString(),
    });
    const text = await res.text();
    if (!res.ok) return { error: `${String(res.status)} ${text.slice(0, 200)}` };
    const body = JSON.parse(text);
    return typeof body.access_token === "string"
      ? { accessToken: body.access_token, refreshToken: body.refresh_token }
      : { error: "the token endpoint's answer has no access_token / token endpoint の答えに access_token が無い" };
  };

  /**
   * IdP から戻ってきた code をトークンに替え、セッションを作る。**state を照らす** ——
   * 知らない state（よそのページが作った callback・期限切れ・2 度目）は断る。
   *
   * @returns {Promise<{ session: string, back: string } | { error: string }>}
   */
  const finishLogin = async (code, state) => {
    const entry = typeof state === "string" ? pending.get(state) : undefined;
    if (entry === undefined || now() - entry.at > PENDING_MS) {
      return { error: "unknown state: sign in again (/login) / 知らない state —— サインインをやり直す (/login)" };
    }
    pending.delete(state); // 1 度だけ
    if (typeof code !== "string" || code === "") return { error: "no code / code が無い" };
    const tokens = await tokenRequest({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: entry.verifier,
    });
    if ("error" in tokens) {
      return { error: `could not exchange the code for a token / code をトークンに替えられない: ${tokens.error}` };
    }
    const session = base64url(randomBytes(24));
    sessions.set(session, { ...tokens, at: now() });
    changed();
    return { session, back: entry.back };
  };

  /** セッションのトークン。無ければ undefined。 */
  const tokenOf = (session) => (session === undefined ? undefined : sessions.get(session));

  /**
   * refresh token で取り直す。取れなければセッションを消す（次はサインインへ回る）。
   *
   * @returns {Promise<boolean>}
   */
  const refresh = async (session) => {
    const held = tokenOf(session);
    if (held?.refreshToken === undefined) {
      if (sessions.delete(session)) changed();
      return false;
    }
    const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: held.refreshToken });
    // 取り直しを待つ間にサインアウトされていたら、戻さない（戻すと file にも書き戻り、起こし直しを越えて残る）
    if (!sessions.has(session)) return false;
    if ("error" in tokens) {
      sessions.delete(session);
      changed();
      return false;
    }
    // Cognito は refresh token を入れ替えないことがある。来なければ前の物を使い続ける。
    // `at`（サインインの時刻）は替えない —— 入れ替わらない refresh token の寿命の起点だから。
    sessions.set(session, {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken ?? held.refreshToken,
      at: held.at,
    });
    changed();
    return true;
  };

  const logout = (session) => {
    if (session !== undefined && sessions.delete(session)) changed();
  };

  /**
   * IdP からも出るための URL（IdP の logout のエンドポイントに、client と、出た後の戻り先を付けた物）。作れなければ undefined。
   *
   * **discovery をまだ読んでいなければ、読みに行く** —— workbench を起こし直した直後の「サインアウト」も IdP へ回す
   * （読み済みの時だけ回す形だと、その時に限って元の「同じ名で入り直す」に戻る）。
   * 戻り先は `redirectUri` と同じ origin の `/login`。**query を足さない** —— IdP は登録した物と 1 字でも違えば断る。
   *
   * @returns {Promise<string | undefined>}
   */
  const logoutUrl = async () => {
    if (!configured) return undefined;
    const { logout: endpoint } = await endpoints();
    if (endpoint === undefined) return undefined;
    const query = new URLSearchParams({ client_id: clientId, logout_uri: new URL("/login", redirectUri).href });
    return `${endpoint}?${query.toString()}`;
  };

  return { configured, beginLogin, finishLogin, tokenOf, refresh, logout, logoutUrl };
};

/** @typedef {{ accessToken: string, refreshToken?: string, at: number }} Session セッション（`at` はサインインした時刻） */

/** loopback の host。`URL` の `hostname` は IPv6 を `[` `]` で囲んで返す。 */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** issuer が、この機械の中の IdP（手元の Floci）を指すか。読めない URL は指さない。 */
export const isLoopbackIssuer = (issuer) => {
  try {
    return LOOPBACK.has(new URL(issuer).hostname);
  } catch {
    return false;
  }
};

const ISSUER_KEY = "WORKBENCH_SESSIONS_ISSUER";
const CLIENT_KEY = "WORKBENCH_SESSIONS_CLIENT_ID";
/** セッションの行の頭。続く字がセッションの ID（base64url）。 */
const ROW = "S_";

/**
 * セッションの file（dev だけ）。形は `KEY=値` の行（capture-ledger の引き渡しファイルと同じ読み方。最初の `=` で切る）:
 *
 *   WORKBENCH_SESSIONS_ISSUER=<iss>
 *   WORKBENCH_SESSIONS_CLIENT_ID=<client>
 *   S_<セッションの ID>=<base64url の JSON { accessToken, refreshToken, at }>
 *
 * **読む**: issuer か client が今の設定と違えば、行を 1 つも読まない（プールを作り直した後の物で、取り直せない）。
 * `at` から 30 日を過ぎた行と、読めない行も飛ばす。**中身は出さない** —— 数だけを返す。
 * **書く**: 新しい方から 10 行を、隣の一時の file に 0600 で書いて `rename` する（書きかけを残さず、権限はいつも 0600。
 * 在る file の権限は `writeFileSync` の `mode` では替わらない）。書けなければ、セッションはメモリで続け、訳を 1 行出す。
 *
 * @param {string} path
 * @param {{ issuer: string, clientId: string, now?: () => number, warn?: (line: string) => void }} options
 */
export const sessionFile = (path, { issuer, clientId, now = Date.now, warn = (line) => process.stderr.write(line) }) => {
  const read = () => {
    /** @type {Map<string, Session>} */
    const sessions = new Map();
    let text;
    try {
      text = readFileSync(path, "utf8");
    } catch (err) {
      if (err?.code === "ENOENT") return { sessions, read: 0, dropped: 0 };
      warn(`session の file を読めない（${String(err?.code ?? err)}）—— 空から始める: ${path}\n`);
      return { sessions, read: 0, dropped: 0 };
    }
    const values = new Map();
    const rows = [];
    for (const line of text.split("\n")) {
      if (line === "" || line.startsWith("#")) continue;
      const at = line.indexOf("=");
      if (at <= 0) continue;
      const key = line.slice(0, at);
      if (key.startsWith(ROW)) rows.push([key.slice(ROW.length), line.slice(at + 1)]);
      else values.set(key, line.slice(at + 1));
    }
    if (values.get(ISSUER_KEY) !== issuer || values.get(CLIENT_KEY) !== clientId) {
      return { sessions, read: 0, dropped: rows.length };
    }
    let dropped = 0;
    for (const [id, encoded] of rows) {
      let entry;
      try {
        entry = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
      } catch {
        entry = undefined;
      }
      const usable =
        id !== "" &&
        typeof entry?.accessToken === "string" &&
        (entry.refreshToken === undefined || typeof entry.refreshToken === "string") &&
        typeof entry.at === "number" &&
        now() - entry.at <= FILED_MAX_AGE_MS;
      if (usable) {
        sessions.set(id, { accessToken: entry.accessToken, refreshToken: entry.refreshToken, at: entry.at });
      } else {
        dropped += 1;
      }
    }
    return { sessions, read: sessions.size, dropped };
  };

  /** @param {Map<string, Session>} sessions */
  const save = (sessions) => {
    const kept = [...sessions].sort(([, a], [, b]) => b.at - a.at).slice(0, FILED_KEEP);
    const text =
      "# capture-workbench のセッション（dev だけ・CAPTURE-604）。cookie の値と token が載る —— 開かない・写さない\n" +
      `${ISSUER_KEY}=${issuer}\n${CLIENT_KEY}=${clientId}\n` +
      kept
        .map(([id, { accessToken, refreshToken, at }]) =>
          `${ROW}${id}=${Buffer.from(JSON.stringify({ accessToken, refreshToken, at })).toString("base64url")}\n`,
        )
        .join("");
    // 一時の名も .env で終える —— 在る間も、開かない決まりと Read の deny（`.dev/*.env`）が当たる
    const temporary = `${path}.${String(process.pid)}.tmp.env`;
    try {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(temporary, text, { mode: 0o600 });
      renameSync(temporary, path);
    } catch (err) {
      rmSync(temporary, { force: true });
      warn(`session の file に書けない（${String(err?.code ?? err)}）—— メモリで続ける: ${path}\n`);
    }
  };

  return { read, save };
};

/**
 * dev だけのセッションの置き場を決める。**dev だけに効く、を持つのはここ**（server.mjs はこれを呼ぶだけ）:
 * `file` が空なら置き場は無い。**issuer が loopback でなければ、`file` があっても置き場を作らない**（本番の Cognito では、
 * 誤って変数が渡ってもメモリだけ）。`file` が絶対の path でなくても作らない（相対は workbench の根から解かれ、
 * この repo の中に token を書きうる。capture-ledger の `dev:up` は絶対の path を渡す）。返す `note` は起動の行に足す字（中身は載せず、数だけ）。
 *
 * @param {{ file: string, issuer: string, clientId: string, now?: () => number, warn?: (line: string) => void }} options
 * @returns {{ store: { initial: Map<string, Session>, save: (sessions: Map<string, Session>) => void } | undefined, note: string }}
 */
export const sessionStoreFor = ({ file, issuer, clientId, now, warn }) => {
  if (file === "") return { store: undefined, note: "session: メモリだけ" };
  if (!isLoopbackIssuer(issuer)) {
    return {
      store: undefined,
      note: "session: メモリだけ（WORKBENCH_SESSION_FILE があるが、issuer が loopback でないので file を使わない）",
    };
  }
  if (!isAbsolute(file)) {
    return {
      store: undefined,
      note: "session: メモリだけ（WORKBENCH_SESSION_FILE が絶対の path でないので file を使わない）",
    };
  }
  const { read, save } = sessionFile(file, { issuer, clientId, now, warn });
  const { sessions, read: count, dropped } = read();
  return {
    store: { initial: sessions, save },
    note: `session: file ${file}（dev・読んだ ${String(count)}・捨てた ${String(dropped)}）`,
  };
};
