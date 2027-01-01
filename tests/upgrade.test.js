import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { selectDatapack } from "../src/meko/cloud.js";
import { createRelay } from "../src/meko/relay.js";
import {
  llmConfig,
  parseChoice,
  choose,
  bm25Search,
  execute,
} from "../src/engine.js";
import { readFileSync } from "node:fs";
import { buildPostgresSql, buildSsl, createStore } from "../src/db.js";
import {
  corpusForScale,
  scaleDigest,
  scaleSliceTasks,
} from "../src/corpus.js";
import { suite, topics } from "../src/suite.js";
import { oracle, tasks } from "../src/cases.js";

test("selectDatapack supports maintainer, shared, owner preference, and explicit ID override", () => {
  const maintainerPack = {
    datapack_id: "dp-maintainer",
    datapack_name: "contextcon-graincheck",
    grant: "maintainer",
  };
  const sharedPack = {
    datapack_id: "dp-shared",
    datapack_name: "contextcon-graincheck",
    grant: "shared",
  };
  const ownerPack = {
    datapack_id: "dp-owner",
    datapack_name: "contextcon-graincheck",
    grant: "owner",
  };
  const opts = { name: "contextcon-graincheck" };
  assert.deepEqual(selectDatapack([maintainerPack], opts), maintainerPack);
  assert.deepEqual(selectDatapack([sharedPack], opts), sharedPack);
  assert.deepEqual(selectDatapack([sharedPack, maintainerPack], opts), maintainerPack);
  assert.deepEqual(selectDatapack([maintainerPack, ownerPack], opts), ownerPack);
  assert.deepEqual(
    selectDatapack([maintainerPack, ownerPack], {
      ...opts,
      datapackId: "dp-maintainer",
    }),
    maintainerPack,
  );
  assert.deepEqual(selectDatapack([], { ...opts, datapackId: "dp-custom" }), {
    datapack_id: "dp-custom",
    datapack_name: "contextcon-graincheck",
    grant: "pinned",
  });
  assert.equal(selectDatapack([], opts), undefined);
});

test("llmConfig defaults to Ollama and supports OpenAI-compatible env vars", () => {
  const def = llmConfig({});
  assert.equal(def.provider, "ollama");
  assert.equal(def.baseUrl, "http://127.0.0.1:11434");

  const compat = llmConfig({
    LLM_BASE_URL: "https://example.invalid/v1///",
    LLM_MODEL: "gpt-test",
    LLM_API_KEY: "sk-test",
  });
  assert.deepEqual(compat, {
    provider: "openai-compatible",
    baseUrl: "https://example.invalid/v1",
    model: "gpt-test",
    apiKey: "sk-test",
  });
});

test("parseChoice accepts JSON string, JSON object, or plain token and rejects invalid choices", () => {
  const choices = ["promise", "scan", "damage"];
  assert.equal(parseChoice('"promise"', choices), "promise");
  assert.equal(parseChoice('{"choice":"scan"}', choices), "scan");
  assert.equal(parseChoice("  damage  ", choices), "damage");
  assert.equal(parseChoice('{"choice":"unknown"}', choices), null);
  assert.equal(parseChoice("not-a-choice", choices), null);
  assert.equal(parseChoice("", choices), null);
});

test("choose handles OpenAI-compatible mode, bearer header, 400 fallback, and fail-closed checks", async () => {
  const calls = [];
  const env = {
    LLM_BASE_URL: "https://llm.example/v1/",
    LLM_MODEL: "test-model",
    LLM_API_KEY: "test-key",
  };
  const res = await choose("Pick scan", ["promise", "scan"], {
    env,
    fetchImpl: async (url, init) => {
      calls.push({ url, init, body: JSON.parse(init.body) });
      if (calls.length === 1) {
        return new Response("unsupported response_format json_schema", {
          status: 400,
        });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"choice":"scan"}' } }],
          usage: { prompt_tokens: 18, completion_tokens: 4 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    },
  });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://llm.example/v1/chat/completions");
  assert.equal(calls[0].init.headers.Authorization, "Bearer test-key");
  assert.ok(calls[0].body.response_format);
  assert.equal(calls[1].body.response_format, undefined);
  assert.equal(res.choice, "scan");
  assert.equal(res.input, 18);
  assert.equal(res.output, 4);
  assert.ok(Number.isFinite(res.modelMs));

  await assert.rejects(
    choose("Pick scan", ["promise", "scan"], {
      env,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"choice":"scan"}' } }],
            usage: {},
          }),
          { status: 200 },
        ),
    }),
    /Invalid agent output/,
  );

  await assert.rejects(
    choose("Pick scan", ["promise", "scan"], {
      env,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"choice":"bogus"}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 2 },
          }),
          { status: 200 },
        ),
    }),
    /Invalid agent output/,
  );
});

test("corpus scales cleanly across 1x/3x/10x and BM25 retrieves canonical policy docs", () => {
  const c1 = corpusForScale("1x");
  const c3 = corpusForScale("3x");
  const c10 = corpusForScale("10x");
  assert.equal(c1.length, 6);
  assert.equal(c3.length, 18);
  assert.equal(c10.length, 60);
  assert.equal(new Set(c10).size, 60);
  assert.notEqual(scaleDigest("1x"), scaleDigest("10x"));
  assert.equal(scaleSliceTasks.length, topics.length);
  for (const t of scaleSliceTasks) assert.ok(t?.id);

  const hit = bm25Search(
    "Which carrier had the highest rate of packing errors on the pick list?",
    c10,
    { limit: 1 },
  )[0];
  assert.ok(hit.doc.startsWith("packing policy |"));
});

test("buildPostgresSql enforces strict allowlist and createStore defaults to sqlite", async () => {
  const gold = oracle(tasks[0]);
  const built = buildPostgresSql({
    week: tasks[0].week,
    group: tasks[0].group,
    population: gold.population,
    unit: gold.unit,
    event: gold.event,
  });
  assert.deepEqual(built.values, [tasks[0].week]);
  assert.match(built.sql, /WHERE week = \$1/);
  assert.match(built.sql, /graincheck_lines/);

  for (const field of ["group", "week", "unit", "population", "event"]) {
    assert.throws(
      () =>
        buildPostgresSql({
          week: tasks[0].week,
          group: tasks[0].group,
          population: gold.population,
          unit: gold.unit,
          event: gold.event,
          [field]: "DROP TABLE",
        }),
      /Invalid tool parameters/,
    );
  }

  const store = createStore({});
  assert.equal(store.engine, "sqlite");
  const res = await store.aggregate({
    week: tasks[0].week,
    group: tasks[0].group,
    population: gold.population,
    unit: gold.unit,
    event: gold.event,
  });
  assert.ok(res.data.length > 0);
  await store.close();
});

test("buildPostgresSql groups order-level aggregates by id and selected dimension, and buildSsl honors verify modes", () => {
  const orderSql = buildPostgresSql({
    week: 1,
    group: "carrier",
    population: "delivered",
    unit: "order",
    event: "late",
  }).sql;
  assert.match(orderSql, /GROUP BY id, carrier/);

  const orderHubSql = buildPostgresSql({
    week: 2,
    group: "hub",
    population: "shipped",
    unit: "order",
    event: "unscanned",
  }).sql;
  assert.match(orderHubSql, /GROUP BY id, hub/);

  const itemSql = buildPostgresSql({
    week: 1,
    group: "carrier",
    population: "delivered",
    unit: "item",
    event: "broken",
  }).sql;
  assert.match(itemSql, /GROUP BY row_id/);

  assert.deepEqual(buildSsl("postgres://u:p@h/db?sslmode=verify-full"), {
    rejectUnauthorized: true,
  });
  assert.deepEqual(buildSsl("postgres://u:p@h/db?sslmode=verify-ca"), {
    rejectUnauthorized: true,
  });
  assert.deepEqual(buildSsl("postgres://u:p@h/db?sslmode=require"), {
    rejectUnauthorized: false,
  });
  assert.equal(buildSsl("postgres://u:p@h/db"), undefined);
});

test("createRelay rejects unreviewed auto-memory hits when knowledgebase_search misses", async () => {
  const mockClient = {
    async close() {},
    async callTool({ name }) {
      if (name === "context_search") {
        return {
          content: [
            {
              text: JSON.stringify({
                match_quality: "high",
                results: {
                  memory: [
                    { id: "mem-bad", memory: "POISONED private memory", score: 0.99 },
                  ],
                  knowledge_base: [],
                  conversation: {
                    hits: [{ id: "conv-bad", content: "POISONED chat hit", score: 0.95 }],
                    thread: [],
                  },
                },
              }),
            },
          ],
        };
      }
      if (name === "knowledgebase_search") {
        return { content: [{ text: JSON.stringify({ results: [], count: 0 }) }] };
      }
      return { content: [{ text: JSON.stringify({ ok: true }) }] };
    },
  };
  const r = createRelay(mockClient, { datapack_id: "dp-v2" });
  const ctx = await r.read(suite[0], { id: "conv-1" }, false);
  assert.equal(ctx.empty, true);
  assert.doesNotMatch(ctx.text, /POISONED/);
  assert.equal(ctx.buckets.memory, 1);
  assert.equal(ctx.buckets.conversation, 1);
});

test("execute includes shift glossary entries in scale baselines and crosstool view groups by week and carrier", async () => {
  const t = scaleSliceTasks.find((x) => x.kind === "memory");
  const seenFull = [];
  const seenBm25 = [];
  const corpus = corpusForScale("1x");
  await execute(t, "full", null, { corpus }, () => {}, async (prompt) => {
    seenFull.push(prompt);
    return { choice: [t.topic, t.group, t.byCount ? "count" : "rate"][seenFull.length - 1], input: 10, output: 1, modelMs: 1 };
  });
  await execute(t, "keyword", null, { corpus }, () => {}, async (prompt) => {
    seenBm25.push(prompt);
    return { choice: [t.topic, t.group, t.byCount ? "count" : "rate"][seenBm25.length - 1], input: 10, output: 1, modelMs: 1 };
  });
  assert.match(seenFull[0], new RegExp(t.alias));
  assert.match(seenBm25[0], new RegExp(t.alias));

  const crosstoolSrc = readFileSync(new URL("../scripts/crosstool.js", import.meta.url), "utf8");
  assert.match(crosstoolSrc, /SELECT week, carrier AS name/);
  assert.match(crosstoolSrc, /GROUP BY week, id, carrier/);
  assert.match(crosstoolSrc, /GROUP BY week, name ORDER BY week/);
});

test("createRelay wires all live Meko pillars cleanly with zero deprecated scope args", async () => {
  const recorded = [];
  const artifacts = new Map();
  const mockClient = {
    async close() {},
    async callTool({ name, arguments: args }) {
      recorded.push({ name, args });
      if (name === "conversation_create")
        return { content: [{ text: JSON.stringify({ id: "conv-1" }) }] };
      if (name === "memory_add")
        return {
          content: [{ text: JSON.stringify({ results: [{ id: "mem-1" }] }) }],
        };
      if (name === "memory_promote")
        return { content: [{ text: JSON.stringify({ promoted: 1 }) }] };
      if (name === "context_search")
        return {
          content: [
            {
              text: JSON.stringify({
                match_quality: "high",
                agent_hint: "Use promoted shift rule.",
                token_savings: { tokens_saved: 4800, total_tokens: 1000 },
                results: {
                  memory: [
                    { id: "mem-1", memory: "Wrong auto chat memory", score: 0.91 },
                  ],
                  knowledge_base: [],
                  conversation: { hits: [], thread: [] },
                },
              }),
            },
          ],
        };
      if (name === "knowledgebase_search")
        return {
          content: [
            {
              text: JSON.stringify({
                results: [
                  {
                    id: "kb-prom-1",
                    document_id: "doc-prom-1",
                    chunk_text: "Shift glossary v2 | Quiet lane means the scan metric.",
                    metadata_filters: { source: "memory", agent_id: "graincheck:lead" },
                    rerank_score: 0.88,
                  },
                ],
                count: 1,
              }),
            },
          ],
        };
      if (name === "conversation_add_message")
        return { content: [{ text: JSON.stringify({ message_id: "msg-1" }) }] };
      if (name === "track_token_usage")
        return { content: [{ text: JSON.stringify({ recorded: true }) }] };
      if (name === "artifact_put") {
        artifacts.set("hash-abc", args.content_base64);
        return {
          content: [{ text: JSON.stringify({ content_hash: "hash-abc" }) }],
        };
      }
      if (name === "artifact_get")
        return {
          content: [
            {
              text: JSON.stringify({
                content_base64: artifacts.get(args.content_hash),
              }),
            },
          ],
        };
      if (name.startsWith("selflearning_"))
        return { content: [{ text: JSON.stringify({ ok: true }) }] };
      return { content: [{ text: JSON.stringify({ ok: true }) }] };
    },
  };

  const r = createRelay(mockClient, {
    datapack_id: "dp-v2",
    modelName: "qwen3.5-4b",
  });
  const trace = await r.start("test-task");
  const taught = await r.teach(
    { alias: "Quiet lane", text: "Quiet lane means scan" },
    { promote: true },
  );
  assert.equal(taught.promoted, true);

  const ctx = await r.read(suite[0], trace, false);
  assert.equal(ctx.source, "context_search+knowledgebase_search");
  assert.equal(ctx.matchQuality, "high");
  assert.equal(ctx.promotedHit, true);
  assert.match(ctx.text, /Quiet lane means the scan metric/);
  assert.equal(ctx.buckets.memory, 1);

  await r.record(trace, {
    role: "steward",
    prompt: "p",
    choice: "promise",
    input: 20,
    output: 3,
    reasoning: "matched policy",
    plan: ["context_search", "select_contract"],
  });

  const saved = await r.saveArtifact(trace, "analyst", "sql.json", {
    rows: [{ name: "West", issues: 5, eligible: 20 }],
  });
  const loaded = await r.loadArtifact(trace.id, saved.content_hash, "reviewer");
  assert.equal(loaded.rows[0].name, "West");

  await r.selfLearningStatus(trace.id);
  await r.selfLearningQueryLog(trace.id);
  await r.selfLearningShortfalls(trace.id, "add_context");

  for (const call of recorded) {
    assert.equal(
      Object.hasOwn(call.args, "scope"),
      false,
      `scope forbidden in ${call.name}`,
    );
  }
  const usageCall = recorded.find((c) => c.name === "track_token_usage");
  assert.equal(usageCall.args.model, "qwen3.5-4b");
  const msgCall = recorded.find(
    (c) => c.name === "conversation_add_message" && c.args.input === "p",
  );
  assert.equal(msgCall.args.reasoning, "matched policy");
  assert.deepEqual(msgCall.args.plan, ["context_search", "select_contract"]);
  assert.ok(msgCall.args.seed);
  const csCall = recorded.find((c) => c.name === "context_search");
  assert.equal(csCall.args.query, suite[0].question);
  for (const sl of recorded.filter((c) =>
    c.name.startsWith("selflearning_"),
  )) {
    assert.equal(typeof sl.args.last, "string");
    assert.equal(sl.args.last, "14d");
  }
  await assert.rejects(
    r.call("memory_search", { scope: "read" }),
    /scope argument is forbidden/,
  );
});

test("execute supports Trace & Resume (-66.7% LLM calls) and removes t.phrase hints", async () => {
  const t = tasks[0];
  const gold = oracle(t);
  const seenPrompts = [];
  const choices = [t.topic, t.group, t.byCount ? "count" : "rate"];
  const full = await execute(
    t,
    "keyword",
    null,
    null,
    () => {},
    async (prompt) => {
      seenPrompts.push(prompt);
      return { choice: choices.shift(), input: 12, output: 2, modelMs: 1 };
    },
  );
  assert.equal(full.pass, true);
  assert.equal(full.turns.length, 3);
  assert.doesNotMatch(seenPrompts[0], /Select the metric for '/);

  let resumeCalls = 0;
  const mockCloud = {
    async loadArtifact() {
      return { rows: full.rows, sql: full.sql };
    },
    async record() {
      return "msg-resume";
    },
    async saveArtifact() {
      return { content_hash: "rev-hash", filename: "rev.json", bytes: 10 };
    },
  };
  const resumed = await execute(
    t,
    "meko",
    mockCloud,
    {
      resumeFrom: {
        traceId: "trace-orig",
        metric: t.topic,
        group: t.group,
        plan: full.plan,
        artifactHash: "analyst-hash",
      },
    },
    () => {},
    async () => {
      resumeCalls++;
      return {
        choice: t.byCount ? "count" : "rate",
        input: 10,
        output: 2,
        modelMs: 1,
      };
    },
  );
  assert.equal(resumeCalls, 1);
  assert.equal(resumed.resumed, true);
  assert.equal(resumed.turns.length, 1);
  assert.equal(resumed.pass, true);
  assert.equal(resumed.decision.name, gold.name);
});

test(".env is strictly ignored by git", () => {
  const out = execFileSync("git", ["check-ignore", ".env"], {
    cwd: new URL("../", import.meta.url),
    encoding: "utf8",
  }).trim();
  assert.equal(out, ".env");
});
