# Local Production Automation V1

Use the official Tiktok_Automation_main workspace and an isolated STUDIO_DATA_ROOT
for a pilot. Start Nest with normal local binding and no other backend owning
that data root. The automation service claims a local OS lock per resolved store.
On Windows it is a named pipe. It is released by the OS on process exit.

## Startup and authorization

The scheduler is dormant unless STUDIO_AUTOMATION_ENABLED=1 and a dedicated
STUDIO_AUTOMATION_TOKEN of at least 32 characters is supplied. Store the token
in local configuration outside Git. The persisted policy defaults to DISABLED.
Operator-only mode denies the separate administration API.

Live production also requires the existing STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED,
STUDIO_DATA_QUALITY_LIVE_ENABLED and STUDIO_DATA04_LIVE_ENABLED flags and the
existing inference, browser and Kokoro configuration. The startup check performs
local preflight, with discovery and model requests admitted through the existing
runtime guards. For a pilot enable the automation flags only in the intended
isolated runtime. Nest startup never loads the legacy Discord, Hunter, Watcher or
publishing modules.

From `1_nest_backend` in the official workspace, run `npm run build` and then
`npm run start:prod` with the local runtime settings above. Supply the bearer
token to the administering client separately. Read `/status` for the current
revision and call `/start` once the selected strategy's source access is configured.
Use `/stop` to drain before shutting down the backend.

## Daily operation on Windows

Use a data root with an existing policy and publishing disabled.
The commands below are for a future run after authorized sources are
available and the operator has confirmed the required permissions. The browser
remains the default discovery provider. Ongoing production fills the configured
inventory by default. Legacy policies without an explicit production mode
use this default for ongoing production. Bounded pilots retain their daily
target. Setting a daily target explicitly selects `DAILY_TARGET`; selecting
`INVENTORY` keeps the saved number available for a later switch.

### Content-first discovery

Ongoing automation defaults to `CONTENT_FIRST`. Existing topics and keyword
pools remain available in `TOPIC_FIRST`; historical bounded pilots keep their
topic-first behavior. Start with an empty topics list if desired. The scheduler
selects feeds and candidates, using observed engagement, conversation depth,
previous production yield and existing source history. Archived and rejected
video roots remain excluded from new discovery. Once collected, a conversation
gets a label from its source topic, lexical evidence or a source-text excerpt.
That label is descriptive. Editorial quality, verified parent evidence and
duration still determine eligibility.

Configure these fields locally in the backend environment before starting Daily:

- `STUDIO_CONTENT_FIRST_AUTHORIZED_FEEDS` is a comma-separated list of up to
  ten exact HTTPS Threads home/profile feeds. Example syntax, only if covered
  by authorization, is `https://www.threads.com/@approved_profile`.
- `STUDIO_THREADS_COLLECTION_AUTHORIZATION` references verified permission
  for automated discovery and collection through the configured method and
  feeds.
- `STUDIO_THREADS_CONTENT_USE_AUTHORIZATION` references verified rights to use
  the root posts, replies and required media in DRAFT videos. A profile grant
  that does not cover replies from other authors is insufficient for that use.

The three settings declare the scope of existing permission. They do not grant
permission, establish individual rights or unlock Threads. The authorized feed
is pinned to each run. The public browser uses its existing restrictions and
ownership checks. A feed that returns a confirmed access restriction stops
being retried by the scheduler. Other explicitly authorized feeds can still
be selected. Read `sourceAccess.authorizedFeeds` in status to check the
configured feed scope. With no authorized feed, content-first discovery is
blocked. No topic or keyword list is a substitute for authorized source access.

Use `Configure -DiscoveryStrategy TOPIC_FIRST` to opt into the topic policy.
The API equivalent is `PATCH /policy` with `policy.discoveryStrategy`, the
current revision and a unique request ID. Use `CONTENT_FIRST` to switch back.
A running batch retains its saved source strategy.

#### Short discovery searches

If the existing browser search method is expressly authorized, set
`STUDIO_CONTENT_FIRST_AUTHORIZED_SEARCH=1` alongside the same collection and
reuse authorization references. Only enable it if the authorization covers
the search results and conversations the runtime may use. The scheduler chooses
from short Vietnamese queries across several subjects, retains its existing
budgets and persisted cooldowns, and uses BALANCED selection before deep
collection. Search terms guide acquisition. The collected root and replies
determine editorial relevance to each other. Each verified collection is saved
in the discovery run and imported into the product checkpoint before the next
root is enriched.

The authored acceptance runner uses an isolated temporary data root and builds
new DRAFTs from synthetic conversations written for this project. The original
source records remain marked synthetic. The browser discovery flags and TikTok
LIVE are disabled. From `1_nest_backend`, run `npm run build` and then
`node scripts/authored-production-acceptance.cjs --check-inputs` to check
fixture identities and approximate duration feasibility. With no other
production worker running, `node scripts/authored-production-acceptance.cjs`
runs the real scheduler with the configured AI provider, Kokoro and 720P
renderer. It uses at most twelve requests under the existing provider
limits, prints its isolated data root and writes `acceptance-report.json`.
This verifies production from authored data. LIVE Threads access has its
own authorization requirements.

#### Authorized source options

The shortest configuration-only path is an existing public profile feed with
express permission for automated collection through the browser and documented
rights for the root, replies and media used in a video. Configure the feed once.
The existing launcher then needs no keyword list or manual collection.

For an API integration, prefer an owned or partner-managed Vietnamese Threads
account. With the account owner's OAuth consent and the applicable Meta app
access, enumerate that account's posts via `/me/threads` and read its conversations
using `threads_read_replies`. Use `root_post` and `replied_to` for source evidence.
Connect this read-only source to `QualityProvider.discoverFeed/enrich` using the
existing Threads API transport. The repository's current API client supports
keyword discovery. It lacks those two read routes. Verify app/OAuth access and
rights for the actual posts, replies and media before adding the adapter or
starting production. No paid search intermediary is required for this option.
[Post retrieval](https://developers.facebook.com/documentation/threads/retrieve-and-discover-posts/retrieve-posts)
and [reply permissions](https://developers.facebook.com/documentation/threads/retrieve-and-manage-replies)
describe the supported access.

The documented Trending Topics API requires Advanced Access for posts,
currently lists the US and Japan, and restricts transferring or modifying the
retrieved trend data. Public profile discovery and keyword search do not grant
arbitrary third-party reply access. An API token does not grant video reuse
rights. [Trending Topics API](https://developers.facebook.com/documentation/threads/trending-topics)
and [reply permissions](https://developers.facebook.com/documentation/threads/retrieve-and-manage-replies)
describe those boundaries.

#### Stop behavior

`Stop -BatchPilot -DataRoot $root` reads the saved listener port unless one is
explicitly supplied. It waits for drain, releases owned idle workers, and
verifies process exit. `DRAIN_PENDING` means the backend is still owned and
requires more time or cleanup verification. `STOP_STATUS_UNAVAILABLE` means
the launcher could not confirm idle state, so it preserves the process.
Run Stop again after status returns. A rejected fresh Start closes only its
verified idle backend. An ambiguous Start result leaves the runtime available
for Status or explicit Stop.


### Topic-first keyword policy

Policies without a keyword pool search each saved topic verbatim. To approve
new search terms for an existing topic, provide a UTF-8 JSON array of
`{"topic":"kinh nghiệm đi làm","query":"đi làm","enabled":true}` objects
to `Configure -KeywordPoolFile`. The file replaces the explicit pool. Set
`enabled:false` to pause a query, omit it to remove it, or include an empty
array to pause fresh discovery. Keep the full approved editorial topic in
`topic` when using a short search query.

Proposed query groups for operator review

| Group | Queries |
| --- | --- |
| Công sở | đi làm, công sở, đồng nghiệp |
| Tuyển dụng | phỏng vấn, tìm việc, deal lương |
| Sinh viên | thực tập, mới ra trường, sinh viên năm cuối |
| Trải nghiệm | nghỉ việc, sếp, bài học đi làm |

The scheduler uses recorded yield and prioritizes finished, editorially
accepted and duration-feasible work. Up to one in four eligible discovery
opportunities favors the least explored query. A saturated query is
deprioritized while another eligible query is available. `GET /report`
includes per-topic and per-query counts, failure categories and elapsed
batch time. Legacy records may lack duplicate observations, and the report
includes the number of searches with duplicate telemetry.

The existing `Configure` action accepts `-UnlimitedDiscovery` and
`-UnlimitedCandidates` independently. The equivalent policy values are
`dailyDiscoveryLimit:null` and `dailyAttemptLimit:null`. Unlimited mode
paces fresh discovery by at least one minute after the last settled search
batch and retains per-query cooldown, the per-batch limit, the inventory
target and all AI and resource admission checks.

`Configure -PronunciationReviewTtlHours 72` controls new pronunciation
reviews and provides a legacy fallback where a review has no saved expiry.
Legacy expiry is measured from the original creation time. Expired
review history remains available and the same unchanged obligation stays
expired. Finished-video review states retain their existing rules.

Build once in the official workspace after a code update. Then run this in
terminal A from the repository root.

```powershell
$root = 'D:\TikTokAutomationData\production\pilot-20261206'
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Start -BatchPilot -Daily -ConfirmAuthorizedSources -DataRoot $root
```

In terminal B, use the same Windows user, computer, data root and port as
terminal A. The launcher reads the credential from its local state and
decrypts it using Windows DPAPI. No bearer token on the command line or
environment variable shared between terminals is needed. Use the same
`-Port` in both terminals if you override the default.

```powershell
$root = 'D:\TikTokAutomationData\production\pilot-20261206'
$launcher = '.\1_nest_backend\scripts\production-acceptance.ps1'
powershell.exe -NoProfile -File $launcher -Action Status -BatchPilot -DataRoot $root
powershell.exe -NoProfile -File $launcher -Action Inventory -BatchPilot -DataRoot $root
powershell.exe -NoProfile -File $launcher -Action Configure -BatchPilot -DataRoot $root -ProductionMode INVENTORY -InventoryCapacity 12 -AttemptBudget 25 -DiscoveryBudget 8
powershell.exe -NoProfile -File $launcher -Action Configure -BatchPilot -DataRoot $root -ProductionMode DAILY_TARGET -VideoTarget 5
powershell.exe -NoProfile -File $launcher -Action Produce -BatchPilot -DataRoot $root -AdditionalVideos 2
powershell.exe -NoProfile -File $launcher -Action Approve -BatchPilot -DataRoot $root -VideoId $id -Version $version
# After the approved version has been exported by the operator:
powershell.exe -NoProfile -File $launcher -Action Archive -BatchPilot -DataRoot $root -VideoId $id -Version $version
powershell.exe -NoProfile -File $launcher -Action Stop -BatchPilot -DataRoot $root
```

`Configure` applies settings to subsequent reservations. An admitted batch
keeps its reservation. `Produce` adds to the selected target, using current
inventory occupancy or today's completions as the floor when they exceed the
saved target. In inventory mode it increases capacity. In daily-target mode
inventory capacity remains a separate limit. Both commands work against the
owned running backend. The scheduler uses the new settings on its next tick
within the configured schedule. Previously charged usage, provider quotas,
spend limits, source restrictions and resource policy continue to apply.

The HTTP equivalent is `PATCH /policy` with the current `revision`, a unique
`requestId` and a `policy` object. Writable production fields include
`productionMode`, `maxPendingVideos`, `dailyVideoLimit`, `dailyAttemptLimit`
and `dailyDiscoveryLimit`. For example
`{"requestId":"produce-more-1","revision":4,"policy":{},"additionalVideos":2}`
extends the active target on an enabled ongoing runtime.

Set `$id` and `$version` from the inventory output. Archive is an
explicit record that the current approved version has been exported. It
releases an inventory slot, keeps the review approval, and preserves the
artifact, previous versions and source history. It performs no publishing
action. The HTTP equivalent is `POST /videos/:id/archive` with
`{"requestId":"export-completed","version":1}` under the existing local
bearer API. Stop asks the owned backend to drain and terminal A waits for
active work to finish before stopping that backend.

Provider caps are enforced against the persistent inference ledger. AUTO
pins each request to its reserved Vietnam production day, including
overnight windows. A linked debit is retained after interruption, and an
operation with an uncertain or completed submission cannot automatically
send the same request again. Compatible stored assessments remain usable.
Provider-reported or configured-rate cost is charged once per request.
Unknown cost for a potentially billable request blocks more spend in that
day. A provider-confirmed admission rejection still consumes a request
and its reserved output tokens. The next eligible day has a separate
allocation; old entries and candidate checkpoints stay on disk.

Verification used 81 targeted Jest cases and a successful Nest build.
Inventory, approval, archive and stop also passed from separate Windows
PowerShell processes against an isolated authenticated loopback fixture.
Production stayed disabled during verification.

## Local HTTP administration

Send Authorization: Bearer <automation-admin-token> to /api/studio/automation.

- GET /status and GET /policy show revision, mode, day key, counters and blockers.
- PATCH /policy accepts {"requestId":"pilot-policy","revision":0,"policy":{"topics":["công việc"],"dailyVideoLimit":1}}.
- POST /start and /stop accept {"requestId":"unique-action","revision":1}. Use the current policy revision. Stop drains running work.
- GET /videos, /videos/:id, /reviews and /report expose references and daily usage.
- POST /videos/:id/approve or /reject accepts {"requestId":"review-action","version":1}.
- POST /videos/:id/revise accepts {"requestId":"remove-reply","version":1,"sourceId":"verified-reply-id"} and reserves a rerender. Read /report for its checkpoint.
- POST /reviews/:id/resolve accepts requestId, revision and decision. SELECT takes numbers from the immutable snapshot. PRONUNCIATION takes readings with term and reading. Review-before-render supports APPROVE or REJECT.
- GET /videos/:id/versions/:version/artifact streams the saved manifest's MP4 after validating its probe and SHA-256.

For a bounded pilot outside the configured window, set
`"schedule":{"enabled":false,"start":"23:00","end":"07:00"}` while
the policy is DISABLED. `/report` contains the day ledger plus the autonomous
batch records with timestamps, candidate checkpoints and render metrics when
available. Compare numeric model usage against `ai-inference-ledger.jsonl` in
the same data root. Pricing is available only for ledger rows with provider
cost evidence.

The overnight quota follows the local date on which the window opens in
Asia/Ho_Chi_Minh. Quota is consumed by validated videos, failed candidate attempts
and reserved rerenders. AI attempts are debited before transport and linked by
inference ledger ID. A process crash between debit and send conservatively
retains the debit. Files are atomically replaced individually. A durable
reservation precedes dispatch and the scheduler reconciles deterministic job IDs
on restart. There is no multi-file transaction.

The native discovery run still owns discovery and enrichment checkpoints.
The Product Pipeline owns each downstream candidate record and uses the same
source, narration and MP4 checks as the Operator Harness. Automated renders
require SPARSE_STATIC and the saved preset. A rejected or unsupported render
remains an exception, including edits whose duration falls outside 60–90 seconds.
The previous video version is still accessible.

V1 exposes administration through the local API and Discord adapter. The Studio
visual layout is unchanged. Discovery reports its existing aggregate timings;
individual browser stages remain in the discovery run rather than being
reconstructed by the scheduler.

## V1.1 recovery

Browser measurement faults appear under `infrastructure` in `/status` and
`/report`. The diagnostic reference identifies the existing discovery run and
its browser audits. The scheduler requires verified browser cleanup, waits
60 seconds and admits one retry only after the native health probe reads four
consecutive valid samples. Uncertain cleanup, a failed probe or a repeat
incident blocks further dispatch and queues an operator notification. This
recovery has its own counter. Existing daily ledger entries remain intact.

The scheduler gives eligible budget-blocked assessments priority. It uses
the exact saved collection, verifies its integrity and public provenance, and
requires a capture at most 24 hours old for the pilot. A recovery dispatch
references the old batch and adds a new reservation. Earlier provider debits
still apply to the original production day. A checkpoint from V1.1 reuses only
an exact candidate result. V1 history preserves its charges, but does not
contain reusable per-candidate assessments.

When an assessment cannot finish, look for `AI_BUDGET_EXHAUSTED` and the
remaining source IDs in the candidate checkpoint. Individual responses still
use one candidate per provider call with strict source coverage. Configure a
remaining budget through the official policy API. A provider hard cap still
applies independently of the automation daily cap.

## V1.2 editorial cascade

Hard validation and the existing source-quality pass run before provider
admission. AUTO checks exact compatible caches, uses corroborated lexical
evidence where the root policy permits, and gives uncertain topics a bounded
semantic assessment tied to exact source quotes. Positive reply heuristics
remain in shadow mode. The planner escalates replies that occur in competitive
duration-feasible subsets. The evaluator keeps single-reply schema coverage
for its declared scope and leaves other sources explicitly deferred.

The optimizer checks at most eight verified replies and keeps selected
parent context. An estimated 60–90-second plan still requires measured audio
and timeline validation. AUTO may make one correction using already validated
replies, with at most one new narration item, then measures the timeline before
render.

`/report` includes candidate routes, deferred IDs, ledger-backed usage, and
immutable editorial feedback. Feedback applies to the exact source and video
version. Technical failures and unselected replies produce no editorial
feedback events. Exact-compatible saved V1.1 work can recover within its
existing quota without another candidate debit or provider request.

## V1.2.1 Kokoro checkpoint and admission

The Windows runtime samples physical memory and system commit five times over
two seconds before starting Kokoro. Cold admission on this host requires
1,024 MiB physical headroom and 1,792 MiB commit reserve throughout. The
physical threshold includes the previous 713 MiB observed peak worker RSS and
the 256 MiB emergency floor. The commit requirement includes the previous
1,036 MiB observed private usage and the 512 MiB reserve. A retained warm
worker uses a separate 512 MiB physical and 1,024 MiB commit threshold.
Emergency stops remain at 256 MiB physical and 512 MiB commit. These admission
values are local safety margins, not a guarantee against later memory pressure.

Chunks and their manifests live under the session audio root in
`chunks/<synthesisKey>`. Reuse requires the exact ordered input,
model/config/voice fingerprints, processing and runtime versions, and verified
PCM samples and SHA-256. A WAV promoted before its manifest commit is
regenerated. The complete sequence is streamed in order as the same PCM
frames that the former FFmpeg concat produced. The existing FFmpeg speed
processing remains in use, and Studio registers audio only after format,
duration and non-silence validation.

A guard stop parks the exact source, draft and narration input in the original
automation batch. The scheduler checks cleanup, waits 60 seconds and allows
up to three admission probes. A successful probe admits one bounded retry of
the same batch. After three admission denials with no inference retry consumed,
an authorized `POST /start` may include `"retryTtsAdmission":true` once the
host has more headroom. Retry exhaustion and unverified cleanup stay blocked.
The batch report exposes `ttsWait` and admission samples. This workflow leaves
the original candidate reservation and AI ledger in place.

## Standalone V1.2.1 saved-pilot acceptance

Close Codex, Antigravity, the IDE and other applications you do not need.
Open a regular Windows PowerShell window from the Start menu and run the
following from the official repository root. The launcher uses the existing
build and the ignored `1_nest_backend/.studio-data/runtime.local.json`.

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Start
```

Keep that standalone window open until its report appears. For status or to
drain and stop, run either command below from a second PowerShell window under
the same Windows user. The launcher exits after the backend drains.

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Status
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Stop
```

The default checkpoint is `%TEMP%\production-auto-v121-saved-FAEjyj`. The
launcher checks the exact batch, session and source, measures headroom after
startup, and reads the current revision from the API before requesting the
saved retry. To hold ordinary discovery, it temporarily caps pending reviews
at one while an existing review remains open. The prior cap is restored after
drain. Leave the existing reviews unchanged during acceptance. The supervisor
requests drain as soon as the saved retry is admitted. The attempt and AI
quotas stay in place. Use `-Action Check` to verify startup and headroom with
production disabled.

Each launch writes `backend.stdout.log`, `backend.stderr.log` and
`report.json` under `standalone-acceptance\run-*` in the data root. The most
recent production run is also recorded at
`standalone-acceptance\latest-report.json`. A validated video is written to
`renders\<session-id>\<render-job-id>\video.mp4`. The report records the
artifact only after checking the machine validation, inventory, render strategy
and SHA-256. A blocked run keeps its checkpoint for another explicit admission
request when headroom improves.

## V1.2.2 standalone timeout recovery

For the saved timeout in the standalone pilot, use the same launcher and the
explicit timeout switch after closing development applications.

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Start -RetryTimeout
```

The launcher sends the exact batch, session, failed item and failure timestamp
under `retryTtsTimeout` with the current policy revision. One authorization is
allowed for that timeout. The prior resource retry, reservation and inference
history remain intact. The runtime checks previous worker exit and checkpoint
identity before admitting another worker. The unchanged Kokoro worker checks
the ordered chunk plan again and regenerates only missing or invalid chunks.

Automatic production audio uses a 240-second synthesis ceiling and a
300-second total scene ceiling, reduced by a shorter enclosing job deadline.
The local probe limits are unchanged. Voice diagnostics include the deadline
policy and observed model-load, synthesis and assembly timing.
`latest-report.json` records the underlying error when no MP4 is produced.

### Continue after the saved warm-admission denial (V1.2.3)

Run after closing development applications:

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Start -ContinueAdmission
```

This continuation targets the saved batch and its last failed scene. It uses
the existing reservation, assessment and two verified WAVs. The scheduler
accepts only that batch in this runtime, with live collection and AI disabled,
and disables AUTO when the recovery settles successfully. Mandatory blockers
are recorded before the launcher drains and shuts down.

Automatic production treats the 1024 MiB cold and 512 MiB warm physical targets
as `LOW_MEMORY_WARNING`. Sustained valid measurements, the 256 MiB physical
floor, and the existing 1792/1024 MiB cold/warm commit admission requirements
still apply. The active emergency guards and 240/300-second deadlines still
apply. A denial before inference does not consume an inference retry. The
report records admission, reused audio, synthesis metrics and artifact checks.

## Standalone LIVE batch pilot

From the repository root in Windows PowerShell, after closing development tools:

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Start -BatchPilot -DataRoot "$env:TEMP\production-auto-v123-live-pilot-utf8"
```

The default is the Vietnamese topic `kinh nghiệm đi làm`, 3 successful draft
videos, 15 candidate attempts and a 120-request scheduler ceiling, with
`1080P60`, `EXCEPTION_ONLY` and immediate production. The configured
Hugging Face request, token and cost budgets still apply. The launcher loads
credentials from the backend's existing local configuration or inherited
environment and records only non-secret provider settings. Discord is off.

Use `-Topics 'topic A,topic B'`, `-VideoTarget`, `-AttemptBudget`,
`-AiRequestBudget` or `-UseSchedule -ScheduleStart 23:00 -ScheduleEnd 07:00`
to configure the pilot. The default launcher cutoff is 180 minutes. Use
`-MaxRunMinutes` to allow more time for a scheduled wait. Each activation
uses a single Vietnam production window; at its end the scheduler drains
active work. Daily usage and prior artifact records survive restart.

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Check -BatchPilot
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Status -BatchPilot
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Stop -BatchPilot
```

`Check` verifies startup, native measurement, and a real UTF-8 PATCH/GET
roundtrip with four Vietnamese topics. It compares the responses, saved
policy and discovery keywords while AUTO stays disabled. Add `-ProbeDiscovery`
to run one public search-only probe. It collects no replies and makes no AI
requests. `Start` verifies its configured topics before enabling AUTO.

`Stop` requests a drain. Leave the launcher window open until it writes its
report. The pilot uses `%TEMP%\production-auto-v123-live-pilot-utf8` by default.
Pass the same `-DataRoot` to each operation when using an alternate dedicated
directory. The earlier failed pilot and the accepted video remain in their
existing roots. The source of the accepted video is excluded from discovery.

Discovery has a configurable fresh-dispatch allocation per production window,
independent of candidate attempts, with a default of six. Confirmed empty
results can advance through two relevant query variants. After all variants
are empty, another round can start after 15 minutes if allocation remains.
Transient discovery failures cool down per keyword. Other eligible variants
can continue immediately. Repeated failures on one variant increase its delay
from one minute to a maximum of 30 minutes. The persisted attempts carry that
delay across midnight and restart. Access protection and native browser faults use
their existing guards. The report distinguishes discovery exhaustion,
candidate and AI budget exhaustion, and the video target.

An inference HTTP 429 stops the current AI-dependent batch at its saved
checkpoint. The inference ledger preserves the provider's Retry-After.
Without a provider time, the cooldown starts at one minute, doubles after
each failed probe and caps at 30 minutes. Technical cooldown and daily usage
are independent. The first eligible production request after cooldown is the
single probe. Success clears recovery state. An uncertain submission retains
its invocation identity and its budget debit. If the provider explicitly
reports exhausted quota without a reset time, the dashboard shows the quota
blocker with no scheduled retry. Request, token and spend limits still apply.

Use `-Action RetryAI -BatchPilot -DataRoot $root` in the existing launcher,
or authenticated `POST /retry-ai` under the automation API. The action wakes
the existing scheduler when a probe is due, and returns the saved reason and
retry time when it has to wait. The probe uses eligible production work and
its normal schedule, authorization, resource and budget checks.

Completed captures are checkpointed before Editorial even when a later root
hits the browser resource guard. The original acquisition charge remains in
its production day. Following confirmed browser cleanup, a successful native
health probe, runtime preflight and authorization checks, eligible captures
can continue without a new acquisition. Recovery still requires a fresh,
verified collection, available AI allowance and room in the daily video target
and inventory.

Launcher monitoring retries read-only status calls while the saved PID and
start time identify the owned backend. A slow response or a temporarily
missing loopback listener leaves production active. Use explicit `Stop` to
request a drain. To reject an obsolete pre-render review, use the current
review ID and review revision from Studio or the reviews API:

```powershell
& $launcher -Action RejectReview -BatchPilot -DataRoot $root -ReviewId $reviewId -ReviewRevision $revision -ConfirmReject
```

This keeps the review and original artifact history. Automatic editorial
selection keeps valid reply decisions from a partially malformed response.
Malformed replies remain excluded and keep their inference ledger entries.

Run `node .\1_nest_backend\scripts\production-status.spec.cjs` from the
workspace root for the Windows PowerShell loopback regression. It tests
an 11-second status response, a recoverable HTTP 503 and a missing backend
PID. The fixture sends only status GETs to its own listener.

Find `standalone-acceptance\latest-report.json` in the pilot data root,
with logs and immutable reports in its `run-*` subdirectories. The report
contains discovery, collection and editorial outcomes, open reviews,
provider usage, per-video audio and render telemetry, verified MP4 paths and
SHA-256 hashes, and the final scheduler state. PASS requires three distinct,
machine-validated MP4s from LIVE-discovered roots in that pilot window.

## Phase 1 acceptance protocol

Build the backend and run the read-only replay against recorded data:

```powershell
node .\1_nest_backend\scripts\replay-production-strategy.cjs 'D:\TikTokAutomationData\production\pilot-20261206' '2026-12-16T17:44:14+07:00'
```

The replay measures historical outcomes by exact query, checks local WAV
headers against FFprobe evidence and the saved narration hash, compares
duration errors, and previews expiry without writing reviews. Query filtering
is a retrospective comparison of observed searches. Untried keywords need
LIVE measurement before making claims about yield.

The December 16 replay found 19 distinct candidates with recorded usable
duration evidence across 30 historical reservations. The existing exact
topic accounts for 18 across 16 of those reservations. Four parked drafts
had a verified alternative subset in the replay. The 72-hour expiry would
release all ten open pronunciation reviews while preserving two linked
finished-video reviews.

All 15 measured WAV assets across three sessions were matched to saved
source text. Mean absolute narration error was 1.05 seconds at the preceding
225-token rate and 0.88 seconds at the fitted 209-token rate. Holding out
one session at a time gave 1.17 seconds of mean absolute error. Both rates
had zero false rejections among the two measured drafts in the 60–90-second
range.

For the later LIVE acceptance, obtain approval for a specific source scope,
three or four queries, a monetary ceiling and an AI request ceiling. Use the
existing owned backend and an isolated acceptance root with a documented
baseline inventory. Set a target of three added DRAFT videos with at least
three free inventory slots. Bound the run to two hours, 12 discovery
attempts and 15 candidate acquisitions, with the tighter provider and AI
ceilings taking precedence. Keep publishing disabled and collect the report
once the target or the first stop condition is reached. Stop sooner on access
restrictions, unresolved resource failure or budget exhaustion.

Configure the isolated backend with the authenticated policy API while it is
disabled. Patch the approved `topics` and `keywordPool`, `productionMode:
INVENTORY`, `maxPendingVideos` equal to current occupancy plus three,
`dailyDiscoveryLimit:12`, `dailyAttemptLimit:15` and the approved
`dailyAiRequestLimit`. Use the same spending ceiling in the provider
configuration. Call `POST /start` once with the new policy revision. At the
two-hour deadline, use `POST /stop` to drain any already-admitted work.

Record each query, unique roots, exact verified collections, editorial
outcomes, provider cost and requests, post-TTS duration, saved video ID,
MP4 hash and final inventory count. Require three distinct usable 60–90
second videos, correct inventory entries and zero manual intervention
between candidates. Verify that an individual rejected or parked candidate
allows the next eligible candidate to run. Document final publication state.

## Terminal production dashboard

Open a separate Windows PowerShell 5.1 window in the primary workspace. Use the
same Windows account and data root as the production launcher.

```powershell
$launcher = '.\1_nest_backend\scripts\production-acceptance.ps1'
$root = 'D:\TikTokAutomationData\production\pilot-20261206'
powershell.exe -NoProfile -File $launcher -Action Monitor -DataRoot $root
```

Monitor discovers the loopback port from `standalone-acceptance/active.json`
and verifies that the original Node process owns the listener before using
the launcher credential. Press **I** for inventory, **R** for the current
production-day summary, **L** for recent events and the backend log directory,
or **Q** to close Monitor. Press the same view key again to return to the dashboard.
Monitor reads status about every 2.5 seconds. It reads inventory on demand and
uses recent disk checkpoints for stage details. A spinner indicates active
work without measured progress. A dash indicates unavailable data. The log
view shows structured stage events and points to raw logs for separate inspection.

Use `-MonitorText` for monochrome and `-MonitorOnce` for a printable snapshot.
Redirected output also renders a single snapshot. A narrow window automatically
uses monochrome and can clip long entries. A stopped backend can still show
its last saved evidence.

Rejection is a separate, explicitly confirmed launcher action. Use the video
ID and exact version from Inventory. Archive applies when an approved video
was exported for manual publishing. Both preserve previous video files.

```powershell
powershell.exe -NoProfile -File $launcher -Action Inventory -BatchPilot -DataRoot $root
powershell.exe -NoProfile -File $launcher -Action Reject -ConfirmReject -BatchPilot -DataRoot $root -VideoId $id -Version $version
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-monitor.spec.ps1
```

## Discord

Set STUDIO_AUTOMATION_DISCORD_ENABLED=1 only after configuring
STUDIO_AUTOMATION_DISCORD_USER_ID, STUDIO_AUTOMATION_DISCORD_GUILD_ID and
STUDIO_AUTOMATION_DISCORD_CHANNEL_ID and enabling message content for the
existing bot. DISCORD_BOT_TOKEN comes from local configuration. One process
owns the token at a time. Durable command receipts suppress repeated deliveries.
A crash immediately after receipt may require a new explicit message.
Outbox transport uses bounded retries and suppresses mentions.

Use !danhsach for numbered reviews and !xem <video-id> for the exact video
version. Reply to the bot's !xem response for !xoabl, !giu and !bo. !taive sends
only to the configured guild/channel and falls back to an authenticated local
artifact URL for oversized or rejected attachments.

Draft quality checks and human review do not grant publishing permissions.
