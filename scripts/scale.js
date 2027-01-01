import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { corpusForScale, scaleDigest, scaleSliceTasks } from "../src/corpus.js";
import { execute, llmConfig } from "../src/engine.js";
import { createStore } from "../src/db.js";
import { uploadDocuments } from "../src/meko/cloud.js";
import { relay } from "../src/meko/relay.js";

const localOnly = process.argv.includes("--local-only");
const refreshBaselines = process.argv.includes("--refresh-baselines");
const scales = ["1x", "3x", "10x"];
mkdirSync("runs", { recursive: true });

const existingScale =
  refreshBaselines && existsSync("runs/scale.json")
    ? JSON.parse(readFileSync("runs/scale.json", "utf8"))
    : null;
if (refreshBaselines && !existingScale?.results?.length) {
  throw Error("runs/scale.json is required for --refresh-baselines");
}

const store = createStore();
const cloud = localOnly || refreshBaselines ? null : await relay();
try {
  const results = [];
  for (const scale of scales) {
    const corpus = corpusForScale(scale);
    if (cloud) {
      await uploadDocuments(corpus, { prefix: "ops", log: false });
    }
    const prevMekoRuns = refreshBaselines
      ? (existingScale.results.find((r) => r.scale === scale)?.runs || []).filter(
          (x) => x.mode === "meko",
        )
      : [];
    const modes = refreshBaselines
      ? prevMekoRuns.length
        ? ["full", "keyword", "meko"]
        : ["full", "keyword"]
      : cloud
        ? ["full", "keyword", "meko"]
        : ["full", "keyword"];
    const runModes = refreshBaselines ? ["full", "keyword"] : modes;
    const runs = [...prevMekoRuns];
    for (const [i, t] of scaleSliceTasks.entries()) {
      for (let j = 0; j < runModes.length; j++) {
        const mode = runModes[(i + j) % runModes.length];
        const r = await execute(t, mode, cloud, {
          corpus,
          aggregateFn: (p) => store.aggregate(p),
          engine: store.engine,
        });
        runs.push({
          id: t.id,
          kind: t.kind,
          mode,
          tokens: r.tokens,
          ms: r.ms,
          answerMs: r.answerMs,
          pass: r.pass,
          rawChecks: r.checks,
          source: r.source.source,
          matchQuality: r.source.matchQuality ?? null,
          trace: r.trace ?? null,
        });
        console.log(scale, t.id, mode, r.tokens, r.pass ? "OK" : "FAIL");
      }
    }
    const summary = Object.fromEntries(
      modes.map((m) => {
        const subset = runs.filter((x) => x.mode === m);
        return [
          m,
          {
            cases: subset.length,
            totalTokens: subset.reduce((a, x) => a + x.tokens, 0),
            avgMs: Math.round(subset.reduce((a, x) => a + x.ms, 0) / subset.length),
            passes: subset.filter((x) => x.pass).length,
          },
        ];
      }),
    );
    results.push({
      scale,
      docCount: corpus.length,
      digest: scaleDigest(scale),
      summary,
      runs,
    });
  }
  const output = {
    model: llmConfig().model,
    dbEngine: store.engine,
    localOnly,
    baselineIncludesShiftGlossary: true,
    results,
  };
  writeFileSync("runs/scale.json", JSON.stringify(output, null, 2));
  console.log("Saved runs/scale.json");
} finally {
  if (cloud) await cloud.close();
  await store.close();
}
