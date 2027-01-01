import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { loadEnv } from "../src/env.js";
import { packInfo } from "../src/meko/cloud.js";
import { choose, llmConfig } from "../src/engine.js";

loadEnv();

const envKeys = [
  "MEKO_API_KEY",
  "MEKO_DATAPACK_NAME",
  "MEKO_DATAPACK_ID",
  "DATABASE_URL",
  "LLM_BASE_URL",
  "LLM_MODEL",
  "LLM_API_KEY",
];

console.log("=== Environment status (values masked) ===");
for (const key of envKeys) {
  const present = Boolean((process.env[key] || "").trim());
  console.log(`${key}: ${present ? "SET" : "MISSING"}`);
}

if ((process.env.MEKO_API_KEY || "").trim()) {
  console.log("\n=== Meko Cloud MCP probe (0 conversation turns used) ===");
  const info = await packInfo(false);
  const dp = info.datapack_id;

  const client = new Client({ name: "graincheck-probe", version: "1.0.0" });
  const transport = new StreamableHTTPClientTransport(
    new URL("https://mcp.mekodata.ai/mcp"),
    {
      requestInit: {
        headers: {
          Authorization: "Bearer " + process.env.MEKO_API_KEY,
          "User-Agent": "graincheck/1.0.0",
        },
      },
    },
  );

  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();
    const callJson = async (name, args = {}) => {
      const r = await client.callTool({
        name,
        arguments: { datapack_id: dp, ...args },
      });
      const raw = r.content?.[0]?.text || "";
      try {
        return JSON.parse(raw);
      } catch {
        return { error: raw.slice(0, 200), isError: Boolean(r.isError) };
      }
    };

    const convs = await callJson("conversation_list", { limit: 100 });
    const convItems = convs.conversations || [];
    const cid = convItems[0]?.id;

    const summary = {
      name: info.datapack_name,
      grant: info.grant,
      id: dp,
      kb_docs: null,
      private_memories: null,
      promoted_memories: null,
      conversations: convs.has_more ? `${convItems.length}+` : convItems.length,
      selflearning_searches: null,
      amp_ysql_configured: null,
    };

    if (cid) {
      const [desc, privMem, promMem, sl] = await Promise.all([
        callJson("datapack_describe", {
          conversation_id: cid,
          include_status: true,
        }),
        callJson("memory_get_all", {
          conversation_id: cid,
          page: 1,
          page_size: 1,
        }),
        callJson("memory_get_all", {
          conversation_id: cid,
          promoted: true,
          page: 1,
          page_size: 1,
        }),
        callJson("selflearning_status", {
          conversation_id: cid,
          last: "14d",
        }),
      ]);
      summary.kb_docs = desc.knowledge_count ?? null;
      summary.private_memories = privMem.total ?? desc.memory_count ?? null;
      summary.promoted_memories =
        promMem.total ?? desc.collective_memory_count ?? null;
      summary.selflearning_searches = sl.breakdown?.totals?.searches ?? null;
      summary.amp_ysql_configured = Boolean(
        desc.datapack_ysql_connection_string,
      );
    }

    console.log("Datapack inventory:", summary);
    console.log("Tool counts:", {
      total: names.length,
      context_search: names.includes("context_search"),
      memory_promote: names.includes("memory_promote"),
      project_tools: names.filter((n) => n.startsWith("project_")).length,
      selflearning_tools: names.filter((n) => n.startsWith("selflearning_")),
      artifact_tools: names.filter((n) => n.startsWith("artifact_")),
      db_or_amp_tools: names.filter(
        (n) => n.startsWith("db_") || n.includes("amp"),
      ),
    });
  } finally {
    await client.close();
  }
}

if (process.argv.includes("--llm")) {
  console.log("\n=== LLM probe ===");
  const cfg = llmConfig();
  const result = await choose("Warm up. Choose ready.", ["ready"]);
  console.log({
    provider: cfg.provider,
    model: cfg.model,
    choice: result.choice,
    input: result.input,
    output: result.output,
    modelMs: Math.round(result.modelMs),
  });
}
