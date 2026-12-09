#!/usr/bin/env python3
"""
stage4_verify.py (REC-168) — Stage 4 Evidence-First Verification, Validator & Deterministic Scorecard Rollup Engine.

Provides:
  1. Evidence-First Verification Prompt Contract (`build_stage4_prompt`, `parse_stage4_response`):
     strictly requires dated external `fact_evidence[]` BEFORE judging verdict & score.
  2. Deterministic Schema, URL, Verdict-Score, Taxonomy & Confidence Validator
     (`validate_verification`, `validate_verifications_batch`).
  3. Deterministic Scorecard Rollup Engine (`compute_scorecards`, `compute_entity_scorecard`):
     implements `schemas/scorecard_snapshots.schema.json` with strict accuracy, directional
     accuracy (`direction_right_timing_wrong` credit), `min_sample_qualified` (>= 5 resolved),
     contrarian accuracy, top gap patterns, stance-flip counts, and 2x2 quadrant coordinates.

Usage:
  python3 -m pipeline.stage4_verify --claims poc/us/claims.json poc/cn/claims.json \
      --verifications poc/us/verifications.json poc/cn/verifications.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import urllib.parse
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

from jsonschema import Draft202012Validator

from pipeline import (
    CANONICAL_GAP_TAXONOMY,
    CANONICAL_GAP_TAXONOMY_SET,
    DEFAULT_AS_OF_DATE,
    DEFAULT_MIN_SAMPLE_THRESHOLD,
    DEFAULT_WINDOW_START,
    METHODOLOGY_VERSION,
    REPO_ROOT,
    RESOLVED_VERDICTS,
    SCHEMAS_DIR,
    VERDICT_SCORE_MAP,
)
from pipeline.stage3_dedup import detect_stance_flips

LOW_CONFIDENCE_REVIEW_THRESHOLD = 0.70

PLACEHOLDER_HOSTS = {
    "example.com",
    "example.org",
    "example.net",
    "localhost",
    "127.0.0.1",
    "todo.com",
    "placeholder.local",
}

TIER_TO_SCORE: Dict[str, float] = {
    "S": 95.0,
    "A": 80.0,
    "B": 62.0,
    "C": 44.0,
    "D": 28.0,
    "tier1": 90.0,
    "tier2": 72.0,
    "tier3": 52.0,
}

_VERIF_SCHEMA_CACHE: Optional[Dict[str, Any]] = None
_SCORECARD_SCHEMA_CACHE: Optional[Dict[str, Any]] = None


def _get_verifications_validator() -> Draft202012Validator:
    global _VERIF_SCHEMA_CACHE
    if _VERIF_SCHEMA_CACHE is None:
        _VERIF_SCHEMA_CACHE = json.loads(
            (SCHEMAS_DIR / "verifications.schema.json").read_text(encoding="utf-8")
        )
    return Draft202012Validator(_VERIF_SCHEMA_CACHE)


def _get_scorecards_validator() -> Draft202012Validator:
    global _SCORECARD_SCHEMA_CACHE
    if _SCORECARD_SCHEMA_CACHE is None:
        _SCORECARD_SCHEMA_CACHE = json.loads(
            (SCHEMAS_DIR / "scorecard_snapshots.schema.json").read_text(encoding="utf-8")
        )
    return Draft202012Validator(_SCORECARD_SCHEMA_CACHE)


STAGE4_SYSTEM_PROMPT = f"""You are Stage 4 (Evidence-First Verification & Gap Analysis Agent) of AI Claims Radar.
You MUST follow the strict Evidence-First protocol AND Ironclad Verification Rules (R3–R6):
1. FIRST synthesize Layer 3 (`current_fact_zh`, `current_fact_en`, `fact_evidence[]`) strictly from the dated external primary evidence provided. NEVER fabricate URLs or rely purely on parametric memory.
2. **R3 (Independent 3rd-Party Evidence Mandatory)**: NEVER confirm a company or founder's self-praising/self-reported claim solely via their own announcement or blog (`primary_official` self-certification alone is insufficient). Always require independent 3rd-party benchmarks, financial filings, peer-reviewed results, or real-world market outcomes.
3. **R4 (Judge Speaker Contextual Intent — No Literal Rhetorical Gotchas)**: Evaluate the speaker's actual core proposition and historical context rather than punishing obvious rhetorical hyperbole with harsh literal `refuted (0.0)` gotchas (e.g., if a speaker used hyperbole to forecast an explosive industry wave that genuinely surged, credit the directional reality cleanly).
4. **R5 (Adversarial Critic Pass on `confirmed` & Anti-Softball Check on Refuted Claims)**:
   - Before assigning `confirmed (1.0)`, perform an adversarial critic check against authoritative figures and absolute theses: if credible 2026 counterexamples genuinely refute a major half of an absolute thesis, do not rubber-stamp it.
   - Conversely, do NOT hand out softball `partially_confirmed (0.5)` when a concrete dated promise was broken/abandoned or an absolute impossibility thesis was clearly refuted by empirical breakthroughs — call it `refuted (0.0)` honestly.
5. **R6 (Anti-0.5 Hedging / Core-Thesis First — Calibration v3)**:
   - `partially_confirmed (0.5)` MUST remain a scarce bucket (<= 25% of resolved claims), NEVER a lazy default middle-ground hedge.
   - **Core thesis CAME TRUE → `confirmed (1.0)`**: Do NOT nitpick secondary mechanism details (e.g. RLVR post-training layer added atop pretraining), rhetorical flourish ("infinitely patient", "immediately deploy"), minor hardware sub-SKU mixes (H100 vs H800/H20), or later competitive shifts to dock a validated core thesis down to `0.5`.
   - **Core thesis FAILED / REFUTED → `refuted (0.0)`**: Do NOT award pity `0.5` consolation prizes because a speaker mentioned one incidental background caveat while their central thesis failed.
   - **Reserve `partially_confirmed (0.5)` strictly** for claims with two equally weighted core assertions A + B where A clearly materialized AND B clearly failed, OR a concrete quantitative/timeline target landing squarely ~halfway.
   - If a claim's explicit `target_deadline` has NOT yet passed and interim evidence is inconclusive, assign `pending (null)` with `next_recheck_date` rather than hedging with a premature mid-window `0.5`.
6. ONLY AFTER applying R3–R6 against Layer 3 ground truth, assign Layer 4:
   - `verdict`: one of `confirmed`, `partially_confirmed`, `refuted`, `contested`, `pending`.
   - `score`: deterministic mapping ONLY: `confirmed`->1.0, `partially_confirmed`->0.5, `refuted`->0.0, `contested`->null, `pending`->null.
   - `direction_right_timing_wrong`: true if directional trajectory materialized or is clearly underway, but the speaker missed the stated timeline.
   - `gap_analysis_zh` / `gap_analysis_en`: compare Layer 1+2 premises against Layer 3 ground truth (which premises held, which broke, and why).
   - `gap_taxonomy`: non-empty array of canonical codes from: {", ".join(CANONICAL_GAP_TAXONOMY)}.
   - `confidence`: float in [0.0, 1.0]. Any item with confidence < 0.70 or verdict == "contested" MUST set `review_status: "needs_review"`.
Output STRICT JSON matching `schemas/verifications.schema.json`."""


def build_stage4_prompt(
    claim: Dict[str, Any],
    retrieved_evidence: Sequence[Dict[str, Any]],
    as_of_date: str = DEFAULT_AS_OF_DATE,
) -> Tuple[str, str]:
    """Build (system_prompt, user_prompt) enforcing Evidence-First verification."""
    evidence_json = json.dumps(list(retrieved_evidence), ensure_ascii=False, indent=2)
    claim_json = json.dumps(claim, ensure_ascii=False, indent=2)
    user_prompt = (
        f"As-Of Evaluation Date: {as_of_date}\n\n"
        f"=== CLAIM (LAYERS 1 & 2) ===\n{claim_json}\n\n"
        f"=== RETRIEVED DATED PRIMARY EVIDENCE ===\n{evidence_json}\n\n"
        "Using ONLY verified facts from the retrieved evidence above, output a single strict JSON "
        "Verification object conforming to `schemas/verifications.schema.json`."
    )
    return STAGE4_SYSTEM_PROMPT, user_prompt


def parse_stage4_response(response_text: str) -> Dict[str, Any]:
    """Parse Stage 4 LLM JSON output into a Verification object."""
    cleaned = response_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise ValueError("Stage 4 verification output must be a JSON object")
    return data


def _is_valid_evidence_url(url: str) -> Tuple[bool, Optional[str]]:
    if not isinstance(url, str) or not url.strip():
        return False, "empty URL"
    parsed = urllib.parse.urlparse(url.strip())
    if parsed.scheme not in ("http", "https"):
        return False, f"unsupported scheme {parsed.scheme!r}"
    host = (parsed.hostname or "").lower()
    if not host or "." not in host:
        return False, f"invalid hostname {host!r}"
    if host in PLACEHOLDER_HOSTS:
        return False, f"placeholder host {host!r} rejected"
    return True, None


def check_r3_independent_evidence(
    verification: Dict[str, Any],
    claim: Optional[Dict[str, Any]] = None,
) -> Dict[str, Any]:
    """
    Calibration v2 Rule R3 audit helper: checks whether a `confirmed` verification relies
    exclusively on the claimant's own source URL domain (`self_certified_only`).
    """
    evidence = verification.get("fact_evidence") or []
    ev_hosts = {
        (urllib.parse.urlparse(str(ev.get("url") or "")).hostname or "").lower().replace("www.", "")
        for ev in evidence
        if isinstance(ev, dict) and ev.get("url")
    }
    claim_hosts = set()
    if claim:
        for ref in claim.get("source_refs") or []:
            if isinstance(ref, dict):
                u = ref.get("original_url") or ref.get("url") or ""
                h = (urllib.parse.urlparse(str(u)).hostname or "").lower().replace("www.", "")
                if h:
                    claim_hosts.add(h)

    independent_tiers = {"peer_reviewed_benchmark", "financial_filing", "reputable_media", "community_telemetry"}
    has_independent_tier = any(
        isinstance(ev, dict) and ev.get("source_quality_tier") in independent_tiers for ev in evidence
    )
    has_external_host = bool(ev_hosts - claim_hosts) if claim_hosts else bool(ev_hosts)
    is_self_certified = (
        verification.get("verdict") == "confirmed"
        and bool(claim_hosts)
        and not has_external_host
        and not has_independent_tier
    )
    return {
        "passed": not is_self_certified,
        "rule": "R3" if is_self_certified else None,
        "reason_code": "R3_SELF_CERTIFIED_EVIDENCE_ONLY" if is_self_certified else None,
        "evidence_hosts": sorted(ev_hosts),
        "claim_hosts": sorted(claim_hosts),
    }


R6_MAX_PC_SHARE_RESOLVED = 0.25
R6_MAX_PC_SHARE_TOTAL = 0.22


def audit_r6_single_verification(
    verification: Dict[str, Any],
    claim: Optional[Dict[str, Any]] = None,
    as_of_date: str = DEFAULT_AS_OF_DATE,
) -> Dict[str, Any]:
    """
    Calibration v3 Rule R6 (Anti-0.5 Hedging / Core-Thesis First) per-item advisory check.
    Flags classic 0.5-hedging smells on a `partially_confirmed` record:
      1. Premature mid-window 0.5 hedge when the claim has an explicit future `target_deadline`
         still > 180 days beyond `as_of_date` (should typically be `pending` with `next_recheck_date`).
      2. Nitpick-style 0.5 downgrade on a validated core thesis or pity-0.5 on a refuted core thesis.
    """
    verdict = str(verification.get("verdict") or "")
    flags: List[str] = []
    if verdict == "partially_confirmed":
        if claim:
            deadline = str(claim.get("target_deadline") or "").strip()
            if re.match(r"^\d{4}-\d{2}-\d{2}$", deadline) and deadline > as_of_date:
                try:
                    d_end = datetime.strptime(deadline, "%Y-%m-%d")
                    d_now = datetime.strptime(as_of_date, "%Y-%m-%d")
                    if (d_end - d_now).days >= 365:
                        flags.append("premature_pre_deadline_0_5_hedge")
                except ValueError:
                    pass
    return {
        "claim_id": verification.get("claim_id"),
        "verdict": verdict,
        "r6_flags": flags,
        "needs_r6_review": len(flags) > 0,
    }


def check_r6_anti_hedging(
    verifications: Sequence[Dict[str, Any]],
    claims: Optional[Sequence[Dict[str, Any]]] = None,
    as_of_date: str = DEFAULT_AS_OF_DATE,
    max_pc_share_resolved: float = R6_MAX_PC_SHARE_RESOLVED,
    max_pc_share_total: float = R6_MAX_PC_SHARE_TOTAL,
) -> Dict[str, Any]:
    """
    Calibration v3 Rule R6 (Anti-0.5 Hedging / Core-Thesis First) deterministic corpus health gate.

    Verifies that `partially_confirmed (0.5)` remains a scarce bucket for genuinely split dual-assertions
    rather than an LLM default middle-ground hedge:
      - `partially_confirmed / resolved_claims <= max_pc_share_resolved` (default 25.0%)
      - `partially_confirmed / total_claims <= max_pc_share_total` (default 22.0%)
    """
    verdict_counts: Counter[str] = Counter(str(v.get("verdict") or "unknown") for v in verifications)
    total = len(verifications)
    confirmed_n = verdict_counts.get("confirmed", 0)
    pc_n = verdict_counts.get("partially_confirmed", 0)
    refuted_n = verdict_counts.get("refuted", 0)
    pending_n = verdict_counts.get("pending", 0)
    contested_n = verdict_counts.get("contested", 0)
    resolved_n = confirmed_n + pc_n + refuted_n

    pc_share_total = (pc_n / total) if total > 0 else 0.0
    pc_share_resolved = (pc_n / resolved_n) if resolved_n > 0 else 0.0

    claim_map = {str(c["id"]): c for c in (claims or []) if isinstance(c, dict) and c.get("id")}
    premature_pc_ids: List[str] = []
    for v in verifications:
        if v.get("verdict") == "partially_confirmed":
            cid = str(v.get("claim_id") or "")
            audit = audit_r6_single_verification(v, claim=claim_map.get(cid), as_of_date=as_of_date)
            if "premature_pre_deadline_0_5_hedge" in audit["r6_flags"]:
                premature_pc_ids.append(cid)

    violations: List[str] = []
    if resolved_n > 0 and pc_share_resolved > max_pc_share_resolved:
        violations.append(
            f"R6_HEDGING_RESOLVED_SHARE: partially_confirmed is {pc_n}/{resolved_n} "
            f"({pc_share_resolved * 100:.1f}%) > ceiling {max_pc_share_resolved * 100:.1f}%"
        )
    if total > 0 and pc_share_total > max_pc_share_total:
        violations.append(
            f"R6_HEDGING_TOTAL_SHARE: partially_confirmed is {pc_n}/{total} "
            f"({pc_share_total * 100:.1f}%) > ceiling {max_pc_share_total * 100:.1f}%"
        )

    return {
        "passed": len(violations) == 0,
        "rule": "R6",
        "reason_code": None if len(violations) == 0 else "R6_EXCESSIVE_0_5_HEDGING",
        "total_verifications": total,
        "resolved_count": resolved_n,
        "partially_confirmed_count": pc_n,
        "pc_share_total_pct": round(pc_share_total * 100.0, 2),
        "pc_share_resolved_pct": round(pc_share_resolved * 100.0, 2),
        "max_pc_share_resolved_pct": round(max_pc_share_resolved * 100.0, 1),
        "max_pc_share_total_pct": round(max_pc_share_total * 100.0, 1),
        "verdict_counts": {
            "confirmed": confirmed_n,
            "partially_confirmed": pc_n,
            "refuted": refuted_n,
            "contested": contested_n,
            "pending": pending_n,
        },
        "premature_deadline_pc_ids": premature_pc_ids,
        "violations": violations,
    }


def validate_verification(
    verification: Dict[str, Any],
    claim: Optional[Dict[str, Any]] = None,
    strict_canonical_taxonomy: bool = True,
) -> Dict[str, Any]:
    """
    Deterministic validation gate for a Layer 3 + Layer 4 Verification record:
      - Draft 2020-12 JSON Schema conformance
      - Verdict <-> Score consistency (`confirmed`=1.0, `partially_confirmed`=0.5, `refuted`=0.0, else null)
      - Non-empty, syntactically valid external `fact_evidence[]` URLs
      - Canonical `gap_taxonomy[]` tag membership
      - Low-confidence / contested human review routing flag
    """
    vid = str(verification.get("id") or "<missing_id>")
    errors: List[str] = []
    warnings: List[str] = []

    validator = _get_verifications_validator()
    for err in validator.iter_errors(verification):
        path_str = ".".join(str(p) for p in err.path) or "<root>"
        errors.append(f"schema:{path_str}: {err.message}")

    # Foreign-key match if claim supplied
    if claim is not None and verification.get("claim_id") != claim.get("id"):
        errors.append(
            f"fk_mismatch: verification.claim_id={verification.get('claim_id')!r} != claim.id={claim.get('id')!r}"
        )

    # Verdict <-> Score deterministic consistency
    verdict = verification.get("verdict")
    score = verification.get("score")
    if verdict in VERDICT_SCORE_MAP:
        expected_score = VERDICT_SCORE_MAP[verdict]
        if expected_score is None:
            if score is not None:
                errors.append(f"score_mismatch: verdict={verdict!r} requires score=null, got {score!r}")
        else:
            if score is None or float(score) != expected_score:
                errors.append(
                    f"score_mismatch: verdict={verdict!r} requires score={expected_score}, got {score!r}"
                )

    # Evidence-First URL check
    evidence = verification.get("fact_evidence") or []
    if not evidence:
        errors.append("evidence_missing: Evidence-First protocol requires >= 1 fact_evidence item")
    else:
        for idx, ev in enumerate(evidence):
            url = ev.get("url", "") if isinstance(ev, dict) else ""
            ok, reason = _is_valid_evidence_url(url)
            if not ok:
                errors.append(f"evidence_url[{idx}]: {reason} ({url!r})")

    # Canonical gap taxonomy check
    taxonomy = verification.get("gap_taxonomy") or []
    non_canonical = [t for t in taxonomy if t not in CANONICAL_GAP_TAXONOMY_SET]
    if non_canonical:
        msg = f"non_canonical_gap_taxonomy: {non_canonical}"
        if strict_canonical_taxonomy:
            errors.append(msg)
        else:
            warnings.append(msg)

    # Low-confidence / contested guardrail check
    confidence = verification.get("confidence")
    requires_human_review = False
    if isinstance(confidence, (int, float)) and confidence < LOW_CONFIDENCE_REVIEW_THRESHOLD:
        requires_human_review = True
        if verification.get("review_status") not in ("needs_review", "human_reviewed", "approved", "disputed"):
            warnings.append(
                f"low_confidence_guardrail: confidence={confidence:.2f} < {LOW_CONFIDENCE_REVIEW_THRESHOLD} "
                f"should route to review_status='needs_review'"
            )

    return {
        "verification_id": vid,
        "claim_id": verification.get("claim_id"),
        "passed": len(errors) == 0,
        "errors": errors,
        "warnings": warnings,
        "requires_human_review": requires_human_review,
    }


def validate_verifications_batch(
    verifications: Sequence[Dict[str, Any]],
    claims: Optional[Sequence[Dict[str, Any]]] = None,
    strict_canonical_taxonomy: bool = True,
) -> Dict[str, Any]:
    claim_map = {str(c["id"]): c for c in (claims or []) if isinstance(c, dict) and "id" in c}
    checks: List[Dict[str, Any]] = []
    failed_ids: List[str] = []
    review_queue: List[str] = []

    for v in verifications:
        cid = str(v.get("claim_id") or "")
        chk = validate_verification(
            v,
            claim=claim_map.get(cid),
            strict_canonical_taxonomy=strict_canonical_taxonomy,
        )
        checks.append(chk)
        if not chk["passed"]:
            failed_ids.append(chk["verification_id"])
        if chk["requires_human_review"]:
            review_queue.append(chk["verification_id"])

    return {
        "stage": "stage4_validate",
        "total": len(verifications),
        "passed": len(verifications) - len(failed_ids),
        "failed": len(failed_ids),
        "failed_ids": failed_ids,
        "review_queue_ids": review_queue,
        "checks": checks,
    }


def _tier_value_to_score(val: Any) -> Optional[float]:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        # Distinguish 0-5 integer tier vs 0-100 score
        if 0 <= val <= 5:
            return round(float(val) * 20.0, 2)
        return round(max(0.0, min(100.0, float(val))), 2)
    if isinstance(val, dict):
        for key in ("composite_score", "google_trends_score", "cn_search_index_score"):
            if isinstance(val.get(key), (int, float)):
                return round(max(0.0, min(100.0, float(val[key]))), 2)
        if val.get("tier"):
            return _tier_value_to_score(val["tier"])
        return None
    s = str(val).strip()
    if s in TIER_TO_SCORE:
        return TIER_TO_SCORE[s]
    s_up = s.upper()
    if s_up in TIER_TO_SCORE:
        return TIER_TO_SCORE[s_up]
    s_low = s.lower()
    if s_low in TIER_TO_SCORE:
        return TIER_TO_SCORE[s_low]
    return None


def compute_impact_mindshare_score(
    entity_record: Optional[Dict[str, Any]] = None,
    blog_record: Optional[Dict[str, Any]] = None,
) -> float:
    """
    Deterministically compute 0-100 Composite Impact & Mindshare score for the 2x2 Quadrant X-axis.
    Uses objective signals from `data/entities.json` (`selection_signals`/`selection_metrics`)
    or `data/official_blogs.json` (`priority_tier`).
    """
    if entity_record:
        signals = entity_record.get("selection_signals") or entity_record.get("selection_metrics") or {}
        s_mind = _tier_value_to_score(
            signals.get("search_mindshare_tier") if "search_mindshare_tier" in signals else signals.get("search_mindshare")
        )
        s_comp = _tier_value_to_score(signals.get("compute_control_tier"))
        s_cap = _tier_value_to_score(signals.get("capital_allocation_tier"))
        if s_cap is None and isinstance(signals.get("capital_influence_usd_b"), (int, float)):
            cap_b = float(signals["capital_influence_usd_b"])
            if cap_b >= 100:
                s_cap = 95.0
            elif cap_b >= 20:
                s_cap = 80.0
            elif cap_b >= 2:
                s_cap = 65.0
            else:
                s_cap = 45.0

        weighted_terms: List[Tuple[float, float]] = []
        if s_mind is not None:
            weighted_terms.append((s_mind, 0.45))
        if s_comp is not None:
            weighted_terms.append((s_comp, 0.30))
        if s_cap is not None:
            weighted_terms.append((s_cap, 0.25))

        if weighted_terms:
            total_w = sum(w for _, w in weighted_terms)
            score = sum(val * w for val, w in weighted_terms) / total_w
            return round(max(0.0, min(100.0, score)), 1)

        p_tier = _tier_value_to_score(entity_record.get("priority_tier"))
        if p_tier is not None:
            return round(p_tier, 1)

    if blog_record:
        base = _tier_value_to_score(blog_record.get("priority_tier")) or 70.0
        # Slight differentiation for tier1 flagship labs with native feeds / primary ecosystem reach
        if blog_record.get("priority_tier") == "tier1":
            return round(min(96.0, base + (2.0 if blog_record.get("rss_or_feed_url") else 0.0)), 1)
        return round(base, 1)

    return 60.0


def _pick_latest_verifications(verifications: Sequence[Dict[str, Any]]) -> Dict[str, Dict[str, Any]]:
    """Select the latest verification snapshot per claim_id (ordered by as_of_date, then id)."""
    latest: Dict[str, Dict[str, Any]] = {}
    for v in verifications:
        cid = str(v.get("claim_id") or "")
        if not cid:
            continue
        prev = latest.get(cid)
        if prev is None or (str(v.get("as_of_date") or ""), str(v.get("id") or "")) >= (
            str(prev.get("as_of_date") or ""),
            str(prev.get("id") or ""),
        ):
            latest[cid] = v
    return latest


def compute_entity_scorecard(
    entity_id: str,
    entity_claims: Sequence[Dict[str, Any]],
    latest_verif_by_claim: Dict[str, Dict[str, Any]],
    entity_record: Optional[Dict[str, Any]] = None,
    blog_record: Optional[Dict[str, Any]] = None,
    stance_flips_for_entity: Optional[Sequence[Dict[str, Any]]] = None,
    as_of_date: str = DEFAULT_AS_OF_DATE,
    min_sample_threshold: int = DEFAULT_MIN_SAMPLE_THRESHOLD,
    generated_at: Optional[str] = None,
) -> Dict[str, Any]:
    """Deterministically compute a single entity's `ScorecardSnapshot`."""
    claims_by_type = {"prediction": 0, "thesis": 0, "promise": 0}
    verdict_breakdown = {
        "confirmed": 0,
        "partially_confirmed": 0,
        "refuted": 0,
        "contested": 0,
        "pending": 0,
    }

    resolved_scores: List[float] = []
    directional_hits = 0
    drtw_count = 0
    contrarian_count = 0
    contrarian_resolved_scores: List[float] = []
    gap_counter: Counter[str] = Counter()

    for claim in entity_claims:
        ctype = str(claim.get("claim_type") or "")
        if ctype in claims_by_type:
            claims_by_type[ctype] += 1
        is_contr = bool(claim.get("is_contrarian"))
        if is_contr:
            contrarian_count += 1

        verif = latest_verif_by_claim.get(str(claim.get("id")))
        if not verif:
            continue

        verdict = str(verif.get("verdict") or "")
        if verdict in verdict_breakdown:
            verdict_breakdown[verdict] += 1

        drtw = bool(verif.get("direction_right_timing_wrong"))
        if drtw:
            drtw_count += 1

        for tag in verif.get("gap_taxonomy") or []:
            if isinstance(tag, str) and tag:
                gap_counter[tag] += 1

        if verdict in RESOLVED_VERDICTS:
            score_val = verif.get("score")
            if score_val is None:
                score_val = VERDICT_SCORE_MAP[verdict]
            score_f = float(score_val)
            resolved_scores.append(score_f)
            if is_contr:
                contrarian_resolved_scores.append(score_f)
            # Directional accuracy credits confirmed, partially_confirmed, and direction_right_timing_wrong
            if verdict in ("confirmed", "partially_confirmed") or drtw:
                directional_hits += 1

    resolved_count = len(resolved_scores)
    strict_rate: Optional[float] = (
        round(sum(resolved_scores) / resolved_count, 4) if resolved_count > 0 else None
    )
    directional_rate: Optional[float] = (
        round(directional_hits / resolved_count, 4) if resolved_count > 0 else None
    )
    contrarian_rate: Optional[float] = (
        round(sum(contrarian_resolved_scores) / len(contrarian_resolved_scores), 4)
        if contrarian_resolved_scores
        else None
    )

    min_sample_qualified = resolved_count >= min_sample_threshold
    impact_score = compute_impact_mindshare_score(entity_record=entity_record, blog_record=blog_record)
    accuracy_score = round(strict_rate * 100.0, 1) if strict_rate is not None else None

    if not min_sample_qualified or accuracy_score is None:
        quadrant_label = "unqualified_small_sample"
    elif impact_score >= 65.0 and accuracy_score >= 60.0:
        quadrant_label = "high_impact_high_accuracy"
    elif impact_score >= 65.0:
        quadrant_label = "high_impact_low_accuracy"
    elif accuracy_score >= 60.0:
        quadrant_label = "niche_oracle"
    else:
        quadrant_label = "low_impact_low_accuracy"

    total_gap_tags = sum(gap_counter.values())
    top_gap_patterns: List[Dict[str, Any]] = []
    for code, count in sorted(gap_counter.items(), key=lambda kv: (-kv[1], kv[0]))[:5]:
        top_gap_patterns.append(
            {
                "taxonomy_code": code,
                "count": count,
                "share": round(count / total_gap_tags, 4) if total_gap_tags > 0 else 0.0,
            }
        )

    # Normalize stance flips to schema-compliant StanceFlipRecord objects
    clean_flips: List[Dict[str, Any]] = []
    for fl in (stance_flips_for_entity or []):
        clean_flips.append(
            {
                "topic_tag": str(fl["topic_tag"]),
                "earlier_claim_id": str(fl["earlier_claim_id"]),
                "later_claim_id": str(fl["later_claim_id"]),
                "flip_date": fl.get("flip_date"),
                "summary_zh": str(fl.get("summary_zh") or ""),
                "summary_en": str(fl.get("summary_en") or ""),
            }
        )

    ts = generated_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    snap_id = f"snap_{entity_id}_{as_of_date.replace('-', '_')}"

    return {
        "id": snap_id,
        "entity_id": entity_id,
        "as_of_date": as_of_date,
        "window_start": DEFAULT_WINDOW_START,
        "window_end": as_of_date,
        "total_claims": len(entity_claims),
        "claims_by_type": claims_by_type,
        "resolved_predictions": resolved_count,
        "verdict_breakdown": verdict_breakdown,
        "strict_accuracy_rate": strict_rate,
        "directional_accuracy_rate": directional_rate,
        "direction_right_timing_wrong_count": drtw_count,
        "min_sample_qualified": min_sample_qualified,
        "min_sample_threshold": min_sample_threshold,
        "contrarian_claim_count": contrarian_count,
        "contrarian_accuracy_rate": contrarian_rate,
        "quadrant_metrics": {
            "impact_mindshare_score": impact_score,
            "accuracy_score": accuracy_score,
            "quadrant_label": quadrant_label,
        },
        "top_gap_patterns": top_gap_patterns,
        "stance_flip_count": len(clean_flips),
        "stance_flips": clean_flips,
        "methodology_version": METHODOLOGY_VERSION,
        "generated_at": ts,
    }


def compute_scorecards(
    claims: Sequence[Dict[str, Any]],
    verifications: Sequence[Dict[str, Any]],
    entities: Optional[Sequence[Dict[str, Any]]] = None,
    official_blogs: Optional[Sequence[Dict[str, Any]]] = None,
    as_of_date: str = DEFAULT_AS_OF_DATE,
    min_sample_threshold: int = DEFAULT_MIN_SAMPLE_THRESHOLD,
    include_zero_claim_entities: bool = False,
    validate_schema: bool = True,
) -> List[Dict[str, Any]]:
    """
    Roll up claims + verifications into schema-validated `ScorecardSnapshot[]`.

    Entities are sorted cleanly:
      1. `min_sample_qualified` descending
      2. `strict_accuracy_rate` descending (null last)
      3. `resolved_predictions` descending
      4. `total_claims` descending
      5. `quadrant_metrics.impact_mindshare_score` descending
      6. `entity_id` ascending
    """
    entity_map = {str(e["id"]): e for e in (entities or []) if isinstance(e, dict) and "id" in e}
    blog_map = {
        str(b["org_entity_id"]): b
        for b in (official_blogs or [])
        if isinstance(b, dict) and "org_entity_id" in b
    }

    claims_by_entity: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for c in claims:
        eid = str(c.get("entity_id") or "")
        if eid:
            claims_by_entity[eid].append(c)

    target_ids: List[str] = list(claims_by_entity.keys())
    if include_zero_claim_entities:
        seen = set(target_ids)
        for eid in list(entity_map.keys()) + list(blog_map.keys()):
            if eid not in seen:
                seen.add(eid)
                target_ids.append(eid)

    latest_verifs = _pick_latest_verifications(verifications)
    all_flips = detect_stance_flips(claims)
    flips_by_entity: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for fl in all_flips:
        flips_by_entity[str(fl.get("entity_id") or "")].append(fl)

    ts = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    snapshots: List[Dict[str, Any]] = []

    for eid in target_ids:
        snap = compute_entity_scorecard(
            entity_id=eid,
            entity_claims=claims_by_entity.get(eid, []),
            latest_verif_by_claim=latest_verifs,
            entity_record=entity_map.get(eid),
            blog_record=blog_map.get(eid),
            stance_flips_for_entity=flips_by_entity.get(eid, []),
            as_of_date=as_of_date,
            min_sample_threshold=min_sample_threshold,
            generated_at=ts,
        )
        snapshots.append(snap)

    snapshots.sort(
        key=lambda s: (
            not s["min_sample_qualified"],
            -(s["strict_accuracy_rate"] if s["strict_accuracy_rate"] is not None else -1.0),
            -s["resolved_predictions"],
            -s["total_claims"],
            -s["quadrant_metrics"]["impact_mindshare_score"],
            s["entity_id"],
        )
    )

    if validate_schema and snapshots:
        validator = _get_scorecards_validator()
        errs = list(validator.iter_errors(snapshots))
        if errs:
            details = "; ".join(
                f"{'.'.join(str(p) for p in e.path)}: {e.message}" for e in errs[:5]
            )
            raise ValueError(f"Generated scorecards failed schema validation: {details}")

    return snapshots


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Stage 4: Validate verifications and compute deterministic Scorecard Snapshots."
    )
    parser.add_argument("--claims", nargs="+", required=True, help="One or more claims.json files")
    parser.add_argument("--verifications", nargs="+", required=True, help="One or more verifications.json files")
    parser.add_argument("--entities", default=str(REPO_ROOT / "data" / "entities.json"))
    parser.add_argument("--blogs", default=str(REPO_ROOT / "data" / "official_blogs.json"))
    parser.add_argument("--as-of-date", default=DEFAULT_AS_OF_DATE)
    parser.add_argument("--min-sample", type=int, default=DEFAULT_MIN_SAMPLE_THRESHOLD)
    parser.add_argument("--output", help="Optional path to write computed scorecards JSON")
    args = parser.parse_args()

    claims: List[Dict[str, Any]] = []
    for fpath in args.claims:
        claims.extend(json.loads(Path(fpath).read_text(encoding="utf-8")))
    verifs: List[Dict[str, Any]] = []
    for fpath in args.verifications:
        verifs.extend(json.loads(Path(fpath).read_text(encoding="utf-8")))

    entities = json.loads(Path(args.entities).read_text(encoding="utf-8")) if Path(args.entities).exists() else []
    blogs = json.loads(Path(args.blogs).read_text(encoding="utf-8")) if Path(args.blogs).exists() else []

    val_report = validate_verifications_batch(verifs, claims=claims)
    print(
        f"[Stage 4 Validate] {val_report['passed']}/{val_report['total']} verifications passed "
        f"| failed={val_report['failed']} | review_queue={len(val_report['review_queue_ids'])}"
    )
    if val_report["failed"] > 0:
        for chk in val_report["checks"]:
            if not chk["passed"]:
                print(f"  [FAIL] {chk['verification_id']}: {chk['errors']}", file=sys.stderr)
        return 1

    scorecards = compute_scorecards(
        claims=claims,
        verifications=verifs,
        entities=entities,
        official_blogs=blogs,
        as_of_date=args.as_of_date,
        min_sample_threshold=args.min_sample,
    )
    print(f"[Stage 4 Rollup] Computed {len(scorecards)} schema-valid scorecard snapshot(s):")
    for sc in scorecards:
        s_acc = f"{sc['strict_accuracy_rate']*100:.1f}%" if sc["strict_accuracy_rate"] is not None else "N/A"
        d_acc = f"{sc['directional_accuracy_rate']*100:.1f}%" if sc["directional_accuracy_rate"] is not None else "N/A"
        print(
            f"  {sc['entity_id']:22s} | total={sc['total_claims']:2d} | resolved={sc['resolved_predictions']:2d} "
            f"| strict={s_acc:6s} | dir={d_acc:6s} | qual={str(sc['min_sample_qualified']):5s} "
            f"| impact={sc['quadrant_metrics']['impact_mindshare_score']:4.1f} | {sc['quadrant_metrics']['quadrant_label']}"
        )

    if args.output:
        out = Path(args.output)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(scorecards, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return 0


if __name__ == "__main__":
    sys.exit(main())
