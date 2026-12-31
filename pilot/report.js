import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fingerprint, tasks } from "../src/cases.js";
import assert from "node:assert/strict";

const dir = process.argv[2],
  dest = process.argv[3];
if (!dir)
  throw Error("Usage: node pilot/report.js runs/<timestamp> [output-directory]");
const read = (name) =>
  JSON.parse(readFileSync(join(dir, name + ".json"), "utf8"));
const config = read("config");
const { modes, cases } = config;
assert.equal(config.fingerprint, fingerprint, "Data or tasks changed");
assert.deepEqual(
  cases,
  tasks.map((t) => t.id),
  "Only a complete run can produce a report",
);
const rows = [];
const conversations = new Set();
for (const id of cases)
  for (const mode of modes) {
    const r = read(id + "." + mode);
    assert.equal(r.mode, mode);
    assert.equal(r.id, id);
    assert.equal(r.turns.length, 3);
    assert.equal(
      r.tokens,
      r.turns.reduce((s, t) => s + t.input + t.output, 0),
    );
    assert.equal(r.pass, Object.values(r.checks).every(Boolean));
    if (mode === "meko") {
      assert.ok(!conversations.has(r.trace.id));
      conversations.add(r.trace.id);
      assert.equal(r.trace.messages.length, 3);
      assert.ok(r.trace.messages.every((m) => m.tracked.recorded === true));
      assert.equal(r.trace.reads.filter((x) => x.document).length, 2);
      for (const role of ["steward", "analyst"]) {
        const saved = r.trace.writes[role];
        assert.ok(
          saved &&
            r.trace.reads.some(
              (x) => x.memory === saved && x.from === "graincheck:" + role,
            ),
        );
      }
    }
    rows.push(r);
  }
const summary = {},
  n = cases.length;
for (const mode of modes) {
  const subset = rows.filter((r) => r.mode === mode);
  const total = (f) => subset.reduce((s, r) => s + f(r), 0);
  const sorted = subset.map((r) => r.ms).sort((a, b) => a - b);
  summary[mode] = {
    tokens: total((r) => r.tokens),
    input: total((r) => r.turns.reduce((s, t) => s + t.input, 0)),
    output: total((r) => r.turns.reduce((s, t) => s + t.output, 0)),
    meanSeconds: total((r) => r.ms) / (n * 1000),
    medianSeconds: (sorted[n / 2 - 1] + sorted[n / 2]) / 2000,
    strict: total((r) => +r.pass),
    correct: total((r) => +r.checks.answer),
  };
}
const names = { full: "Full history", keyword: "Keyword", meko: "Meko" };
const num = (n) => n.toLocaleString("en-US");
const pct = (x) => (100 * x).toFixed(1) + "%";
const out = [
  "# GrainCheck results",
  "",
  "Run " +
    dir.split(/[\\/]/).at(-1) +
    " · " +
    n +
    " delivery questions · " +
    rows.length * 3 +
    " model calls",
  "",
  "| Context | Total tokens | Tokens/task | Mean time | Median time | Model API spend | Correct answer | Strict pass |",
  "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
];
for (const mode of ["full", "keyword", "meko"].filter((m) =>
  modes.includes(m),
)) {
  const s = summary[mode];
  out.push(
    "| " +
      [
        names[mode],
        num(s.tokens),
        (s.tokens / n).toFixed(1),
        s.meanSeconds.toFixed(2) + " s",
        s.medianSeconds.toFixed(2) + " s",
        "$0.00",
        s.correct + "/" + n,
        s.strict + "/" + n,
      ].join(" | ") +
      " |",
  );
}
if (summary.meko) {
  const { full, keyword, meko } = summary;
  const identical = cases.filter((id) => {
    const prompts = (mode) =>
      rows
        .find((r) => r.mode === mode && r.id === id)
        .turns.map((t) => t.prompt);
    return (
      JSON.stringify(prompts("meko")) === JSON.stringify(prompts("keyword"))
    );
  }).length;
  const changes = cases.map((id) =>
    ["full", "meko"].map(
      (m) => rows.find((r) => r.mode === m && r.id === id).pass,
    ),
  );
  out.push(
    "",
    "Meko reduced model tokens by **" +
      pct(1 - meko.tokens / full.tokens) +
      "** versus full history. Mean elapsed time was " +
      (meko.meanSeconds / full.meanSeconds).toFixed(2) +
      " times the baseline. Of the paired questions, " +
      changes.filter(([a, b]) => !a && b).length +
      " improved and " +
      changes.filter(([a, b]) => a && !b).length +
      " regressed on strict grading.",
    "",
    "The keyword control produced identical prompts on " +
      identical +
      " of " +
      n +
      " tasks. The absolute token difference between Meko and keyword search was " +
      Math.abs(keyword.tokens - meko.tokens) +
      " tokens. This small catalog can be searched by exact policy name, so the comparison cannot establish a unique token advantage for Meko.",
    "",
    "Verified " +
      conversations.size +
      " distinct Meko conversations, " +
      2 * n +
      " cross-agent memory reads and " +
      3 * n +
      " token acknowledgments.",
  );
}
out.push(
  "",
  "## Per-question audit",
  "",
  "A failure lists every failed check. Each entry ends with the input plus output token count.",
  "",
  "| Question | " + modes.map((m) => names[m]).join(" | ") + " |",
  "| --- |" + modes.map(() => " --- |").join(""),
);
for (const id of cases) {
  out.push(
    "| " +
      id +
      " | " +
      rows
        .filter((r) => r.id === id)
        .map(
          (r) =>
            (r.pass
              ? "Pass"
              : Object.keys(r.checks)
                  .filter((k) => !r.checks[k])
                  .join(", ")) +
            " · " +
            r.tokens,
        )
        .join(" | ") +
      " |",
  );
}
out.push(
  "",
  "The totals cover model inference. Elapsed time includes network calls and trace writes. Local compute, electricity and Meko service usage are excluded from model API spend. See [methodology](https://github.com/Saikushal185/GrainCheck/tree/main/pilot#method) for scope and limitations.",
  "",
);
console.log(out.join("\n"));
if (dest) {
  mkdirSync(dest, { recursive: true });
  writeFileSync(join(dest, "RESULTS.md"), out.join("\n"));
  const safe = rows.map(({ id, mode, ms, checks, gold, turns }) => ({
    id,
    mode,
    ms,
    checks,
    gold,
    turns: turns.map(({ role, input, output, out, tool, decision }) => ({
      role,
      input,
      output,
      out,
      rows: tool?.data,
      decision,
    })),
  }));
  writeFileSync(
    join(dest, "evidence.json"),
    JSON.stringify({ config, summary, rows: safe }, null, 2) + "\n",
  );
}
