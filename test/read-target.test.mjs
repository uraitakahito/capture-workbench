/**
 * 読み取りの中継の行き先の絞り（CAPTURE-610）を、本物の要求の処理（`server.mjs`）で見る。
 *
 * 形の照らしは `lib.test.mjs`（`isReadTarget`）が見る。ここで見るのは、振り分けが絞りを通すことと、通らない形が
 * **capture-ledger へ 1 本も届かない**こと。絞りが無いと、fetch が `..` を畳み、サインインした人のトークンを付けたまま
 * `/healthz` へ送る。
 *
 * サインインは、dev だけのセッションの file（`auth.mjs` の `sessionFile`）に 1 行置いて済ませる。IdP は引かない
 * （issuer は loopback の、誰も待ち受けない番地）。capture-ledger は、届いた要求を数える偽物。listen だけを止めて、
 * 要求の処理を直に呼ぶ（`workbench-contract.test.mjs` と同じ）。
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { SESSION_COOKIE } from "../src/auth.mjs";

const ISSUER = "http://127.0.0.1:9/idp";
const CLIENT = "workbench-test";
const SESSION = "read-target-session";
const TOKEN = "read-target-token";

/** 届いた要求を覚えて、いつも 200 の JSON で答える偽の capture-ledger。 */
const fakeLedger = async () => {
  /** @type {{ method: string, url: string, authorization: string | undefined }[]} */
  const asked = [];
  const server = http.createServer((request, reply) => {
    asked.push({ method: request.method ?? "", url: request.url ?? "", authorization: request.headers.authorization });
    reply.writeHead(200, { "content-type": "application/json; charset=utf-8" });
    reply.end(JSON.stringify({ ok: true }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const address = server.address();
  assert(address !== null && typeof address === "object");
  return { origin: `http://127.0.0.1:${String(address.port)}`, asked, close: () => server.close() };
};

/** サインインした人のセッションで、本物の要求の処理を呼べる workbench。 */
const workbench = async (t, ledgerOrigin) => {
  const dir = mkdtempSync(join(tmpdir(), "workbench-read-target-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "sessions.env");
  const row = Buffer.from(JSON.stringify({ accessToken: TOKEN, at: Date.now() })).toString("base64url");
  writeFileSync(file, `WORKBENCH_SESSIONS_ISSUER=${ISSUER}\nWORKBENCH_SESSIONS_CLIENT_ID=${CLIENT}\nS_${SESSION}=${row}\n`);

  const settings = {
    WORKBENCH_LEDGER_URL: ledgerOrigin,
    WORKBENCH_OIDC_ISSUER: ISSUER,
    WORKBENCH_OIDC_CLIENT_ID: CLIENT,
    WORKBENCH_SESSION_FILE: file,
    WORKBENCH_PORT: undefined,
  };
  for (const [key, value] of Object.entries(settings)) {
    const old = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (old === undefined) delete process.env[key];
      else process.env[key] = old;
    });
  }
  const listen = t.mock.method(http.Server.prototype, "listen", function () {
    return this;
  });
  await import("../src/server.mjs");
  const server = listen.mock.calls[0].this;
  listen.mock.restore();

  return (url, method = "GET") =>
    new Promise((resolve) => {
      const reply = {
        writeHead(status, headers) {
          this.status = status;
          this.headers = headers;
        },
        end(body) {
          resolve({ status: this.status, headers: this.headers, body: String(body ?? "") });
        },
      };
      server.emit(
        "request",
        { url, method, headers: { host: "127.0.0.1:7080", cookie: `${SESSION_COOKIE}=${SESSION}` } },
        reply,
      );
    });
};

test("読み取りの中継は、.. と % で /api の外へ化ける行き先を capture-ledger へ送らずに 400 で断る（CAPTURE-610）", async (t) => {
  const ledger = await fakeLedger();
  t.after(ledger.close);
  const ask = await workbench(t, ledger.origin);

  // 対照: 形の合う行き先は、その人のトークンを付けて、そのまま届く（サインインの用意が効いている印）
  const plain = await ask("/api/crawls?limit=1");
  assert.equal(plain.status, 200);
  assert.deepEqual(ledger.asked, [{ method: "GET", url: "/api/crawls?limit=1", authorization: `Bearer ${TOKEN}` }]);

  for (const url of [
    "/api/crawls/../../healthz",
    "/api/%2e%2e/healthz",
    "/api/crawls/.%2E/.%2E/healthz",
    "/api/crawls\\..\\..\\healthz",
    "/api/crawls%2f..%2f..%2fhealthz",
    "/api/",
  ]) {
    const refused = await ask(url);
    assert.equal(refused.status, 400, url);
    assert.match(refused.headers["content-type"], /^application\/json/u, url);
    assert.deepEqual(JSON.parse(refused.body), { error: "bad path" }, url); // capture-deck と同じ本文
  }
  // GET でない method は、形を見る前に 405（capture-deck と同じ順）。こちらも上流へは届かない
  assert.equal((await ask("/api/crawls/../../healthz", "HEAD")).status, 405);
  assert.equal(ledger.asked.length, 1, JSON.stringify(ledger.asked));
});
