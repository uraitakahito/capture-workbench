import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import { OPS, LOCALES, PROFILES, paramsFor } from "../src/wacz.mjs";
import { WRITE_LIMIT } from "../src/lib.mjs";
import { SESSION_COOKIE } from "../src/auth.mjs";
import spec from "../generated/workbench.openapi.json" with { type: "json" };

test("WACZ の全操作、問い合わせの必須項目と選択肢が実装と合う", () => {
  const paths = Object.keys(spec.paths).filter(p => p.startsWith("/wacz/"));
  assert.deepEqual(paths.sort(), OPS.map(op => "/wacz/{id}/" + op).sort());
  assert.deepEqual(spec.components.schemas.Locale.enum, LOCALES);
  assert.deepEqual(spec.components.schemas.ValidationProfile.enum, PROFILES);
  for (const op of OPS) {
    const method = op === "validate" ? "post" : "get";
    const {parameters} = spec.paths["/wacz/{id}/" + op][method];
    const query = parameters.filter(p => p.in === "query");
    const sample = {path:"a", from:0, n:0, count:1, offset:0, length:1, locale:"ja", profile:"spec"};
    assert.deepEqual(query.map(p => p.name).sort(), Object.keys(paramsFor(op, sample)).sort());
    for (const {name, required} of query) {
      const rest = {...sample};
      delete rest[name];
      if (required) assert.throws(() => paramsFor(op, rest));
      else assert.doesNotThrow(() => paramsFor(op, rest));
    }
  }
});

test("実際のサーバーの応答と認証用の見出しを照合する", async (t) => {
  // listen だけを止めて本物の要求ハンドラーを呼ぶ。外部の IdP は使わない。
  const settings = ["WORKBENCH_OIDC_ISSUER", "WORKBENCH_OIDC_CLIENT_ID", "WORKBENCH_PORT"];
  for (const key of settings) {
    const old = process.env[key];
    delete process.env[key];
    t.after(() => { if (old !== undefined) process.env[key] = old; });
  }
  const listen = t.mock.method(http.Server.prototype, "listen", function () { return this; });
  await import("../src/server.mjs");
  const server = listen.mock.calls[0].this;
  const request = (url, method = "GET") => new Promise(resolve => {
    const reply = {
      writeHead(status, headers) { this.status = status; this.headers = headers; },
      end(body) { resolve({status:this.status, headers:this.headers, body}); },
    };
    server.emit("request", {url, method, headers:{host:"127.0.0.1:7080"}}, reply);
  });
  const health = JSON.parse((await request("/healthz")).body);
  assert.deepEqual(Object.keys(health).sort(), [...spec.components.schemas.GetWorkbenchHealthResponseContent.required].sort());
  assert.equal(health.signedIn, null);
  assert.equal(health.writeLimit, WRITE_LIMIT);
  for (const [path,status] of [["/login",503],["/callback",400],["/logout",302]]) {
    const responses = spec.paths[path].get.responses;
    const reply = await request(path);
    assert.equal(reply.status,status);
    assert(responses[302].headers.Location);
    if (status === 302) {
      assert.equal(reply.headers.location, "/");
      assert(reply.headers["set-cookie"].startsWith(SESSION_COOKIE+"="));
      assert(responses[302].headers["Set-Cookie"]);
    } else {
      assert(responses[status].content[reply.headers["content-type"].split(";")[0]]);
    }
  }
  for (const op of OPS) {
    const method = op === "validate" ? "POST" : "GET";
    const reply = await request("/wacz/5b0c0003-6a1e-4000-8000-000000000003/"+op, method); // id は UUID の形だけを読む（CAPTURE-611）
    assert.equal(reply.status,op === "validate" ? 401 : 400);
    assert(spec.paths["/wacz/{id}/"+op][method.toLowerCase()].responses[reply.status]);
  }
});
