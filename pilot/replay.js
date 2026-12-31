import { readFileSync } from "node:fs";
import { tasks, fingerprint } from "../src/cases.js";
import { aggregate, oracle } from "../src/cases.js";
import { rank } from "../src/agents.js";
import assert from "node:assert/strict";

const { config, rows, summary } = JSON.parse(
  readFileSync(new URL("evidence.json", import.meta.url)),
);
const id = process.argv[2] || "dispatch-carrier";
const task = tasks.find((t) => t.id === id);
if (!task)
  throw Error("Choose a case from " + tasks.map((t) => t.id).join(", "));
assert.equal(fingerprint, config.fingerprint);
console.log("\nGRAINCHECK     /     Replay     /     " + id + "\n");
console.log(task.question + "\n");
const gold = oracle(task);
const modes = ["full", "keyword", "meko"];
for (const mode of modes) {
  const r = rows.find((r) => r.id === id && r.mode === mode);
  if (!r) continue;
  const [steward, analyst, reviewer] = r.turns;
  const { data } = aggregate(analyst.out);
  assert.deepEqual(data, analyst.rows);
  const decision = rank(
    "analyst result " +
      JSON.stringify(analyst.out) +
      " SQL rows " +
      JSON.stringify(data),
    reviewer.out,
  );
  assert.deepEqual(decision, reviewer.decision);
  const failed = Object.keys(r.checks).filter((k) => !r.checks[k]);
  const tokens = r.turns.reduce((acc, t) => acc + t.input + t.output, 0);
  console.log(
    mode.toUpperCase() +
      "   /   " +
      tokens +
      " tokens   /   " +
      (r.ms / 1000).toFixed(2) +
      " s   /   " +
      (failed.length ? "Failed " + failed.join(", ") : "Passed"),
  );
  console.log(
    "  Steward    " + steward.out.population + " " + steward.out.unit + "s",
  );
  console.log(
    "  Analyst    " +
      analyst.out.event +
      " by " +
      analyst.out.group +
      " in week " +
      analyst.out.week,
  );
  console.log(
    "  Reviewer   rank by " +
      reviewer.out.rank +
      " with at least " +
      reviewer.out.minimum +
      " eligible",
  );
  console.log(
    "  Result     " +
      (decision.name
        ? decision.name + "   " + decision.issues + " / " + decision.eligible
        : "No decision") +
      "\n",
  );
}
console.log(
  "Independent check    " +
    gold.name +
    "   " +
    gold.issues +
    " / " +
    gold.eligible +
    "   (" +
    gold.event +
    ")",
);
console.log("\nAcross all " + tasks.length + " questions");
console.table(
  Object.fromEntries(
    modes
      .filter((m) => summary[m])
      .map((m) => {
        const s = summary[m];
        return [
          m,
          {
            tokens: s.tokens,
            "seconds/task": s.meanSeconds.toFixed(2),
            "strict passes": s.strict,
          },
        ];
      }),
  ),
);
