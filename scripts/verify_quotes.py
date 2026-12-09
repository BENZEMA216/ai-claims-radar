#!/usr/bin/env python3
"""
verify_quotes.py - Deterministic anti-hallucination audit gate for AI Claims Radar.

Checks EVERY claim's `exact_quote` in claims.json against the saved raw text file(s)
referenced in raw_sources.json (exact or whitespace-normalized substring match),
and verifies SHA-256 content_hash integrity of every referenced raw text file.

Pure Python 3 standard library (zero third-party dependencies).

Usage:
  python3 scripts/verify_quotes.py poc/us/claims.json poc/us/raw_sources.json
  python3 scripts/verify_quotes.py poc/cn/claims.json poc/cn/raw_sources.json --strict-hash
"""

import argparse
import hashlib
import json
import re
import sys
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


def normalize_whitespace(text: str) -> str:
    """Collapse all Unicode whitespace runs into a single ASCII space."""
    return re.sub(r"\s+", " ", text.replace("\u00a0", " ")).strip()


def normalize_typography(text: str) -> str:
    """Normalize smart quotes and dashes on top of whitespace normalization."""
    s = normalize_whitespace(text)
    replacements = {
        "\u2018": "'",
        "\u2019": "'",
        "\u201c": '"',
        "\u201d": '"',
        "\u2013": "-",
        "\u2014": "--",
        "\u2026": "...",
    }
    for src, dst in replacements.items():
        s = s.replace(src, dst)
    return s


def load_records(path: Path, wrapper_keys: Tuple[str, ...]) -> List[Dict[str, Any]]:
    with path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, list):
        return data
    if isinstance(data, dict):
        for key in wrapper_keys:
            if isinstance(data.get(key), list):
                return data[key]
    raise ValueError(f"Expected JSON array (or object with {wrapper_keys}) in {path}")


def resolve_raw_path(
    raw_text_path: str,
    claims_path: Path,
    sources_path: Path,
    base_dir: Optional[Path],
) -> Optional[Path]:
    candidate = Path(raw_text_path)
    if candidate.is_absolute() and candidate.exists():
        return candidate

    search_roots: List[Path] = []
    if base_dir is not None:
        search_roots.append(base_dir)
    search_roots.extend([
        Path.cwd(),
        Path(__file__).resolve().parent.parent,
        sources_path.resolve().parent,
        claims_path.resolve().parent,
        sources_path.resolve().parent.parent,
    ])

    seen = set()
    for root in search_roots:
        resolved_root = root.resolve()
        if resolved_root in seen:
            continue
        seen.add(resolved_root)
        p = resolved_root / candidate
        if p.exists() and p.is_file():
            return p
    return None


def strip_hash_prefix(h: str) -> str:
    h = (h or "").strip().lower()
    if h.startswith("sha256:"):
        return h[len("sha256:"):]
    return h


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def extract_source_ids(claim: Dict[str, Any]) -> List[str]:
    ids: List[str] = []
    refs = claim.get("source_refs")
    if isinstance(refs, list):
        for ref in refs:
            if isinstance(ref, dict) and ref.get("source_id"):
                ids.append(str(ref["source_id"]))
            elif isinstance(ref, str) and ref:
                ids.append(ref)
    if not ids and claim.get("source_id"):
        ids.append(str(claim["source_id"]))
    return ids


def match_quote(quote: str, raw_text: str, allow_typography_norm: bool = False) -> Optional[str]:
    if not quote or not quote.strip():
        return None
    if quote in raw_text:
        return "exact"
    if normalize_whitespace(quote) in normalize_whitespace(raw_text):
        return "whitespace_normalized"
    if allow_typography_norm and normalize_typography(quote) in normalize_typography(raw_text):
        return "typography_normalized"
    return None


def audit(
    claims_path: Path,
    sources_path: Path,
    base_dir: Optional[Path] = None,
    allow_typography_norm: bool = False,
    strict_hash: bool = False,
) -> Tuple[int, Dict[str, Any]]:
    claims = load_records(claims_path, ("claims", "items", "data"))
    sources = load_records(sources_path, ("raw_sources", "sources", "items", "data"))

    source_map: Dict[str, Dict[str, Any]] = {
        str(s["id"]): s for s in sources if isinstance(s, dict) and "id" in s
    }

    # Verify all raw_sources file existence and SHA-256 hashes
    source_cache: Dict[str, str] = {}
    hash_results: List[Dict[str, Any]] = []
    hash_failures = 0

    for sid, src in source_map.items():
        raw_rel = src.get("raw_text_path") or ""
        resolved = resolve_raw_path(raw_rel, claims_path, sources_path, base_dir)
        if resolved is None:
            hash_failures += 1
            hash_results.append({
                "source_id": sid,
                "status": "missing_file",
                "raw_text_path": raw_rel,
            })
            continue
        actual_hash = sha256_file(resolved)
        expected_hash = strip_hash_prefix(src.get("content_hash", ""))
        file_bytes = resolved.stat().st_size
        hash_ok = bool(expected_hash) and (actual_hash == expected_hash)
        if not hash_ok:
            hash_failures += 1
        source_cache[sid] = resolved.read_text(encoding="utf-8", errors="replace")
        hash_results.append({
            "source_id": sid,
            "status": "ok" if hash_ok else "hash_mismatch",
            "bytes": file_bytes,
            "resolved_path": str(resolved),
            "expected_hash": expected_hash,
            "actual_hash": actual_hash,
        })

    # Verify every claim's exact_quote against its referenced raw text file(s)
    claim_results: List[Dict[str, Any]] = []
    passed = 0
    exact_count = 0
    ws_norm_count = 0
    typo_norm_count = 0
    failing_ids: List[str] = []

    for claim in claims:
        cid = str(claim.get("id", "<missing_id>"))
        quote = claim.get("exact_quote")
        ref_ids = extract_source_ids(claim)

        if not isinstance(quote, str) or not quote.strip():
            failing_ids.append(cid)
            claim_results.append({
                "claim_id": cid,
                "passed": False,
                "match_mode": None,
                "reason": "exact_quote is empty or missing",
                "source_ids": ref_ids,
            })
            continue

        if not ref_ids:
            failing_ids.append(cid)
            claim_results.append({
                "claim_id": cid,
                "passed": False,
                "match_mode": None,
                "reason": "no source_refs[].source_id found",
                "source_ids": [],
            })
            continue

        matched_mode: Optional[str] = None
        matched_source: Optional[str] = None
        missing_sources: List[str] = []

        for sid in ref_ids:
            if sid not in source_cache:
                missing_sources.append(sid)
                continue
            mode = match_quote(quote, source_cache[sid], allow_typography_norm=allow_typography_norm)
            if mode is not None:
                matched_mode = mode
                matched_source = sid
                break

        if matched_mode is not None:
            passed += 1
            if matched_mode == "exact":
                exact_count += 1
            elif matched_mode == "whitespace_normalized":
                ws_norm_count += 1
            else:
                typo_norm_count += 1
            claim_results.append({
                "claim_id": cid,
                "passed": True,
                "match_mode": matched_mode,
                "matched_source": matched_source,
                "quote_len": len(quote),
            })
        else:
            failing_ids.append(cid)
            reason = (
                f"referenced source(s) missing or unreadable: {missing_sources}"
                if missing_sources and len(missing_sources) == len(ref_ids)
                else f"quote not found in referenced raw text(s): {ref_ids}"
            )
            claim_results.append({
                "claim_id": cid,
                "passed": False,
                "match_mode": None,
                "reason": reason,
                "source_ids": ref_ids,
                "quote_preview": quote[:140],
            })

    total = len(claims)
    pass_rate = (passed / total * 100.0) if total > 0 else 0.0

    report: Dict[str, Any] = {
        "claims_file": str(claims_path),
        "raw_sources_file": str(sources_path),
        "total_claims": total,
        "passed_claims": passed,
        "failed_claims": total - passed,
        "pass_rate_pct": round(pass_rate, 2),
        "match_breakdown": {
            "exact": exact_count,
            "whitespace_normalized": ws_norm_count,
            "typography_normalized": typo_norm_count,
        },
        "failing_claim_ids": failing_ids,
        "total_raw_sources": len(source_map),
        "hash_verified_sources": len(source_map) - hash_failures,
        "hash_failures": hash_failures,
        "source_checks": hash_results,
        "claim_checks": claim_results,
    }

    all_quotes_pass = (total > 0) and (passed == total)
    hashes_pass = (hash_failures == 0)
    exit_code = 0 if (all_quotes_pass and (hashes_pass or not strict_hash)) else 1
    return exit_code, report


def print_human_report(report: Dict[str, Any]) -> None:
    print("=" * 72)
    print("AI Claims Radar — Verbatim Quote & Source Integrity Audit")
    print("=" * 72)
    print(f"Claims file      : {report['claims_file']}")
    print(f"Raw sources file : {report['raw_sources_file']}")
    print(
        f"Quote check      : {report['passed_claims']}/{report['total_claims']} PASSED "
        f"({report['pass_rate_pct']:.1f}%) "
        f"[exact={report['match_breakdown']['exact']}, "
        f"ws_norm={report['match_breakdown']['whitespace_normalized']}, "
        f"typo_norm={report['match_breakdown']['typography_normalized']}]"
    )
    print(
        f"SHA-256 check    : {report['hash_verified_sources']}/{report['total_raw_sources']} "
        f"raw files match recorded content_hash"
    )
    print("-" * 72)

    for item in report["claim_checks"]:
        if item["passed"]:
            print(
                f"  [PASS] {item['claim_id']} -> {item['matched_source']} "
                f"({item['match_mode']}, {item['quote_len']} chars)"
            )
        else:
            print(f"  [FAIL] {item['claim_id']} -> {item['reason']}")
            if item.get("quote_preview"):
                print(f"         quote: {item['quote_preview']!r}")

    bad_sources = [s for s in report["source_checks"] if s["status"] != "ok"]
    if bad_sources:
        print("-" * 72)
        print("Raw source integrity warnings:")
        for s in bad_sources:
            print(f"  [WARN] {s['source_id']}: {s['status']}")

    print("=" * 72)
    if report["failed_claims"] == 0 and report["total_claims"] > 0:
        print("RESULT: 100% QUOTE VERIFICATION PASS")
    else:
        print(f"RESULT: FAILED ({report['failed_claims']} failing claim(s): {report['failing_claim_ids']})")
    print("=" * 72)


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Verify that every claim's exact_quote appears verbatim in its saved raw text file."
    )
    parser.add_argument("claims_json", help="Path to claims.json")
    parser.add_argument("raw_sources_json", help="Path to raw_sources.json")
    parser.add_argument("--base-dir", help="Optional base directory for resolving relative raw_text_path.")
    parser.add_argument(
        "--allow-typography-norm",
        action="store_true",
        help="Also allow smart-quote/dash normalization as fallback.",
    )
    parser.add_argument(
        "--strict-hash",
        action="store_true",
        help="Fail with non-zero exit code if any raw_sources.json SHA-256 hash mismatches.",
    )
    parser.add_argument("--json-report", help="Optional path to write full JSON audit report.")
    args = parser.parse_args()

    claims_path = Path(args.claims_json)
    sources_path = Path(args.raw_sources_json)
    base_dir = Path(args.base_dir) if args.base_dir else None

    if not claims_path.exists():
        print(f"ERROR: claims file not found: {claims_path}", file=sys.stderr)
        return 2
    if not sources_path.exists():
        print(f"ERROR: raw_sources file not found: {sources_path}", file=sys.stderr)
        return 2

    exit_code, report = audit(
        claims_path=claims_path,
        sources_path=sources_path,
        base_dir=base_dir,
        allow_typography_norm=args.allow_typography_norm,
        strict_hash=args.strict_hash,
    )
    print_human_report(report)

    if args.json_report:
        out_path = Path(args.json_report)
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return exit_code


if __name__ == "__main__":
    sys.exit(main())
