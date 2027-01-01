import { mkdirSync, writeFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { relay } from "../src/meko/relay.js";
import { corrections, suite } from "../src/suite.js";

const confirmPromote = process.argv.includes("--confirm-promote");
mkdirSync("runs", { recursive: true });

const cloud = await relay();
try {
  const coldTasks = corrections.map((note) => ({
    note,
    task: suite.find((t) => t.alias === note.alias),
  }));
  const trace = await cloud.start("Self-learning baseline");
  const coldSearches = [];
  for (const { note, task } of coldTasks) {
    const res = await cloud.call("context_search", {
      conversation_id: trace.id,
      agent_id: "graincheck:steward",
      query: task.question,
      limit: 3,
      force_source: "auto",
    });
    coldSearches.push({
      alias: note.alias,
      query: task.question,
      match_quality: res.match_quality ?? null,
      agent_hint: res.agent_hint ?? null,
    });
    console.log("Cold search:", note.alias, res.match_quality);
  }

  // Allow Meko background query-log ingestion to settle before reading status.
  await wait(4000);

  const statusBefore = await cloud.selfLearningStatus(trace.id, "14d");
  const queryLogBefore = await cloud.selfLearningQueryLog(trace.id, {
    band: "all",
    last: "14d",
    page: 1,
  });
  const shortfalls = [];
  for (const todo of statusBefore.todos || []) {
    if (todo.group === "improve" && todo.searches > 0) {
      shortfalls.push({
        todo_id: todo.id,
        data: await cloud.selfLearningShortfalls(trace.id, todo.id, {
          last: "14d",
          page: 1,
        }),
      });
    }
  }

  const promoted = [];
  const verified = [];
  if (confirmPromote) {
    const promoMap = {};
    for (const { note } of coldTasks) {
      const rec = await cloud.teach(note, { promote: true });
      promoted.push(rec);
      promoMap[note.alias] = rec;
    }
    writeFileSync("runs/promotions.json", JSON.stringify(promoMap, null, 2));
    // Wait for Shared Knowledge RAG indexing before replaying weak searches.
    await wait(8000);

    const logRows = (queryLogBefore.rows || []).slice(0, 6);
    for (const [idx, row] of logRows.entries()) {
      if (idx > 0) await wait(7000);
      const logId = row.log_id || row.id;
      let v = await cloud.selfLearningVerify(trace.id, { logId });
      if (v.indexing && v.test_prompt_id) {
        await wait(8000);
        v = await cloud.selfLearningVerify(trace.id, {
          testPromptId: v.test_prompt_id,
        });
      }
      verified.push({
        log_id: logId,
        query: row.query,
        outcome: v.outcome ?? null,
        before: v.before ?? null,
        after: v.after ?? null,
        indexing: Boolean(v.indexing),
        raw: v,
      });
      console.log("Verified:", logId, v.outcome ?? "unknown");
    }
  }

  const statusAfter = confirmPromote
    ? await cloud.selfLearningStatus(trace.id, "14d")
    : null;
  const output = {
    conversation_id: trace.id,
    confirmPromote,
    coldSearches,
    statusBefore,
    queryLogCount: queryLogBefore.total ?? (queryLogBefore.rows || []).length,
    shortfalls,
    promoted,
    verified,
    statusAfter,
  };
  writeFileSync("runs/selflearn.json", JSON.stringify(output, null, 2));
  console.log("Saved runs/selflearn.json");
} finally {
  await cloud.close();
}
