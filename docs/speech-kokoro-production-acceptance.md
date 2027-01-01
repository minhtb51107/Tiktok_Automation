# Speech and low-memory synthesis release evidence

**Decision: keep the production policy disabled.** Use the local ONNX profile for supervised hardware evaluation only. PyTorch stays the default for unconfigured deployments. Editorial approval, a verified listening review and consent to publish are independent of this test.

## Protocol

- The private lab is `1_nest_backend/.studio-data/intervention-6aef991/architecture`. See `locked.json`, `locked-challenge.json`, `frozen-qa.json`, `arch-replay.json`, `pair-stats.json`, `thread-paired-derived.json` and `*-20.jsonl`. Credentials, corpus, voice packs, model, inference ledger and generated media must stay outside Git. This repository contains the code for a local reproduction with authorized assets.
- The isolated scheduler uses the three pre-registered sessions **d12 → d20 → d15**. Keep the same denominator of three across all retries and admission failures. Each start is scoped to one session via the existing batch pilot. Local saved work only, no discovery or inference credentials. The starts are explicit recovery operations, not continuous autonomous production. Historical days stay charged.
- The full reference cohort and pronunciation pool were previously inspected. The nominal gap, audit, overlap and evaluation strata are *additional replay*, not statistically independent tests. The challenge is separately locked engineering data, labelled by an agent. No blinded, native-listener reference is available.
- Offline metrics concern speech eligibility for the original draft selection and a source-verified alternative. They do not count actual synthesis, timeline approval, verified media, MP4 or publication. Only the job-specific launcher result plus decoded artifact and inventory evidence count a DRAFT. The original and presentation text remain separate from TTS input.

Cohort SHA-256 `5dd798cdf2dbf4e20ff47e2a7a7d35bac4f52433136d58cc255b76724cffc228`. Unchanged inference ledger SHA-256 `078cd9a8bf0e13b311148a4b5de36b1028103976da67b076cf46d05c9623dc6f`.

## A. Speech and choice

|Frozen replay|Baseline|Candidate|
|---|---:|---:|
|Unchanged draft selection passing speech gate|3/28|7/28|
|After checked alternative|3/28|8/28|
|Source-verified subset ready, including alternative|2/28|6/28|
|Screened subset, including alternative|1/16|5/16|
|Items passing gate|1,550/2,540|1,673/2,540|
|Material targets remaining|2,188|1,662|
|AI group replay eligible without provider|14/24|14/24|

At the same fixed selection, offline normalization alone passes 2 → 4 drafts. Grounded readings raise that to 3 → 7. The saved-session alternative adds d11. d01/d03/d10/d12/d15 are gains on the fixed selection; d13 regresses at the speech gate (unresolved uppercase terms). The forecast of 18 or 19 included many optimistic readings and assumed substitution opportunities. It was not reproduced. A draft can have a readable pool but lack verified alternatives in the saved assessment, a feasible time interval or a valid source projection. This conservative implementation does not import unassessed replies into the pool. In fresh selection it orders already feasible selections by speech readiness while preserving reviewed choices. The retrospective script measures the saved fallback, not a live comparison of initial rankings.

Dev 986/1,558; eval 318/447; gap 258/350; audit 37/84; overlap 74/101. The four non-dev strata together pass 687/982. The second offline projection produced 0 byte changes on 2,540 items. These figures measure gate behavior, not pronunciation accuracy. The 24 locked stress cases had 14 expected readings accepted, 9 holds as expected, 0 false rejections and 1 unsafe acceptance (the grade B+ outside explicit grade context). The conditional false acceptance is 1/10, not 1/24 negative examples. No human-confirmed error rate is inferred.

Mechanism: common protected spans and position-aware overrides; syntax for single letters with explicit exclusions for codes, grades and named entities; limited verbatim initialisms checked against the installed Vietnamese frontend; scoped social and numeric readings; hold material ambiguity instead of arbitrary letter names. No model confirmation of groundable readings. Reply readiness is considered only inside verified, assessed, duration-feasible choices. The unknown generalization cost is false holds on acronyms, slang and domain names. Do not tune the opened challenge and re-label it unseen.

## B. CPU voice choice

Serial Windows measurements, offline, one voice and local source/weights, 24 kHz mono PCM. Four warm scenes follow one cold scene. Each completed profile spoke the same five inputs in ten parts, speed 1 before transport. Chunk limit did not change actual boundaries on this small workload. Per-profile wall times are single runs, affected by paging and cache warmth.

|Profile|Cold s (load)|Warm sum s|Wall s / RTF|Peak RSS / private MiB|Private growth MiB|Min free MiB|
|---|---:|---:|---:|---:|---:|---:|
|Torch 6 threads, 145|71.37 (51.93)|30.88|102.25 / 2.99|704.55 / 1230.48|317.35|320.85|
|Torch 1, 145|36.13 (13.14)|71.70|107.83 / 3.15|756.74 / 1161.27|279.6|408.20|
|ORT 1, 145|35.03 (19.21)|66.03|101.05 / 2.94|632.64 / 348.79|2.50|374.92|
|ORT 1, 110|34.16 (18.05)|69.29|103.45 / 3.01|614.65 / 367.40|5.90|351.39|
|ORT 1, earlier graph trial|32.18 (16.54)|67.19|99.37 / 2.89|669.43 / 367.30|0.86|480.82|

At one thread, peak private commit dropped by 812.48 MiB (70.0%) while peak working set dropped by 124.10 MiB (16.4%). Minimum system headroom was actually lower on the paired ORT run. Torch-6 warm latency was better. Growth is the end minus the first post-inference private allocation; it does not prove a leak. A three-thread ORT/110 trial stopped after 1/5 and has no comparable total. The incomplete Torch/110 trial has no usable series either. No duplicated synthesis or re-export was needed to score existing PCM.

The CPU adapter uses external FP32 tensor data, a read-only local graph, the same voice style, vocabulary, G2P and speed, without Torch or Transformers imports. Selection is explicit before synthesis. Runtime, graph, voice, inputs and processing identity are checked against saved manifests. Changes create a distinct synthesis key. A stale partial cannot be spliced into a new input. CPU ONNX is opt-in; a blocked configuration requires an explicit backend choice before a new job. No mid-scene switch, precision reduction or weakened guards.

On five paired WAVs the largest duration delta was 40 ms, minimum 20 ms envelope correlation 0.864 and the ORT level was about 1.8 dB higher against the six-thread control. The score counted 10 near-full-scale samples on one ORT scene versus 1 in the Torch-6 control. The same local Whisper tiny Vietnamese decoder gave mean token sequence similarity 0.858 (Torch-1) and 0.838 (ORT-1) over five scenes, with unstable recognition of numbers and code switching on both. This is a diagnostic, not WER or a human preference test. No parity decision purely from waveform similarity.

## C. Admission, identity and recovery

Windows native coverage guard remains 256 MiB available physical and 512 MiB system commit reserve, including synthesis and graph export. All render/browser restrictions are unchanged. All batch synthesis requires a consecutive native probe series. Torch still uses 896/736 MiB (cold/warm), the opt-in FP32 ORT profile uses 800/768. The proposed 640/512 cannot be justified by the observed warm loss of more than 467 MiB. The compact ORT model uses mapped file pages. Low private memory alone cannot justify safe admission. The conservative WARM margin can defer later items after a successful inference.

- The scheduler stores a bounded admission wait and backoff (60, 120, 300, 300, 600, 600 seconds), session, URL, selection and input hash. Workers never sleep through the backoff while holding the TTS model. There is no unbounded background restart. Time on a Windows wall clock includes gaps in trace sampling. No measurements are imputed for these gaps.
- An explicit saved-session request can prove a partial interrupted scene once. Previous failure, owned PID exit, current normalized items, checkpoint reference, chunk count, per-file hashes and reusable narration must agree. Preserve the original stop and retries. A model or input change cannot reuse an incompatible unfinished chunk. This is separate from the final admission check for an untouched next scene.
- When speech overrides become durable between the original wait and model admission, keep the old wait fingerprint and verify a reverse projection that removes only deterministic occurrence-level overrides. Reject any change to the text, voice, speed, selection or source identity. Bind later probes to the current fingerprint. A saved partial at the earlier identity block must additionally prove owned-worker exit, a warm denial before inference and existing generated WAVs.
- In a charged retry with verified new WAV progress, the next scene can have a warm pre-inference denial followed by cold memory refusals. A scoped operator request after the persisted deadline may request **one** final admission check for this exact session. Require the same job, unavailable target, intact WAVs, confirmed worker exit, unchanged selection and budget. Persist the consumed marker before the regular scheduler admission and retain probes and retries. Replayed, changed, cancelled, inference-started, emergency-stop or pre-deadline requests do not qualify. Restart while RETRYING blocks the row for verification.
- For isolated recoveries on Windows, the launcher optionally releases only its own idle working set once after the scoped ONNX backend handshake. This action does not change the emergency monitor, OS policy or another process. Raw traces include the owner and its descendants as sampled by PID/creation time. Tree working sets double count shared pages. The estimated non-tree component includes Windows, other applications and caches, and is not kernel-only memory. Peaks are sampled at approximately two seconds and cannot be added independently.

### Local verification without a network connection

Run from the backend package, serially. Prerequisites are the approved local runtime, pre-existing source weights/config, voice and the same offline pip packages, including a CPU build of ONNX Runtime for the experimental profile. Use a separate export directory with ample headroom only when no compatible verified export exists. Set `STUDIO_TTS_CONFIG` to the existing worker's JSON input (python, source, model, config, voiceDir, device), and use `backend=onnx`, `onnxDir`, `threads=1`, `chunkLimit=145` for this profile. The launcher's local JSON accepts `STUDIO_KOKORO_BACKEND`, `STUDIO_KOKORO_ONNX_DIR`, `STUDIO_KOKORO_THREADS`, `STUDIO_KOKORO_CHUNK_LIMIT` as strings alongside the existing fields. Keep the exported style and graph together. Never point the PyTorch worker at a partial ONNX manifest.

```powershell
npm.cmd run build
node scripts/rc-speech.cjs --architecture
node scripts/architecture-challenge.cjs
python -B scripts/kokoro_onnx_test.py
python -B scripts/kokoro_chunks_test.py
# Only on a separate lab with no compatible export:
# python -B scripts/kokoro-export.py $newExportDirectory $voice
# python -B scripts/kokoro-bench.py $newProfileDirectory $voice
# Existing samples only:
python -B scripts/kokoro-score.py $lab p1 p1c145
# Read-only verification on a stopped copy:
node scripts/kokoro-acceptance.cjs $lab $isolatedRoot $pilot $priorE2e $previousRc
```

Use `KOKORO_VERIFY_INDEX` to restrict expensive decoding to a new result (indices 12, 20, 15). Telemetry prefix can be selected with `KOKORO_TRACE_PREFIX`. Keep the joint denominator in cohort reporting. The locked file uses only local source/session identities. Avoid simultaneous trace replay, QA decoding, Jest, Nest build, ASR, export or browser activity during model execution on this hardware.

### Recorded listening limits

The d12 opening in the files begins with “Học Logistics”, the final reply starts with contextual “anh nghĩ”. The third d20 narration starts at **27.133 s** (frame 1,628). Preserve the number and tense in the final d20 reading. Grade notation, casual Vietnamese, and foreign terms still require listener review. An unresolved historical risk is reading the initials CS as English letters without knowing the intended local referent. The tiny ASR transcript produced numeric substitutions even where the exact worker text was correct. Two separate brand-new full-length files share over two minutes of finished output.

For reproducibility the private QA records remain outside the source tree. The earlier report for an interrupted d20 session is retained. Use the final successful one for MP4 ownership, and use the prior failures to count attempts. The first measured d20 probe-only run saw two very long telemetry gaps and repeated denial. A later manual re-entry was allowed only for a matching pre-inference interrupted scene after saved, measured progress. This is a degraded supervised pilot, not zero-touch throughput.

## D. Locked recovery outcome

**2/3** technical DRAFTs, **0/3** human approvals recorded, **0/3** newly discovered in this acceptance (saved sources by design). d12 and d20 have distinct root IDs and job IDs and no prior render in the scanned archives. The inventory search covers the archived pilot, initial isolated E2E, prior release copy and backend-local inventory. It cannot prove that no other machine ever rendered a source. The two true DRAFTs used the official scheduler, measured Kokoro WAV and renderer. No discovery, additional inference request or publication took place. Neither job is a continuously running, intervention-free three-video acceptance. Do not extrapolate videos/hour from the two successful windows.

|Draft|Work preserved and transitions|Outcome|
|---|---|---|
|d12|Earlier guard stops preserved. Reverified WAV 8.778 s and 25.177 s, resumed the third manifest at 2/5 and generated only 3 missing chunks plus 5 on the last scene. The first two per-asset synthesis times are historical. Admission waited through three denials.|4/4 WAV, 4,160 frames, 69.333333 s. Render metrics 203.431 s, final two generation jobs 41.731 + 36.993 s. Isolated scheduler trace 1,209 s including polling and waiting.|
|d20|Historical pre-context failure hash differs from the new occurrence projection. Retained the first measured 11.475 s WAV, proved the rejected historical spelling and generated a separate 14.422 s WAV. No mixing of incompatible partials. The next item was denied at 730.78 MiB, before inference. The original wait digest could not recognize the persisted corrected override. Proof against the original hash, owned cleanup and verified new WAVs restored the wait. Six admission checks ended in a real denial at 380.01 MiB minimum. Two long sampling gaps (1,321 and 1,805 s) and one of 124 s preclude inferring continuous workload from that interval. After the deadline, with 1,565–1,604 MiB observed before launch, an explicit final check passed through the scheduler. Both saved WAVs remained in use, and the last two scenes generated in 77.933 and 40.080 s.|4/4 WAV, 4,084 frames, 68.066667 s. Render metrics 235.748 s. Last scheduler trace 481 s. Earlier attempts are charged and included; one failed launcher handshake after a long telemetry gap, one credential module startup error and an earlier projection mismatch started no new inference.|
|d15|Descriptor, session and order remained frozen. One saved 16.815 s WAV, guard-stopped next scene. The production verifier identified the owned checkpoint with 1/3 complete, matching input, engine, graph, weights, voice, model, runtime and committed PCM. The historical dispatch day already has 3 completed new-video reservations at a target of 3 after d12; the original batch is closed. The official start returned HTTP 409. No further dispatch or reset.|0 MP4. Preserve the checkpoint until a legitimate budgeted continuation is possible. Do not touch the ledger or move these charges to another day.|

The startup failures above are part of the operational record. The PowerShell change now protects the scoped credential before creating a child. Backend timeouts during polling were recoverable. The completed jobs each have one matching target-scoped inventory entry. Final launcher states, backend shutdown, policies and unchanged inference ledger are recorded in the lab. AI request delta 0; incremental inference cost USD 0. Historical charges and reservations remain.

### Paired lifecycle measurements

|Trace|Available at launch / minimum, MiB|Tree peak working / private, MiB|Python / Node / launcher / ffmpeg peak RSS, MiB|Approx. other resident range, MiB|
|---|---:|---:|---:|---:|
|d12 scoped|1,116 / 324|1,133 / 1,239|624 / 515 / 186 / 394|5,455–6,637|
|d20 first warm deferral|852 / 290|947 / 740|649 / 403 / 238 / 0|5,491–6,714|
|d20 subsequent cold deferrals|see raw trace / 341|479 / 563|30 / 413 / 186 / 0|5,485–6,719|
|d20 final scoped|1,472 / 452|1,178 / 1,236|646 / 522 / 331 / 424|5,499–6,252|

Windows physical RAM was the observed constraint, not exhaustion of commit. Minimum sampled commit reserve was 15,173 MiB across the above traces. For d12 the tree fell from 948 MiB at peak TTS to approximately 305 MiB three samples after the Python worker departed; available RAM rose from 629 to 1,103 MiB at those two samples. The launcher alone reached 186 MiB. The first post-probe TTS sample in the successful d12 run used only 44 MiB in that launcher. The earlier scheduler startup control reached 472 MiB before loading the voice (219 launcher and 226 Node). A stand-alone voice process does not model that expense. ONNX avoids loading the two large Python frameworks into the opt-in worker. It still maps ~310 MiB of weights, and the OS can reclaim these pages. Node and FFmpeg create separate peaks after synthesis. The tree-private sum never establishes physical headroom on its own. The system-wide sample plus owned-worker monitoring is essential. Two DRAFTs released the process tree; this size does not measure steady-state leak rate across three successful videos.

### Output identifiers and incident detail

The inventory joins, locked tuple and absolute private path are in the local QA JSON. Files reside under the isolated root at `renders/<session>/<job>/video.mp4`. Neither the session nor the SHA is a substitute for the job/version match.

|Key|Session link|Job|MP4 SHA-256|
|---|---|---|---|
|d12|4cfea4d4-a965-4426-ad09-4946ced52b3c|ea1d6694-6753-4931-a46e-b3ad73559fa4|`1b3f886d14ceb8dcf5b334067d4f40df956a04c0696d1418518ae96c52255066`|
|d20|702b84b0-26a5-4ba3-8c9a-1964d174c27e|620473b5-44f5-4cd6-aa58-ec0ac38bd105|`6f79c8a56ec6fe764d86420d893ff03bc413e71847dea51a21fcd5f4404fa3e4`|

The checked frozen session digests match the pre-execution archive. All 13 selected item triples (source URL, byte-preserved original, display) match across the three frozen versus post-run sessions. Recomputed SHA-256 of each of the eight narration files matched the sample table. d20 processed both representations of the corrected shorthand without ever using the incompatible legacy 1/5 chunk. Its first WAV is a previous, fully measured Torch narration; whole-asset reuse is not runtime backend fallback. Preserved synthesis time on this asset was 56.607 seconds. The new measured generation wall time over its three other assets was 49.554 + 77.933 + 40.080 seconds. d12's two scoped scenes and d20's warm-denied session all reused progress through the official scheduler. Both final isolated reports recorded 0 new paid AI calls and backend exit. The inference ledger was byte-identical to the original. During the run the main root stayed disabled; the isolated policy is now disabled too.

The memory stop originates in the native resource monitor, not a failed tensor allocation. Warm denials are a separate stage. The old d12 first-scene admission sampled 344 MiB before the actual guard stop and later the partial third-scene attempt had 723 MiB at admission. d15 had 674 MiB on the warm admission before stopping. d20 had 678 MiB before its historical guard stop. In the successful run d12 the minimum 2-second tree probe during TTS was 629 MiB, whereas 250-ms worker telemetry saw as little as 397 MiB. d20's final transfer used a minimum of 402.86 MiB on native per-asset diagnostics. The 256 MiB and 512 MiB emergency stops were never bypassed. Prior guard stops and deferred work are counted.

On this host an admission can be refused even with substantial commit headroom. The runtime now uses sustained headroom specific to the backend and stage. Starting near the measured render minimum without an admission window would not be safe. No inference about unrelated Windows applications being at fault is warranted. A live trial with three admissible reservations, more sustained spare RAM and a listener remains necessary.

### Verification scope

Nest build succeeded. Fifteen targeted Jest suites contain **368 distinct passing tests**, counted by the last result per file after fixes, not by adding repeated invocations. The resource cleanup and orchestration pair accounts for 84. Python covered four offline chunk cases and one ONNX identity matrix (source, model, external weights, settings, style). PowerShell 5.1 parsed the real launcher and tested target scoping against four inventory artifacts. Offline challenge labels remain agent-assessed. No live Threads, network model download, export rerun or new provider bill was needed. Private technical logs include nest5.log, voice and speech regression JSON, CLI scope log, and read-only timeout identity check of d15.

## E. Technical output and listening sheet

Both DRAFTs were decoded end-to-end using ffmpeg with errors fatal and independently probed; the inventory hash matched the video and the timeline props referenced the selected session. Exact mode is `SPARSE_STATIC`. 1080x1920 H.264, 60/1, stereo AAC 48 kHz. Do not use the system audio mix to assess word pronunciation. Inspect the private `listen-d12` and `listen-d20` directories. Each contains a local JSON timetable, per-asset hashes, unchanged authored copy, narration transport, measured length, native pronunciation traces where available and short dry narration excerpts. The offset in each name is relative to the rendered stream. These are private assessment copies only. No reference recording, background music, voice pack, WAV or source conversation is committed.

- d12: 00:00.200 Logistics/bốn năm, 00:09.500 intern/không lương, 00:35.200 em/công ty/fresher, 00:53.167 anh/một phần. Technical terms, casual register and the letter sequence “CS” require a Vietnamese listener. The anonymous draft advisory on c is retained. ASR tiny reconstructed the subject of the exchange but transcribed foreign loanwords unreliably. The speaker-input trace contained the full contextual vowels, not the one-letter pronouns.
- d20: 00:00.200 opening, 00:12.200 “hai mươi lăm tuổi” and “cùng chồng”, 00:27.133 “anh lướt tới threads”, 00:50.667 “hai mươi mốt tuổi ... chín trăm nghìn”. Tiny produced unstable Vietnamese numbers and English terms. Check those numeric readings against the original visually before editorial acceptance. The frozen first measured voice predates word-level telemetry. It was never regenerated to make the metrics look better.

All 8 narration WAVs had the expected 24 kHz mono 16-bit structure, duration and hash-bound current TTS input. All selected visible and original texts matched their frozen sessions. In the MP4 the worst voice-to-decoded-track local correlation was 0.9980 at a measured scene offset of at most 0.375 ms on d12 and 0.9981 within 0.375 ms on d20. A smaller offset than a frame here means signal lag relative to the scheduled narration sample. This is not word-level intelligibility. For 7/8 measured scenes with worker diagnostics the 310 + 259 recognized word tokens had phonemes, positive frame counts and a non-silent expected region. These are estimates derived from phoneme duration output. Punctuation cursor heuristics, style and English loans remain a risk. There is no externally aligned reference, the original d20 asset has no per-word measurements, and human semantic quality is **NOT VERIFIED**.

## F. Recommendation and handoff

Use `KOKORO_VERIFY_INDEX=20` with the last trace to reproduce only d20, and retain d12's existing checks without rendering it again. The day gate is part of the test. Do not retry d15 on the exhausted historical reservation. Do not manually edit wait hashes, unblock cleanup, change retry counters or launch a second backend. A valid new attempt needs an authorized dispatch with remaining quota and compatible verified narration. Monitor actual Windows commit reserve and demand sustained cold and warm headroom. The machine-specific resource advantage justifies continuing the opt-in profile on isolated DRAFTs only. There is a measurable warm performance trade-off. No blanket backend switch, rollout, unattended three-job PASS, automatic acceptance or publishing is justified.

For independent sign-off, verify the evaluation scope and missing approval, listen to the referenced scenes with the unchanged display copy (especially the single-letter readings, B+ case, English names and money), and verify job ownership against the inventory of the stopped local root. Check d15's blocked stage and the unchanged daily ledger. Inspect the matching session, job, input hash, 20 ms acoustic envelopes, scene starts, and source IDs; keep prior output versions as the comparison set. Retain the ONNX graph, identity and local style array unmodified in the private lab. Worker scripts use byte digests, so a different checkout newline policy or package version can legitimately invalidate an unfinished manifest. Do not regenerate a valid completed audio asset just to obtain diagnostics.
