/**
 * 語の取り違えを見張る。`npm run check` の中で走る。規則は下の RULES。
 *
 * ## なぜ要るのか
 *
 * - **「名乗り」を、物（トークン）の意味で書かない。** 「名乗り」は誰として見るか
 *   （サインインした利用者と組織）を指す。IdP がそれに署名して返す物はアクセストークン
 *   （応答の欄は `access_token`）。2026-10 に、2 つを混ぜた書き方を docs・コメント・設定から除いた
 * - **クロールの seed は「起点」と書く。** Web Capture では 2026-10 に「種」から「起点」へ揃えた
 *   （capture-ledger と capture-scheduler が同じ規則で見張っている）。画面の見出しに
 *   「種」が残っていたのを、新しいクロールの画面（「起点の URL」）を足したときに直した
 * - **クロールは「始める」と書く。** 2026-10 に「起こす」から「始める」へ揃えた（タブは「新しいクロール」、
 *   ボタンは「始める」）。目的語の無い「起こす」は「目を覚まさせる」に読め、タブで 1 つだけ動詞だった。
 *   workbench の `public/` は「起こ」そのものを書かない —— worker は「起動」、hashchange は「発火」と書く。
 *   ほかのファイルでは、クロールを始める意味の形だけを見る。プロセスの「起こす」（`dev:up` が workbench を
 *   起こす、など）は別の意味で、見ない（capture-ledger と capture-scheduler も同じ形で見張っている）
 * - **タブで切り替える画面の 1 つは「〇〇の画面」、全体は workbench と書く。** 2026-10 に、タブの画面の 1 つを
 *   「面」（コードの face の訳）、全体を「画面」と呼ぶ二段をやめた。「面」は単独では表面・側面に読め、
 *   「画面」は全体といま見ている所の 2 つを指していた。全体の「画面」を先に Web アプリの名前へ移してから、
 *   「面」を「画面」に充てた。いま見ている所の意味（画面の上・画面に出る・画面の地）は「画面」のまま
 * - **ページで走らせる物は「スクリプト」と書く。** 2026-10 に「目録」「台本」から
 *   そろえた（タブ「スクリプト」（2026-11 から「スクリプト集」）ほか画面の字 15。置き場の呼び名は 2026-11 に
 *   「台帳」から「登録済みのスクリプト」へ替えた —— 下の「台帳」の項）。「目録」は
 *   browserhive と wacz-validator では WACZ の中の storage の目録を指し、「台本」は代役の台本
 *   （sandbox/scenario.json）とスクリプト 1 本の両方を指していた。workbench は storage の目録を持たないので、
 *   「目録」は全部見る。「台本」は、代役を説明するファイル（SCENARIO）の外では全部、中では
 *   スクリプト 1 本の意味の形（TAIHON）だけを見る（capture-ledger と capture-scheduler も見張っている）
 * - **取り込みを頼む側が付けてページで走らせる物は capture scripts（1 本は capture script）と書く。** 2026-11 に
 *   （Jira CAPTURE-506）、「スクリプト」から一式でそろえた（日本語の文の中でも英字。文・見出し・表の枠の頭は
 *   Capture scripts）。「スクリプト」「scripts」はページ自身の JavaScript とも読め、capture-player の題
 *   「Snapshot after scripts」で紛れた。タブと画面は「Capture scripts」「Capture scripts の画面」、置き場は
 *   「登録済みの capture scripts」、対象サイトのある物は「サイト用の capture scripts」、住所は `/capture-scripts`、
 *   capture-ledger の API は `/api/capture-scripts…`、CLI は `pnpm run capture-scripts …`。ページ自身の JavaScript・
 *   dedicated worker の script・BrowserHive 自身の「乱数を記録するスクリプト」・Windmill の script はそのまま。
 *   古い名前の形だけを見る（17 個目）。下の古い項の「スクリプト」は、その時の言い方のまま残す
 * - **network は「通信」と書く。** 2026-11 に「網」（network の 1 字の直訳）から「通信」へそろえた（この repo では
 *   コメントの 3 か所。browserhive・capture-ledger・capture-scheduler も同じ日にそろえている）。「網」は読み手に
 *   通じにくい。基盤のネットワーク（私設ネットワーク・default ネットワーク）は「ネットワーク」と書く。
 *   「安全網」「網羅」は別の語で、見ない
 * - **タブ「スクリプト」と「中身」は、「スクリプト集」と「WACZ」と書く。** 2026-11 に（Jira CAPTURE-21）、画面の
 *   名前を「スクリプト集の画面」と「WACZ の画面」に替えた（英語は the script collection view と the WACZ view、
 *   表と見出しは Script collection と WACZ）。タブの名前が、並べている物（スクリプト）やふつうの言葉（中身）と同じ字で、
 *   話や Jira で画面を名指せなかった。物のスクリプト（ページで走らせる JS。新しいクロールの欄の見出し
 *   `<legend>スクリプト</legend>` も）と、ふつうの言葉の中身（WACZ の中身・バージョンの中身）はそのままなので、画面の名前
 *   だった形だけを見る。コードの名前（`#scripts`・`#wacz`・`face-*`）も替えていない。capture-ledger と
 *   capture-scheduler には workbench の画面を名指す文が無いので、そちらには足していない
 * - **箱に書く物は「このクロール専用の script」「スクリプトの名前」「TS の箱」と書く。** 2026-12 に「その場の TS」から
 *   替えた。登録済みの物と違ってそのクロールだけで走ることが、「その場」では伝わらなかった。クロールの詳しい所の印は
 *   短く「このクロール専用」。ふつうの副詞の「その場で」は禁じない。
 *   その前は「その場の JS」「JS の名前」「JS の箱」で、2026-11 に替えた（Jira CAPTURE-83）。箱の中身は compile の段で
 *   strict の TypeScript として検査されるのに、JS と名乗っていた（TypeScript を書けると気づけず、素の JS を書くと
 *   TS7006 で落ちて理由が読めない）。JS になるのは変換の後なので、走った JS（`behaviors/custom.jsonl`）・`jsSha256`・
 *   束ねた JS・workbench 自身の素の JS はそのまま。だから形の並びだけを見る。コードの名前（`start-tab-js`・
 *   `.start-js`）も替えていない。capture-ledger と capture-scheduler は、2026-11 の形で見張っている
 * - **スクリプトの `sites` は「対象サイト」、バージョンを選ぶ小さなボタンは「バージョンのリンク」と書く。** 2026-11 に「札」から
 *   そろえた（画面の字・docs・コメント・代役・試験の名前で 70 行あまり）。「札」は tag を 1 字で写した書き手の癖で、
 *   読み手に通じない。コードの名前（`chipsOf`・`.rchips`・`siteChip`）も、en の docs の version chips も替えていない
 *   （browserhive・capture-ledger・capture-scheduler も見張っている）
 * - **repo の一式は Web Capture と書く。** 2026-11 に crawler から替えた（文の中は 2 語。`web-capture` はフォルダの
 *   パスだけ）。crawler は、ふつうの名詞（a crawler that follows nothing）とも、動いている識別子（`crawler-storage`・
 *   Windmill の workspace の `crawler`・`Symbol.for("crawler.no-dns")`）とも同じ字で、読み手に区別が付かなかった。
 *   識別子とふつうの名詞は残すので、一式の意味だった形の並びだけを見る
 * - **7080 の Web アプリは capture-workbench、文で短く書くときは workbench と書く。** 2026-11 に dashboard から替えた
 *   （repo の名前・URL・環境変数の `WORKBENCH_*` も）。この repo に、Grafana の dashboard のような別の意味は無いので、
 *   語を全部見る（大文字小文字を問わない）。許す形は無い
 * - **WACZ を開くビューアは replayweb-player と書く。** 2026-11 に replay から replayweb-server へ、同じ月の CAPTURE-465 で replayweb-player へ
 *   替えた（repo の URL・環境変数・`/healthz` の
 *   欄・ファイルの名前）。語の replay は、合本の形式（replay.json）と capture-ledger の答えの欄（`replayBundle`）に残るので禁じず、旧い名前の形だけを見る
 * - **HTTP の method と path の組は「エンドポイント」、待ち受けの番号は「ポート」、script が走る時は「phase」と
 *   書く。** 2026-11 に（Jira CAPTURE-184）、1 字の語（docs のページの題「中継の口」など）から意味ごとに替えた。
 *   同じ字が 1 文の中でエンドポイントとポートの両方を指していた（「どの〇も、Host が 127.0.0.1:<〇> でなければ」）。
 *   切り口・入口・出口・窓口は別の語なので外してから、残った字を全部見る。capture-ledger・capture-scheduler・
 *   browserhive も見張っている
 * - **「台帳」は使わない。** 2026-11 に（Jira CAPTURE-186）、意味ごとに書き分けた。capture-ledger というシステムは
 *   capture-ledger、スクリプトの置き場は「登録済みのスクリプト」（登録する・登録されていない・画面の「登録 v3」）、
 *   DB に入ったことは「capture-ledger に載る」。2 字が 5 つの物（システム・DB の行・置き場・BrowserHive の中の記録・
 *   呼び手の記録）を兼ね、帳簿の語なのに「台帳が 400 で断る」と動く主語になっていた。許す語は無いので、字を全部見る。
 *   capture-ledger・capture-scheduler・browserhive も見張っている
 * - **BrowserHive WACZ Profile に適合する WACZ は「BrowserHive WACZ」、その中の WARC は「BrowserHive WARC」と書く。**
 *   2026-11 に（Jira CAPTURE-341）、別名を決めた（英語は a BrowserHive WACZ・a BrowserHive WARC file）。「BrowserHive の
 *   WACZ」「BrowserHive's WARC」は、作り手が BrowserHive なだけの WACZ（Profile に適合するとは限らない）と、Profile に
 *   適合する WACZ の両方に読める。仕様の名前（BrowserHive の WACZ Profile）は別の物なので、後ろに Profile が続く形は
 *   外す。ただの WACZ・WARC（どの作り手の物にも成り立つ文）と、「BrowserHive が WACZ に足した物」のような言い回しは見ない
 * - **ページの JS が受け取った乱数を残すことは「乱数を記録する」、残した物は「乱数の記録」と書く。** 2026-11 に（t-azdk）、
 *   「乱数を控える」「乱数の控え」から替えた（画面の字・docs・コメント・試験の名前）。「控える」はふつう「やめておく」と
 *   読まれ、新しいクロールの欄が乱数を使わない設定に見えた（英語はもとから Record random values）。「記録」だけでは
 *   WARC の記録・通信の記録と取り違えるので、名詞は「乱数の記録」と修飾を付ける。乱数と並ぶ形と、乱数の字の無い
 *   よく戻る形（控えるスクリプト・控えた取り込み・控えなかった取り込み）だけを見るので、
 *   ほかの意味の「控え」（docs の絵の控え・控えめ）は見ない。browserhive・capture-ledger・capture-scheduler も見張っている
 * - **呼び手が申告する名前は「セッションの名前」と書き、欄は `requestedSessionName` と書く。** 2026-12 に（Jira CAPTURE-525）、
 *   capture-ledger が v0.126.0 で新しい名を足して古い名と並べて返し、v0.127.0 で古い名を消した。画面も v0.69.1 で
 *   古い欄を読むのをやめた。古い識別子（答えの欄・列・見出し・環境変数）を書くと、もう返らない欄を読み続ける。
 *   形の並びで見る（OLD_SESSION_NAME）。capture-ledger も同じ規則で見張っている
 * - **page は「ページ」と書く。** 2026-12 に（Jira CAPTURE-155）、「頁」からそろえた（画面の字 1 つ・docs・コメント・
 *   代役の台本・試験の名前。Web Capture の全 repo で同じ）。「頁」は page を 1 字で写した書き手の癖で、読み手に通じにくい。
 *   許す語は無いので、字を全部見る（写しの sandbox/catalog/ は、下の「見ないもの」のとおり見ない）
 * - **can_view の無い物は「閲覧権限のない archive」、在る物は「閲覧権限のある archive」と書く。** 2026-12 に、
 *   「見てよくない archive」「見てよい archive」から替えた（画面の字・docs・図・コメント。WACZ・アーカイブ・取り込みも同じ）。
 *   「見てよくない」は、中身が良くない物とも読めた。capture-ledger の仕様の写し（upstream/・generated/ の openapi.json）も、
 *   v0.133.3 から同じ言い方。「見てよい」はふつうの言葉でもあるので、替えた形の並びだけを見る
 * - **version を指す「版」は「バージョン」と書く。** 2027-01 に（Jira CAPTURE-620）、Web Capture の repo 一式でそろえた
 *   （docs・コメント・画面の字・試験）。「版」1 字では、version のほかに言語（英語版）・種類（クラウド版・Web 版）・
 *   刊の意味にも読め、どれを指すかが読み手に分からなかった。言語・種類・刊の「版」と安定版はそのまま書く。
 *   capture-ledger・capture-scheduler・browserhive も同じ通す字で見張っている
 *
 * 書き手（人と Claude）は長くこの形で書いてきたので、見張らなければ戻ってくる。
 *
 * ## 何も見ていない緑を拒む
 *
 * 規則は、当たらねばならない見本（`hits`）と当たってはいけない見本（`misses`）を持てる。どちらかに食い違えば、走査の
 * 前に落とす（正規表現の書き損じで、何も見ていない緑になるのを止める）。形は browserhive の scripts/check-terms.mjs と同じ。
 *
 * ## 何を見るか
 *
 * git が repo の中身と見なす text のファイル（追跡している物と、まだ add していない物）の全行。docs に限らない
 * —— 語は、書かれる場所を選ばずに広がる。
 *
 * ## 見ないもの
 *
 *   - lockfile。この repo の言葉ではない
 *   - この file 自身。説明と、探す字そのものを書くため
 *   - sandbox/catalog/。capture-scripts のスクリプトの写しで、別の repo の言葉（autofetch.ts の「変種」は
 *     seed ではなく、host.d.ts の「網」は capture-scripts のバージョンの言葉）。直すと行番号が実物とずれる
 *     （読む所の行と下敷きの行を、代役で実物どおりに見るため）
 *   - 「版」の規則だけは、upstream/ と generated/ も見ない。capture-ledger の仕様の写しと、それを合わせた物で、
 *     capture-ledger の言葉（ほかの規則は見る）
 *   - 「名乗り」を誰として見るかの意味で使っているか、「起点」を seed の意味で使っているか、
 *     「起こす」がクロールの意味か、「スクリプト」「中身」が画面の名前か。語の意味は機械には見えないので、3 つ目と、
 *     4 つ目の全体の「画面」と、5 つ目の代役のファイルの中の「台本」と、7 つ目の古い画面の名前と、8 つ目の箱の古い呼び名と、10 個目の一式の古い呼び名は形の並びで見る
 *     （並びに無い言い回しは止まらない）
 *
 * 形は capture-ledger の src/tools/check-terms.ts に揃えてある。
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { repoFiles } from "./repo-files.mjs";

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const SELF = "scripts/check-terms.mjs";
/** 別の repo の言葉の写し（上の「見ないもの」）。 */
const COPIED = "sandbox/catalog/";

/** 名乗り（誰として）とトークン（物）を混ぜた形。足すときは、正しい使い方に当たらないことを確かめる。 */
const MIXED = /名乗りのトークン|名乗りを取|名乗るトークン|identity token/iu;
/** 「種」を seed の意味に取れない形。capture-ledger と同じ（種類・種別・数の後の「種」）。 */
const NOT_SEED = /種類|種別|\d\s?種/gu;
/** 「網」を network の意味に取れない形（安全網・網羅）。capture-ledger・capture-scheduler と同じ。 */
const NOT_NET = /安全網|網羅/gu;
/**
 * 「口」を、エンドポイント・ポート・phase の意味に取れない語。workbench に在るのは切り口だけ（2026-11）。
 * 「注入口」は「入口」を含むので、外す前に名指しで止める。capture-ledger・capture-scheduler も同じ形。
 */
const NOT_KUCHI = /切り口|入口|出口|窓口/gu;
/** 画面のファイル。ここには「起こ」を 1 つも書かない（同梱の vendor は別の repo の言葉）。 */
const SCREEN = "public/";
const VENDOR = "public/vendor/";
/**
 * クロールを始める意味の「起こす」の形。capture-ledger・capture-scheduler と同じ並び。
 * 足すときは、プロセスの「起こす」（dev:up が起こす・起こし直す・webhook で起こす）に当たらないことを確かめる。
 */
const OKOSU =
  /クロールを起こ|クロールは起こ|取り込みを起こ|取り込みの実行を起こ|起こしたクロール|起こせ(ます|ません|る|ない|れば|ば|て)|起こす(面|欄)|起こした(人|本人|行)|起こしました|起こしてよ|下敷きにして起こ|「起こす」|"起こす"/u;
/** 「面」を、タブの画面の 1 つの意味に取れない熟語。workbench に在るのは「画面」だけ（2026-10）。 */
const NOT_VIEW = /画面|場面|表面|当面|全面|一面|側面|正面|方面|面倒|面積|面白/gu;
/**
 * 全体を「画面」と呼ぶ形。全体は workbench と書く。「この画面」は入れない —— タブの画面の 1 つの意味
 * （「この画面に残る」）でも使う。足すときは、いま見ている所の意味（画面の上・画面に出る）に当たらないことを確かめる。
 */
const WHOLE =
  /画面自身|画面のサーバ|画面を起こ|画面を配|画面 ?[（(]repo|画面の検査|画面のロジック|開発用の画面|画面の依存|画面から切り出|画面は npm|画面の待受|画面の Host|画面のページから|既に動いているこの画面|画面を 70\d\d|画面が 70\d\d/u;

/** 代役の台本（sandbox/scenario.json）を説明するファイル。ここの「台本」は、ほとんどが代役の意味。 */
const SCENARIO =
  /^sandbox\/|^test\/sandbox\.test\.mjs$|^docs-site\/scripts\/docs-shots\.mjs$|^docs-site\/src\/content\/docs\/ja\/development\.md$/u;
/** スクリプト 1 本の意味の「台本」の形。SCENARIO の中でも、この形は赤。 */
const TAIHON = /サイト用の台本|対象サイトの(無い|ある)台本|合わない台本|対象サイトを省いた台本|見本の台本/u;
/**
 * 古い画面の名前（2026-11 まで）。物のスクリプトと、ふつうの言葉の中身は残すので、画面の名前だった形だけを並べる。
 * 足すときは、物の意味・ふつうの言葉（WACZ の中身）・新しい名前（Capture scripts の画面・the Capture scripts
 * view）・コードの名前（`#scripts`）に当たらないことを確かめる。英語は頭の字だけ大小を許す（`/i` にすると、npm の scripts のような小文字の表の行にも当たる）。
 * タブの字は辞書（`public/i18n/*.json` の `common.tab.*`）に在るので、辞書の行の形（`"common.tab.scripts": "…"`）も見る。
 */
const OLD_VIEW =
  /スクリプトの画面|中身の画面|タブ「(?:スクリプト|中身)」|「中身」|>(?:スクリプト|中身)<\/button>|<th>中身<\/th>|"common\.tab\.[a-z]+": "(?:スクリプト|中身|Scripts|Contents)"|検証・中身・|^## スクリプト\s*$|^\| (?:スクリプト|中身) \||(?<![Cc]apture )\b[Ss]cripts [Vv]iew\b|\b[Cc]ontents (?:[Vv]iew|[Tt]ab)\b|^## Scripts\s*$|^\| (?:Scripts|Contents) \|/u;
/**
 * 箱に書く物の古い呼び名（JS は 2026-11 まで、「その場の TS」は 2026-12 まで）。JS になるのは変換の後なので、
 * 走った JS・変換後の JS・束ねた JS・素の JS は当てない。副詞の「その場で」（押すとその場で元の大きさ、など）も
 * 当てない。足すときは、それらと `jsSha256` に当たらないことを確かめる。
 */
const OLD_INLINE =
  /その場の (?:JS|TS|物)|その場で書いた (?:JS|TS|物)|「その場」|JS の名前|JS の箱|書きかけの JS|この JS の id|その JS の id|\binline JS\b/u;
/**
 * 閲覧権限の有無の古い呼び方（2026-12 まで）。検索の画面の「見せてよいアーカイブ」には当てない。
 */
const OLD_VIEWABLE = /見てよくな[いけ]|見てよい ?(?:archive|アーカイブ|WACZ|取り込み|行|人)/u;
/**
 * 別名の無い、作り手の名前を付けただけの形（CAPTURE-341）。後ろに Profile が続く形（仕様の名前）は外す。
 * 足すときは、規則の `misses` に当たらないことを確かめる（走査の前に照らす）。
 */
const BH_ARCHIVE = /BrowserHive\s*(?:の|'s)\s*WA(?:RC|CZ)(?!\s*Profile)/u;
/** 乱数を残す意味の「控え」（t-azdk）。乱数と並ぶ形だけで、ほかの意味の「控え」は見ない。 */
const OLD_RANDOM = /乱数\s*[をのは]\s*控え|控えた\s*乱数|控える\s*スクリプト|控え(?:た|なかった)\s*取り込み/u;
/**
 * Capture scripts の古い名前の形（CAPTURE-506 まで）。物の名前・画面の名前・API の path・CLI だけを並べる。足すときは、
 * ページの JS・worker の script・乱数を記録するスクリプト・新しい名前に当たらないことを確かめる（規則の `misses`）。
 */
const OLD_CAPTURE_SCRIPTS =
  /スクリプト集|\b[Ss]cript collection\b|登録済みのスクリプト|サイト用のスクリプト|pnpm run scripts(?![\w:-])|(?<!src)\/api\/scripts(?![\w-])/u;
/** replayweb-player の旧い名前の形（replay と、2026-11 の CAPTURE-465 までの replayweb-server・public/replayweb.js）。語の replay は禁じない（上の注記）。 */
const OLD_REPLAY_NAMES =
  /uraitakahito[/:]replay(?![\w-])|\bWORKBENCH_REPLAY_URL\b|\breplayOrigin\b|\bpublic\/replay\.js\b|\btest\/replay\.test\.mjs\b|\breplayweb[-_]server\b|REPLAYWEB_SERVER|\breplaywebServer|\bpublic\/replayweb\.js\b|\btest\/replayweb\.test\.mjs\b/u;

/**
 * 一式の意味の crawler の形（2026-11 まで）。足すときは、動いている識別子（`crawler-storage`・`/w/crawler/`・
 * `workspace=crawler`・`crawler.no-dns`）と、ふつうの名詞（a crawler that…・The crawler honoured…・Browsertrix Crawler）に
 * 当たらないことを確かめる。カタカナのクローラは見ない。
 */
const OLD_SUITE =
  /(?<![-/.=`\w])crawler ?(?:の|で|が|を|は|に|と|全体|—)|<h1>crawler<\/h1>|\bcrawler repos(?:itories)?\b|\ball of crawler\b|\b[Tt]he crawler's development\b|\b[Tt]he crawler (?:shares|produces)\b/u;

/**
 * 申告の名前の古い識別子（CAPTURE-525。capture-ledger v0.127.0 で消えた）。見出しは小文字でも書くので、大文字小文字を
 * 問わない。足すときは、今の名（`requestedSessionName`・`X-Capture-ledger-Session-Name` など）に当たらないことを確かめる。
 */
const OLD_SESSION_NAME = /requestedActor|requested_actor|X-Capture-ledger-Actor|CAPTURE_LEDGER_ACTOR/iu;

/**
 * version でない「版」の通す字（CAPTURE-620。capture-ledger・capture-scheduler・browserhive と同じ字）。英字で始まる
 * 語の後の「版」（Web 版・S3 版）は通し、数字の後（1.2.0 版）と閉じ括弧の後は通さない。足すときは 4 repo で同じ字にする。
 */
const NOT_VERSION = /出版|図版|英語版|日本語版|クラウド版|ベータ版|安定版|最終版|完成版|オープンソース版|環境変数版|コンテナ版|収集版|[A-Za-z][A-Za-z0-9-]*\s?版/gu;
/** 「版」の規則だけが見ない写しと生成物（上の「見ないもの」）。 */
const NOT_VERSION_FILES = ["upstream/", "generated/"];

const RULES = [
  {
    find: (line) => MIXED.test(line),
    say:
      "「名乗り」を物の意味で書いています。issuer が返す物はアクセストークン（英語版は access token）と書き、" +
      "「名乗り」は誰として見るかにだけ使います。",
  },
  {
    find: (line) => line.replace(NOT_SEED, "").includes("種"),
    say: "「種」が残っています。クロールの seed は「起点」と書きます（本で数えるなら「起点の URL が N 本」）。",
  },
  {
    find: (line, file) =>
      file.startsWith(SCREEN) && !file.startsWith(VENDOR) ? line.includes("起こ") : OKOSU.test(line),
    say:
      "「起こす」が残っています。クロールは「始める」と書きます（タブは「新しいクロール」）。" +
      "workbench の public/ では、プロセスの意味でも「起動」と書きます。",
  },
  {
    find: (line) => line.replace(NOT_VIEW, "").includes("面") || WHOLE.test(line),
    say:
      "「面」か、全体の意味の「画面」が残っています。タブで切り替える画面の 1 つは「〇〇の画面」、" +
      "全体は workbench と書きます（画面の上・画面に出る、のような、いま見ている所の意味はそのまま）。",
  },
  {
    // workbench は storage の目録（browserhive・wacz-validator の意味）を使わないので、「目録」は全部赤
    find: (line, file) =>
      line.includes("目録") || (SCENARIO.test(file) ? TAIHON.test(line) : line.includes("台本")),
    say:
      "「目録」か、capture script の意味の「台本」が残っています。ページで走らせる物は capture scripts、" +
      "置き場は「登録済みの capture scripts」（登録されていない・登録 v3）、対象サイトのある物は「サイト用の capture scripts」と書きます（代役の台本はそのまま）。",
  },
  {
    find: (line) => line.replace(NOT_NET, "").includes("網"),
    say:
      "「網」が残っています。network は「通信」（通信の記録・通信が静まる・通信に載せる）、" +
      "基盤のネットワークは「ネットワーク」と書きます。",
  },
  {
    find: (line) => OLD_VIEW.test(line),
    say:
      "古い画面の名前が残っています。タブは「Capture scripts」と「WACZ」、画面は「Capture scripts の画面」と「WACZ の画面」、" +
      "英語は the Capture scripts view と the WACZ view と書きます（ふつうの言葉の中身はそのまま）。",
  },
  {
    find: (line) => OLD_INLINE.test(line),
    say:
      "箱の古い呼び名が残っています。箱に書く物は「このクロール専用の script」「Capture script の名前」「TS の箱」と" +
      "書きます（変換後の JS・束ねた JS・jsSha256 はそのまま）。",
  },
  {
    find: (line) => line.includes("札"),
    say: "「札」が残っています。Capture script の `sites` は「対象サイト」、バージョンを選ぶ小さなボタンは「バージョンのリンク」と書きます。",
  },
  {
    find: (line) => OLD_SUITE.test(line),
    say:
      "一式の古い呼び名が残っています。repo の一式は Web Capture と書きます（`crawler-storage`・Windmill の workspace の " +
      "`crawler`・ふつうの名詞の crawler はそのまま）。",
  },
  {
    find: (line) => /dashboard/iu.test(line),
    say:
      "語 dashboard が残っています。7080 の Web アプリは capture-workbench（文で短く書くときは workbench）、" +
      "環境変数は WORKBENCH_* と書きます。",
  },
  {
    find: (line) => OLD_REPLAY_NAMES.test(line),
    say:
      "replay の旧い名前が残っています。WACZ を開くビューアは replayweb-player（環境変数は WORKBENCH_REPLAYWEB_PLAYER_URL、" +
      "`/healthz` の欄は replaywebPlayerOrigin、2 つのビューアの行き先は public/players.js）と書きます。",
  },
  {
    find: (line) => /注入口/u.test(line) || line.replace(NOT_KUCHI, "").includes("口"),
    say:
      "「口」が残っています。HTTP の method と path の組は「エンドポイント」（書き込みのエンドポイント・読み取りの" +
      "エンドポイント）、待ち受けの番号は「ポート」、このクロール専用の script が走る時（読み込みの後・遷移の前）は「phase」と書きます" +
      "（切り口・入口・出口はそのまま）。",
  },
  {
    find: (line) => line.includes("台帳"),
    say:
      "「台帳」が残っています。システムは capture-ledger、置き場は「登録済みの capture scripts」（登録する・登録されていない・登録 v3）、" +
      "DB に入ったことは「capture-ledger に載る」と書きます（CAPTURE-186）。",
  },
  {
    find: (line) => BH_ARCHIVE.test(line),
    say:
      "「BrowserHive の WACZ」「BrowserHive's WARC」の形が残っています。BrowserHive WACZ Profile に適合する物は" +
      "「BrowserHive WACZ」「BrowserHive WARC」（英語は a BrowserHive WACZ・a BrowserHive WARC file）と書きます。" +
      "どの作り手の物にも成り立つ文は、ただの WACZ・WARC のまま（CAPTURE-341）。",
    hits: ["BrowserHive の WACZ に封じた行", "BrowserHive's WARC keeps the value", "BrowserHiveのWARC"],
    misses: [
      "BrowserHive の WACZ Profile 1.25.0",
      "BrowserHive's WARC Profile 1.4.0",
      "BrowserHive WACZ の logs/capture.jsonl",
      "a BrowserHive WARC file",
      "BrowserHive が WACZ に足した物",
    ],
  },
  {
    find: (line) => OLD_RANDOM.test(line),
    say:
      "乱数の「控え」が残っています。ページの JS が受け取った乱数を残すことは「乱数を記録する」（記録した・記録しなかった・" +
      "記録できなかった）、残した物は「乱数の記録」と書きます（t-azdk）。",
    hits: ["乱数を控える", "乱数の控え 3 回", "乱数は控えていない", "控えた乱数", "先に控えるスクリプト", "控えた取り込み", "控えなかった取り込み"],
    misses: ["乱数を記録する", "乱数の記録", "shots.json の控え", "控えめな行"],
  },
  {
    find: (line) => OLD_CAPTURE_SCRIPTS.test(line),
    say:
      "Capture scripts の古い名前が残っています。タブと画面は「Capture scripts」「Capture scripts の画面」（英語は the Capture scripts view）、" +
      "置き場は「登録済みの capture scripts」、対象サイトのある物は「サイト用の capture scripts」、capture-ledger の API は " +
      "`/api/capture-scripts…`、CLI は `pnpm run capture-scripts …` と書きます（ページの JS・乱数を記録するスクリプトはそのまま。CAPTURE-506）。",
    hits: [
      "スクリプト集の画面",
      "タブ「スクリプト集」",
      "Open in the script collection view",
      "Script collection",
      "登録済みのスクリプトがありません",
      "サイト用のスクリプト",
      "pnpm run scripts import .upstream/capture-scripts",
      "GET /api/scripts/:id/versions",
      "POST /api/scripts/check",
    ],
    misses: [
      "Capture scripts の画面",
      "the Capture scripts view",
      "登録済みの capture scripts がありません",
      "サイト用の capture scripts",
      "pnpm run capture-scripts import .upstream/capture-scripts",
      "POST /api/capture-scripts/check",
      "乱数を記録するスクリプト",
      "dedicated worker の script",
      "npm run scripts:check",
    ],
  },
  {
    find: (line) => OLD_SESSION_NAME.test(line),
    say:
      "申告の名前の古い識別子が残っています。capture-ledger の答えの欄は requestedSessionName、列は requested_session_name、" +
      "見出しは X-Capture-ledger-Session-Name、環境変数は CAPTURE_LEDGER_SESSION_NAME と書きます（CAPTURE-525。" +
      "capture-ledger v0.127.0 で古い名を消した）。",
    hits: ["crawl.requestedActor", "requested_actor", "x-capture-ledger-actor: swe.1", "CAPTURE_LEDGER_ACTOR=swe.1"],
    misses: [
      "crawl.requestedSessionName",
      "requested_session_name",
      "X-Capture-ledger-Session-Name",
      "CAPTURE_LEDGER_SESSION_NAME",
      "github.actor",
    ],
  },
  {
    find: (line) => line.includes("頁"),
    say: "「頁」が残っています。page は「ページ」と書きます（CAPTURE-155）。",
    hits: ["頁の script が動く", "起点の頁を pending のまま持つ", "会員の頁"],
    misses: ["ページの script が動く", "深さ 1・8 ページ", "{n} pages"],
  },
  {
    find: (line) => OLD_VIEWABLE.test(line),
    say:
      "「見てよくない」「見てよい archive」が残っています。can_view の無い物は「閲覧権限のない archive」、在る物は" +
      "「閲覧権限のある archive」と書きます（WACZ・アーカイブ・取り込みも同じ）。",
    hits: ["見てよくない archive の 404", "見てよくない WACZ を含む回", "見てよい archive なら", "見てよい人だけ", "1 本でも見てよくなければ 404"],
    misses: [
      "閲覧権限のない archive の 404",
      "入る WACZ の全部に閲覧権限のある人だけが使えます（1 本でも閲覧権限がなければ 404）",
      "見せてよいアーカイブの物だけが並ぶ",
    ],
  },
  {
    find: (line, file) =>
      !NOT_VERSION_FILES.some((dir) => file.startsWith(dir)) && line.replace(NOT_VERSION, "").includes("版"),
    say: "version を指す「版」は「バージョン」と書く（CAPTURE-620）。言語・種類・刊・安定版の「版」は通す字に無ければ Tech Lead に頼む",
    hits: ["前の版を開く", "1.2.0 版", "書いた (書こうとした) 版", "版上げ", "英語版と前の版"],
    misses: ["英語版の docs", "Web 版と Electron 版", "S3版", "前のバージョンを開く", "出版", "安定版"],
  },
];

// 見本と食い違う規則（上の「何も見ていない緑を拒む」）。file は見本の置き場ではないので空にする。
const broken = RULES.flatMap((rule, r) => [
  ...(rule.hits ?? []).filter((hit) => !rule.find(hit, "")).map((hit) => `規則 ${String(r + 1)} が見本「${hit}」に当たらない`),
  ...(rule.misses ?? []).filter((miss) => rule.find(miss, "")).map((miss) => `規則 ${String(r + 1)} が正しい用法「${miss}」に当たる`),
]);
if (broken.length > 0) {
  console.error("check:terms: 見本と食い違う規則があります（書き損じ）:");
  for (const message of broken) console.error(`  ${message}`);
  process.exit(1);
}

// 追跡している物と、まだ add していない新しい物（`repo-files.mjs`）。
const files = repoFiles(ROOT).filter(
  (f) => f !== SELF && !f.endsWith("package-lock.json") && !f.startsWith(COPIED) &&
    !f.startsWith("docs-site/public/api-reference/redoc/"),
);

const hits = RULES.map(() => []);
for (const file of files) {
  const text = readFileSync(join(ROOT, file), "utf8");
  if (text.includes("\0")) continue; // WACZ の標本などの binary
  text.split("\n").forEach((line, i) => {
    RULES.forEach((rule, r) => {
      if (rule.find(line, file)) hits[r].push(`${file}:${String(i + 1)}: ${line.trim()}`);
    });
  });
}

const failing = RULES.filter((_, r) => hits[r].length > 0);
for (const [r, rule] of RULES.entries()) {
  if (hits[r].length === 0) continue;
  console.error(rule.say);
  for (const hit of hits[r]) console.error(`  ${hit}`);
}
if (failing.length > 0) process.exit(1);
console.log(`check:terms: ${String(files.length)} ファイルを見て、0 件`);
