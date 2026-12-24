// アーカイブの画面の絞り込みと続き（CAPTURE-25）の、画面に依らない部分（public/archives.js）。
// 日の境は端末の暦で決めるので、時間帯を日本に固めて見る（流す機械の時間帯に左右されない）。
process.env.TZ = "Asia/Tokyo";

import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  archivesHref,
  hasConditions,
  isDay,
  carryRows,
  joinRows,
  ledgerPath,
  nextOf,
  NO_CONDITIONS,
  parseConditions,
} from "../public/archives.js";

const query = (path) => Object.fromEntries(new URL(path, "http://x.invalid").searchParams);

describe("画面の URL と条件", () => {
  it("query から条件を読み、同じ条件は同じ URL に戻る", () => {
    const c = parseConditions("?complete=no&url=%20site.test%20&since=2026-11-01&until=2026-11-30");
    assert.deepEqual(c, { url: "site.test", since: "2026-11-01", until: "2026-11-30", complete: "no" });
    assert.equal(archivesHref(c), "/archives?url=site.test&since=2026-11-01&until=2026-11-30&complete=no");
    assert.deepEqual(parseConditions(new URL(archivesHref(c), "http://x.invalid").search), c);
  });

  it("条件が無ければ /archives で、hasConditions は false", () => {
    assert.equal(archivesHref(NO_CONDITIONS), "/archives");
    assert.equal(hasConditions(parseConditions("?lang=en")), false);
    assert.equal(hasConditions({ ...NO_CONDITIONS, complete: "unknown" }), true);
  });

  it("読めない値はその条件だけ空にする（画面は開く）", () => {
    assert.deepEqual(parseConditions("?since=2026-02-30&until=yesterday&complete=maybe&url=a"), {
      url: "a",
      since: "",
      until: "",
      complete: "",
    });
    assert.equal(parseConditions(`?url=${"a".repeat(2049)}`).url, "");
    assert.equal(parseConditions(`?url=${"a".repeat(2048)}`).url.length, 2048);
  });

  it("isDay は暦に在る日だけ", () => {
    assert.equal(isDay("2028-02-29"), true);
    assert.equal(isDay("2026-02-29"), false);
    assert.equal(isDay("2026-1-01"), false);
  });
});

describe("capture-ledger への頼み", () => {
  it("条件も続きも無ければ、今までどおり /api/archives", () => {
    assert.equal(ledgerPath(NO_CONDITIONS, null), "/api/archives");
  });

  it("「から」の日は日本時間の 0 時を含み、「まで」の日は次の日の 0 時の前まで（その日を含む）", () => {
    const q = query(ledgerPath({ ...NO_CONDITIONS, since: "2026-12-01", until: "2026-12-24" }, null));
    assert.equal(q.since, "2026-11-30T15:00:00.000Z"); // 12-01 00:00 JST
    assert.equal(q.until, "2026-12-24T15:00:00.000Z"); // 12-25 00:00 JST（含まない）
    const inside = (iso) => new Date(iso) >= new Date(q.since) && new Date(iso) < new Date(q.until);
    assert.equal(inside("2026-11-30T15:00:00.000Z"), true, "12-01 00:00 JST は入る");
    assert.equal(inside("2026-11-30T14:59:59.999Z"), false, "11-30 23:59 JST は外れる");
    assert.equal(inside("2026-12-24T14:59:00.000Z"), true, "12-24 23:59 JST は入る");
    assert.equal(inside("2026-12-24T15:00:00.000Z"), false, "12-25 00:00 JST は外れる");
  });

  it("月末と年末の次の日も暦どおり", () => {
    assert.equal(query(ledgerPath({ ...NO_CONDITIONS, until: "2026-12-31" }, null)).until, "2026-12-31T15:00:00.000Z");
    assert.equal(query(ledgerPath({ ...NO_CONDITIONS, until: "2028-02-28" }, null)).until, "2028-02-28T15:00:00.000Z");
  });

  it("URL の字と完全かはそのまま、続きの印は before と beforeId で渡す", () => {
    const next = { before: "2026-12-01T00:00:00.000Z", beforeId: "a0000000-0000-4000-8000-000000000001" };
    assert.deepEqual(query(ledgerPath({ ...NO_CONDITIONS, url: "50%_off", complete: "unknown" }, next)), {
      url: "50%_off",
      complete: "unknown",
      before: next.before,
      beforeId: next.beforeId,
    });
  });
});

describe("答えの続きと行の継ぎ", () => {
  it("nextOf は形の合う印だけを読み、ほかは null", () => {
    assert.deepEqual(nextOf({ next: { before: "t", beforeId: "i", extra: 1 } }), { before: "t", beforeId: "i" });
    for (const body of [{}, { next: null }, { next: "t" }, { next: { before: "t" } }, undefined]) {
      assert.equal(nextOf(body), null);
    }
  });

  it("joinRows は頭のページを先に、重なった行は頭の方を残す", () => {
    const head = [{ id: "3", v: "new" }, { id: "2", v: "new" }];
    const later = [{ id: "2", v: "old" }, { id: "1", v: "old" }];
    assert.deepEqual(joinRows(head, later), [{ id: "3", v: "new" }, { id: "2", v: "new" }, { id: "1", v: "old" }]);
  });
});

describe("引き直しの周回の継ぎ方", () => {
  const ids = (rows) => rows.map((row) => row.id);
  const rows = (...names) => names.map((id) => ({ id }));

  it("続きを読んだ後に頭が 2 本ずれても、前に並んだ行は消えない", () => {
    // 1 ページ 3 本。前の頭 c b a、続きで z y x を読んだ後に、e d が入った
    const head = rows("e", "d", "c");
    const later = carryRows(rows("c", "b", "a"), head, rows("z", "y", "x"));
    assert.deepEqual(ids(later), ["b", "a", "z", "y", "x"]);
    assert.deepEqual(ids(joinRows(head, later)), ["e", "d", "c", "b", "a", "z", "y", "x"]);
  });

  it("頭が替わらなければ、続きはそのまま", () => {
    assert.deepEqual(ids(carryRows(rows("c", "b"), rows("c", "b"), rows("a"))), ["a"]);
  });

  it("頭から消えた行（見られなくなった・消された）は、続きに移っても頭と重ねない", () => {
    assert.deepEqual(ids(carryRows(rows("c", "b"), rows("d", "c"), rows("b", "a"))), ["b", "a"]);
  });
});
