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
const spec =
  source === "--published"
    ? JSON.parse(await get(published))
    : source
      ? JSON.parse(readFileSync(source, "utf8"))
      : loadLedger();
const writes = [...relayOperations(spec)]
  .filter((op) => op.method === "post")
  .map((op) => op.path);
assert(writes.length > 0);
for (const locale of ["", "ja/"]) {
  const reference = root + locale + "api-reference/";
  const content = readFileSync(
    "docs-site/src/content/docs/" + locale + "routes.md",
    "utf8",
  );
  const html = readFileSync(
    "docs-site/dist/" + locale + "routes/index.html",
    "utf8",
  );
  assert(html.includes('href="' + reference + '"'), reference);
  if (source === "--published")
    assert((await get(reference)).includes('id="redoc-container"'), reference);
  const documented = [];
  const linked = new Set();
  for (const [, method, route, href] of content.matchAll(
    /^\| \[`(GET|POST) (\/api\/[^\x60]+)`\]\(([^)]+)\)/gm,
  )) {
    const path = route.replace(/:(\w+)/g, "{$1}");
    const op = spec.paths[path]?.[method.toLowerCase()];
    assert(op?.operationId, method + " " + path);
    assert.equal(href, reference + "#operation/" + op.operationId);
    assert(html.includes('href="' + href + '"'), href);
    linked.add(op.operationId);
    if (method === "POST") documented.push(path);
  }
  assert(linked.has("GetScreenshot"), "WebP");
  for (const [, href] of html.matchAll(
    /href="(https:\/\/uraitakahito\.github\.io\/capture-ledger\/(?:ja\/)?api-reference\/[^"]*)"/g,
  )) {
    assert(
      href === reference ||
        (href.startsWith(reference + "#operation/") &&
          linked.has(href.split("#operation/")[1])),
      href,
    );
  }
  assert.deepEqual(documented.sort(), writes.sort());
  console.log(reference, documented.length, "POST");
}
