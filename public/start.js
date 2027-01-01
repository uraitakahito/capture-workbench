/**
 * 新しいクロールの画面の部品。**workbench から切り出してあるのは、ここだけ試験から呼べるようにするため。**
 *
 * ブラウザは `/start.js` として読み、試験は `node --test` から import する ——
 * 同じファイルを両方が読むので、写しが腐ることがない。
 *
 * **起点の URL は検査しない。** 読めない URL は capture-ledger が 400 で言う。規則を 2 か所に持つと、
 * 片方だけが変わった日に、workbench が通すのに capture-ledger が断る（または逆）形になる。
 */
import { errorText, hintsText, t } from "./i18n.js";
import { MAX_READ_TARGET } from "./paths.js";

/** 走らせるものの欄が、何も選んでいない形（登録済みの capture scripts が無く、このクロール専用の script も無い）。 */
const NOTHING_CHOSEN = {
  order: [],
  picked: [],
  defaults: [],
  inline: { name: "", phase: "behavior", source: "" },
};

/**
 * 起点の欄から、ホスト名の集合。**capture-ledger と同じく `new URL(…).hostname`** —— 小文字になり、IDN は
 * punycode になり、ポートは落ちる。読めない行は数えない（capture-ledger が 400 で言う）。
 */
export const seedHosts = (text) =>
  new Set(
    text
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && URL.canParse(line))
      .map((line) => new URL(line).hostname),
  );

/**
 * そのスクリプトを、この起点で選べるか。**対象サイト（`sites`）が無ければいつでも**、あれば対象サイトのどれかが起点の
 * ホストにあるとき（完全一致。`example.com` と `www.example.com` は別）。capture-ledger（v0.61.0）の
 * 決まりの写しで、正は capture-ledger —— 合わない物を名指せば、capture-ledger が 400 で断る。
 */
export const onSeed = (script, hosts) =>
  script.sites.length === 0 || script.sites.some((site) => hosts.has(site));

/**
 * ふつうに押したか（左のボタンだけ・修飾キーなし）。チェックの横の「読む」は、このときだけ右の列で開く。
 * それ以外はブラウザに任せる（href は Capture scripts の画面なので、別のタブで開くなど）。
 */
export const plainClick = (event) =>
  event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

/**
 * 起点と capture-ledger の既定（`enabled`）で決まる顔ぶれ —— capture-ledger が `scripts` を省いた頼みに選ぶ物と同じ。並びは capture-ledger の並び。
 * 既定に入らないスクリプト（`enabled: false`。カタログの `default: false`）は、起点に合っても入らない。
 */
export const defaultIds = (scripts, hosts) =>
  scripts.filter((script) => script.enabled && onSeed(script, hosts)).map((script) => script.id);

/** 走る順の中で、このクロール専用の script の位置を指す印。スクリプトの id にはならない綴り（id は英小文字で始まる）。 */
export const INLINE_ROW = "@inline";

/**
 * 走る順（`INLINE_ROW` とスクリプトの id の並び）。人が ↑↓ で動かす前（`moved` が undefined）は、このクロール専用の script が
 * 先頭で、スクリプトは capture-ledger の並び —— capture-ledger の順が変われば付いていく。動かした後は人の決めた順を保ち、capture-ledger に新しく
 * 現れた id は後ろへ足す。チェックの外れた行も順の中に居る（付け直せば元の位置に戻る）。
 */
export const orderOf = (moved, ids) =>
  moved === undefined
    ? [INLINE_ROW, ...ids]
    : [...moved.filter((id) => id === INLINE_ROW || ids.includes(id)), ...ids.filter((id) => !moved.includes(id))];

/** このクロール専用の script を書いたか。空白だけなら書いていない。 */
const written = (inline) => inline.source.trim() !== "";

/**
 * 走る物を、走る順に（画面で番号の付く行）。起点に合ってチェックの付いたスクリプトと、読み込みの後に走る「このクロール専用の script」。
 * 遷移の前に走る「このクロール専用の script」は入らない —— ページの読み込みより前に入るので、順を選ぶ意味が無い（送るときは先頭）。
 *
 * 登録済みの capture scripts の `phase` は見ない。いまカタログに遷移の前に走る物は無い。足す日には、番号が走る順でなくなる。
 */
export const liveOrder = ({ order, picked, inline }) =>
  order.filter((id) => (id === INLINE_ROW ? written(inline) && inline.phase === "behavior" : picked.includes(id)));

/**
 * 走る物 `id` を `delta`（-1 か 1）だけ動かした順。相手は隣の走る物で、間の走らない行（チェックの外れた行など）は
 * その位置に残る。端を越えるなら同じ順。
 */
export const movedOrder = (run, id, delta) => {
  const live = liveOrder(run);
  const other = live[live.indexOf(id) + delta];
  if (other === undefined) return run.order;
  return run.order.map((row) => (row === id ? other : row === other ? id : row));
};

/**
 * 走る物 `id` を、走る順の `at` 番目（0 から）へ移した順（番号の選び）。間の物は 1 つずつずれ、走らない行（チェックの外れた行など）は
 * その位置に残る —— 走る物の入っていた位置に、新しい並びを順に入れ直す。走らない物を名指せば同じ順。
 */
export const movedTo = (run, id, at) => {
  const live = liveOrder(run);
  if (!live.includes(id)) return run.order;
  const rest = live.filter((row) => row !== id);
  const next = [...rest.slice(0, at), id, ...rest.slice(at)];
  let i = 0;
  return run.order.map((row) => (live.includes(row) ? next[i++] : row));
};

/**
 * 人が付けたのに、起点に合わなくて走らない capture scripts（サイト用）。走る列に「走らない」で残す —— 黙って外さない。
 * **既定で入るサイト用の物（人が付け外ししていない物）は数えない**: 起点が合わなければ、走る列でなく「ほかのサイト用」に出る。
 * `chosen` は人が付け外ししたチェック（id → 付けたか）。
 */
export const strandedIds = (scripts, hosts, chosen) =>
  scripts.filter((script) => chosen.get(script.id) === true && !onSeed(script, hosts)).map((script) => script.id);

/** 走る列の行。走る順のまま、走る物（番号の付く行）と、走らない物（`strandedIds`。番号は付かない）。 */
export const runListOf = (run, stranded) => {
  const live = liveOrder(run);
  return run.order.filter((id) => live.includes(id) || stranded.includes(id));
};

/**
 * 起点で入ったサイト用の capture script か（「起点で足した」の印）。既定に入り、起点に合い、人が付け外ししていない物 ——
 * capture-ledger が `scripts` を省いた頼みに入れる物と同じ（`defaultIds`）で、人が選ばなくても走ることを印で言う。
 */
export const addedBySeed = (script, hosts, chosen) =>
  script.sites.length > 0 && script.enabled && onSeed(script, hosts) && !chosen.has(script.id);

/**
 * この起点に勧める capture scripts（`{ id, why }`）。**勧めるだけで、チェックは付けない。**
 * 先に起点に合うサイト用の物を、数で切らずにみな、capture-ledger の並びで（`why: "site"`）—— 起点に合わないと押せない物なので、
 * ここが唯一の置き場。続けて、前に同じホストで使った物（`recent` は `recentOf` の `ids`。`why: "recent"`）。両方に当たれば "site"。
 */
export const suggestedOf = (scripts, hosts, recent = []) => {
  const site = scripts.filter((script) => script.sites.length > 0 && onSeed(script, hosts)).map((script) => script.id);
  return [
    ...site.map((id) => ({ id, why: "site" })),
    ...recent.filter((id) => !site.includes(id)).map((id) => ({ id, why: "recent" })),
  ];
};

/** 「前に使った」で勧める本数の上限。 */
export const RECENT_LIMIT = 5;

/**
 * 前に同じホストで使った capture scripts（`{ ids, available }`）。`crawls` は capture-ledger の `GET /api/crawls` の行（新しい順の
 * 1 ページ）。起点のホストのどれかが今の起点のホストと完全一致するクロールを新しい順に見て、走らせた登録済みの capture scripts
 * （行の `scriptIds`。走った順）を、出てきた順に `RECENT_LIMIT` 本まで。
 *
 * 数えない物: 失敗したクロール（`state: failed`。失敗の訳が script に在るかもしれない物を勧めない）・**今の起点で押せない物**（起点を
 * 何本も持つ前のクロールで走った、別のサイト用の物。勧めても選べない）・**起点で既定に入る物**
 * （`defaultIds`。既定のままで撮ったクロールにはいつも入るので、数えると枠が勧めなくても走る物で埋まる）・`taken`（ほかの理由で
 * もう勧めた物）・今の一覧に無い id（消えた・無効にした）。人が付けた物は数える（付けても勧めの行が動かないように —— 数える物が
 * チェックで変わると、付けた行が勧めから組へ移る）。
 *
 * capture-ledger が古く行に `scriptIds` が無い時は `available: false`（「前に使った物は引けません」）。行が 1 本も無いのは、引けて 0 本。
 */
export const recentOf = (crawls, scripts, hosts, taken = []) => {
  if (crawls.some((crawl) => !Array.isArray(crawl.scriptIds))) return { ids: [], available: false };
  // 今の一覧に在り、今の起点で押せる物だけ
  const known = new Set(scripts.filter((script) => onSeed(script, hosts)).map((script) => script.id));
  const skip = new Set([...defaultIds(scripts, hosts), ...taken]);
  const ids = [];
  for (const crawl of crawls) {
    if (crawl.state === "failed") continue;
    if (![...seedHosts(crawl.seeds.join("\n"))].some((host) => hosts.has(host))) continue;
    for (const id of crawl.scriptIds) {
      if (ids.length === RECENT_LIMIT) return { ids, available: true };
      if (known.has(id) && !skip.has(id) && !ids.includes(id)) ids.push(id);
    }
  }
  return { ids, available: true };
};

/** 分類の並び（capture-scripts の catalog の `category`。名は workbench の辞書）。ここに無い id は、この後ろに現れた順で並ぶ。 */
export const CATEGORY_ORDER = ["load", "interact", "example"];

/** 分類の組の key（`category:<id>`）。分類の無い物の組は `none`。 */
const categoryKey = (category) => (category === null || category === undefined ? "none" : `category:${category}`);

/**
 * 勧めなかった capture scripts を、畳む組に分ける（`{ key, ids }`。空の組は除く。組の中の並びは capture-ledger の並び）。
 * 1 本は勧めか組のどちらか 1 か所にだけ出る。
 *
 * - 対象サイトの無い物は、分類（`category`）ごとの組（`category:<id>`）。並びは `CATEGORY_ORDER`、知らない id はその後ろに現れた順、
 *   最後に分類の無い物（`none`。「分類なし」）。**分類が 1 つも無ければ** —— 分類の欄の無い capture-ledger・`/6` の catalog —— 今までの
 *   `anywhere`（「どこでも走る」）1 つにする。
 * - 起点に合わないサイト用の物（押せない行）は `offSeed`。サイト用の物は分類に依らず、勧めかここに出る。
 */
export const pickGroupsOf = (scripts, hosts, suggested) => {
  const taken = new Set(suggested.map((s) => s.id));
  const rest = scripts.filter((script) => !taken.has(script.id));
  const anywhere = rest.filter((script) => script.sites.length === 0);
  const offSeed = { key: "offSeed", ids: rest.filter((script) => script.sites.length > 0 && !onSeed(script, hosts)).map((script) => script.id) };
  // 分類が在る一覧かは、勧めた後の残りでなく一覧の全部で決める —— 分類のある物が勧めに移っても、畳み方が替わらないように
  const categorized = scripts.some((script) => script.sites.length === 0 && script.category !== null && script.category !== undefined);
  if (!categorized) {
    return [{ key: "anywhere", ids: anywhere.map((script) => script.id) }, offSeed].filter((group) => group.ids.length > 0);
  }
  const seen = [...new Set(anywhere.map((script) => script.category ?? null))];
  const known = CATEGORY_ORDER.filter((id) => seen.includes(id));
  const unknown = seen.filter((id) => id !== null && !CATEGORY_ORDER.includes(id));
  const keys = [...known, ...unknown].map(categoryKey);
  if (seen.includes(null)) keys.push("none");
  return [
    ...keys.map((key) => ({ key, ids: anywhere.filter((script) => categoryKey(script.category) === key).map((script) => script.id) })),
    offSeed,
  ].filter((group) => group.ids.length > 0);
};

/** 中身をアーカイブに残さない capture script か（クロールの行の 1 本・登録済みの 1 つのバージョンのどちらも、同じ `archive` を持つ）。 */
export const isHidden = (script) => script.archive === "digest";

/**
 * 下敷きにした後の、チェック「中身をアーカイブに残さない」。隠すバージョンの写しなら入れる。残すバージョンの写しでは、書き手が先に入れた
 * チェック（`now`）を消さない。
 */
export const hiddenAfterTemplate = (doc, now) => now || isHidden(doc);

/**
 * 走らせるもの（capture-ledger の `scripts`）。**既定のまま —— 走るスクリプトが既定の顔ぶれ（`defaultIds`）と同じ物を同じ順で、
 * このクロール専用の script が空 —— なら送らない**（`undefined`）。capture-ledger も起点から同じ物を同じ順で選ぶので、省いても走る物は
 * 変わらない。省くのは、登録済みの capture scripts が無いときと、起点に合う物が無いときの 400 を capture-ledger に言わせるため。
 *
 * 送るときは `liveOrder` のとおり —— 画面の番号の順で、遷移の前に走る「このクロール専用の script」だけ先頭に。全部外せば `[]` ——
 * 「何も走らせない」。source は削らない —— capture-ledger が打つ sha256 は、書いたバイト列の物。名前は前後の
 * 空白だけ落とす。綴りは検査しない（capture-ledger が 400 で言う）。「中身をアーカイブに残さない」（`hidden`）は、入れたとき
 * だけ `archive: "digest"` を送る（CAPTURE-74。外したときは鍵ごと送らない）。
 */
export const scriptsOf = (run) => {
  const { defaults, inline } = run;
  const live = liveOrder(run);
  const asDefault = live.length === defaults.length && defaults.every((id, i) => live[i] === id);
  if (!written(inline) && asDefault) return undefined;
  const item = {
    inline: {
      name: inline.name.trim(),
      phase: inline.phase,
      source: inline.source,
      ...(inline.hidden === true && { archive: "digest" }),
    },
  };
  return [
    ...(written(inline) && inline.phase === "preload" ? [item] : []),
    ...live.map((id) => (id === INLINE_ROW ? item : { catalog: id })),
  ];
};

/**
 * チェックしたスクリプトが宣言した、クロールごとの値（capture-scripts の `catalog.json` の `params`。capture-ledger の
 * `GET /api/capture-scripts` がバージョンごとに運ぶ）。`kind`（`variable` か `secret`）で選び、**同じ名前は 1 つにまとめる** ——
 * 名前の空間は 1 クロールに 1 つ（capture-ledger の決まり）で、2 本のスクリプトが同じ名前を宣言すれば同じ値を読む。必須はどれかが
 * 必須なら必須、説明と値の形（`schema`）と WARC に残すか（`archive`）は最初の宣言の物、`by` は宣言したスクリプトの id。
 * 並びは capture-ledger の並びに宣言の順。`archive` はシークレットだけが持ち、省いた宣言は `null`（隠す。capture-scripts/6 の決まり）に
 * 揃える —— クロールの行の答え（capture-ledger v0.90.0）と同じ形で、`format.js` の `secretArchiveOf` が両方を読む。
 * 別の形で宣言していても（残すかどうかが違っても）、ここでは断らない（capture-ledger が 400 `conflicting params` で言う）。
 * `params` を運ばない capture-ledger（v0.66 まで）の行は、何も宣言していないとして読む。
 */
export const declaredOf = (scripts, picked, kind) => {
  const out = [];
  for (const script of scripts) {
    if (!picked.includes(script.id)) continue;
    for (const param of script.params ?? []) {
      if (param.kind !== kind) continue;
      const seen = out.find((d) => d.name === param.name);
      if (seen === undefined) {
        out.push({
          name: param.name,
          required: param.required === true,
          summary: param.summary ?? "",
          ...(param.schema === undefined ? {} : { schema: param.schema }),
          ...(kind === "secret" && { archive: param.archive ?? null }),
          by: [script.id],
        });
      } else {
        seen.required = seen.required || param.required === true;
        seen.by.push(script.id);
      }
    }
  }
  return out;
};

/**
 * 欄に出す宣言。チェックしたスクリプトの宣言（`declaredOf`）の前に、このクロール専用の script が `defineParams` で宣言した変数
 * （`inlineParams`。capture-ledger の `POST /api/capture-scripts/check` の答え）を足す。**箱が空なら足さない** —— 消した TS の答えを残さない。
 * 画面の `drawValues` と `variablesNow` の両方がここを読む（片方だけだと、欄は出るのに値が送られない）。
 */
export const declaredWith = (scripts, picked, inline, inlineParams, kind) =>
  written(inline)
    ? declaredOf([{ id: INLINE_ROW, params: inlineParams }, ...scripts], [INLINE_ROW, ...picked], kind)
    : declaredOf(scripts, picked, kind);

/**
 * `POST /api/capture-scripts/check` の答えを、欄の宣言と箱の下の 1 行（`note`。無ければ空）にする。
 *
 * 言うのは**欄が出ない理由**だけ: 宣言を読めない（`BH0002`）・遷移の前では宣言できない（`BH0004`）・確かめられなかった。
 * ふつうの型の誤りは言わない —— 打っている途中の TS はたいてい誤りを持ち、走らせれば compile の段が言う。
 */
export const inlineDeclared = (status, body) => {
  if (status === 200 && Array.isArray(body?.params)) {
    const blocking = (body.diagnostics ?? []).filter((d) => d.code === "BH0002" || d.code === "BH0004");
    return {
      params: body.params,
      note: blocking.map((d) => `${String(d.code)}: ${String(d.message)}`).join(t("common.sep.slash")),
    };
  }
  const said = errorText(body) ?? t("common.noText");
  return {
    params: [],
    note: status === 0 ? t("common.unreachable", { said }) : t("start.inline.cannotCheck", { status, said }),
  };
};

/**
 * 箱が止まってから訊く係。返す関数を、箱が変わるたびに呼ぶ。`current` は今の箱を文字列で返し、`ask` は投げずに答えを返す。
 *
 * - 変わるたびに待ち直す —— 打っている間は訊かない
 * - **走行中は 1 本だけ** —— 答えが来るまで次を送らない
 * - 訊いた後に箱が変わっていれば、答えは前の TS の物なので捨てて待ち直す。画面に届くのは今の箱の答えだけ
 */
export const askWhenSettled = ({ current, ask, answered, waitMs = 800 }) => {
  let timer;
  let asking = false;
  const run = async () => {
    if (asking) return; // 答えが来たところで、今の箱と比べる
    const asked = current();
    asking = true;
    const answer = await ask(asked);
    asking = false;
    if (asked === current()) answered(answer);
    else changed();
  };
  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), waitMs);
  };
  return changed;
};

/**
 * 送る変数（capture-ledger の `variables`）。**宣言された名前のうち、欄に値の在る物だけ。** 空白だけの欄は送らない ——
 * 送れば、スクリプトは「無い」（任意の変数なら undefined、必須の変数なら capture-ledger の 400）ではなく空の文字列を読む。値は削らない。
 * 宣言から外れた名前の値（チェックを外した後も `values` に残る）は送らない。綴り・長さ・数は検査しない（capture-ledger が 400 で言う）。
 */
export const variablesOf = (declared, values) =>
  Object.fromEntries(
    declared.map(({ name }) => [name, values.get(name) ?? ""]).filter(([, value]) => value.trim() !== ""),
  );

/** 起点の欄から、送る起点。空行を落とすだけ（URL は検査しない）。 */
const seedsOf = (text) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

/** 動き。並びは選ぶ欄の並び。 */
export const ACTIONS = ["follow", "capture", "skip"];

/** 動きの、画面の言い方。知らない動き（capture-ledger が足した物）は、届いた字のまま。字は、引くときの言語で決まる。 */
export const actionText = (action) =>
  action === "follow"
    ? t("start.rules.action.follow")
    : action === "capture"
      ? t("start.rules.action.capture")
      : action === "skip"
        ? t("start.rules.action.skip")
        : String(action);

/**
 * 型（よく使う並び）。**どれも「撮って辿る」を 1 本持つ** —— 起点が撮って辿るに当たらないと、capture-ledger が
 * 400 で断る。行は `{ action, pattern }` で、表はこの形を描き、送るときに capture-ledger の形（鍵が 1 つの object）にする。
 */
export const PRESETS = {
  site: [{ action: "follow", pattern: "same-site" }],
  siteAndOneHop: [
    { action: "follow", pattern: "same-site" },
    { action: "capture", pattern: "any" },
  ],
  host: [{ action: "follow", pattern: "same-host" }],
  any: [{ action: "follow", pattern: "any" }],
};

/**
 * 落とす行は**いちばん上**に足す。上から当て、最初に当たった規則が勝つので、広い「撮って辿る」の下に
 * 置くと覆われて二度と当たらない（capture-ledger が 400 で断る）。
 */
export const addSkipRow = (rows) => [{ action: "skip", pattern: "" }, ...rows];

/** ふつうの行はいちばん下に。下の行ほど、上に当たらなかった物だけを受ける（外へ 1 歩、など）。 */
export const addRow = (rows) => [...rows, { action: "capture", pattern: "" }];

/** `i` 行目（0 から）を `delta` だけ動かす。端を越えるなら動かさない（同じ配列を返す）。 */
export const moveRow = (rows, i, delta) => {
  const j = i + delta;
  if (j < 0 || j >= rows.length) return rows;
  const next = [...rows];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};

export const removeRow = (rows, i) => rows.filter((_, k) => k !== i);

/** 表の行から capture-ledger の `rules`。当てる物は前後の空白だけ落とす（読めるかは capture-ledger が言う）。 */
export const rulesOf = (rows) => rows.map(({ action, pattern }) => ({ [action]: pattern.trim() }));

/**
 * User-Agent の箱の字を、送る字にする。貼ったときの改行は空白にし、前後の空白を落とす。字の規則は capture-ledger が持つので、
 * ここでは検査しない。
 */
export const userAgentOf = (text) => text.replace(/\s*\n\s*/g, " ").trim();

/**
 * 欄から capture-ledger へ送る body。起点は空行を落とすだけ。
 *
 * 「このページだけ」（`follow` が null）なら `maxDepth: 0` を足す。「リンクを辿る」なら規則の並びを
 * 必ず送り、深さと枚数は書いたときだけ送る —— 空なら capture-ledger の既定に任せ、既定の数を workbench に写さない。
 * 走らせるものは `scriptsOf`。クロールごとの変数（`variablesOf`）は、1 つでも在るときだけ送る（空の object は送らない）。
 * User-Agent（`userAgentOf`）も、書いたときだけ送る。「乱数を記録する」（`recordRandom`）も、入れたときだけ `true` を送る ——
 * 外したときは鍵ごと送らず、capture-ledger の既定（`false`）に任せる。
 */
export const startBody = (text, follow, run = NOTHING_CHOSEN, variables = {}, userAgentText = "", recordRandom = false) => {
  const scripts = scriptsOf(run);
  const userAgent = userAgentOf(userAgentText);
  return {
    seeds: seedsOf(text),
    ...(follow === null
      ? { maxDepth: 0 }
      : {
          ...(follow.maxDepth.trim() !== "" && { maxDepth: Number(follow.maxDepth) }),
          ...(follow.maxPages.trim() !== "" && { maxPages: Number(follow.maxPages) }),
          rules: rulesOf(follow.rows),
        }),
    ...(scripts !== undefined && { scripts }),
    ...(Object.keys(variables).length > 0 && { variables }),
    ...(userAgent !== "" && { userAgent }),
    ...(recordRandom && { recordRandom: true }),
  };
};

/**
 * capture-ledger の確かめのエンドポイント（`GET /api/crawl-rules/check`）の query。起点は空行を落とし、規則は「動き:当てる物」で
 * 並べる（当てる物の `:` は、capture-ledger が最初の 1 つで切るので構わない）。
 */
export const checkQuery = (text, rows) =>
  new URLSearchParams([
    ...seedsOf(text).map((seed) => ["seed", seed]),
    ...rows.map(({ action, pattern }) => ["rule", `${action}:${pattern.trim()}`]),
  ]).toString();

/** 規則の確かめの行き先（`GET /api/crawl-rules/check`）。`query` は `checkQuery` の字。 */
export const checkTarget = (query) => `/api/crawl-rules/check?${query}`;

/** 確かめの行き先が、workbench の中継の上限（`MAX_READ_TARGET`）を超えるか。超えれば送らない —— server が 400 で断る。 */
export const checkTooLong = (target) => target.length > MAX_READ_TARGET;

/**
 * 確かめの答えが無い時の最後の行（CAPTURE-611。前は訳を捨てて「確かめられません」だけだった）。`failure` は、送らなかった
 * 訳（`{ tooLong: 行き先の字数 }`）か、`api` が投げた物（字は `message`）。どちらも、始めるのは止めない —— capture-ledger が
 * 始める頼みの答えで言う。行き先は `URLSearchParams` が組む ASCII なので、字数がバイト数。
 */
export const uncheckedOf = (failure) =>
  failure?.tooLong !== undefined
    ? { text: t("start.rules.tooLong", { bytes: failure.tooLong, limit: MAX_READ_TARGET }), bad: true }
    : { text: t("start.rules.cannotCheck", { said: failure?.message || t("common.noText") }), bad: false };

/** 読めた種類の名前。知らない種類は、capture-ledger の字のまま。 */
const kindText = (kind) =>
  kind === "scope"
    ? t("start.rules.kind.scope")
    : kind === "domain"
      ? t("start.rules.kind.domain")
      : kind === "prefix"
        ? t("start.rules.kind.prefix")
        : kind;

/**
 * 確かめの答えから、行ごとの印（`{ text, bad }`）。**答えの行の数が表と違えば印を出さない** —— 表を
 * 変えた直後で、答えが前の表の物だから。
 */
export const marksOf = (answer, rowCount) => {
  if (answer === undefined || answer.rules.length !== rowCount) {
    return Array.from({ length: rowCount }, () => ({ text: "", bad: false }));
  }
  return answer.rules.map((rule) => {
    if (rule.kind === "invalid") {
      return { text: t("start.rules.mark.invalid"), bad: true };
    }
    if (rule.coveredBy !== undefined) {
      return { text: t("start.rules.mark.covered", { by: String(rule.coveredBy) }), bad: true };
    }
    return { text: kindText(rule.kind), bad: false };
  });
};

/** 要約の中の、動きの言い方（「N 行目 … は撮って辿る」の後ろ）。知らない動きは、capture-ledger の字のまま。 */
const verbText = (action) =>
  action === "follow"
    ? t("start.summary.verb.follow")
    : action === "capture"
      ? t("start.summary.verb.capture")
      : action === "skip"
        ? t("start.summary.verb.skip")
        : String(action);

/**
 * 規則 1 行を言う句（「2 行目 site.test の中は撮って辿る」）。範囲の `same-site` は、起点のサイトの名前で言う。
 * **当てる物の種類ごとに 1 つの文** —— 英字で終わる物（URL・origin）と「は」の間を空ける書き方（この repo の決まり）は、
 * 辞書の日本語の文が持つ。
 */
const lineOf = (rule, sites) => {
  const n = String(rule.rule);
  const verb = verbText(rule.action);
  const pattern = String(rule.pattern);
  if (rule.kind === "scope" && pattern === "any") return t("start.summary.line.any", { n, verb });
  if (rule.kind === "invalid") return t("start.summary.line.invalid", { n, pattern, verb });
  if (rule.kind === "domain") return t("start.summary.line.domain", { n, pattern, verb });
  if (rule.kind === "prefix") return t("start.summary.line.prefix", { n, pattern, verb });
  switch (pattern) {
    case "same-origin":
      return t("start.summary.line.sameOrigin", { n, verb });
    case "same-host":
      return t("start.summary.line.sameHost", { n, verb });
    case "same-site":
      return sites.length === 0
        ? t("start.summary.line.sameSite", { n, verb })
        : t("start.summary.line.sites", { n, sites: sites.join(t("common.sep.dot")), verb });
    default:
      return t("start.summary.line.other", { n, verb });
  }
};

/** 深さと枚数の上限を言う文。空の欄は「既定」と言う（既定の数は capture-ledger が持つ）。 */
const limitsOf = (follow) => {
  const depth = follow.maxDepth.trim();
  const pages = follow.maxPages.trim();
  if (depth === "" && pages === "") return t("start.summary.limits.default");
  if (depth === "") return t("start.summary.limits.pages", { pages });
  if (pages === "") return t("start.summary.limits.depth", { depth });
  return t("start.summary.limits.both", { depth, pages });
};

/**
 * 送る前に「何を辿るか」を言い直す文（`{ text, bad }`）。capture-ledger の確かめの答えから組むので、言い方は capture-ledger が
 * 読んだ形のまま（前方一致は正規化した URL）。始められない理由があれば最後に並べ、`bad` にする。
 */
export const summaryOf = (answer, follow) => {
  const sites = [
    ...new Set(answer.seeds.filter((seed) => seed.valid).map((seed) => seed.site)),
  ];
  const problems = [
    ...answer.rules.flatMap((rule) =>
      rule.kind === "invalid"
        ? [t("start.summary.problem.invalid", { n: String(rule.rule) })]
        : rule.coveredBy !== undefined
          ? [t("start.summary.problem.covered", { n: String(rule.rule), by: String(rule.coveredBy) })]
          : [],
    ),
    ...answer.seeds.flatMap((seed) =>
      !seed.valid
        ? [t("start.summary.problem.seedInvalid", { url: seed.url })]
        : seed.followed
          ? []
          : [t("start.summary.problem.seedNotFollowed", { url: seed.url })],
    ),
  ];
  const told =
    answer.rules.length === 0
      ? t("start.summary.noRules")
      : t("start.summary.rules", {
          lines: answer.rules.map((rule) => lineOf(rule, sites)).join(t("common.sep.comma")),
        });
  // 文と文の間は、言語の区切り（日本語は詰め、英語は空白）で繋ぐ
  const sentences = [told, limitsOf(follow), ...problems, ...(problems.length > 0 ? [t("start.summary.cannotStart")] : [])];
  return {
    text: sentences.join(t("common.sep.sentence")),
    bad: problems.length > 0 || answer.rules.length === 0,
  };
};

/**
 * 答えを 1 行で言う。capture-ledger の句（`error`）と理由の文（`hints`）は、辞書に在れば訳し（`errorText`・
 * `hintsText`）、無ければ届いた字のまま。名指した `ids` などは文の後に添える。
 *
 * Fastify が自分で返す答え（route が無い 404、schema の 400）は `error: "Not Found"` と
 * `message: "Route POST:/api/crawls not found"` の両方を持ち、言いたいことは `message` の側に在る
 * （読む順は `errorText`）。capture-ledger が自分で書く答えは `error` だけ。
 *
 * `status` が 0 なのは、workbench のサーバ自身に届かなかったとき（fetch が投げた）。
 */
export const startAnswer = (status, answer) => {
  const id = typeof answer.crawlId === "string" ? answer.crawlId.slice(0, 8) : undefined;
  if (status === 202) {
    return { kind: "ok", text: id === undefined ? t("start.answer.started") : t("start.answer.startedAs", { id }) };
  }
  if (status === 409) {
    return { kind: "run", text: id === undefined ? t("start.answer.busy") : t("start.answer.busyWith", { id }) };
  }
  const said = errorText(answer) ?? t("common.noText");
  if (status === 0) return { kind: "bad", text: t("common.unreachable", { said }) };
  // capture-ledger が名指した物（知らないスクリプトの id・重ね・辿らない起点・規則の行・変数やシークレットの名前・シークレットの
  // 名前と Windmill の path）。文の後、hint の前に。隠すシークレットと組めない形式の 400 は、形式を hint の中で言う
  const named = Array.isArray(answer.ids)
    ? answer.ids
    : Array.isArray(answer.names)
      ? answer.names
      : Array.isArray(answer.secrets)
        ? answer.secrets.map((s) =>
            s.path === undefined ? String(s.name) : t("start.answer.secretAt", { name: String(s.name), path: String(s.path) }),
          )
        : typeof answer.script === "string" // 宣言の形が読めない「このクロール専用の script」（invalid params）
          ? [answer.script]
          : Array.isArray(answer.seeds)
            ? answer.seeds
            : Array.isArray(answer.rules)
              ? answer.rules.map((r) =>
                  r.coveredBy === undefined
                    ? t("start.answer.rule", { n: String(r.rule), pattern: String(r.pattern) })
                    : t("start.answer.ruleCovered", { n: String(r.rule), by: String(r.coveredBy) }),
                )
              : [];
  // 名指した物の並びは、言語に依らず ", " で繋ぐ（id・名前・URL の並び）
  const list = named.join(", ");
  const hint = hintsText(answer);
  return {
    kind: "bad",
    text:
      named.length === 0
        ? hint === undefined
          ? t("start.answer.refused", { status, said })
          : t("start.answer.refusedHint", { status, said, hint })
        : hint === undefined
          ? t("start.answer.refusedNamed", { status, said, named: list })
          : t("start.answer.refusedNamedHint", { status, said, named: list, hint }),
  };
};

/**
 * 送る本文の大きさ（バイト）。**門と同じ数え方** —— 門は受けたバイトを数えるので、JSON にして
 * UTF-8 で数える（日本語は 1 字 3 バイト、改行の escape は 2 バイト）。
 */
export const bodyBytes = (body) => new TextEncoder().encode(JSON.stringify(body)).length;

/**
 * 欄の下の 1 行。行数は TS の、割合は送る本文の。**上限を超えたら押せない**（over）。
 * 上限は `/healthz` の `writeLimit`（workbench が知らなければ Infinity を渡し、門に任せる）。
 */
export const sizeOf = (source, bytes, limit) => ({
  lines: source === "" ? 0 : source.split("\n").length,
  bytes,
  percent: Math.min(100, Math.round((bytes / limit) * 100)),
  over: bytes > limit,
});

/** 型の検査を外す印。ts-compile-service は 1 行目のこれを見て、構文だけを見る。 */
export const NOCHECK = "// @ts-nocheck";

/** 1 行目が印か。行頭と行末の空白は許す。2 行目より後の印は数えない。 */
export const hasNocheck = (source) => source.split("\n", 1)[0].trim() === NOCHECK;

/**
 * 「型を検査しない」のチェックに合わせて、1 行目の印を足し引きする。**ほかの行は触らない**
 * —— 見えている物が送る物で、capture-ledger が打つ sha256 もこの source の物になる。
 */
export const withNocheck = (source, on) => {
  if (on === hasNocheck(source)) return source;
  if (on) return `${NOCHECK}\n${source}`;
  const end = source.indexOf("\n");
  return end === -1 ? "" : source.slice(end + 1);
};

/**
 * スクリプト 1 本を、このクロール専用の script の下敷きにする（Capture scripts の画面の「下敷きにする」）。**替えるのは 1 つの
 * 形だけ** —— `__bh.opts["<id>"]` の id を `inline-<名前>` に。capture-ledger はこのクロール専用の script を `inline-<名前>` の id で
 * 走らせ、設定もその id の下に置くので、替えないと元の id の設定を読む。報告（`__bh.report(data)`）とログの行は
 * id を取らない —— 誰の行かは BrowserHive が付ける（capture-scripts v0.7.0 の受け皿から）。
 *
 * ほかの綴り（ログの文字列・コメントの地の文・`__bh.` の無い `opts["…"]`・別の id・report の引数）は触らない。
 * 替えた行の番号（1 から）を返す。名前の綴りは検査しない（capture-ledger が 400 で言う）。
 */
export const asTemplate = (source, fromId, name) => {
  const from = `__bh.opts["${fromId}"]`;
  const into = `__bh.opts["inline-${name}"]`;
  const changed = [];
  const lines = source.split("\n").map((line, i) => {
    const out = line.split(from).join(into);
    if (out !== line) changed.push(i + 1);
    return out;
  });
  return { source: lines.join("\n"), changed };
};

/**
 * クロールを始める要求の鍵（`Idempotency-Key`。CAPTURE-180）。**確かな答えを受け取るまで、同じ本文には同じ鍵**
 * —— 応答が切れた後に押し直しても、capture-ledger は最初のクロールを返し、2 本目を始めない。本文が変われば
 * 鍵を作り直す（capture-ledger は同じ鍵の違う本文を 422 で断る）。`held` は前に送った `{ body, key }`。
 */
export const keyFor = (held, body, make) =>
  held !== undefined && held.body === body ? held : { body, key: make() };

/**
 * 答えの後も鍵を持ち続けるか。**届いたか分からない間だけ**（繋がらない＝0・5xx）。202 と 4xx は確かな答えで、
 * 次に押したら新しい要求として送る。
 */
export const keepsKey = (status) => status === 0 || status >= 500;
