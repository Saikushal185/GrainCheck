# GrainCheck

**A warehouse ships a package late. It still arrives on time. Which team missed its target?**

A query can run cleanly and still measure the wrong event. GrainCheck tests how governed context on [Meko Cloud](https://cloud.mekodata.ai/) changes the metric three analytics agents choose (`Steward → Analyst → Reviewer`), which rows they count, and how many tokens they spend — using **zero query hints**, a **real BM25 baseline**, and an **independent row-by-row oracle**.

[Open the replay dashboard](https://graincheck.pages.dev/) · [Watch the demo](https://graincheck.pages.dev/demo) · [Explore the memory lab](https://graincheck.pages.dev/#memory) · [Benchmark report](reports/BENCHMARK.md) · [Presentation deck (PDF)](presentation/GrainCheck-ContextCon-2027.pdf)

![GrainCheck comparing model tokens, checked passes and latency](docs/assets/preview.png)

> **SYNTHETIC DATA ONLY.** All orders (`900` orders, `2,269` item lines, deterministic seed `99231`), policies, shift rules, and operational distractor documents are synthetic.

## v2 Results (`qwen3.5-4b`, Zero Hints, `contextcon-graincheck-v2`)

Every method receives **only the raw user question** (`t.phrase` hints and `runs/signoffs.json` ID pins removed). All `54` cases ran with `temperature: 0`, `seed: 42`, and governed two-stage Meko retrieval (`context_search` + `knowledgebase_search` prioritizing human-promoted `memory_promote` rules).

| Method | Cases | Total tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Full history | 54 | 82,650 | 1,530.6 | 6.60 | 6.60 | 50/54 | 54/54 | $0.00 |
| Local BM25 (`k1=1.2, b=0.75`) | 54 | 22,353 | 413.9 | 1.56 | 1.56 | 42/54 | 42/54 | $0.00 |
| **Meko (governed)** | **54** | **24,371** | **451.3** | 6.63 | 7.55 | **53/54** | **53/54** | $0.00 |

- **70.5% fewer tokens** than full history (`58,279` tokens saved across `54` cases), while beating **BM25 (`42/54`)** and **full history raw (`50/54`)**.
- **Cross-session shift aliases (`18` cases):** **`18/18` (`100%`)** with promoted Meko memory vs **`3/18` (`16.7%`)** cold policy-only and **`13/18` (`72.2%`)** BM25.
- **Paraphrases (`24` cases):** **`23/24` (`95.8%`)** with Meko vs **`17/24` (`70.8%`)** BM25.
- **Honest trade-off:** Local BM25 is faster (`1.56 s` vs `7.55 s` logged) because it avoids cloud calls and trace writes, but misses `11` more cases on wording shifts and aliases.

### Multi-Scale Curve (`1x / 3x / 10x`, 6 Stratified Cases)

Adding `54` realistic, non-contradictory logistics SOPs/bulletins/changelogs (`6 → 18 → 60` documents). **All three methods (`full`, `bm25`, `meko`) receive the exact same `6` shift glossary entries:**

| Scale | Docs | Full tokens (pass) | BM25 tokens (pass) | Meko tokens (pass) | Full → Meko savings |
| --- | ---: | ---: | ---: | ---: | ---: |
| `1x` | 6 | 9,188 (5/6) | 2,488 (4/6) | **2,704 (6/6)** | **70.6% (3.4×)** |
| `3x` | 18 | 16,750 (6/6) | 2,463 (6/6) | **2,704 (6/6)** | **83.9% (6.2×)** |
| `10x` | 60 | 40,430 (6/6) | 2,373 (5/6) | **2,692 (6/6)** | **93.3% (15.0×)** |

## Verified Meko Capabilities & Honest Findings

- **Human-gated promotion (`scripts/approve.js --confirm-promote`):** Moves `6` approved shift definitions via `memory_promote` into Collective Memory + Shared Knowledge.
- **Self-learning loop (`scripts/selflearn.js`):** Queries `selflearning_status`, `selflearning_query_log`, and `selflearning_shortfalls` with explicit string `last: "14d"` (`28` cold searches, `21` zero-result logged) and runs paced `selflearning_verify` replays (`7 s` apart).
- **Production finding — Auto-extracted memory poisoning:** Running `18` failed `cold` queries before promotion caused Meko to auto-extract `59` unreviewed private memories asserting wrong answers (e.g., `promise-hub-5`: `Blue slip → dispatch` returned under `force_source: "auto"` with `memory: 3, knowledge_base: 0`). Deleting the `59` unpromoted `graincheck:team` memories kept all `6` promoted rules intact, and two-stage governed retrieval restored `promise-hub-5` to `promise` (`OK`) and `18/18` shift aliases.
- **Week 3 policy update (`scripts/retract-test.js`):** Updating an unpromoted `Slate lane` memory to `scan` while retaining `"Supersedes v2 dispatch definition"` leaked `dispatch` on **`3/6` (`50%`)** cases — reported openly as a real lesson to strip superseded metric identifiers from active rule text.
- **Trace & Resume (`scripts/resume-demo.js`):** Reloads Analyst SQL rows via SHA-256 `artifact_get` and `conversation_get`, dropping LLM calls from **`3 → 1` (`-66.7%`)** with identical verified output.
- **Cross-tool shared memory (`scripts/crosstool.js`):** Secondary MCP client (`graincheck:sql-reviewer`) reads promoted `Quiet lane` context (`match_quality: mid`) and verifies the Reviewer SHA-256 artifact inside Meko Project **`GrainCheck ContextCon`** (`ccf51efa-32e4-496e-a99d-dbf953d9fd3d`).
- **Two-human collaboration:** `contextcon-graincheck-v2` owned by Suneeth with Sai Kushal invited as `Maintainer`; original v1 `contextcon-graincheck` archive preserved untouched (`pilot/`).

## Run Locally

Requires **Node.js 24+**. Replay mode needs zero credentials or database setup.

```sh
npm ci
npm test
npm start
```

Open `http://127.0.0.1:4589/`. The public dashboard replays sealed evidence from `docs/data/benchmark.json` (verified `72` Meko conversations, `216` token acknowledgements, SHA-256 manifest digest).

### Live Execution (Optional)

Create a local gitignored `.env` file:

```dotenv
MEKO_API_KEY=mko_tkn_...
MEKO_DATAPACK_NAME=contextcon-graincheck-v2
# Optional: leave LLM_BASE_URL blank to default to local Ollama (qwen3:4b-instruct-2507-q4_K_M)
LLM_BASE_URL=
LLM_MODEL=
LLM_API_KEY=
# Optional: leave blank to use built-in node:sqlite; accepts Neon / YugabyteDB / Postgres URLs
DATABASE_URL=
```

```sh
npm run probe -- --llm          # Read-only check (0 Meko conversation turns)
npm run seed                    # Index 6 core policy docs
npm run approve -- --confirm-promote
npm run selflearn -- --confirm-promote
node scripts/measure.js runs/v2 --smoke
npm run scale
npm run retract
npm run resume
npm run crosstool
npm run summarize
```

To run SQL aggregations against PostgreSQL instead of built-in `node:sqlite`, set `DATABASE_URL` and run `npm run seed:pg` (fails closed — never silently falls back to SQLite when `DATABASE_URL` is configured).

## Project Guide

| Path | Contents |
| --- | --- |
| [src/](src/) | Engine (BM25, OpenAI-compat + Ollama), independent `oracle()`, `audit()`, optional `pg` adapter (`db.js`), `60`-doc corpus (`corpus.js`), loopback server |
| [src/meko/](src/meko/) | Shared `Owner`/`Maintainer` datapack lookup, two-stage governed MCP relay (`reasoning`, `plan`, `seed`, `artifact_put`/`get`, `selflearning_*`, zero deprecated `scope`) |
| [scripts/](scripts/) | `probe`, `setup`, `approve`, `measure`, `selflearn`, `scale`, `retract-test`, `resume-demo`, `crosstool`, `seed-pg`, `summarize` |
| [tests/](tests/) | `26` automated tests (`benchmark.test.js`, `round.test.js`, `site.test.js`, `upgrade.test.js`) |
| [docs/](docs/) | Zero-framework static replay site on Cloudflare Pages |
| [presentation/](presentation/) | 9-slide ContextCon presentation HTML & exported PDF |
| [reports/](reports/) | Sealed v2 benchmark tables & findings (`BENCHMARK.md`) |
| [pilot/](pilot/) | Preserved original 12-question experiment |

Licensed under the [MIT License](LICENSE). Built for **ContextCon 2027 · Theme 08 (Token Efficiency)**.
