import assert from "node:assert/strict";
import test from "node:test";
import { merge } from "../scripts/merge-openapi.mjs";
import { loadLedger, source } from "../scripts/ledger-openapi.mjs";
import { SESSION_COOKIE } from "../src/auth.mjs";
import local from "../generated/workbench.openapi.json" with { type: "json" };
import spec from "../generated/openapi.json" with { type: "json" };

test("中継は Cookie を使い、ブラウザから運ばないヘッダと署名取得を含めない", () => {
  assert.deepEqual(spec.security, [{ workbenchSession: [] }]);
  assert.equal(
    spec.components.securitySchemes.workbenchSession.name,
    SESSION_COOKIE,
  );
  assert.deepEqual(spec.paths["/login"].get.security, []);
  assert(!JSON.stringify(spec).includes("SignArchive"));
  for (const [path, item] of Object.entries(spec.paths)) {
    for (const [method, op] of Object.entries(item)) {
      if (!path.startsWith("/api/")) continue;
      assert.equal(op.security, undefined);
      const headers = op.parameters
        .filter((p) => p.in === "header")
        .map((p) => p.name)
        .sort();
      const names = ["Accept-Language"];
      if (method === "post") names.push("Origin");
      if (op.operationId === "StartCrawl") names.push("Idempotency-Key");
      assert.deepEqual(headers, names.sort(), op.operationId);
      assert(op.responses[401].content["application/json"].schema.anyOf);
    }
  }
  assert.equal(
    spec.paths["/api/crawls"].post.responses[403].content["application/json"]
      .schema.anyOf.length,
    2,
  );
  assert(!spec.paths["/wacz/{id}/validate"].post.requestBody);
});

test("名前が同じ型を区別し、操作名の衝突と参照切れを拒む", () => {
  const input = loadLedger();
  const op = input.paths["/api/me"].get;
  const ref = op.responses[200].content["application/json"].schema;
  input.components.schemas.SignedInUser = { type: "integer" };
  ref.$ref = "#/components/schemas/SignedInUser";
  const { schemas } = merge(local, input, source().version).components;
  assert.equal(schemas.WorkbenchSignedInUser.type, "object");
  assert.equal(schemas.LedgerSignedInUser.type, "integer");
  op.operationId = "Login";
  assert.throws(() => merge(local, input, "test"), /operationId/);
  op.operationId = "GetMe";
  ref.$ref = "#/components/schemas/Missing";
  assert.throws(() => merge(local, input, "test"), /Missing/);
});
