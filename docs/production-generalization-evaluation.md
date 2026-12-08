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


## Autonomous editorial and pronunciation acceptance

The next change uses the same pinned inputs and split. Compared with
`b3d58c2`, the new DRAFT gate left 7/35 development items blocked (8/35
previously) and 10/38 holdout items blocked (10/38 previously). One
development item moved to a literal-narration advisory. The count of
unresolved items before classifying advisories stayed at 8/35 and 10/38.
These are item-level gate results on stored captures. They do not establish
audio accuracy, reviewer workload or candidate-to-video yield.

The only cached assessment still admitted 13/19 replies and retained
4/4 recorded selections. Estimated duration feasibility stayed at 1/1.
No item in the pinned data triggered the new promotional rule. Targeted
fixtures distinguish direct recruiting, sales and contact solicitations
from reporting a recruiting experience. The replay read one cached
assessment, made zero provider requests and added USD 0 in estimated cost.
The response-validation regression uses a mocked provider. No fresh AI
response or new WAV was available to evaluate.

The source-bound fallback can reserve one grouped provider call per
candidate. A validated proposal requires an exact author quote linking the
term and reading. Evidence records the source context, input hash,
normalization version, model, ledger reference and machine provenance.
Existing reviewed overrides are retained. The same token on unrelated
items does not inherit a reading. Draft-only register advisories retain
the original utterance and appear in production output. Strict existing
approval and media gates still apply.

The recovery launcher reopens the original reservations through the
existing scheduler, including after discovery has settled. It reads the
saved collection and assessment, checks that the selected source text
still matches, removes unacceptable material, and requires a feasible
subset from the originally selected items. It permits up to three
validated outputs within the original daily limits. It records machine
review resolution on the original review when appropriate and never
creates a fresh discovery reservation. Invalid JSON in existing AI
assessments is recorded as a schema failure. The previous exact assessment
checkpoints remain available.

The user-supplied pilot summary reports 17 discoveries, 10 attempts, 165
replies, 47 AI requests, six pronunciation blocks, two schema failures,
two insufficient-content outcomes and zero validated MP4s. The named
data root, report and batch were absent locally. The individual source
decisions, exact provider errors and review records could not be verified.
Windows PowerShell rejected the recovery invocation for the absent batch
and left the production data root absent. Saved-draft integration,
new TTS, new MP4 validation and a subsequent fresh production run are
unverified.

After the existing pilot root is restored, run from the repository root.

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Start -BatchPilot -DataRoot "$env:TEMP\production-auto-v123-live-pilot-utf8" -ResumeEditorialBatch a042c93b-e5e7-4234-a531-732063a2cf80
```

The report uses the saved-draft result `SAVED_DRAFTS_VALIDATED`. A fresh
batch has its own acceptance result and must be verified separately.
