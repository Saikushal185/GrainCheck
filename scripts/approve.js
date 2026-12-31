import { relay } from "../src/meko/relay.js";
import { corrections } from "../src/suite.js";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
mkdirSync("runs", { recursive: true });
const path = "runs/signoffs.json";
const refs = existsSync(path) ? JSON.parse(readFileSync(path)) : {};
const cloud = await relay();
try {
  for (const note of corrections) {
    if (!refs[note.alias]) {
      refs[note.alias] = await cloud.teach(note);
      writeFileSync(path, JSON.stringify(refs, null, 2));
    }
    console.log("Shift signoff ready", note.alias);
  }
} finally {
  await cloud.close();
}
