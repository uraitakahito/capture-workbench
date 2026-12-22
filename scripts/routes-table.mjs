// daemon 側の列と各言語の説明は手書き。workbench 側の列は Smithy から再生成する。
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { OPS } from "../src/wacz.mjs";

const { paths } = JSON.parse(readFileSync("generated/workbench.openapi.json"));
for (const locale of ["", "ja/"]) {
  const file = "docs-site/src/content/docs/" + locale + "routes.md";
  const original = readFileSync(file, "utf8");
  const seen = [];
  const result = original.replace(
    /^\| [^|]+ (\| `POST \/([a-z/]+)` \|)/gm,
    (_, daemon, name) => {
      seen.push(name);
      const path = "/wacz/{id}/" + name;
      const entries = Object.entries(paths[path]);
      assert.equal(entries.length, 1, path);
      const [[method, op]] = entries;
      const query = op.parameters.filter((p) => p.in === "query")
        .map((p) => p.name + "=").join("&");
      const label = method.toUpperCase() + " " + path.replace("{id}", ":id") +
        (query ? "?" + query : "");
      return "| [`" + label + "`](/api-reference/#operation/" + op.operationId + ") " + daemon;
    },
  );
  assert.deepEqual(seen.sort(), [...OPS].sort(), file);
  if (process.argv.includes("--check"))
    assert(result === original, file + " を npm run docs:routes で更新してください");
  else writeFileSync(file, result);
}
