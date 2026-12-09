#!/usr/bin/env python3
"""
wayback_archiver.py (REC-176) — Automated Wayback Machine Snapshotting & Link-Rot Checker.

Capabilities:
  1. Discovers source & evidence URLs from `poc/{us,cn}/`, `datasets/{tier1_us,tier1_cn}/`,
     and `archive/raw_sources_blogs.json`.
  2. Queries Internet Archive Availability + CDX API to resolve immutable `archive_url`
     snapshots and optionally submits missing URLs via SavePageNow (`--submit`, politely paced).
  3. Performs live HTTP link-rot checks (`--check-links`) classifying each URL as `ok_2xx`,
     `bot_403`, `not_found_404`, `server_5xx`, or `network_error`, highlighting any broken
     URLs that lack a Wayback safety net.
  4. Persists canonical lookup table to `archive/wayback_index.json` (consumed automatically
     by `scripts/build_public_bundle.py` to enrich public `source_refs[].archive_url`).

Usage:
  python3 scripts/wayback_archiver.py --dry-run
  python3 scripts/wayback_archiver.py --limit 10 --lookup-only
  python3 scripts/wayback_archiver.py --limit 10 --check-links --lookup-only
"""

from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import time
import urllib.parse
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent

DEFAULT_SOURCE_FILES: Tuple[str, ...] = (
    "poc/us/raw_sources.json",
    "poc/cn/raw_sources.json",
    "datasets/tier1_us/raw_sources.json",
    "datasets/tier1_cn/raw_sources.json",
    "archive/raw_sources_blogs.json",
)

DEFAULT_VERIFICATION_FILES: Tuple[str, ...] = (
    "poc/us/verifications.json",
    "poc/cn/verifications.json",
    "datasets/tier1_us/verifications.json",
    "datasets/tier1_cn/verifications.json",
)

USER_AGENT = "AI-Claims-Radar-Archiver/1.0 (+https://ai-claims-radar.local)"


def _curl_request(
    url: str,
    timeout: int = 15,
    head_only: bool = False,
) -> Tuple[int, str, str]:
    curl_bin = shutil.which("curl")
    if not curl_bin:
        raise RuntimeError("curl binary not found on PATH")
    marker = "\n__WB_META__"
    cmd = [
        curl_bin,
        "-sSL",
        "--max-time",
        str(timeout),
        "-A",
        USER_AGENT,
        "-w",
        f"{marker}%{{http_code}}\t%{{url_effective}}",
    ]
    if head_only:
        cmd.extend(["-I", "-o", "/dev/null"])
    cmd.append(url)
    proc = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if proc.returncode != 0:
        return 0, url, proc.stderr.strip()
    out = proc.stdout
    idx = out.rfind(marker)
    if idx == -1:
        return 200, url, out
    body = out[:idx]
    meta = out[idx + len(marker) :].strip().split("\t", 1)
    status = int(meta[0]) if meta and meta[0].isdigit() else 0
    final_url = meta[1] if len(meta) > 1 and meta[1] else url
    return status, final_url, body


def lookup_wayback_snapshot(url: str, timeout: int = 15) -> Optional[str]:
    """Query Internet Archive Availability API, falling back to CDX API."""
    avail_url = "https://archive.org/wayback/available?" + urllib.parse.urlencode({"url": url})
    try:
        status, _, body = _curl_request(avail_url, timeout=timeout)
        if status == 200 and body.strip():
            data = json.loads(body)
            closest = data.get("archived_snapshots", {}).get("closest", {})
            if closest.get("available") and closest.get("url"):
                return str(closest["url"]).replace("http://web.archive.org/", "https://web.archive.org/")
    except Exception:
        pass

    cdx_url = "https://web.archive.org/cdx/search/cdx?" + urllib.parse.urlencode(
        {
            "url": url,
            "output": "json",
            "limit": "1",
            "filter": "statuscode:200",
            "fl": "timestamp,original",
            "fastLatest": "true",
        }
    )
    try:
        status, _, body = _curl_request(cdx_url, timeout=timeout)
        if status == 200 and body.strip():
            rows = json.loads(body)
            if isinstance(rows, list) and len(rows) >= 2 and len(rows[1]) >= 2:
                ts, orig = rows[1][0], rows[1][1]
                return f"https://web.archive.org/web/{ts}/{orig}"
    except Exception:
        pass
    return None


def submit_wayback_snapshot(url: str, timeout: int = 25) -> Optional[str]:
    """Politely request a SavePageNow snapshot for an unarchived URL."""
    save_url = f"https://web.archive.org/save/{url}"
    try:
        status, final_url, _ = _curl_request(save_url, timeout=timeout, head_only=True)
        if 200 <= status < 400 and "web.archive.org/web/" in final_url:
            return final_url
    except Exception:
        return None
    return None


def check_url_liveness(url: str, timeout: int = 12) -> Dict[str, Any]:
    """Probe live URL status and classify link-rot condition."""
    status, final_url, err = _curl_request(url, timeout=timeout, head_only=True)
    # Some servers reject HEAD with 403/405 -> retry with lightweight GET
    if status in (0, 403, 405, 400):
        status2, final_url2, err2 = _curl_request(url, timeout=timeout, head_only=False)
        if status2 > 0:
            status, final_url, err = status2, final_url2, err2

    if 200 <= status < 300:
        health = "ok_2xx"
    elif status in (401, 403, 429):
        health = "bot_or_access_restricted"
    elif status in (404, 410):
        health = "link_rot_404"
    elif status >= 500:
        health = "server_5xx"
    elif status == 0:
        health = "network_error"
    else:
        health = f"http_{status}"

    return {
        "http_status": status,
        "health": health,
        "final_url": final_url,
        "error": err[:200] if status == 0 else None,
    }


def collect_tracked_urls(
    repo_root: Path = REPO_ROOT,
    include_evidence: bool = False,
) -> List[Dict[str, Any]]:
    """Collect deduplicated tracked URLs across raw_sources (and optionally fact_evidence)."""
    seen: Set[str] = set()
    urls: List[Dict[str, Any]] = []

    for rel in DEFAULT_SOURCE_FILES:
        p = repo_root / rel
        if not p.exists():
            continue
        try:
            records = json.loads(p.read_text(encoding="utf-8"))
        except Exception:
            continue
        if not isinstance(records, list):
            continue
        for rec in records:
            url = str(rec.get("original_url") or "").strip()
            if url.startswith("http") and url not in seen:
                seen.add(url)
                urls.append(
                    {
                        "original_url": url,
                        "source_id": rec.get("id"),
                        "origin_file": rel,
                        "existing_archive_url": rec.get("archive_url"),
                        "kind": "raw_source",
                    }
                )

    if include_evidence:
        for rel in DEFAULT_VERIFICATION_FILES:
            p = repo_root / rel
            if not p.exists():
                continue
            try:
                records = json.loads(p.read_text(encoding="utf-8"))
            except Exception:
                continue
            if not isinstance(records, list):
                continue
            for ver in records:
                for ev in ver.get("fact_evidence") or []:
                    url = str(ev.get("url") or "").strip()
                    if url.startswith("http") and url not in seen:
                        seen.add(url)
                        urls.append(
                            {
                                "original_url": url,
                                "source_id": ver.get("id"),
                                "origin_file": rel,
                                "existing_archive_url": ev.get("archive_url"),
                                "kind": "fact_evidence",
                            }
                        )
    return urls


def load_wayback_index(index_path: Path) -> Dict[str, Dict[str, Any]]:
    if not index_path.exists():
        return {}
    data = json.loads(index_path.read_text(encoding="utf-8"))
    snaps = data.get("snapshots") if isinstance(data, dict) else data
    if not isinstance(snaps, list):
        return {}
    return {
        str(item["original_url"]): item
        for item in snaps
        if isinstance(item, dict) and item.get("original_url")
    }


def run_wayback_sync(
    urls: Sequence[Dict[str, Any]],
    index_path: Path,
    lookup_wayback: bool = True,
    submit_missing: bool = False,
    check_links: bool = False,
    limit: Optional[int] = None,
    sleep_seconds: float = 0.5,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Run Wayback snapshot resolution and/or link-rot audit over tracked URLs."""
    existing_map = load_wayback_index(index_path)
    targets = list(urls[:limit]) if (limit is not None and limit > 0) else list(urls)
    checked_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    if dry_run:
        return {
            "tool": "wayback_archiver.py",
            "dry_run": True,
            "total_discovered_urls": len(urls),
            "targeted_urls": len(targets),
            "existing_cached_snapshots": len(existing_map),
            "sample_urls": [t["original_url"] for t in targets[:10]],
        }

    stats = {
        "targeted": len(targets),
        "wayback_found": 0,
        "wayback_submitted": 0,
        "wayback_missing": 0,
        "links_ok": 0,
        "links_rot_404": 0,
        "links_restricted_403": 0,
        "links_other_or_error": 0,
        "unarchived_link_rot": 0,
    }

    for idx, item in enumerate(targets):
        url = item["original_url"]
        entry = dict(existing_map.get(url) or {})
        entry["original_url"] = url
        entry["source_id"] = item.get("source_id")
        entry["origin_file"] = item.get("origin_file")
        entry["kind"] = item.get("kind", "raw_source")
        entry["last_checked_at"] = checked_at

        archive_url = entry.get("archive_url") or item.get("existing_archive_url")
        if lookup_wayback and not archive_url:
            archive_url = lookup_wayback_snapshot(url)
            if archive_url:
                stats["wayback_found"] += 1
            elif submit_missing:
                archive_url = submit_wayback_snapshot(url)
                if archive_url:
                    stats["wayback_submitted"] += 1
                else:
                    stats["wayback_missing"] += 1
            else:
                stats["wayback_missing"] += 1
        elif archive_url:
            stats["wayback_found"] += 1
        entry["archive_url"] = archive_url

        if check_links:
            live = check_url_liveness(url)
            entry["live_check"] = live
            health = live["health"]
            if health == "ok_2xx":
                stats["links_ok"] += 1
            elif health == "link_rot_404":
                stats["links_rot_404"] += 1
                if not archive_url:
                    stats["unarchived_link_rot"] += 1
            elif health == "bot_or_access_restricted":
                stats["links_restricted_403"] += 1
            else:
                stats["links_other_or_error"] += 1

        existing_map[url] = entry
        if sleep_seconds > 0 and idx + 1 < len(targets):
            time.sleep(sleep_seconds)

    payload = {
        "updated_at": checked_at,
        "total_indexed_urls": len(existing_map),
        "last_run_stats": stats,
        "snapshots": sorted(existing_map.values(), key=lambda x: str(x["original_url"])),
    }
    index_path.parent.mkdir(parents=True, exist_ok=True)
    index_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return payload


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Wayback Machine snapshot resolver & link-rot checker for AI Claims Radar."
    )
    parser.add_argument("--index", default=str(REPO_ROOT / "archive" / "wayback_index.json"))
    parser.add_argument("--include-evidence", action="store_true", help="Also include verification fact_evidence URLs")
    parser.add_argument("--lookup-only", action="store_true", help="Query Wayback CDX/Availability without SavePageNow writes")
    parser.add_argument("--submit", action="store_true", help="Politely submit missing URLs to Wayback SavePageNow")
    parser.add_argument("--check-links", action="store_true", help="Run live HTTP link-rot liveness probes")
    parser.add_argument("--limit", type=int, default=15, help="Max URLs to process in one run")
    parser.add_argument("--sleep", type=float, default=0.3, help="Polite delay between requests (seconds)")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    urls = collect_tracked_urls(repo_root=REPO_ROOT, include_evidence=args.include_evidence)
    res = run_wayback_sync(
        urls=urls,
        index_path=Path(args.index),
        lookup_wayback=True,
        submit_missing=(args.submit and not args.lookup_only),
        check_links=args.check_links,
        limit=args.limit,
        sleep_seconds=args.sleep,
        dry_run=args.dry_run,
    )

    if args.dry_run:
        print(
            f"[Wayback DRY-RUN] discovered={res['total_discovered_urls']} URLs | "
            f"targeted={res['targeted_urls']} | cached={res['existing_cached_snapshots']}"
        )
        for u in res["sample_urls"]:
            print(f"  - {u}")
        return 0

    st = res["last_run_stats"]
    print("=" * 72)
    print("Wayback Machine Snapshotting & Link-Rot Audit")
    print("=" * 72)
    print(
        f"Targeted={st['targeted']} | wayback_found={st['wayback_found']} | "
        f"submitted={st['wayback_submitted']} | missing={st['wayback_missing']}"
    )
    if args.check_links:
        print(
            f"Link-Rot: ok_2xx={st['links_ok']} | restricted_403={st['links_restricted_403']} | "
            f"rot_404={st['links_rot_404']} | other/err={st['links_other_or_error']} | "
            f"unarchived_rot={st['unarchived_link_rot']}"
        )
    print(f"Index persisted: {args.index} ({res['total_indexed_urls']} total URLs)")
    print("=" * 72)
    return 0


if __name__ == "__main__":
    sys.exit(main())
