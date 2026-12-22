// API リファレンスのページ (index.html・../ja/api-reference/index.html) の Redoc を起こす。
// 描く OpenAPI は、#redoc-container の data-spec-url (同じ site の capture-workbench.openapi.json)。
// 字は端末の字 (外から字を取らない。ページの Content-Security-Policy が止める)。
(function () {
  "use strict";
  var container = document.getElementById("redoc-container");
  var sans = 'system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif';
  var mono = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

  fetch(container.getAttribute("data-spec-url"))
    .then(function (response) {
      if (!response.ok) throw new Error(response.url + ": " + response.status);
      return response.json();
    })
    .then(function (spec) {
      for (const methods of Object.values(spec.paths)) {
        for (const op of Object.values(methods)) {
          if (!op.externalDocs) continue;
          const url = new URL(op.externalDocs.url);
          if (document.documentElement.lang === "en") url.pathname = url.pathname.replace("/ja/", "/");
          op.externalDocs.url = url.href;
          op.description += "\n\n[capture-ledger API](" + url.href + ")";
        }
      }
      Redoc.init(
        spec,
        {
          // 上の帯 (sticky) の下に見出しが隠れないよう、帯の高さだけずらす。
          scrollYOffset: ".api-reference-bar",
          // 接続先は配備によって変わる。
          hideHostname: true,
          expandResponses: "200,201,202",
          jsonSampleExpandLevel: 3,
          theme: {
            typography: {
              fontFamily: sans,
              headings: { fontFamily: sans },
              code: { fontFamily: mono },
            },
          },
        },
        container,
        function (error) {
          if (error) console.error("Redoc が OpenAPI を描けなかった", error);
        },
      );
    })
    .catch(function (error) {
      console.error("API リファレンスのページを読めなかった", error);
    });
})();
