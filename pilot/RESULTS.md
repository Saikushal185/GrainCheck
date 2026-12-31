# GrainCheck results

Run 2026-12-30T07-22-38.955Z · 12 delivery questions · 108 model calls

| Context | Total tokens | Tokens/task | Mean time | Median time | Model API spend | Correct answer | Strict pass |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Full history | 17,022 | 1418.5 | 5.42 s | 5.18 s | $0.00 | 5/12 | 5/12 |
| Keyword | 7,259 | 604.9 | 5.28 s | 5.07 s | $0.00 | 8/12 | 8/12 |
| Meko | 7,257 | 604.8 | 15.76 s | 15.50 s | $0.00 | 8/12 | 8/12 |

Meko reduced model tokens by **57.4%** versus full history. Mean elapsed time was 2.91 times the baseline. Of the paired questions, 5 improved and 2 regressed on strict grading.

The keyword control produced identical prompts on 12 of 12 tasks. The absolute token difference between Meko and keyword search was 2 tokens. This small catalog can be searched by exact policy name, so the comparison cannot establish a unique token advantage for Meko.

Verified 12 distinct Meko conversations, 24 cross-agent memory reads and 36 token acknowledgments.

## Per-question audit

A failure lists every failed check. Each entry ends with the input plus output token count.

| Question | Meko | Full history | Keyword |
| --- | --- | --- | --- |
| promise-carrier | definition, plan, answer · 601 | Pass · 1415 | definition, plan, answer · 601 |
| promise-hub | Pass · 602 | ranking, answer · 1417 | Pass · 601 |
| dispatch-carrier | Pass · 609 | plan, answer · 1417 | Pass · 609 |
| dispatch-hub | Pass · 600 | plan, ranking, answer · 1402 | Pass · 600 |
| damage-carrier | Pass · 601 | Pass · 1422 | Pass · 601 |
| damage-hub | Pass · 596 | ranking, answer · 1420 | Pass · 598 |
| refund-carrier | Pass · 606 | Pass · 1426 | Pass · 606 |
| refund-hub | plan, ranking, answer · 605 | ranking, answer · 1425 | plan, ranking, answer · 606 |
| scan-carrier | plan, answer · 614 | Pass · 1421 | plan, answer · 614 |
| scan-hub | Pass · 602 | ranking, answer · 1411 | Pass · 602 |
| packing-carrier | Pass · 610 | Pass · 1422 | Pass · 610 |
| packing-hub | ranking, answer · 611 | ranking, answer · 1424 | ranking, answer · 611 |

The totals cover model inference. Elapsed time includes network calls and trace writes. Local compute, electricity and Meko service usage are excluded from model API spend. See [methodology](README.md#method) for scope and limitations.
