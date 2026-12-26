import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import {
  directory,
  digest,
  fetchRetrying,
  loadLedger,
  retrying,
  source,
} from "./ledger-openapi.mjs";

const repository = "uraitakahito/capture-ledger";
const path = "generated/openapi.json";
const arg = process.argv[2];
const check = arg === "--check";
const version = arg && !check ? arg : source().version;
assert.match(version, /^v\d+\.\d+\.\d+$/);
const ref = "refs/tags/" + version;
const refs = new Map(
  (
    await retrying(() =>
      execFileSync(
        "git",
        [
          "ls-remote",
          "--tags",
          "https://github.com/" + repository + ".git",
          ref,
          ref + "^{}",
        ],
        // github.com が答えを止めた時も、子を止めて投げ、取り直しに戻す
        { encoding: "utf8", timeout: 30000 },
      ),
    )
  )
    .trim()
    .split("\n")
    .map((line) => line.split("\t").reverse()),
);
const commit = refs.get(ref + "^{}") ?? refs.get(ref);
assert.match(commit, /^[0-9a-f]{40}$/);
const { response, body } = await fetchRetrying(
  "https://raw.githubusercontent.com/" + repository + "/" + commit + "/" + path,
  (r) => r.arrayBuffer(),
);
assert(response.ok, "HTTP " + response.status);
const bytes = new Uint8Array(body);
const spec = JSON.parse(new TextDecoder().decode(bytes));
assert.equal(spec.openapi, "3.1.0");
assert(spec.paths["/api/me"].get);
const metadata = { repository, version, commit, path, sha256: digest(bytes) };
if (check || !arg) {
  assert.deepEqual(metadata, source());
  if (check) loadLedger();
}
if (!check) {
  writeFileSync(new URL("openapi.json", directory), bytes);
  writeFileSync(
    new URL("source.json", directory),
    JSON.stringify(metadata, null, 2) + "\n",
  );
}
console.log(version, commit, metadata.sha256);
