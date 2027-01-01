import { readFileSync } from "node:fs";
import pg from "pg";
import { aggregate, events, rows } from "./cases.js";
import { loadEnv } from "./env.js";

loadEnv();

const { Pool } = pg;

export function buildPostgresSql({ week, group, population, unit, event }) {
  if (
    !["hub", "carrier"].includes(group) ||
    !events.includes(event) ||
    !["order", "item"].includes(unit) ||
    !["delivered", "shipped"].includes(population) ||
    ![1, 2, 3].includes(week)
  ) {
    throw Error("Invalid tool parameters");
  }
  const filter =
    population === "delivered"
      ? "status = 'delivered'"
      : "status != 'cancelled'";
  const sql = `WITH units AS (
    SELECT ${group} AS name, MAX(${event}) AS hit FROM graincheck_lines
    WHERE week = $1 AND ${filter} GROUP BY ${unit === "order" ? `id, ${group}` : "row_id"}
  ) SELECT name, SUM(hit)::int AS issues, COUNT(*)::int AS eligible,
    ROUND(100.0 * SUM(hit) / COUNT(*), 6)::float8 AS percent FROM units GROUP BY name ORDER BY percent DESC, name`;
  return { sql, values: [week] };
}

function detectEngine(connectionString, override) {
  if ((override || "").trim()) return override.trim();
  if (/yugabyte|:5433\b/i.test(connectionString)) return "yugabytedb";
  if (/neon\.tech/i.test(connectionString)) return "neon-postgres";
  return "postgres";
}

export function buildSsl(connectionString, caPath) {
  const caFile = (caPath || "").trim();
  if (caFile) {
    return { ca: readFileSync(caFile, "utf8"), rejectUnauthorized: true };
  }
  if (/sslmode=(?:verify-full|verify-ca)/i.test(connectionString)) {
    return { rejectUnauthorized: true };
  }
  if (/sslmode=require/i.test(connectionString)) {
    return { rejectUnauthorized: false };
  }
  return undefined;
}

export function createStore(env = process.env) {
  const connectionString = (env.DATABASE_URL || "").trim();
  if (!connectionString) {
    return {
      engine: "sqlite",
      aggregate: async (plan) => aggregate(plan),
      close: async () => {},
    };
  }
  const engine = detectEngine(connectionString, env.DATABASE_ENGINE);
  const pool = new Pool({
    connectionString,
    ssl: buildSsl(connectionString, env.DATABASE_SSL_CA),
    max: 4,
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 15000,
  });
  return {
    engine,
    pool,
    async aggregate(plan) {
      const { sql, values } = buildPostgresSql(plan);
      const res = await pool.query(sql, values);
      return {
        sql,
        data: res.rows.map((r) => ({
          name: r.name,
          issues: Number(r.issues),
          eligible: Number(r.eligible),
          percent: Number(r.percent),
        })),
      };
    },
    async close() {
      await pool.end();
    },
  };
}

export async function seedPostgres(pool, dataRows = rows) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS graincheck_lines (
      row_id INT PRIMARY KEY,
      id INT NOT NULL,
      week INT NOT NULL,
      carrier TEXT NOT NULL,
      hub TEXT NOT NULL,
      status TEXT NOT NULL,
      late INT NOT NULL,
      slow INT NOT NULL,
      unscanned INT NOT NULL,
      broken INT NOT NULL,
      credited INT NOT NULL,
      wrong INT NOT NULL
    )
  `);
  await pool.query("TRUNCATE TABLE graincheck_lines");
  const chunkSize = 250;
  for (let start = 0; start < dataRows.length; start += chunkSize) {
    const chunk = dataRows.slice(start, start + chunkSize);
    const params = [];
    const tuples = chunk.map((r, idx) => {
      const rowId = start + idx + 1;
      const base = params.length;
      params.push(
        rowId,
        r.id,
        r.week,
        r.carrier,
        r.hub,
        r.status,
        r.late,
        r.slow,
        r.unscanned,
        r.broken,
        r.credited,
        r.wrong,
      );
      const slots = Array.from({ length: 12 }, (_, k) => `$${base + k + 1}`);
      return `(${slots.join(",")})`;
    });
    await pool.query(
      `INSERT INTO graincheck_lines (row_id,id,week,carrier,hub,status,late,slow,unscanned,broken,credited,wrong) VALUES ${tuples.join(",")}`,
      params,
    );
  }
  const { rows: countRows } = await pool.query(
    "SELECT COUNT(*)::int AS total FROM graincheck_lines",
  );
  return countRows[0].total;
}
