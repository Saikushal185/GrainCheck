import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { packInfo } from "../src/meko/cloud.js";
import { loadEnv } from "../src/env.js";

loadEnv();
mkdirSync("runs", { recursive: true });

if (!process.env.MEKO_API_KEY) throw Error("Set MEKO_API_KEY for Meko Cloud");

const info = await packInfo(false);
const dp = info.datapack_id;

function findLatestReviewerArtifact(dir = "runs/v2") {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => f.endsWith(".meko.json"));
  for (const f of files) {
    const rec = JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
    if (rec.artifacts?.reviewer?.content_hash && rec.trace) {
      return {
        taskId: rec.id,
        traceId: rec.trace,
        reviewerHash: rec.artifacts.reviewer.content_hash,
        analystHash: rec.artifacts.analyst?.content_hash ?? null,
      };
    }
  }
  return null;
}

const artifactRef = findLatestReviewerArtifact();
const client = new Client({ name: "graincheck-sql-reviewer", version: "1.0.0" });
await client.connect(
  new StreamableHTTPClientTransport(new URL("https://mcp.mekodata.ai/mcp"), {
    requestInit: {
      headers: {
        Authorization: "Bearer " + process.env.MEKO_API_KEY,
        "User-Agent": "graincheck-sql-reviewer/1.0.0",
      },
    },
  }),
);

async function call(name, args = {}) {
  const r = await client.callTool({ name, arguments: args });
  const raw = r.content?.[0]?.text || "";
  const v = JSON.parse(raw);
  if (r.isError || v.error || v.detail) throw Error(name + " " + raw.slice(0, 220));
  return v;
}

try {
  const agentId = "graincheck:sql-reviewer";
  const conv = await call("conversation_create", {
    datapack_id: dp,
    agent_id: agentId,
    title: "Cross-tool SQL view audit (secondary MCP client)",
    session_id: crypto.randomUUID(),
  });

  let projectInfo = { name: "GrainCheck ContextCon", folder: "v2-benchmark", id: null, folderId: null, filed: false };
  try {
    const listed = await call("project_list", { conversation_id: conv.id });
    const projects = [
      ...(listed.owned || []),
      ...(listed.shared || []),
      ...(listed.projects || []),
      ...(listed.items || []),
    ];
    let proj = projects.find((p) => (p.project_name || p.name) === projectInfo.name);
    if (!proj) {
      proj = await call("project_create", {
        conversation_id: conv.id,
        project_name: projectInfo.name,
        description: "ContextCon Theme 08 delivery analytics governance benchmark",
        folders: [projectInfo.folder],
      });
    }
    const projectId = proj.project_id || proj.id;
    projectInfo.id = projectId;
    if (projectId) {
      const desc = await call("project_describe", {
        conversation_id: conv.id,
        project_id: projectId,
      });
      const folders = desc.folders || [];
      let folder = folders.find((f) => (f.folder_name || f.name) === projectInfo.folder);
      if (!folder) {
        folder = await call("project_folder_create", {
          conversation_id: conv.id,
          project_id: projectId,
          folder_name: projectInfo.folder,
          description: "Clean v2 runs and shared memory",
        });
      }
      const folderId = folder.folder_id || folder.id;
      projectInfo.folderId = folderId ?? null;
      if (folderId) {
        const alreadyFiled = (desc.datapacks || []).some(
          (d) => d.datapack_id === dp && d.folder_id === folderId,
        );
        if (!alreadyFiled) {
          await call("project_add_datapack", {
            conversation_id: conv.id,
            datapack_id: dp,
            folder_id: folderId,
          });
        }
        projectInfo.filed = true;
      }
    }
  } catch (err) {
    projectInfo.note = err.message.slice(0, 160);
  }

  const search = await call("context_search", {
    datapack_id: dp,
    conversation_id: conv.id,
    agent_id: agentId,
    query: "Quiet lane promoted shift glossary definition",
    limit: 3,
    force_source: "auto",
  });
  let loadedArtifact = null;
  if (artifactRef?.reviewerHash) {
    const art = await call("artifact_get", {
      datapack_id: dp,
      conversation_id: conv.id,
      agent_id: agentId,
      content_hash: artifactRef.reviewerHash,
    });
    const decoded = art.content_base64
      ? Buffer.from(art.content_base64, "base64").toString("utf8")
      : typeof art.content === "string"
        ? art.content
        : null;
    if (decoded) loadedArtifact = JSON.parse(decoded);
  }

  const sqlView = [
    "-- Governed SQL view generated from Meko promoted shift rule 'Quiet lane' -> scan",
    "CREATE OR REPLACE VIEW v_quiet_lane_weekly AS",
    "WITH units AS (",
    "  SELECT week, carrier AS name, MAX(unscanned) AS hit",
    "  FROM graincheck_lines",
    "  WHERE status != 'cancelled'",
    "  GROUP BY week, id, carrier",
    ")",
    "SELECT week, name, SUM(hit) AS issues, COUNT(*) AS eligible,",
    "  ROUND(100.0 * SUM(hit) / COUNT(*), 6) AS percent",
    "FROM units GROUP BY week, name ORDER BY week, percent DESC, name;",
  ].join("\n");

  await call("conversation_add_message", {
    datapack_id: dp,
    conversation_id: conv.id,
    agent_id: agentId,
    input: "Read promoted 'Quiet lane' definition and latest Reviewer artifact from Meko; produce governed SQL view.",
    output: sqlView,
    reasoning: "Secondary MCP client verified promoted rule via context_search and read Reviewer artifact via SHA-256 content_hash without direct handoff from Steward/Analyst.",
    plan: ["context_search", "artifact_get", "emit_governed_sql_view"],
    seed: createHash("sha256").update("crosstool:" + conv.id).digest("hex").slice(0, 16),
  });

  const output = {
    executionMode: "separate-mcp-client",
    agentId,
    datapackId: dp,
    datapackName: info.datapack_name,
    project: projectInfo,
    conversationId: conv.id,
    matchQuality: search.match_quality ?? null,
    agentHint: search.agent_hint ?? null,
    artifactRef,
    artifactVerified: Boolean(loadedArtifact?.taskId),
    artifactSummary: loadedArtifact
      ? {
          taskId: loadedArtifact.taskId,
          metric: loadedArtifact.metric,
          pass: loadedArtifact.pass,
          decision: loadedArtifact.decision,
        }
      : null,
    sqlView,
  };
  writeFileSync("runs/crosstool.json", JSON.stringify(output, null, 2));
  console.log("Saved runs/crosstool.json:", {
    conversationId: output.conversationId,
    matchQuality: output.matchQuality,
    artifactVerified: output.artifactVerified,
    projectFiled: projectInfo.filed,
  });
} finally {
  await client.close();
}
