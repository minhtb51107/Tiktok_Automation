# TikTok Automation — AI-Powered Short-Form Video Production System

An AI-assisted, human-in-the-loop production system that converts public Threads discussions into vertical (9:16) short-form videos with deterministic Vietnamese speech normalization, local neural Text-to-Speech (TTS), programmatic Remotion/FFmpeg video rendering, and gated publishing workflows.

## Table of Contents

- [Project Overview](#project-overview)
- [Demo and Screenshots](#demo-and-screenshots)
- [Key Capabilities](#key-capabilities)
- [System Architecture](#system-architecture)
- [End-to-End Workflow](#end-to-end-workflow)
- [Engineering Highlights](#engineering-highlights)
- [Technology Stack](#technology-stack)
- [Implementation and Validation Results](#implementation-and-validation-results)
- [Getting Started](#getting-started)
- [Repository Structure](#repository-structure)
- [Current Status and Roadmap](#current-status-and-roadmap)
- [Documentation and License](#documentation-and-license)

---

## Project Overview

Short-form video creation from social discussions normally involves repetitive manual curation, script cleanup, voiceover recording, timeline assembly, rendering, and upload preparation. Simple automation scripts or thin LLM wrappers often fail in practice because they hallucinate source quotes, mispronounce domain slang, crash on constrained hardware during browser or video rendering, or publish unreviewed output without auditability.

**TikTok Automation** approaches this as a structured software and applied-AI pipeline rather than an unsupervised posting bot:

- **What it does:** Discovers and collects public Threads conversations, verifies parent-child reply provenance, evaluates discussion quality with deterministic heuristics and an LLM, normalizes Vietnamese social text for speech, synthesizes narration locally via Kokoro TTS, renders 9:16 MP4 videos with Remotion and FFmpeg, and stages reviewed outputs for publishing.
- **How AI is integrated:** Language models (`Qwen/Qwen3-14B` via Hugging Face Inference Providers) are used for bounded, schema-validated tasks—topic relevance checks, candidate reply scoring, content-role classification, and optional draft script proposals—governed by an immutable content-hash cache, strict source-ID allowlists, hard token/cost budgets, and an append-only inference ledger.
- **What differentiates it from a basic script or LLM wrapper:** Every stage enforces explicit data contracts, optimistic concurrency (`revision` locks), idempotent `requestId` keys, native RAM/commit resource guards, artifact SHA-256 verification, and clear separation between machine-generated `DRAFT` artifacts and human-approved `FINAL` / publishable outputs.

The active development stream focuses on serious discussion content (verbatim Threads cards over looping gameplay and ducked background music). Earlier experimental workflows (drama, compilation, music lyrics, and Prisma-backed background daemons) are retained in source as dormant modules and are blocked from activating on startup.

---

## Demo and Screenshots

Committed UI screenshots and sample rendered video clips are not yet stored in this repository. Previous broken placeholder links (`./assets/demo_video.gif`) and an outdated concept diagram (`./assets/architecture.png`) have been removed rather than replaced with synthetic placeholders.

To inspect the live application locally after completing [Getting Started](#getting-started):

- **Local Web Studio (`http://127.0.0.1:3000/studio`):** Single-page React application served by the NestJS backend with six workspaces: **Dashboard**, **Discovery**, **Data Review**, **Production Queue**, **Video Studio** (`Source`, `Script`, `Voice`, `Video Editor`, `Render`, `Publish`), and **Settings**.
- **Interactive Composition Preview (`npm run dev` in `2_Remotion_Video`):** Launches Remotion Studio to inspect the 9:16 compositions directly, including Mobile-first and Desktop Threads Card presets and semantic pagination.

Verified local MP4 outputs, waveform alignment checks, and browser smoke evidence from past validation runs are documented in the acceptance reports linked under [Implementation and Validation Results](#implementation-and-validation-results) and [Documentation and License](#documentation-and-license).

---

## Key Capabilities

| Capability | What It Does | Engineering Significance |
| --- | --- | --- |
| **Structured Data Acquisition & Provenance** | Collects public Threads posts and reply trees via Puppeteer SSR/GraphQL inspection, with optional Official Threads Graph API and external provider adapters. Stores raw observations across Bronze, Silver, and Gold layers. | Verifies explicit parent-child relationships (`PARENT_VERIFIED`), excludes off-thread recommended posts, preserves immutable original text, and separates missing metadata (`null`) from observed zeros. |
| **Bounded AI Content Intelligence** | Evaluates root topic relevance and reply usefulness using Hugging Face Inference Providers (`Qwen/Qwen3-14B`), plus a model-planned research agent restricted to a five-tool allowlist. | Enforces strict JSON schema and source-ID validation (fail-closed, no silent repair), immutable content-hash caching, pre-invocation request/token/cost budgets, and a durable JSONL inference ledger. |
| **Deterministic Vietnamese Speech Normalization & Local TTS** | Expands Vietnamese teencode, abbreviations, numbers, dates, and currency units offline before synthesis via a local Python/PyTorch `kokoro-vietnamese` worker. | Keeps `originalText`, `displayText`, and `spokenText` strictly separated; flags ambiguous abbreviations/pronouns instead of guessing; isolates TTS with network sockets disabled and sentence-level PCM chunk checkpointing. |
| **Deterministic Timeline & Hybrid Video Rendering** | Computes frame-exact scene boundaries from FFprobe-measured WAV durations and renders 9:16 H.264/AAC MP4s using either Remotion or a hybrid `SPARSE_STATIC` FFmpeg compositor (`720P`, `1080P30`, `1080P60`). | Eliminates per-frame browser screenshot overhead on static Threads cards while preserving Remotion's exact card layout and audio mixer, enabling 1080p60 rendering on low-RAM machines. |
| **Multi-Interface Operations & Safe Automation** | Exposes the same backend pipeline through a React Web Studio, a bearer-authenticated Operator Production Harness (`/api/studio/operator`), and an opt-in local automation scheduler (`/api/studio/automation`). | Reuses one contract across humans and operator agents; enforces OS named-pipe single-owner locks, daily quotas, crash-safe reservations, and bounded failure recovery. |
| **Human-in-the-Loop Gated Publishing** | Supports Official TikTok Content Posting API (`DIRECT_POST` / `INBOX_UPLOAD` with OAuth PKCE and AES-256-GCM token vault), checked manual handoff packages, and guarded headed browser-assisted upload. | Rejects `DRAFT` videos before upload; requires `FINAL` render hash match, spoken/audio/rights approvals, per-job confirmation tokens, and separate environment gates before any live post action. |

---

## System Architecture

The active runtime is a loopback-only NestJS backend (`StudioModule`) that serves the bundled React Studio UI and orchestrates local worker processes sequentially (browser collector, Python Kokoro TTS worker, and Remotion/FFmpeg render worker) backed by atomic JSON/JSONL persistence under `STUDIO_DATA_ROOT`.

```mermaid
flowchart TB
    subgraph Interfaces["Operator & User Interfaces (Loopback 127.0.0.1)"]
        UI["React Web Studio (/studio)"]
        Harness["Operator Production Harness (/api/studio/operator)"]
        AutoAPI["Automation Scheduler & Optional Discord Adapter (/api/studio/automation)"]
    end

    subgraph Acquisition["1. Data Acquisition & Content Validation"]
        PublicCol["Public Threads Discovery & Collector (Puppeteer + SSR/GraphQL)"]
        ThreadsAPI["Official Threads OAuth / API (Own-Account Scope)"]
        BSG["Bronze / Silver / Gold Data Engine + Parent Graph Validator"]
        BrowserGuard["Native Browser RAM & Commit Guard"]
    end

    subgraph Intelligence["2. AI Orchestration & Editorial Routing"]
        Cascade["Deterministic Filters, Near-Duplicate Check & Duration Optimizer"]
        HF["Hugging Face Provider (Qwen/Qwen3-14B, JSON Schema Validation)"]
        Ledger["Durable JSONL Inference Ledger & Hash Cache"]
        Agent["Bounded Research Agent (5-Tool Allowlist)"]
    end

    subgraph Media["3. Speech, Timeline & Video Rendering"]
        Norm["Offline Vietnamese Speech Normalizer V3 (3-Layer Text Model)"]
        Kokoro["Local Kokoro-Vietnamese TTS Worker (Offline, PCM Checkpoints)"]
        Timeline["Deterministic Timeline Engine (FFprobe-Measured Bounds)"]
        Renderer["Remotion & SPARSE_STATIC FFmpeg Renderer (720p30 / 1080p30 / 1080p60)"]
        Validator["Artifact Validator (FFprobe Stream/Frame Checks + SHA-256)"]
    end

    subgraph State["4. Durable Local State & Storage"]
        Store["Atomic JSON/JSONL Store (STUDIO_DATA_ROOT / .studio-data)"]
        Artifacts["Retained Audio WAVs, Render Manifests, MP4 Outputs & Review Queue"]
    end

    subgraph Publishing["5. Human Review & Gated Publishing"]
        Gates["Approval Gates (FINAL Render, Spoken/Audio, Rights, Confirmation Token)"]
        OfficialPub["Official TikTok Content Posting API (OAuth PKCE + AES-256-GCM Vault)"]
        BrowserPub["Guarded Browser-Assisted Uploader (Headed Chrome/Edge, No Stealth)"]
        ManualPub["Checked Manual Handoff Package (SHA-256 Bound)"]
    end

    UI --> PublicCol
    UI --> ThreadsAPI
    Harness --> PublicCol
    AutoAPI --> PublicCol

    PublicCol --> BrowserGuard
    PublicCol --> BSG
    ThreadsAPI --> BSG
    BSG --> Cascade
    Cascade --> HF
    HF --> Ledger
    UI --> Agent
    Agent --> HF

    Cascade --> Norm
    Norm --> Kokoro
    Kokoro --> Timeline
    Timeline --> Renderer
    Renderer --> Validator

    BSG <--> Store
    Ledger <--> Store
    Validator --> Artifacts
    Store <--> UI
    Store <--> Harness
    Store <--> AutoAPI

    Artifacts --> Gates
    Gates --> OfficialPub
    Gates --> BrowserPub
    Gates --> ManualPub
```

**Architectural boundary note:** `AppModule` intentionally imports only `StudioModule`. Legacy Prisma/PostgreSQL modules (`Watcher`, `AutoHunter`, `Discord`, legacy `TikTok Uploader`, and legacy workflow endpoints) remain in the repository for preservation and fail fast at startup if legacy environment flags (`ENABLE_DISCORD`, `ENABLE_WATCHER`, `ENABLE_AUTO_HUNTER`, `ENABLE_TIKTOK_UPLOADER`) are set to `true`.

---

## End-to-End Workflow

The system separates machine-executed processing from human authorization gates so no source content is silently fabricated, approved, or published.

| Stage | Execution Mode | Description | Output & State Gate |
| --- | --- | --- | --- |
| **1. Discovery & Collection** | Automated (explicit trigger or opt-in schedule) | Searches public Threads or ingests direct URLs; extracts SSR/GraphQL payloads and DOM cards under browser memory limits. | Immutable Bronze capture & `ThreadCollection` with `PARENT_VERIFIED` reply graph. |
| **2. Quality Cascade & AI Evaluation** | Automated | Runs deterministic spam/duplicate/length filters, checks cache, queries `Qwen/Qwen3-14B` for topic and reply usefulness, and computes 60–90 s duration-feasible reply subsets. | Cached `AiContentAssessment`, ledger cost record, and ranked candidate pool (`WAITING_REVIEW`). |
| **3. Source & Editorial Selection** | Human-in-the-loop (Web Studio) or Verbatim Draft (Auto/Harness) | Operator selects verified replies in Studio (or pipeline creates a verbatim source-only `DRAFT` session without AI-written commentary). | `StudioSession` with immutable `originalText` and tracked `revision`. |
| **4. Speech Normalization & Pronunciation Review** | Automated + Human exception review | Offline V3 normalizer updates `spokenText` only while preserving `originalText` and `displayText`. Unresolved ambiguous terms (`t`, `cv`, `kn`, etc.) pause automated drafts in `WAITING_HUMAN`. | Normalized `spokenText`, change log, and pronunciation review queue when needed. |
| **5. Local Voice Synthesis (Kokoro TTS)** | Automated (serialized worker) | Synthesizes 24 kHz WAV per selected item using local Kokoro weights with chunk checkpointing; FFmpeg applies speed (`atempo`) and validates duration and non-silence. | Measured WAV assets hashed to `(spokenText, voice, speed, modelVersion)`. |
| **6. Timeline Preparation & Visual Layout** | Automated + Optional manual edit | Builds frame-exact `VideoTimeline` strictly from measured WAV durations, applies Mobile-first or Desktop Threads Card layout, semantic pagination, looping gameplay, and ducked BGM. | Deterministic `VideoPreviewProps` snapshot and `timelineHash`. |
| **7. Video Rendering & Media Validation** | Automated (concurrency 1) | Renders H.264/AAC MP4 via `SPARSE_STATIC` FFmpeg compositing or standard Remotion, then validates container/stream durations, frame count, codecs, and SHA-256 via FFprobe. | Machine-validated `DRAFT` MP4 (`publishable: false`, `humanAcceptance: PENDING`). |
| **8. Human Review & FINAL Approval** | **Human-Required** | Operator inspects playback, approves spoken text and audio assets, records source/media/model rights, and triggers a `FINAL` render. | Approved `FINAL` manifest tied to exact `sessionId`, `renderJobId`, and SHA-256. |
| **9. Gated Publishing** | **Human-Required** | Operator chooses Official Content Posting API, guarded headed browser preparation (with separate Post confirmation token), or checked manual handoff. | Durable publishing audit record; uncertain post states lock as `UNKNOWN` against blind retries. |

---

## Engineering Highlights

- **Fail-Closed Structured AI Validation & Inference Accounting:** Every LLM request is logged and `fsync`ed to `ai-inference-ledger.jsonl` as `PENDING` before transport, then updated with provider request IDs, token counts, reported costs, and post-validation status (`VALIDATED` vs `VALIDATION_FAILED` with redacted output). Responses citing unknown source IDs, missing required fields, or returning reasoning tokens without final JSON content are rejected without silent repair or automatic retries.
- **Immutable Three-Layer Text Model & Source Provenance:** Each scene retains `originalText` (immutable source), `displayText` (on-card visual text), and `spokenText` / `ttsInputText` (TTS narration). Changes to `spokenText` invalidate only matching audio hashes and downstream timelines without altering source records or losing manual locks.
- **Hybrid `SPARSE_STATIC` Rendering for Low-RAM Hardware:** Chromium screenshot profiling ([`docs/production-performance-02.md`](docs/production-performance-02.md), [`docs/production-performance-03.md`](docs/production-performance-03.md)) showed per-frame DevTools screenshot readback consuming ~90% of render time on constrained hosts (~0.57 FPS with gameplay). The `SPARSE_STATIC` path renders each static Threads card page once to transparent PNG via Remotion, extracts the exact audio mix via Remotion's PCM mixer, closes Chromium, and composites cards over frame-normalized gameplay in FFmpeg—supporting `720P`, `1080P30`, and `1080P60` outputs.
- **Multimedia Synchronization & AAC Priming Correction:** Early waveform correlation audits detected a 42.7–43 ms audio offset caused by intermediate ADTS AAC streams losing encoder priming metadata. Switching the worker to request lossless PCM WAV from Remotion's mixer and encode AAC directly into MP4 via FFmpeg reduced measured per-clip alignment lag to within ±0.33 ms (`0.999994` waveform correlation on tested renders).
- **Native Resource Guards & Checkpointed Recovery:** Browser collection, Kokoro TTS, and rendering run strictly sequentially under an exclusive worker lock. Native memory monitors sample host physical RAM and Windows commit charge every 250 ms, stopping workers before OS exhaustion (`256 MiB` physical / `512 MiB` commit floors). Kokoro loads weights with `mmap=True` and `assign=True`, splits text into sentence chunks, and checkpoints verified PCM chunks so interrupted scenes resume without regenerating completed chunks.
- **Optimistic Concurrency, Idempotency & Dual-Boundary Isolation:** Every session mutation checks the caller's expected `revision` (returning HTTP `409` on drift), and job submissions require scoped `requestId` keys for safe deduplication. In `STUDIO_OPERATOR_ONLY=1` mode, an Express boundary middleware denies standard Studio and publishing endpoints, requiring a 32+ character bearer token and allowing only hash-verified media paths during render.
- **Guarded Publishing Without Fragile Bypass Mechanisms:** The browser-assisted uploader runs a visible Chrome/Edge profile managed by the operator without stealth plugins, cookie extraction, or CAPTCHA bypasses. Preparation and final Post are separated behind distinct backend flags and a per-job confirmation token; if a click yields no platform completion signal, the job transitions to `UNKNOWN` and locks against duplicate retries.

---

## Technology Stack

| Layer | Technologies | Notes |
| --- | --- | --- |
| **Backend & APIs** | TypeScript, NestJS 11, Express, `class-validator`, `class-transformer` | Loopback HTTP API (`127.0.0.1`), FIFO job store, Operator Harness, and Automation scheduler. |
| **Frontend** | React 19, TypeScript, Tailwind CSS 4, `esbuild`, `@remotion/player` | Bundled from `2_Remotion_Video/src/studio/` and served by NestJS at `/studio`. |
| **AI & Language Models** | `@huggingface/inference`, `Qwen/Qwen3-14B` (Hugging Face Router) | Active inference provider for content evaluation and bounded research planning. (`openai`, `@google/generative-ai`, and `groq-sdk` remain installed only for dormant legacy modules.) |
| **Data & Persistence** | Atomic JSON / JSONL file store (`STUDIO_DATA_ROOT`), Node `crypto` (SHA-256, AES-256-GCM) | Active Studio, Data Engine, Ledger, and Automation store. Prisma 5 (`postgresql` + `pgvector` schema) is retained only for dormant legacy modules. |
| **Multimedia Processing** | Remotion 4.0, FFmpeg / FFprobe (`fluent-ffmpeg`), Python 3, PyTorch, `kokoro-vietnamese`, `soundfile`, `vig2p` | Offline Vietnamese TTS, deterministic 9:16 timeline engine, `SPARSE_STATIC` FFmpeg compositing, and optional Windows local OCR. |
| **Automation & Integrations** | Puppeteer 24, `discord.js` 14 (opt-in adapter), Official Threads Graph API, Official TikTok Content Posting API | Bounded public Threads collection, guarded headed TikTok upload, and opt-in Discord review commands. |
| **Testing & Infrastructure** | Jest 30, `ts-jest`, `supertest`, ESLint 9, GitHub Actions CI | Offline unit/integration test suites, `.cjs` smoke/regression runners, and Linux CI on Node.js 22. |

---

## Implementation and Validation Results

The table below summarizes verified engineering evidence recorded in the repository and observed during verification. Individual component and single-video successes are intentionally distinguished from unattended batch reliability.

| Area | Verification Type | Verified Result | Source / Scope |
| --- | --- | --- | --- |
| **Automated Backend Tests** | Offline Jest (`npm run test -- --runInBand`) | **74 of 75** active test suites passing (**672 passed tests**); 1 suite (`conversation-public.spec.ts`) currently has a TypeScript fixture mismatch (`avatarUrl`). 1 legacy Prisma suite is excluded in `package.json`. Plus **56** local `.cjs` smoke/regression scripts. | Verified locally on current branch; CI also builds backend and Remotion bundle on Node 22 (`.github/workflows/ci.yml`). |
| **720p30 Full Render (`SPARSE_STATIC`)** | Real local MP4 + FFprobe + SSIM benchmark | **720x1280, 30 FPS, 1,845 frames (61.500 s)**, H.264/AAC (`-18.2 dB` mean / `-3.0 dB` peak); worker wall time **110.975 s** (**16.62 FPS**); peak sampled working set **853 MiB**. Matched-segment speedup **3.31x** combined (**4.92x** on 60 frames) vs standard Remotion, **0.947–0.973** full-frame SSIM, exact PCM/AAC hash match. | [`docs/production-performance-03.md`](docs/production-performance-03.md) (single isolated DRAFT video; human acceptance pending). |
| **1080p60 Full Render (Operator Harness)** | Real local MP4 + authenticated download | **1080x1920, 60 FPS, 3,690 frames (61.500 s)** rendered from a 30 FPS saved timeline via `/api/studio/operator`, FFprobe- and SHA-256-verified (`DRAFT_READY`, `MACHINE_VALIDATED`). | [`docs/production-harness-v1.md`](docs/production-harness-v1.md) (single isolated DRAFT video). |
| **Audio Sync & Kokoro TTS** | Real local WAV + MP4 waveform comparison | **37.900 s** (1,137 frames, 720x1280, 30 FPS) DRAFT MP4 achieved **0.999994** waveform correlation against Remotion's mixer with per-scene lag within **±0.3125 ms** (down from 42.7–43 ms prior to AAC priming fix). Isolated Operator WAV check measured **7.864 s** by independent FFprobe. | [`docs/media-narration03-render-result.md`](docs/media-narration03-render-result.md), [`docs/studio-ui05-render.md`](docs/studio-ui05-render.md), [`docs/production-harness-v1.md`](docs/production-harness-v1.md). |
| **Public Threads Acquisition V3.1** | Live public collection (5 roots, isolated store) | **66 verified replies** (45 direct, 21 nested; 13.2/root vs 3.3/root V3 baseline), **0 `UNKNOWN`** cards (down from 101), **23 recommended off-thread posts excluded** (0 leaks), **3/5 roots** duration-feasible (`>= 60 s`), minimum RAM **686.45 MiB**, browser cleanup verified. | [`docs/data-acquisition-v31.md`](docs/data-acquisition-v31.md) (bounded 5-root live test; anonymous pagination remains platform-limited). |
| **AI Provider Integration (Hugging Face)** | Live `Qwen/Qwen3-14B` (`auto`) acceptance + offline replay | **42** sequential requests succeeded (**84,768** reserved output tokens, **USD 0.00498** provider-reported cost); **3** schema-invalid outputs failed closed without retry. Offline generalization replay pins 4 real thread collections (**35 dev / 38 holdout** items). | [`docs/ai-agent01-content-intelligence.md`](docs/ai-agent01-content-intelligence.md), [`docs/production-generalization-evaluation.md`](docs/production-generalization-evaluation.md). |
| **Publishing Workflows** | Offline unit tests + local Chromium mock page | **23 tests across 4 suites** passed, plus real Chromium execution against a loopback mock upload form (exact MP4/caption verification, 0 Post clicks during preparation). | [`docs/restore-tiktok-browser-uploader-acceptance.md`](docs/restore-tiktok-browser-uploader-acceptance.md). Live TikTok posting is **not verified** (`BLOCKED_LIVE_VERIFICATION`). |

**Important qualification:** These results validate individual pipeline stages and controlled single-video DRAFT renders. Sustained unattended multi-video batch production has **not** yet achieved reliable end-to-end yield in live pilots, primarily due to pronunciation ambiguity blocks, structured AI response validation failures on natural Vietnamese social text, and low-RAM host constraints during cold Kokoro TTS starts.

---

## Getting Started

### Prerequisites

- **Node.js:** v20 or v22 LTS (CI runs Node.js `22.x`).
- **FFmpeg & FFprobe:** Installed and available on `PATH` (required for audio validation, speed adjustment, media probing, and `SPARSE_STATIC` compositing).
- **Local Chromium / Chrome / Edge:** Required for Puppeteer-based public Threads collection and Remotion rendering. Set `STUDIO_BROWSER` if auto-detection does not locate your installed binary.
- **Python 3 + Local Kokoro TTS (Optional, required only for local voice generation):** Python environment with `torch`, `soundfile`, `numpy`, `vig2p`, `kokoro-vietnamese`, plus local model weights, `config.json`, and `.pt` voicepacks.
- **PostgreSQL (`pgvector`):** **Not required** for the active Studio, Data Engine, or Automation runtime (which uses local atomic JSON/JSONL files). Only needed if you separately inspect or migrate the dormant legacy Prisma modules.

### 1. Install Dependencies

```bash
# Backend
cd 1_nest_backend
npm install
npx prisma generate

# Frontend Studio & Remotion Renderer
cd ../2_Remotion_Video
npm install
```

> `npx prisma generate` generates TypeScript client types referenced by dormant legacy modules during `nest build`; it does not connect to or require a running database.

### 2. Configure Environment Variables

Copy `1_nest_backend/.env.example` to `1_nest_backend/.env` and populate only the integrations you intend to use. Never commit `.env`, API keys, OAuth tokens, cookies, or local runtime profiles.

| Variable Group | Variables | Purpose |
| --- | --- | --- |
| **Runtime & Storage** | `PORT` (default `3000`), `STUDIO_DATA_ROOT` (default `.studio-data`), `STUDIO_BROWSER` | Loopback port, isolated persistent store path, and local Chromium executable path. |
| **Hugging Face AI** | `HUGGINGFACE_API_KEY`, `HUGGINGFACE_MODEL` (`Qwen/Qwen3-14B`), `HUGGINGFACE_PROVIDER` (`auto`), `HUGGINGFACE_REQUEST_BUDGET`, `HUGGINGFACE_TOKEN_BUDGET`, `HUGGINGFACE_COST_BUDGET_USD` | Content evaluation, bounded agent planning, and hard cost/request caps. |
| **Local Kokoro TTS** | `STUDIO_PYTHON`, `STUDIO_KOKORO_SOURCE`, `STUDIO_KOKORO_MODEL`, `STUDIO_KOKORO_CONFIG`, `STUDIO_KOKORO_VOICE_DIR`, `STUDIO_TTS_DEVICE` (`cpu` or `cuda`) | Local offline TTS paths. May also be placed in Git-ignored `1_nest_backend/.studio-data/runtime.local.json` when starting with `npm run studio:start`. |
| **Threads Official API (Optional)** | `THREADS_APP_ID`, `THREADS_APP_SECRET`, `THREADS_REDIRECT_URI`, `THREADS_ACCESS_TOKEN` | Optional Meta Threads OAuth / Graph API collector (own-account scope). |
| **Publishing Gates (Optional)** | `STUDIO_TIKTOK_BROWSER_ENABLED=0`, `STUDIO_TIKTOK_PROFILE_ROOT`, `STUDIO_TIKTOK_BROWSER_LIVE_ENABLED=0`, `TIKTOK_CLIENT_KEY`, `TIKTOK_CLIENT_SECRET`, `TIKTOK_REDIRECT_URI`, `STUDIO_TOKEN_KEY` | Disabled by default. Enabling live posting requires explicit operator configuration and `FINAL` approved renders. |
| **Operator / Automation Modes (Optional)** | `STUDIO_OPERATOR_ONLY`, `STUDIO_OPERATOR_TOKEN`, `STUDIO_AUTOMATION_ENABLED`, `STUDIO_AUTOMATION_TOKEN` | Opt-in restricted HTTP modes requiring 32+ character bearer tokens. See [`docs/production-harness-v1.md`](docs/production-harness-v1.md) and [`docs/local-production-automation-v1.md`](docs/local-production-automation-v1.md). |

Leave legacy flags (`ENABLE_DISCORD`, `ENABLE_WATCHER`, `ENABLE_AUTO_HUNTER`, `ENABLE_TIKTOK_UPLOADER`) unset or `false`; setting them to `true` causes startup validation to reject boot.

### 3. Build and Start the Application

Build the React Studio UI bundle first, then build and start the NestJS backend on loopback:

```bash
# 1. Build the Studio web UI bundle
cd 2_Remotion_Video
npm run studio:build

# 2. Build and start the backend (loads optional .studio-data/runtime.local.json and checks port availability)
cd ../1_nest_backend
npm run build
npm run studio:start
```

Open the local Web Studio in your browser:

```text
http://127.0.0.1:3000/studio
```

Opening Studio performs no scraping, AI inference, TTS synthesis, rendering, or publishing automatically.

To launch the standalone Remotion composition preview UI in a separate terminal:

```bash
cd 2_Remotion_Video
npm run dev
```

### 4. Run Tests and Verification

Run tests sequentially (`--runInBand`) on memory-constrained machines:

```bash
# Backend offline Jest unit & integration suites
cd 1_nest_backend
npm run test -- --runInBand

# Read-only generalization replay on pinned thread fixtures (requires local data-engine fixtures)
node -r ts-node/register/transpile-only test/production-generalization.cjs

# Frontend TypeScript check & Remotion bundle verification
cd ../2_Remotion_Video
npx tsc --noEmit
npm run studio:build
```

### 5. Docker Status

`docker-compose.yml` and `1_nest_backend/Dockerfile` are legacy artifacts from an earlier Node 18 backend-only setup. They do **not** build the `2_Remotion_Video` Studio bundle or package local Chromium and Python/PyTorch Kokoro TTS dependencies. Native local installation (above) is currently the supported way to run the system.

---

## Repository Structure

```text
Tiktok_Automation/
├── 1_nest_backend/                  # NestJS 11 backend API, Data Engine, TTS bridge, Render & Automation
│   ├── src/
│   │   ├── app.module.ts            # Active root module (loads StudioModule only; legacy modules dormant)
│   │   ├── config/                  # Runtime safety checks and environment loaders
│   │   ├── data-engine/             # Bronze/Silver/Gold store, Threads V3.1 collector, AI evaluator & ledger
│   │   ├── studio/                  # Studio API, Speech Normalizer V3, Kokoro runtime, Harness, Automation, Publishing
│   │   ├── threads-api/             # Optional Official Meta Threads OAuth & collector
│   │   ├── video-pipeline/          # Shared contracts, deterministic timeline engine, Threads card pagination & sparse capture
│   │   └── modules/                 # Retained dormant legacy workflows + guarded browser uploader driver
│   ├── scripts/                     # Worker bridges (kokoro-studio.py, studio-render.cjs, sparse-render.cjs, launchers)
│   ├── prisma/                      # Legacy PostgreSQL/pgvector schema (dormant; not used by active Studio runtime)
│   ├── test/                        # E2E config and 56 offline/browser/replay verification scripts
│   └── .env.example                 # Non-secret environment variable template
├── 2_Remotion_Video/                # React 19 Studio Web UI + Remotion 4.0 video compositions
│   ├── src/
│   │   ├── studio/                  # Web Studio workspaces (Dashboard, Discovery, Data Review, Queue, Editor, Publish)
│   │   ├── video-pipeline/          # SeriousTimelinePreview, ThreadsVisual (Mobile-first & Desktop cards), AnimatedGif
│   │   └── Root.tsx                 # Remotion composition registry
│   └── studio/                      # Studio HTML entry point (served by NestJS at /studio)
├── 3_Storage_Assets/                # Placeholder directory for legacy storage mounts
├── docs/                            # 69 architecture specs, verification reports, and operational runbooks
├── .github/workflows/ci.yml         # GitHub Actions CI (Node 22 backend build/test + Remotion Studio/bundle build)
├── AGENTS.md                        # Repository safety, validation, and branch workflow agreements
└── LICENSE                          # MIT License
```

---

## Current Status and Roadmap

### Implemented and Verified

- Loopback NestJS Studio backend (`StudioModule`) with atomic JSON/JSONL persistence, optimistic `revision` locking, idempotent `requestId` jobs, and dormant legacy module isolation.
- Six-workspace React Web Studio served at `/studio` with live 9:16 `@remotion/player` preview, source review, voice management, timeline editor, render queue, and publishing controls.
- Public Threads V3.1 discovery and conversation extraction with `PARENT_VERIFIED` graph validation, recommended-post filtering, Bronze/Silver/Gold data layers, and browser memory guards.
- Hugging Face (`Qwen/Qwen3-14B`) content intelligence with strict JSON/source-ID validation, content-hash caching, pre-invocation budget caps, durable JSONL inference ledger, and a 5-tool bounded research agent.
- Deterministic Vietnamese speech normalization V3, offline Kokoro-Vietnamese TTS worker with PCM chunk checkpointing, and FFprobe duration/silence validation.
- Deterministic timeline engine, Mobile-first and Desktop Threads Card layouts with semantic pagination, and hybrid `SPARSE_STATIC` rendering verified up to `1080x1920 @ 60 FPS` on single DRAFT videos.
- Bearer-authenticated Operator Production Harness (`/api/studio/operator`), local Automation scheduler with crash-safe reservations, and offline-verified publishing gates (Official API, manual handoff, and guarded browser preparation).

### Under Active Development

- **AI Contract & Contextual Pronunciation Reliability:** Hardening structured JSON envelopes across all AI tasks and expanding contextual pronunciation resolution so natural Vietnamese social abbreviations and colloquialisms resolve reliably without requiring verbatim inline author definitions.
- **Editorial Intent & Saved-Draft Recovery:** Refining promotional/recruitment solicitation filtering and versioned recovery of previously blocked draft sessions without resetting daily discovery or AI budgets.
- **Test Fixture, Typecheck & Queue Hygiene:** Resolving the `avatarUrl` TypeScript fixture drift in `conversation-public.spec.ts`, aligning strict cross-workspace `tsc --noEmit` checks in `2_Remotion_Video` on transitively imported backend files, and refining inventory capacity accounting between pending and approved videos in `AutomationService`.

### Known Limitations

- **Unattended Batch Reliability:** End-to-end unattended batch runs have not yet demonstrated consistent multi-video yield; pronunciation ambiguity blocks, LLM schema rejections, and anonymous Threads pagination limits still interrupt autonomous batches.
- **Low-RAM Execution Constraints:** Heavy workers (browser collector, PyTorch Kokoro TTS, and Chromium/FFmpeg rendering) must run sequentially (concurrency 1). Cold Kokoro initialization can still trigger protective memory stops on hosts with tight physical RAM headroom.
- **Publishing Live Verification:** Official TikTok Content Posting API live uploads remain blocked pending TikTok app review/approval, and TikTok Creator Center DOM selectors in the guarded browser uploader have only been verified against a local mock upload page.
- **No Cloud / Containerized Full Stack:** Container configuration (`docker-compose.yml`) does not yet package Remotion, Chromium, and local Python TTS runtimes.

### Future Improvements

- Capture and commit sanitized Studio UI screenshots and verified sample video clips for documentation.
- Build a unified, reproducible container or cross-platform setup workflow covering Node.js, FFmpeg, Chromium, and optional local TTS.
- Complete live verification of TikTok publishing paths once official app eligibility and dedicated operator test accounts are available.
- Expand word-level audio alignment and multi-language normalization support if requirements move beyond verbatim Vietnamese Threads cards.

---

## Documentation and License

### Technical Documentation

| Document | Topic |
| --- | --- |
| [`AGENTS.md`](AGENTS.md) | Safety boundaries, sequential execution policy, and repository workflow rules |
| [`1_nest_backend/DORMANT_WORKFLOWS.md`](1_nest_backend/DORMANT_WORKFLOWS.md) | Dormant legacy modules and startup isolation guarantees |
| [`docs/data01-foundation.md`](docs/data01-foundation.md) | Bronze / Silver / Gold data engine contracts, deduplication, and scoring |
| [`docs/data-acquisition-v31.md`](docs/data-acquisition-v31.md) | Public Threads V3.1 SSR/GraphQL extraction and live verification results |
| [`docs/ai-agent01-content-intelligence.md`](docs/ai-agent01-content-intelligence.md) | Hugging Face provider integration, bounded 5-tool agent, and live acceptance |
| [`docs/ai-editorial02b-final-script.md`](docs/ai-editorial02b-final-script.md) | Durable JSONL inference ledger, schema validation, and budget gates |
| [`docs/studio-ui05-render.md`](docs/studio-ui05-render.md) | Local MP4 render architecture, timeline contract, and AAC sync fix |
| [`docs/production-performance-03.md`](docs/production-performance-03.md) | `SPARSE_STATIC` rendering design, matched benchmarks, and 720p30 acceptance |
| [`docs/production-harness-v1.md`](docs/production-harness-v1.md) | Restricted Operator HTTP API, tool contracts, and 1080p60 acceptance |
| [`docs/local-production-automation-v1.md`](docs/local-production-automation-v1.md) | Controlled local automation scheduler, quotas, Kokoro checkpoints, and recovery |
| [`docs/studio-publishing-recovery-gates.md`](docs/studio-publishing-recovery-gates.md) | Publishing approval gates, OAuth PKCE, AES-256-GCM token vault, and compliance scope |
| [`docs/restore-tiktok-browser-uploader-acceptance.md`](docs/restore-tiktok-browser-uploader-acceptance.md) | Guarded browser-assisted upload design, mock verification, and live limits |
| [`docs/production-generalization-evaluation.md`](docs/production-generalization-evaluation.md) | Pinned dev/holdout replay evaluation methodology and results |

### License

This project is licensed under the MIT License. See [`LICENSE`](LICENSE) for details.
