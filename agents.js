import { handbook, events, aggregate, oracle } from "./cases.js";

const choices = (...values) => ({ type: "string", enum: values });
const integer = { type: "integer", minimum: 0 };
const roles = [
  [
    "steward",
    "Read only the named policy. Select its population and unit of analysis. Shipped includes transit, delivered does not.",
    {
      population: choices("shipped", "delivered"),
      unit: choices("item", "order"),
    },
  ],
  [
    "analyst",
    "Call the aggregation tool. Follow the steward's population and unit. Use the exact flag in parentheses in the named policy for event, grouping field and week from the question.",
    {
      population: choices("shipped", "delivered"),
      unit: choices("item", "order"),
      event: choices(...events),
      group: choices("hub", "carrier"),
      week: { type: "integer", enum: [1, 2, 3] },
    },
  ],
  [
    "reviewer",
    "Call the ranking tool on the analyst SQL rows. Extract the minimum sample size. Use the word immediately after 'issue' in the question as rank. Check the analyst grouped by the requested dimension.",
    {
      minimum: integer,
      rank: choices("rate", "count"),
      group: choices("hub", "carrier"),
    },
  ],
];
export function rank(handoff, review) {
  const [plan, table] = handoff.split(" SQL rows ");
  const query = JSON.parse(plan.slice("analyst result ".length));
  if (query.group !== review.group) return {};
  const score = (r) =>
    review.rank === "count" ? r.issues : r.issues / r.eligible;
  return (
    JSON.parse(table)
      .filter((r) => r.eligible >= review.minimum)
      .sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name))[0] ||
    {}
  );
}
export const documents = Object.entries(handbook).map(
  ([id, body]) => id + " policy | " + body,
);
export function keyword(query) {
  const words = (s) => new Set(s.toLowerCase().match(/[a-z]+/g));
  const q = words(query);
  const score = (d) => [...words(d)].filter((w) => q.has(w)).length;
  return [...documents].sort((a, b) => score(b) - score(a))[0];
}
export const model = "qwen3:4b-instruct-2507-q4_K_M";
export const settings = {
  temperature: 0,
  seed: 42,
  num_ctx: 4096,
  num_predict: 140,
};
export async function chat(prompt, properties) {
  const format = {
    type: "object",
    properties,
    required: Object.keys(properties),
    additionalProperties: false,
  };
  const resp = await fetch("http://127.0.0.1:11434/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      options: settings,
      stream: false,
      format,
      messages: [{ role: "user", content: prompt }],
    }),
  });
  if (!resp.ok)
    throw Error("Ollama " + resp.status + " " + (await resp.text()));
  const r = await resp.json();
  if (r.done_reason === "length" || !r.prompt_eval_count || !r.eval_count)
    throw Error("Incomplete model run");
  return {
    out: JSON.parse(r.message.content),
    input: r.prompt_eval_count,
    output: r.eval_count,
    modelMs: r.total_duration / 1e6,
  };
}
export async function run(task, mode, store, predict = chat) {
  if (
    !["full", "keyword", "meko"].includes(mode) ||
    (mode === "meko") !== !!store
  )
    throw Error("Mode/store mismatch");
  const start = performance.now();
  const turns = [],
    history = [],
    memory = {};
  const query = task.topic + " policy";
  const trace = store ? await store.start(task.id) : null;
  for (const [role, instruction, fields] of roles) {
    const context = [];
    let evidence;
    if (mode === "full") context.push(...documents, ...history);
    else {
      if (role !== "reviewer")
        context.push(
          store ? await store.policy(trace, role, query) : keyword(query),
        );
      if (role !== "steward") {
        const from = role === "analyst" ? "steward" : "analyst";
        evidence = store ? await store.recall(trace, role, from) : memory[from];
        context.push(evidence);
      }
    }
    const prompt = [
      ...context,
      task.question,
      "Metric: " + query,
      role.toUpperCase() + ": " + instruction,
      "Return JSON fields " + Object.keys(fields).join(", ") + ".",
    ].join("\n");
    const result = await predict(prompt, fields);
    const tool = role === "analyst" ? aggregate(result.out) : undefined;
    const decision =
      role === "reviewer"
        ? rank(evidence ?? history.at(-1), result.out)
        : undefined;
    const handoff =
      role +
      " result " +
      JSON.stringify(result.out) +
      (tool ? " SQL rows " + JSON.stringify(tool.data) : "") +
      (decision ? " decision " + JSON.stringify(decision) : "");
    memory[role] = handoff;
    history.push(role.toUpperCase() + ": " + instruction, handoff);
    turns.push({ role, prompt, ...result, tool, decision });
    if (store) await store.log(trace, role, prompt, result, handoff, model);
  }
  const ms = performance.now() - start;
  const [steward, analyst, review] = turns.map((t) => t.out);
  const gold = oracle(task);
  const same = (v, ref, keys) => keys.every((k) => v[k] === ref[k]);
  const checks = {
    definition: same(steward, gold, ["population", "unit"]),
    plan: same(analyst, { ...gold, ...task }, [
      "population",
      "unit",
      "event",
      "week",
      "group",
    ]),
    ranking:
      review.minimum === task.minimum &&
      review.rank === (task.byCount ? "count" : "rate") &&
      review.group === task.group,
    answer: same(turns[2].decision, gold, ["name", "issues", "eligible"]),
  };
  return {
    id: task.id,
    mode,
    ms,
    trace,
    turns,
    checks,
    gold,
    pass: Object.values(checks).every(Boolean),
    tokens: turns.reduce((n, t) => n + t.input + t.output, 0),
  };
}
