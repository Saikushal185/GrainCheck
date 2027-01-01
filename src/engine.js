import {topics,contracts,corrections,conditions} from "./suite.js";
import {model,documents,rank} from "./agents.js";
import {aggregate,oracle} from "./cases.js";
import {loadEnv} from "./env.js";
loadEnv();
export const params={temperature:0,seed:42,num_ctx:2048,num_predict:48};
export const catalog=[...documents,...corrections.map(c=>c.text.split(". ")[0]+".")];
export function llmConfig(env=process.env){
 const rawBase=(env.LLM_BASE_URL||"").trim().replace(/\/+$/,"");
 const chosenModel=(env.LLM_MODEL||"").trim()||model;
 if(rawBase){
  return {provider:"openai-compatible",baseUrl:rawBase,model:chosenModel,apiKey:(env.LLM_API_KEY||"").trim()};
 }
 return {provider:"ollama",baseUrl:"http://127.0.0.1:11434",model:chosenModel,apiKey:""};
}
export function parseChoice(raw,choices){
 if(typeof raw!=="string")return null;
 const trimmed=raw.trim();
 if(!trimmed)return null;
 try{
  const parsed=JSON.parse(trimmed);
  if(typeof parsed==="string"&&choices.includes(parsed))return parsed;
  if(parsed&&typeof parsed==="object"&&typeof parsed.choice==="string"&&choices.includes(parsed.choice))return parsed.choice;
  return null;
 }catch{
  const unquoted=trimmed.replace(/^["'`]|["'`]$/g,"").trim().toLowerCase();
  return choices.find(c=>c.toLowerCase()===unquoted)||null;
 }
}
export function bm25Search(query, docs, { k1 = 1.2, b = 0.75, limit = 1 } = {}) {
  const tokenize = (s) => (s || "").toLowerCase().match(/[a-z0-9]+/g) || [];
  const qTerms = tokenize(query);
  const tokenizedDocs = docs.map((d) => tokenize(d));
  const n = tokenizedDocs.length;
  if (!n) return [];
  const avgdl = tokenizedDocs.reduce((a, t) => a + t.length, 0) / n || 1;
  const df = new Map();
  for (const tokens of tokenizedDocs) {
    for (const term of new Set(tokens)) {
      df.set(term, (df.get(term) || 0) + 1);
    }
  }
  const scored = tokenizedDocs.map((tokens, index) => {
    const tf = new Map();
    for (const term of tokens) tf.set(term, (tf.get(term) || 0) + 1);
    const dl = tokens.length;
    let score = 0;
    for (const term of qTerms) {
      const f = tf.get(term) || 0;
      if (!f) continue;
      const docFreq = df.get(term) || 0;
      const idf = Math.log(1 + (n - docFreq + 0.5) / (docFreq + 0.5));
      score += (idf * (f * (k1 + 1))) / (f + k1 * (1 - b + (b * dl) / avgdl));
    }
    return { doc: docs[index], score, index };
  });
  scored.sort((x, y) => y.score - x.score || x.index - y.index);
  return scored.slice(0, limit);
}
export function search(query, docs) {
  const candidates = docs || [
    ...documents,
    ...corrections.map((c) => c.text),
  ];
  return bm25Search(query, candidates, { limit: 1 })[0]?.doc || "";
}
export async function choose(prompt,choices,{fetchImpl=fetch,env=process.env}={}){
 const cfg=llmConfig(env);
 if(cfg.provider==="ollama"){
  const resp=await fetchImpl(cfg.baseUrl+"/api/chat",{method:"POST",headers:{"Content-Type":"application/json"},
   signal:AbortSignal.timeout(90000),body:JSON.stringify({model:cfg.model,options:params,stream:false,format:{type:"string",enum:choices},
   messages:[{role:"user",content:prompt}]})});
  if(!resp.ok)throw Error("Ollama returned "+resp.status);
  const r=await resp.json();
  const choice=parseChoice(r.message?.content,choices);
  if(!choice||!r.prompt_eval_count||!r.eval_count) throw Error("Invalid agent output");
  return {choice,input:r.prompt_eval_count,output:r.eval_count,modelMs:r.total_duration/1e6};
 }
 const endpoint=cfg.baseUrl.endsWith("/chat/completions")?cfg.baseUrl:cfg.baseUrl+"/chat/completions";
 const headers={"Content-Type":"application/json",...(cfg.apiKey?{Authorization:"Bearer "+cfg.apiKey}:{})};
 const baseBody={
  model:cfg.model,
  temperature:params.temperature,
  seed:params.seed,
  max_tokens:params.num_predict,
  messages:[
   {role:"system",content:'Select exactly one allowed value and return JSON: {"choice":"<value>"}.'},
   {role:"user",content:prompt}
  ]
 };
 const schemaBody={
  ...baseBody,
  reasoning_effort:"none",
  response_format:{
   type:"json_schema",
   json_schema:{
    name:"graincheck_choice",
    strict:true,
    schema:{type:"object",properties:{choice:{type:"string",enum:choices}},required:["choice"],additionalProperties:false}
   }
  }
 };
 const start=performance.now();
 let bodyToSend=schemaBody;
 let resp=await fetchImpl(endpoint,{method:"POST",headers,signal:AbortSignal.timeout(90000),body:JSON.stringify(bodyToSend)});
 for(let attempt=0;attempt<2&&resp.status===400;attempt++){
  const errText=await resp.text();
  if(/response_format|json_schema/i.test(errText)&&bodyToSend.response_format){
   const {response_format,...rest}=bodyToSend;
   bodyToSend=rest;
  }else if(/reasoning_effort/i.test(errText)&&bodyToSend.reasoning_effort){
   const {reasoning_effort,...rest}=bodyToSend;
   bodyToSend=rest;
  }else{
   throw Error("LLM returned 400: "+errText.slice(0,200));
  }
  resp=await fetchImpl(endpoint,{method:"POST",headers,signal:AbortSignal.timeout(90000),body:JSON.stringify(bodyToSend)});
 }
 if(!resp.ok)throw Error("LLM returned "+resp.status);
 const r=await resp.json();
 const modelMs=performance.now()-start;
 const content=r.choices?.[0]?.message?.content;
 const choice=parseChoice(content,choices);
 const input=r.usage?.prompt_tokens;
 const output=r.usage?.completion_tokens;
 if(!choice||!Number.isFinite(input)||input<=0||!Number.isFinite(output)||output<=0) throw Error("Invalid agent output");
 return {choice,input,output,modelMs};
}
export function parseFilters(question){
 const week=Number(question.match(/\bweek (\d+)\b/i)?.[1]);
 const minimum=Number(question.match(/at least (\d+)/i)?.[1]);
 if(![1,2,3].includes(week)||!minimum) throw Error("Explicit week and minimum required");
 return {week,minimum};
}
export async function execute(
  t,
  mode,
  cloud,
  optsOrRefs = null,
  notify = () => {},
  predict = choose,
) {
  if (!conditions(t).includes(mode)) throw Error("Unknown condition");
  const opts =
    optsOrRefs &&
    typeof optsOrRefs === "object" &&
    ("corpus" in optsOrRefs ||
      "excludeGlossary" in optsOrRefs ||
      "aggregateFn" in optsOrRefs ||
      "resumeFrom" in optsOrRefs ||
      "saveArtifacts" in optsOrRefs ||
      "engine" in optsOrRefs ||
      "preferMemory" in optsOrRefs)
      ? optsOrRefs
      : {};
  const remote = mode === "meko" || mode === "cold";
  if (remote && !cloud) throw Error("No Meko connection");
  const start = performance.now(),
    elapsed = () => Math.round(performance.now() - start);
  const resume = opts.resumeFrom || null;
  const trace = remote
    ? resume
      ? { id: resume.traceId, task: "V2 " + t.id + " / " + mode }
      : await cloud.start("V2 " + t.id + " / " + mode)
    : null;
  const withGlossary = (base, entries) => [
    ...base,
    ...entries.filter((line) => !base.includes(line)),
  ];
  const glossaryFull = corrections.map((c) => c.text.split(". ")[0] + ".");
  const glossarySearch = corrections.map((c) => c.text);
  const baseCorpus = opts.corpus
    ? opts.excludeGlossary
      ? opts.corpus
      : withGlossary(opts.corpus, glossarySearch)
    : [...documents, ...glossarySearch];
  let source;
  if (resume) {
    source = { source: "trace_resume", text: "Resumed from checkpoint " + resume.traceId };
  } else if (remote) {
    source = await cloud.read(t, trace, mode === "cold", opts);
  } else if (mode === "full") {
    const fullDocs = opts.corpus
      ? opts.excludeGlossary
        ? opts.corpus
        : withGlossary(opts.corpus, glossaryFull)
      : catalog;
    source = {
      source: "full history",
      text: fullDocs.join("\n"),
    };
  } else {
    const hit = bm25Search(t.question, baseCorpus, { limit: 1 })[0];
    source = { source: "bm25", text: hit?.doc || "", score: hit?.score ?? 0 };
  }
  const retrieveMs = elapsed();
  const turns = [],
    logs = [],
    history = [],
    artifacts = {};
  const dbEngine = opts.engine || "sqlite";
  const planSteps = [
    "context_search",
    "select_contract",
    dbEngine + "_aggregate",
    "reconcile_rank",
  ];
  notify({ phase: "context", source: source.source, ms: retrieveMs });
  async function turn(role, context, instruction, choices, reasoning) {
    const prompt = [
      mode === "full" ? [source.text, ...history].join("\n") : context,
      instruction,
      "Respond with the matching word: " + choices.join(" or "),
      "Request: " + t.question.split("?")[0] + "?",
    ].join("\n");
    const rec = {
      role,
      prompt,
      ...(await predict(prompt, choices)),
      reasoning,
      plan: planSteps,
    };
    turns.push(rec);
    history.push(instruction, role + " selected " + rec.choice);
    notify({
      phase: role,
      choice: rec.choice,
      tokens: rec.input + rec.output,
      ms: elapsed(),
    });
    if (remote) {
      logs.push(cloud.record(trace, rec).then((id) => ({ id }), (error) => ({ error })));
    }
    return rec.choice;
  }
  let metric, contract, group, plan, rows, sql;
  if (resume) {
    metric = resume.metric;
    contract = contracts[metric];
    group = resume.group;
    plan = resume.plan;
    if (remote && resume.artifactHash && cloud.loadArtifact) {
      const saved = await cloud.loadArtifact(resume.traceId, resume.artifactHash, "reviewer");
      rows = saved.rows;
      sql = saved.sql;
    } else {
      rows = resume.rows;
      sql = resume.sql;
    }
  } else {
    metric = await turn(
      "steward",
      source.text,
      "Select the metric requested by the user. Apply any shift glossary definition in the context if the question uses a shift term; otherwise match the operational policy.",
      topics,
      "Mapped the user question against retrieved policy/memory context to pick an approved metric contract.",
    );
    contract = contracts[metric];
    const handoff =
      "Approved metric: " +
      metric +
      " (" +
      contract.event +
      " per " +
      contract.population +
      " " +
      contract.unit +
      ").";
    history.push(handoff);
    group = await turn(
      "analyst",
      handoff,
      "Which grouping is requested for the SQL query?",
      ["carrier", "hub"],
      "Extracted the requested aggregation grain (carrier or hub) for allowlisted SQL.",
    );
    const { week } = parseFilters(t.question);
    plan = { ...contract, group, week };
    const table = await (opts.aggregateFn ? opts.aggregateFn(plan) : aggregate(plan));
    rows = table.data;
    sql = table.sql;
    if (remote && cloud.saveArtifact && opts.saveArtifacts !== false) {
      artifacts.analyst = await cloud.saveArtifact(
        trace,
        "analyst",
        t.id + "-analyst-sql.json",
        { taskId: t.id, plan, sql, rows, dbEngine },
      );
    }
  }
  const { minimum } = parseFilters(t.question);
  const brief =
    "SQL groups: " +
    group +
    " / " +
    metric +
    "\nname,issues,eligible\n" +
    rows.map((x) => [x.name, x.issues, x.eligible].join(",")).join("\n");
  history.push(brief);
  const rule = await turn(
    "reviewer",
    brief,
    "Classify the ranking criterion. Use rate for 'rate', 'percentage' or 'share'. Use count for 'count', 'total', 'most cases' or 'number'.",
    ["count", "rate"],
    "Classified ranking criterion (count vs rate) before deterministic threshold filtering.",
  );
  const decision = rank(
    "analyst result " + JSON.stringify(plan) + " SQL rows " + JSON.stringify(rows),
    { group, minimum, rank: rule },
  );
  const answerMs = elapsed();
  notify({ phase: "decision", decision, ms: answerMs });
  const gold = oracle(t);
  const checks = {
    definition:
      metric === t.topic &&
      ["population", "unit", "event"].every((k) => gold[k] === plan[k]),
    scope: group === t.group && plan.week === t.week,
    ranking: rule === (t.byCount ? "count" : "rate"),
    answer: ["name", "issues", "eligible"].every((k) => decision[k] === gold[k]),
  };
  const pass = Object.values(checks).every(Boolean);
  if (remote && cloud.saveArtifact && opts.saveArtifacts !== false) {
    artifacts.reviewer = await cloud.saveArtifact(
      trace,
      "reviewer",
      t.id + "-reviewer-audit.json",
      { taskId: t.id, metric, group, minimum, rule, decision, checks, pass, dbEngine },
    );
  }
  const receipts = await Promise.all(logs);
  if (receipts.some((r) => r.error)) throw receipts.find((r) => r.error).error;
  const ms = elapsed();
  return {
    id: t.id,
    mode,
    dbEngine,
    resumed: Boolean(resume),
    turns,
    plan,
    rows,
    sql,
    decision,
    gold,
    checks,
    pass,
    tokens: turns.reduce((a, x) => a + x.input + x.output, 0),
    ms,
    answerMs,
    retrieveMs,
    source,
    artifacts: Object.keys(artifacts).length ? artifacts : undefined,
    receipts,
    trace: trace?.id,
  };
}
