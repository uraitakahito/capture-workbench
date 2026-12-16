// 原稿の図の印（<figure data-archify="<名>"></figure>）を、src/figures/<名>.svg の中身に差し替える Sätteri の HAST プラグイン。
//
// 図は Archify（https://github.com/tt-a1i/archify）で描き、roster の `roster figure svg` で整えた SVG を commit してある
// （CI は Archify を取りに行かない。描き直し方は docs の「開発」の「docs を直す」）。形は roster の docs-site と同じ。
// <img> にせず、ページに inline で埋める。SVG はページの色の変数（src/styles/figures.css）を読むので、
// Starlight の明るい・暗いの切り替えに付いていき、図の字もページの中で検索できる。
//
// Sätteri は原稿の生の HTML を要素でなく raw の節で渡す（element の filter では当たらない）ので、raw の節を見る。
// 印は 1 行に書き、中は空にする。図の説明は、印のすぐ下の段落（画面に出さない <p class="sr-only">図: …</p>）に書く
// （SVG の読み上げは題だけなので）。印と SVG の対・SVG と元の対は scripts/check-doc-refs.mjs が見る。
// 図ごとに、字が 9px を割らない最小の幅を付ける。印の名の図が無ければ build を止める（readFileSync が落ちる）。
import { readFileSync } from "node:fs";
import { defineHastPlugin } from "satteri";

/** 原稿の図の印の形（前後の空白は除いて合わせる。scripts/check-doc-refs.mjs の FIGURE_MARK と同じ形にする）。 */
export const FIGURE_MARK = /^<figure data-archify="([a-z0-9-]+)"><\/figure>$/;

/** 図の中の字が、映って下回らない大きさ（px）。roster の docs-site と同じ 9（本文の欄に収まるように）。 */
const MIN_TEXT_PX = 9;

/** 図の最小の幅（px）。いちばん小さい字が MIN_TEXT_PX を割らない幅で、図の映る幅（max-width）を超えない。 */
function minWidth(svg: string): number {
  const width = Number(/viewBox="[-0-9.]+[\s,]+[-0-9.]+[\s,]+([0-9.]+)/.exec(svg)?.[1]);
  const max = Number(/max-width:([0-9.]+)px/.exec(svg)?.[1]);
  const sizes = [...svg.matchAll(/font-size="([0-9.]+)"/g)].map((m) => Number(m[1]));
  if (!(width > 0) || !(max > 0) || sizes.length === 0) return 0;
  return Math.min(max, Math.ceil((width * MIN_TEXT_PX) / Math.min(...sizes)));
}

const FIGURES = new URL("../figures/", import.meta.url);

export default defineHastPlugin({
  name: "archify-figure",
  raw(node, ctx) {
    const name = FIGURE_MARK.exec(node.value.trim())?.[1];
    if (name === undefined) return;
    let svg = readFileSync(new URL(`${name}.svg`, FIGURES), "utf8").trim();
    const min = minWidth(svg);
    if (min > 0) svg = svg.replace(/style="max-width:/, `style="min-width:${min}px;max-width:`);
    // roster figure svg は lang="ja" と書く。英語の図（名が -en で終わる）は、字の言語に合わせる
    if (name.endsWith("-en")) svg = svg.replace(/^(<svg\b[^>]*?) lang="ja"/, '$1 lang="en"');
    ctx.replaceNode(node, {
      type: "raw",
      value: `<figure class="archify-figure" data-archify="${name}">${svg}</figure>`,
    });
  },
});
