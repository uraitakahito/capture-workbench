// PR では参照先を commit に固定し、公開時は Pages が実際に配っている仕様を照合する。
// 手元では node scripts/check-ledger-links.mjs ../capture-ledger/generated/openapi.json でも検査できる。
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadLedger, relayOperations } from "./ledger-openapi.mjs";

const root = "https://uraitakahito.github.io/capture-ledger/";
const published = root + "api-reference/capture-ledger.openapi.json";
const source = process.argv[2];
const get = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(url + " HTTP " + response.status);
  return response.text();
};
const pinned = loadLedger();
const spec = JSON.parse(readFileSync("generated/openapi.json"));
const upstream =
  source === "--published"
    ? JSON.parse(await get(published))
    : source ? JSON.parse(readFileSync(source, "utf8")) : pinned;
const writes = [];
for (const { method, path, operation } of relayOperations(pinned)) {
  const id = operation.operationId;
  assert.equal(upstream.paths[path]?.[method]?.operationId, id, path);
  assert.equal(spec.paths[path]?.[method]?.operationId, id, path);
  if (method === "post") writes.push(path);
}
assert(writes.length > 0);
const local = JSON.parse(readFileSync("generated/workbench.openapi.json"));
for (const locale of ["", "ja/"]) {
  const reference = "/capture-workbench/" + locale + "api-reference/";
  const content = readFileSync("docs-site/src/content/docs/" + locale + "routes.md", "utf8");
  const html = readFileSync("docs-site/dist/" + locale + "routes/index.html", "utf8");
  assert(html.includes('href="' + reference + '"'), reference);
  if (source === "--published") {
    const url = root + locale + "api-reference/";
    assert((await get(url)).includes('id="redoc-container"'), url);
  }
  const documented = [];
  const linked = new Set();
  for (const [, method, route, href] of content.matchAll(
    /\[`(GET|POST) (\/[^`]+)`\]\(([^)]+)\)/g,
  )) {
    const path = route.split("?")[0].replace(/:(\w+)/g, "{$1}");
    const id = spec.paths[path]?.[method.toLowerCase()]?.operationId;
    assert(id, method + " " + path);
    assert.equal(href, "/api-reference/#operation/" + id);
    assert(html.includes('href="' + reference + "#operation/" + id + '"'), href);
    linked.add(id);
    if (method === "POST" && path.startsWith("/api/")) documented.push(path);
  }
  assert(linked.has("GetScreenshot"), "WebP");
  for (const { operationId } of Object.values(local.paths).flatMap(Object.values))
    assert(linked.has(operationId), operationId);
  assert.deepEqual(documented.sort(), writes.sort());
  console.log(reference, linked.size, "links,", documented.length, "ledger POST");
}
