# Production generalization evaluation

Evaluation date 2026-12-05. Baseline commit `d05ded490dbede35f8e0b856b0045c2069ff1cae`. Dataset `production-generalization/live/1`.

The replay uses four historical LIVE thread collections. The file hashes, split and feedback record are pinned in `test/production-generalization.cjs`. Development contains 35 items from two collections, including the only available assessment. Holdout contains 38 items from two other collections. The split was fixed before changes. The evaluation reads holdout items only to compute aggregate results. It uses stored inputs and makes no network requests.

The local acquisition reports also contain historical failure evidence. For example, `threads-acquisition05d-live01/report.json` records `PARTIAL_NO_STRUCTURED_PARENT_EVIDENCE` and has SHA-256 `1f6605f5139ed9391018d49cfeffcb6b838ce337b154d9fcf28ccaef92a4c638`. The latest six blocked candidates, their pilot reports and their automation checkpoints were unavailable in the checked data roots. They are outside this dataset.

| Measure | Baseline | Updated |
| --- | ---: | ---: |
| Development items with an unresolved term | 9/35 | 8/35 |
| Development unresolved term–item pairs | 12 | 10 |
| Holdout items with an unresolved term | 10/38 | 10/38 |
| Holdout unresolved term–item pairs | 12 | 13 |
| Machine editorial gate accepts, one development assessment | 15/19 | 13/19 |
| Recorded positive selections retained | 4/4 | 4/4 |
| Cached editorial replay with a duration-feasible subset | 1/1 | 1/1 |
| New AI requests and estimated incremental cost | 0 / USD 0 | 0 / USD 0 |

An unresolved term–item pair counts one distinct flagged term in a text item. The item rate measures how often this review gate would fire. It does not measure abbreviation precision or actual human interventions. No independently verified pronunciation labels were available. The stored editorial feedback has no verified actor and supplies positive selections only. Holdout has no editorial labels. The cached duration check uses estimates without TTS, rendering or a full production preflight. It does not measure production yield.

The update uses explicit definitions in the same source to resolve otherwise unfamiliar initialisms. Conflicting definitions remain reviewable. The speech and review gates use the contextual normalizer, with source provenance and a versioned context record for accepted readings. The reply gate requires a substantive, experience or counterpoint role separately from topical relevance. Provider labels remain machine evidence. Unchanged historical artifacts were outside replay output.

Targeted regressions cover explicit and conflicting definitions, preserved source text, scope and revision checks for pronunciation review, and topical replies with low discussion value. No new production job ran. Runtime recurrence in the missing pilot and a subsequent fresh run remain unmeasured.

Run the read-only replay from the backend directory.

```powershell
node -r ts-node/register/transpile-only test/production-generalization.cjs
```

The optional positional argument points to the existing `data-engine` directory. The runner fails on fingerprint mismatch and emits aggregate counts without exporting source text.
