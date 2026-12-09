"""
AI Claims Radar — Part 3 Modular 4-Stage Agent Processing Pipeline.

Stages:
  - stage1_filter: Deterministic pre-filter + LLM signal/noise prompt contract
  - stage2_extract: Bilingual Claim+Reasoning extraction + deterministic verbatim quote gate
  - stage3_dedup: Cross-source claim clustering/dedup + chronological stance-flip detection
  - stage4_verify: Evidence-First verification contract + deterministic scorecard rollup engine
"""

from __future__ import annotations

from pathlib import Path
from typing import Dict, Optional, Set, Tuple

PIPELINE_VERSION = "1.0.0"
METHODOLOGY_VERSION = "v1.0"
DEFAULT_AS_OF_DATE = "2026-12-06"
DEFAULT_WINDOW_START = "2022-11-30"
DEFAULT_MIN_SAMPLE_THRESHOLD = 5

REPO_ROOT = Path(__file__).resolve().parent.parent
SCHEMAS_DIR = REPO_ROOT / "schemas"

CANONICAL_CLAIM_TYPES: Tuple[str, ...] = ("prediction", "thesis", "promise")

CANONICAL_VERDICTS: Tuple[str, ...] = (
    "confirmed",
    "partially_confirmed",
    "refuted",
    "contested",
    "pending",
)

RESOLVED_VERDICTS: Set[str] = {"confirmed", "partially_confirmed", "refuted"}

VERDICT_SCORE_MAP: Dict[str, Optional[float]] = {
    "confirmed": 1.0,
    "partially_confirmed": 0.5,
    "refuted": 0.0,
    "contested": None,
    "pending": None,
}

CANONICAL_GAP_TAXONOMY: Tuple[str, ...] = (
    "aligned_execution",
    "timeline_overoptimism",
    "timeline_underestimation",
    "capability_overestimate",
    "capability_underestimate",
    "cost_deflation_surprise",
    "open_source_catchup",
    "architecture_shift",
    "commercialization_lag",
    "distribution_moat_shift",
    "enterprise_adoption_friction",
    "supply_chain_bottleneck",
    "regulatory_geopolitical_shock",
    "benchmark_vs_realworld_gap",
    "definition_goalpost_shift",
    "premise_invalidated",
    "stance_reversal",
    "premature_to_judge",
)

CANONICAL_GAP_TAXONOMY_SET: Set[str] = set(CANONICAL_GAP_TAXONOMY)

__all__ = [
    "PIPELINE_VERSION",
    "METHODOLOGY_VERSION",
    "DEFAULT_AS_OF_DATE",
    "DEFAULT_WINDOW_START",
    "DEFAULT_MIN_SAMPLE_THRESHOLD",
    "REPO_ROOT",
    "SCHEMAS_DIR",
    "CANONICAL_CLAIM_TYPES",
    "CANONICAL_VERDICTS",
    "RESOLVED_VERDICTS",
    "VERDICT_SCORE_MAP",
    "CANONICAL_GAP_TAXONOMY",
    "CANONICAL_GAP_TAXONOMY_SET",
]
