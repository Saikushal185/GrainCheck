import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { pack } from "./cloud.js";
import { llmConfig } from "../engine.js";
import { loadEnv } from "../env.js";

loadEnv();

function extractText(item) {
  return (
    item?.chunk_text ||
    item?.memory ||
    item?.data ||
    item?.text ||
    item?.content ||
    item?.output ||
    ""
  );
}

function summarizeBuckets(res) {
  const root =
    res?.results && typeof res.results === "object" && !Array.isArray(res.results)
      ? res.results
      : res;
  const buckets = {};
  const texts = [];
  for (const key of ["memory", "knowledge_base", "conversation"]) {
    const raw = root?.[key];
    const items = Array.isArray(raw)
      ? raw
      : Array.isArray(raw?.hits)
        ? raw.hits
        : Array.isArray(raw?.results)
          ? raw.results
          : [];
    buckets[key] = items.length;
    for (const item of items.slice(0, 2)) {
      const text = extractText(item);
      if (text) {
        texts.push({
          bucket: key,
          text,
          ref: item.id || item.document_id || item.memory_id || null,
          score:
            item.rerank_score ??
            item.score ??
            item.raw_similarity_score ??
            null,
        });
      }
    }
  }
  if (!texts.length && Array.isArray(res?.results)) {
    buckets.results = res.results.length;
    for (const item of res.results.slice(0, 1)) {
      const text = extractText(item);
      if (text) {
        texts.push({
          bucket: "results",
          text,
          ref: item.id || item.document_id || item.memory_id || null,
          score: item.rerank_score ?? item.score ?? null,
        });
      }
    }
  }
  return { buckets, texts };
}

export function createRelay(
  client,
  { datapack_id, modelName = llmConfig().model } = {},
) {
  async function call(name, args = {}) {
    if (Object.hasOwn(args, "scope")) {
      throw Error("Deprecated tool-level scope argument is forbidden");
    }
    const r = await client.callTool({
      name,
      arguments: { datapack_id, ...args },
    });
    const raw = r.content?.[0]?.text || "";
    let v;
    try {
      v = JSON.parse(raw);
    } catch {
      throw Error(name + " returned " + raw.slice(0, 160));
    }
    if (r.isError || v.error || v.detail) {
      throw Error(name + " " + raw.slice(0, 230));
    }
    return v;
  }

  const stamp = (id, role) => ({
    conversation_id: id,
    agent_id: "graincheck:" + role,
  });

  async function start(task, { sessionId = crypto.randomUUID() } = {}) {
    const v = await call("conversation_create", {
      title: "GrainCheck " + task,
      agent_id: "graincheck:team",
      session_id: sessionId,
    });
    if (!v.id) throw Error("Missing conversation trace id");
    return { id: v.id, task, sessionId };
  }

  async function teach(note, { promote = false } = {}) {
    const trace = await start("Shift signoff / " + note.alias);
    const saved = await call("memory_add", {
      ...stamp(trace.id, "lead"),
      text: note.text,
    });
    const memoryId = saved.results?.[0]?.id || saved.id;
    if (!memoryId) throw Error("Shift approval was not persisted");
    await call("conversation_add_message", {
      ...stamp(trace.id, "team"),
      input: "Approve terminology for the next shift: " + note.alias,
      output: note.text,
      reasoning:
        "Shift lead recorded operational alias mapping without embedding winners or counts.",
      plan: ["record_shift_definition", promote ? "promote_memory" : "stage_private_memory"],
      seed: createHash("sha256")
        .update("signoff:" + note.alias)
        .digest("hex")
        .slice(0, 16),
    });
    let promoted = false;
    if (promote) {
      await call("memory_promote", {
        ...stamp(trace.id, "lead"),
        memory_ids: [memoryId],
      });
      promoted = true;
    }
    return {
      session: trace.id,
      memory: memoryId,
      alias: note.alias,
      promoted,
    };
  }

  async function updateMemory(memoryId, text, conversationId) {
    return call("memory_update", {
      memory_id: memoryId,
      text,
      conversation_id: conversationId,
      agent_id: "graincheck:lead",
    });
  }

  async function read(t, trace, cold = false, opts = {}) {
    const force_source = cold ? "knowledge_base" : "auto";
    const res = await call("context_search", {
      ...stamp(trace.id, "steward"),
      query: t.question,
      limit: 3,
      force_source,
    });
    const { buckets, texts } = summarizeBuckets(res);
    if (cold) {
      texts.sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
      const best = texts[0];
      return {
        source: "context_search",
        forceSource: force_source,
        text: best
          ? texts.map((x) => x.text).join("\n")
          : "No matching policy or shift glossary entry found in datapack.",
        ref: best?.ref ?? null,
        score: best?.score ?? null,
        buckets,
        matchQuality: res.match_quality ?? null,
        agentHint: res.agent_hint ?? null,
        tokenSavings: res.token_savings ?? null,
        empty: !best,
      };
    }

    // Governed two-stage retrieval: raw question hits both Shared Knowledge & promoted memories
    // without letting unreviewed auto-extracted chat memories override promoted rules.
    if (opts?.preferMemory) {
      const memSearch = await call("memory_search", {
        ...stamp(trace.id, "steward"),
        query: t.question,
        limit: 3,
      });
      const leadMem = (memSearch.results || []).find(
        (m) => m.agent_id === "graincheck:lead" && (m.memory || m.data),
      );
      if (leadMem) {
        return {
          source: "context_search+memory_search",
          forceSource: force_source,
          text: leadMem.memory || leadMem.data,
          ref: leadMem.id ?? null,
          score: leadMem.score ?? null,
          buckets,
          matchQuality: res.match_quality ?? null,
          agentHint: res.agent_hint ?? null,
          tokenSavings: res.token_savings ?? null,
          promotedHit: false,
          empty: false,
        };
      }
    }

    const kbRes = await call("knowledgebase_search", {
      ...stamp(trace.id, "steward"),
      query: t.question,
      limit: 2,
    });
    const kbItems = kbRes.results || [];
    const promotedFirst = [...kbItems].sort((a, b) => {
      const pa = a.metadata_filters?.source === "memory" ? 1 : 0;
      const pb = b.metadata_filters?.source === "memory" ? 1 : 0;
      return pb - pa || (b.rerank_score ?? b.rank ?? 0) - (a.rerank_score ?? a.rank ?? 0);
    });
    const selected = promotedFirst.filter((x) => x.chunk_text).slice(0, 2);
    const trustedFallback = texts.filter((x) => x.bucket === "knowledge_base");
    const best = selected[0];
    return {
      source: "context_search+knowledgebase_search",
      forceSource: force_source,
      text: selected.length
        ? selected.map((x) => x.chunk_text).join("\n")
        : trustedFallback.length
          ? trustedFallback.map((x) => x.text).join("\n")
          : "No matching policy or shift glossary entry found in datapack.",
      ref: best?.document_id ?? best?.id ?? trustedFallback[0]?.ref ?? null,
      score: best?.rerank_score ?? best?.rank ?? trustedFallback[0]?.score ?? null,
      buckets,
      kbHits: selected.length,
      promotedHit: selected.some((x) => x.metadata_filters?.source === "memory"),
      matchQuality: res.match_quality ?? null,
      agentHint: res.agent_hint ?? null,
      tokenSavings: res.token_savings ?? null,
      empty: !selected.length && !trustedFallback.length,
    };
  }

  async function record(trace, turn) {
    const content = turn.role + " -> " + turn.choice;
    const seed = createHash("sha256")
      .update(trace.task + ":" + turn.role)
      .digest("hex")
      .slice(0, 16);
    const { message_id } = await call("conversation_add_message", {
      ...stamp(trace.id, "team"),
      input: turn.prompt,
      output: content,
      reasoning:
        turn.reasoning ||
        `Role ${turn.role} selected ${turn.choice} using temperature 0 and deterministic seed.`,
      plan:
        turn.plan ||
        [
          "context_search",
          "select_contract",
          "sql_aggregate",
          "reconcile_rank",
        ],
      seed,
    });
    if (!message_id) throw Error("Missing message id");
    const usage = await call("track_token_usage", {
      conversation_id: trace.id,
      name: "graincheck." + turn.role,
      input_tokens: turn.input,
      output_tokens: turn.output,
      total_tokens: turn.input + turn.output,
      model: modelName,
      message_id,
    });
    if (!usage.recorded) throw Error("Missing usage acknowledgement");
    return message_id;
  }

  async function saveArtifact(trace, role, filename, payload) {
    const json = JSON.stringify(payload, null, 2);
    const content_base64 = Buffer.from(json, "utf8").toString("base64");
    const res = await call("artifact_put", {
      ...stamp(trace.id, role),
      filename,
      content_base64,
      content_type: "application/json",
    });
    const content_hash = res.content_hash || res.hash;
    if (!content_hash) throw Error("artifact_put did not return content_hash");
    return {
      content_hash,
      filename,
      bytes: Buffer.byteLength(json, "utf8"),
    };
  }

  async function loadArtifact(conversationId, contentHash, role = "reviewer") {
    const res = await call("artifact_get", {
      ...stamp(conversationId, role),
      content_hash: contentHash,
    });
    const raw =
      res.content_base64
        ? Buffer.from(res.content_base64, "base64").toString("utf8")
        : typeof res.content === "string"
          ? res.content
          : null;
    if (!raw) throw Error("artifact_get did not return inline content");
    return JSON.parse(raw);
  }

  async function getConversation(conversationId, agentId = "graincheck:team") {
    return call("conversation_get", {
      conversation_id: conversationId,
      agent_id: agentId,
      include_messages: true,
    });
  }

  async function selfLearningStatus(conversationId, last = "14d") {
    return call("selflearning_status", {
      conversation_id: conversationId,
      last: String(last),
    });
  }

  async function selfLearningQueryLog(
    conversationId,
    { band = "all", last = "14d", page = 1 } = {},
  ) {
    return call("selflearning_query_log", {
      conversation_id: conversationId,
      band,
      last: String(last),
      page,
    });
  }

  async function selfLearningShortfalls(
    conversationId,
    todoId,
    { last = "14d", page = 1 } = {},
  ) {
    return call("selflearning_shortfalls", {
      conversation_id: conversationId,
      todo_id: todoId,
      last: String(last),
      page,
    });
  }

  async function selfLearningVerify(
    conversationId,
    { logId = "", testPromptId = "" } = {},
  ) {
    return call("selflearning_verify", {
      conversation_id: conversationId,
      log_id: logId,
      test_prompt_id: testPromptId,
    });
  }

  return {
    call,
    modelName,
    close: () => client.close(),
    start,
    teach,
    updateMemory,
    read,
    record,
    saveArtifact,
    loadArtifact,
    getConversation,
    selfLearningStatus,
    selfLearningQueryLog,
    selfLearningShortfalls,
    selfLearningVerify,
  };
}

export async function relay() {
  if (!process.env.MEKO_API_KEY) throw Error("Set MEKO_API_KEY for Meko Cloud");
  const datapack_id = await pack(false);
  const client = new Client({ name: "graincheck", version: "1.0.0" });
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://mcp.mekodata.ai/mcp"), {
      requestInit: {
        headers: {
          Authorization: "Bearer " + process.env.MEKO_API_KEY,
          "User-Agent": "graincheck/1.0.0",
        },
      },
    }),
  );
  return createRelay(client, { datapack_id, modelName: llmConfig().model });
}
