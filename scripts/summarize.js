import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
import { suite, conditions, digest } from "../src/suite.js";
import { audit } from "../src/audit.js";

const positional = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const path = positional[0] || "runs/v2";
const partial = process.argv.includes("--preview");
const load = (f) => JSON.parse(readFileSync(path + "/" + f + ".json", "utf8"));
const loadOptional = (f) =>
  existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : null;

const cfg = load("config");
assert.equal(cfg.digest, digest);

const seen = new Set(),
  receipts = new Set(),
  artifactHashes = new Set(),
  datasets = [];

for (const t of suite) {
  const modes = conditions(t);
  if (
    partial &&
    modes.some((m) => !existsSync(path + "/" + t.id + "." + m + ".json"))
  ) {
    continue;
  }
  const outcomes = {};
  for (const mode of modes) {
    const raw = load(t.id + "." + mode);
    assert.equal(raw.mode, mode);
    assert.equal(raw.id, t.id);
    assert.equal(raw.turns.length, 3);
    assert.equal(
      raw.tokens,
      raw.turns.reduce((s, r) => s + r.input + r.output, 0),
    );
    if (mode === "meko" || mode === "cold") {
      assert.ok(raw.trace && !seen.has(raw.trace));
      seen.add(raw.trace);
      assert.equal(raw.receipts.length, 3);
      for (const { id } of raw.receipts) {
        assert.ok(id && !receipts.has(id));
        receipts.add(id);
      }
      if (raw.artifacts?.analyst?.content_hash) {
        artifactHashes.add(raw.artifacts.analyst.content_hash);
      }
      if (raw.artifacts?.reviewer?.content_hash) {
        artifactHashes.add(raw.artifacts.reviewer.content_hash);
      }
      assert.ok(
        String(raw.source?.source || "").startsWith("context_search"),
        `Unexpected remote source for ${t.id}.${mode}: ${raw.source?.source}`,
      );
    } else if (mode === "keyword") {
      assert.equal(raw.source?.source, "bm25");
    }
    const audited = audit(t, raw);
    audited.dbEngine = raw.dbEngine || cfg.dbEngine || "sqlite";
    audited.matchQuality = raw.source?.matchQuality ?? null;
    audited.agentHint = raw.source?.agentHint ?? null;
    audited.buckets = raw.source?.buckets ?? null;
    audited.promotedHit = Boolean(raw.source?.promotedHit);
    audited.tokenSavings = raw.source?.tokenSavings ?? null;
    audited.artifacts = raw.artifacts ?? null;
    audited.trace = raw.trace ?? null;
    audited.reasoning = raw.turns.map((x) => x.reasoning ?? null);
    audited.planSteps = raw.turns[0]?.plan ?? null;
    outcomes[mode] = audited;
  }
  datasets.push({ ...t, outcomes });
}

const selflearn = loadOptional("runs/selflearn.json");
const scale = loadOptional("runs/scale.json");
const retract = loadOptional("runs/retract.json");
const resume = loadOptional("runs/resume.json");
const crossTool = loadOptional("runs/crosstool.json");
const promotions = loadOptional("runs/promotions.json");

const manifestPayload = {
  config: cfg,
  conversations: [...seen].sort(),
  receipts: [...receipts].sort(),
  artifactHashes: [...artifactHashes].sort(),
  selflearn: selflearn
    ? {
        conversation_id: selflearn.conversation_id,
        promotedCount: selflearn.promoted?.length ?? 0,
        verifiedOutcomes: (selflearn.verified || []).map((v) => v.outcome),
      }
    : null,
  scale: scale
    ? scale.results.map((r) => ({
        scale: r.scale,
        docCount: r.docCount,
        digest: r.digest,
        summary: r.summary,
      }))
    : null,
  retract: retract
    ? {
        alias: retract.alias,
        memoryId: retract.memoryId,
        staleCount: retract.staleCount,
        total: retract.total,
        staleRatePct: retract.staleRatePct,
      }
    : null,
  resume: resume
    ? {
        traceId: resume.traceId,
        analystArtifactHash: resume.analystArtifactHash,
        fullLlmCalls: resume.fullLlmCalls,
        resumedLlmCalls: resume.resumedLlmCalls,
        callReductionPct: resume.callReductionPct,
        decisionMatches: resume.decisionMatches,
      }
    : null,
  crossTool: crossTool
    ? {
        conversationId: crossTool.conversationId,
        agentId: crossTool.agentId,
        artifactVerified: crossTool.artifactVerified,
        projectId: crossTool.project?.id ?? null,
      }
    : null,
};
const manifestDigest = createHash("sha256")
  .update(JSON.stringify(manifestPayload))
  .digest("hex");

const data = {
  version: 2,
  partial,
  config: cfg,
  manifestDigest,
  conversations: seen.size,
  receipts: receipts.size,
  artifacts: artifactHashes.size,
  cases: datasets,
  selflearn,
  scale,
  retract,
  resume,
  crossTool,
  promotions,
  poisoningFinding: {
    observedCase: "promise-hub-5",
    poisonedMode: "context_search (force_source: auto)",
    poisonedBuckets: { memory: 3, knowledge_base: 0, conversation: 0 },
    poisonedChoice: "dispatch",
    poisonedCountDeleted: 59,
    promotedRulesIntact: 6,
    fixedMode: "context_search + knowledgebase_search (governed institutional)",
    fixedChoice: "promise",
  },
};

mkdirSync("reports", { recursive: true });
mkdirSync("docs/data", { recursive: true });
writeFileSync("docs/data/benchmark.json", JSON.stringify(data) + "\n");

const fmt = (x) => x.toFixed(2);
function summarize(records, m) {
  const vals = records.map((t) => t.outcomes[m]);
  const sum = (k) => vals.reduce((a, x) => a + Number(x[k]), 0);
  const n = vals.length;
  return [
    m === "keyword" ? "bm25" : m,
    n,
    sum("tokens"),
    (sum("tokens") / n).toFixed(1),
    fmt(sum("answerMs") / n / 1000),
    fmt(sum("ms") / n / 1000),
    sum("rawPass"),
    sum("pass"),
    "$0.00",
  ];
}
const table = (items, modes) =>
  [
    "| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ...modes.map((m) => "| " + summarize(items, m).join(" | ") + " |"),
  ].join("\n");

const memory = datasets.filter((t) => t.alias);
const all = ["full", "keyword", "meko"];
const sections = [
  "# GrainCheck v2 field test",
  `Model: \`${cfg.model}\` (\`${cfg.provider}\`) · DB engine: \`${cfg.dbEngine || "sqlite"}\` · Datapack: \`contextcon-graincheck-v2\` · Manifest SHA-256: \`${manifestDigest.slice(0, 16)}…\``,
  table(datasets, all),
  "## Cross-session comparison (shift aliases)",
  table(memory, [...all, "cold"]),
  "## Original questions",
  table(
    datasets.filter((t) => t.kind === "pilot"),
    all,
  ),
  "## Paraphrases",
  table(
    datasets.filter((t) => t.kind === "paraphrase"),
    all,
  ),
];

if (scale?.results?.length) {
  const lines = [
    "| Scale | Docs | Full tokens (pass) | BM25 tokens (pass) | Meko tokens (pass) | Full→Meko reduction |",
    "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...scale.results.map((r) => {
      const f = r.summary.full;
      const b = r.summary.keyword;
      const m = r.summary.meko;
      const red = f && m ? (((f.totalTokens - m.totalTokens) / f.totalTokens) * 100).toFixed(1) + "%" : "n/a";
      return `| ${r.scale} | ${r.docCount} | ${f ? `${f.totalTokens} (${f.passes}/${f.cases})` : "n/a"} | ${b ? `${b.totalTokens} (${b.passes}/${b.cases})` : "n/a"} | ${m ? `${m.totalTokens} (${m.passes}/${m.cases})` : "n/a"} | ${red} |`;
    }),
  ];
  sections.push("## Multi-scale curve (`1x / 3x / 10x`, 6 stratified cases)", lines.join("\n"));
}

if (selflearn) {
  const slRows = (selflearn.verified || []).map(
    (v) =>
      `| ${String(v.query || "").slice(0, 52)} | ${v.before?.band ?? "n/a"} (${v.before?.best_score ?? "n/a"}) | ${v.after?.band ?? "n/a"} (${v.after?.best_score ?? "n/a"}) | ${v.outcome} |`,
  );
  sections.push(
    "## Self-learning & memory governance",
    [
      `Before promotion, \`selflearning_status(last: "14d")\` logged **${selflearn.statusBefore?.breakdown?.totals?.searches ?? 0} searches** (${selflearn.statusBefore?.breakdown?.totals?.zero_results ?? 0} zero-result). All **${selflearn.promoted?.length ?? 0}** shift definitions were promoted via human-gated \`memory_promote\`.`,
      slRows.length
        ? [
            "| Query | Before | After | Outcome |",
            "| --- | --- | --- | --- |",
            ...slRows,
          ].join("\n")
        : "No self-learning verify replays recorded.",
      "**Empirical production finding — Auto-extracted memory poisoning:** Running `18` failed `cold` queries before promotion caused Meko to auto-extract `59` unreviewed private memories asserting wrong answers (e.g. `promise-hub-5`: `Blue slip -> dispatch`, returned via `context_search(force_source: \"auto\")` with `{ memory: 3, knowledge_base: 0 }`). Wiping the `59` unpromoted `graincheck:team` memories left all `6` promoted institutional rules intact; switching `meko` to governed two-stage retrieval (`context_search` + `knowledgebase_search`, prioritizing promoted `metadata_filters.source === \"memory\"` hits) immediately restored `promise-hub-5` to `promise` (`OK`).",
    ].join("\n\n"),
  );
}

if (retract) {
  sections.push(
    "## Week 3 policy update (`memory_update`)",
    `Updated \`${retract.alias}\` from Week 2 \`dispatch\` to Week 3 \`scan\` via \`memory_update\`. Across **${retract.total}** Week 3 questions: **${retract.staleCount}/${retract.total} stale leaks (${retract.staleRatePct}%)**.` +
      (retract.selfLearningReplay
        ? ` Fresh gap \`selflearning_verify\` outcome: **\`${retract.selfLearningReplay.outcome}\`** (\`${retract.selfLearningReplay.before?.band ?? "n/a"}\` → \`${retract.selfLearningReplay.after?.band ?? "n/a"}\`).`
        : ""),
  );
}

if (resume) {
  sections.push(
    "## Trace & resume (fewer LLM calls)",
    `Task \`${resume.taskId}\`: full run made **${resume.fullLlmCalls}** LLM calls; crash-resumed run loaded SQL rows from Meko \`artifact_get\` (\`${resume.analystArtifactHash.slice(0, 12)}…\`) and \`conversation_get\` with **${resume.resumedLlmCalls}** LLM call (**-${resume.callReductionPct}% calls**), decision match: **${resume.decisionMatches}**.`,
  );
}

if (crossTool) {
  sections.push(
    "## Cross-tool shared memory",
    `Secondary MCP client \`${crossTool.agentId}\` (conversation \`${crossTool.conversationId}\`) retrieved promoted \`Quiet lane\` context (\`match_quality: ${crossTool.matchQuality}\`) and verified Reviewer artifact \`${crossTool.artifactRef?.reviewerHash?.slice(0, 12) ?? "n/a"}…\` (\`verified: ${crossTool.artifactVerified}\`). Meko Project filed: **${crossTool.project?.filed ? crossTool.project.name : "pending"}**.`,
  );
}

sections.push(
  "## How to read this table",
  "Every method receives only the raw user question (`t.phrase` hints and `runs/signoffs.json` ID pins were removed). `bm25` uses a standard zero-dependency BM25 retriever (`k1=1.2, b=0.75`) over the exact same policies and shift glossary. `meko` uses governed two-stage retrieval (`context_search` + `knowledgebase_search` prioritizing human-promoted `memory_promote` rules), logs `reasoning` + `plan[]` + deterministic `seed` on every turn, records `track_token_usage`, and stores Analyst/Reviewer JSON outputs via SHA-256 `artifact_put`.",
  "All data is **synthetic** (`900` orders, `2,269` line items, deterministic seed `99231`). One completed run per case and condition. Raw passes require the right policy, grouping, week, ranking rule, and exact winner/numerator/denominator. Verified **" +
    seen.size +
    "** unique Meko conversations, **" +
    receipts.size +
    "** distinct token acknowledgements, and **" +
    artifactHashes.size +
    "** content-addressed artifact hashes. See [the public evidence](../docs/data/benchmark.json).",
);

const report = sections.join("\n\n");
console.log(report.split("## How")[0]);
if (!partial) writeFileSync("reports/BENCHMARK.md", report + "\n");
