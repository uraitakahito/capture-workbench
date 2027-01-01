import assert from "node:assert/strict";
import { SESSION_COOKIE } from "../src/auth.mjs";
import {
  SCREEN_LANGS,
  WRITE_LIMIT,
  PASS_HEADERS,
  forwardedHeaders,
} from "../src/lib.mjs";
import { relayOperations } from "./ledger-openapi.mjs";

/**
 * 中継が字でなくバイト列のまま通す操作（`src/lib.mjs` の `relayFor`）。答えの見出しは、その操作の答えが持つ物だけを
 * `PASS_HEADERS` から並べ、説明に中継の決まりを 1 文足す。
 */
const BYTE_OPERATIONS = {
  GetScreenshot: {
    headers: PASS_HEADERS.filter((h) => h !== "content-type" && h !== "content-disposition"),
    note: " クエリなしの経路だけを画像として転送します。",
  },
  GetReplayBundleWacz: {
    headers: ["content-length", "content-disposition", "cache-control"],
    note: " バージョン（rev）のほかにクエリの無い経路だけを、バイト列のまま転送します。HEAD も通します（大きさだけを訊く）。",
  },
};

// 操作から参照をたどって必要な型だけをコピーする。循環参照に備え、子の探索前に登録する。
function importer(spec, prefix, target) {
  function copy(value) {
    if (!value || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(copy);
    const result = {};
    for (const [key, child] of Object.entries(value)) {
      if (key !== "$ref") {
        result[key] = copy(child);
        continue;
      }
      const match = /^#\/components\/schemas\/([\w.-]+)$/.exec(child);
      assert(match, "未対応の参照 " + child);
      const name = match[1],
        dest = prefix + name;
      result.$ref = "#/components/schemas/" + dest;
      if (Object.hasOwn(target, dest)) continue;
      const schema = spec.components.schemas[name];
      assert(schema, "参照先がありません " + child);
      target[dest] = {};
      target[dest] = copy(schema);
    }
    return result;
  }
  return copy;
}

function addError(operation, status, description, schema) {
  const prior = operation.responses[status];
  const content = prior?.content ?? {};
  const original = content["application/json"]?.schema;
  content["application/json"] = {
    schema: original ? { anyOf: [original, schema] } : schema,
  };
  operation.responses[status] = {
    ...prior,
    description: prior ? prior.description + " / " + description : description,
    content,
  };
}

const language = {
  in: "header",
  name: "Accept-Language",
  description: "画面の言語。ja または en だけを転送します。",
  schema: { type: "string", enum: SCREEN_LANGS },
};
const message = {
  type: "object",
  required: ["error"],
  properties: { error: { type: "string" }, params: { type: "object" } },
};
const methodError = (allow) => ({
  description: "この経路では指定したメソッドを使えません。",
  headers: { Allow: { schema: { type: "string", const: allow } } },
  content: { "text/plain": { schema: { type: "string" } } },
});

function adaptRelay(path, method, op, local) {
  // 操作固有の JWT 設定も取り除き、統合仕様の Cookie 認証を継承する。
  delete op.security;
  const post = method === "post";
  const forwarded = forwardedHeaders(path, { "idempotency-key": "key" });
  op.parameters = (op.parameters ?? []).filter(
    (p) =>
      p.in !== "header" ||
      (post && Object.hasOwn(forwarded, p.name.toLowerCase())),
  );
  op.parameters.push(language);
  for (const response of Object.values(op.responses)) {
    if (response.headers)
      response.headers = Object.fromEntries(
        Object.entries(response.headers).filter(
          ([key]) =>
            Object.hasOwn(BYTE_OPERATIONS, op.operationId) &&
            PASS_HEADERS.includes(key.toLowerCase()),
        ),
      );
  }
  const bytes = BYTE_OPERATIONS[op.operationId];
  if (bytes !== undefined) {
    op.responses[200].headers = Object.fromEntries(
      bytes.headers.map((h) => [
        h,
        { schema: { type: h === "content-length" ? "integer" : "string" } },
      ]),
    );
    op.description += bytes.note;
  }
  if (post) {
    op.parameters.push({
      in: "header",
      name: "Origin",
      required: true,
      schema: { type: "string" },
      description: "workbench と同じオリジン。ブラウザが設定します。",
    });
    for (const p of op.parameters) {
      if (p.in === "path" && p.schema.pattern)
        p.schema.pattern = p.schema.pattern.replaceAll("a-fA-F", "a-f");
    }
    op.requestBody ??= {
      content: {
        "application/json": { schema: { type: "object", example: {} } },
      },
    };
    assert(op.requestBody.content["application/json"], path);
    op.requestBody.required = true;
    op.requestBody.description =
      "JSON の上限は " +
      WRITE_LIMIT +
      " バイトです。引数のない操作は {} を送ります。";
    addError(op, 413, "本文の上限を超えました。", message);
    addError(op, 415, "Content-Type は application/json に限ります。", message);
  }
  addError(
    op,
    401,
    "セッションが無いか更新できません。login に移動してください。",
    local({ $ref: "#/components/schemas/NotSignedInResponseContent" }),
  );
  addError(
    op,
    403,
    post ? "Host または Origin が一致しません。" : "Host が一致しません。",
    message,
  );
  addError(
    op,
    502,
    "capture-ledger に接続できません。",
    local({ $ref: "#/components/schemas/UpstreamFailureResponseContent" }),
  );
  op.responses[405] = methodError("GET");
  op.externalDocs = {
    description: "capture-ledger API",
    url:
      "https://uraitakahito.github.io/capture-ledger/ja/api-reference/#operation/" +
      op.operationId,
  };
}

export function merge(workbench, ledger, version) {
  assert.equal(ledger.openapi, workbench.openapi);
  const schemas = {},
    paths = {},
    ids = new Set();
  const local = importer(workbench, "Workbench", schemas);
  const upstream = importer(ledger, "Ledger", schemas);
  const groups = [
    { name: "capture-workbench", tags: [] },
    { name: "capture-ledger", tags: [] },
  ];
  function insert(path, method, op, index) {
    assert(
      op.operationId && !ids.has(op.operationId),
      "operationId の重複 " + op.operationId,
    );
    ids.add(op.operationId);
    paths[path] ??= {};
    assert(!paths[path][method], "経路の重複 " + method + " " + path);
    paths[path][method] = op;
    for (const tag of op.tags)
      if (!groups[index].tags.includes(tag)) groups[index].tags.push(tag);
  }
  for (const [path, item] of Object.entries(workbench.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      const op = local(operation);
      if (path.startsWith("/wacz/")) {
        op.parameters.push(language);
        op.responses[405] = methodError(method.toUpperCase());
      } else op.security = [];
      insert(path, method, op, 0);
    }
  }
  for (const { path, method, operation } of relayOperations(ledger)) {
    const op = upstream(operation);
    adaptRelay(path, method, op, local);
    insert(path, method, op, 1);
  }
  return {
    openapi: workbench.openapi,
    info: {
      ...workbench.info,
      description:
        workbench.info.description +
        "\n\n中継先の仕様は capture-ledger " +
        version +
        " です。サーバーがセッションからアクセストークンを付与します。配備によって利用可能な操作が異なります。",
    },
    servers: [
      { url: "http://127.0.0.1:7080", description: "既定の workbench" },
    ],
    security: [{ workbenchSession: [] }],
    components: {
      securitySchemes: {
        workbenchSession: {
          type: "apiKey",
          in: "cookie",
          name: SESSION_COOKIE,
          description: "/login で取得する HttpOnly Cookie。",
        },
      },
      schemas,
    },
    "x-tagGroups": groups,
    paths,
  };
}
