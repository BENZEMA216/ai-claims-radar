#!/usr/bin/env python3
"""
build_public_bundle.py (REC-168 + REC-174) — Two-Zone Storage Firewall & Public Bundle Builder.

Merges public structured tables across:
  - data/entities.json (109 AI figures)
  - data/official_blogs.json (25 US+CN official AI lab blogs)
  - poc/us/, poc/cn/, datasets/tier1_us/, datasets/tier1_cn/ (gracefully including whichever exist)

Enforces 6 hard CI Quality & Compliance Gates before publishing to `public_bundle/`:
  1. Draft 2020-12 JSON Schema validation on every input & output table
  2. Global ID uniqueness (0 duplicates across merged datasets)
  3. Foreign-key referential integrity (`entity_id`, `source_id`, `claim_id`)
  4. 100% deterministic verbatim quote & SHA-256 hash verification (`verify_quotes.py --strict-hash`)
  5. Stage 4 verification consistency (verdict<->score, URL syntax, canonical gap_taxonomy)
  6. Two-Zone Storage Firewall: strips `raw_text_path`, `visibility`, and all private archive fields,
     and post-scans every emitted file to assert ZERO raw full-text blobs leaked into `public_bundle/`.

Outputs:
  - public_bundle/entities.json
  - public_bundle/official_blogs.json
  - public_bundle/claims.json
  - public_bundle/verifications.json
  - public_bundle/scorecards.json
  - public_bundle/metadata.json
  - public_bundle/llms.txt

Usage:
  python3 scripts/build_public_bundle.py
  python3 scripts/build_public_bundle.py --out-dir public_bundle --as-of-date 2026-12-06
"""

from __future__ import annotations

import argparse
import copy
import json
import random
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from jsonschema import Draft202012Validator

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline import (
    DEFAULT_AS_OF_DATE,
    DEFAULT_MIN_SAMPLE_THRESHOLD,
    METHODOLOGY_VERSION,
    SCHEMAS_DIR,
)
from pipeline.stage2_extract import audit_claims_file
from pipeline.stage3_dedup import run_stage3
from pipeline.stage4_verify import (
    check_r6_anti_hedging,
    compute_scorecards,
    validate_verifications_batch,
)

DEFAULT_DATASET_DIRS: Tuple[str, ...] = (
    "poc/us",
    "poc/cn",
    "datasets/tier1_us",
    "datasets/tier1_cn",
)

AUTO_DISCOVERY_ROOTS: Tuple[str, ...] = ("poc", "datasets")

FORBIDDEN_PRIVATE_KEYS: Set[str] = {
    "raw_text_path",
    "raw_text",
    "raw_markdown",
    "full_text",
    "body_markdown",
    "private_path",
    "local_raw_path",
    "visibility",
}

FORBIDDEN_PRIVATE_SUBSTRINGS: Tuple[str, ...] = (
    "\"raw_text_path\"",
    "\"backend_private\"",
    "poc/us/raw/",
    "poc/cn/raw/",
    "datasets/tier1_us/raw/",
    "datasets/tier1_cn/raw/",
    "archive/raw/",
)

FORBIDDEN_RAW_PATH_RE = re.compile(r"(?:poc|datasets|archive)/[A-Za-z0-9_./-]*/raw/")

FAIR_USE_QUOTE_CEILING = 1500

ROUND2_SAMPLE_SEED = 20261208
ROUND2_SAMPLE_SIZE = 30
ROUND3_SAMPLE_SEED = 20261209
ROUND3_SAMPLE_SIZE = 30
ROUND4_SAMPLE_SEED = 2026120905
ROUND4_SAMPLE_SIZE = 50
WAVE5_7_SHARD_PREFIXES: Tuple[str, ...] = (
    "datasets/wave5_",
    "datasets/wave6_",
    "datasets/wave7_",
)
WAVE5_9_SHARD_PREFIXES: Tuple[str, ...] = (
    "datasets/wave5_",
    "datasets/wave6_",
    "datasets/wave7_",
    "datasets/wave9_",
)

# Exact 50 Round 1 human-audited claim IDs (strictly excluded from Round 2 sample)
ROUND1_AUDIT_50_IDS: Tuple[str, ...] = (
    "clm_w3us2_rauch_2025_08_more_code_than_history",
    "clm_w3ab_altman_2025_02_no_standalone_o3",
    "clm_w3ab_trump_2025_01_deepseek_spend_less",
    "clm_t1cn_kaifu_2024_10_never_abandon_pretraining",
    "clm_w2ussci_son_2024_07_choose_arm_over_nvidia",
    "clm_t1cn_robin_2024_03_no_more_programmers",
    "clm_w2cn_ma_2023_05_no_rush_lightbulb",
    "clm_w3ab_meta_2022_11_galactica_science_interface",
    "clm_w3cn2_zhu_2026_12_reject_distillation",
    "clm_w3us2_sacks_2026_06_fda_for_ai_lose_to_china",
    "clm_dario_2026_01_claude_constitution_2026",
    "clm_w2usexec_su_2025_06_open_ai_ecosystem",
    "clm_w2lab_deepmind_2025_05_alphaevolve_algo_discovery",
    "clm_w3us2_cook_2025_05_siri_high_quality_bar",
    "clm_t1cn_kaifu_2025_04_only_three_cn_base_models",
    "clm_w2cn_liangrb_2025_02_intelligence_ceiling_and_wearables",
    "clm_deepseek_2024_12_v3_training_efficiency",
    "clm_t1cn_zhangp_2024_11_gui_agent_consumer_maturity_2025",
    "clm_w3cn2_shen_2024_10_enterprise_agent_wisdom",
    "clm_w3blog_apple_2024_10_gsm_symbolic_fragility",
    "clm_t1cn_yan_2024_07_bigtech_vs_startup_9_to_1",
    "clm_w3us2_tan_2024_06_open_source_risks_overblown",
    "clm_w3us2_wu_2024_03_devin_autonomous_swe",
    "clm_w2lab_meta_2024_02_vjepa_world_models",
    "clm_w2ussci_lecun_2023_12_open_source_repository",
    "clm_t1cn_wangxc_2023_04_gpt35_and_china_best",
    "clm_w3ab_nadella_2023_02_bing_make_google_dance",
    "clm_w2lab_deepseek_2026_09_v41flash_asymmetric",
    "clm_w3cn2_zhoubw_2026_07_steam_engine_factory",
    "clm_w2ussci_feifei_2025_10_universities_open_science",
    "clm_w3us2_rauch_2025_10_agentic_cloud_self_repair",
    "clm_w2lab_qwen_2025_07_qwen3_coder_20k_env_rl",
    "clm_w3blog_hf_2025_07_smollm3_open_blueprint",
    "clm_w3cn2_yao_2025_04_rl_algo_trivial",
    "clm_altman_2025_02_open_source_pivot",
    "clm_w2ussci_marc_2025_01_verifiable_superhuman_split",
    "clm_w3ab_anthropic_2024_10_computer_use_rapid",
    "clm_w2cn_wu_2024_09_gpu_replaces_cpu_kernel",
    "clm_liang_2024_07_math_code_self_learning",
    "clm_w3cn2_lin_2024_05_llm_becomes_multimodal",
    "clm_w3cn2_jiang_2024_03_trillion_moe_agi",
    "clm_w2lab_xai_2024_03_grok1_apache2_release",
    "clm_w3us2_murati_2024_03_sora_launch_2024",
    "clm_w3blog_aws_2023_09_bedrock_multimodel",
    "clm_w2usexec_wang_2023_07_data_ammunition",
    "clm_w2ussci_bengio_2023_04_commercial_race_opacity",
    "clm_w3ab_mollick_2022_12_chatgpt_cofounder",
    "clm_w2lab_tml_2026_07_safe_staged_open_weights",
    "clm_w2usexec_su_2024_10_ai_tam_500b_2028",
    "clm_zhu_2024_06_no_standalone_llm_5yr",
)
ROUND1_AUDIT_50_SET: Set[str] = set(ROUND1_AUDIT_50_IDS)

# Exact frozen 30 Round 2 human-audited claim IDs (preserved verbatim in audit_round2_30.json
# and strictly excluded from Round 3 sample alongside ROUND1_AUDIT_50_IDS)
ROUND2_AUDIT_30_IDS: Tuple[str, ...] = (
    "clm_anthropic_2023_03_process_oriented_learning",
    "clm_w3cn2_luqi_2023_05_openai_nonprofit_public",
    "clm_w3us2_aschen_2024_06_100b_ai_revenue_2026",
    "clm_w2lab_meta_2025_04_llama4_behemoth_openness",
    "clm_w3ab_dean_2022_12_google_reputational_risk",
    "clm_w2ussci_ilya_2023_03_next_token_surpass",
    "clm_w3ab_marc_2023_06_every_child_ai_tutor",
    "clm_w2cn_lei_2023_08_lightweight_ondevice_llm",
    "clm_w2lab_deepmind_2024_05_fsf_early_2025",
    "clm_w2cn_kaifu_2024_10_profitable_tob_solutions",
    "clm_w2lab_msft_2024_10_agents_new_apps",
    "clm_w2ussci_son_2025_01_stargate_financial_lead",
    "clm_w2usexec_wang_2025_01_deepseek_50k_h100",
    "clm_w3us2_marcus_2025_02_pure_scaling_failed_ttc_narrow",
    "clm_t1cn_zhu_2025_03_all_ai_apps_wrappers_non_ai_moat",
    "clm_w3cn2_lin_2026_03_agentic_thinking_env_moat",
    "clm_w2usexec_pichai_2023_05_watermarking_from_start",
    "clm_w2ussci_hassabis_2024_02_alphazero_search_llm",
    "clm_w3us2_murati_2024_06_phd_level_18_months",
    "clm_t1cn_robin_2024_07_agents_top_direction",
    "clm_dario_2025_01_deepseek_scaling_spend",
    "clm_w3cn2_li_2025_04_densing_law_100days",
    "clm_qwen_2025_04_era_of_training_agents",
    "clm_w2cn_wangxx_2025_11_cn_robotics_50_100pct_growth",
    "clm_karpathy_2025_11_verifiability_jagged_frontier",
    "clm_t1cn_wangxx_2026_08_bottleneck_model_not_hardware",
    "clm_musk_2024_08_optimus_billion_per_year",
    "clm_t1cn_wuyongming_2025_09_agi_inevitable_asi_goal",
    "clm_w3us2_mensch_2026_09_close_us_gap_next_gen",
    "clm_w3us2_rauch_2026_11_harness_blurs_away",
)
ROUND2_AUDIT_30_SET: Set[str] = set(ROUND2_AUDIT_30_IDS)

# Exact 11 founder-flagged Round 2 directives: claim_id -> (round2_index, round2_flag, round2_flag_zh)
ROUND2_FOUNDER_FLAGS: Dict[str, Tuple[str, str, str]] = {
    "clm_w2lab_meta_2025_04_llama4_behemoth_openness": ("#04", "low_signal_purge", "太水应删"),
    "clm_w3ab_dean_2022_12_google_reputational_risk": ("#05", "too_strict", "偏严"),
    "clm_w2ussci_ilya_2023_03_next_token_surpass": ("#06", "too_strict", "偏严"),
    "clm_w3ab_marc_2023_06_every_child_ai_tutor": ("#07", "too_strict", "偏严"),
    "clm_w2cn_lei_2023_08_lightweight_ondevice_llm": ("#08", "low_signal_purge", "太水应删"),
    "clm_w2lab_deepmind_2024_05_fsf_early_2025": ("#09", "low_signal_purge", "太水应删"),
    "clm_w2cn_kaifu_2024_10_profitable_tob_solutions": ("#10", "too_lenient", "偏松"),
    "clm_w2ussci_son_2025_01_stargate_financial_lead": ("#12", "too_strict", "偏严"),
    "clm_w2usexec_wang_2025_01_deepseek_50k_h100": ("#13", "too_strict", "偏严"),
    "clm_w3us2_marcus_2025_02_pure_scaling_failed_ttc_narrow": ("#14", "too_lenient", "偏松"),
    "clm_t1cn_zhu_2025_03_all_ai_apps_wrappers_non_ai_moat": ("#15", "too_strict", "偏严"),
}

# Exact frozen 30 Round 3 human-audited claim IDs (preserved verbatim in audit_round3_30.json)
ROUND3_AUDIT_30_IDS: Tuple[str, ...] = (
    "clm_w3ab_musk_2023_07_fsd_level45_2023",
    "clm_w2lab_meta_2023_07_llama2_open_safer",
    "clm_w3cn2_li_2023_09_focus_cend_first",
    "clm_w3ab_openai_2023_11_gpt_store_revshare",
    "clm_w3ab_wangxc_2024_05_c_end_not_api",
    "clm_dario_2024_10_powerful_ai_2026",
    "clm_t1cn_robin_2023_09_dont_build_llms_build_apps",
    "clm_w2usexec_jensen_2024_02_nobody_has_to_program",
    "clm_t1cn_zhu_2024_06_ai_replaces_whitecollar_cs",
    "clm_w3us2_shazeer_2024_08_unimaginable_apps_2025_2026",
    "clm_w2ussci_feifei_2025_11_spatial_next_frontier",
    "clm_w3ab_marcus_2022_12_llm_disinformation_weapons",
    "clm_w2ussci_hinton_2023_10_manipulate_people",
    "clm_w3us2_ng_2024_03_agentic_workflows_beat_scaling",
    "clm_liang_2024_07_never_closed_source",
    "clm_t1cn_liang_2024_07_no_short_term_funding_chip_embargo",
    "clm_w2usexec_nadella_2024_10_six_month_doubling",
    "clm_w2cn_yang_2024_11_rl_scaling_next_frontier",
    "clm_t1cn_zhangp_2024_11_scaling_law_not_hitting_wall",
    "clm_w2usexec_nadella_2025_01_jevons_paradox",
    "clm_altman_2025_02_cost_10x_per_year",
    "clm_w2cn_ren_2025_06_software_open_source_breakthrough",
    "clm_w2usexec_trump_2025_11_genesis_mission",
    "clm_w2cn_lei_2026_11_ai_commercial_loop_scarce",
    "clm_w2cn_ma_2026_11_land_to_naval_war",
    "clm_deepseek_2025_01_r1_distillation_vs_small_rl",
    "clm_w2ussci_son_2024_07_asi_10000x_10yrs",
    "clm_w3cn2_jiang_2025_11_smart_terminal_gateway",
    "clm_w3us2_truell_2026_02_third_era_cloud_agents",
    "clm_w2usexec_wang_2026_11_superintelligence_arriving",
)
ROUND3_AUDIT_30_SET: Set[str] = set(ROUND3_AUDIT_30_IDS)

# Exact 5 founder-flagged Round 3 surgical fixes (v3.1): claim_id -> (round3_index, round3_flag, round3_flag_zh)
ROUND3_FOUNDER_FLAGS: Dict[str, Tuple[str, str, str]] = {
    "clm_dario_2024_10_powerful_ai_2026": ("#06", "too_strict", "偏严"),
    "clm_t1cn_robin_2023_09_dont_build_llms_build_apps": ("#07", "too_lenient", "偏松"),
    "clm_w3us2_shazeer_2024_08_unimaginable_apps_2025_2026": ("#10", "too_lenient", "偏松"),
    "clm_t1cn_liang_2024_07_no_short_term_funding_chip_embargo": ("#16", "factual_update", "事实更新"),
    "clm_w2cn_ma_2026_11_land_to_naval_war": ("#25", "low_signal_purge", "太水应删"),
}


def _load_schema(filename: str) -> Draft202012Validator:
    schema = json.loads((SCHEMAS_DIR / filename).read_text(encoding="utf-8"))
    return Draft202012Validator(schema)


def _validate_schema(data: Any, schema_filename: str, label: str) -> List[str]:
    validator = _load_schema(schema_filename)
    errors: List[str] = []
    for err in validator.iter_errors(data):
        path_str = ".".join(str(p) for p in err.path) or "<root>"
        errors.append(f"[{label}:{schema_filename}] {path_str}: {err.message}")
    return errors


def strip_private_fields(obj: Any) -> Any:
    """Recursively strip all forbidden private archive keys from any JSON structure."""
    if isinstance(obj, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in obj.items():
            if k in FORBIDDEN_PRIVATE_KEYS:
                continue
            cleaned[k] = strip_private_fields(v)
        return cleaned
    if isinstance(obj, list):
        return [strip_private_fields(item) for item in obj]
    return obj


def _load_wayback_index(repo_root: Path) -> Dict[str, str]:
    """Optional Wayback index mapping original_url -> archive_url."""
    wb_path = repo_root / "archive" / "wayback_index.json"
    if not wb_path.exists():
        return {}
    try:
        data = json.loads(wb_path.read_text(encoding="utf-8"))
    except Exception:
        return {}
    mapping: Dict[str, str] = {}
    if isinstance(data, dict):
        entries = data.get("snapshots") if isinstance(data.get("snapshots"), list) else []
        if entries:
            for item in entries:
                if isinstance(item, dict) and item.get("original_url") and item.get("archive_url"):
                    mapping[str(item["original_url"])] = str(item["archive_url"])
        else:
            for k, v in data.items():
                if isinstance(v, str) and v.startswith("http"):
                    mapping[str(k)] = v
                elif isinstance(v, dict) and v.get("archive_url"):
                    mapping[str(k)] = str(v["archive_url"])
    elif isinstance(data, list):
        for item in data:
            if isinstance(item, dict) and item.get("original_url") and item.get("archive_url"):
                mapping[str(item["original_url"])] = str(item["archive_url"])
    return mapping


def discover_dataset_rel_paths(
    repo_root: Path,
    roots: Sequence[str] = AUTO_DISCOVERY_ROOTS,
) -> List[str]:
    """
    Dynamically auto-discover ALL valid dataset shards under `poc/*/` and `datasets/*/`
    containing `claims.json`, `verifications.json`, and `raw_sources.json`.
    Preserves canonical ordering (`poc/us`, `poc/cn`, `datasets/tier1_us`, `datasets/tier1_cn`,
    followed by all additional `poc/*/` and `datasets/*/` shards sorted alphabetically).
    """
    discovered: List[str] = []
    seen: Set[str] = set()

    def _is_valid_shard(d: Path) -> bool:
        return (
            d.is_dir()
            and (d / "claims.json").is_file()
            and (d / "verifications.json").is_file()
            and (d / "raw_sources.json").is_file()
        )

    for rel in DEFAULT_DATASET_DIRS:
        if _is_valid_shard(repo_root / rel) and rel not in seen:
            discovered.append(rel)
            seen.add(rel)

    for root_name in roots:
        root_dir = repo_root / root_name
        if not root_dir.is_dir():
            continue
        for child in sorted(root_dir.iterdir(), key=lambda p: p.name):
            if not _is_valid_shard(child):
                continue
            rel = f"{root_name}/{child.name}"
            if rel not in seen:
                discovered.append(rel)
                seen.add(rel)

    return discovered


def discover_datasets(
    repo_root: Path,
    dataset_rel_paths: Optional[Sequence[str]] = None,
) -> List[Dict[str, Any]]:
    """
    Discover all existing dataset shards holding claims + verifications + raw_sources.
    When `dataset_rel_paths` is None, dynamically auto-discovers ALL `poc/*/` and `datasets/*/` shards.
    """
    candidates = (
        list(dataset_rel_paths)
        if dataset_rel_paths is not None
        else discover_dataset_rel_paths(repo_root)
    )
    found: List[Dict[str, Any]] = []
    for rel in candidates:
        d = repo_root / rel
        claims_p = d / "claims.json"
        verifs_p = d / "verifications.json"
        raws_p = d / "raw_sources.json"
        if claims_p.exists() and verifs_p.exists() and raws_p.exists():
            found.append(
                {
                    "name": rel,
                    "dir": d,
                    "claims_path": claims_p,
                    "verifications_path": verifs_p,
                    "raw_sources_path": raws_p,
                }
            )
    return found


def build_forbidden_substrings(
    dataset_names: Sequence[str] = (),
    repo_root: Optional[Path] = None,
) -> List[str]:
    """Build dynamic forbidden private-path substrings covering all discovered shards."""
    subs: List[str] = list(FORBIDDEN_PRIVATE_SUBSTRINGS)
    seen: Set[str] = set(subs)

    def _add(val: str) -> None:
        if val not in seen:
            seen.add(val)
            subs.append(val)

    for name in dataset_names:
        cleaned = str(name).strip().strip("/")
        if cleaned:
            _add(f"{cleaned}/raw/")

    if repo_root is not None:
        for root_name in AUTO_DISCOVERY_ROOTS:
            root_dir = repo_root / root_name
            if not root_dir.is_dir():
                continue
            for child in sorted(root_dir.iterdir(), key=lambda p: p.name):
                if child.is_dir():
                    _add(f"{root_name}/{child.name}/raw/")

    return subs


def enrich_claim_public_refs(
    claim: Dict[str, Any],
    source_meta_by_id: Dict[str, Dict[str, Any]],
    wayback_by_url: Dict[str, str],
) -> Dict[str, Any]:
    """
    Create a public-zone copy of a claim, enriching `source_refs[]` with safe public citation
    metadata (`original_url`, `archive_url`, `source_title`, `platform`, `published_at`,
    `source_type`, `content_hash`) while NEVER copying `raw_text_path` or raw text.
    """
    pub_claim = strip_private_fields(copy.deepcopy(claim))
    enriched_refs: List[Dict[str, Any]] = []
    for ref in pub_claim.get("source_refs") or []:
        if not isinstance(ref, dict):
            continue
        r = strip_private_fields(dict(ref))
        sid = str(r.get("source_id") or "")
        src = source_meta_by_id.get(sid)
        if src:
            orig_url = src.get("original_url")
            if orig_url:
                r["original_url"] = orig_url
                if not r.get("url"):
                    r["url"] = orig_url
            archive_url = src.get("archive_url") or (wayback_by_url.get(str(orig_url)) if orig_url else None)
            r["archive_url"] = archive_url
            if src.get("title"):
                r["source_title"] = src["title"]
            if src.get("platform"):
                r["platform"] = src["platform"]
            if src.get("published_at"):
                r["published_at"] = src["published_at"]
            if src.get("source_type"):
                r["source_type"] = src["source_type"]
            if src.get("content_hash"):
                r["content_hash"] = src["content_hash"]
        enriched_refs.append(r)
    pub_claim["source_refs"] = enriched_refs
    return pub_claim


def _walk_check_forbidden_keys(obj: Any, path: str = "") -> List[str]:
    violations: List[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            cur = f"{path}.{k}" if path else str(k)
            if k in FORBIDDEN_PRIVATE_KEYS:
                violations.append(f"forbidden key {cur}")
            violations.extend(_walk_check_forbidden_keys(v, cur))
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            violations.extend(_walk_check_forbidden_keys(item, f"{path}[{idx}]"))
    return violations


def audit_two_zone_firewall(
    out_dir: Path,
    claims: Sequence[Dict[str, Any]],
    dataset_names: Sequence[str] = (),
    repo_root: Optional[Path] = None,
) -> Dict[str, Any]:
    """
    Post-write Two-Zone Storage Firewall verification across `out_dir`:
      1. Zero `.md` raw files inside `out_dir`
      2. Zero forbidden private keys in any emitted JSON file
      3. Zero private raw-archive path substrings (dynamically expanded across all `datasets/*/`
         and `poc/*/` shards + regex guard) in any emitted file
      4. Every `exact_quote` respects the <= 1500-char Fair-Use ceiling
    """
    violations: List[str] = []
    files_scanned: List[str] = []
    forbidden_subs = build_forbidden_substrings(dataset_names=dataset_names, repo_root=repo_root)

    for p in sorted(out_dir.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(out_dir).as_posix()
        files_scanned.append(rel)

        if p.suffix.lower() == ".md":
            violations.append(f"raw markdown file forbidden in public_bundle: {rel}")
            continue

        text = p.read_text(encoding="utf-8", errors="replace")
        for sub in forbidden_subs:
            if sub in text:
                violations.append(f"forbidden private substring {sub!r} found in {rel}")
        raw_path_match = FORBIDDEN_RAW_PATH_RE.search(text)
        if raw_path_match:
            violations.append(f"forbidden raw path pattern {raw_path_match.group(0)!r} found in {rel}")

        if p.suffix.lower() == ".json":
            parsed = json.loads(text)
            for key_err in _walk_check_forbidden_keys(parsed):
                violations.append(f"{rel}: {key_err}")

    for c in claims:
        q = c.get("exact_quote") or ""
        if len(q) > FAIR_USE_QUOTE_CEILING:
            violations.append(
                f"claim {c.get('id')}: exact_quote length {len(q)} exceeds Fair-Use ceiling {FAIR_USE_QUOTE_CEILING}"
            )

    return {
        "passed": len(violations) == 0,
        "files_scanned": files_scanned,
        "guarded_shard_count": len(dataset_names),
        "violation_count": len(violations),
        "violations": violations,
    }


def _load_blog_census_report(repo_root: Path) -> Optional[Dict[str, Any]]:
    """Load exhaustive 25-lab census report if generated, else fall back to smoke report."""
    for rel in ("archive/blog_census_report.json", "archive/blog_crawl_smoke_report.json"):
        p = repo_root / rel
        if not p.exists():
            continue
        try:
            data = json.loads(p.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                data["_source_kind"] = "exhaustive_census" if "blog_census_report" in rel else "smoke_crawl_fallback"
                return data
        except Exception:
            continue
    return None


def _load_recheck_queue_summary(
    repo_root: Path,
    claims: Sequence[Dict[str, Any]],
    verifications: Sequence[Dict[str, Any]],
    as_of_date: str,
) -> Dict[str, Any]:
    """Read `archive/recheck_queue.json` summary if present, else compute inline."""
    q_path = repo_root / "archive" / "recheck_queue.json"
    if q_path.exists():
        try:
            data = json.loads(q_path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("summary"), dict):
                s = dict(data["summary"])
                s["source"] = "recheck_queue_snapshot"
                s["as_of_date"] = data.get("as_of_date", as_of_date)
                return s
        except Exception:
            pass

    verif_by_claim = {str(v.get("claim_id")): v for v in verifications}
    pending_n = 0
    contested_n = 0
    due_now_n = 0
    for c in claims:
        v = verif_by_claim.get(str(c.get("id")))
        if not v:
            continue
        vd = str(v.get("verdict") or "")
        if vd == "pending":
            pending_n += 1
            recheck = str(v.get("next_recheck_date") or v.get("recheck_after") or "")
            if recheck and recheck <= as_of_date:
                due_now_n += 1
        elif vd == "contested":
            contested_n += 1
    return {
        "total_pending": pending_n,
        "total_contested": contested_n,
        "due_now_count": due_now_n,
        "due_within_90d_count": 0,
        "upcoming_count": max(0, pending_n + contested_n - due_now_n),
        "total_queued": pending_n + contested_n,
        "source": "computed_inline",
        "as_of_date": as_of_date,
    }


def _normalize_primary_rule(raw_rule: Any) -> str:
    s = str(raw_rule or "R1").upper().strip()
    if re.search(r"R1\+", s):
        return "R1+"
    m7 = re.search(r"\b(R7[AB])\b", s)
    if m7:
        return "R7a" if m7.group(1) == "R7A" else "R7b"
    m = re.search(r"\b(R[1-7])\b", s)
    return m.group(1) if m else "R1"


def merge_calibration_v2_logs(
    discovered: Sequence[Dict[str, Any]],
    public_claims: Sequence[Dict[str, Any]],
    as_of_date: str,
    built_at: str,
    post_v2_purged_count: int = 0,
    historical_after_claims: Optional[int] = None,
) -> Dict[str, Any]:
    """
    Auto-discover and merge `<shard>/calibration_v2_log.json` files across all discovered shards
    into public Fair-Use `public_bundle/calibration_v2.json`.
    """
    purged_all: List[Dict[str, Any]] = []
    recalibrated_all: List[Dict[str, Any]] = []
    purged_by_rule: Counter[str] = Counter()
    seen_purged: Set[str] = set()
    seen_recal: Set[str] = set()
    shards_calibrated: List[str] = []

    for ds in discovered:
        log_path = ds["dir"] / "calibration_v2_log.json"
        if not log_path.exists():
            continue
        data = json.loads(log_path.read_text(encoding="utf-8"))
        shard_name = str(data.get("shard") or ds["name"])
        shards_calibrated.append(shard_name)

        for item in data.get("purged") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_purged:
                continue
            seen_purged.add(cid)
            primary_rule = _normalize_primary_rule(item.get("rule"))
            purged_by_rule[primary_rule] += 1
            entry = strip_private_fields(dict(item))
            entry["shard"] = shard_name
            entry["primary_rule"] = primary_rule
            entry["in_round1_sample"] = cid in ROUND1_AUDIT_50_SET
            purged_all.append(entry)

        for item in data.get("recalibrated") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_recal:
                continue
            seen_recal.add(cid)
            entry = strip_private_fields(dict(item))
            raw_rule = entry.get("rule")
            if not raw_rule:
                found_rules = re.findall(
                    r"\b(R[1-5])\b",
                    f"{entry.get('reason_en', '')} {entry.get('reason_zh', '')}".upper(),
                )
                dedup_rules = list(dict.fromkeys(found_rules))
                raw_rule = "/".join(dedup_rules) if dedup_rules else "R5"
                entry["rule"] = raw_rule
            entry["primary_rule"] = _normalize_primary_rule(raw_rule)
            entry["shard"] = shard_name
            entry["in_round1_sample"] = cid in ROUND1_AUDIT_50_SET
            recalibrated_all.append(entry)

    # Sort Round 1 flagged items first for effortless visual audit, then by id
    purged_all.sort(key=lambda x: (not x.get("in_round1_sample", False), str(x["id"])))
    recalibrated_all.sort(key=lambda x: (not x.get("in_round1_sample", False), str(x["id"])))

    if historical_after_claims is not None and historical_after_claims > 0:
        after_claims = int(historical_after_claims)
    else:
        after_claims = len(public_claims) + max(0, int(post_v2_purged_count))
    total_purged = len(purged_all)
    before_claims = after_claims + total_purged

    return strip_private_fields(
        {
            "schema_version": "1.0",
            "as_of_date": as_of_date,
            "generated_at": built_at,
            "summary": {
                "round1_audited": len(ROUND1_AUDIT_50_IDS),
                "before_claims": before_claims,
                "after_claims": after_claims,
                "total_purged": total_purged,
                "total_recalibrated": len(recalibrated_all),
                "purge_rate_pct": round((total_purged / before_claims * 100.0) if before_claims else 0.0, 1),
                "purged_by_rule": {
                    k: purged_by_rule.get(k, 0)
                    for k in ("R1", "R2", "R3", "R4", "R5")
                    if purged_by_rule.get(k, 0) > 0
                },
                "shards_calibrated": len(shards_calibrated),
                "round1_purged_count": sum(1 for x in purged_all if x.get("in_round1_sample")),
                "round1_recalibrated_count": sum(1 for x in recalibrated_all if x.get("in_round1_sample")),
            },
            "purged": purged_all,
            "recalibrated": recalibrated_all,
        }
    )


def generate_audit_round2_sample(
    public_claims: Sequence[Dict[str, Any]],
    public_verifications: Sequence[Dict[str, Any]],
    region_by_entity: Dict[str, str],
    seed: int = ROUND2_SAMPLE_SEED,
    target_size: int = ROUND2_SAMPLE_SIZE,
) -> List[str]:
    """
    Generate a deterministic stratified Round 2 random sample of `target_size` claim IDs:
      - Fixed seed `20261208`
      - Strictly excludes ALL 50 Round 1 IDs (`ROUND1_AUDIT_50_SET`)
      - Stratified proportionally across `(verdict, region)` strata using largest-remainder
        allocation, prioritizing distinct entities so no single speaker dominates the sample.
    """
    verif_by_claim = {str(v["claim_id"]): v for v in public_verifications}
    eligible = [
        c for c in sorted(public_claims, key=lambda x: str(x["id"]))
        if str(c["id"]) not in ROUND1_AUDIT_50_SET and str(c["id"]) in verif_by_claim
    ]
    if not eligible:
        return []
    k = min(target_size, len(eligible))
    rng = random.Random(seed)

    strata: Dict[Tuple[str, str], List[Dict[str, Any]]] = defaultdict(list)
    for c in eligible:
        verdict = str(verif_by_claim[str(c["id"])].get("verdict") or "unknown")
        region = str(region_by_entity.get(str(c["entity_id"]), "GLOBAL"))
        strata[(verdict, region)].append(c)

    # Largest-remainder proportional allocation across (verdict, region) strata
    total_n = len(eligible)
    alloc: Dict[Tuple[str, str], int] = {}
    remainders: List[Tuple[float, Tuple[str, str]]] = []
    allocated = 0
    for key in sorted(strata.keys()):
        exact = (len(strata[key]) / total_n) * k
        floor_v = min(len(strata[key]), int(exact))
        alloc[key] = floor_v
        allocated += floor_v
        remainders.append((exact - floor_v, key))

    remainders.sort(key=lambda item: (-item[0], item[1]))
    rem_idx = 0
    while allocated < k and rem_idx < len(remainders):
        _, key = remainders[rem_idx]
        if alloc[key] < len(strata[key]):
            alloc[key] += 1
            allocated += 1
        rem_idx += 1

    # Pick within each stratum preferring unseen entities first for maximum audit breadth
    picked: List[str] = []
    used_entities: Counter[str] = Counter()
    for key in sorted(strata.keys()):
        need = alloc[key]
        if need <= 0:
            continue
        bucket = list(strata[key])
        rng.shuffle(bucket)
        # Stable secondary sort by least-used entity so diverse entities are sampled first
        bucket.sort(key=lambda c: used_entities[str(c["entity_id"])])
        for c in bucket[:need]:
            picked.append(str(c["id"]))
            used_entities[str(c["entity_id"])] += 1

    # Final deterministic order: group cleanly by verdict severity then date desc
    verdict_rank = {"refuted": 0, "partially_confirmed": 1, "confirmed": 2, "contested": 3, "pending": 4}
    claim_map = {str(c["id"]): c for c in eligible}
    picked.sort(
        key=lambda cid: (
            verdict_rank.get(str(verif_by_claim[cid].get("verdict")), 9),
            str(claim_map[cid].get("made_at") or ""),
            cid,
        )
    )
    return picked


def merge_calibration_v3_1_logs(
    discovered: Sequence[Dict[str, Any]],
    public_claims: Sequence[Dict[str, Any]],
    public_verifications: Sequence[Dict[str, Any]],
    as_of_date: str,
    built_at: str,
) -> Dict[str, Any]:
    """
    Auto-discover and merge `<shard>/calibration_v3_1_log.json` files across all discovered shards
    into public Fair-Use `public_bundle/calibration_v3_1.json` (Round 3 surgical fixes).
    """
    purged_all: List[Dict[str, Any]] = []
    recalibrated_all: List[Dict[str, Any]] = []
    purged_by_rule: Counter[str] = Counter()
    seen_purged: Set[str] = set()
    seen_recal: Set[str] = set()
    shards_calibrated: List[str] = []

    for ds in discovered:
        log_path = ds["dir"] / "calibration_v3_1_log.json"
        if not log_path.exists():
            continue
        data = json.loads(log_path.read_text(encoding="utf-8"))
        shard_name = str(data.get("shard") or ds["name"])
        shards_calibrated.append(shard_name)

        for item in data.get("purged") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_purged:
                continue
            seen_purged.add(cid)
            raw_rule = str(item.get("rule") or "R2").strip()
            primary_rule = _normalize_primary_rule(raw_rule)
            purged_by_rule[primary_rule] += 1
            entry = strip_private_fields(dict(item))
            entry["rule"] = raw_rule
            entry["primary_rule"] = primary_rule
            entry["shard"] = shard_name
            entry["in_round3_sample"] = cid in ROUND3_AUDIT_30_SET
            if cid in ROUND3_FOUNDER_FLAGS:
                r3_idx, r3_flag, r3_flag_zh = ROUND3_FOUNDER_FLAGS[cid]
                entry["round3_index"] = r3_idx
                entry["round3_flag"] = r3_flag
                entry["round3_flag_zh"] = r3_flag_zh
            purged_all.append(entry)

        for item in data.get("recalibrated") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_recal:
                continue
            seen_recal.add(cid)
            entry = strip_private_fields(dict(item))
            raw_rule = str(entry.get("rule") or "R6").strip()
            entry["rule"] = raw_rule
            entry["primary_rule"] = _normalize_primary_rule(raw_rule)
            entry["shard"] = shard_name
            entry["in_round3_sample"] = cid in ROUND3_AUDIT_30_SET
            if cid in ROUND3_FOUNDER_FLAGS:
                r3_idx, r3_flag, r3_flag_zh = ROUND3_FOUNDER_FLAGS[cid]
                entry["round3_index"] = r3_idx
                entry["round3_flag"] = r3_flag
                entry["round3_flag_zh"] = r3_flag_zh
            recalibrated_all.append(entry)

    def _r3_sort_key(entry: Dict[str, Any]) -> Tuple[int, int, str]:
        r3_idx = str(entry.get("round3_index") or "")
        if r3_idx.startswith("#") and r3_idx[1:].isdigit():
            return (0, int(r3_idx[1:]), str(entry["id"]))
        return (1, 999, str(entry["id"]))

    purged_all.sort(key=_r3_sort_key)
    recalibrated_all.sort(key=_r3_sort_key)

    verdict_counter: Counter[str] = Counter(str(v.get("verdict") or "unknown") for v in public_verifications)
    verdict_counts = {
        "confirmed": verdict_counter.get("confirmed", 0),
        "partially_confirmed": verdict_counter.get("partially_confirmed", 0),
        "refuted": verdict_counter.get("refuted", 0),
        "contested": verdict_counter.get("contested", 0),
        "pending": verdict_counter.get("pending", 0),
    }

    purged_count = len(purged_all)
    recalibrated_count = len(recalibrated_all)
    r3_purged_n = sum(1 for x in purged_all if x.get("round3_index"))
    r3_recal_n = sum(1 for x in recalibrated_all if x.get("round3_index"))

    return strip_private_fields(
        {
            "schema_version": "1.0",
            "as_of_date": as_of_date,
            "generated_at": built_at,
            "summary": {
                "round3_audited": len(ROUND3_AUDIT_30_IDS),
                "round3_human_agreed": 25,
                "round3_blind_accuracy_pct": 83.0,
                "v3_baseline_claims": 250,
                "post_v3_1_claims": 250 - purged_count,
                "live_corpus_claims": len(public_claims),
                "purged_count": purged_count,
                "recalibrated_count": recalibrated_count,
                "total_purged": purged_count,
                "total_recalibrated": recalibrated_count,
                "total_fixes": purged_count + recalibrated_count,
                "purged_by_rule": {
                    k: purged_by_rule.get(k, 0)
                    for k in ("R1+", "R1", "R2", "R3", "R4", "R5", "R6")
                    if purged_by_rule.get(k, 0) > 0
                },
                "shards_calibrated": len(shards_calibrated),
                "round3_flagged_total": r3_purged_n + r3_recal_n,
                "round3_purged_count": r3_purged_n,
                "round3_recalibrated_count": r3_recal_n,
                "verdict_counts": verdict_counts,
            },
            "purged": purged_all,
            "recalibrated": recalibrated_all,
        }
    )


def merge_calibration_v3_logs(
    discovered: Sequence[Dict[str, Any]],
    public_claims: Sequence[Dict[str, Any]],
    public_verifications: Sequence[Dict[str, Any]],
    as_of_date: str,
    built_at: str,
    calibration_v3_1: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Auto-discover and merge `<shard>/calibration_v3_log.json` files across all discovered shards
    into public Fair-Use `public_bundle/calibration_v3.json` (Anti-0.5 Hedging R6 & R1+ Cleanup).
    Preserves exact historical v3 totals even when later Wave 4 shards and v3.1 fixes are present.
    """
    purged_all: List[Dict[str, Any]] = []
    recalibrated_all: List[Dict[str, Any]] = []
    purged_by_rule: Counter[str] = Counter()
    recal_directions: Counter[str] = Counter()
    seen_purged: Set[str] = set()
    seen_recal: Set[str] = set()
    shards_calibrated: List[str] = []
    v3_shard_set: Set[str] = set()
    sum_before = 0
    sum_after = 0
    all_have_counts = True

    for ds in discovered:
        log_path = ds["dir"] / "calibration_v3_log.json"
        if not log_path.exists():
            continue
        data = json.loads(log_path.read_text(encoding="utf-8"))
        shard_name = str(data.get("shard") or ds["name"])
        shards_calibrated.append(shard_name)
        v3_shard_set.add(shard_name)
        if isinstance(data.get("before_claims"), int) and isinstance(data.get("after_claims"), int):
            sum_before += int(data["before_claims"])
            sum_after += int(data["after_claims"])
        else:
            all_have_counts = False

        for item in data.get("purged") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_purged:
                continue
            seen_purged.add(cid)
            raw_rule = str(item.get("rule") or "R1+").strip()
            primary_rule = _normalize_primary_rule(raw_rule)
            purged_by_rule[primary_rule] += 1
            entry = strip_private_fields(dict(item))
            entry["rule"] = raw_rule
            entry["primary_rule"] = primary_rule
            entry["shard"] = shard_name
            entry["in_round2_sample"] = cid in ROUND2_AUDIT_30_SET
            if cid in ROUND2_FOUNDER_FLAGS:
                r2_idx, r2_flag, r2_flag_zh = ROUND2_FOUNDER_FLAGS[cid]
                entry["round2_index"] = r2_idx
                entry["round2_flag"] = r2_flag
                entry["round2_flag_zh"] = r2_flag_zh
            purged_all.append(entry)

        for item in data.get("recalibrated") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_recal:
                continue
            seen_recal.add(cid)
            entry = strip_private_fields(dict(item))
            raw_rule = str(entry.get("rule") or "R6").strip()
            entry["rule"] = raw_rule
            entry["primary_rule"] = _normalize_primary_rule(raw_rule)
            entry["shard"] = shard_name
            entry["in_round2_sample"] = cid in ROUND2_AUDIT_30_SET
            if cid in ROUND2_FOUNDER_FLAGS:
                r2_idx, r2_flag, r2_flag_zh = ROUND2_FOUNDER_FLAGS[cid]
                entry["round2_index"] = r2_idx
                entry["round2_flag"] = r2_flag
                entry["round2_flag_zh"] = r2_flag_zh
            new_v = str(entry.get("new_verdict") or "")
            if new_v == "confirmed":
                recal_directions["upgraded_to_confirmed"] += 1
            elif new_v == "refuted":
                recal_directions["downgraded_to_refuted"] += 1
            elif new_v == "pending":
                recal_directions["deferred_to_pending"] += 1
            else:
                recal_directions["other"] += 1
            recalibrated_all.append(entry)

    def _r2_sort_key(entry: Dict[str, Any]) -> Tuple[int, int, str]:
        r2_idx = str(entry.get("round2_index") or "")
        if r2_idx.startswith("#") and r2_idx[1:].isdigit():
            return (0, int(r2_idx[1:]), str(entry["id"]))
        return (1, 999, str(entry["id"]))

    purged_all.sort(key=_r2_sort_key)
    recalibrated_all.sort(key=_r2_sort_key)

    # Reconstruct exact historical v3 verdict breakdown across the v3 shards ONLY,
    # reversing any subsequent v3.1 edits so calibration_v3.json remains strictly invariant.
    if v3_shard_set:
        v3_claim_ids = {
            str(c["id"]) for c in public_claims if str(c.get("dataset") or "") in v3_shard_set
        }
        verdict_counter: Counter[str] = Counter(
            str(v.get("verdict") or "unknown")
            for v in public_verifications
            if str(v.get("claim_id")) in v3_claim_ids
        )
        if calibration_v3_1:
            for item in calibration_v3_1.get("purged") or []:
                if str(item.get("shard") or "") in v3_shard_set:
                    old_v = str(item.get("old_verdict") or "")
                    if old_v:
                        verdict_counter[old_v] += 1
            for item in calibration_v3_1.get("recalibrated") or []:
                if str(item.get("shard") or "") in v3_shard_set:
                    old_v = str(item.get("old_verdict") or "")
                    new_v = str(item.get("new_verdict") or "")
                    if new_v and verdict_counter[new_v] > 0:
                        verdict_counter[new_v] -= 1
                    if old_v:
                        verdict_counter[old_v] += 1
    else:
        verdict_counter = Counter(str(v.get("verdict") or "unknown") for v in public_verifications)

    verdict_counts = {
        "confirmed": verdict_counter.get("confirmed", 0),
        "partially_confirmed": verdict_counter.get("partially_confirmed", 0),
        "refuted": verdict_counter.get("refuted", 0),
        "contested": verdict_counter.get("contested", 0),
        "pending": verdict_counter.get("pending", 0),
    }

    purged_count = len(purged_all)
    recalibrated_count = len(recalibrated_all)
    if shards_calibrated and all_have_counts and sum_after > 0:
        after_claims = sum_after
        before_claims = sum_before
    else:
        after_claims = len(public_claims)
        before_claims = after_claims + purged_count

    pc_after = verdict_counts["partially_confirmed"]
    pc_purged = sum(1 for p in purged_all if p.get("old_verdict") == "partially_confirmed")
    pc_recal_out = sum(
        1
        for r in recalibrated_all
        if r.get("old_verdict") == "partially_confirmed" and r.get("new_verdict") != "partially_confirmed"
    )
    pc_recal_in = sum(
        1
        for r in recalibrated_all
        if r.get("old_verdict") != "partially_confirmed" and r.get("new_verdict") == "partially_confirmed"
    )
    pc_before = pc_after + pc_purged + pc_recal_out - pc_recal_in
    resolved_after = (
        verdict_counts["confirmed"] + verdict_counts["partially_confirmed"] + verdict_counts["refuted"]
    )

    r2_purged_n = sum(1 for x in purged_all if x.get("round2_index"))
    r2_recal_n = sum(1 for x in recalibrated_all if x.get("round2_index"))

    return strip_private_fields(
        {
            "schema_version": "1.0",
            "as_of_date": as_of_date,
            "generated_at": built_at,
            "summary": {
                "round2_audited": len(ROUND2_AUDIT_30_IDS),
                "before_claims": before_claims,
                "after_claims": after_claims,
                "purged_count": purged_count,
                "recalibrated_count": recalibrated_count,
                "total_purged": purged_count,
                "total_recalibrated": recalibrated_count,
                "purge_rate_pct": round((purged_count / before_claims * 100.0) if before_claims else 0.0, 1),
                "purged_by_rule": {
                    k: purged_by_rule.get(k, 0)
                    for k in ("R1+", "R1", "R2", "R3", "R4", "R5", "R6")
                    if purged_by_rule.get(k, 0) > 0
                },
                "recalibrated_by_direction": {
                    "upgraded_to_confirmed": recal_directions.get("upgraded_to_confirmed", 0),
                    "downgraded_to_refuted": recal_directions.get("downgraded_to_refuted", 0),
                    "deferred_to_pending": recal_directions.get("deferred_to_pending", 0),
                },
                "pc_before": pc_before,
                "pc_after": pc_after,
                "pc_reduction_pct": round(
                    ((pc_before - pc_after) / pc_before * 100.0) if pc_before else 0.0, 1
                ),
                "pc_share_total_pct": round((pc_after / after_claims * 100.0) if after_claims else 0.0, 1),
                "pc_share_resolved_pct": round(
                    (pc_after / resolved_after * 100.0) if resolved_after else 0.0, 1
                ),
                "verdict_counts": verdict_counts,
                "shards_calibrated": len(shards_calibrated),
                "round2_flagged_total": r2_purged_n + r2_recal_n,
                "round2_purged_count": r2_purged_n,
                "round2_recalibrated_count": r2_recal_n,
            },
            "purged": purged_all,
            "recalibrated": recalibrated_all,
        }
    )


def generate_audit_round3_sample(
    public_claims: Sequence[Dict[str, Any]],
    public_verifications: Sequence[Dict[str, Any]],
    region_by_entity: Dict[str, str],
    excluded_ids: Optional[Set[str]] = None,
    seed: int = ROUND3_SAMPLE_SEED,
    target_size: int = ROUND3_SAMPLE_SIZE,
) -> List[str]:
    """
    Generate a deterministic, statistically unbiased stratified Round 3 random sample of
    `target_size` live claim IDs:
      - Fixed seed `20261209`
      - Strictly excludes ALL 50 Round 1 IDs AND ALL 30 Round 2 IDs (`excluded_ids`)
      - Stage A: Largest-remainder proportional allocation across live verdict distribution
        (on 250 claims: 14 confirmed, 6 refuted, 5 partially_confirmed, 4 pending, 1 contested = 30)
      - Stage B: Within each verdict, largest-remainder proportional allocation across regions
        (`US`, `CN`, `GLOBAL`), prioritizing distinct entities for maximum speaker diversity.
    """
    excl = set(ROUND1_AUDIT_50_SET | ROUND2_AUDIT_30_SET)
    if excluded_ids:
        excl |= set(excluded_ids)

    verif_by_claim = {str(v["claim_id"]): v for v in public_verifications}
    live_with_verif = [
        c for c in sorted(public_claims, key=lambda x: str(x["id"]))
        if str(c["id"]) in verif_by_claim
    ]
    eligible = [c for c in live_with_verif if str(c["id"]) not in excl]
    if not eligible:
        return []
    k = min(target_size, len(eligible))
    rng = random.Random(seed)

    # Group eligible claims by verdict, and track live corpus verdict weights
    live_v_counts: Counter[str] = Counter(
        str(verif_by_claim[str(c["id"])].get("verdict") or "unknown") for c in live_with_verif
    )
    elig_by_verdict: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for c in eligible:
        v = str(verif_by_claim[str(c["id"])].get("verdict") or "unknown")
        elig_by_verdict[v].append(c)

    # Stage A: Proportional allocation by live verdict counts (largest-remainder)
    verdict_order = ("confirmed", "refuted", "partially_confirmed", "pending", "contested")
    active_verdicts = [v for v in verdict_order if elig_by_verdict.get(v)]
    for v in sorted(elig_by_verdict.keys()):
        if v not in active_verdicts:
            active_verdicts.append(v)

    total_live_for_active = sum(live_v_counts[v] for v in active_verdicts) or len(eligible)
    v_alloc: Dict[str, int] = {}
    v_remainders: List[Tuple[float, str]] = []
    allocated = 0
    for v in active_verdicts:
        exact = (live_v_counts[v] / total_live_for_active) * k
        floor_v = min(len(elig_by_verdict[v]), int(exact))
        v_alloc[v] = floor_v
        allocated += floor_v
        v_remainders.append((exact - floor_v, v))

    v_remainders.sort(key=lambda item: (-item[0], verdict_order.index(item[1]) if item[1] in verdict_order else 99))
    for _, v in v_remainders:
        if allocated >= k:
            break
        if v_alloc[v] < len(elig_by_verdict[v]):
            v_alloc[v] += 1
            allocated += 1
    # Fallback fill if any verdict was capacity-capped
    while allocated < k:
        progressed = False
        for v in active_verdicts:
            if allocated >= k:
                break
            if v_alloc[v] < len(elig_by_verdict[v]):
                v_alloc[v] += 1
                allocated += 1
                progressed = True
        if not progressed:
            break

    # Stage B: Within each verdict, proportionally stratify across region & prefer unseen entities
    picked: List[str] = []
    used_entities: Counter[str] = Counter()
    for v in active_verdicts:
        need_v = v_alloc.get(v, 0)
        if need_v <= 0:
            continue
        by_region: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for c in elig_by_verdict[v]:
            reg = str(region_by_entity.get(str(c["entity_id"]), "GLOBAL"))
            by_region[reg].append(c)

        reg_keys = sorted(by_region.keys())
        v_pool_n = len(elig_by_verdict[v])
        r_alloc: Dict[str, int] = {}
        r_rems: List[Tuple[float, str]] = []
        r_sum = 0
        for reg in reg_keys:
            exact_r = (len(by_region[reg]) / v_pool_n) * need_v
            floor_r = min(len(by_region[reg]), int(exact_r))
            r_alloc[reg] = floor_r
            r_sum += floor_r
            r_rems.append((exact_r - floor_r, reg))
        r_rems.sort(key=lambda item: (-item[0], item[1]))
        for _, reg in r_rems:
            if r_sum >= need_v:
                break
            if r_alloc[reg] < len(by_region[reg]):
                r_alloc[reg] += 1
                r_sum += 1

        for reg in reg_keys:
            need_r = r_alloc.get(reg, 0)
            if need_r <= 0:
                continue
            bucket = list(by_region[reg])
            rng.shuffle(bucket)
            bucket.sort(key=lambda c: used_entities[str(c["entity_id"])])
            for c in bucket[:need_r]:
                picked.append(str(c["id"]))
                used_entities[str(c["entity_id"])] += 1

    # Final deterministic order: group cleanly by verdict severity then date asc, id asc (same as Round 2)
    verdict_rank = {"refuted": 0, "partially_confirmed": 1, "confirmed": 2, "contested": 3, "pending": 4}
    claim_map = {str(c["id"]): c for c in eligible}
    picked.sort(
        key=lambda cid: (
            verdict_rank.get(str(verif_by_claim[cid].get("verdict")), 9),
            str(claim_map[cid].get("made_at") or ""),
            cid,
        )
    )
    return picked


def merge_calibration_v4_r7_logs(
    discovered: Sequence[Dict[str, Any]],
    public_claims: Sequence[Dict[str, Any]],
    public_verifications: Sequence[Dict[str, Any]],
    as_of_date: str,
    built_at: str,
) -> Dict[str, Any]:
    """
    Auto-discover and merge `<shard>/calibration_v4_r7_log.json` files across Waves 5-7 shards
    into public Fair-Use `public_bundle/calibration_v4_r7.json` (Rule R7a/R7b Anti-Truism &
    Non-AI Purge + Wave 9 Adversarial Miss-Digging summary).
    """
    purged_all: List[Dict[str, Any]] = []
    recalibrated_all: List[Dict[str, Any]] = []
    purged_by_rule: Counter[str] = Counter()
    seen_purged: Set[str] = set()
    seen_recal: Set[str] = set()
    shards_calibrated: List[str] = []
    sum_before = 0
    sum_after = 0

    for ds in discovered:
        log_path = ds["dir"] / "calibration_v4_r7_log.json"
        if not log_path.exists():
            continue
        data = json.loads(log_path.read_text(encoding="utf-8"))
        shard_name = str(data.get("shard") or ds["name"])
        shards_calibrated.append(shard_name)
        sum_before += int(data.get("before_claims") or 0)
        sum_after += int(data.get("after_claims") or 0)

        for item in data.get("purged") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_purged:
                continue
            seen_purged.add(cid)
            raw_rule = str(item.get("rule") or "R7b").strip()
            primary_rule = _normalize_primary_rule(raw_rule)
            purged_by_rule[primary_rule] += 1
            entry = strip_private_fields(dict(item))
            entry["rule"] = raw_rule
            entry["primary_rule"] = primary_rule
            entry["shard"] = shard_name
            purged_all.append(entry)

        for item in data.get("recalibrated") or []:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            cid = str(item["id"])
            if cid in seen_recal:
                continue
            seen_recal.add(cid)
            entry = strip_private_fields(dict(item))
            raw_rule = str(entry.get("rule") or "R7b").strip()
            entry["rule"] = raw_rule
            entry["primary_rule"] = _normalize_primary_rule(raw_rule)
            entry["shard"] = shard_name
            recalibrated_all.append(entry)

    purged_all.sort(key=lambda x: (x.get("primary_rule") != "R7a", str(x.get("shard") or ""), str(x["id"])))
    recalibrated_all.sort(key=lambda x: str(x["id"]))

    verif_by_claim = {str(v["claim_id"]): v for v in public_verifications}
    adv_additions: List[Dict[str, Any]] = []
    adv_verdicts: Counter[str] = Counter()
    wave9_new_total = 0
    wave9_by_shard: Counter[str] = Counter()

    for c in public_claims:
        ds_name = str(c.get("dataset") or "")
        if ds_name.startswith("datasets/wave9_"):
            wave9_new_total += 1
            wave9_by_shard[ds_name] += 1
        if ds_name == "datasets/wave9_adversarial_misses":
            v = verif_by_claim.get(str(c["id"])) or {}
            vd = str(v.get("verdict") or "unknown")
            adv_verdicts[vd] += 1
            adv_additions.append(
                {
                    "id": c["id"],
                    "entity_id": c["entity_id"],
                    "made_at": c.get("made_at"),
                    "verdict": vd,
                    "score": v.get("score"),
                    "claim_summary_zh": c.get("claim_summary_zh", ""),
                    "claim_summary_en": c.get("claim_summary_en", ""),
                    "shard": ds_name,
                }
            )
    adv_additions.sort(key=lambda x: str(x["id"]))

    purged_count = len(purged_all)
    recalibrated_count = len(recalibrated_all)
    verdict_counter: Counter[str] = Counter(str(v.get("verdict") or "unknown") for v in public_verifications)
    verdict_counts = {
        "confirmed": verdict_counter.get("confirmed", 0),
        "partially_confirmed": verdict_counter.get("partially_confirmed", 0),
        "refuted": verdict_counter.get("refuted", 0),
        "contested": verdict_counter.get("contested", 0),
        "pending": verdict_counter.get("pending", 0),
    }

    return strip_private_fields(
        {
            "schema_version": "1.0",
            "as_of_date": as_of_date,
            "generated_at": built_at,
            "summary": {
                "before_wave5_7_claims": sum_before,
                "after_wave5_7_claims": sum_after,
                "before_corpus_claims": len(public_claims) - wave9_new_total + purged_count,
                "after_corpus_claims": len(public_claims),
                "purged_count": purged_count,
                "total_purged": purged_count,
                "recalibrated_count": recalibrated_count,
                "total_recalibrated": recalibrated_count,
                "purge_rate_wave5_7_pct": round((purged_count / sum_before * 100.0) if sum_before else 0.0, 1),
                "purged_by_rule": {
                    k: purged_by_rule.get(k, 0)
                    for k in ("R7a", "R7b", "R7", "R1+", "R1", "R2")
                    if purged_by_rule.get(k, 0) > 0
                },
                "shards_calibrated": len(shards_calibrated),
                "adversarial_misses_added": len(adv_additions),
                "adversarial_verdict_counts": dict(adv_verdicts),
                "wave9_new_claims_added": wave9_new_total,
                "wave9_by_shard": dict(sorted(wave9_by_shard.items())),
                "verdict_counts": verdict_counts,
            },
            "purged": purged_all,
            "recalibrated": recalibrated_all,
            "adversarial_additions": adv_additions,
        }
    )


def generate_audit_round4_sample(
    public_claims: Sequence[Dict[str, Any]],
    public_verifications: Sequence[Dict[str, Any]],
    region_by_entity: Dict[str, str],
    excluded_ids: Optional[Set[str]] = None,
    seed: int = ROUND4_SAMPLE_SEED,
    target_size: int = ROUND4_SAMPLE_SIZE,
) -> List[str]:
    """
    Generate a deterministic, statistically unbiased 50-claim Round 4 blind audit sample:
      - Fixed seed `2026120905`
      - Drawn strictly from post-R7 NEW Waves 5-9 expansion claims (`datasets/wave5_*`,
        `wave6_*`, `wave7_*`, `wave9_*`) when those shards exist (falls back cleanly to all
        eligible claims on synthetic test repos)
      - Strictly excludes ALL 110 historical Round 1-3 audited claim IDs
      - Balanced across US/Global (25) and CN (25), proportionally stratified by verdict within
        each half, and balanced across Wave 5, Wave 6, Wave 7, AND Wave 9 sub-shards (X/Twitter,
        YouTube, Chinese deep podcasts, 2026 US deep, and adversarial misses) while maximizing
        speaker diversity.
    """
    excl = set(ROUND1_AUDIT_50_SET | ROUND2_AUDIT_30_SET | ROUND3_AUDIT_30_SET)
    if excluded_ids:
        excl |= set(excluded_ids)

    verif_by_claim = {str(v["claim_id"]): v for v in public_verifications}
    live_all = [
        c for c in sorted(public_claims, key=lambda x: str(x["id"]))
        if str(c["id"]) in verif_by_claim and str(c["id"]) not in excl
    ]
    w59_pool = [
        c for c in live_all
        if str(c.get("dataset") or "").startswith(WAVE5_9_SHARD_PREFIXES)
    ]
    eligible = w59_pool if w59_pool else live_all
    if not eligible:
        return []

    k = min(target_size, len(eligible))
    rng = random.Random(seed)

    def _region_half(claim: Dict[str, Any]) -> str:
        reg = str(region_by_entity.get(str(claim["entity_id"]), "GLOBAL")).upper()
        return "CN" if reg == "CN" else "US_GLOBAL"

    def _wave_bucket(claim: Dict[str, Any]) -> str:
        ds = str(claim.get("dataset") or "")
        if ds.startswith("datasets/wave5_"):
            return "wave5"
        if ds.startswith("datasets/wave6_"):
            return "wave6"
        if ds.startswith("datasets/wave7_"):
            return "wave7"
        if ds.startswith("datasets/wave9_"):
            return "wave9"
        return "other"

    by_half: Dict[str, List[Dict[str, Any]]] = {"US_GLOBAL": [], "CN": []}
    for c in eligible:
        by_half[_region_half(c)].append(c)

    # Split target_size evenly across US/Global (25) and CN (25), capped by available pool
    half_target: Dict[str, int] = {}
    us_cap = len(by_half["US_GLOBAL"])
    cn_cap = len(by_half["CN"])
    want_us = k // 2
    want_cn = k - want_us
    if us_cap < want_us:
        half_target["US_GLOBAL"] = us_cap
        half_target["CN"] = min(cn_cap, k - us_cap)
    elif cn_cap < want_cn:
        half_target["CN"] = cn_cap
        half_target["US_GLOBAL"] = min(us_cap, k - cn_cap)
    else:
        half_target["US_GLOBAL"] = want_us
        half_target["CN"] = want_cn

    verdict_order = ("confirmed", "refuted", "partially_confirmed", "pending", "contested")
    picked: List[str] = []
    used_entities: Counter[str] = Counter()
    used_waves: Counter[str] = Counter()
    used_shards: Counter[str] = Counter()

    for half_key in ("US_GLOBAL", "CN"):
        half_pool = by_half[half_key]
        need_half = half_target[half_key]
        if need_half <= 0 or not half_pool:
            continue

        by_verdict: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for c in half_pool:
            v = str(verif_by_claim[str(c["id"])].get("verdict") or "unknown")
            by_verdict[v].append(c)

        active_v = [v for v in verdict_order if by_verdict.get(v)]
        for v in sorted(by_verdict.keys()):
            if v not in active_v:
                active_v.append(v)

        # Proportional largest-remainder verdict allocation within this region half
        v_alloc: Dict[str, int] = {}
        v_rems: List[Tuple[float, str]] = []
        v_sum = 0
        for v in active_v:
            exact = (len(by_verdict[v]) / len(half_pool)) * need_half
            fl = min(len(by_verdict[v]), int(exact))
            v_alloc[v] = fl
            v_sum += fl
            v_rems.append((exact - fl, v))
        v_rems.sort(key=lambda item: (-item[0], verdict_order.index(item[1]) if item[1] in verdict_order else 99))
        for _, v in v_rems:
            if v_sum >= need_half:
                break
            if v_alloc[v] < len(by_verdict[v]):
                v_alloc[v] += 1
                v_sum += 1

        # Pick within each verdict greedily balancing unseen entities, Wave 5/6/7/9 spread, and Wave 9 sub-shards
        for v in active_v:
            need_v = v_alloc.get(v, 0)
            if need_v <= 0:
                continue
            bucket = list(by_verdict[v])
            rng.shuffle(bucket)
            indexed = list(enumerate(bucket))
            chosen_indices: Set[int] = set()
            for _ in range(need_v):
                best_pair = min(
                    (p for p in indexed if p[0] not in chosen_indices),
                    key=lambda p: (
                        used_entities[str(p[1]["entity_id"])],
                        used_waves[_wave_bucket(p[1])],
                        used_shards[str(p[1].get("dataset") or "")],
                        p[0],
                    ),
                )
                chosen_indices.add(best_pair[0])
                c = best_pair[1]
                picked.append(str(c["id"]))
                used_entities[str(c["entity_id"])] += 1
                used_waves[_wave_bucket(c)] += 1
                used_shards[str(c.get("dataset") or "")] += 1

    # Final deterministic order: group by verdict severity, then date asc, id asc (same as R2/R3)
    verdict_rank = {"refuted": 0, "partially_confirmed": 1, "confirmed": 2, "contested": 3, "pending": 4}
    claim_map = {str(c["id"]): c for c in eligible}
    picked.sort(
        key=lambda cid: (
            verdict_rank.get(str(verif_by_claim[cid].get("verdict")), 9),
            str(claim_map[cid].get("made_at") or ""),
            cid,
        )
    )
    return picked


def build_recall_benchmark(
    repo_root: Path,
    entities: Sequence[Dict[str, Any]],
    public_claims: Sequence[Dict[str, Any]],
    public_verifications: Sequence[Dict[str, Any]],
    scorecards: Sequence[Dict[str, Any]],
    calibration_v3_1: Optional[Dict[str, Any]],
    as_of_date: str,
    built_at: str,
    strict_mapping: bool = True,
) -> Dict[str, Any]:
    """
    Build public Fair-Use `public_bundle/recall_benchmark.json` combining:
      - `precision_history`: 3-round blind human accuracy progression (46% -> 63% -> 83% across 110 claims)
      - `tier1_coverage`: live computed Tier-1 person qualification coverage (32/32 = 100%)
      - `iconic_recall` + `iconic_items[]`: live-verified mapping of `data/recall_benchmark_iconic.json`
      - `document_extraction_recall` + `document_audits[]`: live-verified mapping of `data/recall_benchmark_docs.json`

    Enforces strict referential integrity on every `matched_claim_id` and Two-Zone Fair-Use boundaries.
    """
    claim_by_id = {str(c["id"]): c for c in public_claims}
    verif_by_claim = {str(v["claim_id"]): v for v in public_verifications}
    sc_by_entity = {str(s["entity_id"]): s for s in scorecards}

    # 1. Live Tier-1 person coverage
    tier1_persons = [e for e in entities if e.get("priority_tier") == "tier1"]
    qualified_tier1 = []
    under_5_tier1 = []
    min_resolved_t1: Optional[int] = None
    for ent in tier1_persons:
        eid = str(ent["id"])
        sc = sc_by_entity.get(eid)
        resolved_n = int(sc["resolved_predictions"]) if sc else 0
        min_resolved_t1 = resolved_n if min_resolved_t1 is None else min(min_resolved_t1, resolved_n)
        if sc and sc.get("min_sample_qualified"):
            qualified_tier1.append(eid)
        else:
            under_5_tier1.append(eid)

    sample_tier_counts: Dict[str, int] = {
        "core_10": sum(1 for s in scorecards if int(s.get("resolved_predictions", 0)) >= 10),
        "mid_5_9": sum(1 for s in scorecards if 5 <= int(s.get("resolved_predictions", 0)) < 10),
        "early_lt5": sum(1 for s in scorecards if int(s.get("resolved_predictions", 0)) < 5),
    }

    tier1_total = len(tier1_persons)
    tier1_qual_n = len(qualified_tier1)
    tier1_coverage: Dict[str, Any] = {
        "total_tier1_persons": tier1_total,
        "qualified_tier1_persons": tier1_qual_n,
        "tier1_qualified_pct": round((tier1_qual_n / tier1_total * 100.0) if tier1_total else 0.0, 1),
        "min_resolved_among_tier1": min_resolved_t1 if min_resolved_t1 is not None else 0,
        "under_5_entity_ids": under_5_tier1,
        "sample_tier_counts": sample_tier_counts,
    }

    # 2. Precision history across all 3 zero-overlap blind audit rounds (110 claims)
    v31_fixes = int(((calibration_v3_1 or {}).get("summary") or {}).get("total_fixes", 0))
    precision_history: Dict[str, Any] = {
        "total_blind_audited": 110,
        "v3_1_fixes_applied": v31_fixes,
        "rounds": [
            {
                "round": 1,
                "label_en": "Round 1 (Baseline v1)",
                "label_zh": "第 1 轮盲测（基线 v1）",
                "audited_claims": 50,
                "agreed_claims": 23,
                "accuracy_pct": 46.0,
                "flagged_claims": 27,
                "calibration_version": "v2",
            },
            {
                "round": 2,
                "label_en": "Round 2 (Post-v2 R1-R5 Purge)",
                "label_zh": "第 2 轮盲测（v2 五条铁律清洗后）",
                "audited_claims": 30,
                "agreed_claims": 19,
                "accuracy_pct": 63.0,
                "flagged_claims": 11,
                "calibration_version": "v3",
            },
            {
                "round": 3,
                "label_en": "Round 3 (Post-v3 Anti-0.5 Hedging)",
                "label_zh": "第 3 轮终验（v3 反骑墙校准后）",
                "audited_claims": 30,
                "agreed_claims": 25,
                "accuracy_pct": 83.0,
                "flagged_claims": 5,
                "calibration_version": "v3.1",
            },
        ],
    }

    # 3. External Neutral-Wiki Iconic Recall (`data/recall_benchmark_iconic.json`)
    iconic_path = repo_root / "data" / "recall_benchmark_iconic.json"
    iconic_items: List[Dict[str, Any]] = []
    iconic_summary: Dict[str, Any] = {
        "present": False,
        "total_items": 0,
        "policy_eligible": 0,
        "captured": 0,
        "recall_pct": 0.0,
        "missed_gap": 0,
        "us_global_eligible": 0,
        "us_global_captured": 0,
        "us_global_recall_pct": 0.0,
        "cn_eligible": 0,
        "cn_captured": 0,
        "cn_recall_pct": 0.0,
        "policy_excluded_controls": 0,
        "policy_excluded_clean": 0,
        "policy_exclusion_compliance_pct": 100.0,
    }
    if iconic_path.exists():
        ico_raw = json.loads(iconic_path.read_text(encoding="utf-8"))
        raw_items = ico_raw.get("items") or []
        polarity_eligible: Counter[str] = Counter()
        leaders_seen: Set[str] = set()
        eligible_n = 0
        captured_n = 0
        missed_n = 0
        us_elig = 0
        us_cap = 0
        cn_elig = 0
        cn_cap = 0
        excl_total = 0
        excl_clean = 0

        for item in raw_items:
            if not isinstance(item, dict):
                continue
            clean_item = strip_private_fields(dict(item))
            mcid = clean_item.get("matched_claim_id")
            if mcid:
                mcid_s = str(mcid)
                if mcid_s not in claim_by_id:
                    if strict_mapping:
                        raise RuntimeError(
                            f"recall_benchmark_iconic FK error: item {clean_item.get('id')} references missing claim {mcid_s!r}"
                        )
                    clean_item["matched_claim_id"] = None
                    mcid = None
                    if clean_item.get("policy_eligible"):
                        clean_item["status"] = "missed_gap"
                else:
                    if str(claim_by_id[mcid_s]["entity_id"]) != str(clean_item.get("entity_id")):
                        raise RuntimeError(
                            f"recall_benchmark_iconic entity mismatch: item {clean_item.get('id')} "
                            f"entity {clean_item.get('entity_id')!r} != claim {mcid_s} entity {claim_by_id[mcid_s]['entity_id']!r}"
                        )
                    v = verif_by_claim.get(mcid_s)
                    if v:
                        clean_item["matched_verdict"] = v.get("verdict")
            leaders_seen.add(str(clean_item.get("entity_id") or ""))
            is_cn = str(clean_item.get("region") or "").upper() == "CN"
            if clean_item.get("policy_eligible"):
                eligible_n += 1
                polarity_eligible[str(clean_item.get("expected_polarity") or "unknown")] += 1
                if is_cn:
                    cn_elig += 1
                else:
                    us_elig += 1
                if clean_item.get("status") == "captured" and mcid:
                    captured_n += 1
                    if is_cn:
                        cn_cap += 1
                    else:
                        us_cap += 1
                else:
                    missed_n += 1
            else:
                excl_total += 1
                if clean_item.get("status") == "excluded_by_policy" and not mcid:
                    excl_clean += 1
            iconic_items.append(clean_item)

        iconic_summary = {
            "present": True,
            "total_items": len(iconic_items),
            "policy_eligible": eligible_n,
            "captured": captured_n,
            "recall_pct": round((captured_n / eligible_n * 100.0) if eligible_n else 0.0, 1),
            "missed_gap": missed_n,
            "us_global_eligible": us_elig,
            "us_global_captured": us_cap,
            "us_global_recall_pct": round((us_cap / us_elig * 100.0) if us_elig else 0.0, 1),
            "cn_eligible": cn_elig,
            "cn_captured": cn_cap,
            "cn_recall_pct": round((cn_cap / cn_elig * 100.0) if cn_elig else 0.0, 1),
            "policy_excluded_controls": excl_total,
            "policy_excluded_clean": excl_clean,
            "policy_exclusion_compliance_pct": round(
                (excl_clean / excl_total * 100.0) if excl_total else 100.0, 1
            ),
            "polarity_breakdown_eligible": dict(polarity_eligible),
            "unique_leaders_covered": len(leaders_seen),
            "neutral_external_sources": list(ico_raw.get("neutral_external_sources") or []),
            "methodology_zh": ico_raw.get("methodology_zh", ""),
            "methodology_en": ico_raw.get("methodology_en", ""),
        }

    # 4. 10-Document Full-Transcript Extraction Recall (`data/recall_benchmark_docs.json`)
    docs_path = repo_root / "data" / "recall_benchmark_docs.json"
    document_audits: List[Dict[str, Any]] = []
    doc_summary: Dict[str, Any] = {
        "present": False,
        "total_documents": 0,
        "us_documents": 0,
        "cn_documents": 0,
        "total_gold_eligible": 0,
        "captured": 0,
        "recall_pct": 0.0,
        "missed_extraction": 0,
        "us_gold_eligible": 0,
        "us_captured": 0,
        "us_recall_pct": 0.0,
        "cn_gold_eligible": 0,
        "cn_captured": 0,
        "cn_recall_pct": 0.0,
        "noise_excluded_r1_r2": 0,
        "noise_rejected_clean": 0,
        "noise_rejection_rate_pct": 100.0,
    }
    if docs_path.exists():
        doc_raw = json.loads(docs_path.read_text(encoding="utf-8"))
        raw_docs = doc_raw.get("documents") or []
        us_docs = 0
        cn_docs = 0
        gold_total = 0
        gold_cap = 0
        gold_miss = 0
        us_gold = 0
        us_g_cap = 0
        cn_gold = 0
        cn_g_cap = 0
        noise_total = 0
        noise_clean = 0

        for doc in raw_docs:
            if not isinstance(doc, dict):
                continue
            clean_doc = strip_private_fields(dict(doc))
            is_cn = str(clean_doc.get("region") or "").upper() == "CN"
            if is_cn:
                cn_docs += 1
            else:
                us_docs += 1
            cleaned_golds: List[Dict[str, Any]] = []
            for g in clean_doc.get("gold_claims") or []:
                if not isinstance(g, dict):
                    continue
                cg = strip_private_fields(dict(g))
                excerpt = str(cg.get("excerpt_quote") or "")
                if len(excerpt) > 240:
                    raise RuntimeError(
                        f"recall_benchmark_docs Fair-Use excerpt cap violated on {cg.get('gold_id')}: {len(excerpt)} > 240"
                    )
                st = str(cg.get("status") or "")
                mcid = cg.get("matched_claim_id")
                if mcid:
                    mcid_s = str(mcid)
                    if mcid_s not in claim_by_id:
                        if strict_mapping:
                            raise RuntimeError(
                                f"recall_benchmark_docs FK error: gold {cg.get('gold_id')} references missing claim {mcid_s!r}"
                            )
                        cg["matched_claim_id"] = None
                        mcid = None
                        if st != "excluded_r1_r2":
                            st = "missed_extraction"
                            cg["status"] = st
                    else:
                        v = verif_by_claim.get(mcid_s)
                        if v:
                            cg["matched_verdict"] = v.get("verdict")
                if st == "excluded_r1_r2":
                    noise_total += 1
                    if not mcid:
                        noise_clean += 1
                else:
                    gold_total += 1
                    if is_cn:
                        cn_gold += 1
                    else:
                        us_gold += 1
                    if st == "captured" and mcid:
                        gold_cap += 1
                        if is_cn:
                            cn_g_cap += 1
                        else:
                            us_g_cap += 1
                    else:
                        gold_miss += 1
                cleaned_golds.append(cg)
            clean_doc["gold_claims"] = cleaned_golds
            document_audits.append(clean_doc)

        doc_summary = {
            "present": True,
            "total_documents": len(document_audits),
            "us_documents": us_docs,
            "cn_documents": cn_docs,
            "total_gold_eligible": gold_total,
            "captured": gold_cap,
            "recall_pct": round((gold_cap / gold_total * 100.0) if gold_total else 0.0, 1),
            "missed_extraction": gold_miss,
            "us_gold_eligible": us_gold,
            "us_captured": us_g_cap,
            "us_recall_pct": round((us_g_cap / us_gold * 100.0) if us_gold else 0.0, 1),
            "cn_gold_eligible": cn_gold,
            "cn_captured": cn_g_cap,
            "cn_recall_pct": round((cn_g_cap / cn_gold * 100.0) if cn_gold else 0.0, 1),
            "noise_excluded_r1_r2": noise_total,
            "noise_rejected_clean": noise_clean,
            "noise_rejection_rate_pct": round(
                (noise_clean / noise_total * 100.0) if noise_total else 100.0, 1
            ),
            "methodology_zh": doc_raw.get("methodology_zh", ""),
            "methodology_en": doc_raw.get("methodology_en", ""),
        }

    return strip_private_fields(
        {
            "schema_version": "1.0",
            "as_of_date": as_of_date,
            "generated_at": built_at,
            "precision_history": precision_history,
            "tier1_coverage": tier1_coverage,
            "sample_tier_counts": sample_tier_counts,
            "iconic_recall": iconic_summary,
            "document_extraction_recall": doc_summary,
            "iconic_items": iconic_items,
            "document_audits": document_audits,
        }
    )


def build_coverage_ledger(
    repo_root: Path,
    entities: Sequence[Dict[str, Any]],
    official_blogs: Sequence[Dict[str, Any]],
    claims: Sequence[Dict[str, Any]],
    verifications: Sequence[Dict[str, Any]],
    scorecards: Sequence[Dict[str, Any]],
    dataset_summaries: Sequence[Dict[str, Any]],
    metadata: Dict[str, Any],
    calibration_v2: Optional[Dict[str, Any]] = None,
    calibration_v3: Optional[Dict[str, Any]] = None,
    calibration_v3_1: Optional[Dict[str, Any]] = None,
    calibration_v4_r7: Optional[Dict[str, Any]] = None,
    recall_benchmark: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Build public Fair-Use `coverage_ledger.json` powering `/methodology` & `/api/coverage_ledger.json`.
    Combines exhaustive 25-lab census stats (`archive/blog_census_report.json`) with live shard metrics,
    guaranteeing ZERO private file paths or raw text blobs enter the public output.
    """
    as_of_date = str(metadata["as_of_date"])
    built_at = str(metadata["built_at"])
    active_ids = {str(sc["entity_id"]) for sc in scorecards}
    curated_primary_sources = sum(int(d.get("raw_sources", 0)) for d in dataset_summaries)

    # Claims & dates per entity
    claims_by_entity: Dict[str, List[Dict[str, Any]]] = {}
    for c in claims:
        claims_by_entity.setdefault(str(c.get("entity_id")), []).append(c)

    # Tier breakdown across persons + labs
    tier_breakdown: Dict[str, Dict[str, Any]] = {}
    for tier in ("tier1", "tier2", "tier3"):
        p_all = [e for e in entities if e.get("priority_tier") == tier]
        p_cov = [e for e in p_all if e["id"] in active_ids]
        l_all = [b for b in official_blogs if b.get("priority_tier") == tier]
        l_cov = [b for b in l_all if b["org_entity_id"] in active_ids]
        tot = len(p_all) + len(l_all)
        cov = len(p_cov) + len(l_cov)
        tier_breakdown[tier] = {
            "persons_total": len(p_all),
            "persons_covered": len(p_cov),
            "labs_total": len(l_all),
            "labs_covered": len(l_cov),
            "total": tot,
            "covered": cov,
            "coverage_pct": round((cov / tot * 100.0) if tot else 0.0, 1),
        }

    # Year distribution (2022-2026)
    year_counter: Counter[str] = Counter()
    for c in claims:
        m = re.match(r"^(\d{4})", str(c.get("made_at") or ""))
        if m:
            year_counter[m.group(1)] += 1
    total_claims = len(claims)
    ordered_years = ["2022", "2023", "2024", "2025", "2026"]
    for y in sorted(year_counter.keys()):
        if y not in ordered_years:
            ordered_years.append(y)
    year_distribution = [
        {
            "year": y,
            "count": year_counter.get(y, 0),
            "share_pct": round((year_counter.get(y, 0) / total_claims * 100.0) if total_claims else 0.0, 1),
        }
        for y in ordered_years
    ]
    year_counts = {item["year"]: item["count"] for item in year_distribution}

    # Claim type & verdict & region splits
    type_counter: Counter[str] = Counter(str(c.get("claim_type") or "unknown") for c in claims)
    claim_type_distribution = {
        k: {
            "count": type_counter.get(k, 0),
            "share_pct": round((type_counter.get(k, 0) / total_claims * 100.0) if total_claims else 0.0, 1),
        }
        for k in ("prediction", "promise", "thesis")
    }
    claim_type_counts = {k: type_counter.get(k, 0) for k in ("prediction", "promise", "thesis")}

    verdict_counts = dict(metadata["counts"]["verdict_breakdown"])
    total_verifs = len(verifications)
    verdict_distribution = {
        k: {
            "count": verdict_counts.get(k, 0),
            "share_pct": round((verdict_counts.get(k, 0) / total_verifs * 100.0) if total_verifs else 0.0, 1),
        }
        for k in ("confirmed", "partially_confirmed", "refuted", "contested", "pending")
    }

    # Anti-bias metrics
    resolved_total = (
        verdict_counts.get("confirmed", 0)
        + verdict_counts.get("partially_confirmed", 0)
        + verdict_counts.get("refuted", 0)
    )
    hard_deadline_count = sum(
        1
        for c in claims
        if c.get("target_deadline") and str(c.get("target_deadline")).strip().lower() not in ("ongoing", "null", "none")
    )
    drtw_count = sum(1 for v in verifications if v.get("direction_right_timing_wrong"))
    pred_prom = type_counter.get("prediction", 0) + type_counter.get("promise", 0)

    # Blog Census ingestion (25/25 labs matrix)
    raw_census = _load_blog_census_report(repo_root)
    census_by_org: Dict[str, Dict[str, Any]] = {}
    census_kind = "none"
    census_generated_at: Optional[str] = None
    if raw_census:
        census_kind = str(raw_census.get("_source_kind", "exhaustive_census"))
        census_generated_at = raw_census.get("generated_at") or raw_census.get("crawled_at")
        if isinstance(raw_census.get("labs"), list):
            for entry in raw_census["labs"]:
                if isinstance(entry, dict) and entry.get("org_entity_id"):
                    census_by_org[str(entry["org_entity_id"])] = entry
        elif isinstance(raw_census.get("blogs"), list):
            for entry in raw_census["blogs"]:
                if isinstance(entry, dict) and entry.get("org_entity_id"):
                    ok_n = sum(1 for a in (entry.get("articles") or []) if a.get("action") != "failed")
                    census_by_org[str(entry["org_entity_id"])] = {
                        "org_entity_id": entry["org_entity_id"],
                        "status": entry.get("status", "unknown"),
                        "urls_discovered": int(entry.get("discovered", 0)),
                        "docs_archived": ok_n,
                        "signal_docs": ok_n,
                        "noise_docs": 0,
                        "last_crawled_at": census_generated_at,
                    }

    labs_matrix: List[Dict[str, Any]] = []
    total_urls_indexed = 0
    total_docs_archived = 0
    total_signal_docs = 0
    total_noise_docs = 0
    labs_crawled_ok = 0

    for blog in official_blogs:
        oid = str(blog["org_entity_id"])
        ce = census_by_org.get(oid) or {}
        ent_claims = claims_by_entity.get(oid, [])
        claim_dates = sorted(str(c["made_at"]) for c in ent_claims if c.get("made_at"))

        urls_disc = int(ce.get("urls_discovered") or 0)
        docs_arch = int(ce.get("docs_archived") or 0)
        sig_docs = int(ce.get("signal_docs") or 0)
        noise_docs = int(ce.get("noise_docs") or 0)
        c_status = str(ce.get("status") or ("covered_via_primary_shards" if ent_claims else "pending_census"))
        if docs_arch > 0 or c_status in ("ok", "crawled_ok", "partial_ok"):
            labs_crawled_ok += 1

        total_urls_indexed += urls_disc
        total_docs_archived += docs_arch
        total_signal_docs += sig_docs
        total_noise_docs += noise_docs

        earliest_date = ce.get("earliest_date") or (claim_dates[0] if claim_dates else None)
        latest_date = ce.get("latest_date") or (claim_dates[-1] if claim_dates else None)

        labs_matrix.append(
            {
                "org_entity_id": oid,
                "blog_id": blog["id"],
                "name_en": blog["name_en"],
                "name_zh": blog["name_zh"],
                "region": blog.get("region", "US"),
                "priority_tier": blog.get("priority_tier", "tier2"),
                "blog_url": blog.get("blog_url"),
                "acquisition_mode": blog.get("acquisition_mode", "http_scrape"),
                "census_status": c_status,
                "urls_discovered": urls_disc,
                "docs_archived": docs_arch,
                "signal_docs": sig_docs,
                "noise_docs": noise_docs,
                "verified_claims": len(ent_claims),
                "earliest_date": earliest_date,
                "latest_date": latest_date,
                "last_crawled_at": ce.get("last_crawled_at") or census_generated_at,
            }
        )

    # Respect top-level census aggregates if higher / explicitly recorded by census_blogs.py
    if raw_census and census_kind == "exhaustive_census":
        total_urls_indexed = max(total_urls_indexed, int(raw_census.get("total_urls_indexed") or 0))
        total_docs_archived = max(total_docs_archived, int(raw_census.get("total_docs_archived") or 0))
        total_signal_docs = max(total_signal_docs, int(raw_census.get("total_signal_docs") or 0))
        total_noise_docs = max(total_noise_docs, int(raw_census.get("total_noise_docs") or 0))
        labs_crawled_ok = max(labs_crawled_ok, int(raw_census.get("labs_crawled_ok") or 0))

    active_persons = sum(1 for e in entities if e["id"] in active_ids)
    active_labs = sum(1 for b in official_blogs if b["org_entity_id"] in active_ids)
    recheck_summary = _load_recheck_queue_summary(repo_root, claims, verifications, as_of_date)

    ledger: Dict[str, Any] = {
        "schema_version": "1.0",
        "as_of_date": as_of_date,
        "generated_at": built_at,
        "methodology_version": metadata["methodology_version"],
        "tracking_window": {"start": "2022-11-30", "end": as_of_date},
        "summary": {
            "total_raw_docs_scanned": total_docs_archived + curated_primary_sources,
            "census_urls_indexed": total_urls_indexed,
            "census_docs_archived": total_docs_archived,
            "census_signal_docs": total_signal_docs,
            "census_noise_docs": total_noise_docs,
            "curated_primary_sources": curated_primary_sources,
            "catalog_person_entities": len(entities),
            "catalog_official_labs": len(official_blogs),
            "catalog_total_entities": len(entities) + len(official_blogs),
            "active_entities_total": len(scorecards),
            "active_person_entities": active_persons,
            "active_official_labs": active_labs,
            "official_labs_coverage_pct": round(
                (active_labs / len(official_blogs) * 100.0) if official_blogs else 0.0, 1
            ),
            "tier1_persons_total": tier_breakdown["tier1"]["persons_total"],
            "tier1_persons_covered": tier_breakdown["tier1"]["persons_covered"],
            "tier1_persons_coverage_pct": round(
                (
                    tier_breakdown["tier1"]["persons_covered"]
                    / tier_breakdown["tier1"]["persons_total"]
                    * 100.0
                )
                if tier_breakdown["tier1"]["persons_total"]
                else 0.0,
                1,
            ),
            "tier1_labs_total": tier_breakdown["tier1"]["labs_total"],
            "tier1_labs_covered": tier_breakdown["tier1"]["labs_covered"],
            "total_claims": total_claims,
            "total_verifications": total_verifs,
            "qualified_entities": int(metadata["counts"]["qualified_entities"]),
            "min_sample_threshold": int(metadata["min_sample_threshold"]),
            "verbatim_quote_pass_rate_pct": float(metadata["quality_gates"]["quotes_verified_pct"]),
            "sha256_integrity_rate_pct": float(metadata["quality_gates"]["sha256_verified_pct"]),
            "firewall_violations": 0,
            "calibration_v2_purged": int((calibration_v2 or {}).get("summary", {}).get("total_purged", 0)),
            "calibration_v2_recalibrated": int((calibration_v2 or {}).get("summary", {}).get("total_recalibrated", 0)),
            "recheck_queue": recheck_summary,
        },
        "tier_breakdown": tier_breakdown,
        "year_distribution": year_distribution,
        "year_counts": year_counts,
        "claim_type_counts": claim_type_counts,
        "claim_type_distribution": claim_type_distribution,
        "verdict_counts": verdict_counts,
        "verdict_distribution": verdict_distribution,
        "region_distribution": dict(metadata["counts"]["claims_by_region"]),
        "anti_bias_metrics": {
            "hard_deadline_claims_count": hard_deadline_count,
            "prediction_plus_promise_count": pred_prom,
            "prediction_plus_promise_share_pct": round(
                (pred_prom / total_claims * 100.0) if total_claims else 0.0, 1
            ),
            "refuted_count": verdict_counts.get("refuted", 0),
            "refuted_share_of_resolved_pct": round(
                (verdict_counts.get("refuted", 0) / resolved_total * 100.0) if resolved_total else 0.0, 1
            ),
            "direction_right_timing_wrong_count": drtw_count,
            "stance_flip_candidates_count": int(
                metadata["quality_gates"]["stage3_dedup_audit"]["stance_flip_candidates"]
            ),
        },
        "blog_census": {
            "report_present": census_kind == "exhaustive_census",
            "source_kind": census_kind,
            "generated_at": census_generated_at,
            "total_labs": len(official_blogs),
            "labs_crawled_ok": labs_crawled_ok,
            "total_urls_indexed": total_urls_indexed,
            "total_docs_archived": total_docs_archived,
            "total_signal_docs": total_signal_docs,
            "total_noise_docs": total_noise_docs,
            "labs": labs_matrix,
        },
        "calibration_v2": (calibration_v2 or {}).get("summary"),
        "calibration_v3": (calibration_v3 or {}).get("summary"),
        "calibration_v3_1": (calibration_v3_1 or {}).get("summary"),
        "calibration_v4_r7": (calibration_v4_r7 or {}).get("summary"),
        "recall_benchmark": (
            {
                "precision_history": recall_benchmark.get("precision_history"),
                "tier1_coverage": recall_benchmark.get("tier1_coverage"),
                "sample_tier_counts": recall_benchmark.get("sample_tier_counts"),
                "iconic_recall": {
                    k: v
                    for k, v in (recall_benchmark.get("iconic_recall") or {}).items()
                    if k not in ("methodology_zh", "methodology_en")
                },
                "document_extraction_recall": {
                    k: v
                    for k, v in (recall_benchmark.get("document_extraction_recall") or {}).items()
                    if k not in ("methodology_zh", "methodology_en")
                },
            }
            if isinstance(recall_benchmark, dict)
            else None
        ),
        "datasets": list(dataset_summaries),
    }
    return strip_private_fields(ledger)


def render_llms_txt(
    entities: Sequence[Dict[str, Any]],
    official_blogs: Sequence[Dict[str, Any]],
    claims: Sequence[Dict[str, Any]],
    verifications: Sequence[Dict[str, Any]],
    scorecards: Sequence[Dict[str, Any]],
    metadata: Dict[str, Any],
    coverage_ledger: Optional[Dict[str, Any]] = None,
) -> str:
    """
    Generate crisp, agent-readable `public_bundle/llms.txt` inspired by startupcredits.fyi:
    concise YAML-free Markdown index with endpoints, methodology, leaderboard snapshot,
    topic counts, and upcoming pending deadlines — ZERO raw full-text archives.
    """
    ent_name_map: Dict[str, Tuple[str, str, str]] = {}
    for e in entities:
        ent_name_map[e["id"]] = (e.get("name_en", e["id"]), e.get("name_zh", ""), e.get("region", ""))
    for b in official_blogs:
        ent_name_map[b["org_entity_id"]] = (
            b.get("name_en", b["org_entity_id"]),
            b.get("name_zh", ""),
            b.get("region", ""),
        )

    verif_by_claim = {v["claim_id"]: v for v in verifications}
    verdict_totals = metadata["counts"]["verdict_breakdown"]

    census_line = ""
    year_line = ""
    if coverage_ledger:
        cs = coverage_ledger["summary"]
        bc = coverage_ledger["blog_census"]
        rq = cs["recheck_queue"]
        census_line = (
            f"- **Exhaustive Census & Audit**: {cs['total_raw_docs_scanned']} raw docs scanned "
            f"({bc['total_docs_archived']} official blog census docs across {bc['labs_crawled_ok']}/{bc['total_labs']} labs + "
            f"{cs['curated_primary_sources']} curated primary archives) | "
            f"Official Labs Covered: {cs['active_official_labs']}/{cs['catalog_official_labs']} ({cs['official_labs_coverage_pct']}%) | "
            f"Recheck Queue: {rq['total_pending']} pending ({rq['due_now_count']} due now)"
        )
        yc = coverage_ledger["year_counts"]
        year_parts = " | ".join(f"{yr}={cnt}" for yr, cnt in yc.items())
        ct = coverage_ledger["claim_type_counts"]
        year_line = (
            f"- **Window Distribution**: {year_parts} || "
            f"Types: prediction={ct['prediction']} | promise={ct['promise']} | thesis={ct['thesis']}"
        )
        cal_s = coverage_ledger.get("calibration_v2")
        if isinstance(cal_s, dict) and cal_s.get("shards_calibrated"):
            pbr = ", ".join(f"{k}={v}" for k, v in (cal_s.get("purged_by_rule") or {}).items())
            cal_line = (
                f"- **Calibration v2 Audit**: {cal_s['before_claims']} -> {cal_s['after_claims']} claims "
                f"({cal_s['total_purged']} purged [{pbr}]; {cal_s['total_recalibrated']} recalibrated; "
                f"Round 1 50-claim audit -> 30-claim stratified Round 2 sample)"
            )
        else:
            cal_line = ""
        cal3_s = coverage_ledger.get("calibration_v3")
        if isinstance(cal3_s, dict) and cal3_s.get("shards_calibrated"):
            cal3_line = (
                f"- **Calibration v3 Anti-0.5 Audit**: {cal3_s['before_claims']} -> {cal3_s['after_claims']} claims "
                f"({cal3_s['purged_count']} R1+ purged; {cal3_s['recalibrated_count']} R6 recalibrated; "
                f"partially_confirmed {cal3_s['pc_before']} -> {cal3_s['pc_after']} [{cal3_s['pc_share_total_pct']}% of total]; "
                f"30-claim stratified Round 3 sample generated)"
            )
        else:
            cal3_line = ""
        rb_s = coverage_ledger.get("recall_benchmark")
        cal31_s = coverage_ledger.get("calibration_v3_1")
        cal4_s = coverage_ledger.get("calibration_v4_r7")
        if isinstance(cal4_s, dict) and cal4_s.get("shards_calibrated"):
            pbr4 = ", ".join(f"{k}={v}" for k, v in (cal4_s.get("purged_by_rule") or {}).items())
            cal4_line = (
                f"- **Calibration v4 R7 & Wave 9 Deep Research**: {cal4_s['before_corpus_claims']} -> {cal4_s['after_corpus_claims']} claims across {len(metadata['datasets_included'])} shards "
                f"({cal4_s['purged_count']} purged [{pbr4}]; +{cal4_s['wave9_new_claims_added']} Wave 9 deep-research claims incl. +{cal4_s['adversarial_misses_added']} adversarial misses, live X/YouTube, 2026 US, and CN deep podcasts)"
            )
        else:
            cal4_line = ""
        if isinstance(rb_s, dict) and isinstance(rb_s.get("tier1_coverage"), dict):
            t1c = rb_s["tier1_coverage"]
            stc = rb_s.get("sample_tier_counts") or t1c.get("sample_tier_counts") or {}
            ico = rb_s.get("iconic_recall") or {}
            docr = rb_s.get("document_extraction_recall") or {}
            fixes_n = int((cal31_s or {}).get("total_fixes", 0))
            recall_line = (
                f"- **Precision + Recall Dual Certification (v3.1 + Waves 4-9)**: "
                f"Blind Precision 46.0% (R1) -> 63.0% (R2) -> 83.0% (R3, 110 claims audited; {fixes_n} v3.1 fixes applied) | "
                f"Tier-1 Coverage: {t1c['qualified_tier1_persons']}/{t1c['total_tier1_persons']} ({t1c['tier1_qualified_pct']}%) qualified >= 5 resolved "
                f"| Sample Tiers: Core >=10={stc.get('core_10', 0)}, Mid 5-9={stc.get('mid_5_9', 0)}, Early <5={stc.get('early_lt5', 0)} | "
                f"Iconic Neutral-Wiki Recall: {ico.get('captured', 0)}/{ico.get('policy_eligible', 0)} ({ico.get('recall_pct', 0.0)}%; US {ico.get('us_global_recall_pct', 0.0)}%, CN {ico.get('cn_recall_pct', 0.0)}%, {ico.get('policy_exclusion_compliance_pct', 100.0)}% R1/R2 exclusion) | "
                f"10-Doc Transcript Extraction Recall: {docr.get('captured', 0)}/{docr.get('total_gold_eligible', 0)} ({docr.get('recall_pct', 0.0)}%; {docr.get('noise_rejection_rate_pct', 100.0)}% noise rejected)"
            )
        else:
            recall_line = ""
    else:
        cal_line = ""
        cal3_line = ""
        cal4_line = ""
        recall_line = ""

    lines: List[str] = [
        "# AI Claims Radar",
        "",
        "> Bilingual (EN/ZH) evidence-first ledger tracking public AI predictions, structural theses,",
        "> and lab commitments across US and China AI figures and frontier labs (2022-11 to 2026-12).",
        "",
        f"- **As-Of Date**: `{metadata['as_of_date']}`",
        f"- **Methodology**: `{metadata['methodology_version']}` (4-Layer Claim Anatomy: Claim -> Reasoning -> Dated Fact -> Gap Analysis)",
        f"- **Coverage**: {metadata['counts']['person_entities']} tracked AI figures + {metadata['counts']['official_blogs']} official lab blogs | {metadata['counts']['total_claims']} verified claims | {metadata['counts']['scored_entities']} scored entities ({metadata['counts']['qualified_entities']} min-sample qualified >= {metadata['min_sample_threshold']})",
        f"- **Verdicts**: confirmed={verdict_totals['confirmed']} | partially_confirmed={verdict_totals['partially_confirmed']} | refuted={verdict_totals['refuted']} | contested={verdict_totals['contested']} | pending={verdict_totals['pending']}",
    ]
    if census_line:
        lines.append(census_line)
    if year_line:
        lines.append(year_line)
    if cal_line:
        lines.append(cal_line)
    if cal3_line:
        lines.append(cal3_line)
    if cal4_line:
        lines.append(cal4_line)
    if recall_line:
        lines.append(recall_line)
    lines.extend(
        [
            "- **Compliance / Fair-Use Boundary**: Public endpoints expose ONLY structured analytical records, dated primary evidence URLs, and short Fair-Use verbatim `exact_quote` excerpts deterministically verified against a private SHA-256 backend archive. Full raw articles/transcripts are never published.",
            "",
            "## Public JSON Endpoints",
            "",
            f"- `/api/entities.json` — Tracked AI figures catalog ({len(entities)} persons with 2026 roles, affiliation history, selection signals, public channels)",
            f"- `/api/official_blogs.json` — Official US & China frontier AI lab blogs & feed catalog ({len(official_blogs)} labs)",
            "- `/api/claims.json` — Layer 1 (Claim + verified Fair-Use `exact_quote` + source/Wayback URLs) & Layer 2 (Reasoning & Premises)",
            "- `/api/verifications.json` — Layer 3 (Dated Evidence-First Current Fact + `fact_evidence[]`) & Layer 4 (Verdict, Score, Gap Analysis, `gap_taxonomy[]`)",
            "- `/api/scorecards.json` — Deterministic entity rollups (strict vs directional accuracy, `min_sample_qualified` guardrail, 2x2 quadrant coordinates, top gap patterns, stance flips)",
            "- `/api/coverage_ledger.json` — Exhaustive 25-lab census stats, Tier-1/2/3 completion matrix, 2022–2026 distribution, anti-bias audit, and pending recheck counts",
            "- `/api/calibration_v2.json` — Transparent Calibration v2 purge & verdict-recalibration audit log under Rules R1–R5",
            "- `/api/audit_round2_30.json` — Frozen 30-claim Round 2 human verification sample (seed `20261208`, 0 overlap with Round 1)",
            "- `/api/calibration_v3.json` — Transparent Calibration v3 Anti-0.5 Hedging (R6) & R1+ cleanup audit log with Round 2 founder directives",
            "- `/api/audit_round3_30.json` — Frozen 30-claim Round 3 human verification sample (seed `20261209`, 0 overlap with Round 1 & Round 2)",
            "- `/api/audit_round4_50.json` — Stratified 50-claim Round 4 blind verification sample drawn from post-R7 Waves 5-9 expansion (seed `2026120905`, 0 overlap with Rounds 1-3)",
            "- `/api/calibration_v3_1.json` — Transparent Calibration v3.1 surgical audit log documenting all 5 Round 3 precision fixes",
            "- `/api/calibration_v4_r7.json` — Transparent Calibration v4 Rule R7a/R7b anti-truism & non-AI purge log plus Wave 9 adversarial miss-digging audit",
            "- `/api/recall_benchmark.json` — Scientific Precision + Recall dual benchmark (3-round blind precision curve, 32/32 Tier-1 coverage, 108-item external iconic recall checklist, and 10-document transcript extraction recall audit)",
            "- `/api/metadata.json` — Build manifest, dataset provenance, coverage counts, and Two-Zone Firewall audit summary",
            "",
            "## Scored Entities Snapshot",
            "",
            "| Entity ID | Name | Region | Claims | Resolved | Strict Acc | Directional Acc | Qualified (>=5) | Top Gap |",
            "| :--- | :--- | :--- | ---: | ---: | ---: | ---: | :---: | :--- |",
        ]
    )

    for sc in scorecards:
        eid = sc["entity_id"]
        name_en, _, region = ent_name_map.get(eid, (eid, "", "-"))
        s_acc = f"{sc['strict_accuracy_rate'] * 100:.1f}%" if sc["strict_accuracy_rate"] is not None else "N/A"
        d_acc = f"{sc['directional_accuracy_rate'] * 100:.1f}%" if sc["directional_accuracy_rate"] is not None else "N/A"
        qual = "YES" if sc["min_sample_qualified"] else "sample_building"
        top_gap = sc["top_gap_patterns"][0]["taxonomy_code"] if sc["top_gap_patterns"] else "-"
        lines.append(
            f"| `{eid}` | {name_en} | {region} | {sc['total_claims']} | {sc['resolved_predictions']} | {s_acc} | {d_acc} | {qual} | `{top_gap}` |"
        )

    # Top topics index
    topic_counts = metadata["counts"]["top_topics"]
    lines.extend(["", "## Tracked Topics (Top 15)", ""])
    for topic, cnt in list(topic_counts.items())[:15]:
        lines.append(f"- `{topic}`: {cnt} claims")

    # Upcoming pending deadlines
    pending_items: List[Tuple[str, Dict[str, Any]]] = []
    for c in claims:
        v = verif_by_claim.get(c["id"])
        if v and v.get("verdict") == "pending":
            ddl = str(c.get("target_deadline") or "TBD")
            pending_items.append((ddl, c))
    pending_items.sort(key=lambda pair: (pair[0], pair[1]["id"]))

    lines.extend(["", "## Upcoming Deadlines Radar (Pending Claims)", ""])
    if pending_items:
        for ddl, c in pending_items:
            lines.append(
                f"- `{ddl}` | `{c['id']}` (`{c['entity_id']}`): {c['claim_summary_en']}"
            )
    else:
        lines.append("- None currently pending.")

    lines.extend(
        [
            "",
            "## Scoring & Guardrails",
            "",
            "- `confirmed` = 1.0 | `partially_confirmed` = 0.5 | `refuted` = 0.0 | `contested` / `pending` = null (excluded from accuracy denominator).",
            "- `strict_accuracy_rate`: mean numeric score over resolved claims.",
            "- `directional_accuracy_rate`: share of resolved claims that are `confirmed`, `partially_confirmed`, or flagged `direction_right_timing_wrong: true`.",
            f"- `min_sample_qualified`: requires `resolved_predictions >= {metadata['min_sample_threshold']}` to prevent small-sample distortion.",
            "",
        ]
    )
    return "\n".join(lines)


def build_public_bundle(
    repo_root: Path = REPO_ROOT,
    out_dir: Optional[Path] = None,
    dataset_dirs: Optional[Sequence[str]] = None,
    as_of_date: str = DEFAULT_AS_OF_DATE,
    min_sample_threshold: int = DEFAULT_MIN_SAMPLE_THRESHOLD,
) -> Dict[str, Any]:
    target_dir = out_dir or (repo_root / "public_bundle")
    target_dir.mkdir(parents=True, exist_ok=True)

    entities_path = repo_root / "data" / "entities.json"
    blogs_path = repo_root / "data" / "official_blogs.json"
    entities_raw = json.loads(entities_path.read_text(encoding="utf-8"))
    blogs_raw = json.loads(blogs_path.read_text(encoding="utf-8"))

    all_errors: List[str] = []

    # 1. Validate canonical reference catalogs
    all_errors.extend(_validate_schema(entities_raw, "entities.schema.json", "data/entities.json"))

    entity_ids: Set[str] = set()
    for e in entities_raw:
        eid = str(e["id"])
        if eid in entity_ids:
            all_errors.append(f"duplicate entity id in data/entities.json: {eid}")
        entity_ids.add(eid)

    blog_ids: Set[str] = set()
    org_entity_ids: Set[str] = set()
    for b in blogs_raw:
        bid = str(b["id"])
        oid = str(b["org_entity_id"])
        if bid in blog_ids:
            all_errors.append(f"duplicate blog id in data/official_blogs.json: {bid}")
        blog_ids.add(bid)
        org_entity_ids.add(oid)

    valid_entity_fks = entity_ids | org_entity_ids

    # 2. Discover & validate datasets (auto-discovers all poc/*/ and datasets/*/ shards when dataset_dirs is None)
    discovered = discover_datasets(repo_root, dataset_dirs)
    if not discovered:
        scope = list(dataset_dirs) if dataset_dirs is not None else list(AUTO_DISCOVERY_ROOTS)
        raise RuntimeError(f"No datasets found under {scope}")
    discovered_names = [ds["name"] for ds in discovered]

    merged_raw_sources: Dict[str, Dict[str, Any]] = {}
    merged_claims_raw: List[Dict[str, Any]] = []
    merged_verifs_raw: List[Dict[str, Any]] = []
    seen_claim_ids: Set[str] = set()
    seen_verif_ids: Set[str] = set()
    dataset_summaries: List[Dict[str, Any]] = []
    total_quotes_checked = 0
    total_quotes_passed = 0
    total_hashes_checked = 0
    total_hashes_passed = 0

    for ds in discovered:
        ds_name = ds["name"]
        raws = json.loads(ds["raw_sources_path"].read_text(encoding="utf-8"))
        claims = json.loads(ds["claims_path"].read_text(encoding="utf-8"))
        verifs = json.loads(ds["verifications_path"].read_text(encoding="utf-8"))

        all_errors.extend(_validate_schema(raws, "raw_sources.schema.json", f"{ds_name}/raw_sources.json"))
        all_errors.extend(_validate_schema(claims, "claims.schema.json", f"{ds_name}/claims.json"))
        all_errors.extend(_validate_schema(verifs, "verifications.schema.json", f"{ds_name}/verifications.json"))

        # Strict verbatim quote + SHA-256 gate per dataset
        vq_exit, vq_report = audit_claims_file(
            claims_path=ds["claims_path"],
            sources_path=ds["raw_sources_path"],
            base_dir=repo_root,
            strict_hash=True,
        )
        total_quotes_checked += vq_report["total_claims"]
        total_quotes_passed += vq_report["passed_claims"]
        total_hashes_checked += vq_report["total_raw_sources"]
        total_hashes_passed += vq_report["hash_verified_sources"]
        if vq_exit != 0:
            all_errors.append(
                f"[{ds_name}] verify_quotes --strict-hash FAILED: "
                f"quotes={vq_report['passed_claims']}/{vq_report['total_claims']} "
                f"hashes={vq_report['hash_verified_sources']}/{vq_report['total_raw_sources']} "
                f"failing_claims={vq_report['failing_claim_ids']}"
            )

        for src in raws:
            sid = str(src["id"])
            if sid in merged_raw_sources:
                all_errors.append(f"duplicate raw_source id across datasets: {sid} (in {ds_name})")
            merged_raw_sources[sid] = src

        for c in claims:
            cid = str(c["id"])
            if cid in seen_claim_ids:
                all_errors.append(f"duplicate claim id across datasets: {cid} (in {ds_name})")
            seen_claim_ids.add(cid)
            c_copy = copy.deepcopy(c)
            c_copy.setdefault("dataset", ds_name)
            merged_claims_raw.append(c_copy)

        for v in verifs:
            vid = str(v["id"])
            if vid in seen_verif_ids:
                all_errors.append(f"duplicate verification id across datasets: {vid} (in {ds_name})")
            seen_verif_ids.add(vid)
            merged_verifs_raw.append(v)

        dataset_summaries.append(
            {
                "dataset": ds_name,
                "raw_sources": len(raws),
                "claims": len(claims),
                "verifications": len(verifs),
                "quotes_passed": vq_report["passed_claims"],
                "hashes_verified": vq_report["hash_verified_sources"],
            }
        )

    # 3. Referential integrity (FKs) across merged tables
    for c in merged_claims_raw:
        if c["entity_id"] not in valid_entity_fks:
            all_errors.append(
                f"FK error: claim {c['id']} references unknown entity_id {c['entity_id']!r}"
            )
        sup_id = c.get("supersedes_claim_id")
        if sup_id and str(sup_id) not in seen_claim_ids:
            all_errors.append(
                f"FK error: claim {c['id']} has dangling supersedes_claim_id {sup_id!r}"
            )
        for ref in c.get("source_refs") or []:
            sid = ref.get("source_id") if isinstance(ref, dict) else None
            if sid not in merged_raw_sources:
                all_errors.append(
                    f"FK error: claim {c['id']} references unknown source_id {sid!r}"
                )

    for v in merged_verifs_raw:
        if v["claim_id"] not in seen_claim_ids:
            all_errors.append(
                f"FK error: verification {v['id']} references unknown claim_id {v['claim_id']!r}"
            )

    # 4. Stage 4 verification consistency gate
    verif_val = validate_verifications_batch(merged_verifs_raw, claims=merged_claims_raw)
    if verif_val["failed"] > 0:
        for chk in verif_val["checks"]:
            if not chk["passed"]:
                all_errors.append(
                    f"verification gate failed for {chk['verification_id']}: {chk['errors']}"
                )

    if all_errors:
        raise RuntimeError(
            f"Public bundle build aborted with {len(all_errors)} validation error(s):\n"
            + "\n".join(f"  - {e}" for e in all_errors[:25])
        )

    # 5. Strip private archive fields & enrich public citations (Zone A -> Zone B Firewall)
    wayback_map = _load_wayback_index(repo_root)
    public_entities = strip_private_fields(entities_raw)
    public_blogs = strip_private_fields(blogs_raw)
    public_claims = [
        enrich_claim_public_refs(c, merged_raw_sources, wayback_map)
        for c in merged_claims_raw
    ]
    # Sort claims deterministically: newest made_at first, then id
    public_claims.sort(key=lambda c: (str(c.get("made_at") or ""), str(c.get("id") or "")), reverse=True)
    public_verifications = strip_private_fields(merged_verifs_raw)
    public_verifications.sort(key=lambda v: (str(v.get("as_of_date") or ""), str(v.get("id") or "")), reverse=True)

    # 6. Run Stage 3 cross-shard dedup & stance-flip audit + compute schema-validated Scorecard Snapshots
    stage3_audit = run_stage3(public_claims)
    scorecards = compute_scorecards(
        claims=public_claims,
        verifications=public_verifications,
        entities=public_entities,
        official_blogs=public_blogs,
        as_of_date=as_of_date,
        min_sample_threshold=min_sample_threshold,
        include_zero_claim_entities=False,
        validate_schema=True,
    )

    # Validate final outgoing public claims against schema too
    post_errors = _validate_schema(public_claims, "claims.schema.json", "public_bundle/claims.json")
    post_errors.extend(_validate_schema(public_verifications, "verifications.schema.json", "public_bundle/verifications.json"))
    post_errors.extend(_validate_schema(scorecards, "scorecard_snapshots.schema.json", "public_bundle/scorecards.json"))
    if post_errors:
        raise RuntimeError("Post-firewall schema validation failed:\n" + "\n".join(post_errors[:10]))

    # 7. Compute summary metadata
    verdict_counter: Counter[str] = Counter()
    for v in public_verifications:
        verdict_counter[str(v.get("verdict") or "unknown")] += 1

    topic_counter: Counter[str] = Counter()
    for c in public_claims:
        for t in c.get("topic_tags") or []:
            topic_counter[str(t)] += 1

    region_by_entity: Dict[str, str] = {e["id"]: e.get("region", "GLOBAL") for e in public_entities}
    for b in public_blogs:
        region_by_entity[b["org_entity_id"]] = b.get("region", "GLOBAL")
    claims_by_region: Counter[str] = Counter(
        region_by_entity.get(c["entity_id"], "GLOBAL") for c in public_claims
    )

    built_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    metadata: Dict[str, Any] = {
        "name": "AI Claims Radar Public Bundle",
        "methodology_version": METHODOLOGY_VERSION,
        "as_of_date": as_of_date,
        "built_at": built_at,
        "min_sample_threshold": min_sample_threshold,
        "datasets_included": dataset_summaries,
        "counts": {
            "person_entities": len(public_entities),
            "official_blogs": len(public_blogs),
            "total_tracked_entities": len(public_entities) + len(public_blogs),
            "total_claims": len(public_claims),
            "total_verifications": len(public_verifications),
            "scored_entities": len(scorecards),
            "qualified_entities": sum(1 for s in scorecards if s["min_sample_qualified"]),
            "claims_by_region": dict(claims_by_region),
            "verdict_breakdown": {
                "confirmed": verdict_counter.get("confirmed", 0),
                "partially_confirmed": verdict_counter.get("partially_confirmed", 0),
                "refuted": verdict_counter.get("refuted", 0),
                "contested": verdict_counter.get("contested", 0),
                "pending": verdict_counter.get("pending", 0),
            },
            "top_topics": dict(topic_counter.most_common(25)),
        },
        "quality_gates": {
            "schema_validation": "PASS",
            "referential_integrity": "PASS",
            "quotes_verified": f"{total_quotes_passed}/{total_quotes_checked}",
            "quotes_verified_pct": round(
                (total_quotes_passed / total_quotes_checked * 100.0) if total_quotes_checked else 0.0, 2
            ),
            "sha256_verified": f"{total_hashes_passed}/{total_hashes_checked}",
            "sha256_verified_pct": round(
                (total_hashes_passed / total_hashes_checked * 100.0) if total_hashes_checked else 0.0, 2
            ),
            "stage3_dedup_audit": {
                "input_claims": stage3_audit["input_count"],
                "potential_duplicate_pairs": stage3_audit["merged_duplicates_count"],
                "stance_flip_candidates": stage3_audit["stance_flip_candidate_count"],
            },
            "review_queue_count": len(verif_val["review_queue_ids"]),
        },
        "firewall": {
            "zone": "public_fair_use",
            "raw_full_text_exposed": False,
            "private_archive_fields_stripped": True,
            "stripped_field_count": len(FORBIDDEN_PRIVATE_KEYS),
            "fair_use_quote_ceiling_chars": FAIR_USE_QUOTE_CEILING,
        },
    }

    r6_audit = check_r6_anti_hedging(
        public_verifications,
        claims=public_claims,
        as_of_date=as_of_date,
    )
    metadata["quality_gates"]["r6_anti_hedging"] = r6_audit

    calibration_v3_1 = merge_calibration_v3_1_logs(
        discovered=discovered,
        public_claims=public_claims,
        public_verifications=public_verifications,
        as_of_date=as_of_date,
        built_at=built_at,
    )
    calibration_v3 = merge_calibration_v3_logs(
        discovered=discovered,
        public_claims=public_claims,
        public_verifications=public_verifications,
        as_of_date=as_of_date,
        built_at=built_at,
        calibration_v3_1=calibration_v3_1,
    )
    calibration_v2 = merge_calibration_v2_logs(
        discovered=discovered,
        public_claims=public_claims,
        as_of_date=as_of_date,
        built_at=built_at,
        post_v2_purged_count=calibration_v3["summary"]["purged_count"],
        historical_after_claims=(
            calibration_v3["summary"]["before_claims"]
            if calibration_v3["summary"]["shards_calibrated"] > 0
            else None
        ),
    )

    # Preserve frozen Round 2 & Round 3 30-claim snapshots whenever building the real calibrated corpus
    live_claim_ids = {str(c["id"]) for c in public_claims}
    v3_purged_ids = {str(p["id"]) for p in calibration_v3["purged"]}
    v31_purged_ids = {str(p["id"]) for p in calibration_v3_1["purged"]}
    if calibration_v3["summary"]["shards_calibrated"] > 0 or (
        ROUND2_AUDIT_30_SET and ROUND2_AUDIT_30_SET.issubset(live_claim_ids | v3_purged_ids)
    ):
        audit_round2_30 = list(ROUND2_AUDIT_30_IDS)
    else:
        audit_round2_30 = generate_audit_round2_sample(
            public_claims=public_claims,
            public_verifications=public_verifications,
            region_by_entity=region_by_entity,
            seed=ROUND2_SAMPLE_SEED,
            target_size=ROUND2_SAMPLE_SIZE,
        )
    if set(audit_round2_30) & ROUND1_AUDIT_50_SET:
        raise RuntimeError("audit_round2_30 leaked Round 1 claim IDs!")

    if calibration_v3_1["summary"]["shards_calibrated"] > 0 or (
        ROUND3_AUDIT_30_SET and ROUND3_AUDIT_30_SET.issubset(live_claim_ids | v31_purged_ids)
    ):
        audit_round3_30 = list(ROUND3_AUDIT_30_IDS)
    else:
        audit_round3_30 = generate_audit_round3_sample(
            public_claims=public_claims,
            public_verifications=public_verifications,
            region_by_entity=region_by_entity,
            excluded_ids=ROUND1_AUDIT_50_SET | set(audit_round2_30),
            seed=ROUND3_SAMPLE_SEED,
            target_size=ROUND3_SAMPLE_SIZE,
        )
    if set(audit_round3_30) & (ROUND1_AUDIT_50_SET | set(audit_round2_30)):
        raise RuntimeError("audit_round3_30 leaked Round 1 or Round 2 claim IDs!")

    calibration_v4_r7 = merge_calibration_v4_r7_logs(
        discovered=discovered,
        public_claims=public_claims,
        public_verifications=public_verifications,
        as_of_date=as_of_date,
        built_at=built_at,
    )

    audit_round4_50 = generate_audit_round4_sample(
        public_claims=public_claims,
        public_verifications=public_verifications,
        region_by_entity=region_by_entity,
        excluded_ids=ROUND1_AUDIT_50_SET | set(audit_round2_30) | set(audit_round3_30),
        seed=ROUND4_SAMPLE_SEED,
        target_size=ROUND4_SAMPLE_SIZE,
    )
    if set(audit_round4_50) & (ROUND1_AUDIT_50_SET | set(audit_round2_30) | set(audit_round3_30)):
        raise RuntimeError("audit_round4_50 leaked Round 1, Round 2, or Round 3 claim IDs!")

    recall_benchmark = build_recall_benchmark(
        repo_root=repo_root,
        entities=public_entities,
        public_claims=public_claims,
        public_verifications=public_verifications,
        scorecards=scorecards,
        calibration_v3_1=calibration_v3_1,
        as_of_date=as_of_date,
        built_at=built_at,
        strict_mapping=(dataset_dirs is None and len(discovered) >= 12),
    )
    metadata["counts"]["tier1_persons_total"] = recall_benchmark["tier1_coverage"]["total_tier1_persons"]
    metadata["counts"]["tier1_persons_qualified"] = recall_benchmark["tier1_coverage"]["qualified_tier1_persons"]
    metadata["counts"]["sample_tier_counts"] = recall_benchmark["sample_tier_counts"]

    coverage_ledger = build_coverage_ledger(
        repo_root=repo_root,
        entities=public_entities,
        official_blogs=public_blogs,
        claims=public_claims,
        verifications=public_verifications,
        scorecards=scorecards,
        dataset_summaries=dataset_summaries,
        metadata=metadata,
        calibration_v2=calibration_v2,
        calibration_v3=calibration_v3,
        calibration_v3_1=calibration_v3_1,
        calibration_v4_r7=calibration_v4_r7,
        recall_benchmark=recall_benchmark,
    )

    # 8. Write all public bundle files cleanly
    def _write_json(filename: str, payload: Any) -> None:
        p = target_dir / filename
        p.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    _write_json("entities.json", public_entities)
    _write_json("official_blogs.json", public_blogs)
    _write_json("claims.json", public_claims)
    _write_json("verifications.json", public_verifications)
    _write_json("scorecards.json", scorecards)
    _write_json("coverage_ledger.json", coverage_ledger)
    _write_json("calibration_v2.json", calibration_v2)
    _write_json("audit_round2_30.json", audit_round2_30)
    _write_json("calibration_v3.json", calibration_v3)
    _write_json("audit_round3_30.json", audit_round3_30)
    _write_json("audit_round4_50.json", audit_round4_50)
    _write_json("calibration_v3_1.json", calibration_v3_1)
    _write_json("calibration_v4_r7.json", calibration_v4_r7)
    _write_json("recall_benchmark.json", recall_benchmark)
    _write_json("metadata.json", metadata)

    llms_txt = render_llms_txt(
        entities=public_entities,
        official_blogs=public_blogs,
        claims=public_claims,
        verifications=public_verifications,
        scorecards=scorecards,
        metadata=metadata,
        coverage_ledger=coverage_ledger,
    )
    (target_dir / "llms.txt").write_text(llms_txt, encoding="utf-8")

    # 9. Post-write Two-Zone Storage Firewall scan (dynamically guarding all discovered shards)
    fw_audit = audit_two_zone_firewall(
        target_dir,
        public_claims,
        dataset_names=discovered_names,
        repo_root=repo_root,
    )
    metadata["firewall"]["post_write_audit"] = fw_audit
    _write_json("metadata.json", metadata)

    if not fw_audit["passed"]:
        raise RuntimeError(
            "TWO-ZONE FIREWALL VIOLATION DETECTED:\n"
            + "\n".join(f"  - {v}" for v in fw_audit["violations"])
        )

    return metadata


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Build Two-Zone Firewall compliant public_bundle/ for AI Claims Radar."
    )
    parser.add_argument("--out-dir", default=str(REPO_ROOT / "public_bundle"), help="Output directory")
    parser.add_argument("--as-of-date", default=DEFAULT_AS_OF_DATE, help="As-of date (YYYY-MM-DD)")
    parser.add_argument("--min-sample", type=int, default=DEFAULT_MIN_SAMPLE_THRESHOLD)
    parser.add_argument(
        "--datasets",
        nargs="+",
        default=None,
        help="Optional explicit dataset dirs relative to repo root (default: auto-discover all poc/*/ and datasets/*/ shards)",
    )
    args = parser.parse_args()

    try:
        meta = build_public_bundle(
            repo_root=REPO_ROOT,
            out_dir=Path(args.out_dir),
            dataset_dirs=args.datasets,
            as_of_date=args.as_of_date,
            min_sample_threshold=args.min_sample,
        )
    except Exception as exc:
        print(f"[FAIL] build_public_bundle: {exc}", file=sys.stderr)
        return 1

    c = meta["counts"]
    qg = meta["quality_gates"]
    fw = meta["firewall"]["post_write_audit"]
    ds_list = ", ".join(f"{d['dataset']}({d['claims']})" for d in meta["datasets_included"])
    print("=" * 72)
    print("AI Claims Radar — Public Bundle Built & Firewall Verified")
    print("=" * 72)
    print(f"Datasets merged  : {ds_list}")
    print(f"Entities / Labs  : {c['person_entities']} persons + {c['official_blogs']} official blogs")
    print(f"Claims / Verifs  : {c['total_claims']} claims | {c['total_verifications']} verifications")
    print(f"Scorecards       : {c['scored_entities']} scored entities ({c['qualified_entities']} min_sample_qualified >= {meta['min_sample_threshold']})")
    print(f"Quotes & SHA-256 : quotes={qg['quotes_verified']} ({qg['quotes_verified_pct']}%) | sha256={qg['sha256_verified']} ({qg['sha256_verified_pct']}%)")
    print(f"Two-Zone Firewall: PASS (scanned {len(fw['files_scanned'])} files, {fw['violation_count']} violations)")
    print(f"Output directory : {args.out_dir}")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
