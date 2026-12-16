import { defineConfig, passthroughImageService } from "astro/config";
import starlight from "@astrojs/starlight";
import mermaid from "astro-mermaid";
import { satteri } from "@astrojs/markdown-satteri";
import hastArchifyFigure from "./src/plugins/hast-archify-figure";
import hastRebaseLinks from "./src/plugins/hast-rebase-links";

const BASE = "/capture-workbench";

export default defineConfig({
  // user page の origin ＋ repo 名の base。actions/configure-pages は使わない (注入する物が無い)。
  // README の 2 本の URL はこの 2 つから組んだもの (scripts/check-doc-refs.mjs が突き合わせる)
  site: "https://uraitakahito.github.io",
  base: BASE,
  // 「画面」の絵（npm run docs:shots の生成物）は lossless WebP で撮ってある。既定の service は描き直す
  // —— 非可逆で、しかも元より大きくなった（2026-10-24 に実測）。そのまま配る
  image: { service: passthroughImageService() },
  integrations: [
    // ```mermaid をクライアント側で描く (今は mermaid の図を置いたページは無い)。starlight より前に置く。構文を間違えても build は
    // 通るので、図を変えたらブラウザで見る。トップの「構成」の図と「WACZ の検証と中身」の図は Archify で描いた SVG (下の hastArchifyFigure)
    mermaid({ theme: "neutral" }),
    starlight({
      title: "capture-workbench Docs",
      // 表の中の code (エンドポイント・環境変数の名前) を折り返さない。Archify の図の色を Starlight の色に結ぶ
      customCss: ["./src/styles/tables.css", "./src/styles/screens.css", "./src/styles/figures.css"],
      // 英語が根 (接頭辞無し)、日本語は /ja/ の下。Web Capture の他の repo と同じ形
      defaultLocale: "root",
      locales: {
        root: { label: "English", lang: "en" },
        ja: { label: "日本語", lang: "ja" },
      },
      social: [
        {
          icon: "github",
          label: "GitHub",
          href: "https://github.com/uraitakahito/capture-workbench",
        },
      ],
      // Starlight はページを訳すがナビは訳さない。translations が無いと
      // 英語の目次に日本語のページがぶら下がる
      sidebar: [
        { label: "Overview", translations: { ja: "概要" }, slug: "index" },
        { label: "Quickstart", translations: { ja: "クイックスタート" }, slug: "quickstart" },
        { label: "Screens", translations: { ja: "画面" }, slug: "screens" },
        { label: "WACZ validation and contents", translations: { ja: "WACZ の検証と中身" }, slug: "wacz" },
        { label: "Configuration", translations: { ja: "設定" }, slug: "configuration" },
        { label: "Routes", translations: { ja: "エンドポイント" }, slug: "routes" },
        { label: "Development", translations: { ja: "開発" }, slug: "development" },
      ],
    }),
  ],
  markdown: {
    // 本文の [x](/page/) に base と /ja を付ける。Starlight が書き換えるのはナビだけ。
    // 図の印 (<figure data-archify="<名>"></figure>) を src/figures/<名>.svg に差し替える
    processor: satteri({ hastPlugins: [hastRebaseLinks, hastArchifyFigure] }),
  },
});
