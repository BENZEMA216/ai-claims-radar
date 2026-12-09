#!/usr/bin/env python3
"""
compute_insights.py — Reproducible Data-Insights Aggregator for AI Claims Radar.

Reads ONLY the public Fair-Use bundle under `public_bundle/`:
  - claims.json, verifications.json, entities.json, official_blogs.json,
    scorecards.json, metadata.json, recall_benchmark.json, coverage_ledger.json

Computes verified statistics across all 5 editorial insight themes + global summary
and writes `insights/insights_data.json` for downstream chart rendering & open-source reporting.

Usage:
  python3 scripts/compute_insights.py
  python3 scripts/compute_insights.py --bundle-dir public_bundle --out insights/insights_data.json
"""

from __future__ import annotations

import argparse
import json
import math
import statistics
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent

ARCHETYPE_LABELS: Dict[str, Tuple[str, str]] = {
    "frontier_scientist": ("Frontier Scientists", "前沿科学家"),
    "star_startup": ("Star AI Founders", "明星创业者"),
    "official_lab": ("Official AI Labs", "官方实验室"),
    "hyperscaler_silicon": ("Big Tech & Silicon CEOs", "巨头与芯片 CEO"),
    "top_vc_capital": ("Top VCs & Capital", "顶级 VC / 资本"),
    "analyst_contrarian": ("Analysts & Skeptics", "分析师与质疑派"),
    "policy_political": ("Policy & Political", "政界与政策领袖"),
}

CLAIM_TYPE_LABELS: Dict[str, Tuple[str, str]] = {
    "thesis": ("Technical / Structural Thesis", "技术与结构性论断"),
    "prediction": ("Forward Prediction", "前瞻趋势预测"),
    "promise": ("Public Commitment / Promise", "公开承诺 / Flag"),
}

GAP_LABELS: Dict[str, Tuple[str, str]] = {
    "premise_invalidated": ("Core Premise Invalidated", "底层前提失效"),
    "capability_overestimate": ("Capability Overestimated", "能力高估"),
    "timeline_overoptimism": ("Timeline Over-Optimism", "时间表过于乐观"),
    "distribution_moat_shift": ("Distribution / Moat Shift", "护城河与分发剧变"),
    "stance_reversal": ("Public Stance Reversal", "公开立场反转"),
    "benchmark_vs_realworld_gap": ("Benchmark vs Real-World Gap", "跑分与现实落差"),
    "hardware_physics_bottleneck": ("Hardware / Physics Bottleneck", "硬件与物理瓶颈"),
    "regulatory_geopolitical_shock": ("Regulatory / Geopolitical Shock", "监管与地缘冲击"),
    "economics_roi_mismatch": ("Economics / ROI Mismatch", "商业化与 ROI 落差"),
    "open_source_disruption": ("Open-Source Disruption", "开源生态冲击"),
}

TOPIC_LABELS: Dict[str, Tuple[str, str]] = {
    "autonomous_driving": ("Autonomous Driving", "自动驾驶"),
    "consumer_ai": ("Consumer AI", "C 端消费 AI"),
    "frontier_models": ("Frontier Models", "前沿大模型"),
    "agi_timeline": ("AGI Timelines", "AGI 时间表"),
    "business_model": ("Business Models", "商业模式"),
    "open_vs_closed": ("Open vs Closed Source", "开源 vs 闭源"),
    "robotics": ("Robotics", "机器人"),
    "coding_automation": ("Coding Automation", "编程自动化"),
    "embodied_ai": ("Embodied AI", "具身智能"),
    "agents": ("AI Agents", "智能体 Agents"),
    "foundation_models": ("Foundation Models", "基础大模型"),
    "architecture": ("Model Architecture", "底层架构"),
    "developer_tools": ("Developer Tools", "开发者工具"),
    "reinforcement_learning": ("Reinforcement Learning", "强化学习 RL"),
    "scaling_laws": ("Scaling Laws", "缩放定律"),
    "compute_infra": ("Compute & Infra", "算力基础设施"),
    "ai_safety": ("AI Safety", "AI 安全"),
    "us_cn_competition": ("US-China Competition", "中美 AI 竞争"),
    "reasoning_models": ("Reasoning Models", "推理模型"),
    "enterprise_ai": ("Enterprise AI", "企业级 AI"),
    "labor_impact": ("Labor & Jobs", "就业影响"),
    "ai_governance": ("AI Governance", "AI 治理"),
    "multimodal": ("Multimodal", "多模态"),
}

# Curated canonical Theme 4 iconic flip-flops (verified against public_bundle/claims.json)
FLIP_FLOP_SPECS: List[Dict[str, Any]] = [
    {
        "slug": "altman_ads",
        "claim_id": "clm_w5usa_altman_2023_05_no_ad_based_business_model",
        "followup_claim_id": None,
        "entity_id": "ent_sam_altman",
        "before_date": "2023-05",
        "after_date": "2026-02",
        "before_label_en": "Senate: 'No ad-based business model'",
        "before_label_zh": "2023.05 参议院：不搞广告商业模式",
        "after_label_en": "Feb 2026: Launched ChatGPT Ads",
        "after_label_zh": "2026.02 现实：ChatGPT 正式上线广告",
        "direction": "negative_reversal",
    },
    {
        "slug": "robin_open_source",
        "claim_id": "clm_t1cn_robin_2024_04_open_source_falls_behind",
        "followup_claim_id": "clm_t1cn_robin_2025_02_ernie45_open_source_promise",
        "entity_id": "ent_robin_li",
        "before_date": "2024-04",
        "after_date": "2025-02",
        "before_label_en": "Apr 2024: 'Open-source models will fall further behind'",
        "before_label_zh": "2024.04：开源大模型只会越来越落后",
        "after_label_en": "Feb 2025: Reversed course & open-sourced ERNIE 4.5",
        "after_label_zh": "2025.02 反转：文心 4.5 官宣全面开源",
        "direction": "negative_reversal",
    },
    {
        "slug": "yang_open_source",
        "claim_id": "clm_w6cn_yang_2023_10_oss_only_tob_leadgen_not_superapp",
        "followup_claim_id": None,
        "entity_id": "ent_yang_zhilin",
        "before_date": "2023-10",
        "after_date": "2025-07",
        "before_label_en": "Oct 2023: 'Open source is only ToB lead-gen; top models must be closed'",
        "before_label_zh": "2023.10：开源只是 ToB 获客工具，头部必须闭源",
        "after_label_en": "2025–2026: Pivoted to open-weight Kimi K2 / K2.5 flagships",
        "after_label_zh": "2025–2026 反转：Kimi K2/K2.5 旗舰全面转向开源权重",
        "direction": "negative_reversal",
    },
    {
        "slug": "openai_superalignment",
        "claim_id": "clm_openai_2023_07_superalignment_compute",
        "followup_claim_id": None,
        "entity_id": "ent_openai",
        "before_date": "2023-07",
        "after_date": "2024-05",
        "before_label_en": "Jul 2023: Pledged 20% of secured compute to Superalignment",
        "before_label_zh": "2023.07 承诺：未来四年 20% 算力投入超级对齐",
        "after_label_en": "May 2024: Team dissolved <11 months later; co-leads resigned",
        "after_label_zh": "2024.05 现实：不足 11 个月团队解散、双负责人离职",
        "direction": "broken_promise",
    },
    {
        "slug": "lei_jun_ondevice",
        "claim_id": "clm_w6cn_lei_2023_08_lightweight_ondevice_llm_primary",
        "followup_claim_id": None,
        "entity_id": "ent_lei_jun",
        "before_date": "2023-08",
        "after_date": "2025-04",
        "before_label_en": "Aug 2023: 'Won't burn cash on giant cloud models; focus on on-device'",
        "before_label_zh": "2023.08：不做云端超大基座，主力聚焦轻量化本地部署",
        "after_label_en": "2025–2026: Recruited Luo Fuli & went all-in on frontier MiMo cloud LLMs",
        "after_label_zh": "2025–2026 反转：重金挖角罗福莉、重押 MiMo 云端前沿基座",
        "direction": "negative_reversal",
    },
    {
        "slug": "cursor_cloud_agents",
        "claim_id": "clm_w3us2_truell_2024_10_hands_off_not_most_coding",
        "followup_claim_id": "clm_w3us2_truell_2026_02_third_era_cloud_agents",
        "entity_id": "ent_michael_truell",
        "before_date": "2024-10",
        "after_date": "2026-02",
        "before_label_en": "Oct 2024: 'Hands-off autonomous agents won't do most coding'",
        "before_label_zh": "2024.10：完全托管的自治 Agent 不适合大多数编程",
        "after_label_en": "Feb 2026: >1/3 of Cursor's own merged PRs written by cloud agents",
        "after_label_zh": "2026.02 正向反转：Cursor 内部超 1/3 合并 PR 由云端 Agent 完成",
        "direction": "positive_flip",
    },
]

# Curated canonical Theme 5 hottest 2027 ticking deadlines
DEADLINE_2027_SPECS: List[Dict[str, Any]] = [
    {
        "claim_id": "clm_w3us2_truell_2026_02_third_era_cloud_agents",
        "deadline_tag": "2027.02",
        "headline_en": "Majority of dev work done by autonomous cloud agents",
        "headline_zh": "绝大多数软件开发将由云端自治 Agent 完成",
    },
    {
        "claim_id": "clm_w6cn_zhangp_2026_03_compute_biggest_12mo_bottleneck",
        "deadline_tag": "2027.03",
        "headline_en": "Compute throughput becomes #1 LLM bottleneck over next 12 months",
        "headline_zh": "智能体并发推理使算力成为未来 12 个月最大瓶颈",
    },
    {
        "claim_id": "clm_w6usb_hassabis_2025_04_robotics_breakthrough_couple_years",
        "deadline_tag": "2027.04",
        "headline_en": "General-purpose robotics breakthrough within 1–2 years",
        "headline_zh": "通用机器人将在一两年内迎来突破性时刻",
    },
    {
        "claim_id": "clm_w6cn_liang_2026_05_domestic_chip_ecosystem_1yr",
        "deadline_tag": "2027.05",
        "headline_en": "Domestic AI chip ecosystem visibly erodes NVIDIA CUDA moat in 1 year",
        "headline_zh": "一年内国产芯片生态成熟落地、明显削弱英伟达 CUDA 护城河",
    },
    {
        "claim_id": "clm_w6usa_musk_2025_10_ai5_10x_perf_per_dollar",
        "deadline_tag": "2027.06",
        "headline_en": "Tesla AI5 chip delivers 10x perf-per-dollar & 2–3x perf-per-watt",
        "headline_zh": "特斯拉自研 AI5 芯片实现每美元 10 倍、每瓦 2–3 倍性能",
    },
    {
        "claim_id": "clm_w5cn_zhu_2026_09_coding_margin_erodes_general_agent_survives",
        "deadline_tag": "2027.09",
        "headline_en": "60–70% frontier/coding API gross margins collapse under open competition",
        "headline_zh": "前沿模型与编程 API 的 60%–70% 高毛利将在开源竞争下崩塌",
    },
]

BONUS_2027_CLAIM_IDS: List[str] = [
    "clm_w9cn_luofuli_2026_04_1t_entry_ticket_3_1_1_gpu_ratio",
]


def _pearson_r(xs: Sequence[float], ys: Sequence[float]) -> float:
    n = len(xs)
    if n < 2:
        return 0.0
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = math.sqrt(sum((x - mx) ** 2 for x in xs))
    dy = math.sqrt(sum((y - my) ** 2 for y in ys))
    if dx == 0.0 or dy == 0.0:
        return 0.0
    return num / (dx * dy)


def _mean_score_pct(verif_list: Sequence[Dict[str, Any]]) -> Optional[float]:
    scores = [float(v["score"]) for v in verif_list if v.get("score") is not None]
    if not scores:
        return None
    return round(sum(scores) / len(scores) * 100.0, 1)


def _build_entity_directory(
    entities: Sequence[Dict[str, Any]],
    official_blogs: Sequence[Dict[str, Any]],
    claims: Sequence[Dict[str, Any]],
) -> Dict[str, Dict[str, Any]]:
    emap: Dict[str, Dict[str, Any]] = {}
    for e in entities:
        emap[str(e["id"])] = dict(e)
    for b in official_blogs:
        oid = str(b["org_entity_id"])
        if oid not in emap:
            emap[oid] = {
                "id": oid,
                "name_en": b.get("name_en", oid),
                "name_zh": b.get("name_zh", b.get("name_en", oid)),
                "region": b.get("region", "GLOBAL"),
                "archetype": "official_lab",
                "type": "organization",
                "priority_tier": b.get("priority_tier", "tier2"),
                "primary_org": b.get("name_en", oid),
            }
    missing = sorted({str(c["entity_id"]) for c in claims if str(c["entity_id"]) not in emap})
    if missing:
        raise RuntimeError(f"Unresolved entity_ids in public_bundle/claims.json: {missing}")
    return emap


def compute_insights(bundle_dir: Path) -> Dict[str, Any]:
    claims = json.loads((bundle_dir / "claims.json").read_text(encoding="utf-8"))
    verifs = json.loads((bundle_dir / "verifications.json").read_text(encoding="utf-8"))
    entities = json.loads((bundle_dir / "entities.json").read_text(encoding="utf-8"))
    official_blogs = json.loads((bundle_dir / "official_blogs.json").read_text(encoding="utf-8"))
    scorecards = json.loads((bundle_dir / "scorecards.json").read_text(encoding="utf-8"))
    metadata = json.loads((bundle_dir / "metadata.json").read_text(encoding="utf-8"))
    recall_benchmark = json.loads((bundle_dir / "recall_benchmark.json").read_text(encoding="utf-8"))
    coverage_ledger = json.loads((bundle_dir / "coverage_ledger.json").read_text(encoding="utf-8"))

    emap = _build_entity_directory(entities, official_blogs, claims)
    cmap = {str(c["id"]): c for c in claims}
    vmap = {str(v["claim_id"]): v for v in verifs}
    sc_map = {str(s["entity_id"]): s for s in scorecards}

    resolved_pairs: List[Tuple[Dict[str, Any], Dict[str, Any]]] = []
    for c in claims:
        v = vmap[str(c["id"])]
        if v.get("score") is not None:
            resolved_pairs.append((c, v))

    # Qualified >= 5 scorecards & median accuracy
    qualified_scs = [s for s in scorecards if s.get("min_sample_qualified")]
    core_scs = [s for s in scorecards if int(s.get("resolved_predictions", 0)) >= 10]
    early_scs = [s for s in scorecards if int(s.get("resolved_predictions", 0)) < 5]
    qual_rates = [float(s["strict_accuracy_rate"]) * 100.0 for s in qualified_scs if s.get("strict_accuracy_rate") is not None]
    core_rates = [float(s["strict_accuracy_rate"]) * 100.0 for s in core_scs if s.get("strict_accuracy_rate") is not None]
    qualified_median_pct = round(statistics.median(qual_rates), 1) if qual_rates else 0.0
    qualified_mean_pct = round(statistics.mean(qual_rates), 1) if qual_rates else 0.0
    core_median_pct = round(statistics.median(core_rates), 1) if core_rates else 0.0

    vb = metadata["counts"]["verdict_breakdown"]
    global_summary: Dict[str, Any] = {
        "as_of_date": metadata["as_of_date"],
        "total_claims": len(claims),
        "resolved_claims": len(resolved_pairs),
        "confirmed": vb["confirmed"],
        "partially_confirmed": vb["partially_confirmed"],
        "refuted": vb["refuted"],
        "pending": vb["pending"],
        "contested": vb["contested"],
        "scored_entities": len(scorecards),
        "qualified_entities": len(qualified_scs),
        "core_entities": len(core_scs),
        "mid_entities": len(qualified_scs) - len(core_scs),
        "early_entities": len(early_scs),
        "quadrant_median_anchor_pct": 68.0,
        "core_25_median_accuracy_pct": core_median_pct,
        "qualified_median_accuracy_pct": qualified_median_pct,
        "qualified_mean_accuracy_pct": qualified_mean_pct,
        "overall_strict_accuracy_pct": _mean_score_pct([v for _, v in resolved_pairs]),
        "tier1_qualified": recall_benchmark["tier1_coverage"]["qualified_tier1_persons"],
        "tier1_total": recall_benchmark["tier1_coverage"]["total_tier1_persons"],
        "iconic_recall_pct": recall_benchmark["iconic_recall"]["recall_pct"],
        "iconic_recall_captured": recall_benchmark["iconic_recall"]["captured"],
        "iconic_recall_eligible": recall_benchmark["iconic_recall"]["policy_eligible"],
        "doc_recall_pct": recall_benchmark["document_extraction_recall"]["recall_pct"],
        "doc_recall_captured": recall_benchmark["document_extraction_recall"]["captured"],
        "doc_recall_eligible": recall_benchmark["document_extraction_recall"]["total_gold_eligible"],
        "round3_human_precision_pct": 83.0,
        "precision_curve": [
            {"round": r["round"], "audited": r["audited_claims"], "accuracy_pct": r["accuracy_pct"]}
            for r in recall_benchmark["precision_history"]["rounds"]
        ],
        "active_official_labs": coverage_ledger["summary"]["active_official_labs"],
        "catalog_official_labs": coverage_ledger["summary"]["catalog_official_labs"],
        "total_raw_docs_scanned": coverage_ledger["summary"]["total_raw_docs_scanned"],
        "year_counts": coverage_ledger["year_counts"],
    }

    # ------------------------------------------------------------------
    # THEME 1: Archetype Hierarchy, Loudness Penalty, Promise Tax, Contrarian
    # ------------------------------------------------------------------
    by_arch: Dict[str, List[Tuple[Dict[str, Any], Dict[str, Any]]]] = defaultdict(list)
    for c, v in resolved_pairs:
        arch = str(emap[str(c["entity_id"])].get("archetype") or "official_lab")
        by_arch[arch].append((c, v))

    archetype_rows: List[Dict[str, Any]] = []
    for arch, pairs in by_arch.items():
        acc = _mean_score_pct([v for _, v in pairs]) or 0.0
        conf_n = sum(1 for _, v in pairs if v["verdict"] == "confirmed")
        pc_n = sum(1 for _, v in pairs if v["verdict"] == "partially_confirmed")
        ref_n = sum(1 for _, v in pairs if v["verdict"] == "refuted")
        # Pick top 3 representative entity_ids in this archetype by resolved volume
        ent_counts = Counter(str(c["entity_id"]) for c, _ in pairs)
        rep_entities = [eid for eid, _ in ent_counts.most_common(3)]
        en_lbl, zh_lbl = ARCHETYPE_LABELS.get(arch, (arch, arch))
        archetype_rows.append(
            {
                "archetype": arch,
                "label_en": en_lbl,
                "label_zh": zh_lbl,
                "resolved_n": len(pairs),
                "strict_accuracy_pct": acc,
                "confirmed": conf_n,
                "partially_confirmed": pc_n,
                "refuted": ref_n,
                "refuted_rate_pct": round(ref_n / len(pairs) * 100.0, 1),
                "representative_entity_ids": rep_entities,
            }
        )
    archetype_rows.sort(key=lambda r: (-r["strict_accuracy_pct"], -r["resolved_n"]))

    # Loudness Penalty across qualified >=5 entities
    volume_buckets_spec = [
        ("5_9", "5–9 calls", "5–9 条", 5, 9),
        ("10_14", "10–14 calls", "10–14 条", 10, 14),
        ("15_plus", "15+ calls", "15+ 条", 15, 999),
    ]
    volume_buckets: List[Dict[str, Any]] = []
    for key, en_l, zh_l, lo, hi in volume_buckets_spec:
        grp = [
            s for s in qualified_scs
            if lo <= int(s["resolved_predictions"]) <= hi and s.get("strict_accuracy_rate") is not None
        ]
        rates = [float(s["strict_accuracy_rate"]) * 100.0 for s in grp]
        volume_buckets.append(
            {
                "bucket": key,
                "label_en": en_l,
                "label_zh": zh_l,
                "entity_count": len(grp),
                "mean_accuracy_pct": round(statistics.mean(rates), 1) if rates else 0.0,
                "median_accuracy_pct": round(statistics.median(rates), 1) if rates else 0.0,
                "entity_ids": [str(s["entity_id"]) for s in sorted(grp, key=lambda x: -int(x["resolved_predictions"]))],
            }
        )
    xs_vol = [float(s["resolved_predictions"]) for s in qualified_scs if s.get("strict_accuracy_rate") is not None]
    ys_acc = [float(s["strict_accuracy_rate"]) * 100.0 for s in qualified_scs if s.get("strict_accuracy_rate") is not None]
    pearson_vol_acc = round(_pearson_r(xs_vol, ys_acc), 3)

    # Promise Tax: claim_type breakdown
    by_type: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for c, v in resolved_pairs:
        by_type[str(c.get("claim_type") or "thesis")].append(v)
    claim_type_rows: List[Dict[str, Any]] = []
    for ct in ("thesis", "prediction", "promise"):
        vs = by_type.get(ct, [])
        ref_n = sum(1 for v in vs if v["verdict"] == "refuted")
        conf_n = sum(1 for v in vs if v["verdict"] == "confirmed")
        pc_n = sum(1 for v in vs if v["verdict"] == "partially_confirmed")
        en_l, zh_l = CLAIM_TYPE_LABELS[ct]
        claim_type_rows.append(
            {
                "claim_type": ct,
                "label_en": en_l,
                "label_zh": zh_l,
                "resolved_n": len(vs),
                "strict_accuracy_pct": _mean_score_pct(vs) or 0.0,
                "confirmed": conf_n,
                "partially_confirmed": pc_n,
                "refuted": ref_n,
                "refuted_rate_pct": round(ref_n / len(vs) * 100.0, 1) if vs else 0.0,
            }
        )

    # Contrarian vs Mainstream
    contrarian_vs = [v for c, v in resolved_pairs if c.get("is_contrarian")]
    mainstream_vs = [v for c, v in resolved_pairs if not c.get("is_contrarian")]
    contrarian_split = {
        "contrarian": {
            "resolved_n": len(contrarian_vs),
            "strict_accuracy_pct": _mean_score_pct(contrarian_vs) or 0.0,
            "refuted_rate_pct": round(
                sum(1 for v in contrarian_vs if v["verdict"] == "refuted") / len(contrarian_vs) * 100.0, 1
            ) if contrarian_vs else 0.0,
        },
        "mainstream": {
            "resolved_n": len(mainstream_vs),
            "strict_accuracy_pct": _mean_score_pct(mainstream_vs) or 0.0,
            "refuted_rate_pct": round(
                sum(1 for v in mainstream_vs if v["verdict"] == "refuted") / len(mainstream_vs) * 100.0, 1
            ) if mainstream_vs else 0.0,
        },
    }

    theme1 = {
        "archetypes": archetype_rows,
        "loudness_penalty": {
            "qualified_n": len(qualified_scs),
            "pearson_r": pearson_vol_acc,
            "buckets": volume_buckets,
        },
        "promise_tax": claim_type_rows,
        "contrarian_vs_mainstream": contrarian_split,
    }

    # ------------------------------------------------------------------
    # THEME 2: Topic Graveyard vs Sure Bets + US vs China Specialization
    # ------------------------------------------------------------------
    by_region: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    by_topic: Dict[str, List[Tuple[Dict[str, Any], Dict[str, Any]]]] = defaultdict(list)
    for c, v in resolved_pairs:
        reg = str(emap[str(c["entity_id"])].get("region") or "GLOBAL").upper()
        by_region[reg].append(v)
        for tag in c.get("topic_tags") or []:
            by_topic[str(tag)].append((c, v))

    region_overall = {
        reg: {
            "resolved_n": len(by_region[reg]),
            "strict_accuracy_pct": _mean_score_pct(by_region[reg]) or 0.0,
            "confirmed": sum(1 for v in by_region[reg] if v["verdict"] == "confirmed"),
            "partially_confirmed": sum(1 for v in by_region[reg] if v["verdict"] == "partially_confirmed"),
            "refuted": sum(1 for v in by_region[reg] if v["verdict"] == "refuted"),
        }
        for reg in ("CN", "US", "GLOBAL")
        if by_region.get(reg)
    }

    all_topics: List[Dict[str, Any]] = []
    for tag, pairs in by_topic.items():
        if len(pairs) < 8:
            continue
        us_vs = [v for c, v in pairs if str(emap[str(c["entity_id"])].get("region") or "").upper() == "US"]
        cn_vs = [v for c, v in pairs if str(emap[str(c["entity_id"])].get("region") or "").upper() == "CN"]
        en_l, zh_l = TOPIC_LABELS.get(tag, (tag.replace("_", " ").title(), tag))
        all_topics.append(
            {
                "topic": tag,
                "label_en": en_l,
                "label_zh": zh_l,
                "resolved_n": len(pairs),
                "strict_accuracy_pct": _mean_score_pct([v for _, v in pairs]) or 0.0,
                "refuted_rate_pct": round(
                    sum(1 for _, v in pairs if v["verdict"] == "refuted") / len(pairs) * 100.0, 1
                ),
                "us_n": len(us_vs),
                "us_accuracy_pct": _mean_score_pct(us_vs),
                "cn_n": len(cn_vs),
                "cn_accuracy_pct": _mean_score_pct(cn_vs),
            }
        )
    all_topics.sort(key=lambda t: (t["strict_accuracy_pct"], -t["resolved_n"]))
    topic_by_name = {t["topic"]: t for t in all_topics}

    graveyard_order = [
        "autonomous_driving",
        "consumer_ai",
        "frontier_models",
        "agi_timeline",
        "business_model",
        "open_vs_closed",
    ]
    sure_bets_order = [
        "reinforcement_learning",
        "developer_tools",
        "architecture",
        "foundation_models",
        "agents",
        "embodied_ai",
        "coding_automation",
        "robotics",
    ]
    us_cn_pairs_order = [
        "reinforcement_learning",
        "architecture",
        "coding_automation",
        "agents",
        "open_vs_closed",
        "robotics",
        "embodied_ai",
        "autonomous_driving",
        "business_model",
    ]

    theme2 = {
        "region_overall": region_overall,
        "graveyard_topics": [topic_by_name[t] for t in graveyard_order if t in topic_by_name],
        "sure_bet_topics": [topic_by_name[t] for t in sure_bets_order if t in topic_by_name],
        "us_vs_cn_specialization": [topic_by_name[t] for t in us_cn_pairs_order if t in topic_by_name],
        "all_topics_min8": all_topics,
    }

    # ------------------------------------------------------------------
    # THEME 3: Why 246 Predictions Failed + Strict->Directional Dumbbell
    # ------------------------------------------------------------------
    missed_verifs = [v for _, v in resolved_pairs if v["verdict"] in ("refuted", "partially_confirmed")]
    gap_counter: Counter[str] = Counter()
    for v in missed_verifs:
        for code in set(v.get("gap_taxonomy") or []):
            if code and code not in ("premature_to_judge", "accurate_premise"):
                gap_counter[str(code)] += 1

    failure_causes: List[Dict[str, Any]] = []
    denom_missed = len(missed_verifs) or 1
    for code, cnt in gap_counter.most_common(10):
        en_l, zh_l = GAP_LABELS.get(code, (code.replace("_", " ").title(), code))
        failure_causes.append(
            {
                "taxonomy_code": code,
                "label_en": en_l,
                "label_zh": zh_l,
                "count": cnt,
                "share_of_missed_pct": round(cnt / denom_missed * 100.0, 1),
            }
        )

    dumbbell_rows: List[Dict[str, Any]] = []
    for sc in qualified_scs:
        s_acc = sc.get("strict_accuracy_rate")
        d_acc = sc.get("directional_accuracy_rate")
        if s_acc is None or d_acc is None:
            continue
        s_pct = round(float(s_acc) * 100.0, 1)
        d_pct = round(float(d_acc) * 100.0, 1)
        gap_pp = round(d_pct - s_pct, 1)
        if gap_pp <= 0.0:
            continue
        eid = str(sc["entity_id"])
        ent = emap[eid]
        dumbbell_rows.append(
            {
                "entity_id": eid,
                "name_en": ent.get("name_en", eid),
                "name_zh": ent.get("name_zh", ent.get("name_en", eid)),
                "region": ent.get("region", "GLOBAL"),
                "resolved_predictions": int(sc["resolved_predictions"]),
                "strict_accuracy_pct": s_pct,
                "directional_accuracy_pct": d_pct,
                "timing_gap_pp": gap_pp,
                "strict_rounded_pct": int(round(s_pct)),
                "directional_rounded_pct": int(round(d_pct)),
                "gap_rounded_pp": int(round(gap_pp)),
            }
        )
    dumbbell_rows.sort(key=lambda r: (-r["timing_gap_pp"], -r["resolved_predictions"], r["entity_id"]))

    theme3 = {
        "missed_total": len(missed_verifs),
        "refuted_count": sum(1 for v in missed_verifs if v["verdict"] == "refuted"),
        "partially_confirmed_count": sum(1 for v in missed_verifs if v["verdict"] == "partially_confirmed"),
        "failure_causes": failure_causes,
        "timing_dumbbell_leaders": dumbbell_rows[:12],
    }

    # ------------------------------------------------------------------
    # THEME 4: 6 Iconic Verified Position Reversals / Flip-Flops
    # ------------------------------------------------------------------
    flip_flops: List[Dict[str, Any]] = []
    for spec in FLIP_FLOP_SPECS:
        cid = spec["claim_id"]
        if cid not in cmap:
            raise RuntimeError(f"Theme 4 flip-flop claim_id not found: {cid}")
        c = cmap[cid]
        v = vmap[cid]
        ent = emap[str(c["entity_id"])]
        followup = None
        if spec.get("followup_claim_id") and spec["followup_claim_id"] in cmap:
            fc = cmap[spec["followup_claim_id"]]
            fv = vmap[spec["followup_claim_id"]]
            followup = {
                "claim_id": fc["id"],
                "made_at": fc["made_at"],
                "verdict": fv["verdict"],
                "exact_quote": fc["exact_quote"],
                "claim_summary_en": fc["claim_summary_en"],
                "claim_summary_zh": fc["claim_summary_zh"],
            }
        flip_flops.append(
            {
                "slug": spec["slug"],
                "direction": spec["direction"],
                "claim_id": c["id"],
                "entity_id": c["entity_id"],
                "name_en": ent.get("name_en", c["entity_id"]),
                "name_zh": ent.get("name_zh", ent.get("name_en", c["entity_id"])),
                "region": ent.get("region", "GLOBAL"),
                "made_at": c["made_at"],
                "verdict": v["verdict"],
                "score": v["score"],
                "before_date": spec["before_date"],
                "after_date": spec["after_date"],
                "before_label_en": spec["before_label_en"],
                "before_label_zh": spec["before_label_zh"],
                "after_label_en": spec["after_label_en"],
                "after_label_zh": spec["after_label_zh"],
                "exact_quote": c["exact_quote"],
                "claim_summary_en": c["claim_summary_en"],
                "claim_summary_zh": c["claim_summary_zh"],
                "current_fact_en": v["current_fact_en"],
                "current_fact_zh": v["current_fact_zh"],
                "followup": followup,
            }
        )

    # ------------------------------------------------------------------
    # THEME 5: 6 Hottest 2027 Ticking Deadlines
    # ------------------------------------------------------------------
    def _build_deadline_entry(spec_or_cid: Any) -> Dict[str, Any]:
        if isinstance(spec_or_cid, str):
            cid = spec_or_cid
            c = cmap[cid]
            ddl = str(c.get("target_deadline") or "")
            tag = ddl[:7].replace("-", ".") if len(ddl) >= 7 else ddl
            h_en = c["claim_summary_en"]
            h_zh = c["claim_summary_zh"]
        else:
            cid = spec_or_cid["claim_id"]
            c = cmap[cid]
            tag = spec_or_cid["deadline_tag"]
            h_en = spec_or_cid["headline_en"]
            h_zh = spec_or_cid["headline_zh"]
        v = vmap[cid]
        ent = emap[str(c["entity_id"])]
        sc = sc_map.get(str(c["entity_id"]))
        return {
            "claim_id": c["id"],
            "entity_id": c["entity_id"],
            "name_en": ent.get("name_en", c["entity_id"]),
            "name_zh": ent.get("name_zh", ent.get("name_en", c["entity_id"])),
            "region": ent.get("region", "GLOBAL"),
            "made_at": c["made_at"],
            "target_deadline": c.get("target_deadline"),
            "deadline_tag": tag,
            "verdict": v["verdict"],
            "headline_en": h_en,
            "headline_zh": h_zh,
            "exact_quote": c["exact_quote"],
            "claim_summary_en": c["claim_summary_en"],
            "claim_summary_zh": c["claim_summary_zh"],
            "entity_strict_accuracy_pct": (
                round(float(sc["strict_accuracy_rate"]) * 100.0, 1)
                if sc and sc.get("strict_accuracy_rate") is not None
                else None
            ),
            "entity_resolved_predictions": int(sc["resolved_predictions"]) if sc else 0,
        }

    deadlines_2027 = [_build_deadline_entry(spec) for spec in DEADLINE_2027_SPECS]
    bonus_2027 = [_build_deadline_entry(cid) for cid in BONUS_2027_CLAIM_IDS if cid in cmap]

    # Qualified 42 compact table for Quadrant visual card rendering
    qualified_42_nodes: List[Dict[str, Any]] = []
    for sc in sorted(qualified_scs, key=lambda x: (-int(x["resolved_predictions"]), str(x["entity_id"]))):
        eid = str(sc["entity_id"])
        ent = emap[eid]
        qualified_42_nodes.append(
            {
                "entity_id": eid,
                "name_en": ent.get("name_en", eid),
                "name_zh": ent.get("name_zh", ent.get("name_en", eid)),
                "region": ent.get("region", "GLOBAL"),
                "archetype": ent.get("archetype", "official_lab"),
                "resolved_predictions": int(sc["resolved_predictions"]),
                "total_claims": int(sc["total_claims"]),
                "strict_accuracy_pct": round(float(sc["strict_accuracy_rate"]) * 100.0, 1)
                if sc.get("strict_accuracy_rate") is not None
                else None,
                "directional_accuracy_pct": round(float(sc["directional_accuracy_rate"]) * 100.0, 1)
                if sc.get("directional_accuracy_rate") is not None
                else None,
                "sample_tier": "core_10" if int(sc["resolved_predictions"]) >= 10 else "mid_5_9",
            }
        )

    return {
        "schema_version": "1.0",
        "as_of_date": metadata["as_of_date"],
        "repo_url": "https://github.com/BENZEMA216/ai-claims-radar",
        "global_summary": global_summary,
        "theme1_archetype_loudness_promise": theme1,
        "theme2_topics_and_us_cn": theme2,
        "theme3_failure_causes_and_timing": theme3,
        "theme4_iconic_flip_flops": flip_flops,
        "theme5_2027_deadlines": {
            "featured_6": deadlines_2027,
            "bonus_bets": bonus_2027,
            "total_pending_2027": sum(
                1
                for c in claims
                if str(c.get("target_deadline") or "").startswith("2027")
                and vmap[str(c["id"])]["verdict"] == "pending"
            ),
        },
        "qualified_42_leaderboard": qualified_42_nodes,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Compute verified AI Claims Radar editorial insights JSON.")
    parser.add_argument("--bundle-dir", default=str(REPO_ROOT / "public_bundle"), help="Path to public_bundle/")
    parser.add_argument("--out", default=str(REPO_ROOT / "insights" / "insights_data.json"), help="Output JSON path")
    args = parser.parse_args()

    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    result = compute_insights(Path(args.bundle_dir))
    out_path.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    gs = result["global_summary"]
    t1 = result["theme1_archetype_loudness_promise"]
    t2 = result["theme2_topics_and_us_cn"]
    t3 = result["theme3_failure_causes_and_timing"]
    print(
        f"[OK] Wrote {out_path} | claims={gs['total_claims']} resolved={gs['resolved_claims']} "
        f"entities={gs['scored_entities']} (qualified={gs['qualified_entities']}, median={gs['qualified_median_accuracy_pct']}%)"
    )
    print("  Archetypes:", [(r["archetype"], f"{r['strict_accuracy_pct']}%", r["resolved_n"]) for r in t1["archetypes"]])
    print("  Loudness r:", t1["loudness_penalty"]["pearson_r"], [(b["bucket"], b["mean_accuracy_pct"], b["median_accuracy_pct"], b["entity_count"]) for b in t1["loudness_penalty"]["buckets"]])
    print("  Promise tax:", [(r["claim_type"], f"{r['strict_accuracy_pct']}%", r["resolved_n"], f"ref={r['refuted_rate_pct']}%") for r in t1["promise_tax"]])
    print("  Regions:", {k: (v["strict_accuracy_pct"], v["resolved_n"]) for k, v in t2["region_overall"].items()})
    print("  Top 6 failures:", [(f["taxonomy_code"], f"{f['share_of_missed_pct']}%") for f in t3["failure_causes"][:6]])
    print("  Top 7 timing gaps:", [(d["entity_id"], f"{d['strict_rounded_pct']}%->{d['directional_rounded_pct']}% (+{d['gap_rounded_pp']}pp)") for d in t3["timing_dumbbell_leaders"][:7]])
    print("  Flip-flops:", len(result["theme4_iconic_flip_flops"]), "| 2027 Deadlines:", len(result["theme5_2027_deadlines"]["featured_6"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
