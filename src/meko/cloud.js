import { createHash } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { documents } from "../agents.js";
import { loadEnv } from "../env.js";
loadEnv();
const api = "https://api.mekodata.ai/api/v1";
const defaultName = () =>
  (process.env.MEKO_DATAPACK_NAME || "").trim() || "contextcon-graincheck";
async function request(path, body) {
  if (!process.env.MEKO_API_KEY)
    throw Error("Set MEKO_API_KEY for Meko Cloud");
  const response = await fetch(api + path, {
    method: body ? "POST" : "GET",
    headers: {
      Authorization: "Bearer " + process.env.MEKO_API_KEY,
      "User-Agent": "graincheck/1.0.0",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const result = await response.json();
  if (!response.ok)
    throw Error("Meko " + response.status + " " + result.error?.message);
  return result.data;
}
export function selectDatapack(
  items = [],
  { datapackId, name: targetName = defaultName() } = {},
) {
  const pinned = (datapackId || "").trim();
  if (pinned) {
    return (
      items.find((p) => p.datapack_id === pinned) || {
        datapack_id: pinned,
        datapack_name: targetName,
        grant: "pinned",
      }
    );
  }
  const matches = items.filter((p) => p.datapack_name === targetName);
  return (
    matches.find((p) => p.grant === "owner") ||
    matches.find((p) => p.grant === "maintainer") ||
    matches.find((p) => p.grant === "shared") ||
    matches[0]
  );
}
export async function packInfo(create = false) {
  const name = defaultName();
  const packs = await request("/datapacks?limit=100");
  const current = selectDatapack(packs.items, {
    datapackId: process.env.MEKO_DATAPACK_ID,
    name,
  });
  if (current) return current;
  if (!create)
    throw Error(
      `Datapack '${name}' not found. Accept the Maintainer invite or run npm run seed.`,
    );
  const created = await request("/datapacks", {
    name,
    description: "Theme 08 synthetic delivery analysis benchmark",
  });
  return {
    datapack_id: created.datapack_id || created.id,
    datapack_name: name,
    grant: "owner",
  };
}
export async function pack(create = false) {
  return (await packInfo(create)).datapack_id;
}
export async function uploadDocuments(
  docs,
  { prefix = "doc", log = true } = {},
) {
  const id = await pack(true);
  if (!id) throw Error("Missing datapack ID");
  const uploaded = [];
  for (const [idx, doc] of docs.entries()) {
    const file = new Blob([doc], { type: "text/plain" });
    const rawHead = doc.split(" ")[0].replace(/[^a-zA-Z0-9_-]/g, "");
    const filename = (rawHead || `${prefix}-${idx + 1}`) + ".txt";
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
      const resp = await fetch(info.url, { method: "POST", body: form });
      if (!resp.ok) throw Error("Storage returned " + resp.status);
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
    uploaded.push({
      filename,
      already_uploaded: Boolean(info.already_uploaded),
    });
    if (log)
      console.log(
        filename,
        info.already_uploaded ? "already indexed" : "indexed",
      );
  }
  return uploaded;
}
export async function seed() {
  return uploadDocuments(documents, { prefix: "policy", log: true });
}
