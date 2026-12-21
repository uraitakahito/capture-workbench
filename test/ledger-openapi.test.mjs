import assert from "node:assert/strict";
import test from "node:test";
import {loadLedger, relayOperations} from "../scripts/ledger-openapi.mjs";

test("同じパスでも中継するメソッドだけを選び、内部操作を公開しない", () => {
  const spec = loadLedger();
  const ids = new Set([...relayOperations(spec)].map(({operation})=>operation.operationId));
  for (const name of ["StartCrawl","ListPages","RevokeExemption","SummarizeChanges","FixInlineScript"]) assert(ids.has(name),name);
  for (const name of ["ReportLevel","IndexCrawl","GetHealth","SignArchive","CreateReplayBundle","UploadArtifact"]) assert(!ids.has(name),name);
});
