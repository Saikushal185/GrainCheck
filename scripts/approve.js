import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { relay } from "../src/meko/relay.js";
import { corrections } from "../src/suite.js";

const confirmPromote = process.argv.includes("--confirm-promote");

if (!confirmPromote) {
  console.log("Preview only (pass --confirm-promote to execute one-way memory_promote):");
  for (const note of corrections) {
    console.log(`- ${note.alias} -> ${note.topic}: ${note.text}`);
  }
  process.exit(0);
}

mkdirSync("runs", { recursive: true });
const path = "runs/promotions.json";
const refs = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
const cloud = await relay();
try {
  for (const note of corrections) {
    if (!refs[note.alias]?.promoted) {
      refs[note.alias] = await cloud.teach(note, { promote: true });
      writeFileSync(path, JSON.stringify(refs, null, 2));
    }
    console.log("Shift definition promoted:", note.alias, refs[note.alias].memory);
  }
} finally {
  await cloud.close();
}
