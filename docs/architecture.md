# AI Claims Radar — System Architecture & Engineering Specification

> **Status**: Canonical v1.0 Architecture  
> **As-Of Date**: `2026-12-06`  
> **Tracking Window**: `2022-11-30` (ChatGPT launch) through `2026-12` (rolling forward)  
> **Scope**: US + China (+ select Global) frontier AI labs/official blogs (~20–25) and high-impact AI figures (~100 across 6 archetypes)

---

## 1. Executive Summary

**AI Claims Radar** is an evidence-first, bilingual (EN/ZH) intelligence platform that tracks, verifies, and analyzes public AI predictions, structural theses, and product/safety promises made by leading AI figures and official AI labs across the US and China from late 2022 through late 2026 and beyond.

Instead of hot-take scorekeeping or viral quote snippets stripped of context, AI Claims Radar enforces a **4-Layer Claim Anatomy** on every record:

1. **Layer 1 — Claim / Viewpoint**: Neutral bilingual summary paired with a short Fair-Use verbatim `exact_quote` deterministically verified against an immutable backend raw archive.
2. **Layer 2 — Reasoning & Premises**: Why the speaker believed the claim at the time — itemized `reasoning_premises[]`, causal logic, `certainty_tone`, and `is_contrarian` flag.
3. **Layer 3 — Current Fact (Evidence-First)**: Ground truth as of `as_of_date` (`2026-12-06`), backed by mandatory dated, clickable primary evidence (`fact_evidence[]`).
4. **Layer 4 — Gap Analysis**: Structured verdict (`confirmed` | `partially_confirmed` | `refuted` | `contested` | `pending`), score, `direction_right_timing_wrong` separation, root-cause `gap_analysis`, and standardized `gap_taxonomy[]`.

The system is structured into **3 engineering pillars + 1 infrastructure foundation**:

- **Part 1 — UI Design & Frontend**: Minimalist high-density scorecard, 2x2 Impact-vs-Accuracy Quadrant, Entity Timeline & Stance-Flip tracker, 4-Layer Claim Anatomy inspector, Topic Comparison & Deadline Radar, and Agent-First `llms.txt`/JSON API.
- **Part 2 — Backend Raw Data Acquisition**: Multi-channel ingestion for Official Blogs, US X/Podcasts/Essays, and China Tech Media/Podcasts/Repos into a strictly private immutable raw text archive with SHA-256 integrity hashes and Wayback snapshots.
- **Part 3 — Agent Batch Processing Pipeline**: Four-stage batch pipeline (`Filter` -> `Extract + Verbatim Quote Gate` -> `Cross-Source Dedup` -> `Evidence-First Verification & Gap Analysis`).
- **Infra & Automation**: Private/public storage boundary, scheduled refreshes, deadline-triggered re-verification, archival snapshotting, and CI schema/quote quality gates.

---

## 2. Canonical Data Model & JSON Schemas

All data artifacts conform to five canonical Draft 2020-12 JSON Schemas under [`schemas/`](../schemas/):

| Table | Schema File | Visibility | Role |
| :--- | :--- | :--- | :--- |
| **Entities** | [`entities.schema.json`](../schemas/entities.schema.json) | Public | Tracked AI persons (~100) and official lab/company orgs (~20–25) with 2026 roles, affiliation histories, objective selection metrics, and acquisition channels. |
| **Raw Sources** | [`raw_sources.schema.json`](../schemas/raw_sources.schema.json) | **Metadata Public / Raw File Private** | Immutable registry of fetched raw documents, SHA-256 `content_hash`, `original_url`, `archive_url`, and private `raw_text_path`. |
| **Claims** | [`claims.schema.json`](../schemas/claims.schema.json) | Public | **Layers 1 & 2**: Canonical deduplicated claims, Fair-Use verbatim `exact_quote`, `source_refs[]`, reasoning synthesis, premises, tone, and contrarian flag. |
| **Verifications** | [`verifications.schema.json`](../schemas/verifications.schema.json) | Public | **Layers 3 & 4**: Point-in-time evidence-first facts, dated `fact_evidence[]`, verdict, numeric score, gap analysis, `gap_taxonomy[]`, and review state. |
| **Scorecard Snapshots** | [`scorecard_snapshots.schema.json`](../schemas/scorecard_snapshots.schema.json) | Public | Derived entity rollups: total/resolved counts, strict & directional accuracy, `min_sample_qualified` guardrail, 2x2 coordinates, top gap patterns, and stance-flip counts. |

```mermaid
erDiagram
    ENTITIES ||--o{ RAW_SOURCES : "authors / publishes"
    ENTITIES ||--o{ CLAIMS : "makes"
    RAW_SOURCES ||--o{ CLAIMS : "backs via source_refs[]"
    CLAIMS ||--o{ VERIFICATIONS : "evaluated by (time-series)"
    ENTITIES ||--o{ SCORECARD_SNAPSHOTS : "aggregated into"
    VERIFICATIONS }o--|| SCORECARD_SNAPSHOTS : "rolls up into"

    ENTITIES {
        string id PK
        string type "person | organization"
        string region "US | CN | GLOBAL"
        string archetype
        string priority_tier "tier1 | tier2 | tier3"
        string current_role_2026
        object selection_metrics
        array channels
    }
    RAW_SOURCES {
        string id PK
        string entity_id FK
        string source_type
        string platform
        string published_at
        string original_url
        string archive_url
        string content_hash "SHA-256"
        string raw_text_path "PRIVATE"
        string status
    }
    CLAIMS {
        string id PK
        string entity_id FK
        string claim_type "prediction | thesis | promise"
        string made_at
        string target_deadline
        string exact_quote "Fair-Use verbatim"
        array source_refs
        array reasoning_premises
        string certainty_tone
        boolean is_contrarian
    }
    VERIFICATIONS {
        string id PK
        string claim_id FK
        string as_of_date
        string current_fact_en
        array fact_evidence
        string verdict
        number score "1.0 | 0.5 | 0.0 | null"
        array gap_taxonomy
        boolean direction_right_timing_wrong
        number confidence
        string review_status
    }
    SCORECARD_SNAPSHOTS {
        string id PK
        string entity_id FK
        string as_of_date
        int total_claims
        int resolved_predictions
        number strict_accuracy_rate
        number directional_accuracy_rate
        boolean min_sample_qualified
        array top_gap_patterns
        int stance_flip_count
    }
```

---

## 3. End-to-End System Architecture

```mermaid
flowchart LR
    subgraph P2["Part 2: Backend Raw Data Acquisition (Private Zone)"]
        A1["Official AI Blogs & GitHub Releases\n(RSS / Sitemap / HTTP)"]
        A2["US Figures\n(Ego Lite X / Podcasts / Essays / CFR)"]
        A3["China Figures\n(LatePost / Waves / 36Kr / Podcasts / Mirrors)"]
        RAW[("Private Immutable Raw Archive\nraw/*.md + SHA-256 + raw_sources.json")]
        WB["Wayback Machine\nSnapshotter"]
        A1 --> RAW
        A2 --> RAW
        A3 --> RAW
        RAW -.-> WB
    end

    subgraph P3["Part 3: Agent Batch Processing Pipeline"]
        S1["Stage 1: Signal Filter\nDrop PR fluff & pleasantries"]
        S2["Stage 2: Claim + Reasoning Extractor\n+ 100% Verbatim Quote Gate"]
        S3["Stage 3: Cross-Source Dedup\n& Stance-Flip Linker"]
        S4["Stage 4: Evidence-First Verifier\nLive Evidence -> Verdict -> Gap Taxonomy"]
        S1 --> S2 --> S3 --> S4
    end

    subgraph PUB["Public Structured Store (Fair-Use Only)"]
        DB[("entities + claims + verifications\n+ scorecard_snapshots\n(ZERO full raw text)")]
    end

    subgraph P1["Part 1: UI Design & Agent-First Distribution"]
        UI1["Scorecard & 2x2 Quadrant"]
        UI2["Entity Profile & Timeline"]
        UI3["4-Layer Claim Anatomy"]
        UI4["Topic Matrix & Deadline Radar"]
        API["llms.txt & JSON API"]
    end

    RAW --> S1
    S4 --> DB
    DB --> UI1
    DB --> UI2
    DB --> UI3
    DB --> UI4
    DB --> API
```

---

## 4. Pillar 1 — UI Design & Frontend

### 4.1 Visual Aesthetic & Editorial Principles
- **Architectural Minimalism**: Matte dark canvas (`#0C0C0C` primary, `#141414` elevated surface), sharp `1px` structural hairlines, rectangular high-contrast primary actions, monospace metrics (`IBM Plex Mono`) paired with clean sans typography (`Inter` / Noto Sans SC).
- **Zero Card-in-Card Bloat**: Prefer structured grids, numbered tables, split columns (30:70 detail layout), and restrained semantic status markers over decorative gradients, drop shadows, or colorful pill clutter.
- **Bilingual Parity**: Seamless `ZH / EN` language switch backed natively by `_zh` / `_en` fields across every layer, while preserving `exact_quote` in the speaker's original language (with inline translation toggle).

### 4.2 Core Product Views
1. **Global Scorecard & 2x2 Quadrant (`/`)**:
   - **2x2 Scatter Plot**: X-axis = Composite Impact & Mindshare Score (0–100), Y-axis = Accuracy Rate (toggle between `Strict Accuracy` and `Directional Accuracy`).
   - **Filter Rail**: Region (`All` / `US` / `CN` / `GLOBAL`), Archetype (6 archetypes + Official Labs), Claim Type (`Prediction` / `Thesis` / `Promise`), and Guardrail Toggle (`Qualified Only: resolved >= 5` enabled by default).
   - **Ranked Table**: Entity, 2026 Role, Total Claims, Resolved Count, Strict %, Directional %, Timing-Miss Count, Top Gap Pattern, Stance Flips.
2. **Entity Profile & Chronological Timeline (`/entities/[id]`)**:
   - Header displaying 2026 role, affiliation history timeline (crucial when figures switch labs, e.g., Yann LeCun Meta -> AMI Labs, Alexandr Wang Scale -> Meta), objective selection metrics, and Scorecard summary.
   - Chronological stream (`2022-11` -> `2026-12`) with explicit **Stance Flip** connectors highlighting where a speaker substantively reversed an earlier thesis.
   - Entity-specific **Gap Fingerprint** bar chart showing recurring blind spots (e.g., `timeline_overoptimism` vs `open_source_catchup`).
3. **4-Layer Claim Anatomy (`/claims/[id]`)**:
   - Clean 4-band vertical or 2x2 structured layout:
     - **01 · CLAIM**: Summary + original-language verbatim `exact_quote` + verified source link & Wayback snapshot + `made_at` / `target_deadline`.
     - **02 · REASONING**: Logic synthesis + numbered `reasoning_premises[]` + `certainty_tone` + `is_contrarian`.
     - **03 · CURRENT FACT (`as_of_date`)**: Neutral factual update + clickable dated `fact_evidence[]` cards showing source label, date, and metric/excerpt.
     - **04 · GAP ANALYSIS**: Verdict badge + numeric score + `direction_right_timing_wrong` callout + root-cause diagnosis + `gap_taxonomy[]`.
4. **Topic Comparison & Upcoming Deadlines Radar (`/topics`, `/deadlines`)**:
   - **Topic Matrix**: Compare US vs China leaders side-by-side on high-signal axes (`agi_timeline`, `coding_automation`, `open_vs_closed`, `scaling_laws`, `agents`, `robotics`, `business_model`).
   - **Upcoming Deadlines**: Countdown calendar of `pending` predictions/promises maturing in the next 30/90/365 days, giving readers a live "what comes due next" tracker.
5. **Agent-First Distribution (`/llms.txt`, `/api/v1/*`)**:
   - Machine-readable `llms.txt` index describing available structured endpoints.
   - Clean static/edge-cached JSON endpoints (`/api/v1/entities.json`, `/api/v1/scorecards.json`, `/api/v1/claims/[id].json`, `/api/v1/topics/[slug].json`) exposing ONLY public Fair-Use structured records.

---

## 5. Pillar 2 — Backend Raw Data Acquisition

### 5.1 Acquisition Channels by Ecosystem

| Source Tier | Targets | Primary Acquisition Mode | Challenges & Mitigations |
| :--- | :--- | :--- | :--- |
| **Tier A: Official AI Blogs & Repos (US + CN)** | OpenAI, Anthropic, Google DeepMind, Meta AI, xAI, DeepSeek, Qwen, ByteDance Seed, Zhipu, MiniMax, Moonshot, Mistral (~20–25) | RSS/Atom, XML Sitemaps, clean Python HTTP (`fetch_blog.py`), GitHub Releases/READMEs, HuggingFace model cards | Anti-bot 403s on select marketing sites -> Wayback CDX fallback, GitHub/arXiv official mirrors, or authenticated browser fetch (`ego-browser` / Ego Lite). |
| **Tier B: US Individual Figures (~50–55)** | Personal essays (`darioamodei.com`, `karpathy.github.io`, `paulgraham.com`, Substack), X posts/long-form, Podcasts (Dwarkesh, Lex Fridman, Stratechery, All-In, No Priors), CFR / Congressional testimony | Direct HTTP for essays/Substacks; **Ego Lite** logged-in browser for X timelines; YouTube/Podcast official transcripts; public transcript archives | Paywalled newsletters/podcasts -> rely strictly on public excerpts, official transcripts, or public clips; never bypass paywalls or CAPTCHAs. |
| **Tier C: China Individual Figures (~40–45)** | DeepSeek Liang Wenfeng, GSR Zhu Xiaohu, Moonshot Yang Zhilin, Zhipu Tang Jie/Zhang Peng, Unitree Wang Xingxing, Alibaba Wu Yongming, etc. | High-signal Chinese tech journalism & podcasts: LatePost (晚点), 暗涌 Waves, 36Kr, 极客公园, 张小珺播客, 十字路口, 腾讯新闻/网易/知乎/GitHub/公司官网 | WeChat Official Account (`mp.weixin.qq.com`) anti-scrape & link decay -> prioritize canonical syndication mirrors (36Kr, QQ/163/Sina Tech, Zhihu, official company sites) + immediate Wayback/local immutable Markdown archival. |

### 5.2 Immutable Raw Archive Contract
Every fetched source passes through the same deterministic ingestion contract:
1. Extract clean UTF-8 Markdown preserving headings, timestamps/speaker labels (for transcripts), and verbatim quote boundaries.
2. Compute exact `SHA-256` hex digest (`content_hash`) over the persisted file bytes.
3. Persist full text to the private raw archive (`raw/<source_id>.md`) — **write-once / append-only** (if a live web page is silently edited later, archive a new versioned `source_id` rather than overwriting history).
4. Record structured metadata in `raw_sources.json` (or `raw_sources` table) including `original_url`, `fetched_via`, `published_at`, `content_hash`, `raw_text_path`, and `archive_url` (Wayback Machine snapshot).

---

## 6. Pillar 3 — Agent Batch Data Processing Pipeline

```mermaid
flowchart TD
    IN["Raw Source Markdown\n(raw_sources.raw_text_path)"] --> S1["Stage 1: Signal Filter\nScore claim density & discard pure PR / small talk"]
    S1 -->|Pass| S2["Stage 2: Claim & Reasoning Extractor\nGenerate Layers 1 & 2 (ZH/EN) + exact_quote"]
    S1 -->|Discard| DROP["Log filtered_out in batch manifest"]
    S2 --> GATE{"Deterministic Anti-Hallucination Gate\nverify_quotes.py: 100% substring match?"}
    GATE -->|FAIL| RETRY["Reject & retry extraction with strict span citation\n(max 2 retries -> quarantine)"]
    GATE -->|PASS| S3["Stage 3: Cross-Source Dedup & Stance-Flip Linker\nMerge repeated quotes into source_refs[]; link supersedes_claim_id"]
    S3 --> S4A["Stage 4a: Evidence Retrieval (Evidence-First)\nSearch & fetch dated primary sources as of as_of_date"]
    S4A --> S4B["Stage 4b: Fact Synthesis & Gap Analysis\nWrite Layer 3 facts -> Judge Layer 4 verdict, score, gap_taxonomy"]
    S4B --> AUDIT["CI Schema + URL + Confidence Gate\nLow confidence (<0.7) or contested -> human review queue"]
    AUDIT --> PUB["Publish to Structured Store & Recompute Scorecard Snapshots"]
```

### 6.1 Stage-by-Stage Engineering Contracts

- **Stage 1 — Signal / Noise Filter**:
  - Classifies each raw document/chunk for substantive claim density.
  - Drops generic corporate boilerplate, greetings, hiring posts, and non-falsifiable hype.
  - Keeps: (a) `prediction` (time-bound or falsifiable forecast), (b) `thesis` (structural architectural/economic/competitive argument), (c) `promise` (concrete safety, open-weights, capability, or governance commitment).
- **Stage 2 — Claim + Reasoning Extraction & Verbatim Quote Gate**:
  - Extracts bilingual Layer 1 (`claim_summary_zh/en`, `exact_quote`, `made_at`, `target_deadline`, `topic_tags`) and Layer 2 (`reasoning_summary_zh/en`, `reasoning_premises[]`, `certainty_tone`, `is_contrarian`).
  - **Hard Deterministic Gate (`scripts/verify_quotes.py`)**: Every `exact_quote` MUST match verbatim (exact or whitespace/punctuation-normalized substring) inside its referenced `raw_text_path`. Any mismatch fails the batch automatically — zero synthetic or paraphrased quotes are allowed to enter `claims`.
- **Stage 3 — Cross-Source Deduplication & Stance-Flip Linking**:
  - High-profile figures repeat the same core thesis across multiple podcasts, interviews, and X posts. Stage 3 compares `(entity_id, topic_tags, semantic similarity, time window)` to merge duplicates into one canonical claim record while appending all corroborating `source_refs[]` (preserving earliest `made_at`).
  - Conversely, when the same entity makes an opposing claim on the same `topic_tag` at a later date, Stage 3 links `supersedes_claim_id` and records a candidate **Stance Flip** for verification.
- **Stage 4 — Evidence-First Verification & Gap Analysis**:
  - **Strict Evidence-First Rule**: The verifier agent MUST search, retrieve, and record dated external evidence (`fact_evidence[]` with real verified URLs and concrete metrics) **before** assigning a `verdict` or `score`. Relying solely on parametric model memory is prohibited.
  - **Verdict & Score Mapping**:
    - `confirmed` -> `1.0` (claim/promise materialized within stated scope and timeframe)
    - `partially_confirmed` -> `0.5` (core direction or subset materialized, or met with major caveats/timing slip)
    - `refuted` -> `0.0` (contradicted by dated empirical evidence after deadline or structural falsification)
    - `contested` -> `null` (credible primary sources disagree or benchmark/definition remains genuinely ambiguous)
    - `pending` -> `null` (target deadline lies beyond `as_of_date` and cannot yet be resolved)

### 6.2 Canonical Gap Taxonomy (Layer 4)

Standardized `gap_taxonomy[]` tags enable cross-entity pattern discovery:

| Code | Meaning |
| :--- | :--- |
| `aligned_execution` | Reality closely tracked both claim direction and timeline. |
| `timeline_overoptimism` | Core trajectory happened or is underway, but took materially longer than predicted. |
| `timeline_underestimation` | Breakthrough arrived significantly faster than the speaker anticipated. |
| `capability_overestimate` | Promised autonomous/general capability fell short in production environments. |
| `capability_underestimate` | Skeptic dismissed a capability threshold that models subsequently crossed. |
| `cost_deflation_surprise` | Inference/training cost fell orders of magnitude faster than assumed (e.g., MoE/RL efficiency shocks). |
| `open_source_catchup` | Open-weight models closed the frontier gap faster than proprietary-moat premises assumed. |
| `architecture_shift` | Paradigm pivot (e.g., test-time reasoning RL, MoE, multimodal native) invalidated pre-training-only premises. |
| `commercialization_lag` | Technical capability arrived, but enterprise ROI, workflow integration, or monetization lagged. |
| `distribution_moat_shift` | Value accrued differently across foundation labs, incumbents, or vertical apps than predicted. |
| `enterprise_adoption_friction` | Compliance, reliability, latency, or organizational change slowed real-world deployment. |
| `supply_chain_bottleneck` | Energy, HBM, foundry, or hardware constraints throttled projected scaling. |
| `regulatory_geopolitical_shock` | Export controls, tariffs, antitrust, or policy shifts altered the underlying trajectory. |
| `benchmark_vs_realworld_gap` | Saturated lab benchmarks failed to translate into real-world autonomy or economic substitution. |
| `definition_goalpost_shift` | Claim depended on an ambiguous term (e.g., "AGI", "90% of code") whose definition drifted over time. |
| `premise_invalidated` | One or more explicit Layer 2 premises broke down, cascading into a wrong conclusion. |
| `stance_reversal` | The entity publicly reversed its own earlier commitment or thesis. |
| `premature_to_judge` | Claim remains inside its active horizon; interim evidence is directional only. |

---

## 7. Ranking, Candidate Selection & Statistical Guardrails

### 7.1 Objective Candidate Selection Framework (~100 Figures + ~20–25 Labs)
To avoid subjective media-hype bias, the candidate pool is selected across **6 Role Archetypes** (`hyperscaler_silicon`, `frontier_scientist`, `star_startup`, `top_vc_capital`, `policy_political`, `analyst_contrarian`) plus `official_org`, scored along **3 Objective Power/Attention Dimensions**:

1. **Search & Mindshare**: Normalized Google Trends (US/Global) and WeChat/Baidu Search Index (CN).
2. **Compute Control**: Direct control over frontier training clusters, accelerator silicon supply, or hyperscaler AI CapEx (`tier1`–`tier3`).
3. **Capital & Wealth Allocation Power**: Market cap, venture AUM, primary AI funding deployed, or sovereign/policy capital leverage (`capital_influence_usd_b`).

Plus a mandatory **Public Discourse Gate**: the entity must have verifiable, dated public AI statements within `2022-11` to `2026-12`.

### 7.2 Anti-Distortion Statistical Guardrails

| Risk | Guardrail Enforced in Schema & Rollup Engine |
| :--- | :--- |
| **Small-Sample Illusion** (1/1 = 100%) | `min_sample_qualified` requires `resolved_predictions >= 5` (configurable `min_sample_threshold`). Unqualified entities still get full profile pages and claims, but are visually separated from the main accuracy leaderboard and labeled `unqualified_small_sample`. |
| **Timing Slip vs Wrong Worldview** | Track **both** `strict_accuracy_rate` (mean numeric score on resolved claims) and `directional_accuracy_rate` (crediting `confirmed`, `partially_confirmed`, and `direction_right_timing_wrong = true`), preventing a 6-month timing miss from being conflated with a fundamentally false thesis. |
| **Pending / Contested Pollution** | `pending` and `contested` records MUST carry `score: null` and are excluded from both numerator and denominator of accuracy rates; they are surfaced transparently in `verdict_breakdown`. |
| **Cherry-Picking Bias** | Batch extraction processes complete official posts/interviews rather than hand-picking viral failures. Source coverage count is displayed alongside accuracy on every scorecard. |
| **Quote / Evidence Hallucination** | Dual deterministic gates: (1) 100% verbatim substring check (`verify_quotes.py`) against SHA-256-hashed local raw files; (2) mandatory non-empty external `fact_evidence[]` URLs with dates for every verification. |
| **Low-Confidence Overreach** | Any verification with `confidence < 0.70`, `verdict == "contested"`, or high-profile `refuted` verdict routes to `review_status: "needs_review"` for human audit before publication. |

---

## 8. Infrastructure & Automation

### 8.1 Two-Zone Storage Architecture
- **Zone A — Private Raw Archive (`backend_private`)**:
  - v1 (PoC / Local): Local encrypted disk / private archive directory (`raw/*.md`, ignored from public web builds & public git mirrors).
  - v2 (Production): Private object storage (Cloudflare R2 / S3 with zero public bucket access) keyed by `<source_id>/<content_hash>.md`, indexed by `raw_sources` table in Postgres/Supabase.
- **Zone B — Public Structured Store (`public_fair_use`)**:
  - v1: Validated JSON datasets (`entities.json`, `claims.json`, `verifications.json`, `scorecard_snapshots.json`) compiled into static frontend bundles + `/api/v1/*.json` + `/llms.txt`.
  - v2: Postgres/Supabase public read-only views + CDN-cached JSON APIs and SSR/ISR web app (Next.js / Astro on Vercel or Cloudflare).

### 8.2 Scheduled Automation & Archival Resilience
- **Weekly Official Blog & Repo Crawl**: Poll RSS feeds, sitemaps, and GitHub releases across the ~20–25 official labs; run Stages 1–4 automatically on newly detected posts.
- **Monthly Figure Refresh**: Batch-acquire new podcast transcripts, essays, X posts (via Ego Lite), and China tech media interviews for `tier1` figures first, `tier2/3` quarterly.
- **Deadline-Triggered Re-Verification**: Cron job checks `claims.target_deadline <= today` and `verifications.next_recheck_date <= today`, automatically queueing `pending` claims for Stage 4 re-verification as their deadlines mature.
- **Wayback Machine Snapshotting**: Automatically submit `original_url` to Internet Archive SavePageNow / CDX lookup and persist `archive_url` to protect against link rot and silent post edits (especially critical for Chinese media mirrors and startup blogs).
- **CI Quality Gates**: Every data PR/batch commit runs: (1) Draft 2020-12 `jsonschema` validation across all 5 tables, (2) 100% `verify_quotes.py` verbatim match pass, (3) SHA-256 `content_hash` verification against raw files, (4) `exact_quote` length & Fair-Use compliance check, and (5) foreign-key referential integrity (`entity_id`, `source_id`, `claim_id`).

---

## 9. Copyright, Fair-Use & Compliance Boundary

AI Claims Radar enforces a **hard architectural firewall** between private archival reference data and public transformative commentary:

1. **Private Full Text, Public Excerpts Only**: Full raw articles, transcripts, and essays (`raw_text_path`) are stored exclusively in the private backend archive for deterministic quote verification, deduplication, and auditability. They are **never** served on the website, exposed in public APIs, bundled in `llms.txt`, or committed to public distribution repositories.
2. **Transformative Value**: Public records consist primarily of original analytical work — neutral bilingual claim synthesis, itemized causal premises, independent evidence-backed fact verification, gap taxonomy classification, and longitudinal accuracy statistics.
3. **Strict Fair-Use Quote Cap**: `exact_quote` is strictly limited to the minimal verbatim snippet necessary to substantiate the claim (target <= 280 characters / ~50 words; schema ceiling 1,500 characters for multi-sentence technical definitions), always accompanied by author attribution, publication date, and direct link to `original_url` (plus `archive_url` where available).
4. **Compliant Acquisition**: Respect `robots.txt` for automated crawlers, never defeat paywalls or anti-bot CAPTCHAs, and maintain a clear correction & takedown contact channel for source authors or speakers who wish to supply primary context or request excerpt adjustments.
