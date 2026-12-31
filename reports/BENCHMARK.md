# GrainCheck field test

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 54 | 75421 | 1396.7 | 3.07 | 3.07 | 38 | 47 | $0.00 |
| keyword | 54 | 17291 | 320.2 | 2.88 | 2.88 | 48 | 51 | $0.00 |
| meko | 54 | 17280 | 320.0 | 4.81 | 6.23 | 50 | 52 | $0.00 |

## Cross-session comparison

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 18 | 24941 | 1385.6 | 3.01 | 3.01 | 10 | 16 | $0.00 |
| keyword | 18 | 5727 | 318.2 | 2.87 | 2.87 | 14 | 17 | $0.00 |
| meko | 18 | 5725 | 318.1 | 4.85 | 6.25 | 15 | 17 | $0.00 |
| cold | 18 | 5518 | 306.6 | 4.08 | 5.09 | 4 | 6 | $0.00 |

## Original questions

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 12 | 16829 | 1402.4 | 2.93 | 2.93 | 11 | 12 | $0.00 |
| keyword | 12 | 3903 | 325.3 | 2.85 | 2.85 | 12 | 12 | $0.00 |
| meko | 12 | 3905 | 325.4 | 5.27 | 7.23 | 12 | 12 | $0.00 |

## Paraphrases

| Method | Cases | Tokens | Per case | Answer (s) | Logged (s) | Raw passes | Checked passes | Model API fees |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| full | 24 | 33651 | 1402.1 | 3.18 | 3.18 | 17 | 19 | $0.00 |
| keyword | 24 | 7661 | 319.2 | 2.91 | 2.91 | 22 | 22 | $0.00 |
| meko | 24 | 7650 | 318.8 | 4.55 | 5.72 | 23 | 23 | $0.00 |

## How to read this table

Each question runs with the same model and three roles. Full history passes the handbook, glossary and preceding work. Keyword retrieval uses a local index of the same policies and corrections. Meko searches its indexed policies or retrieves a prior shift approval. Cold runs use Meko knowledge search without the shift glossary. The 18 cold runs form a separate comparison.

Raw passes require the right policy, grouping, week, ranking rule and exact answer. A separate deterministic check applies explicit group and rank wording and repeats the SQL and ranking. It cannot change a metric. The checked column includes these repairs. The dashboard exposes each repair. The offline check is timed separately in the evidence file.

Answer time measures the mean from task start through the model decision. Logged time includes outstanding cloud trace writes. The first model load, one-time connection, policy indexing and the six synthetic signoffs are outside both. API fees refer to the local model only. Service quota, power, hardware and retries are excluded. One completed trial per case and method. These are synthetic development questions, not a production accuracy estimate.

Verified 72 Meko conversations and 216 distinct token acknowledgements. See [the public evidence](../docs/data/benchmark.json) for every question.
