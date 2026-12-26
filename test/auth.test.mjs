/**
 * 人の名乗り（`src/auth.mjs`）。IdP は偽物を渡す —— 本物の Floci での往復は capture-ledger の dev:up の上で見る。
 *
 * 見るのは、よそのページが作った戻りを断るか（state）、code を替えるときに PKCE の verifier を
 * 正しく渡すか、取り直しに失敗したらセッションを消すか。
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";

import {
  claimsOf,
  cookieValue,
  createAuth,
  isLoopbackIssuer,
  logoutEndpoint,
  pkcePair,
  sessionCookie,
  sessionFile,
  sessionStoreFor,
  whoOf,
} from "../src/auth.mjs";

const ISSUER = "http://idp.test:4566/us-east-1_example";
const jwt = (claims) =>
  `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

/** 偽の IdP。discovery と token endpoint に答え、token endpoint への頼みを記録する。 */
const fakeIdp = ({
  token = () => ({ status: 200, body: { access_token: "access-1", refresh_token: "refresh-1" } }),
  authorize = "http://idp.test:4566/cognito-idp/oauth2/authorize",
} = {}) => {
  const seen = [];
  const send = async (url, init = {}) => {
    if (url === `${ISSUER}/.well-known/openid-configuration`) {
      return new Response(
        JSON.stringify({
          issuer: ISSUER,
          authorization_endpoint: authorize,
          token_endpoint: "http://idp.test:4566/cognito-idp/oauth2/token",
        }),
      );
    }
    if (url === "http://idp.test:4566/cognito-idp/oauth2/token") {
      const params = Object.fromEntries(new URLSearchParams(String(init.body)));
      seen.push(params);
      const answer = token(params);
      return new Response(JSON.stringify(answer.body), { status: answer.status });
    }
    return new Response("not found", { status: 404 });
  };
  return { send, seen };
};

const setup = (idp = fakeIdp()) => ({
  idp,
  auth: createAuth({
    issuer: ISSUER,
    clientId: "web-client",
    redirectUri: "http://127.0.0.1:7080/callback",
    fetch: idp.send,
  }),
});

test("PKCE の challenge は verifier の SHA-256 (base64url)", () => {
  const { verifier, challenge } = pkcePair();
  assert.equal(challenge, createHash("sha256").update(verifier).digest("base64url"));
  assert.ok(verifier.length >= 43, "RFC 7636 の最短は 43 字");
});

test("サインインの画面の URL に、client・戻り先・state・S256 の challenge を載せる", async () => {
  const { auth } = setup();
  const url = new URL(await auth.beginLogin());
  assert.equal(url.origin + url.pathname, "http://idp.test:4566/cognito-idp/oauth2/authorize");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("client_id"), "web-client");
  assert.equal(url.searchParams.get("redirect_uri"), "http://127.0.0.1:7080/callback");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.ok((url.searchParams.get("state") ?? "").length > 0);
});

test("戻ってきた code を、覚えた verifier で替え、セッションを作る", async () => {
  const { auth, idp } = setup();
  const url = new URL(await auth.beginLogin());
  const done = await auth.finishLogin("the-code", url.searchParams.get("state"));
  assert.ok("session" in done);
  const [sent] = idp.seen;
  assert.equal(sent.grant_type, "authorization_code");
  assert.equal(sent.code, "the-code");
  assert.equal(sent.client_id, "web-client");
  assert.equal(sent.redirect_uri, "http://127.0.0.1:7080/callback");
  // verifier は、URL に載せた challenge の元でなければならない
  assert.equal(
    createHash("sha256").update(sent.code_verifier).digest("base64url"),
    url.searchParams.get("code_challenge"),
  );
  assert.equal(auth.tokenOf(done.session)?.accessToken, "access-1");
});

test("知らない state の戻りは断り、IdP に code を送らない", async () => {
  const { auth, idp } = setup();
  await auth.beginLogin();
  const done = await auth.finishLogin("the-code", "made-up-state");
  assert.ok("error" in done);
  assert.deepEqual(idp.seen, []);
});

test("同じ state の 2 度目の戻りは断る", async () => {
  const { auth } = setup();
  const state = new URL(await auth.beginLogin()).searchParams.get("state");
  assert.ok("session" in (await auth.finishLogin("c1", state)));
  assert.ok("error" in (await auth.finishLogin("c2", state)));
});

test("IdP が code を断れば、セッションを作らない", async () => {
  const { auth } = setup(fakeIdp({ token: () => ({ status: 400, body: { error: "invalid_grant" } }) }));
  const state = new URL(await auth.beginLogin()).searchParams.get("state");
  const done = await auth.finishLogin("bad", state);
  assert.ok("error" in done);
  assert.match(done.error, /invalid_grant/);
});

test("refresh token で取り直す。断られたらセッションを消す", async () => {
  let answer = { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1" } };
  const { auth, idp } = setup(fakeIdp({ token: () => answer }));
  const state = new URL(await auth.beginLogin()).searchParams.get("state");
  const { session } = await auth.finishLogin("c", state);

  answer = { status: 200, body: { access_token: "access-2" } };
  assert.equal(await auth.refresh(session), true);
  assert.equal(auth.tokenOf(session)?.accessToken, "access-2");
  // refresh token が来なければ、前の物を使い続ける
  assert.equal(auth.tokenOf(session)?.refreshToken, "refresh-1");
  assert.equal(idp.seen.at(-1)?.grant_type, "refresh_token");

  answer = { status: 400, body: { error: "invalid_grant" } };
  assert.equal(await auth.refresh(session), false);
  assert.equal(auth.tokenOf(session), undefined);
});

test("セッションの無い取り直しは、IdP に訊かずに false", async () => {
  const { auth, idp } = setup();
  assert.equal(await auth.refresh("nobody"), false);
  assert.deepEqual(idp.seen, []);
});

test("サインアウトでセッションが消える", async () => {
  const { auth } = setup();
  const state = new URL(await auth.beginLogin()).searchParams.get("state");
  const { session } = await auth.finishLogin("c", state);
  auth.logout(session);
  assert.equal(auth.tokenOf(session), undefined);
});

test("IdP の logout のエンドポイントは、authorize のエンドポイントから作る（discovery には載っていない）", () => {
  // 手元の Floci と、本物の Cognito（ドメインの直下）
  assert.equal(logoutEndpoint("http://idp.test:4566/cognito-idp/oauth2/authorize"), "http://idp.test:4566/cognito-idp/logout");
  assert.equal(
    logoutEndpoint("https://example.auth.us-east-1.amazoncognito.com/oauth2/authorize"),
    "https://example.auth.us-east-1.amazoncognito.com/logout",
  );
  // その形でなければ作らない（よその IdP のエンドポイントを当て推量で叩かない）
  for (const other of ["http://idp.test/authorize", "http://idp.test/oauth2/authorize/", "http://idp.test/oauth2/authorize?x=1", "nope", ""]) {
    assert.equal(logoutEndpoint(other), undefined, other);
  }
});

test("IdP からも出る URL は、client と、登録した戻り先（/login）だけを載せる —— 1 字でも違えば IdP が断る", async () => {
  const { auth } = setup();
  const url = new URL(await auth.logoutUrl());
  assert.equal(url.origin + url.pathname, "http://idp.test:4566/cognito-idp/logout");
  // 並びも数も決める: 足した query は、Cognito では無視され、戻り先に付ければ 400
  assert.deepEqual([...url.searchParams], [
    ["client_id", "web-client"],
    ["logout_uri", "http://127.0.0.1:7080/login"],
  ]);
});

test("IdP からも出る URL は、discovery をまだ読んでいなくても作る（起こし直した直後のサインアウト）", async () => {
  let reads = 0;
  const idp = fakeIdp();
  const auth = createAuth({
    issuer: ISSUER,
    clientId: "web-client",
    redirectUri: "http://127.0.0.1:7080/callback",
    fetch: (url, init) => {
      if (String(url).endsWith("/.well-known/openid-configuration")) reads += 1;
      return idp.send(url, init);
    },
  });
  assert.match(await auth.logoutUrl(), /\/cognito-idp\/logout\?/);
  assert.equal(reads, 1, "サインインを 1 度もしていない auth が、discovery を読みに行った");
});

test("IdP からも出る URL は、戻り先の port を workbench の戻り先（/callback）に合わせる", async () => {
  const idp = fakeIdp();
  const auth = createAuth({ issuer: ISSUER, clientId: "web-client", redirectUri: "http://127.0.0.1:7999/callback", fetch: idp.send });
  assert.equal(new URL(await auth.logoutUrl()).searchParams.get("logout_uri"), "http://127.0.0.1:7999/login");
});

test("IdP の logout のエンドポイントを作れなければ undefined、discovery に届かなければ投げる（どちらも server が / へ回す）", async () => {
  const { auth: odd } = setup(fakeIdp({ authorize: "http://idp.test/authorize" }));
  assert.equal(await odd.logoutUrl(), undefined);
  const down = createAuth({
    issuer: ISSUER,
    clientId: "web-client",
    redirectUri: "http://127.0.0.1:7080/callback",
    fetch: async () => {
      throw new Error("ECONNREFUSED");
    },
  });
  await assert.rejects(down.logoutUrl(), /ECONNREFUSED/);
  // IdP の設定が無ければ、discovery も読まない
  assert.equal(await createAuth({ issuer: "", clientId: "", redirectUri: "http://127.0.0.1:7080/callback" }).logoutUrl(), undefined);
});

test("設定が無ければ configured は false", () => {
  assert.equal(createAuth({ issuer: "", clientId: "x", redirectUri: "r" }).configured, false);
  assert.equal(createAuth({ issuer: ISSUER, clientId: "", redirectUri: "r" }).configured, false);
});

test("cookie を読む・書く", () => {
  assert.equal(cookieValue("a=1; workbench_session=abc; b=2", "workbench_session"), "abc");
  assert.equal(cookieValue(undefined, "workbench_session"), undefined);
  assert.match(sessionCookie("abc"), /^workbench_session=abc; Path=\/; HttpOnly; SameSite=Lax$/);
  assert.match(sessionCookie("", 0), /Max-Age=0$/);
});

test("画面に出す名乗りは username と cognito:groups (検証はしない —— するのは capture-ledger)", () => {
  assert.deepEqual(whoOf(jwt({ username: "alice", "cognito:groups": ["acme"] })), {
    user: "alice",
    groups: ["acme"],
  });
  assert.deepEqual(whoOf(jwt({ sub: "s-1" })), { user: "s-1", groups: [] });
  assert.deepEqual(claimsOf("not-a-jwt"), {});
});

test("サインインの後に、覚えた戻り先（画面の path）へ戻す。符号は解かずにそのまま", async () => {
  for (const back of [
    "/crawls/5b0c0003-6a1e-4000-8000-000000000003?from=ai",
    "/search?q=%E6%97%A5%E6%9C%AC",
    "/history/https%3A%2F%2Fsandbox.test%2Fpricing",
  ]) {
    const { auth } = setup();
    const state = new URL(await auth.beginLogin(back)).searchParams.get("state");
    const done = await auth.finishLogin("c", state);
    assert.equal(done.back, back);
  }
});

test("戻り先が画面の path でなければ、捨てて / に戻す（よそへ回さない・Location に入れられない字を持ち込まない）", async () => {
  for (const back of [undefined, "", "//evil.test/", "https://evil.test/", "/logout", "/crawls\r\nx", "/search?q=日本"]) {
    const { auth } = setup();
    const state = new URL(await auth.beginLogin(back)).searchParams.get("state");
    const done = await auth.finishLogin("c", state);
    assert.equal(done.back, "/", String(back));
  }
});

test("戻り先は IdP へ送らない（state と一緒に workbench が覚えるだけ）", async () => {
  const { auth } = setup();
  const url = await auth.beginLogin("/crawls?from=ai");
  assert.equal(url.includes("crawls"), false);
});

// ── dev だけのセッションの file（CAPTURE-604） ─────────────────────────────────────

/** 手元の Floci の形の issuer（loopback）。偽の IdP の discovery は ISSUER で答えるので、試験の往復は ISSUER で回す */
const LOCAL_ISSUER = "http://127.0.0.1:4566/us-east-1_example";
const freshFile = () => join(mkdtempSync(join(tmpdir(), "workbench-sessions-")), "sessions.env");
const quiet = () => {};

/** file の置き場を付けた auth（issuer の照らしは sessionFile が見るので、往復は偽の IdP の ISSUER のまま） */
const withFile = (path, { idp = fakeIdp(), now = Date.now } = {}) => {
  const { read, save } = sessionFile(path, { issuer: ISSUER, clientId: "web-client", now, warn: quiet });
  const { sessions } = read();
  return {
    idp,
    auth: createAuth({
      issuer: ISSUER,
      clientId: "web-client",
      redirectUri: "http://127.0.0.1:7080/callback",
      fetch: idp.send,
      now,
      store: { initial: sessions, save },
    }),
  };
};

const signIn = async (auth) => {
  const url = new URL(await auth.beginLogin());
  const done = await auth.finishLogin("the-code", url.searchParams.get("state"));
  assert.ok("session" in done);
  return done.session;
};

/** file の行の数（中身は見ない） */
const rowsOf = (path) => readFileSync(path, "utf8").split("\n").filter((line) => line.startsWith("S_")).length;

test("サインインで file に 1 行書き、権限は 0600", async () => {
  const path = freshFile();
  const { auth } = withFile(path);
  await signIn(auth);
  assert.equal(rowsOf(path), 1);
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("起こし直しの真似: 同じ file から作った 2 つ目が、同じセッションを持ち、refresh で続く", async () => {
  const path = freshFile();
  const first = withFile(path);
  const session = await signIn(first.auth);
  const idp = fakeIdp({ token: () => ({ status: 200, body: { access_token: "access-2" } }) });
  const second = withFile(path, { idp });
  assert.equal(second.auth.tokenOf(session)?.accessToken, "access-1");
  assert.equal(await second.auth.refresh(session), true);
  assert.equal(idp.seen[0]?.refresh_token, "refresh-1");
  assert.equal(second.auth.tokenOf(session)?.accessToken, "access-2");
  // refresh の後の 3 つ目も、新しい access token と前の refresh token を読む
  const third = withFile(path);
  assert.equal(third.auth.tokenOf(session)?.accessToken, "access-2");
  assert.equal(third.auth.tokenOf(session)?.refreshToken, "refresh-1");
});

test("サインアウトと refresh の失敗で、file の行も消える", async () => {
  const path = freshFile();
  const idp = fakeIdp({
    token: (params) =>
      params.grant_type === "refresh_token"
        ? { status: 400, body: { error: "invalid_grant" } }
        : { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1" } },
  });
  const { auth } = withFile(path, { idp });
  const a = await signIn(auth);
  const b = await signIn(auth);
  assert.equal(rowsOf(path), 2);
  auth.logout(a);
  assert.equal(rowsOf(path), 1);
  assert.equal(await auth.refresh(b), false);
  assert.equal(rowsOf(path), 0);
});

test("issuer か client が違う file は 1 行も読まない（プールを作り直した後）", async () => {
  const path = freshFile();
  await signIn(withFile(path).auth);
  const other = sessionFile(path, { issuer: `${ISSUER}-new`, clientId: "web-client", warn: quiet }).read();
  assert.deepEqual({ read: other.read, dropped: other.dropped }, { read: 0, dropped: 1 });
  const otherClient = sessionFile(path, { issuer: ISSUER, clientId: "other", warn: quiet }).read();
  assert.equal(otherClient.read, 0);
});

test("サインインから 30 日を過ぎた行と、読めない行は読まない", async () => {
  const path = freshFile();
  let clock = Date.parse("2026-12-01T00:00:00Z");
  const now = () => clock;
  await signIn(withFile(path, { now }).auth);
  writeFileSync(path, `${readFileSync(path, "utf8")}S_broken=not-json\nS_=x\n`);
  clock += 30 * 24 * 60 * 60 * 1000;
  assert.deepEqual(
    (({ read, dropped }) => ({ read, dropped }))(sessionFile(path, { issuer: ISSUER, clientId: "web-client", now, warn: quiet }).read()),
    { read: 1, dropped: 2 },
    "ちょうど 30 日は読む。JSON でない行と、ID の空の行は捨てる",
  );
  clock += 1;
  assert.equal(sessionFile(path, { issuer: ISSUER, clientId: "web-client", now, warn: quiet }).read().read, 0);
});

test("file に残すのは新しい方から 10 行（11 行目で最も古い行が落ちる）", async () => {
  const path = freshFile();
  let clock = 1_000_000;
  const { auth } = withFile(path, { now: () => clock });
  const first = await signIn(auth);
  for (let i = 0; i < 10; i += 1) {
    clock += 1000;
    await signIn(auth);
  }
  assert.equal(rowsOf(path), 10);
  assert.equal(withFile(path, { now: () => clock }).auth.tokenOf(first), undefined);
});

test("file が無ければ空から始める", () => {
  const read = sessionFile(freshFile(), { issuer: ISSUER, clientId: "web-client", warn: quiet }).read();
  assert.deepEqual({ size: read.sessions.size, read: read.read, dropped: read.dropped }, { size: 0, read: 0, dropped: 0 });
});

test("loopback の issuer を見分ける", () => {
  for (const issuer of [LOCAL_ISSUER, "http://localhost:4566/p", "http://[::1]:4566/p"]) {
    assert.equal(isLoopbackIssuer(issuer), true, issuer);
  }
  for (const issuer of [
    "https://cognito-idp.ap-northeast-1.amazonaws.com/ap-northeast-1_example",
    "http://127.0.0.1.idp.test/p",
    "http://192.168.1.10:4566/p",
    "",
    "not a url",
  ]) {
    assert.equal(isLoopbackIssuer(issuer), false, issuer);
  }
});

test("dev だけ: issuer が loopback でなければ、WORKBENCH_SESSION_FILE があっても置き場を作らず、file も作らない", async () => {
  const path = freshFile();
  const chosen = sessionStoreFor({
    file: path,
    issuer: "https://cognito-idp.ap-northeast-1.amazonaws.com/ap-northeast-1_example",
    clientId: "web-client",
    warn: quiet,
  });
  assert.equal(chosen.store, undefined);
  assert.match(chosen.note, /loopback でない/);
  const idp = fakeIdp();
  const auth = createAuth({
    issuer: ISSUER,
    clientId: "web-client",
    redirectUri: "http://127.0.0.1:7080/callback",
    fetch: idp.send,
    store: chosen.store,
  });
  await signIn(auth);
  assert.throws(() => statSync(path), { code: "ENOENT" });
});

test("WORKBENCH_SESSION_FILE が無ければ置き場は無い（今のまま、メモリだけ）", () => {
  const chosen = sessionStoreFor({ file: "", issuer: LOCAL_ISSUER, clientId: "web-client" });
  assert.equal(chosen.store, undefined);
  assert.equal(chosen.note, "session: メモリだけ");
});

test("loopback の issuer と file があれば置き場を作り、起動の行は数だけを言う（中身を載せない）", async () => {
  const path = freshFile();
  const write = sessionFile(path, { issuer: LOCAL_ISSUER, clientId: "web-client", warn: quiet });
  write.save(new Map([["s1", { accessToken: "secret-access", refreshToken: "secret-refresh", at: Date.now() }]]));
  const chosen = sessionStoreFor({ file: path, issuer: LOCAL_ISSUER, clientId: "web-client", warn: quiet });
  assert.notEqual(chosen.store, undefined);
  assert.equal(chosen.store?.initial.get("s1")?.accessToken, "secret-access");
  assert.equal(chosen.note, `session: file ${path}（dev・読んだ 1・捨てた 0）`);
  assert.doesNotMatch(chosen.note, /secret|s1/);
});

test("WORKBENCH_SESSION_FILE が絶対の path でなければ置き場を作らない（相対は workbench の根から解かれ、repo の中に token を書きうる）", () => {
  const chosen = sessionStoreFor({ file: ".dev/workbench-sessions.env", issuer: LOCAL_ISSUER, clientId: "web-client", warn: quiet });
  assert.equal(chosen.store, undefined);
  assert.match(chosen.note, /絶対の path でない/);
});

test("refresh しても、行の時刻はサインインの時刻のまま（refresh token は入れ替わらないので、30 日の起点を動かさない）", async () => {
  const path = freshFile();
  const day = 24 * 60 * 60 * 1000;
  let clock = Date.parse("2026-12-01T00:00:00Z");
  const now = () => clock;
  const idp = fakeIdp({
    token: (params) =>
      params.grant_type === "refresh_token"
        ? { status: 200, body: { access_token: "access-2" } }
        : { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1" } },
  });
  const { auth } = withFile(path, { idp, now });
  const session = await signIn(auth);
  clock += 29 * day;
  assert.equal(await auth.refresh(session), true);
  clock += day + 1;
  assert.equal(sessionFile(path, { issuer: ISSUER, clientId: "web-client", now, warn: quiet }).read().read, 0);
});

test("refresh の答えを待つ間にサインアウトしたら、セッションを戻さず、file にも書き戻さない", async () => {
  const path = freshFile();
  let release;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const base = fakeIdp();
  const send = async (url, init = {}) => {
    if (String(init.body ?? "").includes("grant_type=refresh_token")) {
      await held;
      return new Response(JSON.stringify({ access_token: "access-2" }));
    }
    return base.send(url, init);
  };
  const { auth } = withFile(path, { idp: { send, seen: base.seen } });
  const session = await signIn(auth);
  const refreshing = auth.refresh(session);
  auth.logout(session);
  release();
  assert.equal(await refreshing, false);
  assert.equal(auth.tokenOf(session), undefined);
  assert.equal(rowsOf(path), 0);
});

test("書けなければ一時の file を残さない（token が載るので）", () => {
  const dir = mkdtempSync(join(tmpdir(), "workbench-sessions-"));
  const lines = [];
  // path が folder を指す —— 一時の file は書けるが、rename が落ちる
  sessionFile(dir, { issuer: ISSUER, clientId: "web-client", warn: (line) => lines.push(line) }).save(
    new Map([["s1", { accessToken: "a", refreshToken: "r", at: Date.now() }]]),
  );
  assert.equal(lines.length, 1);
  assert.deepEqual(readdirSync(dirname(dir)).filter((name) => name.startsWith(`${basename(dir)}.`)), []);
});
