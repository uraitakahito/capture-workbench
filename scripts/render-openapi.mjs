// Smithy の省略可能な項目と JSON の null は異なる。応答で null を返す項目だけを拡張する。
import { readFileSync } from "node:fs";
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const { shapes } = read(process.argv[2]);
const spec = read(process.argv[3]);
for (const [id, shape] of Object.entries(shapes)) {
  if (!id.startsWith("dev.captureworkbench#")) continue;
  const name = id.split("#")[1];
  for (const [key, member] of Object.entries(shape.members ?? {})) {
    if (!member.traits?.["dev.captureworkbench#nullable"]) continue;
    const schema =
      spec.components.schemas[name] ??
      spec.components.schemas[name.replace(/Output$/, "ResponseContent")];
    if (!schema?.properties?.[key]) throw new Error(id + "$" + key);
    schema.properties[key] = { anyOf: [schema.properties[key], { type: "null" }] };
  }
}
// daemon が許可する raster 画像だけを、変換しないバイト列として返す。
const image = spec.paths["/wacz/{id}/record/body"].get.responses[200];
const payload = image.content["application/octet-stream"];
spec.components.schemas.GetWaczRecordBodyOutputPayload = { type: "string", format: "binary" };
image.content = Object.fromEntries(["png", "jpeg", "gif", "webp", "avif"].map(type => ["image/" + type, payload]));
image.headers = Object.fromEntries(Object.entries({
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox",
  "Cache-Control": "no-store",
}).map(([key, value]) => [key, { schema: { type: "string", const: value } }]));
console.log(JSON.stringify(spec));
