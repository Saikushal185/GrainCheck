import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";

export const handbook = {
  promise:
    "Promise misses measure customer commitments. Count each delivered order once. A miss means arrival after the promised day (late). Cancelled and in-transit orders are excluded. Multiple line items never create multiple commitments.",
  dispatch:
    "Dispatch breaches measure warehouse speed. Use all shipped orders including those still in transit, once per order. A breach means the warehouse missed its handoff deadline (slow). The final delivery date is irrelevant. Exclude orders cancelled before shipment.",
  damage:
    "Damage claims measure product handling. Use delivered items individually. A damaged line counts once (broken), even if another item in its order arrived intact. Items in transit are outside the inspection window.",
  refund:
    "Refund exposure tracks how much delivered merchandise is returned. Use delivered items individually. Count lines credited (credited), including goodwill refunds. Do not infer a refund from damage or late delivery alone.",
  scan: "Scan gaps measure observability. Each shipped order should have its first scan. Count shipped orders with no carrier scan (unscanned) once per order, including orders still in transit. Cancelled orders require no scan.",
  packing:
    "Packing errors measure fulfilment accuracy. Inspect every shipped item, including in-transit parcels, against its pick list. Count incorrect lines (wrong) individually. Never group by order or include cancelled items.",
};
// The independent scoring key never goes into model context.
const key = {
  promise: ["delivered", "order", "late"],
  dispatch: ["shipped", "order", "slow"],
  damage: ["delivered", "item", "broken"],
  refund: ["delivered", "item", "credited"],
  scan: ["shipped", "order", "unscanned"],
  packing: ["shipped", "item", "wrong"],
};
export const events = Object.values(key).map((x) => x[2]);
export const tasks = Object.keys(key).flatMap((topic, i) =>
  ["carrier", "hub"].map((group, j) => ({
    byCount: (i + j) % 2 === 1,
    id: topic + "-" + group,
    topic,
    group,
    week: 1 + ((i + j) % 3),
    minimum: j ? 28 : 25,
    question:
      "In week " +
      (1 + ((i + j) % 3)) +
      ", which " +
      group +
      " had the highest " +
      topic +
      ((i + j) % 2 ? " issue count" : " issue rate") +
      " among groups with at least " +
      (j ? 28 : 25) +
      " eligible units? Report its name, numerator and denominator. Break exact ties alphabetically.",
  })),
);

function generate() {
  let seed = 99231;
  const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  const choose = (names) => names[Math.floor(rand() * names.length)];
  const rows = [];
  for (let id = 1; id <= 900; id++) {
    const carrier =
      rand() < 0.06 ? "Delta" : choose(["Atlas", "Beacon", "Cedar"]);
    const hub = rand() < 0.08 ? "West" : choose(["North", "East", "South"]);
    const status =
      rand() < 0.1 ? "cancelled" : rand() < 0.19 ? "transit" : "delivered";
    const rate = carrier === "Delta" || hub === "West" ? 0.36 : 0.09;
    const order = {
      id,
      week: Math.ceil(id / 300),
      carrier,
      hub,
      status,
      late: +(rand() < rate),
      slow: +(rand() < rate),
      unscanned: +(rand() < rate),
    };
    const n = 1 + Math.floor(rand() * 4);
    for (let i = 0; i < n; i++)
      rows.push({
        ...order,
        broken: +(rand() < rate),
        credited: +(rand() < rate),
        wrong: +(rand() < rate),
      });
  }
  return rows;
}
export const rows = generate();
export const fingerprint = createHash("sha256")
  .update(JSON.stringify({ rows, handbook, tasks }))
  .digest("hex");
const db = new DatabaseSync(":memory:");
db.exec(
  "CREATE TABLE lines(id,week,carrier,hub,status,late,slow,unscanned,broken,credited,wrong)",
);
const insert = db.prepare("INSERT INTO lines VALUES(?,?,?,?,?,?,?,?,?,?,?)");
for (const row of rows) insert.run(...Object.values(row));

export function aggregate({ week, group, population, unit, event }) {
  if (
    !["hub", "carrier"].includes(group) ||
    !events.includes(event) ||
    !["order", "item"].includes(unit) ||
    !["delivered", "shipped"].includes(population) ||
    ![1, 2, 3].includes(week)
  )
    throw Error("Invalid tool parameters");
  const filter =
    population === "delivered" ? "status='delivered'" : "status!='cancelled'";
  const sql = `WITH units AS (
    SELECT ${group} AS name, max(${event}) AS hit FROM lines
    WHERE week=? AND ${filter} GROUP BY ${unit === "order" ? "id" : "rowid"}
  ) SELECT name, sum(hit) AS issues, count(*) AS eligible,
    round(100.0*sum(hit)/count(*),6) AS percent FROM units GROUP BY name ORDER BY percent DESC, name`;
  return {
    sql,
    data: db
      .prepare(sql)
      .all(week)
      .map((row) => ({ ...row })),
  };
}

// A separate row-by-row implementation prevents SQL bugs from grading themselves.
export function oracle(task) {
  const [population, unit, event] = key[task.topic];
  const seen = new Set(),
    totals = new Map();
  for (const r of rows) {
    if (
      r.week !== task.week ||
      r.status === "cancelled" ||
      (population === "delivered" && r.status !== "delivered")
    )
      continue;
    if (unit === "order" && seen.has(r.id)) continue;
    seen.add(r.id);
    const name = r[task.group];
    if (!totals.has(name)) totals.set(name, { name, issues: 0, eligible: 0 });
    const t = totals.get(name);
    t.eligible++;
    t.issues += r[event];
  }
  const answer = [...totals.values()]
    .filter((v) => v.eligible >= task.minimum)
    .sort(
      (a, b) =>
        (task.byCount
          ? b.issues - a.issues
          : b.issues * a.eligible - a.issues * b.eligible) ||
        a.name.localeCompare(b.name),
    )[0];
  return { population, unit, event, ...answer };
}
