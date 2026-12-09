#!/usr/bin/env python3
"""
stage2_extract.py (REC-166) — Stage 2 Bilingual Claim + Reasoning Extractor & Verbatim Quote Gate.

Provides:
  1. Bilingual (ZH/EN) Layer 1 + Layer 2 extraction prompt contract aligned with
     `schemas/claims.schema.json`.
  2. Integrated deterministic anti-hallucination verbatim `exact_quote` gate reusing
     `scripts/verify_quotes.py` matching & SHA-256 primitives plus Draft 2020-12 schema check.
  3. Retry-on-quote-mismatch orchestrator (`extract_claims_with_gate`) with closest-span
     diagnostic feedback and quarantine bucket for claims failing after max_retries.

Usage (deterministic gate validation over existing dataset):
  python3 -m pipeline.stage2_extract --validate-claims poc/us/claims.json --raw-sources poc/us/raw_sources.json
"""

from __future__ import annotations

import argparse
import importlib.util
import json
import re
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from jsonschema import Draft202012Validator

from pipeline import REPO_ROOT, SCHEMAS_DIR
from pipeline.stage1_filter import check_ironclad_r1_r2, check_ironclad_r7, strip_archive_header

FAIR_USE_TARGET_MAX_CHARS = 280
FAIR_USE_SCHEMA_MAX_CHARS = 1500
FAIR_USE_MIN_CHARS = 5


def _load_verify_quotes_module() -> Any:
    """Import scripts/verify_quotes.py cleanly without modifying it."""
    vq_path = REPO_ROOT / "scripts" / "verify_quotes.py"
    spec = importlib.util.spec_from_file_location("ai_claims_verify_quotes", vq_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Unable to load verify_quotes.py from {vq_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_VERIFY_QUOTES = _load_verify_quotes_module()
match_quote = _VERIFY_QUOTES.match_quote
normalize_whitespace = _VERIFY_QUOTES.normalize_whitespace
sha256_file = _VERIFY_QUOTES.sha256_file
audit_claims_file = _VERIFY_QUOTES.audit

_CLAIMS_SCHEMA_CACHE: Optional[Dict[str, Any]] = None


def _get_claims_validator() -> Draft202012Validator:
    global _CLAIMS_SCHEMA_CACHE
    if _CLAIMS_SCHEMA_CACHE is None:
        _CLAIMS_SCHEMA_CACHE = json.loads(
            (SCHEMAS_DIR / "claims.schema.json").read_text(encoding="utf-8")
        )
    return Draft202012Validator(_CLAIMS_SCHEMA_CACHE)


STAGE2_SYSTEM_PROMPT = """You are Stage 2 (Bilingual Claim + Reasoning Extractor) of the AI Claims Radar pipeline.
Extract all substantive, externally falsifiable public AI claims (`prediction`, `thesis`, `promise`) from the provided raw source document into a JSON array conforming strictly to `schemas/claims.schema.json`.

IRONCLAD QUALITY & VERIFIABILITY RULES (R1, R1+, R2, R3, R7 — ZERO EXCEPTIONS):
- **R1 (No Routine Launch PR / Delay Excuses / Earnings TAM Slides)**: NEVER extract routine model/product/paper launch announcements ("we launched X with Y score / open-sourced weights"), corporate PR delay excuses ("delayed to meet our high quality bar"), or generic earnings TAM slides. Extract ONLY genuine industry-wide forecasts, falsifiable architectural/economic theses, or major binding governance/safety/open-source commitments.
- **R1+ (No Own-Product Teasers, Startup Manifestos, or Internal Corporate Governance Rollouts)**: NEVER extract a company's own-model/own-device launch teasers (e.g., next-month preview releases, own-phone on-device model demos, search/platform feature rollouts), unshipped startup positioning manifestos lacking falsifiable benchmarks, or internal corporate safety/governance framework rollout announcements (e.g., internal Frontier Safety Framework updates).
- **R2 (No Unfalsifiable Policy Advocacy / Internal OKR Slogans)**: NEVER extract counterfactual policy warnings ("if regulators do X, country loses"), pure normative policy opinions, vague alliance PR, or untestable internal OKRs/slogans.
- **R3 (Independent External Verifiability Mandatory)**: NEVER extract self-certified claims that can ONLY be verified via the speaker/company's own blog or announcement (e.g., proprietary internal algorithm claims lacking independent 3rd-party benchmark, peer-reviewed, financial, or market verification). Every extracted claim MUST be externally checkable by independent 3rd parties.
- **R7a (No Off-Topic Non-AI Business)**: NEVER extract pure battery-factory, non-AI EV unit-delivery/price-war, e-commerce, or non-AI ERP claims lacking direct AI/compute/robotics/autonomous-driving substance.
- **R7b (No Zero-Risk Truisms or Engineering Retrospectives)**: NEVER extract statements that were already trivially true on the day spoken ("there is currently no humanoid supply chain", "the hand is half the difficulty", "cabling is often the bottleneck") or retrospective post-mortems carrying zero forward falsifiability risk. Every claim MUST carry a real chance of being proved right OR wrong.

MANDATORY LAYER 1 & LAYER 2 CONTRACT:
1. Layer 1 (Claim / Viewpoint):
   - Write neutral, precise bilingual summaries: `claim_summary_zh` (idiomatic Chinese) and `claim_summary_en` (pure English, zero CJK characters).
   - `exact_quote` MUST be copied 100% VERBATIM character-for-character from the raw document body in its ORIGINAL language. NEVER paraphrase, translate, combine non-contiguous sentences with '...', or edit punctuation.
   - Keep `exact_quote` concise under Fair Use (ideally <= 280 chars, absolute ceiling <= 1500 chars).
   - Provide `source_refs` containing `{"source_id": ..., "locator": "...", "url": ...}`.
2. Layer 2 (Reasoning & Underlying Premises):
   - Write bilingual causal syntheses (`reasoning_summary_zh`, `reasoning_summary_en`) explaining WHY the speaker held this view at the time.
   - Itemize concrete assumptions in `reasoning_premises` (pure English, array of >= 1 specific strings).
   - Classify `certainty_tone` (`definitive`, `high_confidence`, `probabilistic`, `conditional`, `hedged`, `speculative`, `aspirational`) and `is_contrarian` (boolean).
3. Output STRICT JSON array of Claim objects only. Return `[]` if no externally falsifiable claim passes R1–R3."""


def build_stage2_prompt(
    raw_text: str,
    source_meta: Dict[str, Any],
    retry_feedback: Optional[str] = None,
    max_body_chars: int = 24000,
) -> Tuple[str, str]:
    """Build (system_prompt, user_prompt) for Stage 2 claim extraction."""
    body = strip_archive_header(raw_text)
    excerpt = body[:max_body_chars]
    if len(body) > max_body_chars:
        excerpt += f"\n\n[... truncated {len(body) - max_body_chars} trailing chars ...]"

    feedback_block = ""
    if retry_feedback:
        feedback_block = (
            "\n\n=== RETRY FEEDBACK FROM DETERMINISTIC QUOTE GATE ===\n"
            f"{retry_feedback}\n"
            "Fix EVERY failing `exact_quote` by copying an EXACT contiguous substring from the RAW DOCUMENT BODY below.\n"
            "=== END RETRY FEEDBACK ===\n"
        )

    user_prompt = (
        f"Source Metadata:\n"
        f"- source_id: {source_meta.get('id')}\n"
        f"- entity_id: {source_meta.get('entity_id')}\n"
        f"- published_at: {source_meta.get('published_at')}\n"
        f"- original_url: {source_meta.get('original_url')}\n"
        f"- language: {source_meta.get('language')}\n"
        f"- title: {source_meta.get('title')}\n"
        f"{feedback_block}\n"
        f"--- RAW DOCUMENT BODY ---\n{excerpt}\n--- END RAW DOCUMENT BODY ---\n\n"
        "Return a strict JSON array of Layer 1 + Layer 2 Claim objects."
    )
    return STAGE2_SYSTEM_PROMPT, user_prompt


def parse_stage2_response(response_text: str) -> List[Dict[str, Any]]:
    """Parse raw LLM response text into a list of candidate Claim dicts."""
    cleaned = response_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    parsed = json.loads(cleaned)
    if isinstance(parsed, dict) and isinstance(parsed.get("claims"), list):
        return parsed["claims"]
    if isinstance(parsed, dict):
        return [parsed]
    if isinstance(parsed, list):
        return parsed
    raise ValueError("Stage 2 extractor response must be a JSON array (or object with 'claims')")


def _find_closest_snippet(quote: str, raw_text: str, window_chars: int = 240) -> Optional[str]:
    """Find the most token-overlapping sentence/paragraph in raw_text to guide retry prompts."""
    q_tokens = set(re.findall(r"[A-Za-z0-9]{3,}|[\u4e00-\u9fff]{2}", quote.lower()))
    if not q_tokens:
        return None
    paragraphs = [p.strip() for p in re.split(r"\n\s*\n+", raw_text) if p.strip()]
    best_score = 0.0
    best_para: Optional[str] = None
    for para in paragraphs:
        p_tokens = set(re.findall(r"[A-Za-z0-9]{3,}|[\u4e00-\u9fff]{2}", para.lower()))
        if not p_tokens:
            continue
        overlap = len(q_tokens & p_tokens) / max(len(q_tokens), 1)
        if overlap > best_score:
            best_score = overlap
            best_para = para
    if best_para and best_score >= 0.15:
        return best_para[:window_chars]
    return None


def validate_extracted_claim(
    claim: Dict[str, Any],
    raw_text: str,
    allow_typography_norm: bool = False,
    enforce_r1_r2: bool = False,
    enforce_r7: bool = False,
) -> Dict[str, Any]:
    """
    Validate a single candidate Claim against:
      1. Draft 2020-12 `schemas/claims.schema.json`
      2. Fair-Use `exact_quote` length guardrails
      3. 100% deterministic verbatim substring check via `scripts/verify_quotes.py`
      4. Optional Calibration v2/v3/v4 R1/R1+/R2/R7 claim-level rejection check (`enforce_r1_r2` / `enforce_r7`)
    """
    cid = str(claim.get("id") or "<missing_id>")
    errors: List[str] = []
    warnings: List[str] = []

    validator = _get_claims_validator()
    for err in validator.iter_errors(claim):
        path_str = ".".join(str(p) for p in err.path) or "<root>"
        errors.append(f"schema:{path_str}: {err.message}")

    quote = claim.get("exact_quote")
    match_mode: Optional[str] = None
    closest_hint: Optional[str] = None

    if not isinstance(quote, str) or len(quote.strip()) < FAIR_USE_MIN_CHARS:
        errors.append("quote: exact_quote missing or shorter than minimum length")
    else:
        if len(quote) > FAIR_USE_SCHEMA_MAX_CHARS:
            errors.append(
                f"fair_use: exact_quote length {len(quote)} exceeds hard cap {FAIR_USE_SCHEMA_MAX_CHARS}"
            )
        elif len(quote) > FAIR_USE_TARGET_MAX_CHARS:
            warnings.append(
                f"fair_use_advisory: exact_quote length {len(quote)} > target {FAIR_USE_TARGET_MAX_CHARS} chars"
            )
        match_mode = match_quote(quote, raw_text, allow_typography_norm=allow_typography_norm)
        if match_mode is None:
            closest_hint = _find_closest_snippet(quote, raw_text)
            errors.append("quote_mismatch: exact_quote not found verbatim in raw source text")

    if enforce_r1_r2 or enforce_r7:
        combined_claim_text = " ".join(
            str(claim.get(k) or "") for k in ("claim_summary_en", "claim_summary_zh", "exact_quote")
        )
        if enforce_r1_r2:
            r12 = check_ironclad_r1_r2(combined_claim_text, enforce_r7=True)
            if not r12["passed"]:
                errors.append(f"{r12['reason_code']}: {r12['reason']}")
        elif enforce_r7:
            r7 = check_ironclad_r7(combined_claim_text)
            if not r7["passed"]:
                errors.append(f"{r7['reason_code']}: {r7['reason']}")

    return {
        "claim_id": cid,
        "passed": len(errors) == 0,
        "match_mode": match_mode,
        "quote_len": len(quote) if isinstance(quote, str) else 0,
        "errors": errors,
        "warnings": warnings,
        "closest_hint": closest_hint,
    }


def extract_claims_with_gate(
    source_meta: Dict[str, Any],
    raw_text: str,
    extractor_fn: Callable[[str, str, int], str],
    max_retries: int = 2,
    allow_typography_norm: bool = False,
) -> Dict[str, Any]:
    """
    Run Stage 2 extraction with deterministic verbatim quote gate and retry-on-mismatch loop.

    `extractor_fn(system_prompt, user_prompt, attempt)` returns raw JSON text from an LLM/agent.
    Claims that pass both schema + verbatim quote verification are locked into `accepted`.
    Failing claims trigger targeted retry feedback up to `max_retries`; unresolved claims
    are isolated into `quarantined` and NEVER promoted into `accepted`.
    """
    accepted_by_id: Dict[str, Dict[str, Any]] = {}
    quarantined: List[Dict[str, Any]] = []
    attempt_logs: List[Dict[str, Any]] = []
    retry_feedback: Optional[str] = None

    for attempt in range(max_retries + 1):
        sys_prompt, user_prompt = build_stage2_prompt(
            raw_text=raw_text,
            source_meta=source_meta,
            retry_feedback=retry_feedback,
        )
        raw_response = extractor_fn(sys_prompt, user_prompt, attempt)
        try:
            candidates = parse_stage2_response(raw_response)
        except Exception as exc:
            attempt_logs.append({"attempt": attempt, "parse_error": str(exc)})
            retry_feedback = f"Previous response was not valid JSON ({exc}). Return a valid JSON array."
            continue

        failures_this_round: List[Dict[str, Any]] = []
        for claim in candidates:
            cid = str(claim.get("id") or f"unnamed_{attempt}_{len(failures_this_round)}")
            if cid in accepted_by_id:
                continue
            check = validate_extracted_claim(
                claim=claim,
                raw_text=raw_text,
                allow_typography_norm=allow_typography_norm,
            )
            if check["passed"]:
                accepted_by_id[cid] = claim
            else:
                failures_this_round.append({"claim": claim, "check": check})

        attempt_logs.append(
            {
                "attempt": attempt,
                "candidates_returned": len(candidates),
                "accepted_total": len(accepted_by_id),
                "failed_this_round": len(failures_this_round),
            }
        )

        if not failures_this_round:
            quarantined = []
            break

        if attempt < max_retries:
            feedback_lines: List[str] = []
            for item in failures_this_round:
                chk = item["check"]
                q_preview = str(item["claim"].get("exact_quote", ""))[:160]
                line = f"- Claim `{chk['claim_id']}` failed: {'; '.join(chk['errors'])}. Failing quote: {q_preview!r}"
                if chk.get("closest_hint"):
                    line += f" | Closest verbatim passage in source: {chk['closest_hint']!r}"
                feedback_lines.append(line)
            retry_feedback = "\n".join(feedback_lines)
        else:
            quarantined = [
                {"claim": item["claim"], "reasons": item["check"]["errors"]}
                for item in failures_this_round
            ]

    return {
        "stage": "stage2_extract",
        "source_id": source_meta.get("id"),
        "attempts_used": len(attempt_logs),
        "accepted_count": len(accepted_by_id),
        "quarantined_count": len(quarantined),
        "accepted": list(accepted_by_id.values()),
        "quarantined": quarantined,
        "attempt_logs": attempt_logs,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Stage 2: Validate claims against schema + verbatim quote gate."
    )
    parser.add_argument("--validate-claims", required=True, help="Path to claims.json")
    parser.add_argument("--raw-sources", required=True, help="Path to raw_sources.json")
    parser.add_argument("--strict-hash", action="store_true", help="Require 100% SHA-256 hash match")
    args = parser.parse_args()

    claims_path = Path(args.validate_claims)
    sources_path = Path(args.raw_sources)
    exit_code, report = audit_claims_file(
        claims_path=claims_path,
        sources_path=sources_path,
        base_dir=REPO_ROOT,
        strict_hash=args.strict_hash,
    )

    claims = json.loads(claims_path.read_text(encoding="utf-8"))
    validator = _get_claims_validator()
    schema_errors = [
        f"{'.'.join(str(p) for p in e.path) or '<root>'}: {e.message}"
        for e in validator.iter_errors(claims)
    ]

    print(
        f"[Stage 2 Gate] quotes={report['passed_claims']}/{report['total_claims']} "
        f"| hashes={report['hash_verified_sources']}/{report['total_raw_sources']} "
        f"| schema_errors={len(schema_errors)}"
    )
    for err in schema_errors[:10]:
        print(f"  [SCHEMA_ERR] {err}", file=sys.stderr)

    return 0 if (exit_code == 0 and not schema_errors) else 1


if __name__ == "__main__":
    sys.exit(main())
