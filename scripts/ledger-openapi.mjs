import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { isWriteRoute } from "../src/lib.mjs";

export const directory = new URL(
  "../upstream/capture-ledger/",
  import.meta.url,
);
export const digest = (bytes) =>
  createHash("sha256").update(bytes).digest("hex");
// GitHub（raw.githubusercontent.com・github.io・git のエンドポイント）は一時の 5xx を返すことがあり、
// 1 度で落とすと CI がたまに落ちる（CAPTURE-608）。投げたら間を倍にして取り直し、
// attempts 回目も投げたらそのまま投げる。
export async function retrying(task, { attempts = 4, delay = 2000 } = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await task();
    } catch (error) {
      if (attempt >= attempts) throw error;
      const wait = delay * 2 ** (attempt - 1);
      console.warn(`取り直す (${attempt}/${attempts - 1}, ${wait}ms): ${error.message}`);
      await sleep(wait);
    }
  }
}

// 取って本文を read で読むまでを 1 回とし、5xx・429・繋がらない・本文の途中の切れ・
// 30 秒の時間切れ（本文を読む間も数える）は取り直す。4xx は取り直さずに本文と返す
// （response.ok を確かめるのは呼んだ側）。
export const fetchRetrying = (url, read, options) =>
  retrying(async () => {
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (response.status >= 500 || response.status === 429)
      throw new Error(url + " HTTP " + response.status);
    return { response, body: await read(response) };
  }, options);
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
