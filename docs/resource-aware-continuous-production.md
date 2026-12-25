# Resource-aware continuous production

## Incident on 22 December 2026

Evidence comes from the isolated data root `threads-reliability-pilot-fd6f97a7`, report `run-20261222-012552-09470dbe`. The run produced one recovered DRAFT and ended with `TTS_RESOURCE_BLOCKED`. It processed no fresh discoveries. The launcher confirmed its backend had stopped.

| Phase | Available physical memory | Commit reserve | Worker evidence |
| --- | ---: | ---: | --- |
| Before the incident run | 417–696 MiB | 5,451–5,467 MiB | Five native host samples |
| `DhBaQTbGB6o`, successful cold start | 966 MiB admission minimum, 463 MiB inference minimum | 5,206 MiB admission minimum | One model load |
| Same video, final TTS scene | 564 MiB inference minimum | 4,388 MiB at the end of inference | Kokoro peak working set 870 MiB and peak private memory 1,434 MiB |
| Same video, SPARSE_STATIC render | 1,437 MiB first sample, 692 MiB minimum, 1,062 MiB last sample | Native system commit reserve absent from render samples | Renderer tree peak 835 MiB working set and 664 MiB private memory. Renderer Node process peaked at 99 MiB RSS |
| `DQZf5XokiNP`, failed cold start | 1,042 MiB admission minimum, then crossed the 256 MiB floor | 5,454 MiB in the final retained sample | Guard stopped the worker during model loading |
| Same candidate, failed fourth scene on retry | 285 MiB admission minimum, then crossed the 256 MiB floor | 3,823 MiB in the final retained sample | Warm Kokoro peaked at 861 MiB working set, with 1,231 MiB private memory in the final retained sample |

The final retained TTS samples can precede the guard stop. On the failed fourth scene, available RAM fell from 672 to 290 MiB over the retained sample window while Kokoro's resident working set fell from 574 to 461 MiB. Private memory rose from 1,160 to 1,231 MiB. On the successful video, the three successive warm-scene ending private footprints were 981, 1,133 and 1,264 MiB. These results show process memory retention while the model is warm and a separate system-wide physical shortage. The data has no full-host process trace or allocator breakdown to identify a leak or attribute the remaining physical-memory change. The application guard stopped both failed attempts before any recorded allocator or Windows OOM error.

## Ownership and change

- Discovery Chromium and the Windows monitor belong to the browser resource guard. The production handoff checks their cleanup before TTS or render. Historical browser guard blocks reached 219, 235 and 127 MiB available RAM, with verified owned-process cleanup.
- Backend Node owns the production scope. Kokoro/Python belongs to Studio. Its warm model is reused across scenes and duration corrections within a candidate. FFprobe and FFmpeg audio commands belong to the same runtime.
- Studio now awaits Kokoro exit once narration and bounded duration correction finish, including drafts that exit on duration or review. It also awaits cleanup before releasing the production scope after an early failure. The render handoff still performs its existing admission check. Remotion's render child owns its capture browser and encoder, and RenderStore waits for the worker to close.
- No emergency limits, retries, rendering settings, source policies or spending limits were changed. Forced recycling between every scene was not selected because the incident also reproduced the guard stop during cold model load.

## Checkpoint evidence

`DQZf5XokiNP` revision 11 has six selected items. Three WAVs still match `currentNarration()` for the exact session and inputs. FFprobe read all three, with durations of 1.885458, 11.649292 and 12.747875 seconds. Their SHA-256 values, in the same order, are:

- `2e8266ccff3032615a09e7d3f47785413fed0b90f144f9b70cbbb62b3ac08fd1`
- `f1de4c78beef45d50686afeddda62a9f8a3bdf0b2e78ecf678652ff601e44bd5`
- `ef2d4b7192dc0c6570f567f0bd2bc1aae81bcc529decff3ad180771a7ce9b83b`

The historical retry is recorded as exhausted. Checkpoint files and retry history were read in place.

## Bounded fresh-search pilot

Run `run-20261225-235952-b9eae011` used a dedicated, empty-inventory BatchPilot root, the existing authorized CONTENT_FIRST browser search, one worker and the standard launcher. The previous synthetic scheduler's five inference ledger events were carried over byte-for-byte before startup. The local day window opened on 26 December. The allowance was conservatively bounded to 15 additional AI requests, 15 candidates, eight discovery attempts, three DRAFTs and 40 minutes. The provider's native limits and unknown-cost checks remained enabled.

The run lasted 947.74 seconds. An empty/unknown first search was followed by a second search with 19 roots and ten collections (148 replies). Five candidates lacked a feasible selection. One attachment stopped at LOCAL_MEDIA_REQUIRED / UNSUPPORTED_SOURCE_ATTACHMENT before voice. Three rows exhausted AI availability under the pilot cap. One video reached inventory. The ledger recorded 15 new requests, 14 valid responses and one AI_SCHEMA_SOURCE_COVERAGE validation failure. Provider usage was 12,996 tokens and USD 0.0039892 estimated. AUTO disabled and the launcher confirmed backend exit at AI_BUDGET_EXHAUSTED.

- The single output for `DcwCqbvEiun` used five generated WAVs (15 new chunks), 231.339 s TTS, 250.501 s render. Job `6f7c47b6-2fc3-44ab-a7ac-809e04760920` passed machine validation. Independent FFprobe and SHA-256 checks matched H.264/AAC, 1080×1920, 60 fps, 4,574 frames, 76.233333 seconds and `3310d92204da7e9c358953be323f16fe74e7aa0e4a895769fcad7c909d9e8c22`. A pronunciation advisory remains. Human approval is pending.
- The launcher classifies this as fresh acquisition. Cross-checking canonical roots against the historical pilot and three isolated recovery/acceptance roots found seven of ten collections had prior records. The only completed URL was already rendered in job `33373430-1326-4d2a-85c3-e94fe09d0326`. Its original hash differs. The isolated root's exclusion history did not include that source. Result **PARTIAL: one newly rendered file, zero of three previously unused sources converted**. Future fresh acceptance needs a complete historical root exclusion snapshot at admission or use of the canonical history. No quota was extended for a replacement attempt.
- The browser monitor and Chromium were present together in 93 samples; the monitor Python stayed at or below 18 MiB WS. Discovery tree peaked at 957 MiB WS / 666 MiB private, with a 650 MiB physical minimum. The final discovery Chromium sample preceded Kokoro by about 63 seconds. Kokoro's peak was 1,007 MiB WS / 1,459 MiB private; minimum physical telemetry 551 MiB. One low-footprint FFmpeg sample (2 MiB WS) occurred during audio post-processing while the model was resident. Render Node started in the trace about 12 seconds after the last Kokoro sample. Render tree peak 957 MiB WS / 727 MiB private, RAM first/min/last 1,375 / 663 / 1,049 MiB. Backend Node alone finished at 127 MiB WS / 152 MiB private. Minimum sampled system commit reserve over the run was 5,068 MiB. One LIVE render cannot establish long-run backend retention.


## Isolated verification

Two AUTO runs and one separate production-stage benchmark used the project's own three synthetic conversations. All artifacts remained DRAFT. The input text, hashes of paid invocations and local configuration remain in their isolated roots.

- The initial AUTO run produced one 66.8-second MP4. Kokoro stopped on physical pressure during scene two, after seven of eight chunks. The bounded recovery reloaded the model, reused the first WAV and seven committed chunks, and synthesized only the eighth. Two synthetic rows stayed COLLECTED because a successful TTS retry ends the batch, and saved-source recovery excludes synthetic provenance. Their attempted IDs remained charged.
- A separate sequential AUTO run completed one 64.966667-second MP4. Provider timeout at 60,024 ms on the second input left unknown cost. The scheduler remained idle at AI_COST_TRACKING_UNAVAILABLE. The isolated test process was stopped after confirming terminal jobs and no child workers. The ledger and inventory remain on disk. The fixture now exits on this blocker. The three requests across both AUTO runs include two validated responses and one timeout.
- To isolate TTS through artifact validation from inference, run `node scripts/authored-production-acceptance.cjs --production-only --render-preset=1080P60` from the built backend. It uses Studio's production ownership scope, real Kokoro, timeline, sparse render job and artifact checks, with AUTO and LIVE disabled. It does not register synthetic output as autonomous inventory. The resulting `benchmark-report.json` records each DRAFT. No provider requests were made in this mode.

### Three successive production-stage results

Windows reported 7,365 MiB of visible physical memory. One backend processed all three inputs in 1,288.67 seconds. Six new WAVs used 52 newly synthesized chunks. All outputs passed the existing machine checks and independent FFprobe stream/frame checks; SHA-256 matched the files. All three are H.264/AAC, 1080×1920, 60 fps and SPARSE_STATIC. No human approval was recorded.

| Fixture | TTS seconds | Render seconds | MP4 seconds | Frames | SHA-256 |
| --- | ---: | ---: | ---: | ---: | --- |
| Balcony | 209.206 | 206.110 | 64.966667 | 3898 | `526c0aefdaf86d254820f4e2a784c8bf4a2f7bdb6c36e9b3d494693f9f582225` |
| Noise | 194.699 | 224.924 | 66.766667 | 4006 | `fdf5a3e72d5d4f2d26b0b34d542865976afd721a9bfde70c354c122771e58207` |
| Umbrella | 203.842 | 215.691 | 66.766667 | 4006 | `9f651a2ad2a321c9fde31fc2dad39a9fec341bcd07b03f7cf262daf1274dc3f8` |

Memory is in MiB. TTS columns use worker metrics. Render columns use the manifest's sampled process tree. The final two columns use separate Windows process samples taken every three seconds, including backend Node.

| Input | Cold admission | TTS min RAM | Kokoro peak WS / private | First render RAM | Render tree peak WS / private | Render min RAM | Last render RAM | Between-stage RAM | Parent private after render |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Balcony | 862 | 291 | 790 / 1377 | 1334 | 888 / 662 | 711 | 969 | 1546 | 90 |
| Noise | 1034 | 528 | 955 / 1461 | 1490 | 883 / 668 | 815 | 1063 | 1154 | 90 |
| Umbrella | 1118 | 501 | 889 / 1451 | 1386 | 922 / 643 | 679 | 1209 | 1533 | 95 |

The 421 samples captured three distinct model PIDs and no concurrent model and renderer. Minimum observed system commit reserves across the three complete sampled stages were 5,142 / 5,115 / 5,077 MiB. Summing resident sets can count shared pages more than once. Samples can miss short peaks. The benchmark produced no evidence of progressive cross-video model retention. Render handoff already existed on the normal path, so the change cannot be credited with all of the difference from the historical run. The fix closes the extra lifetime on non-render exits. The lowest successful TTS sample was only 35 MiB above the physical stop. The historical cold failure at 1,042 MiB and a successful start at 862 MiB rule out a guaranteed start threshold from these samples alone. For capacity planning, a 955 MiB resident worker plus the 256 MiB floor would require roughly 1,211 MiB if fully resident without paging, excluding other activity. This is a workload estimate, not an admission setting.
