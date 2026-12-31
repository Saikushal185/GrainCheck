import { mkdirSync, writeFileSync } from "node:fs";
import { tasks, fingerprint } from "../src/cases.js";
import { chat, model, settings, run } from "../src/agents.js";
const args = process.argv.slice(2);
const modes = args.includes("--meko")
  ? ["meko", "full", "keyword"]
  : ["full", "keyword"];
const cases = args.includes("--smoke") ? tasks.slice(0, 1) : tasks;
if (args.some((a) => !["--meko", "--smoke"].includes(a)))
  throw Error("Use --smoke and/or --meko");
const dir = "runs/" + new Date().toISOString().replaceAll(":", "-");
const tags = await (await fetch("http://127.0.0.1:11434/api/tags")).json();
const digest = tags.models.find((m) => m.name === model)?.digest;
if (!digest) throw Error("Missing Ollama model " + model);
const meko = modes.includes("meko")
  ? await (await import("../src/meko/meko.js")).connect()
  : null;
try {
  mkdirSync(dir, { recursive: true });
  const save = (name, data) =>
    writeFileSync(dir + "/" + name + ".json", JSON.stringify(data, null, 2));
  console.log(dir);
  save("config", {
    modes,
    model,
    digest,
    settings,
    fingerprint,
    cases: cases.map((t) => t.id),
  });
  await chat("Return JSON with ok set to true.", { ok: { type: "boolean" } });
  for (const [i, t] of cases.entries()) {
    for (let j = 0; j < modes.length; j++) {
      const mode = modes[(i + j) % modes.length];
      const r = await run(t, mode, mode === "meko" ? meko : null);
      save(t.id + "." + mode, r);
      console.log(
        t.id,
        mode,
        r.tokens,
        Math.round(r.ms) + "ms",
        r.pass ? "PASS" : JSON.stringify(r.checks),
      );
    }
  }
} finally {
  await meko?.close();
}
