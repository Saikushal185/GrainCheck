# GrainCheck pilot

**Which carrier missed the most warehouse handoffs?** One agent counted late deliveries instead. Its SQL ran cleanly and pointed to the wrong carrier. GrainCheck tests whether three agents can share less text and still choose the right data, denominator and ranking.

[Measured results](RESULTS.md) · [Replay data](evidence.json) · [ContextCon · Theme 08](https://www.hackerearth.com/lp/challenges/contextcon#themes)

On 12 development questions, Meko used 57.4% fewer model tokens than full history and passed 8 cases versus 5. Local keyword search passed the same 8 and ran faster. The strongest result here is that the agents can work from a short, traceable handoff. A larger test with ambiguous policy names would tell us more about retrieval quality.

## Replay the dispatch case

With Node.js 24 or later, run these commands from the project directory. Replay uses saved model decisions and executes the SQL and ranking again. It needs no API key or model download.

```sh
npm test
node pilot/replay.js dispatch-carrier
node pilot/replay.js promise-carrier
```

In week 2, Atlas had 9 dispatch breaches among 91 shipped orders. The full-history analyst used the arrival flag and picked Beacon. The targeted prompts led the analyst to select the warehouse handoff flag. The second replay shows the reverse problem. A targeted prompt still allowed the model to choose the wrong population. Inspect the eligibility rule before trusting a plausible answer.

## Run a new experiment

Install Node.js 24+, [Ollama](https://ollama.com/) and the dependencies. Make sure Ollama is running on localhost port 11434.

```sh
npm ci
ollama pull qwen3:4b-instruct-2507-q4_K_M
node pilot/bench.js --smoke
```

For the live comparison, set `MEKO_API_KEY` in the process environment using a [Meko Cloud key](https://docs.mekodata.ai/use-meko/api-keys/) with read and write access. Keep secrets out of the repository. In an existing PowerShell window after installing the Windows user variable, load it with `$env:MEKO_API_KEY = [Environment]::GetEnvironmentVariable('MEKO_API_KEY', 'User')`.

```sh
node scripts/setup.js
node pilot/bench.js --meko
```

Setup creates or reuses an owned datapack named `contextcon-graincheck` and indexes six synthetic policies. Reserve that name for this benchmark. The live run sends synthetic prompts and outputs to Meko Cloud and consumes service quota. Omit `--meko` for only the two local controls. Add `--smoke` for a single question. The runner prints the timestamped output directory first.

Use `node pilot/report.js runs/<timestamp>` to verify and print a complete run. Replace the placeholder with the printed folder. A second path such as `reports/new` writes a Markdown table and a JSON export there. The raw run includes trace identifiers and is ignored by Git. The export omits account and trace identifiers.

## Method

The data generator makes 900 orders with 2,269 item rows across three weeks. Six policies cover dispatch, promise misses, damage, refunds, scan gaps and packing. Each has a carrier question and a hub question. Half rank by count and half by rate. Small groups with high issue rates test minimum sample sizes.

1. **Steward** reads the policy and decides whether the population includes in-transit shipments and whether the unit is an order or an item.
2. **Analyst** consumes that decision and selects the metric flag, group and week. A constrained SQLite tool computes the candidate rows. Model output cannot supply raw SQL.
3. **Reviewer** receives those rows, selects count or rate and sets the sample threshold and grouping. A deterministic ranking tool rejects grouping mismatches, applies the filter and breaks ties alphabetically.

Each question runs once per condition. Order rotates by question. Model, schema, role instructions, temperature, seed, tools and inputs stay fixed. Each agent receives a fresh prompt. A warm-up call is excluded.

| Mode | Evidence available to the agents |
| --- | --- |
| Full history | All six policies, prior role instructions, outputs and SQL rows as they become available |
| Keyword | Top policy by word overlap for the first two roles, plus the prior handoff passed in process |
| Meko | Top policy from hybrid knowledge search for the first two roles, plus the prior handoff retrieved from shared memory |

The query uses the topic in the question. A new Meko conversation isolates each case. Each handoff is written by one role and retrieved under the next role's identifier. We check the returned memory ID against the current write to avoid stale answers. A missing handoff fails the run. Each message records model usage with [Meko MCP tools](https://docs.mekodata.ai/reference/mcp-server/).

**Scoring.** An independent row scan computes the reference result. Answer accuracy requires the winning name, numerator and denominator. Strict success also requires the correct population, unit, event, group, week, ranking rule and threshold. The reference values stay outside the prompts.

**Measurement.** Sum [Ollama's input and output counts](https://docs.ollama.com/api/chat) over all three turns. Timing starts before task context is fetched and ends after the final tool and logging calls. Model loading, knowledge indexing and initial MCP connection are excluded. Local inference incurs zero model API fees. These figures do not price hardware, electricity, Meko credits or internal retrieval and indexing work.

**Limits.** This is a development set. Early pilots exposed ranking and ambiguity errors, and we refined the prompts and tools before the recorded comparison. The questions share templates and policy names. One pass per condition cannot establish general performance or separate retrieval effects from generation variability. The keyword control tests whether a small local dictionary can do as well on this particular workload. A useful follow-up would freeze these prompts and test unseen questions with renamed metrics, conflicting revisions and larger policy collections.
