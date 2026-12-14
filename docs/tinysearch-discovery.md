# TinySearch discovery adapter V1

## Contracts

`STUDIO_DISCOVERY_PROVIDER` selects `THREADS_PUBLIC_BROWSER` (the default)
or `TINYSEARCH`. Search, collection and production remain on the existing
`ContentDiscovery` and product pipeline. The provider is pinned in
`ContentSearchRun`, `QualityRun` and autonomous batch checkpoints. A
historical LIVE checkpoint without a provider pin belongs to the browser
strategy. Changing providers cannot resume work with the other strategy.
There is no provider fallback.

TinySearch sends GET to the official search endpoint with `query`,
`include_domains=threads.com`, `location=VN`, `language=vi` and
zero-based `page`. V1 reads at most three pages per keyword and gives
each request at most eight seconds, subject to the discovery deadline.
It verifies the HTTPS host and post path, strips an optional title slug,
then uses the shared canonical identity validator. Candidates retain only
the canonical URL, observed order and `post: null`. Excluded and duplicate
IDs do not consume candidate capacity. Permalink handles provide diversity
when no author record is available. Search order supplies no content,
engagement, relevance or parent-relationship evidence.
[TinySearch request and response reference](https://docs.tinyfish.ai/tinysearch/api/search)

The Studio search response keeps `results` for verified content and adds
`urlCandidates` for links awaiting verification. History counts both
separately. Explicit collection uses the existing collect endpoint and
`enrichConversation`; the normal exact-root and parent verification
rules still apply. Already authorized source imports still use the
existing conversation import and review interfaces.

Provider audits contain final HTTP status, request count, result/filter
counts, elapsed time and outcome. No provider response body, title,
snippet, key, or simulated browser evidence is stored. Empty responses
and responses with no new canonical candidates have separate outcomes.
Auth, rate limit and quota failures stop the run, with no automatic
provider change. Public browser resource checks still apply to actual
permalink collection.

## Configuration and authorization

Keep these values in local configuration or the process environment.
This task does not set any LIVE flags or change production counters.

| Setting | Requirement |
| --- | --- |
| `STUDIO_DISCOVERY_PROVIDER` | Select `TINYSEARCH` explicitly. |
| `TINYFISH_API_KEY` | Local TinyFish credential. Keep it out of Git and logs. |
| `STUDIO_TINYSEARCH_FREE_ONLY_CONFIRMED` | Set to `1` only after verifying a Hobby account and that provider-side Wallet spending and auto-reload are disabled. |
| `STUDIO_TINYSEARCH_FREE_REQUEST_LIMIT` | Approved daily application allocation in requests, at most 12,000 and small enough to account for the same organization's other usage. |
| `STUDIO_TINYSEARCH_URL_RETENTION_AUTHORIZATION` | Reference recording approval to retain normalized URLs and structural audits for the lifetime of Studio checkpoints. |
| `STUDIO_THREADS_COLLECTION_AUTHORIZATION` | Reference to express platform authorization for automated collection in scope. |
| `STUDIO_THREADS_CONTENT_USE_AUTHORIZATION` | Reference to documented content-use rights for the allowed roots and intended output. |
| `STUDIO_TINYSEARCH_AUTHORIZED_ROOT_IDS` | Comma-separated canonical IDs covered by both authorizations. Manual search can list other URLs; collection and automatic runs require the applicable root to be on this list. |

The application reserves each attempted page before requesting it in the
existing data store, under a separate UTC-day counter. A provider quota
response latches exhaustion for that day. Run one backend writer against
one data root for the approved allocation. The local counter cannot see
other clients or verify the billing plan. The provider-side wallet
setting is what prevents paid overage. Review the provider's terms and
applicable content rights before enabling retention or collection.
[TinySearch billing and limits](https://docs.tinyfish.ai/tinysearch/reference) ·
[TinyFish terms](https://www.tinyfish.ai/terms)

The existing LIVE and explicit approval checks still apply. For any
authorized search-only evaluation, keep `STUDIO_DATA04_LIVE_ENABLED`
and `STUDIO_PRODUCT_AUTOMATION_LIVE_ENABLED` off. The TinySearch collection
checks run independently of the technical LIVE switches. Content-rights
statuses are preserved and publishing remains outside the adapter.

## Verification

Use the primary workspace. This command exercises mocked search and
existing synthetic collection and scheduler paths. It starts no backend.

```powershell
Set-Location 'D:\LCOM108_NMLT\code\100_bai_code\Tiktok_Automation_main\1_nest_backend'
npm test -- --runInBand --runTestsByPath src/data-engine/tinysearch.spec.ts src/data-engine/content-selection.spec.ts src/data-engine/discovery-diagnostics.spec.ts src/data-engine/conversation-public.spec.ts src/data-engine/conversation-structured.spec.ts src/studio/product-pipeline.spec.ts src/studio/automation.spec.ts
npm run build
```

### Future production command — not approved

Only after platform permission, content-use rights, allowed root IDs,
retention permission, the free-only account and a source-supply preflight
have been verified, use the existing launcher from the primary workspace.
The example retains the existing pilot limits. Replace neither historical
budgets nor checkpoints. Do not include the technical benchmark or
rejected experiment in the approved root list.

```powershell
powershell.exe -NoProfile -File .\1_nest_backend\scripts\production-acceptance.ps1 -Action Start -BatchPilot -DataRoot 'D:\TikTokAutomationData\production\pilot-20261206' -SourceId DgdBFIoD3Ze -VideoTarget 3 -AttemptBudget 15 -AiRequestBudget 120
```

This implementation uses mocked responses. It does not establish LIVE
permission, verify the provider account's billing settings, or admit any
new parent-verified source reserve.

Verification passed 175 tests across seven suites, Nest build and
the Studio bundle. The full frontend TypeScript check reported two
nullability errors at line 46 of the unchanged backend import
`src/studio/public-assets.ts` for `asset.width` and `asset.height`.
Rechecking the baseline sources in memory produced the same two diagnostics.

## Changed files

- `1_nest_backend/src/data-engine/tinysearch.ts`
- `1_nest_backend/src/data-engine/content-discovery.ts`
- `1_nest_backend/src/data-engine/content-quality.controller.ts`
- `1_nest_backend/src/data-engine/conversation-popularity.ts`
- `1_nest_backend/src/data-engine/conversation-public.ts`
- `1_nest_backend/src/data-engine/discovery-diagnostics.ts`
- `1_nest_backend/src/data-engine/store.ts`
- `1_nest_backend/src/studio/automation.service.ts`
- `1_nest_backend/src/studio/product-pipeline.ts`
- `2_Remotion_Video/src/studio/ControlledDiscovery.tsx`
- `1_nest_backend/src/data-engine/tinysearch.spec.ts`
- `1_nest_backend/src/data-engine/content-selection.spec.ts`
- `1_nest_backend/src/studio/automation.spec.ts`
- `docs/tinysearch-discovery.md`
