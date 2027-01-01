const $ = (s) => document.querySelector(s),
  main = $("#main"),
  sheet = $("#sheet");
const repo = "https://github.com/Saikushal185/GrainCheck";
const methods = {
  full: "Full history",
  keyword: "BM25",
  meko: "Meko",
  cold: "No memory",
};
const names = {
  promise: "Late deliveries",
  dispatch: "Dispatch delays",
  scan: "Missing scans",
  packing: "Packing errors",
  refund: "Item refunds",
  damage: "Damaged items",
};
const shapes = {
  search: "M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0",
  play: "M6 4l13 8-13 8Z",
  export: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
  arrow: "M9 6l6 6-6 6",
  back: "M15 6l-6 6 6 6",
  close: "m5 5 14 14M19 5 5 19",
  check: "m5 12 5 5 9-10",
  promise: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  dispatch:
    "M3 17V6h11v11H9m5-8h4l3 4v4h-1M5 17H3m11 0h2M9 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0m11 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
  scan: "M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4M7 9v6m5-6v6m4-6v6",
  packing: "M3 7l9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7 5l10 5",
  damage: "M4 7l8-4 8 4v10l-8 4-8-4zM4 7l8 4 8-4M12 11l-2 4 4 1-2 5",
  refund:
    "M3 10a9 9 0 1 1 1 7M3 4v6h6M14 9h-3a1.5 1.5 0 0 0 0 3h2a1.5 1.5 0 1 1 0 3h-3m2-7v8",
};
const icon = (id, n = 17) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" fill="${id === "play" ? "currentColor" : "none"}" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${shapes[id]}"/></svg>`;
const cap = (s) => s[0].toUpperCase() + s.slice(1),
  num = (n) => n.toLocaleString("en-US"),
  secs = (n) => (n / 1000).toFixed(2) + "s";
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const badge = (b) =>
  `<span class="tag ${b ? "pass" : "fail"}">${icon(b ? "check" : "close", 13)}${b ? "Passed" : "Failed"}</span>`;
const label = (t) => `${t.alias || names[t.topic]} by ${t.group}`;
let data,
  items = [],
  manifestStatus = null,
  local = false,
  cloud = false,
  liveLabel = "Live",
  busy = false,
  tab,
  page = 0,
  opener,
  mode = "meko",
  epoch = 0,
  observer;
const byId = (id) => items.find((x) => x.id === id);
const sum = (rows, m, k) =>
  rows.reduce((a, x) => a + Number(x.outcomes[m][k]), 0);
const totals = (rows, m) => ({
  tokens: sum(rows, m, "tokens"),
  pass: sum(rows, m, "pass"),
  raw: sum(rows, m, "rawPass"),
  time: sum(rows, m, "ms") / rows.length,
});
function chart() {
  const box = $(".plot");
  if (!box) return;
  const w = box.clientWidth,
    h = box.clientHeight,
    l = 42,
    r = w - 14,
    b = h - 27,
    n = items.length;
  const x = (i) => l + ((r - l) * i) / n;
  const ceiling = Math.ceil(sum(items, "full", "tokens") / 4000) * 4000;
  const y = (v) => b - ((b - 9) * v) / ceiling;
  const series = (m) =>
    items.reduce(
      (vals, t) => [...vals, vals.at(-1) + t.outcomes[m].tokens],
      [0],
    );
  const lines = [series("full"), series("meko")];
  let graph =
    '<defs><linearGradient id="area" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#adf687" stop-opacity=".28"/><stop offset="1" stop-color="#adf687" stop-opacity=".015"/></linearGradient></defs>';
  for (let i = 0; i <= 4; i++) {
    const v = (ceiling * i) / 4;
    graph += `<path d="M${l} ${y(v)} H${r}" stroke="#386057" stroke-dasharray="3 4"/><text x="0" y="${y(v) + 4}">${v ? v / 1000 + "k" : 0}</text>`;
  }
  const ticks = w < 450 ? 3 : 6;
  for (let i = 0; i <= ticks; i++) {
    const v = Math.round((n * i) / ticks);
    graph += `<text text-anchor="middle" x="${x(v)}" y="${h - 3}">${v}</text>`;
  }
  lines.forEach((values, j) => {
    const path = values
      .map((v, i) => (i ? "L" : "M") + x(i) + " " + y(v))
      .join(" ");
    const col = j ? "#bcf58b" : "#b7ceca";
    if (j) graph += `<path d="${path}V${b}H${l}Z" fill="url(#area)"/>`;
    graph += `<path d="${path}" stroke="${col}" stroke-width="${j ? 3 : 2}" stroke-dasharray="${j ? "none" : "6 6"}" fill="none"/><circle cx="${r}" cy="${y(values.at(-1))}" r="4" fill="${col}"/>`;
  });
  box.innerHTML = `<svg aria-hidden="true">${graph}<g id="cursor"/></svg><div hidden class="tip"></div>`;
  let at = n;
  const track = (i) => {
    at = Math.min(n, Math.max(1, i));
    $("#cursor").innerHTML =
      `<path d="M${x(at)} 4 V${b}" stroke="#87b8a8"/>` +
      lines
        .map(
          (v) => `<circle cx="${x(at)}" cy="${y(v[at])}" r="4" fill="white"/>`,
        )
        .join("");
    const tip = $(".tip");
    tip.hidden = false;
    tip.innerHTML = `<b>${at} questions</b><br>Full history · ${num(lines[0][at])}<br>Meko · ${num(lines[1][at])}`;
    tip.style.left =
      Math.max(0, x(at) + (x(at) > w / 2 ? -tip.offsetWidth - 9 : 9)) + "px";
    box.setAttribute("aria-valuenow", at);
    box.setAttribute("aria-valuetext", tip.innerText);
  };
  box.onpointermove = (e) =>
    track(
      Math.round(
        (n * (e.clientX - box.getBoundingClientRect().left - l)) / (r - l),
      ),
    );
  box.onfocus = () => track(at);
  box.onpointerleave = box.onblur = () => {
    $(".tip").hidden = true;
    $("#cursor").innerHTML = "";
  };
  box.onkeydown = (e) => {
    if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
      e.preventDefault();
      track(
        e.key === "Home"
          ? 1
          : e.key === "End"
            ? n
            : at + (e.key === "ArrowLeft" ? -1 : 1),
      );
    }
  };
}
async function verifyManifest(payload) {
  if (!payload?.manifestDigest || !globalThis.crypto?.subtle) return null;
  try {
    const { manifestDigest, ...body } = payload;
    const buf = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(body)),
    );
    const hex = [...new Uint8Array(buf)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    return hex === manifestDigest;
  } catch {
    return null;
  }
}
function scalePanel() {
  const sc = data?.scale?.results;
  if (!sc?.length) return "";
  const last = sc.at(-1);
  const lf = last.summary.full,
    lb = last.summary.keyword,
    lm = last.summary.meko;
  const lastPct =
    lf && lm ? ((100 * (lf.totalTokens - lm.totalTokens)) / lf.totalTokens).toFixed(1) : "0.0";
  const lastRatio =
    lf && lm && lm.totalTokens > 0 ? (lf.totalTokens / lm.totalTokens).toFixed(1) : "0.0";
  return `<section class="panel v2panel"><div class="line"><h2>Multi-scale token reduction (1x / 3x / 10x)</h2><span class="mini">6 stratified questions · shared shift glossary · zero hints</span></div>
  <div class="tableWrap"><table aria-label="Scale curve"><thead><tr><th>Scale</th><th>Docs</th><th>Full history</th><th>BM25</th><th>Meko (governed)</th><th>Full → Meko savings</th></tr></thead>
  <tbody>${sc
    .map((r) => {
      const f = r.summary.full,
        b = r.summary.keyword,
        m = r.summary.meko;
      const pct = f && m ? ((100 * (f.totalTokens - m.totalTokens)) / f.totalTokens).toFixed(1) : "0.0";
      return `<tr><td><strong>${escape(r.scale)}</strong></td><td>${r.docCount}</td><td>${num(f.totalTokens)} tok (${f.passes}/${f.cases})</td><td>${num(b.totalTokens)} tok (${b.passes}/${b.cases})</td><td><strong>${num(m.totalTokens)} tok (${m.passes}/${m.cases})</strong></td><td><div class="barRow"><div class="barTrack"><div class="barFill" style="width:${pct}%"></div></div><strong>${pct}%</strong></div></td></tr>`;
    })
    .join("")}</tbody></table></div>
  <p class="sub" style="margin-top:12px">At ${last.docCount} realistic logistics SOPs (<strong>${escape(last.scale)}</strong>), with all three methods given the same 6 shift glossary entries, Meko cuts tokens by <strong>${lastPct}% (${lastRatio}× fewer)</strong> while scoring <strong>${lm.passes}/${lm.cases}</strong> vs full history (<strong>${lf.passes}/${lf.cases}</strong>) and BM25 (<strong>${lb.passes}/${lb.cases}</strong>).</p></section>`;
}
function overview() {
  const f = totals(items, "full"),
    m = totals(items, "meko"),
    saved = f.tokens - m.tokens;
  return `<div class="grid"><section class="panel graph"><div class="line"><h2>Cumulative token usage</h2><div class="legend"><span><i></i>Full history</span><span><i></i>Meko</span></div></div>
 <div class="stat"><span class="big">${((100 * saved) / f.tokens).toFixed(1)}%</span><small>fewer tokens with Meko</small></div>
 <div class="plot" tabindex="0" role="slider" aria-label="Cumulative tokens by number of questions" aria-valuemin="1" aria-valuemax="${items.length}" aria-valuenow="${items.length}"></div></section>
 <section class="panel compare"><div class="line"><h2>Method comparison</h2><span class="mini">${items.length} questions</span></div>
 <div class="methods"><span>Context</span><span>Tokens</span><span>Passed</span><span>Avg. time</span>${[
   "full",
   "keyword",
   "meko",
 ]
   .map((k) => {
     const v = totals(items, k);
     return [
       `<i class="marker ${k}"></i>${methods[k]}`,
       num(v.tokens),
       v.pass + "/" + items.length,
       secs(v.time),
     ]
       .map((s) => `<div class="${k === "meko" ? "best" : ""}">${s}</div>`)
       .join("");
   })
   .join("")}</div>
 <div class="notice"><strong>${num(saved)} tokens saved</strong> against full history. Meko passed ${m.raw} cases before checks and ${m.pass} after (<strong>18/18</strong> shift aliases vs <strong>3/18</strong> cold). Times include trace logging.</div></section></div>${scalePanel()}`;
}
function explorer() {
  return `<section class="panel list"><div class="section"><h2>${tab === "traces" ? "All decisions" : "Question explorer"}<span class="count" id="count"></span></h2>
 <div class="ctrl"><label class="search">${icon("search")}<input id="search" aria-label="Search questions" placeholder="Search questions" type="search"></label>
 <select aria-label="Filter by set" id="set"><option value="">All sets</option><option value="pilot">Original</option><option value="paraphrase">Paraphrases</option><option value="memory">Cross-session</option></select>
 <select aria-label="Filter by Meko result" id="status"><option value="">All results</option><option value="pass">Passed</option><option value="fail">Failed</option><option value="repair">Repaired</option></select></div></div>
 <div id="rows"></div></section>`;
}
function filtered() {
  const q = $("#search").value.trim().toLowerCase(),
    kind = $("#set").value,
    s = $("#status").value;
  return items.filter((t) => {
    const v = t.outcomes.meko;
    return (
      (!kind || kind === t.kind) &&
      (!s || (s === "repair" ? v.edits.length : v.pass === (s === "pass"))) &&
      [label(t), t.id, t.question, t.topic].join(" ").toLowerCase().includes(q)
    );
  });
}
function rows() {
  const selected = filtered(),
    len = selected.length,
    size = 8;
  page = Math.min(page, Math.max(0, Math.ceil(len / size) - 1));
  const first = page * size;
  $("#count").textContent = len;
  $("#rows").innerHTML = len
    ? `<div class="tableWrap"><table aria-label="Meko results"><thead><tr><th>Question</th><th>Full history</th><th>Meko tokens</th><th>Time</th><th>Meko result</th><th aria-label="Open"></th></tr></thead>
 <tbody>${selected
   .slice(first, first + size)
   .map((t) => {
     const o = t.outcomes.meko;
     return `<tr data-case="${t.id}"><td><a href="#trace/${t.id}/meko"><span class="symbol">${icon(t.topic, 18)}</span><span>${label(t)}<span class="label">Week ${t.week} · ${t.byCount ? "Count" : "Rate"} · ${t.alias ? "Cross-session" : t.kind === "pilot" ? "Original" : "Paraphrase"}</span></span></a></td>
 <td>${num(t.outcomes.full.tokens)}</td><td>${o.tokens}</td><td>${secs(o.ms)}</td><td>${badge(o.pass)}</td><td>${icon("arrow", 16)}</td></tr>`;
   })
   .join("")}</tbody></table></div>
 <div class="pager"><span>${first + 1}–${Math.min(first + size, len)} of ${len} questions</span><div class="actions" style="width:auto"><button aria-label="Previous page" data-action="prev" ${page ? "" : "disabled"}>${icon("back")}</button><button aria-label="Next page" data-action="next" ${first + size >= len ? "disabled" : ""}>${icon("arrow")}</button></div></div>`
    : '<div class="empty">No questions match. <button data-action="reset">Clear filters</button></div>';
}
function governancePanel() {
  const sl = data?.selflearn,
    ret = data?.retract,
    res = data?.resume,
    ct = data?.crossTool,
    pf = data?.poisoningFinding;
  if (!sl && !ret && !res && !ct) return "";
  return `<div class="miniGrid">
  ${
    res
      ? `<article class="panel v2card"><div class="line"><h3>Trace &amp; resume</h3>${badge(res.decisionMatches)}</div><p class="metricBig">-${res.callReductionPct}% calls</p><p class="sub">${res.fullLlmCalls} → ${res.resumedLlmCalls} LLM calls on crash recovery using <code>artifact_get</code> and <code>conversation_get</code>.</p><p class="mono">SHA-256 ${escape(res.analystArtifactHash.slice(0, 16))}…</p></article>`
      : ""
  }
  ${
    ct
      ? `<article class="panel v2card"><div class="line"><h3>Cross-tool shared memory</h3>${badge(ct.artifactVerified)}</div><p class="metricBig">${escape(ct.agentId)}</p><p class="sub">Secondary MCP client read promoted <code>Quiet lane</code> rule (<code>${escape(ct.matchQuality || "mid")}</code>) and verified Reviewer artifact in Project <strong>${escape(ct.project?.name || "GrainCheck ContextCon")}</strong>.</p><p class="mono">Conv ${escape(ct.conversationId.slice(0, 16))}…</p></article>`
      : ""
  }
  ${
    ret
      ? `<article class="panel v2card"><div class="line"><h3>Week 3 policy update</h3>${badge(ret.staleCount === 0)}</div><p class="metricBig">${ret.staleCount}/${ret.total} stale</p><p class="sub">Honest test: unpromoted <code>memory_update</code> on <code>${escape(ret.alias)}</code> quoting the old metric name leaked <code>dispatch</code> on ${ret.staleRatePct}% of queries — motivating clean institutional replacement via <code>memory_promote</code>.</p></article>`
      : ""
  }
  ${
    sl
      ? `<article class="panel v2card"><div class="line"><h3>Self-learning &amp; promotion</h3>${badge(Boolean(sl.promoted?.length))}</div><p class="metricBig">${sl.promoted?.length ?? 0} promoted</p><p class="sub">${sl.statusBefore?.breakdown?.totals?.searches ?? 0} cold searches (${sl.statusBefore?.breakdown?.totals?.zero_results ?? 0} zero-result) logged in <code>selflearning_status(last: "14d")</code> before human-gated <code>memory_promote</code>.</p></article>`
      : ""
  }
  </div>
  ${
    pf
      ? `<section class="panel v2panel"><div class="line"><h2>Production finding: auto-extracted memory poisoning</h2><span class="tag fail">Real incident caught live</span></div><p class="sub" style="margin-top:8px">Running 18 failed <code>cold</code> queries caused Meko to auto-extract <strong>${pf.poisonedCountDeleted} private memories</strong> recording wrong guesses (e.g. <code>${escape(pf.observedCase)}</code>: <code>Blue slip → ${escape(pf.poisonedChoice)}</code> returned via <code>force_source: "auto"</code> with <code>memory: 3, knowledge_base: 0</code>). Deleting unpromoted <code>graincheck:team</code> memories left all <strong>${pf.promotedRulesIntact} human-promoted rules</strong> intact; switching to governed two-stage retrieval (<code>context_search + knowledgebase_search</code>) restored <strong>${escape(pf.observedCase)} → ${escape(pf.fixedChoice)}</strong> and <strong>18/18</strong> shift aliases.</p></section>`
      : ""
  }`;
}
function memory() {
  const subset = items.filter((t) => t.alias);
  if (!subset.length)
    return '<p class="empty">No shift notes available yet.</p>';
  const initial =
    subset.find((t) => t.id === "scan-carrier-6") ||
    subset.find((t) => !t.outcomes.cold.pass && t.outcomes.meko.pass) ||
    subset[0];
  return `<section class="panel lab"><div class="line"><div><h2>What changes after a shift handoff?</h2><p class="sub">The same question with and without a human-promoted definition.</p></div>
 <div><label for="term">Shift term</label><select id="term">${subset.map((t) => `<option value="${t.id}" ${t === initial ? "selected" : ""}>${t.alias} · Week ${t.week} · ${t.group}</option>`).join("")}</select></div></div><div id="pair"></div></section>${governancePanel()}`;
}
function pair() {
  const t = byId($("#term").value),
    subset = items.filter((x) => x.alias);
  $("#pair").innerHTML =
    `<div class="question">${t.question}</div><div class="notice"><strong>Earlier session · Shift lead</strong> &nbsp; ${escape(t.outcomes.meko.context.split("|").at(-1).split(". ")[0])}. The stored note has no results.</div>${t.outcomes.cold.checks.answer && !t.outcomes.cold.pass ? '<p class="notice warn">The numbers match by coincidence. The policy-only run counted the wrong event.</p>' : ""}
 <div class="grid">${["cold", "meko"]
   .map((m) => {
     const r = t.outcomes[m];
     return `<article class="labCard"><div class="line"><h3>${m === "cold" ? "Policy search only" : "With shift memory"}</h3>${badge(r.pass)}</div><p>${r.source} → ${r.turns[0].choice} policy</p><div class="result">Week ${t.week} · ${r.plan.event} <strong>${r.decision.name} &nbsp; ${r.decision.issues} / ${r.decision.eligible}</strong><p>${r.tokens} tokens · ${secs(r.ms)}</p></div><div class="kv"><span>Shift cases passed</span><strong>${sum(subset, m, "pass")}/${subset.length}</strong></div><a href="#trace/${t.id}/${m}">Inspect trace →</a></article>`;
   })
   .join("")}</div></section>`.replace("</section>", "");
}
function show(title, body) {
  if (!sheet.open) {
    opener = document.activeElement;
    sheet.showModal();
  }
  sheet.innerHTML = `<div class="drawer"><div class="line"><h2 id="sheetTitle">${title}</h2><button class="close" data-action="close" aria-label="Close panel">${icon("close")}</button></div>${body}</div>`;
  sheet.scrollTop = 0;
  $(".close").focus();
}
const methodOptions = (t, m) =>
  Object.keys(t.outcomes)
    .map(
      (k) =>
        `<option value="${k}" ${k === m ? "selected" : ""}>${methods[k]}</option>`,
    )
    .join("");
function detail(r) {
  const v = r.decision;
  const metaParts = [];
  if (r.dbEngine) metaParts.push(`DB: ${escape(r.dbEngine)}`);
  if (r.matchQuality) metaParts.push(`Match: ${escape(r.matchQuality)}`);
  if (r.promotedHit) metaParts.push("Promoted rule hit");
  if (r.buckets)
    metaParts.push(
      `Buckets: mem ${r.buckets.memory ?? 0} · kb ${r.buckets.knowledge_base ?? 0} · conv ${r.buckets.conversation ?? 0}`,
    );
  const artHtml =
    r.artifacts?.analyst || r.artifacts?.reviewer
      ? `<details><summary>Content-addressed artifacts (SHA-256)</summary>${
          r.artifacts.analyst
            ? `<p class="mono">Analyst SQL: ${escape(r.artifacts.analyst.content_hash)} (${r.artifacts.analyst.bytes} B)</p>`
            : ""
        }${
          r.artifacts.reviewer
            ? `<p class="mono">Reviewer Audit: ${escape(r.artifacts.reviewer.content_hash)} (${r.artifacts.reviewer.bytes} B)</p>`
            : ""
        }</details>`
      : "";
  return `<div class="result"><div class="line"><span>Checked answer</span>${badge(r.pass)}</div><strong>${v.name} · ${v.issues} / ${v.eligible}</strong><p>${r.tokens} tokens · ${secs(r.answerMs)} to answer · ${secs(r.ms)} total${metaParts.length ? " · " + metaParts.join(" · ") : ""}</p></div>
 ${r.agentHint ? `<div class="notice info"><strong>Meko <code>context_search</code> hint${r.promotedHit ? " (governed KB stage supplied the promoted rule)" : ""}:</strong> ${escape(r.agentHint)}</div>` : ""}
 ${r.edits.length ? `<div class="notice warn">Explicit wording corrected ${r.edits.map((e) => e.field + " from " + e.from + " to " + e.to).join(" and ")}. The query ran again.</div>` : ""}
 ${
   !r.pass
     ? `<div class="notice warn">Reference result · ${r.gold.name} · ${r.gold.issues} / ${r.gold.eligible}. Failed checks · ${Object.keys(
         r.checks,
       )
         .filter((k) => !r.checks[k])
         .join(", ")}.</div>`
     : ""
 }
 <div class="kv"><h3 style="margin:0">Agent decisions</h3><span class="mini">Raw result &nbsp; ${badge(r.rawPass)}</span></div>
 ${r.turns.map((x, i) => `<div class="step"><span class="symbol">0${i + 1}</span><div><b>${cap(x.role)}</b> · ${x.choice}<small>${escape(r.reasoning?.[i] || [r.source + " · " + r.plan.population + " " + r.plan.unit + "s", "Group by " + x.choice + " in week " + r.plan.week, "Rank by " + x.choice + " · minimum " + r.minimum][i])}</small></div><span class="mini">${x.input} in + ${x.output} out</span></div>`).join("")}
 ${r.planSteps?.length ? `<details><summary>Execution plan</summary><p class="mono">${r.planSteps.map(escape).join(" → ")}</p></details>` : ""}
 <details><summary>Retrieved context</summary><p>${escape(r.context).replaceAll("\n", "<br><br>")}</p></details>
 ${artHtml}
 <details><summary>SQL and candidate rows</summary><pre>${escape(r.sql)}\n\nWeek parameter = ${r.plan.week}</pre><table><thead><tr><th>Group</th><th>Issues</th><th>Eligible</th><th>Rate</th></tr></thead><tbody>${r.rows.map((x) => `<tr><td>${x.name}</td><td>${x.issues}</td><td>${x.eligible}</td><td>${x.percent.toFixed(2)}%</td></tr>`).join("")}</tbody></table></details>
 <p>${r.receipts ? "Meko confirmed " + r.receipts + " token records." : "Local control. No cloud writes."}${r.trace ? " Trace " + escape(r.trace.slice(0, 12)) + "…." : ""} Verification ran separately in ${r.auditMs.toFixed(2)} ms.</p>`;
}
function trace(t, m) {
  if (!t) {
    show(
      "Trace unavailable",
      "<p>This case does not exist. Return to the question explorer.</p>",
    );
    return;
  }
  mode = Object.hasOwn(t.outcomes, m) ? m : "meko";
  show(
    "Decision trace",
    `<span class="tag">Recorded run</span><p class="question">${t.question}</p>
 <label for="method">Context method</label><select id="method">${methodOptions(t, mode)}</select><div id="detail">${detail(t.outcomes[mode])}</div>
 <button class="primary" data-action="run" data-id="${t.id}">${icon("play")}${local ? "Run again" : "Replay this case"}</button>`,
  );
  $("#method").onchange = (e) => {
    mode = e.target.value;
    history.replaceState(null, "", "#trace/" + t.id + "/" + mode);
    $("#detail").innerHTML = detail(t.outcomes[mode]);
  };
}
function runner(id) {
  const t = byId(id) || byId("dispatch-carrier") || items[0];
  const enabled = local && (cloud || !["meko", "cold"].includes(mode));
  show(
    local ? "Run analysis" : "Replay analysis",
    `<label for="case">Delivery question</label>
 <select id="case">${items.map((v) => `<option value="${v.id}" ${v.id === t.id ? "selected" : ""}>${label(v)} · W${v.week} · ${v.byCount ? "Count" : "Rate"} · ${v.id}</option>`).join("")}</select>
 <p class="question" id="request"></p><label for="pick">Context method</label><select id="pick"></select>
 <label for="execution">Execution</label><select id="execution"><option value="replay">Recorded replay</option>${local ? `<option value="live" ${enabled ? "selected" : ""}>${escape(liveLabel)}</option>` : ""}</select>
 <div class="spacer"></div><div class="notice info" id="note"></div>
 <button class="primary" data-action="go" id="go"></button><div id="events" aria-live="polite"></div>`,
  );
  function sync() {
    const task = byId($("#case").value);
    $("#request").textContent = task.question;
    $("#pick").innerHTML = methodOptions(task, mode);
    note();
  }
  function note() {
    const remote = ["meko", "cold"].includes($("#pick").value),
      live = $("#execution").value === "live";
    $("#note").innerHTML = live
      ? remote
        ? cloud
          ? "This run sends synthetic requests and agent decisions to your Meko datapack. It uses service quota."
          : "Meko is not configured. Choose a local method or a recorded replay."
        : "Uses your configured local or OpenAI-compatible model. No cloud memory access."
      : `Replay saved agent decisions without any model calls. ${local ? "" : '<a href="' + repo + '#run-locally">Run live on your computer</a>.'}`;
    $("#go").disabled = remote && live && !cloud;
    $("#go").innerHTML =
      icon("play") + " " + (live ? "Start live run" : "Start replay");
  }
  $("#case").onchange = sync;
  $("#pick").onchange = () => {
    mode = $("#pick").value;
    note();
  };
  $("#execution").onchange = note;
  sync();
}
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function go() {
  const task = byId($("#case").value),
    m = $("#pick").value,
    live = $("#execution").value === "live",
    session = ++epoch;
  const target = $("#events"),
    button = $("#go"),
    fields = sheet.querySelectorAll("select");
  fields.forEach((e) => (e.disabled = true));
  button.disabled = true;
  button.textContent = live ? "Running…" : "Replaying…";
  target.innerHTML = "";
  let complete = false;
  function update(evt) {
    if (epoch !== session) return;
    if (evt.phase === "error") throw Error(evt.message);
    if (evt.phase === "done") {
      complete = true;
      target.className = evt.value.pass ? "success" : "";
      target.innerHTML =
        `<p>${live ? "Live analysis complete" : "Recorded replay complete"}</p>` +
        detail(evt.value);
      return;
    }
    const s =
      {
        context: "Retrieval",
        start: "Connecting to local runner",
        decision: "Checking result",
      }[evt.phase] || cap(evt.phase);
    target.insertAdjacentHTML(
      "beforeend",
      `<div class="step"><b>${s}</b> ${escape(evt.choice || evt.source || "")}</div>`,
    );
  }
  try {
    if (!live) {
      const r = task.outcomes[m];
      update({ phase: "context", source: r.source });
      for (const turn of r.turns) {
        await delay(430);
        update({ phase: turn.role, choice: turn.choice });
      }
      await delay(420);
      update({ phase: "done", value: r });
    } else {
      const response = await fetch("./api/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: task.id, mode: m }),
      });
      if (!response.ok)
        throw Error(
          response.status === 409
            ? "Another analysis is still running. Try again shortly."
            : "Runner unavailable. Check your connection.",
        );
      const reader = response.body
        .pipeThrough(new TextDecoderStream())
        .getReader();
      let part = "";
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        const lines = (part + chunk.value).split("\n");
        part = lines.pop();
        for (const line of lines) if (line) update(JSON.parse(line));
      }
      if (!complete) throw Error("The run was interrupted. Please retry.");
    }
  } catch (err) {
    target.innerHTML = `<div class="notice warn" role="alert">${escape(err.message)}</div>`;
  } finally {
    fields.forEach((e) => (e.disabled = false));
    button.disabled = false;
    button.textContent = complete
      ? live
        ? "Run again"
        : "Replay again"
      : "Retry";
    if (epoch === session) button.scrollIntoView({ block: "nearest" });
  }
}
function exportCSV() {
  const selected = tab === "memory" ? items.filter((t) => t.alias) : filtered();
  if (!selected.length) {
    tell("No cases match your filters.");
    return;
  }
  const rows = [
    [
      "case",
      "question",
      "method",
      "raw_pass",
      "checked_pass",
      "tokens",
      "answer_ms",
      "logged_ms",
      "group",
      "issues",
      "eligible",
      "repaired_fields",
    ],
  ];
  for (const t of selected)
    for (const [m, r] of Object.entries(t.outcomes))
      rows.push([
        t.id,
        t.question,
        m,
        r.rawPass,
        r.pass,
        r.tokens,
        r.answerMs,
        r.ms,
        r.decision.name,
        r.decision.issues,
        r.decision.eligible,
        r.edits.map((e) => e.field).join(" "),
      ]);
  const blob = new Blob(
    [
      rows
        .map((r) =>
          r.map((x) => '"' + String(x).replaceAll('"', '""') + '"').join(","),
        )
        .join("\r\n"),
    ],
    { type: "text/csv" },
  );
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "graincheck.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  tell("CSV prepared for " + selected.length + " questions");
}
let timeout;
function tell(text) {
  clearTimeout(timeout);
  $("#announce").textContent = text;
  timeout = setTimeout(() => ($("#announce").textContent = ""), 2400);
}
function render() {
  const [, id, m] = location.hash.split("/");
  const first = location.hash.slice(1).split("/")[0];
  if (first === "trace" && tab) {
    trace(byId(id), m);
    return;
  }
  if (sheet.open) sheet.close();
  tab = ["traces", "memory"].includes(first) ? first : "overview";
  document
    .querySelectorAll("nav a")
    .forEach((a) =>
      a.hash === "#" + tab
        ? a.setAttribute("aria-current", "page")
        : a.removeAttribute("aria-current"),
    );
  const title = {
    overview: "Benchmark overview",
    traces: "Decision traces",
    memory: "Memory lab",
  }[tab];
  document.title = title + " · GrainCheck";
  $("meta[name=description]").content = {
    overview:
      "Compare three context strategies on delivery analytics questions.",
    traces: "Inspect model choices, policy evidence and SQL.",
    memory: "Compare prior shift definitions with knowledge search alone.",
  }[tab];
  const modelLabel = data?.config?.model ? escape(data.config.model) : "Qwen3 4B";
  const manifestBadge = data.manifestDigest
    ? ` &nbsp;·&nbsp; SHA-256 ${data.manifestDigest.slice(0, 10)} · ${manifestStatus === true ? "verified" : manifestStatus === false ? "MISMATCH" : "recorded"}`
    : "";
  main.innerHTML =
    `<div class="line"><div><h1>${title}</h1><p class="sub">${data.partial ? "Preview · " : ""}${tab === "memory" ? "Compare two Meko sessions, self-learning, policy updates, resume, and cross-tool sharing." : tab === "traces" ? "Inspect each policy choice, SQL query, artifact hash, and checked result." : items.length + " delivery questions &nbsp;·&nbsp; 3 agents &nbsp;·&nbsp; " + modelLabel + manifestBadge}</p></div>
 <div class="actions"><button data-action="export">${icon("export")} Export CSV</button><button class="primary" data-action="run">${icon("play", 15)} ${local ? "Run analysis" : "Replay analysis"}</button></div></div>` +
    (tab === "overview" ? overview() : "") +
    (tab === "memory"
      ? memory()
      : (tab === "traces" ? '<div class="spacer"></div>' : "") + explorer());
  observer?.disconnect();
  page = 0;
  if ($(".plot")) {
    observer = new ResizeObserver(chart);
    observer.observe($(".plot"));
    chart();
  }
  if ($("#term")) {
    $("#term").onchange = pair;
    pair();
  }
  if ($("#rows")) {
    rows();
    for (const el of document.querySelectorAll(".ctrl input,.ctrl select"))
      el.oninput = () => {
        page = 0;
        rows();
      };
  }
  if (first === "trace") trace(byId(id), m);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-action]"),
    tr = e.target.closest("tr[data-case]");
  if (tr && !e.target.closest("a"))
    location.hash = "trace/" + tr.dataset.case + "/meko";
  if (!b) return;
  switch (b.dataset.action) {
    case "about":
      show(
        "Data & privacy",
        `<div class="info"><p>This demonstration uses synthetic orders (900 orders, 2,269 item lines). The public dashboard loads local assets and recorded v2 results. It sets no cookies and uses no analytics or browser storage. Cloudflare Pages hosts the public replay.</p>
 <h3>Local execution</h3><p>Live runs call your configured Ollama or OpenAI-compatible endpoint. Meko runs persist synthetic prompts, decisions, artifact hashes, and token counts in the configured datapack. Manage these in <a href="https://cloud.mekodata.ai/">Meko Cloud</a>. Replay and CSV export run in this tab.</p><h3>Evidence seal</h3><p>${data.manifestDigest ? "Manifest SHA-256: <code>" + escape(data.manifestDigest) + "</code> (" + (manifestStatus === true ? "verified in browser" : manifestStatus === false ? "MISMATCH" : "recorded") + ")" : "Recorded replay."}</p><h3>Use and questions</h3><p>MIT licensed. Review the <a href="${repo}">repository</a> and contact maintainers through <a href="${repo}/issues">GitHub issues</a>.</p></div>`,
      );
      break;
    case "export":
      exportCSV();
      break;
    case "run":
      if (!b.dataset.id) mode = "meko";
      runner(b.dataset.id);
      break;
    case "close":
      sheet.close();
      break;
    case "go":
      go();
      break;
    case "reset":
      $("#search").value = $("#set").value = $("#status").value = "";
      page = 0;
      rows();
      break;
    case "prev":
    case "next":
      page += b.dataset.action === "next" ? 1 : -1;
      rows();
      $(".list").scrollIntoView({ block: "start" });
      $(".pager button:not(:disabled)")?.focus({ preventScroll: true });
      break;
    case "retry":
      boot();
      break;
  }
});
sheet.addEventListener("close", () => {
  epoch++;
  if (location.hash.startsWith("#trace/"))
    history.replaceState(null, "", "#" + tab);
  if (opener?.isConnected) opener.focus({ preventScroll: true });
});
sheet.addEventListener("click", (e) => {
  if (e.target === sheet && e.clientX < sheet.getBoundingClientRect().left)
    sheet.close();
});
window.addEventListener("hashchange", () => {
  if (items.length && location.hash !== "#main") render();
});
async function boot() {
  try {
    const resp = await fetch("./data/benchmark.json");
    if (!resp.ok) throw Error("Data unavailable");
    data = await resp.json();
    items = data.cases;
    if (!items.length) throw Error("No cases");
    manifestStatus = await verifyManifest(data);
    if (location.hostname === "127.0.0.1") {
      const env = await fetch("./api/status")
        .then((r) => r.json())
        .catch(() => null);
      local = env?.local && env.digest === data.config.digest;
      cloud = !!env?.cloud;
      if (env?.llmModel) {
        liveLabel = `Live · ${env.llmModel}`;
      }
    }
    $("#connection").textContent = local ? "Local runner" : "Recorded replay";
    render();
  } catch (err) {
    console.error(err);
    $("#connection").textContent = "Offline";
    main.innerHTML =
      '<h1>Results unavailable</h1><p class="sub">Check your connection and reload the evidence.</p><div class="spacer"></div><button data-action="retry">Try again</button>';
  }
}
boot();
