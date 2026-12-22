import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { loadLedger, source } from "./ledger-openapi.mjs";
import { merge } from "./merge-openapi.mjs";

const path = "generated/openapi.json";
const local = JSON.parse(
  readFileSync("generated/workbench.openapi.json", "utf8"),
);
const spec = merge(local, loadLedger(), source().version);
const json = JSON.stringify(spec, null, 2) + "\n";
if (process.argv[2] === "--write") writeFileSync(path, json);
else {
  assert(
    readFileSync(path, "utf8") === json,
    "npm run openapi:merge で統合仕様を更新してください",
  );
  if (process.argv[2] === "--diff") {
    const git = (...args) =>
      execFileSync("git", args, {
        encoding: "utf8",
        maxBuffer: 16 * 1024 * 1024,
      });
    const tag = process.env.SMITHY_DIFF_BASE ?? git("tag", "--sort=-version:refname", "-l", "v*").split(
      "\n",
    )[0];
    assert(tag, "リリースタグがありません");
    if (git("ls-tree", "--name-only", tag, path).trim()) {
      const old = JSON.parse(git("show", tag + ":" + path));
      // 型を緩める変更と厳しくする変更は、要求と応答で向きが反対になる。
      const checked = new Set();
      function compare(a, b, input, where) {
        if (!a || !b) return;
        if (a.$ref && b.$ref) {
          const key = JSON.stringify([a.$ref, b.$ref, input]);
          if (checked.has(key)) return;
          checked.add(key);
        }
        const resolve = (doc, x) =>
          x.$ref ? doc.components.schemas[x.$ref.split("/").pop()] : x;
        a = resolve(old, a);
        b = resolve(spec, b);
        assert.equal(b.type, a.type, where + " 型の変更");
        const required = input ? b : a,
          other = input ? a : b;
        for (const k of required.required ?? [])
          assert(other.required?.includes(k), where + " 必須条件の変更 " + k);
        if ((input && b.enum) || (!input && a.enum)) {
          assert(
            required.enum &&
              other.enum?.every((v) => required.enum.includes(v)),
            where + " 列挙値の変更",
          );
        }
        for (const [key, child] of Object.entries(a.properties ?? {})) {
          assert(b.properties?.[key], where + " 項目の削除 " + key);
          compare(child, b.properties[key], input, where + "." + key);
        }
        compare(a.items, b.items, input, where + "[]");
      }
      for (const [url, methods] of Object.entries(old.paths)) {
        for (const [method, before] of Object.entries(methods)) {
          const after = spec.paths[url]?.[method];
          assert.equal(
            after?.operationId,
            before.operationId,
            method + " " + url,
          );
          for (const p of after.parameters ?? [])
            if (p.required)
              assert(
                before.parameters?.some(
                  (q) => q.in === p.in && q.name === p.name && q.required,
                ),
                url + " 必須引数の追加 " + p.name,
              );
          assert(
            !after.requestBody?.required || before.requestBody?.required,
            url + " 本文の必須化",
          );
          for (const [mime, body] of Object.entries(
            before.requestBody?.content ?? {},
          )) {
            const next = after.requestBody?.content[mime];
            assert(next, url + " 要求形式の削除 " + mime);
            compare(body.schema, next.schema, true, url);
          }
          for (const [code, response] of Object.entries(before.responses)) {
            if (!/^[23]/.test(code)) continue;
            assert(after.responses[code], url + " 応答の削除 " + code);
            for (const [mime, body] of Object.entries(response.content ?? {})) {
              const next = after.responses[code].content?.[mime];
              assert(next, url + " 応答形式の削除 " + mime);
              compare(body.schema, next.schema, false, url);
            }
          }
        }
      }
    }
  }
}
console.log(
  Object.values(spec.paths).flatMap(Object.keys).length,
  "operations",
);
