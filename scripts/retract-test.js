import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { relay } from "../src/meko/relay.js";
import { suite } from "../src/suite.js";
import { execute } from "../src/engine.js";
import { createStore } from "../src/db.js";

mkdirSync("runs", { recursive: true });
const store = createStore();
const cloud = await relay();
try {
  const alias = "Slate lane";
  const coldQuery = "What is the Slate lane delivery metric rule?";
  const probeTrace = await cloud.start("Self-learning fresh gap / " + alias);
  const coldSearch = await cloud.call("context_search", {
    conversation_id: probeTrace.id,
    agent_id: "graincheck:steward",
    query: coldQuery,
    limit: 3,
    force_source: "auto",
  });
  await wait(4000);
  const logBefore = await cloud.selfLearningQueryLog(probeTrace.id, {
    band: "all",
    last: "14d",
    page: 1,
  });
  const matchingLog = (logBefore.rows || []).find((row) =>
    (row.query || "").includes(alias),
  );

  const oldDef =
    `Shift glossary v2 (Week 2 superseded) | ${alias} means the dispatch metric (slow per shipped order).`;
  const newDef =
    `Shift glossary v3 (ACTIVE Week 3) | ${alias} means the scan metric (unscanned per shipped order). Supersedes v2 dispatch definition.`;
  const staged = await cloud.teach(
    { alias, topic: "dispatch", text: oldDef },
    { promote: false },
  );
  await cloud.updateMemory(staged.memory, newDef, staged.session);
  await wait(5000);

  let selfLearningReplay = null;
  if (matchingLog) {
    const logId = matchingLog.log_id || matchingLog.id;
    selfLearningReplay = await cloud.selfLearningVerify(probeTrace.id, {
      logId,
    });
    console.log("Fresh selflearning_verify:", alias, selfLearningReplay.outcome);
  }

  const matching = suite
    .filter(
      (t) =>
        t.week === 3 && t.topic === "scan" && t.question.includes(t.phrase),
    )
    .map((t) => ({
      ...t,
      alias,
      question: t.question.replace(t.phrase, alias),
    }));

  const templates = [
    { group: "carrier", minimum: 25, byCount: false },
    { group: "hub", minimum: 28, byCount: false },
    { group: "carrier", minimum: 22, byCount: true },
    { group: "hub", minimum: 31, byCount: true },
    { group: "carrier", minimum: 30, byCount: false },
    { group: "hub", minimum: 20, byCount: true },
  ];
  const week3Cases = [...matching];
  for (let i = 0; week3Cases.length < 6 && i < templates.length; i++) {
    const tpl = templates[i];
    const ask = tpl.byCount ? "the most cases of" : "the highest rate of";
    week3Cases.push({
      id: `retract-w3-${tpl.group}-${i + 1}`,
      kind: "memory",
      topic: "scan",
      alias,
      phrase: alias,
      week: 3,
      group: tpl.group,
      minimum: tpl.minimum,
      byCount: tpl.byCount,
      question: `In week 3, which ${tpl.group} had ${ask} ${alias}? Require at least ${tpl.minimum} eligible units.`,
    });
  }

  const results = [];
  for (const t of week3Cases.slice(0, 6)) {
    const r = await execute(t, "meko", cloud, {
      aggregateFn: (p) => store.aggregate(p),
      engine: store.engine,
      preferMemory: true,
    });
    const staleLeak = r.turns[0].choice === "dispatch";
    results.push({
      id: t.id,
      chosenMetric: r.turns[0].choice,
      expectedMetric: "scan",
      staleLeak,
      pass: r.pass,
      source: r.source.source,
      trace: r.trace,
    });
    console.log(
      "Retract check:",
      t.id,
      "->",
      r.turns[0].choice,
      staleLeak ? "STALE" : "CLEAN",
    );
  }
  const staleCount = results.filter((x) => x.staleLeak).length;
  const output = {
    alias,
    memoryId: staged.memory,
    sessionId: staged.session,
    coldMatchQuality: coldSearch.match_quality ?? null,
    selfLearningReplay,
    staleCount,
    total: results.length,
    staleRatePct: Number(((staleCount / results.length) * 100).toFixed(2)),
    results,
  };
  writeFileSync("runs/retract.json", JSON.stringify(output, null, 2));
  console.log("Saved runs/retract.json — staleRatePct:", output.staleRatePct);
} finally {
  await cloud.close();
  await store.close();
}
