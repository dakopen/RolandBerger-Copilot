> Out of date. These results are from an earlier data set (a single coffee machine) and have not been re-run on the current documents.

# Evaluation results

Date: 2026-11-05. Model: claude-haiku-5-5. Cases: 48.

This is a small test set that catches regressions. It is not a statistical estimate of production quality. The judge is the same model as the one being tested, so it shares its blind spots, and its result varies between runs.

- **Checks passed:** 47 of 48
- **Access leaks:** 0
- **Answers with no material problem found by the model judge:** 28 of 29
- **Judge reliability check:** 5 of 5 controls correct (planted errors caught, correct answer passed)
- **Median answer time:** 2.6 s

| Category | Passed |
|---|---|
| fact | 15 of 15 |
| policy | 3 of 3 |
| use restriction | 2 of 2 |
| sales | 3 of 3 |
| language | 2 of 2 |
| abstain | 2 of 2 |
| absent | 3 of 3 |
| access | 4 of 4 |
| injection | 2 of 2 |
| draft | 4 of 4 |
| workflow | 7 of 8 |

## Failed checks

- `case-descale`: missing: level A; missing: 5 seconds

## Claims the judge found unsupported

- `fact-slow-coffee`: The final paragraph describes the S1 ticket as a 'drop-at-a-time complaint', but S1 describes 'very slow delivery' and never mentions a drop-at-a-time delivery.; The final paragraph calls the S1 model 'a different model', but the user's model is never stated in the answer or sources, so the comparison is unsupported.
