---
title: capture-workbench
description: Web Capture を開発するときに手元で開く Web アプリ。1 本のクロールを 1 行で見る —— 秘密も npm の依存も持たず、capture-ledger の API を中継するだけ
---

capture-workbench は、[Web Capture](https://uraitakahito.github.io/capture-ledger/ja/#web-capture)（Web ページを撮ってアーカイブに残し、後から確かめられるようにする repo の一式）を開発するときに手元で開く Web アプリです。

クロールを始めるのは [capture-ledger](https://github.com/uraitakahito/capture-ledger)（どの URL を撮るかを決め、撮れたものを記録するシステム）、
走らせるのは [capture-scheduler](https://github.com/uraitakahito/capture-scheduler)（クロールを Windmill の flow で回す）、
撮れたものを置くのは [seaweedfs](https://github.com/uraitakahito/seaweedfs)（Web Capture が共有する S3 互換の store）、
開いて読むのは 2 つの再生です。[replayweb-player](https://github.com/uraitakahito/replayweb-player)（改変していない ReplayWeb.page で WACZ をブラウザで再生する画面）と、
[capture-player](https://github.com/uraitakahito/capture-player)（ReplayWeb.page を改変し、[BrowserHive WACZ](https://uraitakahito.github.io/browserhive-specs/wacz-profile/1.28.0/ja/) が足した物も見せる画面）です。
WACZ（Web Archive Collection Zipped）は、撮ったページを 1 つの ZIP にまとめたアーカイブの形式です。

## 構成

<figure data-archify="architecture"></figure>

<p class="sr-only">図: 4 つの帯。いちばん上は、画面の行からリンクで開くだけの replayweb-player・capture-player（どちらも WACZ を再生する）と Windmill（run の画面）。その下が手元のブラウザで、上の 3 つへリンクを持つ。3 段目は、ブラウザが話す相手の workbench（127.0.0.1:7080）と IdP（Floci。capture-ledger の compose が動かす）。ブラウザは workbench へ画面・<code>/api/*</code>・<code>/wacz/*</code> を、IdP へはサインインの画面だけを求める。workbench は code をアクセストークンに替えに IdP へ行く。いちばん下は workbench の後ろで、workbench は capture-ledger の API へ <code>/api/*</code> を素通しし、署名ももらう。署名付き URL を wacz-validator の daemon に渡し、daemon は seaweedfs の store を Range で読む。</p>

ブラウザが話す相手は workbench（同一オリジン）と、サインインの画面のときだけの IdP（Identity Provider。サインインするサービス）です。
手元の IdP は [Floci](https://github.com/floci-io/floci)（Cognito を真似るもの）で、capture-ledger の compose がサービス `idp` として動かします。
workbench はサインインから戻ってきた code をアクセストークンに替え（authorization code と PKCE。PKCE は Proof Key for Code Exchange）、それを付けて `/api/*` をそのまま capture-ledger へ通します。
書くエンドポイント（HTTP の method と path の組。新しいクロールの画面から始めるときの `POST /api/crawls` など。全部は [API リファレンス](/api-reference/) に在ります）も、同じ道で capture-ledger へ通します。
WACZ の検証と中身は、capture-ledger に署名してもらった URL を [wacz-validator](https://github.com/uraitakahito/wacz-validator)（WACZ を規則ごとに検証する検証器）の daemon に渡して読ませます。
replayweb-player・capture-player と Windmill へは、画面の行からリンクで飛ぶだけです。

## セキュリティの方針

- **秘密を持たない。**
  IdP での app client は public で、secret を持ちません。
  サインインで得たトークンはサーバのメモリに置き、ブラウザが持つのはセッションの cookie だけです。
  `.env` に書くのは「どの IdP か」と「どこを見るか」だけで、repo には鍵にもトークンにも置き場がありません。
  例外は dev だけで、`WORKBENCH_SESSION_FILE` があり issuer が loopback の時、起こし直しでサインインが切れないよう、セッションをその file（手元は capture-ledger の `.dev/` の下）にも書きます（[設定](/configuration/#サインイン)）。
- **手元のサインインは、アクセス制御にならない。**
  Floci の管理の API は既定の鍵を通すので、Floci に届くものは利用者を作り、その利用者としてサインインできます。
  ここのサインインは便利さのためのもので、セキュリティを担うものではないので、workbench は loopback の外に出しません（[設定](/configuration/#サインイン)）。

## 公開しない

workbench は `127.0.0.1` にだけ bind し、http で配ります。
https のページから `127.0.0.1` を叩くと、Chrome の Private Network Access（PNA。公開のページから手元のネットワークへの要求を止める仕組み）が止めます。
だから**workbench を** GitHub Pages に置く道はありません。
Pages に置いてあるのは、この説明だけです。

## 次に読むもの

- **[クイックスタート](/quickstart/)** —— workbench を起こす、サインインして許可を付ける、出た文から直す。
- **[画面](/screens/)** —— 画面ごとの内容、状態の言い方、引く間隔。
- **[WACZ の検証と中身](/wacz/)** —— 検証の 2 段と報告、WACZ の画面。
- **[設定](/configuration/)** —— 環境変数の表と、読む順。
- **[サーバの動き](/routes/)** —— サーバが要求を渡す先、中継の条件、通すヘッダ、失敗の形。
- **[開発](/development/)** —— 依存の線、試験が見ないもの、docs を直す、リリース。
