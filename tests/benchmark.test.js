import test from "node:test";
import assert from "node:assert/strict";
import { rows, tasks, oracle, aggregate } from "../src/cases.js";
import { run, rank, keyword } from "../src/agents.js";

test("fixed data includes repeated order lines and six policy pairs", () => {
  assert.equal(rows.length, 2269);
  assert.equal(new Set(rows.map((x) => x.id)).size, 900);
  assert.equal(new Set(tasks.map((t) => t.id)).size, 12);
  for (const t of tasks)
    assert.ok(keyword(t.topic + " policy").startsWith(t.topic + " policy |"));
});

test("all SQL and rank results agree with the independent row scan", () => {
  for (const t of tasks) {
    const { name, issues, eligible, ...plan } = oracle(t);
    const q = { ...plan, group: t.group, week: t.week };
    const { data } = aggregate(q);
    const message =
      "analyst result " +
      JSON.stringify(q) +
      " SQL rows " +
      JSON.stringify(data);
    const answer = rank(message, {
      group: t.group,
      minimum: t.minimum,
      rank: t.byCount ? "count" : "rate",
    });
    assert.equal(answer.name, name, t.id);
    assert.equal(answer.eligible, eligible, t.id);
    assert.equal(answer.issues, issues, t.id);
  }
});

test("threshold, tie and ranking rules affect the decision", () => {
  const msg =
    'analyst result {"group":"hub"} SQL rows ' +
    JSON.stringify([
      { name: "Small", issues: 9, eligible: 10 },
      { name: "West", issues: 15, eligible: 50 },
      { name: "East", issues: 12, eligible: 40 },
      { name: "Large", issues: 20, eligible: 100 },
    ]);
  const req = { minimum: 40, group: "hub", rank: "rate" };
  assert.equal(rank(msg, req).name, "East");
  assert.equal(rank(msg, { ...req, rank: "count" }).name, "Large");
  assert.deepEqual(rank(msg, { ...req, group: "carrier" }), {});
});

test("invalid tool inputs never reach SQL", () => {
  const q = { ...tasks[0], ...oracle(tasks[0]) };
  for (const field of ["group", "week", "unit", "population", "event"])
    assert.throws(
      () => aggregate({ ...q, [field]: "unknown" }),
      /Invalid tool/,
    );
});

test("correct answer with wrong ranking is a failure", async () => {
  const t = tasks[0],
    { population, unit, event } = oracle(t);
  const outputs = [
    { population, unit },
    { population, unit, event, week: t.week, group: t.group },
    { minimum: t.minimum, group: t.group, rank: "count" },
  ];
  const r = await run(t, "full", null, async () => ({
    out: outputs.shift(),
    input: 10,
    output: 5,
  }));
  assert.equal(r.checks.answer, true);
  assert.equal(r.checks.ranking, false);
  assert.equal(r.pass, false);
  assert.equal(r.tokens, 45);
});

test("Meko mode cannot silently fall back to local handoffs", async () => {
  await assert.rejects(run(tasks[0], "meko", null), /mismatch/);
  const store = {
    start: async () => ({}),
    policy: async () => "policy",
    log: async () => {},
    recall: async () => {
      throw Error("retrieval unavailable");
    },
  };
  await assert.rejects(
    run(tasks[0], "meko", store, async () => ({ out: {} })),
    /retrieval unavailable/,
  );
});
