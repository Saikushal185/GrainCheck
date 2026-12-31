# GrainCheck

**A warehouse ships a package late. It still arrives on time. Which team missed its target?**

A query can run perfectly and still measure the wrong event. GrainCheck shows how context changes the metric three analytics agents choose, which orders they count, and how many tokens they spend.

[Open the dashboard](https://graincheck.pages.dev/) · [Watch the narrated demo](https://graincheck.pages.dev/demo) · [Explore the memory experiment](https://graincheck.pages.dev/#memory) · [See all results](reports/BENCHMARK.md)

![GrainCheck comparing model tokens, checked passes and latency](docs/assets/preview.png)

## What changed

On 54 synthetic questions, Meko used **77.1% fewer model tokens** than full history. All methods used the same local Qwen3 4B model, the same three roles and the same SQL tools.

| Method | Total tokens | Raw passes | Checked passes | Mean time including logging |
| --- | ---: | ---: | ---: | ---: |
| Full history | 75,421 | 38/54 | 47/54 | 3.07 s |
| Local keyword search | 17,291 | 48/54 | 51/54 | 2.88 s |
| Meko | 17,280 | 50/54 | 52/54 | 6.23 s |

**The important control** is local keyword search. It used just 11 more tokens than Meko across all 54 cases and ran faster. The strongest reason to use Meko here is to preserve decisions across sessions, track their source and audit later work.

### Try a shift handoff

Open the [memory lab](https://graincheck.pages.dev/#memory). In an earlier session a synthetic shift lead defined “Quiet lane” as a missing carrier scan. A later steward retrieves that definition with a different agent identity. The note contains no winner or counts. In week 2, policy search alone chose Atlas for slow handoffs. With the note, the analyst found **12 unscanned shipments out of 89 for Cedar**. Switch to week 3 to see two different events produce the same numeric answer.

Across 18 shift questions, checked passes rose from **6 without the prior note to 17 with it**. Local keyword search with the same glossary also passed 17. This measures the value of a shared definition. It does not establish that a particular retrieval algorithm is superior.

## Run locally

Use Node.js 24 or later. The public site replays recorded decisions. The loopback server supports both replay and live execution.

```sh
npm ci
npm test
npm start
```

Open [localhost](http://127.0.0.1:4589/). Select **Run analysis**, a question and a method. **Recorded replay** needs no credentials. For live local runs, install [Ollama](https://ollama.com/) and start it on its default port. Pull the model with `ollama pull qwen3:4b-instruct-2507-q4_K_M`. Choose Full history or Keyword and select Live.

### Enable live Meko

Provide a [Meko Cloud API key](https://docs.mekodata.ai/use-meko/api-keys/) with read/write access through **MEKO_API_KEY** in your terminal environment. Never put a key in the webpage or commit it. Restart the local server after setup.

```sh
npm run seed
npm run approve
npm start
```

The first command creates or reuses a private, owned datapack named `contextcon-graincheck` and indexes six synthetic policy documents. Reserve that datapack for this exercise. The second records six fixed shift-lead approvals, one per conversation. The local file `runs/signoffs.json` stores their identifiers for subsequent sessions. Keep it private. Live Meko calls write synthetic prompts, model choices and token counts to Meko Cloud and use service quota. The public version never calls that server.

### Reproduce the comparison

With Ollama and Meko configured, run `npm run measure` followed by `npm run summarize`. The first command resumes completed results in `runs/comparison` only when the input, model and code fingerprints agree. Use `node scripts/measure.js runs/another` and `node scripts/summarize.js runs/another` for a fresh sample. The second command rebuilds the report and public evidence, checking receipt counts, memory IDs and distinct sessions. Use an isolated checkout when replacing the published sample. If a network call fails, rerun the measurement command. Successful cases are retained. Transient attempts are outside completed-run timings.

## Method

* **Steward** selects a metric from the request and policy context. The metric binds to an event flag, unit of analysis and eligible population in a reviewed contract.
* **Analyst** chooses the grouping. A constrained SQLite query calculates candidate rows from 900 orders and 2,269 item lines. Week and sample threshold are parsed directly from the request.
* **Reviewer** chooses count or rate. The ranking tool enforces the minimum sample and breaks ties alphabetically.
* **Verification** checks explicit grouping and ranking words, then recomputes the query without another model call. It cannot fix an incorrect metric. An independent row scan scores both raw and checked outputs. Passing requires the specified policy, grouping, week, ranking and exact winning name, numerator and denominator.

The full-history condition carries all six policies, six glossary entries and the preceding decisions and results. The local control uses exact-phrase and word-overlap search. Meko uses hybrid knowledge search on the requested phrase or a prior approved memory for a shift term. Shift terms and search phrases are supplied as structured case metadata. A pinned conversation and memory ID scope each shift lookup. The experiment tests reuse of an explicit correction, not discovery of unknown aliases. Subsequent roles receive compact handoffs in process. Three model calls are recorded against a new Meko conversation with token tracking. Logging overlaps inference. [Meko tool reference](https://docs.mekodata.ai/reference/mcp-server/)

The [published evidence](docs/data/benchmark.json) includes 54 full-history runs, 54 keyword runs, 54 Meko runs and 18 Meko runs with memory withheld. We rotate method order, use a fixed seed and temperature zero, and count model-reported input plus output tokens. One warm-up, indexing, signoff and initial connection are excluded. Model API spend was zero with local inference. Hardware, power and service quota are separate. These templated questions form a development set with one completed run per condition. Results can vary by model build, hardware, retrieval and network.

On the 12 questions shared with our [pilot](pilot/README.md), Meko improved from 8 to 12 passes and mean time fell from 15.76 to 7.23 seconds. The updated pipeline uses shorter choices, typed filters, one retrieval per task and overlapping trace writes. Multiple changes were made together. The [pilot report](pilot/RESULTS.md) and `node pilot/replay.js dispatch-carrier` preserve the original experiment.

## Project guide

| Directory | Contents |
| --- | --- |
| [src/](src/) | Agent decisions, synthetic orders, SQL, scoring and the local server |
| [src/meko/](src/meko/) | Meko Cloud setup, MCP client, memory retrieval and token tracking |
| [scripts/](scripts/) | Seed policies, approve shift notes, measure runs and build the report |
| [tests/](tests/) | Automated checks for the agents, evidence and public replay |
| [docs/](docs/) | Static site for Cloudflare Pages and GitHub Pages |
| [docs/assets/](docs/assets/) | Dashboard code, styles, images and licensed font |
| [docs/data/](docs/data/) | Published decisions and benchmark evidence |
| [docs/media/](docs/media/) | Captioned demo video |
| [reports/](reports/) | Results for the 54-question benchmark |
| [pilot/](pilot/) | Original 12-question experiment, replay and results |

Built for [ContextCon Theme 08](https://www.hackerearth.com/lp/challenges/contextcon#themes). The 81-second walkthrough uses captured application states from a live run and recorded comparisons, edited for timing, with synthetic narration. The dashboard bundles [Inter](docs/assets/FONT-LICENSE.txt) locally. No application analytics, cookies or account are needed for replay.
