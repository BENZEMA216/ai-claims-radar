#!/usr/bin/env python3
"""
run_pipeline.py — Unified End-to-End Orchestrator for AI Claims Radar (Parts 2, 3 & Infra).

Coordinates:
  - `crawl-blogs` : Official AI blogs batch crawl (`scripts/fetch_all_blogs.py`)
  - `plan-x`      : Ego Lite X query planner (`scripts/x_egolite_collector.py --dry-run`)
  - `stage1`      : Stage 1 signal/noise filter across all discovered raw_sources
  - `stage2`      : Stage 2 schema + deterministic verbatim quote & SHA-256 gate
  - `stage3`      : Stage 3 cross-source deduplication & chronological stance-flip audit
  - `stage4`      : Stage 4 verification validation & deterministic scorecard rollup
  - `wayback`     : Wayback Machine snapshot lookup & link-rot audit
  - `bundle`      : Two-Zone Storage Firewall public_bundle build (`scripts/build_public_bundle.py`)
  - `all`         : Runs deterministic `stage1 -> stage2 -> stage3 -> stage4 -> bundle` end-to-end

Usage:
  python3 scripts/run_pipeline.py all
  python3 scripts/run_pipeline.py bundle --as-of-date 2026-12-06
  python3 scripts/run_pipeline.py crawl-blogs --tier tier1 --limit-per-blog 2
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline import DEFAULT_AS_OF_DATE, DEFAULT_MIN_SAMPLE_THRESHOLD
from pipeline.stage1_filter import filter_raw_sources
from pipeline.stage2_extract import audit_claims_file
from pipeline.stage3_dedup import run_stage3
from pipeline.stage4_verify import compute_scorecards, validate_verifications_batch
from scripts.build_public_bundle import build_public_bundle, discover_datasets
from scripts.fetch_all_blogs import crawl_blogs
from scripts.wayback_archiver import collect_tracked_urls, run_wayback_sync
from scripts.x_egolite_collector import plan_x_queries


def run_deterministic_all(
    as_of_date: str = DEFAULT_AS_OF_DATE,
    min_sample: int = DEFAULT_MIN_SAMPLE_THRESHOLD,
    out_dir: Path = REPO_ROOT / "public_bundle",
    report_path: Path = REPO_ROOT / "archive" / "pipeline_run_report.json",
) -> Dict[str, Any]:
    """Run deterministic Stage 1 -> Stage 2 -> Stage 3 -> Stage 4 -> Two-Zone Bundle across all discovered shards."""
    datasets = discover_datasets(REPO_ROOT, dataset_rel_paths=None)
    if not datasets:
        raise RuntimeError("No datasets discovered for pipeline run.")

    all_raw_sources: List[Dict[str, Any]] = []
    all_claims: List[Dict[str, Any]] = []
    all_verifs: List[Dict[str, Any]] = []
    stage2_reports: List[Dict[str, Any]] = []

    for ds in datasets:
        raws = json.loads(ds["raw_sources_path"].read_text(encoding="utf-8"))
        claims = json.loads(ds["claims_path"].read_text(encoding="utf-8"))
        verifs = json.loads(ds["verifications_path"].read_text(encoding="utf-8"))
        all_raw_sources.extend(raws)
        all_claims.extend(claims)
        all_verifs.extend(verifs)

        exit_code, vq = audit_claims_file(
            claims_path=ds["claims_path"],
            sources_path=ds["raw_sources_path"],
            base_dir=REPO_ROOT,
            strict_hash=True,
        )
        stage2_reports.append(
            {
                "dataset": ds["name"],
                "passed": exit_code == 0,
                "quotes": f"{vq['passed_claims']}/{vq['total_claims']}",
                "hashes": f"{vq['hash_verified_sources']}/{vq['total_raw_sources']}",
            }
        )
        if exit_code != 0:
            raise RuntimeError(f"Stage 2 quote/hash gate failed on {ds['name']}: {vq['failing_claim_ids']}")

    # Stage 1
    s1 = filter_raw_sources(all_raw_sources, base_dir=REPO_ROOT)

    # Stage 3
    s3 = run_stage3(all_claims)

    # Stage 4
    s4_val = validate_verifications_batch(all_verifs, claims=all_claims)
    if s4_val["failed"] > 0:
        raise RuntimeError(f"Stage 4 verification validation failed: {s4_val['failed_ids']}")

    entities = json.loads((REPO_ROOT / "data" / "entities.json").read_text(encoding="utf-8"))
    blogs = json.loads((REPO_ROOT / "data" / "official_blogs.json").read_text(encoding="utf-8"))
    scorecards = compute_scorecards(
        claims=all_claims,
        verifications=all_verifs,
        entities=entities,
        official_blogs=blogs,
        as_of_date=as_of_date,
        min_sample_threshold=min_sample,
    )

    # Two-Zone Firewall Public Bundle (auto-discovers all poc/*/ and datasets/*/ shards)
    bundle_meta = build_public_bundle(
        repo_root=REPO_ROOT,
        out_dir=out_dir,
        dataset_dirs=None,
        as_of_date=as_of_date,
        min_sample_threshold=min_sample,
    )

    summary = {
        "orchestrator": "run_pipeline.py",
        "executed_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "datasets": [d["name"] for d in datasets],
        "stage1_filter": {
            "total_sources": s1["total_sources"],
            "kept": s1["kept_count"],
            "skipped_noise": s1["skipped_count"],
        },
        "stage2_quote_gate": stage2_reports,
        "stage3_dedup": {
            "input_claims": s3["input_count"],
            "output_claims": s3["output_count"],
            "merged_duplicates": s3["merged_duplicates_count"],
            "stance_flip_candidates": s3["stance_flip_candidate_count"],
        },
        "stage4_verify": {
            "passed": s4_val["passed"],
            "total": s4_val["total"],
            "scorecards_computed": len(scorecards),
            "qualified_entities": sum(1 for sc in scorecards if sc["min_sample_qualified"]),
        },
        "public_bundle": {
            "out_dir": str(out_dir),
            "firewall_passed": bundle_meta["firewall"]["post_write_audit"]["passed"],
            "counts": bundle_meta["counts"],
        },
    }

    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return summary


def main() -> int:
    parser = argparse.ArgumentParser(description="Unified AI Claims Radar pipeline orchestrator.")
    sub = parser.add_subparsers(dest="command", required=True)

    p_all = sub.add_parser("all", help="Run Stage 1 -> Stage 2 -> Stage 3 -> Stage 4 -> Public Bundle")
    p_all.add_argument("--as-of-date", default=DEFAULT_AS_OF_DATE)
    p_all.add_argument("--min-sample", type=int, default=DEFAULT_MIN_SAMPLE_THRESHOLD)
    p_all.add_argument("--out-dir", default=str(REPO_ROOT / "public_bundle"))

    p_blogs = sub.add_parser("crawl-blogs", help="Run official AI blogs batch crawler")
    p_blogs.add_argument("--tier", choices=["all", "tier1", "tier2"], default="tier1")
    p_blogs.add_argument("--limit-per-blog", type=int, default=2)
    p_blogs.add_argument("--dry-run", action="store_true")

    p_x = sub.add_parser("plan-x", help="Plan Ego Lite X search queries (dry-run)")
    p_x.add_argument("--tier", choices=["all", "tier1", "tier2", "tier3"], default="tier1")
    p_x.add_argument("--limit-entities", type=int, default=15)

    p_wb = sub.add_parser("wayback", help="Run Wayback Machine snapshot lookup / link-rot check")
    p_wb.add_argument("--limit", type=int, default=10)
    p_wb.add_argument("--check-links", action="store_true")
    p_wb.add_argument("--dry-run", action="store_true")

    p_bundle = sub.add_parser("bundle", help="Build Two-Zone Firewall public_bundle/")
    p_bundle.add_argument("--as-of-date", default=DEFAULT_AS_OF_DATE)
    p_bundle.add_argument("--out-dir", default=str(REPO_ROOT / "public_bundle"))

    args = parser.parse_args()

    if args.command == "all":
        res = run_deterministic_all(
            as_of_date=args.as_of_date,
            min_sample=args.min_sample,
            out_dir=Path(args.out_dir),
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    if args.command == "crawl-blogs":
        catalog = json.loads((REPO_ROOT / "data" / "official_blogs.json").read_text(encoding="utf-8"))
        res = crawl_blogs(
            catalog=catalog,
            raw_dir=REPO_ROOT / "archive" / "raw" / "blogs",
            metadata_path=REPO_ROOT / "archive" / "raw_sources_blogs.json",
            repo_root=REPO_ROOT,
            tier=args.tier,
            limit_per_blog=args.limit_per_blog,
            dry_run=args.dry_run,
        )
        print(json.dumps(res["counts"], indent=2))
        return 0 if res["counts"]["blogs_succeeded"] > 0 else 1

    if args.command == "plan-x":
        entities = json.loads((REPO_ROOT / "data" / "entities.json").read_text(encoding="utf-8"))
        plan = plan_x_queries(entities=entities, tier=args.tier, limit_entities=args.limit_entities)
        print(json.dumps({"planned_queries": len(plan), "sample": plan[:5]}, ensure_ascii=False, indent=2))
        return 0

    if args.command == "wayback":
        urls = collect_tracked_urls(repo_root=REPO_ROOT)
        res = run_wayback_sync(
            urls=urls,
            index_path=REPO_ROOT / "archive" / "wayback_index.json",
            lookup_wayback=True,
            submit_missing=False,
            check_links=args.check_links,
            limit=args.limit,
            dry_run=args.dry_run,
        )
        print(json.dumps(res.get("last_run_stats", res), ensure_ascii=False, indent=2))
        return 0

    if args.command == "bundle":
        meta = build_public_bundle(
            repo_root=REPO_ROOT,
            out_dir=Path(args.out_dir),
            as_of_date=args.as_of_date,
        )
        print(json.dumps(meta["counts"], ensure_ascii=False, indent=2))
        return 0

    return 2


if __name__ == "__main__":
    sys.exit(main())
