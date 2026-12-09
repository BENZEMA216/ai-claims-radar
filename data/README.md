# AI Claims Radar — v1 Candidate Pool & Official Blogs Dataset

> Snapshot Date: **2026-12-06** | Discourse Window: **2022-11 to 2026-12**  
> Schema Compliance: Validated against [`../schemas/entities.schema.json`](../schemas/entities.schema.json)

## 1. Files in This Directory

| File | Description | Count |
| --- | --- | ---: |
| `entities.json` | Canonical v1 person-entity pool (`type: "person"`) with late-2026 verified roles, `affiliations_history`, 3-axis `selection_signals`, and verified `primary_channels`. | **109** |
| `entities.csv` | Flat UTF-8 CSV mirror of `entities.json` for rapid spreadsheet review and filtering. | **109** |
| `official_blogs.json` | Core US, China, and Global AI lab & unicorn official blog / release endpoints with live-checked URLs, verified native RSS/Atom feeds (`null` when absent), GitHub alternatives, and acquisition modes. | **25** |
| `README.md` | Methodology, scoring rubric, and dataset count breakdowns. | — |

---

## 2. Selection Methodology & Dynamic Ranking Foundation

This v1 pool is intentionally designed as a broad, high-signal foundation (~100 influential AI individuals + 25 official lab blogs) that downstream pipelines rank dynamically using real extracted claim volume/accuracy combined with **three objective power & attention dimensions** plus a mandatory **Public Discourse Gate**:

1. **Search & Mindshare (`search_mindshare_tier`)**: Public attention and mindshare measured via Google Trends (US/Global) and WeChat Index / Baidu Index (China).
2. **Compute Control (`compute_control_tier`)**: Direct control over frontier training/inference clusters, AI semiconductor supply chains, or hyperscale AI Infra CapEx.
3. **Capital & Wealth Allocation Power (`capital_allocation_tier`)**: Market capitalization, capital raised, sovereign/corporate CapEx budgets, or institutional VC allocation power.
4. **Public Discourse Gate (`public_discourse_gate_passed`)**: Every included entity has verifiable, timestamped public AI predictions, theses, or product promises between **2022-11** and **2026-12**.

### Signal Tier Rubric (`selection_signals`)

| Tier | Search & Mindshare | Compute Control | Capital Allocation |
| --- | --- | --- | --- |
| **`S`** | Global / national household-level AI mindshare | Frontier megacluster, hyperscaler CapEx, or foundry/GPU choke-point | $100B+ market cap / CapEx / flagship megafund |
| **`A`** | Top-tier tech & investor mindshare | Major lab cluster, domestic AI chip lead, or top cloud AI org | $10B–$100B valuation / top-tier VC steward |
| **`B`** | High-signal specialist / developer / policy mindshare | Research lab or startup compute allocation | $1B–$10B valuation / influential specialist fund |
| **`C`** | Niche technical or domain authority | Indirect or modest compute footprint | Early-stage / advisory / modest capital footprint |
| **`N/A`** | — | No direct compute control (e.g., independent analysts, scholars) | No direct institutional capital allocation |

### Priority Tiers (`priority_tier`)
- **`tier1` (32 entities)**: Highest-impact core US, China, and Global AI leaders slated for full historical backfill (2022-11 to 2026-12) and high-frequency refresh.
- **`tier2` (63 entities)**: High-signal frontier architects, star startup founders, top VCs, policy principals, and core analysts for standard scheduled ingestion.
- **`tier3` (14 entities)**: Focused domain specialists, emerging unicorn leaders, and regional/regulatory voices monitored on periodic cadence.

---

## 3. Six Role Archetypes

| Archetype Key | Description | Count |
| --- | --- | ---: |
| `hyperscaler_silicon` | Big Tech CEOs, frontier lab heads, cloud & AI semiconductor/foundry leaders | **25** |
| `frontier_scientist` | Turing/Nobel laureates, lab Chief Scientists, chief model architects & academic pioneers | **24** |
| `star_startup` | Founders & technical leaders across foundation models, AI coding, agents, video, voice & embodied robotics | **28** |
| `top_vc_capital` | Flagship AI venture capitalists, sovereign/mega-fund allocators & startup accelerators | **15** |
| `policy_political` | Heads of state, national AI policy principals, export-control officials & AI governance chairs | **6** |
| `analyst_contrarian` | High-mindshare independent analysts, technical chroniclers, forecasters & prominent LLM skeptics | **11** |
| **Total** | | **109** |

---

## 4. Dataset Breakdowns

### 4.1 Person Entities — Region × Archetype

| Archetype | US | CN | GLOBAL | Total |
| --- | ---: | ---: | ---: | ---: |
| `hyperscaler_silicon` | 13 | 10 | 2 | **25** |
| `frontier_scientist` | 10 | 11 | 3 | **24** |
| `star_startup` | 10 | 15 | 3 | **28** |
| `top_vc_capital` | 9 | 5 | 1 | **15** |
| `policy_political` | 4 | 1 | 1 | **6** |
| `analyst_contrarian` | 9 | 2 | 0 | **11** |
| **Total** | **55** | **44** | **10** | **109** |

### 4.2 Person Entities — Region × Priority Tier

| Priority Tier | US | CN | GLOBAL | Total |
| --- | ---: | ---: | ---: | ---: |
| `tier1` | 16 | 12 | 4 | **32** |
| `tier2` | 34 | 27 | 2 | **63** |
| `tier3` | 5 | 5 | 4 | **14** |
| **Total** | **55** | **44** | **10** | **109** |

### 4.3 Official AI Lab & Company Blogs (`official_blogs.json`)

| Region | Blogs | Verified Native RSS/Atom | `tier1` | `tier2` |
| --- | ---: | ---: | ---: | ---: |
| `US` | 14 | 9 | 9 | 5 |
| `CN` | 10 | 1 (`qwenlm.github.io/blog/index.xml`) | 7 | 3 |
| `GLOBAL` | 1 (Mistral AI) | 0 | 1 | 0 |
| **Total** | **25** | **10** | **17** | **8** |

---

## 5. Late-2026 Role Verification & Acquisition Notes

All roles and affiliations reflect verified **late-2026 (December 2026)** status while preserving `affiliations_history` so historical claims (2022–2026) remain accurately attributed to the entity's role at the time of each statement. Key verified 2025–2026 transitions captured in the dataset include:

- **US & Global**: Jeff Dean co-founding Discovery Loop after 27 years at Google; Demis Hassabis becoming Alphabet Chief Scientist & Chairman of Google DeepMind; Noam Shazeer joining OpenAI; Andrej Karpathy joining Anthropic's pre-training unit (May 2026); Fei-Fei Li becoming AMD EVP & Chief Scientist following AMD's ~$8.2B acquisition of World Labs (Nov 2026); Yann LeCun as Co-founder & Executive Chairman of AMI Labs (Paris); Alexandr Wang leading Meta Superintelligence Labs as Meta CAIO; Anthropic's Nasdaq IPO (`ANT`, Nov 2026); Alfred Lin & Pat Grady as Sequoia Capital Co-Stewards; David Sacks transitioning from White House AI Czar (Mar 2026) to PCAST Co-Chair.
- **China**: Alibaba establishing Alibaba Token Hub (ATH) / Token Foundry under Wu Yongming, Lin Junyang departing Qwen to found Pragmatik Labs (Mar 2026), and Liu Dayiheng taking over as Qwen LLM Project Lead (Sep 2026); Yao Shunyu serving as Tencent Chief AI Scientist leading Hunyuan/Infra/Data; Wu Yonghui & Zhu Wenjia leading ByteDance Seed; Luo Fuli leading Xiaomi MiMo (Level 22); Zhipu AI (`02513.HK`) and MiniMax (`00100.HK`) HKEX IPOs (Jan 2026); Unitree Robotics STAR Market IPO (`688836.SH`, Aug 2026); StepFun naming Yin Qi Chairman alongside CEO Jiang Daxin (Jan 2026); Manus restoring independent operations and raising >$500M at a $4B valuation (Oct 2026); Gai Kun leading spun-off Kling AI.
- **Acquisition Split**:
  - **US / Global**: Native RSS/Atom feeds (10 verified), clean HTML scrapes, GitHub orgs, Substack feeds, and authenticated X (`ego_lite_browser`) / podcast transcripts (`Dwarkesh`, `No Priors`, `Lex Fridman`, `All-In`).
  - **China**: Official GitHub technical releases (`deepseek-ai`, `QwenLM`, `ByteDance-Seed`, `MoonshotAI`, `zai-org`, `MiniMax-AI`, `Tencent-Hunyuan`, `stepfun-ai`, `XiaomiMiMo`), official blogs (`qwen.ai/blog`, `seed.bytedance.com`, `kimi.com/blog/`, `minimax.io/news`, `ernie.baidu.com/blog/`), and high-signal Chinese long-form interview channels (`晚点LatePost`, `暗涌 Waves`, `张小珺商业访谈录`, `极客公园`, `36氪`, `知乎`, `B站`).
