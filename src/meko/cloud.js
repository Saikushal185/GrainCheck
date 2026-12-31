import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { documents } from "../agents.js";
if (!process.env.MEKO_API_KEY) throw Error("Set MEKO_API_KEY for Meko Cloud");
const api = "https://api.mekodata.ai/api/v1";
async function request(path, body) {
  const response = await fetch(api + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + process.env.MEKO_API_KEY,
      "User-Agent": "graincheck/0.1.0",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok)
    throw Error("Meko " + response.status + " " + result.error?.message);
  return result.data;
}
const name = "contextcon-graincheck";
export async function pack(create = false) {
  const packs = await request("/datapacks?limit=100");
  const current = packs.items.find(
    (p) => p.datapack_name === name && p.grant === "owner",
  );
  if (current) return current.datapack_id;
  if (!create) throw Error("Run node setup.js first");
  const created = await request("/datapacks", {
    name,
    description: "Theme 08 synthetic delivery analysis benchmark",
  });
  return created.datapack_id || created.id;
}
export async function seed() {
  const id = await pack(true);
  if (!id) throw Error("Missing datapack ID");
  for (const doc of documents) {
    const file = new Blob([doc], { type: "text/plain" });
    const filename = doc.split(" ")[0] + ".txt";
    const info = await request(
      "/datapacks/" + id + "/knowledge-bases/upload-url",
      {
        filename,
        size: file.size,
        content_hash: createHash("sha256").update(doc).digest("hex"),
      },
    );
    if (!info.already_uploaded) {
      const form = new FormData();
      for (const [k, v] of Object.entries(info.fields)) form.append(k, v);
      form.append("file", file, filename);
      if (new URL(info.url).protocol !== "https:")
        throw Error("Invalid storage endpoint");
      const uploaded = await fetch(info.url, { method: "POST", body: form });
      if (!uploaded.ok) throw Error("Storage returned " + uploaded.status);
    }
    for (let i = 0; ; i++) {
      const state = (
        await request(
          "/datapacks/" +
            id +
            "/knowledge-bases/document-status?document_key=" +
            encodeURIComponent(info.key),
        )
      ).state;
      if (state === "completed") break;
      if (!["awaiting_upload", "indexing"].includes(state) || i > 40)
        throw Error("Index status: " + state);
      await wait(2000);
    }
    console.log(filename, "indexed");
  }
}
