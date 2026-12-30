import { pack } from "./cloud.js";
import { setTimeout as wait } from "node:timers/promises";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
export async function connect() {
  const client = new Client({ name: "graincheck", version: "0.1.0" });
  const url = new URL("https://mcp.mekodata.ai/mcp");
  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: {
        headers: {
          Authorization: "Bearer " + process.env.MEKO_API_KEY,
          "User-Agent": "graincheck/0.1.0",
        },
      },
    }),
  );

  const datapack_id = await pack();
  async function call(name, args) {
    const r = await client.callTool({
      name,
      arguments: { datapack_id, ...args },
    });
    const raw = r.content[0]?.text || "";
    let v;
    try {
      v = JSON.parse(raw);
    } catch {
      throw Error(name + " returned " + raw.slice(0, 160));
    }
    if (r.isError || v.error || v.detail)
      throw Error(name + " " + raw.slice(0, 230));
    return v;
  }
  const meta = (trace, role) => ({
    conversation_id: trace.id,
    agent_id: "graincheck:" + role,
  });
  return {
    call,
    close: () => client.close(),
    async start(task) {
      const v = await call("conversation_create", {
        title: "GrainCheck " + task,
        agent_id: "graincheck:team",
        session_id: crypto.randomUUID(),
      });
      if (!v.id) throw Error("Missing trace");
      return { id: v.id, task, reads: [], writes: {}, messages: [] };
    },
    async policy(trace, role, query) {
      const { results } = await call("knowledgebase_search", {
        ...meta(trace, role),
        query,
        limit: 1,
      });
      const hit = results[0];
      if (!hit?.chunk_text) throw Error("Missing policy");
      trace.reads.push({ role, query, document: hit.document_id });
      return hit.chunk_text;
    },
    async recall(trace, role, from) {
      const query = trace.task + " " + from + " result";
      for (let i = 0; i < 3; i++) {
        const { results } = await call("memory_search", {
          ...meta(trace, role),
          run_id: trace.id,
          query,
          limit: 5,
        });
        const hit = results.find((m) => m.id === trace.writes[from]);
        if (hit) {
          trace.reads.push({ role, query, memory: hit.id, from: hit.agent_id });
          return hit.memory;
        }
        await wait(1000 * (i + 1));
      }
      throw Error(
        "No matching handoff in the current conversation for " + role,
      );
    },
    async log(trace, role, prompt, result, handoff, model) {
      const m = meta(trace, role);
      if (role !== "reviewer") {
        const saved = await call("memory_add", { ...m, text: handoff });
        trace.writes[role] = saved.results[0].id;
      }
      const msg = await call("conversation_add_message", {
        ...meta(trace, "team"),
        input: prompt,
        output: handoff,
      });
      if (!msg.message_id) throw Error("No message ID");
      const tracked = await call("track_token_usage", {
        conversation_id: trace.id,
        name: "graincheck." + role,
        input_tokens: result.input,
        output_tokens: result.output,
        total_tokens: result.input + result.output,
        model,
        message_id: msg.message_id,
      });
      trace.messages.push({ role, id: msg.message_id, tracked });
    },
  };
}
