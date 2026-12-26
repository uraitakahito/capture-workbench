import assert from "node:assert/strict";
import {createServer} from "node:http";
import test from "node:test";
import {fetchRetrying, loadLedger, relayOperations, retrying} from "../scripts/ledger-openapi.mjs";

test("同じパスでも中継するメソッドだけを選び、内部操作を公開しない", () => {
  const spec = loadLedger();
  const ids = new Set([...relayOperations(spec)].map(({operation})=>operation.operationId));
  for (const name of ["StartCrawl","ListPages","RevokeExemption","SummarizeChanges","FixInlineScript"]) assert(ids.has(name),name);
  for (const name of ["ReportLevel","IndexCrawl","GetHealth","SignArchive","CreateReplayBundle","UploadArtifact"]) assert(!ids.has(name),name);
});

// 返す状態の列を順に返す 127.0.0.1 のサーバー（CAPTURE-608）。受けた数を数える。
const serve = async (statuses) => {
  const server = createServer((_, response) => {
    response.writeHead(statuses[Math.min(server.hits++, statuses.length - 1)]).end("{}");
  });
  server.hits = 0;
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {server, url: `http://127.0.0.1:${server.address().port}/openapi.json`};
};

test("一時の 503 は取り直し、3 度目の 200 を返す", async (t) => {
  const {server, url} = await serve([503, 503, 200]);
  t.after(() => server.close());
  t.mock.method(console, "warn", () => {});
  const response = await fetchRetrying(url, {delay: 0});
  assert.equal(response.status, 200);
  assert.equal(server.hits, 3);
});

test("4xx は取り直さずに返す", async (t) => {
  const {server, url} = await serve([404, 200]);
  t.after(() => server.close());
  assert.equal((await fetchRetrying(url, {delay: 0})).status, 404);
  assert.equal(server.hits, 1);
});

test("5xx が続けば attempts 回で諦めて投げる", async (t) => {
  const {server, url} = await serve([503]);
  t.after(() => server.close());
  t.mock.method(console, "warn", () => {});
  await assert.rejects(fetchRetrying(url, {attempts: 3, delay: 0}), /HTTP 503/);
  assert.equal(server.hits, 3);
});

test("同期で投げる手（git ls-remote）も取り直す", async (t) => {
  t.mock.method(console, "warn", () => {});
  let calls = 0;
  const value = await retrying(() => {
    if (++calls < 2) throw new Error("git が落ちた");
    return "ok";
  }, {delay: 0});
  assert.equal(value, "ok");
  assert.equal(calls, 2);
});
