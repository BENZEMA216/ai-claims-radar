#!/usr/bin/env python3
"""
scheduled_refresh.py (REC-175) — Automated Weekly/Daily Incremental Refresh & Deadline Recheck Runner.

Orchestrates recurring production maintenance for AI Claims Radar:
  1. Incremental Official Blogs Crawl (`scripts/fetch_all_blogs.py`, with SHA-256 dedup & edit-diff)
  2. Wayback Machine Snapshot Sync & Link-Rot Audit (`scripts/wayback_archiver.py`)
  3. Deadline-Triggered Re-Verification Scanner -> persists `archive/recheck_queue.json` listing
     all `pending` / `contested` claims whose `target_deadline`, `next_recheck_date`, or
     `recheck_after` is `<= today` (or within 90 days)
  4. Full deterministic validation + Two-Zone Firewall rebuild (`scripts/run_pipeline.py all`)

Supports deterministic `--dry-run` mode (zero external network mutations, verifies deadline
queueing + full Two-Zone Firewall build into an isolated temp bundle unless `--write-bundle` is set).

Usage:
  python3 scripts/scheduled_refresh.py --dry-run
  python3 scripts/scheduled_refresh.py --mode daily --as-of-date 2026-12-06
  python3 scripts/scheduled_refresh.py --mode weekly --limit-per-blog 5
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tempfile
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline import DEFAULT_AS_OF_DATE
from scripts.build_public_bundle import discover_datasets
from scripts.fetch_all_blogs import crawl_blogs
from scripts.run_pipeline import run_deterministic_all
from scripts.wayback_archiver import collect_tracked_urls, run_wayback_sync

DEFAULT_RECHECK_QUEUE_PATH = REPO_ROOT / "archive" / "recheck_queue.json"
DEFAULT_REFRESH_REPORT_PATH = REPO_ROOT / "archive" / "scheduled_refresh_report.json"


def parse_deadline_to_date(raw_value: Optional[str]) -> Optional[date]:
    """
    Convert canonical deadline or recheck strings into a conservative target `date`:
      - `YYYY-MM-DD` -> exact date
      - `YYYY-MM`    -> last day of month (28th conservative / month-end)
      - `YYYY`       -> YYYY-12-31
      - `YYYY-YYYY`  -> end year Dec 31 (e.g. `2026-2028` -> `2028-12-31`)
      - `YYYY+`      -> YYYY-12-31 (e.g. `2030+` -> `2030-12-31`)
      - `ongoing` / None -> None
    """
    if not raw_value:
        return None
    s = str(raw_value).strip()
    if not s or s.lower() in ("ongoing", "tbd", "none", "null"):
        return None

    m_full = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", s)
    if m_full:
        try:
            return date(int(m_full.group(1)), int(m_full.group(2)), int(m_full.group(3)))
        except ValueError:
            return None

    m_ym = re.match(r"^(\d{4})-(\d{2})$", s)
    if m_ym:
        y, mo = int(m_ym.group(1)), int(m_ym.group(2))
        if 1 <= mo <= 12:
            next_month = date(y + (1 if mo == 12 else 0), 1 if mo == 12 else mo + 1, 1)
            return next_month - timedelta(days=1)
        return None

    m_range = re.match(r"^(\d{4})\s*[-–]\s*(\d{4})$", s)
    if m_range:
        return date(int(m_range.group(2)), 12, 31)

    m_year = re.match(r"^(\d{4})\+?$", s)
    if m_year:
        return date(int(m_year.group(1)), 12, 31)

    return None


def scan_recheck_queue(
    repo_root: Path = REPO_ROOT,
    as_of_date: str = DEFAULT_AS_OF_DATE,
    soon_window_days: int = 90,
) -> Dict[str, Any]:
    """
    Scan ALL discovered shards (`poc/*/` + `datasets/*/`) for `pending` / `contested` claims
    and any verification carrying `next_recheck_date` / `recheck_after`, classifying items into:
      - `due_now` (`effective_recheck_date <= as_of_date`)
      - `due_within_90d` (`as_of_date < effective_recheck_date <= as_of_date + 90d`)
      - `upcoming` (future dated or open-ended pending/contested claims)
    """
    today = parse_deadline_to_date(as_of_date) or date.today()
    soon_cutoff = today + timedelta(days=soon_window_days)

    datasets = discover_datasets(repo_root, dataset_rel_paths=None)
    claims_by_id: Dict[str, Dict[str, Any]] = {}
    latest_verif_by_claim: Dict[str, Dict[str, Any]] = {}

    for ds in datasets:
        claims = json.loads(ds["claims_path"].read_text(encoding="utf-8"))
        verifs = json.loads(ds["verifications_path"].read_text(encoding="utf-8"))
        for c in claims:
            c_copy = dict(c)
            c_copy["_dataset"] = ds["name"]
            claims_by_id[str(c["id"])] = c_copy
        for v in verifs:
            cid = str(v["claim_id"])
            prev = latest_verif_by_claim.get(cid)
            if prev is None or (str(v.get("as_of_date") or ""), str(v.get("id") or "")) >= (
                str(prev.get("as_of_date") or ""),
                str(prev.get("id") or ""),
            ):
                latest_verif_by_claim[cid] = v

    due_now: List[Dict[str, Any]] = []
    due_within_90d: List[Dict[str, Any]] = []
    upcoming: List[Dict[str, Any]] = []
    pending_total = 0
    contested_total = 0

    for cid, claim in sorted(claims_by_id.items()):
        ver = latest_verif_by_claim.get(cid)
        if not ver:
            continue
        verdict = str(ver.get("verdict") or "")
        recheck_raw = ver.get("next_recheck_date") or ver.get("recheck_after")
        deadline_raw = claim.get("target_deadline")

        is_pending = verdict == "pending"
        is_contested = verdict == "contested"
        if is_pending:
            pending_total += 1
        if is_contested:
            contested_total += 1

        if not (is_pending or is_contested or recheck_raw):
            continue

        recheck_dt = parse_deadline_to_date(recheck_raw)
        deadline_dt = parse_deadline_to_date(deadline_raw)

        # Effective trigger is the earliest concrete date between explicit recheck date and target_deadline
        candidates: List[Tuple[date, str]] = []
        if recheck_dt is not None:
            candidates.append((recheck_dt, "recheck_after"))
        if deadline_dt is not None and is_pending:
            candidates.append((deadline_dt, "target_deadline"))

        if candidates:
            candidates.sort(key=lambda x: x[0])
            eff_date, trigger_source = candidates[0]
            eff_iso = eff_date.isoformat()
            days_until = (eff_date - today).days
        else:
            eff_date = None
            trigger_source = "open_ended_monitor"
            eff_iso = None
            days_until = None

        item = {
            "claim_id": cid,
            "entity_id": claim.get("entity_id"),
            "dataset": claim.get("_dataset"),
            "verdict": verdict,
            "made_at": claim.get("made_at"),
            "target_deadline": deadline_raw,
            "next_recheck_date": recheck_raw,
            "effective_trigger_date": eff_iso,
            "trigger_source": trigger_source,
            "days_until_trigger": days_until,
            "claim_summary_en": claim.get("claim_summary_en"),
        }

        if eff_date is not None and eff_date <= today:
            due_now.append(item)
        elif eff_date is not None and eff_date <= soon_cutoff:
            due_within_90d.append(item)
        else:
            upcoming.append(item)

    sort_key = lambda x: (x["effective_trigger_date"] or "9999-12-31", str(x["claim_id"]))
    due_now.sort(key=sort_key)
    due_within_90d.sort(key=sort_key)
    upcoming.sort(key=sort_key)

    return {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "as_of_date": today.isoformat(),
        "soon_window_days": soon_window_days,
        "summary": {
            "total_pending": pending_total,
            "total_contested": contested_total,
            "due_now_count": len(due_now),
            "due_within_90d_count": len(due_within_90d),
            "upcoming_count": len(upcoming),
            "total_queued": len(due_now) + len(due_within_90d) + len(upcoming),
        },
        "due_now": due_now,
        "due_within_90d": due_within_90d,
        "upcoming": upcoming,
    }


def run_scheduled_refresh(
    mode: str = "weekly",
    as_of_date: str = DEFAULT_AS_OF_DATE,
    limit_per_blog: int = 3,
    wayback_limit: int = 15,
    dry_run: bool = False,
    write_bundle_in_dry_run: bool = False,
    recheck_out: Path = DEFAULT_RECHECK_QUEUE_PATH,
    report_out: Path = DEFAULT_REFRESH_REPORT_PATH,
    repo_root: Path = REPO_ROOT,
) -> Dict[str, Any]:
    """Execute end-to-end scheduled refresh workflow."""
    started_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    steps: Dict[str, Any] = {}

    # 1. Official Blogs Incremental Crawl
    if dry_run:
        catalog = json.loads((repo_root / "data" / "official_blogs.json").read_text(encoding="utf-8"))
        steps["blog_crawl"] = {
            "status": "dry_run_planned",
            "mode": mode,
            "catalog_blogs": len(catalog),
            "tier": "all" if mode == "weekly" else "tier1",
            "limit_per_blog": limit_per_blog,
        }
    else:
        catalog = json.loads((repo_root / "data" / "official_blogs.json").read_text(encoding="utf-8"))
        blog_tier = "all" if mode == "weekly" else "tier1"
        crawl_res = crawl_blogs(
            catalog=catalog,
            raw_dir=repo_root / "archive" / "raw" / "blogs",
            metadata_path=repo_root / "archive" / "raw_sources_blogs.json",
            repo_root=repo_root,
            tier=blog_tier,
            limit_per_blog=limit_per_blog,
            dry_run=False,
        )
        steps["blog_crawl"] = {
            "status": "ok" if crawl_res["counts"]["blogs_succeeded"] > 0 else "warn",
            "counts": crawl_res["counts"],
        }

    # 2. Wayback Machine Archiver & Link-Rot Audit
    urls = collect_tracked_urls(repo_root=repo_root, include_evidence=False)
    if dry_run:
        wb_res = run_wayback_sync(
            urls=urls,
            index_path=repo_root / "archive" / "wayback_index.json",
            limit=wayback_limit,
            dry_run=True,
        )
        steps["wayback_sync"] = wb_res
    else:
        wb_res = run_wayback_sync(
            urls=urls,
            index_path=repo_root / "archive" / "wayback_index.json",
            lookup_wayback=True,
            submit_missing=(mode == "weekly"),
            check_links=True,
            limit=wayback_limit,
            dry_run=False,
        )
        steps["wayback_sync"] = wb_res["last_run_stats"]

    # 3. Deadline-Triggered Re-Verification Queue Scan
    queue = scan_recheck_queue(repo_root=repo_root, as_of_date=as_of_date)
    recheck_out.parent.mkdir(parents=True, exist_ok=True)
    recheck_out.write_text(json.dumps(queue, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    steps["recheck_queue"] = {
        "output_path": str(recheck_out),
        "summary": queue["summary"],
    }

    # 4. Deterministic Pipeline + Two-Zone Firewall Public Bundle Verification
    if dry_run and not write_bundle_in_dry_run:
        with tempfile.TemporaryDirectory() as td:
            pipe_res = run_deterministic_all(
                as_of_date=as_of_date,
                out_dir=Path(td) / "public_bundle",
                report_path=Path(td) / "pipeline_run_report.json",
            )
    else:
        pipe_res = run_deterministic_all(
            as_of_date=as_of_date,
            out_dir=repo_root / "public_bundle",
            report_path=repo_root / "archive" / "pipeline_run_report.json",
        )

    steps["pipeline_and_firewall"] = {
        "datasets": pipe_res["datasets"],
        "stage1_kept": pipe_res["stage1_filter"]["kept"],
        "stage3_stance_flips": pipe_res["stage3_dedup"]["stance_flip_candidates"],
        "total_claims": pipe_res["public_bundle"]["counts"]["total_claims"],
        "scored_entities": pipe_res["public_bundle"]["counts"]["scored_entities"],
        "qualified_entities": pipe_res["public_bundle"]["counts"]["qualified_entities"],
        "firewall_passed": pipe_res["public_bundle"]["firewall_passed"],
    }

    report = {
        "runner": "scheduled_refresh.py",
        "mode": mode,
        "dry_run": dry_run,
        "as_of_date": as_of_date,
        "started_at": started_at,
        "finished_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "steps": steps,
    }
    report_out.parent.mkdir(parents=True, exist_ok=True)
    report_out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return report


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Automated daily/weekly incremental refresh & deadline recheck runner (REC-175)."
    )
    parser.add_argument("--mode", choices=["daily", "weekly"], default="weekly")
    parser.add_argument("--as-of-date", default=DEFAULT_AS_OF_DATE)
    parser.add_argument("--limit-per-blog", type=int, default=3)
    parser.add_argument("--wayback-limit", type=int, default=15)
    parser.add_argument("--recheck-out", default=str(DEFAULT_RECHECK_QUEUE_PATH))
    parser.add_argument("--report-out", default=str(DEFAULT_REFRESH_REPORT_PATH))
    parser.add_argument("--dry-run", action="store_true", help="Run offline deterministic refresh check")
    parser.add_argument("--write-bundle", action="store_true", help="Allow writing public_bundle/ even in --dry-run")
    args = parser.parse_args()

    res = run_scheduled_refresh(
        mode=args.mode,
        as_of_date=args.as_of_date,
        limit_per_blog=args.limit_per_blog,
        wayback_limit=args.wayback_limit,
        dry_run=args.dry_run,
        write_bundle_in_dry_run=args.write_bundle,
        recheck_out=Path(args.recheck_out),
        report_out=Path(args.report_out),
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0 if res["steps"]["pipeline_and_firewall"]["firewall_passed"] else 1


if __name__ == "__main__":
    sys.exit(main())
