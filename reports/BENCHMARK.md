# GrainCheck v2 field test

Model: `qwen3.5-4b` (`openai-compatible`) · DB engine: `sqlite` · Datapack: `contextcon-graincheck-v2` · Manifest SHA-256: `7f0ec1c3fdd11420…`

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 54 | 82650 | 1530.6 | 6.60 | 6.60 | 50 | 54 | $0.00 |
| bm25 | 54 | 22353 | 413.9 | 1.56 | 1.56 | 42 | 42 | $0.00 |
| meko | 54 | 24371 | 451.3 | 6.63 | 7.55 | 53 | 53 | $0.00 |

## Cross-session comparison (shift aliases)

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 18 | 27428 | 1523.8 | 6.56 | 6.56 | 16 | 18 | $0.00 |
| bm25 | 18 | 7358 | 408.8 | 1.55 | 1.55 | 13 | 13 | $0.00 |
| meko | 18 | 7456 | 414.2 | 6.88 | 7.86 | 18 | 18 | $0.00 |
| cold | 18 | 6610 | 367.2 | 2.94 | 4.03 | 3 | 3 | $0.00 |

## Original questions

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 12 | 18487 | 1540.6 | 6.67 | 6.67 | 12 | 12 | $0.00 |
| bm25 | 12 | 5080 | 423.3 | 1.58 | 1.58 | 12 | 12 | $0.00 |
| meko | 12 | 5698 | 474.8 | 7.43 | 8.30 | 12 | 12 | $0.00 |

## Paraphrases

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 24 | 36735 | 1530.6 | 6.60 | 6.60 | 22 | 24 | $0.00 |
| bm25 | 24 | 9915 | 413.1 | 1.55 | 1.55 | 17 | 17 | $0.00 |
| meko | 24 | 11217 | 467.4 | 6.04 | 6.95 | 23 | 23 | $0.00 |

## Multi-scale curve (`1x / 3x / 10x`, 6 stratified cases)

| Scale | Docs | Full tokens (pass) | BM25 tokens (pass) | Meko tokens (pass) | Full→Meko reduction |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1x | 6 | 9188 (5/6) | 2488 (4/6) | 2704 (6/6) | 70.6% |
| 3x | 18 | 16750 (6/6) | 2463 (6/6) | 2704 (6/6) | 83.9% |
| 10x | 60 | 40430 (6/6) | 2373 (5/6) | 2692 (6/6) | 93.3% |

All three methods (`full`, `bm25`, `meko`) receive the exact same `6` shift glossary entries alongside the `6 / 18 / 60` ops documents.

## Self-learning & memory governance

Before promotion, `selflearning_status(last: "14d")` logged **28 searches** (21 zero-result). All **6** shift definitions were promoted via human-gated `memory_promote`.

| Query | Before | After | Outcome |
| --- | --- | --- | --- |
| Week 1 review: rank each carrier by total Purple dot | high (0.7806) | high (0.7806) | no_change |
| Which hub had the most cases of Silver ticket in wee | high (0.7904) | high (0.7904) | no_change |
| Looking at Amber card in week 2, which carrier led b | mid (0.7009) | mid (0.7009) | no_change |
| For week 1, identify the hub with the largest share  | mid (0.7415) | mid (0.7415) | no_change |
| Week 3 review: rank each carrier by total Red clock. | mid (0.7416) | mid (0.7416) | no_change |
| Which hub had the most cases of Blue slip in week 2? | high (0.7641) | high (0.7641) | no_change |

**Empirical production finding — Auto-extracted memory poisoning:** Running `18` failed `cold` queries before promotion caused Meko to auto-extract `59` unreviewed private memories asserting wrong answers (e.g. `promise-hub-5`: `Blue slip -> dispatch`, returned via `context_search(force_source: "auto")` with `{ memory: 3, knowledge_base: 0 }`). Wiping the `59` unpromoted `graincheck:team` memories left all `6` promoted institutional rules intact; switching `meko` to governed two-stage retrieval (`context_search` + `knowledgebase_search`, prioritizing promoted `metadata_filters.source === "memory"` hits) immediately restored `promise-hub-5` to `promise` (`OK`).

## Week 3 policy update (`memory_update`)

Updated `Slate lane` from Week 2 `dispatch` to Week 3 `scan` via `memory_update`. Across **6** Week 3 questions: **3/6 stale leaks (50%)**.

## Trace & resume (fewer LLM calls)

Task `promise-carrier`: full run made **3** LLM calls; crash-resumed run loaded SQL rows from Meko `artifact_get` (`dd9c5667a59d…`) and `conversation_get` with **1** LLM call (**-66.7% calls**), decision match: **true**.

## Cross-tool shared memory

Secondary MCP client `graincheck:sql-reviewer` (conversation `86711f52afdb41ad9e218b76a6273783`) retrieved promoted `Quiet lane` context (`match_quality: mid`) and verified Reviewer artifact `a5fbd3b61489…` (`verified: true`). Meko Project filed: **GrainCheck ContextCon**.

## How to read this table

Every method receives only the raw user question (`t.phrase` hints and `runs/signoffs.json` ID pins were removed). `bm25` uses a standard zero-dependency BM25 retriever (`k1=1.2, b=0.75`) over the exact same policies and shift glossary. `meko` uses governed two-stage retrieval (`context_search` + `knowledgebase_search` prioritizing human-promoted `memory_promote` rules), logs `reasoning` + `plan[]` + deterministic `seed` on every turn, records `track_token_usage`, and stores Analyst/Reviewer JSON outputs via SHA-256 `artifact_put`.

All data is **synthetic** (`900` orders, `2,269` line items, deterministic seed `99231`). One completed run per case and condition. Raw passes require the right policy, grouping, week, ranking rule, and exact winner/numerator/denominator. Verified **72** unique Meko conversations, **216** distinct token acknowledgements, and **138** content-addressed artifact hashes. See [the public evidence](../docs/data/benchmark.json).
