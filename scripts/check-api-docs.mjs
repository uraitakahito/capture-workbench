import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";
import { URL, pathToFileURL } from "node:url";
const read = (path) => readFileSync("docs-site/dist/" + path, "utf8");
const spec = read("api-reference/capture-workbench.openapi.json");
assert.equal(spec, readFileSync("generated/openapi.json", "utf8"));
const ids = Object.values(JSON.parse(spec).paths)
  .flatMap((methods) => Object.values(methods).map((op) => op.operationId))
  .sort();
assert(ids.length && ids.every(Boolean));
assert.equal(new Set(ids).size, ids.length);
const locales = ["", "ja/"];
for (const locale of locales) {
  const href = "/capture-workbench/" + locale + "api-reference/";
  for (const file of ["index.html", "quickstart/index.html"]) {
    assert(
      read(locale + file).includes('href="' + href + '"'),
      locale + file + " → " + href,
    );
  }
  assert(
    read(locale + "api-reference/index.html").includes('id="redoc-container"'),
  );
}
if (process.argv.includes("--browser")) {
  const { default: puppeteer } = await import(
    pathToFileURL(
      createRequire(
        new URL("../docs-site/package.json", import.meta.url),
      ).resolve("puppeteer-core"),
    )
  );
  const browser = await puppeteer.launch({
    headless: true,
    executablePath: process.env.PUPPETEER_EXECUTABLE_PATH,
    channel: process.env.PUPPETEER_EXECUTABLE_PATH ? undefined : "chrome",
  });
  try {
    for (const locale of locales) {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      // 静的な成果物のみで動くかを調べる。ブラウザからの HTTP 要求に dist の内容で応答する。
      await page.setRequestInterception(true);
      page.on("request", (req) => {
        const url = new URL(req.url());
        if (url.protocol === "blob:" || url.protocol === "data:")
          return req.continue();
        if (
          url.origin !== "https://docs.test" ||
          !url.pathname.startsWith("/capture-workbench/")
        )
          return req.abort();
        const path = url.pathname
          .slice("/capture-workbench/".length)
          .replace(/\/$/, "/index.html");
        const type = {
          html: "text/html",
          css: "text/css",
          js: "application/javascript",
          json: "application/json",
        }[path.split(".").pop()];
        if (!type) return req.abort();
        return req.respond({
          contentType: type + "; charset=utf-8",
          body: read(path),
        });
      });
      await page.goto(
        "https://docs.test/capture-workbench/" + locale + "api-reference/#operation/GetScreenshot",
      );
      await page.waitForSelector(
        '.api-content [data-section-id*="operation/"]',
      );
      // routes.md の短いフラグメントで、タグ配下の操作へ移動できることも確認する。
      await page.waitForFunction(() => {
        const target = document.querySelector(
          '.api-content [data-section-id$="operation/GetScreenshot"]',
        );
        const top = target?.getBoundingClientRect().top;
        return top >= 0 && top < innerHeight;
      }, { timeout: 10000 });
      const shown = await page.$$eval(
        '.api-content [data-section-id*="operation/"]',
        (els) =>
          els
            .map((el) =>
              el.getAttribute("data-section-id").split("operation/").pop(),
            )
            .sort(),
      );
      assert.deepEqual(errors, []);
      assert.deepEqual([...new Set(shown)], ids);
      const links = await page.$$eval(
        '.api-content a[href*="capture-ledger/"]',
        (anchors) => anchors.map((a) => a.href),
      );
      const expected = Object.values(JSON.parse(spec).paths)
        .flatMap(Object.values)
        .filter((op) => op.externalDocs)
        .map(
          (op) =>
            "https://uraitakahito.github.io/capture-ledger/" +
            locale +
            "api-reference/#operation/" +
            op.operationId,
        );
      assert.deepEqual([...new Set(links)].sort(), expected.sort());
      console.log(locale || "en", ids.length);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
