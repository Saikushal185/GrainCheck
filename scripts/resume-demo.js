import { mkdirSync, writeFileSync } from "node:fs";
import { relay } from "../src/meko/relay.js";
import { execute } from "../src/engine.js";
import { suite } from "../src/suite.js";
import { createStore } from "../src/db.js";

mkdirSync("runs", { recursive: true });
const store = createStore();
const cloud = await relay();
try {
  const t = suite.find((x) => x.id === "promise-carrier") || suite[0];
  const fullRun = await execute(t, "meko", cloud, {
    aggregateFn: (p) => store.aggregate(p),
    engine: store.engine,
    saveArtifacts: true,
  });
  const analystHash = fullRun.artifacts?.analyst?.content_hash;
  if (!analystHash) throw Error("Missing Analyst artifact hash for resume test");

  // Simulate process restart: reload trace + Analyst SQL artifact from Meko only.
  const conv = await cloud.getConversation(fullRun.trace);
  const resumedRun = await execute(t, "meko", cloud, {
    aggregateFn: (p) => store.aggregate(p),
    engine: store.engine,
    resumeFrom: {
      traceId: fullRun.trace,
      metric: fullRun.turns[0].choice,
      group: fullRun.turns[1].choice,
      plan: fullRun.plan,
      artifactHash: analystHash,
    },
  });
  const reductionPct = Number(
    (((fullRun.turns.length - resumedRun.turns.length) / fullRun.turns.length) * 100).toFixed(1),
  );
  const output = {
    taskId: t.id,
    traceId: fullRun.trace,
    analystArtifactHash: analystHash,
    messagesFetchedOnResume: conv.messages?.length ?? null,
    fullLlmCalls: fullRun.turns.length,
    resumedLlmCalls: resumedRun.turns.length,
    callReductionPct: reductionPct,
    fullPass: fullRun.pass,
    resumedPass: resumedRun.pass,
    decisionMatches:
      fullRun.decision.name === resumedRun.decision.name &&
      fullRun.decision.issues === resumedRun.decision.issues &&
      fullRun.decision.eligible === resumedRun.decision.eligible,
  };
  writeFileSync("runs/resume.json", JSON.stringify(output, null, 2));
  console.log("Saved runs/resume.json:", output);
} finally {
  await cloud.close();
  await store.close();
}
