import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { isWriteRoute } from "../src/lib.mjs";

export const directory = new URL(
  "../upstream/capture-ledger/",
  import.meta.url,
);
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
export const source = () =>
  JSON.parse(readFileSync(new URL("source.json", directory), "utf8"));
export const loadLedger = () => {
  const bytes = readFileSync(new URL("openapi.json", directory));
  assert.equal(
    digest(bytes),
    source().sha256,
    "capture-ledger の取得物と SHA-256 が一致しません",
  );
  return JSON.parse(bytes);
};

// パス変数を実際に通る形にして、サーバーと同じ条件で判定する。
export function* relayOperations(spec) {
  for (const [path, item] of Object.entries(spec.paths)) {
    if (!path.startsWith("/api/")) continue;
    if (item.get) yield { path, method: "get", operation: item.get };
    if (!item.post) continue;
    const samples = ["123", "00000000-0000-4000-8000-000000000000"];
    if (
      samples.some((id) =>
        isWriteRoute(
          path.replaceAll("{id}", id).replaceAll("{name}", "example"),
        ),
      )
    ) {
      yield { path, method: "post", operation: item.post };
    }
  }
}
