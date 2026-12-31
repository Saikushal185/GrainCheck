import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { suite, digest, conditions, contracts, corrections } from "../src/suite.js";
import { reconcile } from "../src/audit.js";
import { oracle } from "../src/cases.js";
import { parseFilters, execute } from "../src/engine.js";
const publicRun = JSON.parse(readFileSync(new URL("../docs/data/benchmark.json", import.meta.url)));
test("54 unique cases, each with explicit filters and a valid independent answer", () => {
  assert.equal(new Set(suite.map((x) => x.id)).size, 54);
  assert.equal(suite.filter((t) => t.alias).length, 18);
  assert.equal(publicRun.config.digest, digest);
  for (const t of suite) {
    assert.deepEqual(parseFilters(t.question), {
      week: t.week,
      minimum: t.minimum,
    });
    const g = oracle(t),
      c = contracts[t.topic];
    assert.equal(g.event, c.event);
    assert.equal(g.unit, c.unit);
    assert.equal(g.population, c.population);
    const x = reconcile(t.question, [
      t.topic,
      t.group === "hub" ? "carrier" : "hub",
      t.byCount ? "rate" : "count",
    ]);
    assert.equal(x.edits.length, 2, t.id);
    assert.deepEqual(
      [x.decision.name, x.decision.issues, x.decision.eligible],
      [g.name, g.issues, g.eligible],
      t.id,
    );
  }
});
test("the checker cannot rescue the wrong policy even if the answer matches", () => {
  const t = suite.find((x) => x.id === "scan-hub-7");
  const x = reconcile(t.question, ["dispatch", "hub", "rate"]);
  assert.equal(x.plan.event, "slow");
  assert.equal(x.decision.issues, oracle(t).issues);
  assert.throws(() =>
    reconcile(
      "Which hub had the highest count or rate in week 1? At least 4.",
      ["scan", "hub", "rate"],
    ),
  );
  assert.throws(() => parseFilters("Week 1"));
});
test("every published workflow replays and uses the expected method", () => {
  assert.equal(publicRun.partial, false);
  assert.equal(publicRun.cases.length, suite.length);
  let calls = 0,
    ack = 0;
  for (const [i, t] of suite.entries()) {
    const row = publicRun.cases[i];
    assert.equal(row.id, t.id);
    assert.deepEqual(Object.keys(row.outcomes), conditions(t));
    for (const [mode, r] of Object.entries(row.outcomes)) {
      assert.equal(r.mode, mode);
      assert.equal(r.turns.length, 3);
      assert.equal(
        r.tokens,
        r.turns.reduce((s, x) => s + x.input + x.output, 0),
      );
      assert.equal(r.pass, Object.values(r.checks).every(Boolean));
      assert.deepEqual(r.gold, oracle(t));
      const replay = reconcile(
        t.question,
        r.turns.map((s) => s.choice),
      );
      assert.deepEqual(replay.decision, r.decision);
      assert.deepEqual(replay.rows, r.rows);
      if (mode === "meko" && t.alias)
        assert.equal(
          r.context,
          corrections.find((v) => v.alias === t.alias).text,
        );
      if (mode === "cold") assert.equal(r.source, "knowledgebase_search");
      calls += 3;
      ack += r.receipts;
    }
  }
  assert.equal(calls, 540);
  assert.equal(ack, 216);
});
test("unavailable Meko fails closed before local prediction", async () => {
  await assert.rejects(execute(suite[0], "meko", null, null), /No Meko/);
});
test("reference values never enter an agent prompt", async () => {
  const t = suite[0],
    seen = [],
    selections = ["promise", "carrier", "rate"];
  await execute(
    t,
    "full",
    null,
    null,
    () => {},
    async (prompt) => {
      seen.push(prompt);
      return { choice: selections.shift(), input: 10, output: 1 };
    },
  );
  assert.equal(seen.length, 3);
  for (const prompt of seen)
    assert.doesNotMatch(prompt, /oracle|gold|answer key|expected winner/i);
});
