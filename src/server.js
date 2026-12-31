import http from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { suite, conditions, digest } from "./suite.js";
import { execute } from "./engine.js";
import { audit } from "./audit.js";
import { fileURLToPath } from "node:url";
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
const local = Boolean(
  process.env.MEKO_API_KEY && existsSync("runs/signoffs.json"),
);
let busy = false,
  cloud;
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
      if (path === "/api/status")
        return reply(
          200,
          JSON.stringify({ local: true, cloud: local, digest }),
        );
      const file = path === "/" ? "index.html" : path === "/demo" ? "demo.html" : path.slice(1);
      const ext = extensions[file.split(".").pop()];
      if (/^(?:(?:assets|data|media)\/)?[\w-]+(?:\.[\w-]+)+$/.test(file) && ext && existsSync(root + file))
        return reply(200, readFileSync(root + file), ext);
      return reply(404, readFileSync(root + "404.html"), extensions.html);
    }
    if (
      req.method !== "POST" ||
      path !== "/api/run" ||
      req.headers.origin !== "http://" + addr ||
      req.headers["content-type"] !== "application/json"
    )
      return reply(403, "{}");
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1024) return reply(413, "{}");
    }
    let args;
    try {
      args = JSON.parse(body);
    } catch {
      return reply(400, "{}");
    }
    const task = suite.find((t) => t.id === args?.id);
    if (!task || !conditions(task).includes(args.mode)) return reply(400, "{}");
    if (busy) return reply(409, "{}");
    const remote = ["meko", "cold"].includes(args.mode);
    if (remote && !local) return reply(503, "{}");
    busy = true;
    res.writeHead(200, { "Content-Type": "application/x-ndjson" });
    const send = (evt) => res.write(JSON.stringify(evt) + "\n");
    try {
      send({ phase: "start" });
      if (remote && !cloud) cloud = await (await import("./meko/relay.js")).relay();
      const refs = remote
        ? JSON.parse(readFileSync("runs/signoffs.json", "utf8"))
        : {};
      const run = await execute(
        task,
        args.mode,
        remote ? cloud : null,
        refs,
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
          ? "Check Ollama, Meko access and the indexed policies."
          : "Check Ollama and the installed model.",
      });
    } finally {
      busy = false;
      res.end();
    }
  })
  .listen(port, host, () => console.log("GrainCheck http://" + addr));
