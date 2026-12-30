// 移行中の案内を、Starlight の全ページの上の帯 (banner) に出す。
//
// ページごとの frontmatter に banner を書いても同じ帯が出るが、同じ文を全ページに写すことになるので、ここで 1 度に付ける。
// 帯が出ているかは scripts/check-doc-refs.mjs (rule 9) が build した HTML で見る。
// API リファレンス (public/api-reference/) は Starlight のページではないので、帯は出ない。
import { defineRouteMiddleware } from "@astrojs/starlight/route-data";

const DECK = '<a href="https://github.com/uraitakahito/capture-deck">capture-deck</a>';

export const onRequest = defineRouteMiddleware((context) => {
  const { entry, lang } = context.locals.starlightRoute;
  entry.data.banner = {
    content:
      lang === "ja"
        ? `capture-workbench は ${DECK} に移行中です。`
        : `capture-workbench is being migrated to ${DECK}.`,
  };
});
