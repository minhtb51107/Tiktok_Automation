# TikTok Automation — AI-Powered Short-Form Video Production System

An applied-AI, human-in-the-loop production system that transforms public Threads discussions into vertical (9:16) short-form videos using structured LLM evaluation, deterministic Vietnamese speech normalization, offline neural Text-to-Speech (Kokoro TTS), hybrid Remotion/FFmpeg rendering, and gated publishing workflows.

## Table of Contents

- [Project Overview](#project-overview)
- [Product Demo and Screenshots](#product-demo-and-screenshots)
- [Key Capabilities](#key-capabilities)
- [System Architecture](#system-architecture)
- [End-to-End Workflow](#end-to-end-workflow)
- [Engineering Highlights](#engineering-highlights)
- [Verified Engineering Results](#verified-engineering-results)
- [Technology Stack](#technology-stack)
- [Getting Started](#getting-started)
- [Repository Structure](#repository-structure)
- [Current Status and Roadmap](#current-status-and-roadmap)
- [Documentation and License](#documentation-and-license)

---

## Project Overview

Turning social discussions into short-form videos manually is slow and repetitive, while naive automation scripts or thin LLM wrappers break easily in real use: they hallucinate source quotes, misread domain slang, exhaust memory during browser or video rendering, or publish unreviewed media without audit trails.

**TikTok Automation** treats short-form video creation as a verifiable software and AI workflow:

- **Structured content pipeline:** Collects public Threads conversations, validates explicit parent-child reply links (`PARENT_VERIFIED`), filters duplicates and off-thread recommendations, and stores immutable source records across Bronze, Silver, and Gold layers.
- **Bounded AI integration:** Uses `Qwen/Qwen3-14B` via Hugging Face Inference Providers for topic checks, reply scoring, and optional draft script proposals—enforcing strict JSON schemas, source-ID allowlists, immutable content-hash caching, pre-call token/cost caps, and an append-only JSONL inference ledger.
- **Deterministic media & safety boundaries:** Normalizes Vietnamese social text offline without altering source text, synthesizes speech locally with Kokoro TTS, calculates frame-exact timelines from FFprobe-measured WAVs, renders up to 1080p60 MP4s on low-RAM hardware via hybrid FFmpeg compositing, and enforces explicit human approvals before any `FINAL` render or publishing action.

The active architecture (`StudioModule`) focuses on serious discussion content (verbatim Threads cards over gameplay and ducked background music). Legacy experimental modules (drama, compilation, lyrics, and Prisma background daemons) remain dormant in source and fail fast if enabled at startup.

---

## Product Demo and Screenshots

### Generated Video Demonstration

A 6-second silent preview excerpt (`320x568`, `9 FPS`) encoded directly from a verified **1080x1920 @ 60 FPS** (`61.5 s`, `3,690` frames, H.264/AAC) `SPARSE_STATIC` draft render, demonstrating the Mobile-first Threads Card layout, semantic pagination (`1/2` to `2/2`), reply scene transition, and continuous gameplay compositing:

<p align="center">
  <img src="assets/demo-preview.gif" alt="Generated 9:16 Threads discussion video preview showing semantic pagination and reply transition over gameplay" width="280" />
</p>

*Full-resolution 1080p60 MP4 artifacts are stored locally outside Git to keep repository size lean; see [`docs/production-harness-v1.md`](docs/production-harness-v1.md) and [`docs/production-performance-03.md`](docs/production-performance-03.md) for full probe and validation records.*

### Studio Web Application

All screenshots below were captured directly from the running local Web Studio (`http://127.0.0.1:3000/studio`) using real saved session data and read-only inspection (zero mocked approvals or fabricated results).

**Studio Dashboard** — Operational overview showing audio draft status, pending review counts, Data Engine Bronze/Silver/Gold stages, and retained 9:16 draft MP4 preview:

![Studio Dashboard](assets/studio-dashboard.png)

**Content Discovery and Data Review** — Catalog-wide inspection separating raw observations from human-confirmed root posts, displaying canonical permalinks, immutable text, engagement provenance, and review decisions:

![Content Discovery and Data Review](assets/studio-data-review.png)

**Video Editor and 9:16 Preview** — Interactive `@remotion/player` canvas paired with scene ordering, Threads Card layout controls, and a synchronized multi-track timeline (`Threads`, `Meme/GIF`, `Voice`, `SFX`, `BGM`, `Background`):

![Video Editor and 9:16 Preview](assets/studio-editor-preview.png)

**Production Workflow and Monitoring** — Production queue separating `DRAFT` audio/MP4 outputs from production-approved assets, exposing retained renders, interrupted render diagnostics, and FIFO job monitoring:

![Production Workflow and Monitoring](assets/studio-production-queue.png)

**Human-in-the-Loop Publishing Review** — Explicit publishing safety gates enforcing `FINAL` render requirements, rights evidence, and separate platform authorization (`BLOCKED_AUTH`, `BLOCKED_FINAL`) before any upload can proceed:

![Human-in-the-Loop Publishing Review](assets/studio-publishing-review.png)

---

## Key Capabilities

| Capability | Function | Engineering Significance |
| --- | --- | --- |
| **Data Acquisition & Provenance** | Public Threads discovery and SSR/GraphQL extraction with optional Official Threads API support. | Verifies `PARENT_VERIFIED` reply graphs, excludes off-thread recommendations, preserves immutable source text, and keeps missing metadata `null`. |
| **Bounded AI Orchestration** | `Qwen/Qwen3-14B` topic/reply evaluation and a 5-tool bounded research agent. | Fail-closed JSON/source-ID validation, content-hash cache, pre-invocation budget caps, and an `fsync`-backed JSONL inference ledger. |
| **Vietnamese Speech & Local TTS** | Offline V3 teencode/number normalizer and isolated Python/PyTorch `kokoro-vietnamese` worker. | Separates `originalText`, `displayText`, and `spokenText`; flags ambiguous abbreviations; disables worker sockets and checkpoints 24 kHz PCM chunks. |
| **Hybrid `SPARSE_STATIC` Rendering** | Captures static card PNGs via Remotion, mixes PCM audio, and composites gameplay in FFmpeg (`720P`, `1080P30`, `1080P60`). | Eliminates per-frame Chromium screenshot bottlenecks while preserving exact card geometry and audio timing on low-RAM hardware. |
| **Unified Multi-Interface Control** | Shared backend contracts across Web Studio, bearer-authenticated Operator Harness, and opt-in Automation scheduler. | Optimistic `revision` locks, scoped `requestId` idempotency, OS named-pipe locks, and crash-safe daily quotas. |
| **Gated Publishing** | Official TikTok Content Posting API (OAuth PKCE, AES-256-GCM vault), manual handoff, and guarded headed browser uploader. | Rejects `DRAFT` outputs, checks SHA-256 render hashes and rights declarations, and locks uncertain post attempts as `UNKNOWN`. |

---

## System Architecture

The active backend is a loopback-bound NestJS 11 service (`StudioModule`) that serves the bundled React 19 Studio UI and coordinates heavy local workers sequentially (browser collector, Python Kokoro TTS worker, and Remotion/FFmpeg renderer) over an atomic JSON/JSONL store.

```mermaid
flowchart TB
    subgraph Interfaces["Interfaces (Loopback 127.0.0.1)"]
        UI["React Web Studio (/studio)"]
        Harness["Operator Harness (/api/studio/operator)"]
        AutoAPI["Automation Scheduler (/api/studio/automation)"]
    end

    subgraph Acquisition["1. Data Acquisition & Validation"]
        PublicCol["Public Threads Collector (Puppeteer + SSR/GraphQL)"]
        ThreadsAPI["Official Threads OAuth / API (Optional)"]
        BSG["Bronze / Silver / Gold Engine + Parent Validator"]
        BrowserGuard["Native Browser RAM & Commit Guard"]
    end

    subgraph Intelligence["2. AI Orchestration"]
        Cascade["Deterministic Filters & 60-90s Duration Optimizer"]
        HF["Hugging Face Router (Qwen/Qwen3-14B, Fail-Closed JSON)"]
        Ledger["JSONL Inference Ledger & Hash Cache"]
        Agent["Bounded Research Agent (5-Tool Allowlist)"]
    end

    subgraph Media["3. Speech, Timeline & Rendering"]
        Norm["Offline Vietnamese Speech Normalizer V3"]
        Kokoro["Local Kokoro-Vietnamese TTS (Offline, PCM Checkpoints)"]
        Timeline["Deterministic Timeline Engine (FFprobe-Measured)"]
        Renderer["Remotion & SPARSE_STATIC FFmpeg (720p30 / 1080p30 / 1080p60)"]
        Validator["FFprobe Stream/Frame Validator & SHA-256 Manifest"]
    end

    subgraph State["4. Durable Local State"]
        Store["Atomic JSON/JSONL Store (STUDIO_DATA_ROOT)"]
        Artifacts["Retained WAVs, Manifests, MP4s & Review Queue"]
    end

    subgraph Publishing["5. Review & Gated Publishing"]
        Gates["Approval Gates (FINAL Render, Rights, Confirmation Token)"]
        OfficialPub["Official TikTok Content Posting API (PKCE + AES-256-GCM)"]
        BrowserPub["Guarded Browser-Assisted Uploader (Headed, No Stealth)"]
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

---

## End-to-End Workflow

| Stage | Mode | Behavior & Safety Boundary |
| --- | --- | --- |
| **1. Discovery & Collection** | Automated (explicit trigger or opt-in schedule) | Extracts public Threads posts and verified replies under native browser RAM/commit guards; persists immutable Bronze captures. |
| **2. Quality Cascade & AI Scoring** | Automated | Applies duplicate/spam rules, evaluates topic and reply usefulness via `Qwen/Qwen3-14B`, and computes 60–90 s candidate subsets. |
| **3. Source Selection & Speech Normalization** | Automated + Human exception review | Builds a 3-layer text session (`originalText`, `displayText`, `spokenText`). Ambiguous abbreviations pause automated drafts for human review. |
| **4. Local TTS & Measured Timeline** | Automated (serialized worker) | Synthesizes 24 kHz WAVs via local Kokoro with chunk checkpoints, validates non-silence via FFprobe, and computes exact scene frames. |
| **5. Rendering & Artifact Verification** | Automated (concurrency 1) | Composites `SPARSE_STATIC` or standard Remotion MP4s and verifies codecs, frame counts, durations, and SHA-256 (`publishable: false`). |
| **6. Human Approval & Publishing** | **Human-Required** | Operator reviews output, approves narration/audio/rights, renders `FINAL`, and submits via Official API, guarded browser preparation, or manual handoff. |

---

## Engineering Highlights

- **Fail-Closed AI Validation & Ledger Accounting:** LLM calls `fsync` a `PENDING` event to `ai-inference-ledger.jsonl` before transport, then log provider usage, reported cost, and post-validation outcomes (`VALIDATED` vs `VALIDATION_FAILED` with redacted output). Unknown source IDs, missing fields, or reasoning-only outputs fail closed without silent repair or retries.
- **Hybrid `SPARSE_STATIC` Rendering:** Profiling ([`docs/production-performance-02.md`](docs/production-performance-02.md), [`docs/production-performance-03.md`](docs/production-performance-03.md)) identified per-frame Chromium DevTools screenshots as ~90% of render latency on constrained hosts. Rendering static card pages once to PNG, mixing audio via Remotion's PCM mixer, closing Chromium, and compositing gameplay in FFmpeg enabled verified 720p30 and 1080p60 exports on low-RAM hardware.
- **Audio Synchronization Fix:** Waveform correlation audits uncovered a 42.7–43 ms AAC offset caused by ADTS intermediates losing priming metadata. Switching to lossless Remotion WAV output followed by direct FFmpeg AAC muxing reduced measured per-clip alignment lag to within ±0.3125 ms.
- **Sequential Resource Guards & Checkpointed Recovery:** Browser collection, Kokoro TTS (`mmap=True` / `assign=True`, sentence-level PCM chunk checkpoints), and rendering share an exclusive worker lock monitored at 250 ms intervals (`256 MiB` physical / `512 MiB` commit emergency stops).
- **Concurrency, Isolation & Guarded Publishing:** Session updates require exact `revision` locks (HTTP `409` on conflict), jobs enforce scoped `requestId` deduplication, Operator mode isolates routes behind a 32+ character bearer token, and browser-assisted publishing uses a visible user-managed profile with separate preparation/Post gates and `UNKNOWN`-state retry locks.

---

## Verified Engineering Results

Every metric below is traceable to local test runs or tracked validation reports. Individual component and single-video results are intentionally separated from unattended batch reliability.

| Validation Area | Measured Result | Scope & Evidence |
| --- | --- | --- |
| **Automated Test Suite** | **672 passing tests across 74 of 75** active Jest suites (1 test fixture in `conversation-public.spec.ts` currently requires an `avatarUrl` field update; 1 legacy Prisma suite excluded) + **56** offline/smoke `.cjs` scripts. | Verified locally (`npm run test -- --runInBand`); Node 22 build/test CI in [`.github/workflows/ci.yml`](.github/workflows/ci.yml). |
| **1080p60 Rendering** | Verified **1080x1920 @ 60 FPS** (`61.500 s`, `3,690` frames, H.264/AAC) generated from a 30 FPS timeline via Operator Harness (`DRAFT_READY`, `MACHINE_VALIDATED`, SHA-256 verified). | Single isolated DRAFT run ([`docs/production-harness-v1.md`](docs/production-harness-v1.md)). |
| **Rendering Speedup (`SPARSE_STATIC`)** | **3.31x** combined speedup (**4.92x** on a 60-frame segment) vs standard per-frame Remotion under matched 720p30 conditions (`0.947–0.973` SSIM, exact PCM/AAC audio hash match). Full 61.5 s 720p30 render completed in **110.975 s** (**16.62 FPS**, `853 MiB` peak working set). | Matched benchmark & single DRAFT acceptance ([`docs/production-performance-03.md`](docs/production-performance-03.md)). |
| **Audio Synchronization** | **0.999994** full MP4-vs-mixer waveform correlation and **±0.3125 ms** sampled per-clip lag on a 37.9 s (1,137-frame) DRAFT MP4, down from 42.7–43 ms prior to the AAC priming fix. | Measured local WAV + MP4 verification ([`docs/media-narration03-render-result.md`](docs/media-narration03-render-result.md), [`docs/studio-ui05-render.md`](docs/studio-ui05-render.md)). |
| **Data Acquisition V3.1** | **66 verified replies** across 5 public roots (`45` direct, `21` nested; `13.2/root` vs `3.3/root` baseline), **0 `UNKNOWN`** cards (down from 101), **23 recommended posts excluded** (0 leaks), `686.45 MiB` min RAM with verified browser cleanup. | Bounded 5-root live test ([`docs/data-acquisition-v31.md`](docs/data-acquisition-v31.md)). |
| **AI Provider & Publishing Verification** | Live `Qwen/Qwen3-14B` run completed **42** sequential requests (`84,768` reserved output tokens, **USD 0.00498** reported cost; 3 invalid schemas failed closed). Guarded publishing passed **23** targeted tests + local Chromium mock upload test (`0` Post clicks during prep). | [`docs/ai-agent01-content-intelligence.md`](docs/ai-agent01-content-intelligence.md), [`docs/restore-tiktok-browser-uploader-acceptance.md`](docs/restore-tiktok-browser-uploader-acceptance.md). Live TikTok posting is **unverified**. |

**Reliability boundary:** These results confirm working end-to-end single-video DRAFT generation and component safety gates. Unattended multi-video autonomous batch production has **not** yet achieved consistent live yield due to natural-language pronunciation ambiguity blocks, occasional LLM schema mismatches on colloquial Vietnamese text, and low-RAM pressure during cold Kokoro TTS starts.

---

## Technology Stack

| Layer | Technologies |
| --- | --- |
| **Backend & APIs** | TypeScript, NestJS 11, Express, `class-validator`, `class-transformer` |
| **Frontend** | React 19, TypeScript, Tailwind CSS 4, `esbuild`, `@remotion/player` |
| **AI & Language Models** | `@huggingface/inference`, `Qwen/Qwen3-14B` (Hugging Face Router) |
| **Data & Persistence** | Atomic local JSON/JSONL store (`STUDIO_DATA_ROOT`), Node `crypto` (SHA-256, AES-256-GCM); Prisma 5 (`postgresql`/`pgvector`) retained only for dormant legacy modules |
| **Multimedia Processing** | Remotion 4.0, FFmpeg/FFprobe (`fluent-ffmpeg`), Python 3, PyTorch, `kokoro-vietnamese`, `soundfile`, `vig2p` |
| **Automation & Integrations** | Puppeteer 24, Official Threads Graph API, Official TikTok Content Posting API, `discord.js` 14 (opt-in adapter) |
| **Testing & CI** | Jest 30, `ts-jest`, `supertest`, ESLint 9, GitHub Actions CI (Node.js 22) |

---

## Getting Started

### Prerequisites

- **Node.js** v20 or v22 LTS (CI uses `22.x`)
- **FFmpeg & FFprobe** on `PATH`
- **Local Chromium / Chrome / Edge** (for public Threads collection and Remotion rendering)
- **Optional (local voice synthesis):** Python 3 with `torch`, `soundfile`, `numpy`, `vig2p`, `kokoro-vietnamese`, and local model/voicepack files

No running PostgreSQL server is required for the active Studio runtime.

### Install, Build, and Run Locally

```bash
# 1. Install backend dependencies and generate Prisma client types (used during nest build)
cd 1_nest_backend
npm install
npx prisma generate

# 2. Install frontend dependencies and build the Studio web UI bundle
cd ../2_Remotion_Video
npm install
npm run studio:build

# 3. Copy environment template and configure optional keys (never commit .env)
cd ../1_nest_backend
cp .env.example .env

# 4. Build and start the loopback Studio backend (no background scraping/AI/TTS on startup)
npm run build
npm run studio:start
```

Open `http://127.0.0.1:3000/studio` in your browser. To preview compositions directly in Remotion Studio, run `npm run dev` inside `2_Remotion_Video`.

### Run Automated Tests

```bash
# Backend offline Jest suite (sequential for low-RAM hosts)
cd 1_nest_backend
npm run test -- --runInBand

# Offline generalization replay (requires pinned local data-engine fixtures)
node -r ts-node/register/transpile-only test/production-generalization.cjs
```

### Configuration and Docker Notes

- Full non-secret environment variables are documented in [`1_nest_backend/.env.example`](1_nest_backend/.env.example); local Kokoro paths may be stored in Git-ignored `1_nest_backend/.studio-data/runtime.local.json`.
- Operator Harness (`/api/studio/operator`) and local Automation (`/api/studio/automation`) require opt-in flags and 32+ character bearer tokens—see [`docs/production-harness-v1.md`](docs/production-harness-v1.md) and [`docs/local-production-automation-v1.md`](docs/local-production-automation-v1.md).
- `docker-compose.yml` and `1_nest_backend/Dockerfile` are legacy Node 18 backend artifacts and do not package the React Studio bundle, Chromium, or Python Kokoro runtime; native local installation is the supported runtime path.

---

## Repository Structure

```text
Tiktok_Automation/
├── 1_nest_backend/              # NestJS 11 API, Data Engine, Speech/Kokoro bridge, Render & Automation
│   ├── src/
│   │   ├── app.module.ts        # Active root module (loads StudioModule only; legacy modules dormant)
│   │   ├── config/              # Startup safety checks and environment loaders
│   │   ├── data-engine/         # Bronze/Silver/Gold store, Threads V3.1 collector, Qwen evaluator & ledger
│   │   ├── studio/              # Studio API, Speech Normalizer V3, Kokoro runtime, Harness, Automation, Publishing
│   │   ├── threads-api/         # Optional Official Meta Threads OAuth & collector
│   │   ├── video-pipeline/      # Shared contracts, deterministic timeline engine, card pagination & sparse capture
│   │   └── modules/             # Dormant legacy workflows + guarded browser uploader driver
│   ├── scripts/                 # Worker bridges (kokoro-studio.py, studio-render.cjs, sparse-render.cjs)
│   ├── prisma/                  # Legacy PostgreSQL/pgvector schema (dormant)
│   └── test/                    # E2E config and 56 offline/browser/replay verification scripts
├── 2_Remotion_Video/            # React 19 Studio Web UI + Remotion 4.0 compositions
│   └── src/
│       ├── studio/              # Web Studio workspaces (Dashboard, Discovery, Data Review, Queue, Editor, Publish)
│       └── video-pipeline/      # SeriousTimelinePreview, ThreadsVisual (Mobile-first & Desktop), AnimatedGif
├── assets/                      # Verified Studio screenshots and rendered preview GIF
├── docs/                        # 69 architecture specs, benchmarks, and operational runbooks
├── .github/workflows/ci.yml     # GitHub Actions CI (Node 22 backend + Remotion Studio build)
├── AGENTS.md                    # Safety boundaries, sequential worker policy, and branch rules
└── LICENSE                      # MIT License
```

---

## Current Status and Roadmap

- **Implemented & Verified:** Loopback NestJS Studio backend with atomic JSON/JSONL persistence; 6-workspace React Web Studio; public Threads V3.1 `PARENT_VERIFIED` acquisition; Hugging Face (`Qwen/Qwen3-14B`) evaluation with JSONL ledger; offline Vietnamese Speech Normalizer V3 and Kokoro TTS chunk checkpointing; Mobile-first/Desktop Threads Cards and `SPARSE_STATIC` 720p30/1080p60 rendering; Operator Harness; local Automation scheduler; and offline-verified publishing gates.
- **Under Active Development:** Hardening structured AI JSON contracts and contextual pronunciation resolution for colloquial Vietnamese; improving recruitment-ad vs. career-discussion filtering and saved-draft recovery; fixing the `conversation-public.spec.ts` `avatarUrl` test fixture and aligning strict cross-workspace `tsc --noEmit` checks in `2_Remotion_Video`.
- **Known Limitations:** Unattended multi-video batch yield is not yet reliable; heavy workers must run sequentially on low-RAM hosts; live TikTok posting remains unverified pending official app approval and live Creator Center selector checks; full-stack containerization is not yet built.
- **Future Improvements:** Full-stack cross-platform packaging (Node, FFmpeg, Chromium, optional TTS), live TikTok publishing verification under approved credentials, and word-level subtitle alignment if requirements expand beyond verbatim Threads cards.

---

## Documentation and License

| Document | Focus |
| --- | --- |
| [`AGENTS.md`](AGENTS.md) | Safety boundaries, sequential execution policy, and repository workflow rules |
| [`1_nest_backend/DORMANT_WORKFLOWS.md`](1_nest_backend/DORMANT_WORKFLOWS.md) | Dormant legacy module list and startup isolation |
| [`docs/data01-foundation.md`](docs/data01-foundation.md) | Bronze/Silver/Gold contracts, deduplication, and deterministic scoring |
| [`docs/data-acquisition-v31.md`](docs/data-acquisition-v31.md) | Public Threads V3.1 SSR/GraphQL extraction and live verification |
| [`docs/ai-agent01-content-intelligence.md`](docs/ai-agent01-content-intelligence.md) | Hugging Face provider integration, bounded 5-tool agent, and live run |
| [`docs/ai-editorial02b-final-script.md`](docs/ai-editorial02b-final-script.md) | Durable JSONL inference ledger, schema checks, and budget guards |
| [`docs/studio-ui05-render.md`](docs/studio-ui05-render.md) | Local MP4 render contract and AAC audio sync correction |
| [`docs/production-performance-03.md`](docs/production-performance-03.md) | `SPARSE_STATIC` rendering design, matched 3.31x benchmark, and 720p30 acceptance |
| [`docs/production-harness-v1.md`](docs/production-harness-v1.md) | Operator HTTP API contract and 1080p60 acceptance |
| [`docs/local-production-automation-v1.md`](docs/local-production-automation-v1.md) | Controlled local automation scheduler, Kokoro checkpoints, and recovery |
| [`docs/studio-publishing-recovery-gates.md`](docs/studio-publishing-recovery-gates.md) | Publishing approval gates, OAuth PKCE, AES-256-GCM vault, and compliance scope |
| [`docs/restore-tiktok-browser-uploader-acceptance.md`](docs/restore-tiktok-browser-uploader-acceptance.md) | Guarded browser-assisted upload architecture and mock verification |
| [`docs/production-generalization-evaluation.md`](docs/production-generalization-evaluation.md) | Pinned dev/holdout offline replay evaluation |

This project is licensed under the MIT License — see [`LICENSE`](LICENSE) for details.
