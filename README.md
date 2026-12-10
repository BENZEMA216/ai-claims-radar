# AI Claims Radar · AI 预言雷达

> **Who actually got AI right?** A bilingual (EN / 中文), evidence-first open ledger auditing **815 verbatim public predictions, structural theses, and commitments** from **177 US, China, and Global AI leaders & frontier labs** (2022-11 → 2026-12).
>
> **谁在 AI 时代真正说对了？** 一个中英双语、证据优先的开源基准数据库，逐字核验 2022–2026 年间 **177 位中美及全球 AI 领袖与前沿实验室**的 **815 条公开预言、技术论断与承诺**。

[![Live Interactive Site](https://img.shields.io/badge/Live_Site-GitHub_Pages-1F6A4A?style=flat-square&logo=github)](https://benzema216.github.io/ai-claims-radar/)
![Claims](https://img.shields.io/badge/Verbatim_Claims-815-1F6A4A?style=flat-square)
![Entities](https://img.shields.io/badge/Active_Entities-177_(42_Qualified)-2E5A88?style=flat-square)
![Dual Recall](https://img.shields.io/badge/Dual_Recall-100.0%25_(100%2F100_Iconic_+_49%2F49_Docs)-1F6A4A?style=flat-square)
![Human Precision](https://img.shields.io/badge/Blind_Audit_Precision-83.0%25_(Round_3)-686259?style=flat-square)
![Code License](https://img.shields.io/badge/Code-MIT-blue?style=flat-square)
![Data License](https://img.shields.io/badge/Data-CC_BY_4.0-orange?style=flat-square)

**Live Interactive Explorer · 在线交互网站**: **[https://benzema216.github.io/ai-claims-radar/](https://benzema216.github.io/ai-claims-radar/)** (English) · **[中文版 (`?lang=zh`)](https://benzema216.github.io/ai-claims-radar/?lang=zh)** · **[`llms.txt`](https://benzema216.github.io/ai-claims-radar/llms.txt)** · **[JSON API (`claims.json`)](https://benzema216.github.io/ai-claims-radar/api/claims.json)**

---

![AI Claims Radar — 42 Qualified Leaders Quadrant](insights/charts/x_01_quadrant_en.png)

---

## Key Empirical Findings (As of `2026-12-06`) · 核心数据发现

All statistics below are 100% reproducible via [`python3 scripts/compute_insights.py`](scripts/compute_insights.py) → [`insights/insights_data.json`](insights/insights_data.json).

| Finding / 发现 | Verified Evidence (`n = 610` resolved of `815` total) |
| :--- | :--- |
| **1. Role Accuracy Hierarchy · 职业胜率阶梯** | **Frontier Scientists `73.3%`** (`n=131`) > Star AI Founders `67.8%` (`n=118`) > Official AI Labs `66.7%` (`n=33`) > Big Tech & Silicon CEOs `63.5%` (`n=223`) > Top VCs `59.8%` (`n=56`) > Analysts/Skeptics `59.4%` (`n=32`) > **Policy & Political `47.1%`** (`n=17`). |
| **2. The Loudness Penalty · 发声频率惩罚** | Among the 42 qualified leaders (`≥5` resolved), talking more correlates negatively with accuracy (**Pearson `r = -0.302`**): `5–9` calls average **`70.6%`** (`n=17`) → `10–14` calls **`65.6%`** (`n=20`) → `15+` calls **`55.9%`** (`n=5`). |
| **3. The Promise Tax · 公开承诺税** | Structural **Theses** hit **`71.0%`** (`n=315`) → Forward **Predictions** hit **`62.0%`** (`n=242`) → Public **Promises** drop to **`50.0%`** (`n=53`, with **`41.5%` explicitly refuted**). |
| **4. Contrarian vs. Consensus · 逆向 vs 共识** | Consensus calls score **`68.9%`** (`n=294`) vs. contrarian bets at **`62.5%`** (`n=316`, `31.6%` refuted). |
| **5. Topic Graveyard vs. Sure Bets · 赛道红黑榜** | **Hardest**: Autonomous Driving `31.0%` (`n=21`), Consumer AI `37.5%` (`n=20`), Frontier Models `40.6%` (`n=16`), AGI Timelines `50.0%` (`n=33`). **Sharpest**: Reinforcement Learning `85.0%` (`n=20`), Developer Tools `80.6%` (`n=18`), Architecture `78.1%` (`n=48`), Foundation Models `75.6%` (`n=43`), Agents `72.6%` (`n=95`). |
| **6. US vs. China Domain Specialization · 中美专长错位** | Overall resolved accuracy: **China `68.6%`** (`n=236`) vs **US `64.3%`** (`n=321`) vs **Global `59.4%`** (`n=53`). **US leads** on RL (`94.4%`), Architecture (`92.5%`), Coding Automation (`75.9%`); **China leads** on Embodied AI (`81.6%` vs US `25.0%`), Agents (`81.6%` vs `66.3%`), Robotics (`79.5%` vs `43.8%`), Open vs. Closed (`67.6%` vs `50.0%`), Autonomous Driving (`50.0%` vs `5.6%`). |
| **7. Why 246 Calls Missed · 翻车根因与时间差** | Top failure cause among 246 refuted/partial calls: **Core Premise Invalidated `40.2%`**, Capability Overestimated `22.0%`, Timeline Over-Optimism `19.1%`, Distribution/Moat Shift `19.1%`, Stance Reversal `16.3%`. Forgiving timelines lifts **Elon Musk `26% → 52%` (`+26pp`)**, **Dario Amodei `75% → 94%` (`+19pp`)**, **Mark Zuckerberg `68% → 86%` (`+18pp`)**, **Jeff Dean `86% → 100%` (`+14pp`)**. |

![Role Accuracy, Loudness Penalty & Promise Tax](insights/charts/x_02_role_promise_en.png)

> See all **14 high-resolution visual cards** (8 X/Twitter `16:9` widescreen EN/ZH posters + 6 Xiaohongshu `3:4` Chinese carousel slides) in [`insights/charts/`](insights/charts/).

---

## Methodology & Quality Certification · 方法论与质量认证

### 1. 4-Layer Claim Anatomy · 四层剖析结构
Every single record links four strictly separated layers:
1. **Layer 1 — Claim & Verbatim Quote (`claims.json`)**: Neutral bilingual summary (`claim_summary_en`, `claim_summary_zh`), exact date (`made_at`), target horizon (`target_deadline`), and a Fair-Use verbatim `exact_quote` (`≤ 1,500` chars) deterministically verified against the primary source.
2. **Layer 2 — Reasoning & Premises (`claims.json`)**: Causal synthesis (`reasoning_summary_en/zh`) + explicit `reasoning_premises[]` capturing *why* the speaker made the call at the time, plus `certainty_tone` and `is_contrarian`.
3. **Layer 3 — Dated Evidence-First Fact (`verifications.json`)**: Independent external evidence (`fact_evidence[]` with live HTTP-verified URLs, dates `≤ 2026-12-06`, and quality tiers) synthesized *before* scoring.
4. **Layer 4 — Verdict, Score & Gap Analysis (`verifications.json` & `scorecards.json`)**: Deterministic score mapping (`confirmed=1.0`, `partially_confirmed=0.5`, `refuted=0.0`, `pending/contested=null`), `direction_right_timing_wrong`, canonical `gap_taxonomy[]`, and 3-tier sample-size guardrails (`Core ≥10`, `Mid 5–9`, `Early <5`).

### 2. Seven Ironclad Quality Rules (`R1`–`R7`) · 七条铁律
Codified across `pipeline/stage{1_filter,2_extract,4_verify}.py` and enforced through 4 transparent calibration passes:
- **R1 / R1+**: Zero routine product/model launch PRs, delay excuses, earnings TAM slides, unshipped startup manifestos, or internal corporate governance policy rollouts.
- **R2**: Zero unfalsifiable counterfactual policy advocacy or internal OKR/motivational slogans.
- **R3**: Mandatory independent third-party external verification (never confirm via self-certification alone).
- **R4**: Evaluate contextual speaker intent — no literal gotchas on obvious rhetorical flourish.
- **R5**: Adversarial critic check on `confirmed` calls & anti-softball rigor on failed promises.
- **R6 (Anti-0.5 Hedging)**: Core thesis true → `1.0`, core thesis failed → `0.0`; `partially_confirmed (0.5)` strictly reserved for genuinely split dual-assertions (`8.8%` of total / `11.8%` of resolved).
- **R7 (`R7a` / `R7b`)**: Zero off-topic non-AI corporate claims (e.g., pure battery factories) and zero risk-free present-tense engineering truisms or retrospectives.

### 3. Precision + Recall Dual Certification · 准确率与召回率双认证
- **Blind Human Precision Curve (110 zero-overlap audited claims)**: Round 1 (`50` claims) **`46.0%`** → Round 2 (`30` claims, post-v2) **`63.0%`** → Round 3 (`30` claims, post-v3) **`83.0%`** (all 5 Round 3 findings closed in `calibration_v3_1.json`; fresh 50-claim Round 4 sample ready in `audit_round4_50.json`).
- **Dual `100.0%` Recall**:
  - **External Neutral-Wiki Iconic Recall**: **`100 / 100 (100.0%)`** (`50/50` US/Global, `50/50` CN, `0` missed gaps, `8/8 = 100%` R1/R1+/R2 noise controls excluded).
  - **10-Document Exhaustive Transcript Extraction Recall**: **`49 / 49 (100.0%)`** across 5 US + 5 CN landmark transcripts (`23/23 = 100%` PR/slogan noise rejected).
  - **Tier-1 Coverage**: **`32 / 32 (100.0%)`** Tier-1 AI leaders qualified (`≥5` resolved claims); **`23 / 25`** tracked official lab blogs active.

### 4. Two-Zone Storage Firewall · 双区存储防火墙
For strict copyright & privacy compliance, this public repository contains **ONLY Zone B (Public Fair-Use)** structured analytical records, short verbatim excerpts (`≤ 1,500` chars), public citation/Wayback URLs, and schema-validated scorecards. Full raw third-party articles and private crawler archives remain strictly segregated outside the open-source distribution.

---

## Repository Structure · 目录结构

| Path | Description |
| :--- | :--- |
| `public_bundle/` | Canonical open dataset (`16` files): `claims.json` (815), `verifications.json` (815), `scorecards.json` (177), `entities.json` (177 persons), `official_blogs.json` (25 labs), `recall_benchmark.json`, `coverage_ledger.json`, `calibration_{v2,v3,v3_1,v4_r7}.json`, `audit_round{2_30,3_30,4_50}.json`, `metadata.json`, `llms.txt`. |
| `data/` | Master entity catalog (`entities.json`, `entities.csv`), `official_blogs.json`, and both neutral recall benchmarks (`recall_benchmark_iconic.json`, `recall_benchmark_docs.json`). |
| `schemas/` | Draft 2020-12 JSON Schemas (`entities`, `raw_sources`, `claims`, `verifications`, `scorecard_snapshots`). |
| `insights/` | `insights_data.json` + 14 publication-ready editorial PNG cards in `insights/charts/` (X `16:9` EN/ZH + Xiaohongshu `3:4` ZH). |
| `pipeline/` | Modular 4-stage Python pipeline (`stage1_filter.py`, `stage2_extract.py`, `stage3_dedup.py`, `stage4_verify.py`) codifying Rules R1–R7 & deterministic scorecard rollups. |
| `scripts/` | Reproducible utilities: `compute_insights.py`, `build_public_bundle.py`, `verify_quotes.py`, `fetch_all_blogs.py`, `wayback_archiver.py`, `render_insight_cards.mjs`, `export_oss_repo.py`. |
| `web/` | Next.js 15 + React 19 + Tailwind CSS v3 editorial web application (warm-paper Quadrant leaderboard, Entity Dossiers, Topics, Deadlines Radar, Methodology, Audit Workbench, `/api/*.json` & `/llms.txt`). |
| `tests/` | `test_public_dataset.py` — zero-dependency OSS dataset integrity, Draft 2020-12 schema, and Two-Zone Firewall test suite. |

---

## Quickstart · 快速上手

### 1. Load & Validate the Open Dataset (Python)
```bash
python3 -m pip install jsonschema pytest
python3 scripts/compute_insights.py
python3 -m pytest -v tests/test_public_dataset.py
```

```python
import json

claims = json.loads(open("public_bundle/claims.json", encoding="utf-8").read())
verifs = {v["claim_id"]: v for v in json.loads(open("public_bundle/verifications.json", encoding="utf-8").read())}
scorecards = json.loads(open("public_bundle/scorecards.json", encoding="utf-8").read())

print(f"Loaded {len(claims)} verbatim claims across {len(scorecards)} scored AI entities.")
```

### 2. Explore Online or Run the Interactive Web App (`web/`)
- **Live Site (GitHub Pages)**: **[https://benzema216.github.io/ai-claims-radar/](https://benzema216.github.io/ai-claims-radar/)** (EN) | **[https://benzema216.github.io/ai-claims-radar/?lang=zh](https://benzema216.github.io/ai-claims-radar/?lang=zh)** (中文)

```bash
cd web
npm install
npm run dev
# Opens http://localhost:3000 (EN default, /?lang=zh for Chinese)
```

### 3. AI-Agent / LLM Consumption
- Agent index: [`public_bundle/llms.txt`](public_bundle/llms.txt) (live at [`https://benzema216.github.io/ai-claims-radar/llms.txt`](https://benzema216.github.io/ai-claims-radar/llms.txt))
- Static JSON APIs served under `/api/*.json` (live at `https://benzema216.github.io/ai-claims-radar/api/*.json`): `claims.json`, `verifications.json`, `scorecards.json`, `entities.json`, `official_blogs.json`, `recall_benchmark.json`, `coverage_ledger.json`, `calibration_v4_r7.json`, `metadata.json`.

---

## Contributing · 参与贡献

Found a missing dated prediction, an outdated verdict, or stronger independent primary evidence? See [`CONTRIBUTING.md`](CONTRIBUTING.md) for our bilingual submission guide and ironclad verification standards (`R1`–`R7`).

## License & Citation · 开源协议与引用

- **Code** (`pipeline/`, `scripts/`, `web/`, `tests/`): Licensed under the **MIT License** ([`LICENSE`](LICENSE)).
- **Structured Dataset & Documentation** (`public_bundle/`, `data/`, `schemas/`, `insights/`, `docs/`): Licensed under **Creative Commons Attribution 4.0 International (CC BY 4.0)** ([`LICENSE-DATA`](LICENSE-DATA)). Short verbatim `exact_quote` excerpts are included strictly under Fair Use for scholarly analysis, commentary, and factual verification with direct attribution to original speakers and primary sources.

```bibtex
@misc{ai_claims_radar_2026,
  title        = {AI Claims Radar: A Bilingual Evidence-First Benchmark of Public AI Predictions (2022--2026)},
  author       = {AI Claims Radar Contributors},
  year         = {2026},
  howpublished = {\url{https://github.com/BENZEMA216/ai-claims-radar}},
  note         = {815 verbatim-verified claims across 177 US, China, and Global AI leaders and frontier labs; Dual 100\% Recall certified.}
}
```
