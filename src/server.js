import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { suite, conditions, digest, contracts, topics, corrections } from "./suite.js";
import { execute, bm25Search, choose, parseFilters, llmConfig } from "./engine.js";
import { documents, rank } from "./agents.js";
import { audit, reconcile } from "./audit.js";
import { createStore } from "./db.js";
import { fileURLToPath } from "node:url";
import { loadEnv } from "./env.js";

loadEnv();

const host = "127.0.0.1",
  port = Number(process.env.PORT || 4589);
const addr = host + ":" + port;
const root = fileURLToPath(new URL("../docs/", import.meta.url));
const extensions = {
  html: "text/html; charset=utf-8",
  js: "text/javascript",
  json: "application/json",
  css: "text/css",
  svg: "image/svg+xml",
  woff2: "font/woff2",
  png: "image/png",
  txt: "text/plain",
  xml: "application/xml",
  mp4: "video/mp4",
};
const cloudReady = Boolean((process.env.MEKO_API_KEY || "").trim());
const store = createStore();
let busy = false,
  cloud;

async function ensureCloud() {
  if (!cloud) cloud = await (await import("./meko/relay.js")).relay();
  return cloud;
}

async function runCustomQuestion(question, mode, send) {
  const { week, minimum } = parseFilters(question);
  const remote = mode === "meko";
  const trace = remote ? await (await ensureCloud()).start("Custom / " + week) : null;
  const corpus = [...documents, ...corrections.map((c) => c.text)];
  const source = remote
    ? await cloud.read({ id: "custom", question }, trace, false)
    : mode === "full"
      ? { source: "full history", text: corpus.join("\n") }
      : { source: "bm25", text: bm25Search(question, corpus, { limit: 1 })[0]?.doc || "" };
  send({ phase: "context", source: source.source });
  const pick = async (role, ctx, instruction, choices) => {
    const prompt = [ctx, instruction, "Respond with the matching word: " + choices.join(" or "), "Request: " + question.split("?")[0] + "?"].join("\n");
    const rec = { role, prompt, ...(await choose(prompt, choices)) };
    if (remote) await cloud.record(trace, rec);
    send({ phase: role, choice: rec.choice, tokens: rec.input + rec.output });
    return rec;
  };
  const steward = await pick("steward", source.text, "Select the metric requested by the user. Apply any shift glossary definition in the context if present.", topics);
  const contract = contracts[steward.choice];
  const analyst = await pick("analyst", `Approved metric: ${steward.choice} (${contract.event} per ${contract.population} ${contract.unit}).`, "Which grouping is requested for the SQL query?", ["carrier", "hub"]);
  const plan = { ...contract, group: analyst.choice, week };
  const table = await store.aggregate(plan);
  const brief = `SQL groups: ${analyst.choice} / ${steward.choice}\nname,issues,eligible\n` + table.data.map((x) => [x.name, x.issues, x.eligible].join(",")).join("\n");
  const reviewer = await pick("reviewer", brief, "Classify the ranking criterion (rate or count).", ["count", "rate"]);
  const reconciled = reconcile(question, [steward.choice, analyst.choice, reviewer.choice]);
  const decision = rank("analyst result " + JSON.stringify(reconciled.plan) + " SQL rows " + JSON.stringify(reconciled.rows), { group: reconciled.plan.group, minimum, rank: reconciled.order });
  return {
    question,
    mode,
    dbEngine: store.engine,
    trace: trace?.id ?? null,
    source: source.source,
    turns: [steward, analyst, reviewer].map(({ role, choice, input, output }) => ({ role, choice, input, output })),
    reconciled,
    decision,
  };
}

http
  .createServer(async (req, res) => {
    const reply = (code, body, type = "application/json") => {
      res.writeHead(code, { "Content-Type": type });
      res.end(body);
    };
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (req.headers.host !== addr) return reply(403, "{}");
    const path = req.url.split("?")[0];
    if (req.method === "GET") {
      if (path === "/api/status") {
        const cfg = llmConfig();
        return reply(
          200,
          JSON.stringify({
            local: true,
            cloud: cloudReady,
            dbEngine: store.engine,
            llmProvider: cfg.provider,
            llmModel: cfg.model,
            digest,
          }),
        );
      }
      const file =
        path === "/" ? "index.html" : path === "/demo" ? "demo.html" : path.slice(1);
      const ext = extensions[file.split(".").pop()];
      if (
        /^(?:(?:assets|data|media)\/)?[\w-]+(?:\.[\w-]+)+$/.test(file) &&
        ext &&
        existsSync(root + file)
      )
        return reply(200, readFileSync(root + file), ext);
      return reply(404, readFileSync(root + "404.html"), extensions.html);
    }
    if (
      req.method !== "POST" ||
      !["/api/run", "/api/ask", "/api/promote"].includes(path) ||
      req.headers.origin !== "http://" + addr ||
      req.headers["content-type"] !== "application/json"
    )
      return reply(403, "{}");
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 2048) return reply(413, "{}");
    }
    let args;
    try {
      args = JSON.parse(body);
    } catch {
      return reply(400, "{}");
    }
    if (busy) return reply(409, "{}");
    const provLabel = llmConfig().provider === "ollama" ? "Ollama" : "LLM endpoint";

    if (path === "/api/promote") {
      if (!cloudReady) return reply(503, JSON.stringify({ error: "Meko API key not configured" }));
      if (args?.confirm !== true) return reply(400, JSON.stringify({ error: "Explicit confirm: true required" }));
      const alias = String(args.alias || "").trim();
      const topic = String(args.topic || "").trim();
      if (!alias || alias.length > 64 || !Object.hasOwn(contracts, topic)) {
        return reply(400, JSON.stringify({ error: "Provide valid alias (<=64 chars) and approved topic" }));
      }
      busy = true;
      try {
        const c = await ensureCloud();
        const def = contracts[topic];
        const text = `Shift glossary v2 | ${alias} means the ${topic} metric (${def.event} per ${def.population} ${def.unit}).`;
        const receipt = await c.teach({ alias, topic, text }, { promote: true });
        return reply(200, JSON.stringify(receipt));
      } catch (e) {
        console.warn("Promote failed", e.name);
        return reply(502, JSON.stringify({ error: "Promotion failed; check Meko access." }));
      } finally {
        busy = false;
      }
    }

    if (path === "/api/ask") {
      const question = String(args?.question || "").trim();
      const mode = String(args?.mode || "keyword");
      if (!question || question.length > 500 || !["full", "keyword", "meko"].includes(mode)) {
        return reply(400, JSON.stringify({ error: "Provide question (<=500 chars) and valid mode" }));
      }
      if (mode === "meko" && !cloudReady) return reply(503, "{}");
      busy = true;
      res.writeHead(200, { "Content-Type": "application/x-ndjson" });
      const send = (evt) => res.write(JSON.stringify(evt) + "\n");
      try {
        send({ phase: "start" });
        const value = await runCustomQuestion(question, mode, send);
        send({ phase: "done", value });
      } catch (e) {
        console.warn("Custom run failed", e.name);
        send({
          phase: "error",
          message:
            mode === "meko"
              ? `Check ${provLabel}, Meko access, and explicit week/threshold wording.`
              : `Check ${provLabel} and explicit week/threshold wording.`,
        });
      } finally {
        busy = false;
        res.end();
      }
      return;
    }

    const task = suite.find((t) => t.id === args?.id);
    if (!task || !conditions(task).includes(args.mode)) return reply(400, "{}");
    const remote = ["meko", "cold"].includes(args.mode);
    if (remote && !cloudReady) return reply(503, "{}");
    busy = true;
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    const send = (evt) => res.write(JSON.stringify(evt) + "\n");
    try {
      send({ phase: "start" });
      const activeCloud = remote ? await ensureCloud() : null;
      const run = await execute(
        task,
        args.mode,
        activeCloud,
        { aggregateFn: (p) => store.aggregate(p), engine: store.engine },
        send,
      );
      send({ phase: "done", value: audit(task, run) });
    } catch (e) {
      console.warn("Run failed", e.name, e.cause?.code ?? "");
      if (remote) {
        await cloud?.close().catch(() => {});
        cloud = null;
      }
      send({
        phase: "error",
        message: remote
          ? `Check ${provLabel}, Meko access and the indexed policies.`
          : `Check ${provLabel} and the configured model.`,
      });
    } finally {
      busy = false;
      res.end();
    }
  })
  .listen(port, host, () => console.log("GrainCheck http://" + addr));
