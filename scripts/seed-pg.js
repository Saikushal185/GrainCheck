import assert from "node:assert/strict";
import { loadEnv } from "../src/env.js";
import { createStore, seedPostgres } from "../src/db.js";
import { tasks, rows, oracle } from "../src/cases.js";
import { rank } from "../src/agents.js";

loadEnv();

if (!(process.env.DATABASE_URL || "").trim()) {
  console.error(
    "DATABASE_URL is not set. Add a Postgres URL (e.g. Neon Free or YugabyteDB Aeon Free) to .env first, or keep using built-in node:sqlite.",
  );
  process.exit(1);
}

const store = createStore();
try {
  const inserted = await seedPostgres(store.pool, rows);
  assert.equal(inserted, rows.length);
  for (const t of tasks) {
    const gold = oracle(t);
    const plan = {
      population: gold.population,
      unit: gold.unit,
      event: gold.event,
      group: t.group,
      week: t.week,
    };
    const { data } = await store.aggregate(plan);
    const decision = rank(
      "analyst result " + JSON.stringify(plan) + " SQL rows " + JSON.stringify(data),
      { group: t.group, minimum: t.minimum, rank: t.byCount ? "count" : "rate" },
    );
    assert.equal(decision.name, gold.name, t.id);
    assert.equal(decision.issues, gold.issues, t.id);
    assert.equal(decision.eligible, gold.eligible, t.id);
  }
  console.log({
    engine: store.engine,
    rows: inserted,
    orders: new Set(rows.map((r) => r.id)).size,
    parityChecks: tasks.length,
    status: "OK",
  });
} finally {
  await store.close();
}
