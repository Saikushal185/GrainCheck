import { suite, conditions, digest, corrections } from "../src/suite.js";
import { audit } from "../src/audit.js";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const path = process.argv[2] || "runs/comparison";
const partial = process.argv.includes("--preview");
const load = (f) => JSON.parse(readFileSync(path + "/" + f + ".json", "utf8"));
const cfg = load("config");
assert.equal(cfg.digest, digest);
const refs = JSON.parse(readFileSync("runs/signoffs.json"));
const seen = new Set(),
  receipts = new Set(),
  datasets = [];
for (const t of suite) {
  const modes = conditions(t);
  if (
    partial &&
    modes.some((m) => !existsSync(path + "/" + t.id + "." + m + ".json"))
  )
    continue;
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
      if (mode === "meko" && t.alias) {
        assert.notEqual(raw.trace, refs[t.alias].session);
        assert.equal(raw.source.ref, refs[t.alias].memory);
        assert.equal(raw.source.session, refs[t.alias].session);
        assert.equal(
          raw.source.text,
          corrections.find((x) => x.alias === t.alias).text,
        );
      } else assert.equal(raw.source.source, "knowledgebase_search");
    }
    outcomes[mode] = audit(t, raw);
  }
  datasets.push({ ...t, outcomes });
}
const data = {
  partial,
  config: cfg,
  conversations: seen.size,
  receipts: receipts.size,
  cases: datasets,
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
    m,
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
const report = [
  "# GrainCheck field test",
  table(datasets, all),
  "## Cross-session comparison",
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
  "## How to read this table",
  "Each question runs with the same model and three roles. Full history passes the handbook, glossary and preceding work. Keyword retrieval uses a local index of the same policies and corrections. Meko searches its indexed policies or retrieves a prior shift approval. Cold runs use Meko knowledge search without the shift glossary. The 18 cold runs form a separate comparison.",
  "Raw passes require the right policy, grouping, week, ranking rule and exact answer. A separate deterministic check applies explicit group and rank wording and repeats the SQL and ranking. It cannot change a metric. The checked column includes these repairs. The dashboard exposes each repair. The offline check is timed separately in the evidence file.",
  "Answer time measures the mean from task start through the model decision. Logged time includes outstanding cloud trace writes. The first model load, one-time connection, policy indexing and the six synthetic signoffs are outside both. API fees refer to the local model only. Service quota, power, hardware and retries are excluded. One completed trial per case and method. These are synthetic development questions, not a production accuracy estimate.",
  "Verified " +
    seen.size +
    " Meko conversations and " +
    receipts.size +
    " distinct token acknowledgements. See [the public evidence](../docs/data/benchmark.json) for every question.",
].join("\n\n");
console.log(report.split("## How")[0]);
if (!partial) writeFileSync("reports/BENCHMARK.md", report + "\n");
