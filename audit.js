import { aggregate, oracle } from "./cases.js";
import { contracts } from "./suite.js";
import { parseFilters } from "./engine.js";
import { rank } from "./agents.js";

// Reconcile explicit constraints after generation. Never consult a reference answer to repair a run.
export function reconcile(question, suggestions) {
  const [metric, proposedGroup, proposedRank] = suggestions;
  if (!Object.hasOwn(contracts, metric)) throw Error("Unapproved metric");
  const request = question.split("?")[0].toLowerCase();
  const groups = [
    ...new Set(
      [
        ...request.matchAll(/\b(?:which|each|identify the) (carrier|hub)\b/g),
      ].map((m) => m[1]),
    ),
  ];
  const rate = /\b(rate|percentage|share)\b/.test(request);
  const count = /\b(total|number|most cases|count)\b/.test(request);
  if (groups.length > 1 || (rate && count)) throw Error("Ambiguous request");
  const group = groups[0] ?? proposedGroup;
  const order = rate ? "rate" : count ? "count" : proposedRank;
  const edits = [];
  if (proposedGroup !== group)
    edits.push({ field: "group", from: proposedGroup, to: group });
  if (proposedRank !== order)
    edits.push({ field: "ranking", from: proposedRank, to: order });
  const { week, minimum } = parseFilters(question);
  const plan = { ...contracts[metric], week, group };
  const { data, sql } = aggregate(plan);
  const decision = rank(
    "analyst result " +
      JSON.stringify(plan) +
      " SQL rows " +
      JSON.stringify(data),
    { group, minimum, rank: order },
  );
  return { plan, minimum, order, rows: data, sql, decision, edits };
}
export function audit(t, r) {
  const start = performance.now();
  const verified = reconcile(
    t.question,
    r.turns.map((x) => x.choice),
  );
  const auditMs = performance.now() - start;
  const { decision, plan, order, minimum } = verified;
  const gold = oracle(t);
  const checks = {
    definition:
      r.turns[0].choice === t.topic &&
      ["population", "unit", "event"].every((k) => gold[k] === plan[k]),
    scope: plan.week === t.week && plan.group === t.group,
    ranking: minimum === t.minimum && order === (t.byCount ? "count" : "rate"),
    answer: ["name", "issues", "eligible"].every(
      (k) => decision[k] === gold[k],
    ),
  };
  return {
    id: r.id,
    mode: r.mode,
    turns: r.turns.map(({ role, choice, input, output, modelMs }) => ({
      role,
      choice,
      input,
      output,
      modelMs,
    })),
    rawPass: r.pass,
    rawAnswer: r.decision,
    rawChecks: r.checks,
    checks,
    pass: Object.values(checks).every(Boolean),
    tokens: r.tokens,
    ms: r.ms,
    answerMs: r.answerMs,
    retrieveMs: r.retrieveMs,
    auditMs,
    source: r.source.source,
    context: r.source.text,
    receipts: r.receipts.length,
    ...verified,
    gold,
  };
}
