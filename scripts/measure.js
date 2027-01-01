import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync } from "node:fs";
import { createHash } from "node:crypto";
import { execute, choose, params, llmConfig } from "../src/engine.js";
import { suite, digest, conditions } from "../src/suite.js";
import { relay } from "../src/meko/relay.js";
import { createStore } from "../src/db.js";
import { loadEnv } from "../src/env.js";

loadEnv();

const args = process.argv.slice(2);
const smoke = args.includes("--smoke");
const onlyArg = args.find((a) => a.startsWith("--only="))?.split("=")[1] || "";
const skipArg = args.find((a) => a.startsWith("--skip="))?.split("=")[1] || "";
const limitArg = Number(
  args.find((a) => a.startsWith("--limit="))?.split("=")[1] || 0,
);
const positional = args.filter((a) => !a.startsWith("--"));
const dir = positional[0] || "runs/round2";
if (!/^runs\/[a-z0-9-]+$/i.test(dir)) throw Error("Choose runs/<name>");
mkdirSync(dir, { recursive: true });

const cfg = llmConfig();
const activeModel = cfg.model;
let weights;
if (cfg.provider === "ollama") {
  const tags = await (await fetch(cfg.baseUrl + "/api/tags")).json();
  weights = tags.models.find((t) => t.name === activeModel)?.digest;
  if (!weights) throw Error("Missing local model " + activeModel);
} else {
  weights = "openai-compatible:" + activeModel;
}

const store = createStore();
const code = createHash("sha256");
for (const file of [
  "../src/engine.js",
  "../src/suite.js",
  "../src/meko/relay.js",
  "../src/cases.js",
  "../src/agents.js",
  "../src/meko/meko.js",
  "../src/meko/cloud.js",
  "../src/db.js",
  "../src/env.js",
  "./measure.js",
]) {
  code.update(
    readFileSync(new URL(file, import.meta.url), "utf8").replaceAll("\r\n", "\n"),
  );
}

const config = {
  model: activeModel,
  provider: cfg.provider,
  dbEngine: store.engine,
  weights,
  params,
  digest,
  code: code.digest("hex"),
};
const file = dir + "/config.json";
if (existsSync(file) && readFileSync(file, "utf8") !== JSON.stringify(config)) {
  throw Error("Model, dataset, dbEngine or code changed. Use a new folder.");
}
writeFileSync(file, JSON.stringify(config));

const cloud = await relay();
try {
  await choose("Warm up. Choose ready.", ["ready"]);
  const schedule = [];
  for (let i = 0; i < 6; i++) {
    for (const offset of [36, 0, 12, 42, 6, 18, 48, 24, 30]) {
      schedule.push(suite[i + offset]);
    }
  }
  const selected = smoke ? schedule.slice(0, 6) : schedule;
  let completed = 0;
  for (const [i, t] of selected.entries()) {
    const modes = conditions(t).filter(
      (m) => (!onlyArg || m === onlyArg) && (!skipArg || m !== skipArg),
    );
    for (let j = 0; j < modes.length; j++) {
      if (limitArg > 0 && completed >= limitArg) break;
      const mode = modes[(i + j + 2) % modes.length];
      const outPath = dir + "/" + t.id + "." + mode + ".json";
      if (existsSync(outPath)) continue;
      const r = await execute(t, mode, cloud, {
        aggregateFn: (p) => store.aggregate(p),
        engine: store.engine,
      });
      writeFileSync(outPath + ".tmp", JSON.stringify(r));
      renameSync(outPath + ".tmp", outPath);
      completed++;
      console.log(
        i + 1,
        t.id,
        mode,
        r.ms,
        r.tokens,
        r.turns.map((x) => x.choice).join("/"),
        r.pass ? "OK" : Object.keys(r.checks).filter((k) => !r.checks[k]).join(","),
      );
    }
    if (limitArg > 0 && completed >= limitArg) break;
  }
} finally {
  await cloud.close();
  await store.close();
}
