#!/usr/bin/env python3
"""
fetch_all_blogs.py (REC-162) — Official AI Blogs & Releases Batch Crawler + Private Raw Archive.

Reads `data/official_blogs.json` (all 25 US + CN + Global official AI lab blogs) and supports:
  1. Native RSS 2.0 & Atom 1.0 feed parsing (all 10 verified XML feeds + optional feed auto-discovery)
  2. GitHub Releases Atom & repository README crawling (`github_api` mode for DeepSeek, Zhipu, Hunyuan, etc.)
  3. Clean HTML index crawling (`http_scrape` mode) with WAF / Cloudflare / SPA fail-fast checks
     (honestly skips `ego_lite_browser`-only or WAF-protected sites without attempting bypasses)
  4. Private immutable raw Markdown storage in `archive/raw/blogs/` with:
     - Exact file-bytes SHA-256 `content_hash` (100% compatible with `verify_quotes.py --strict-hash`)
     - Body-level SHA-256 `body_content_hash` dedup (skips unchanged re-fetches)
     - Append-only historical edit-diff detection (`archive/edit_diffs/*.diff` + versioned `_vN.md`)
     - Canonical `raw_sources.schema.json`-compliant registry in `archive/raw_sources_blogs.json`

Usage:
  python3 scripts/fetch_all_blogs.py --tier tier1 --limit-per-blog 2
  python3 scripts/fetch_all_blogs.py --blog-ids blog_openai blog_qwen blog_deepseek --limit-per-blog 2
  python3 scripts/fetch_all_blogs.py --tier tier1 --dry-run
"""

from __future__ import annotations

import argparse
import difflib
import email.utils
import hashlib
import importlib.util
import json
import re
import sys
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from bs4 import BeautifulSoup
from jsonschema import Draft202012Validator

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))


def _load_fetch_blog_module() -> Any:
    fb_path = REPO_ROOT / "scripts" / "fetch_blog.py"
    spec = importlib.util.spec_from_file_location("ai_claims_fetch_blog", fb_path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load {fb_path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_FETCH_BLOG = _load_fetch_blog_module()
fetch_via_curl = _FETCH_BLOG.fetch_via_curl
fetch_via_urllib = _FETCH_BLOG.fetch_via_urllib
html_to_markdown = _FETCH_BLOG.html_to_markdown
is_blocked_or_empty = _FETCH_BLOG.is_blocked_or_empty
compute_sha256_bytes = _FETCH_BLOG.compute_sha256_bytes

SPA_OR_WAF_INDEX_MARKERS: Tuple[str, ...] = (
    "just a moment...",
    "attention required! | cloudflare",
    "enable javascript and cookies",
    "verify you are human",
    "access denied",
    "captcha",
    "人机验证",
    "安全验证",
)

EXCLUDED_LINK_SUBSTRINGS: Tuple[str, ...] = (
    "/tag/",
    "/tags/",
    "/category/",
    "/categories/",
    "/author/",
    "/authors/",
    "/page/",
    "/careers",
    "/jobs",
    "/privacy",
    "/terms",
    "/legal",
    "/pricing",
    "/login",
    "/signup",
    "/contact",
    "/about",
    "#",
    "mailto:",
    "javascript:",
)


def http_get_text(url: str, timeout: int = 20) -> Tuple[int, str, str]:
    """Fetch raw HTTP text via curl first (clean TLS 1.3 on macOS), falling back to urllib."""
    last_err: Optional[Exception] = None
    for fn in (fetch_via_curl, fetch_via_urllib):
        try:
            status, final_url, body = fn(url, timeout=timeout)
            return status, final_url, body
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"HTTP fetch failed for {url}: {last_err}")


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[-1].lower() if "}" in tag else tag.lower()


def _parse_iso_date(raw_date: Optional[str]) -> Optional[str]:
    if not raw_date:
        return None
    s = raw_date.strip()
    m = re.search(r"(\d{4}-\d{2}-\d{2})", s)
    if m:
        return m.group(1)
    try:
        dt = email.utils.parsedate_to_datetime(s)
        if dt is not None:
            return dt.strftime("%Y-%m-%d")
    except Exception:
        pass
    return None


def parse_rss_or_atom(xml_text: str, base_url: str = "") -> List[Dict[str, Any]]:
    """Parse RSS 2.0 or Atom 1.0 XML feed using Python stdlib ElementTree."""
    cleaned = xml_text.strip()
    if not cleaned:
        return []
    # Guard against HTML responses masquerading as RSS
    if cleaned[:200].lower().startswith(("<!doctype html", "<html")):
        return []

    root = ET.fromstring(cleaned.encode("utf-8", errors="ignore"))
    root_name = _strip_ns(root.tag)
    entries: List[Dict[str, Any]] = []

    if root_name in ("rss", "rdf"):
        for item in root.iter():
            if _strip_ns(item.tag) != "item":
                continue
            title = ""
            link = ""
            pub_date = None
            summary = ""
            for child in item:
                cname = _strip_ns(child.tag)
                text = (child.text or "").strip()
                if cname == "title" and not title:
                    title = text
                elif cname == "link" and not link:
                    link = text
                elif cname in ("pubdate", "date", "published", "updated") and not pub_date:
                    pub_date = _parse_iso_date(text)
                elif cname in ("description", "encoded", "summary") and len(text) > len(summary):
                    summary = text
            if link:
                entries.append(
                    {
                        "url": urllib.parse.urljoin(base_url, link),
                        "title": title or link,
                        "published_at": pub_date,
                        "feed_summary": summary,
                        "discovery_mode": "rss",
                    }
                )
    elif root_name == "feed":
        for entry in root.iter():
            if _strip_ns(entry.tag) != "entry":
                continue
            title = ""
            link = ""
            pub_date = None
            summary = ""
            for child in entry:
                cname = _strip_ns(child.tag)
                text = (child.text or "").strip()
                if cname == "title" and not title:
                    title = text
                elif cname == "link":
                    href = (child.attrib.get("href") or "").strip()
                    rel = (child.attrib.get("rel") or "alternate").strip().lower()
                    if href and (not link or rel == "alternate"):
                        link = href
                elif cname in ("published", "updated") and not pub_date:
                    pub_date = _parse_iso_date(text)
                elif cname in ("content", "summary") and len(text) > len(summary):
                    summary = text
            if link:
                entries.append(
                    {
                        "url": urllib.parse.urljoin(base_url, link),
                        "title": title or link,
                        "published_at": pub_date,
                        "feed_summary": summary,
                        "discovery_mode": "atom",
                    }
                )

    return entries


def discover_rss_entries(feed_url: str, limit: int, timeout: int = 20) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """Fetch and parse an RSS/Atom XML feed."""
    status, final_url, body = http_get_text(feed_url, timeout=timeout)
    if not (200 <= status < 300):
        return [], f"feed HTTP {status}"
    head = body[:1000].lower()
    for marker in SPA_OR_WAF_INDEX_MARKERS:
        if marker in head and "<rss" not in head and "<feed" not in head:
            return [], f"feed WAF/blocked ({marker})"
    try:
        items = parse_rss_or_atom(body, base_url=final_url)
    except ET.ParseError as exc:
        return [], f"XML parse error: {exc}"
    if not items:
        return [], "feed returned 0 parseable items"
    return items[:limit], None


def discover_html_index_entries(
    blog_url: str,
    limit: int,
    timeout: int = 20,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """
    Crawl an official blog HTML index page with WAF/SPA fail-fast checks.
    Also detects `<link rel="alternate" type="application/rss+xml|atom+xml">` auto-discovery.
    """
    status, final_url, body = http_get_text(blog_url, timeout=timeout)
    if not (200 <= status < 300):
        return [], f"index HTTP {status}"

    head = body[:2500].lower()
    for marker in SPA_OR_WAF_INDEX_MARKERS:
        if marker in head and len(body) < 12000:
            return [], f"WAF/anti-bot page detected ({marker})"

    soup = BeautifulSoup(body, "html.parser")

    # Auto-discover RSS/Atom alternate link if present
    for link_tag in soup.find_all("link", attrs={"rel": True, "href": True}):
        rels = [r.lower() for r in (link_tag.get("rel") or [])]
        ltype = (link_tag.get("type") or "").lower()
        if "alternate" in rels and ("rss" in ltype or "atom" in ltype or "xml" in ltype):
            alt_url = urllib.parse.urljoin(final_url, str(link_tag["href"]))
            rss_items, rss_err = discover_rss_entries(alt_url, limit=limit, timeout=timeout)
            if rss_items and rss_err is None:
                return rss_items, None

    base_parsed = urllib.parse.urlparse(final_url)
    base_host = base_parsed.netloc.lower()
    base_path = base_parsed.path.rstrip("/")

    # Detect client-side JS-only SPA shells cleanly (very little visible text + few links)
    visible_text = soup.get_text(" ", strip=True)
    anchors = soup.find_all("a", href=True)
    if len(visible_text) < 200 and len(anchors) < 5:
        return [], f"client-side JS SPA stub detected (visible={len(visible_text)} chars, links={len(anchors)})"

    candidates: List[Dict[str, Any]] = []
    seen_urls: Set[str] = set()
    article_prefix_hints = ("/news/", "/blog/", "/research/", "/index/", "/posts/", "/articles/", "/updates/")

    for a in anchors:
        href = str(a.get("href") or "").strip()
        if not href or any(ex in href.lower() for ex in EXCLUDED_LINK_SUBSTRINGS):
            continue
        abs_url = urllib.parse.urljoin(final_url, href).split("#", 1)[0]
        p = urllib.parse.urlparse(abs_url)
        if p.scheme not in ("http", "https") or p.netloc.lower() != base_host:
            continue
        path_clean = p.path.rstrip("/")
        if not path_clean or path_clean == base_path:
            continue

        # Must be a deeper article path under blog_url OR under a known editorial prefix
        is_child = bool(base_path and path_clean.startswith(base_path + "/") and len(path_clean) > len(base_path) + 3)
        is_editorial = any(h in path_clean.lower() and not path_clean.lower().endswith(h.rstrip("/")) for h in article_prefix_hints)
        if not (is_child or is_editorial):
            continue

        # Skip bare image/pdf/asset links
        if re.search(r"\.(png|jpg|jpeg|gif|svg|webp|css|js|ico|zip|tar|gz)$", path_clean, re.IGNORECASE):
            continue

        if abs_url in seen_urls:
            continue
        seen_urls.add(abs_url)

        link_text = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
        if len(link_text) < 6:
            # Try heading inside or parent text
            h = a.find(["h1", "h2", "h3", "h4"])
            if h:
                link_text = re.sub(r"\s+", " ", h.get_text(" ", strip=True))
        title = link_text[:180] if len(link_text) >= 6 else path_clean.rsplit("/", 1)[-1].replace("-", " ").title()

        # Look for an ISO date in URL or surrounding container
        pub_date = _parse_iso_date(abs_url)
        if not pub_date and a.parent:
            time_el = a.parent.find("time")
            if time_el and time_el.get("datetime"):
                pub_date = _parse_iso_date(time_el["datetime"])

        candidates.append(
            {
                "url": abs_url,
                "title": title,
                "published_at": pub_date,
                "discovery_mode": "html_index",
            }
        )
        if len(candidates) >= limit:
            break

    if not candidates:
        return [], "no article links discovered from HTML index (likely JS-rendered SPA)"
    return candidates, None


def _discover_github_repos_from_html(org: str, limit: int, timeout: int = 20) -> List[Tuple[str, str]]:
    """Fallback repo discovery from public GitHub org HTML page when unauthenticated REST API hits 403."""
    org_url = f"https://github.com/orgs/{org}/repositories"
    status, _, body = http_get_text(org_url, timeout=timeout)
    if not (200 <= status < 300):
        status, _, body = http_get_text(f"https://github.com/{org}", timeout=timeout)
        if not (200 <= status < 300):
            return []
    soup = BeautifulSoup(body, "html.parser")
    repos: List[Tuple[str, str]] = []
    seen: Set[str] = set()
    prefix = f"/{org.lower()}/"
    for a in soup.find_all("a", href=True):
        href = str(a["href"]).strip()
        if not href.lower().startswith(prefix):
            continue
        parts = [p for p in href.split("/") if p]
        if len(parts) != 2:
            continue
        repo_name = parts[1]
        if repo_name.startswith(".") or repo_name.lower() in ("repositories", "people", "projects", "packages", "teams", "sponsoring"):
            continue
        if repo_name in seen:
            continue
        seen.add(repo_name)
        repos.append((repo_name, "main"))
        if len(repos) >= max(limit * 3, 6):
            break
    return repos


def discover_github_entries(
    github_org_url: str,
    limit: int,
    timeout: int = 20,
) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    """
    Discover recent official releases or repository READMEs from a GitHub organization
    using GitHub public API (with public org HTML fallback if unauthenticated API hits 403)
    + Releases Atom feeds / raw README fallback.
    """
    parsed = urllib.parse.urlparse(github_org_url)
    org = parsed.path.strip("/").split("/")[0]
    if not org:
        return [], f"invalid GitHub org URL: {github_org_url}"

    repo_specs: List[Tuple[str, str, Optional[str], str]] = []
    api_url = f"https://api.github.com/orgs/{org}/repos?sort=pushed&direction=desc&per_page={max(limit * 3, 6)}"
    status, _, body = http_get_text(api_url, timeout=timeout)
    if 200 <= status < 300:
        try:
            repos = json.loads(body)
            if isinstance(repos, list):
                for repo in repos:
                    if not isinstance(repo, dict) or repo.get("archived") or repo.get("fork"):
                        continue
                    name = repo.get("name")
                    if not name or str(name).startswith("."):
                        continue
                    repo_specs.append(
                        (
                            str(name),
                            str(repo.get("default_branch") or "main"),
                            _parse_iso_date(repo.get("pushed_at")),
                            str(repo.get("description") or "").strip(),
                        )
                    )
        except json.JSONDecodeError:
            pass

    if not repo_specs:
        # Clean public HTML org listing fallback (avoids unauthenticated 60/hr API 403)
        for name, branch in _discover_github_repos_from_html(org, limit=limit, timeout=timeout):
            repo_specs.append((name, branch, None, ""))

    if not repo_specs:
        return [], f"GitHub API HTTP {status} and HTML org listing returned 0 repos for {org}"

    entries: List[Dict[str, Any]] = []
    for name, default_branch, pushed_at, desc in repo_specs:
        if len(entries) >= limit:
            break

        # 1. Try repo Releases Atom feed first
        atom_url = f"https://github.com/{org}/{name}/releases.atom"
        rel_items, _ = discover_rss_entries(atom_url, limit=1, timeout=min(timeout, 12))
        if rel_items:
            rel = rel_items[0]
            rel["title"] = f"{org}/{name} Release: {rel['title']}"
            rel["source_type"] = "github_release"
            rel["discovery_mode"] = "github_releases_atom"
            entries.append(rel)
            continue

        # 2. Fall back to raw official repository README.md
        raw_readme_url = f"https://raw.githubusercontent.com/{org}/{name}/{default_branch}/README.md"
        entries.append(
            {
                "url": raw_readme_url,
                "title": f"{org}/{name}" + (f" — {desc}" if desc else " Official README"),
                "published_at": pushed_at,
                "source_type": "github_release",
                "discovery_mode": "github_raw_readme",
                "is_raw_markdown": True,
            }
        )

    if not entries:
        return [], f"no active non-fork repos found for GitHub org {org}"
    return entries[:limit], None


def slugify(text: str, max_len: int = 44) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "_", text.lower()).strip("_")
    if not s:
        s = hashlib.sha256(text.encode("utf-8")).hexdigest()[:10]
    return s[:max_len].strip("_")


def build_source_id(blog: Dict[str, Any], entry: Dict[str, Any]) -> str:
    org_short = blog["id"].replace("blog_", "")
    pub = entry.get("published_at") or "undated"
    pub_slug = pub.replace("-", "_")[:10]
    url_path = urllib.parse.urlparse(entry["url"]).path.rstrip("/")
    tail = url_path.rsplit("/", 1)[-1] if "/" in url_path else entry.get("title", "post")
    if tail.lower() in ("readme.md", "index.html", ""):
        parts = [p for p in url_path.split("/") if p]
        tail = "_".join(parts[-3:-1]) if len(parts) >= 3 else entry.get("title", "post")
    url_hash = hashlib.sha256(entry["url"].encode("utf-8")).hexdigest()[:6]
    return f"src_{org_short}_{pub_slug}_{slugify(tail, 30)}_{url_hash}"


def detect_language(text: str, region: str) -> str:
    cjk_chars = len(re.findall(r"[\u4e00-\u9fff]", text))
    ascii_letters = len(re.findall(r"[A-Za-z]", text))
    if cjk_chars >= 40 and cjk_chars > ascii_letters * 0.25:
        return "zh-CN"
    if cjk_chars >= 20 and ascii_letters >= 100:
        return "bilingual"
    return "zh-CN" if (region == "CN" and cjk_chars > 15 and ascii_letters < 40) else "en"


def load_registry(meta_path: Path) -> List[Dict[str, Any]]:
    if not meta_path.exists():
        return []
    data = json.loads(meta_path.read_text(encoding="utf-8"))
    if isinstance(data, list):
        return data
    raise ValueError(f"Expected JSON array in {meta_path}")


def save_registry(meta_path: Path, records: List[Dict[str, Any]]) -> None:
    meta_path.parent.mkdir(parents=True, exist_ok=True)
    meta_path.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def archive_article_with_dedup(
    blog: Dict[str, Any],
    entry: Dict[str, Any],
    raw_dir: Path,
    diffs_dir: Path,
    registry: List[Dict[str, Any]],
    repo_root: Path,
    timeout: int = 20,
) -> Dict[str, Any]:
    """
    Fetch one discovered blog article / release, convert to clean Markdown, check SHA-256
    body dedup and historical edit-diff detection, and persist privately in `archive/raw/blogs/`.
    """
    url = entry["url"]
    status, final_url, raw_body = http_get_text(url, timeout=timeout)
    if not (200 <= status < 300):
        raise RuntimeError(f"HTTP {status} fetching {url}")

    is_raw_md = bool(entry.get("is_raw_markdown")) or url.lower().endswith(".md")
    if is_raw_md:
        md_body = raw_body.replace("\r\n", "\n").strip()
        detected_title = entry.get("title")
        detected_date = entry.get("published_at")
    else:
        md_body, detected_title, detected_date = html_to_markdown(raw_body)
        # If HTML page was a thin stub/JS shell but RSS feed embedded full content, use RSS body cleanly
        if is_blocked_or_empty(md_body, min_chars=240) is not None and entry.get("feed_summary"):
            feed_md, _, _ = html_to_markdown(str(entry["feed_summary"]))
            if is_blocked_or_empty(feed_md, min_chars=240) is None:
                md_body = feed_md

    block_reason = is_blocked_or_empty(md_body, min_chars=240)
    if block_reason is not None:
        raise RuntimeError(f"quality/WAF gate rejected {url}: {block_reason}")

    title = entry.get("title") or detected_title or url
    published_at = entry.get("published_at") or detected_date
    body_hash = compute_sha256_bytes(md_body.encode("utf-8"))

    # Check existing archived records for this canonical original_url
    prior_versions = [
        r for r in registry
        if r.get("original_url") == url or r.get("original_url") == final_url
    ]
    if prior_versions:
        latest_prior = prior_versions[-1]
        prior_body_hash = latest_prior.get("body_content_hash")
        if prior_body_hash == body_hash:
            return {
                "action": "unchanged_dedup",
                "source_id": latest_prior["id"],
                "original_url": url,
                "content_hash": latest_prior["content_hash"],
                "body_content_hash": body_hash,
            }
        # Same URL but DIFFERENT body hash -> historical silent-edit detected!
        version_num = len(prior_versions) + 1
        base_id = re.sub(r"_v\d+$", "", str(latest_prior["id"]))
        source_id = f"{base_id}_v{version_num}"
        prior_file = repo_root / str(latest_prior["raw_text_path"])
        prior_text = prior_file.read_text(encoding="utf-8", errors="replace") if prior_file.exists() else ""
        # Strip prior header for clean body diff
        prior_body = prior_text.split("\n---\n", 1)[-1].strip() if "\n---\n" in prior_text else prior_text
        diff_lines = list(
            difflib.unified_diff(
                prior_body.splitlines(keepends=True),
                md_body.splitlines(keepends=True),
                fromfile=f"{latest_prior['id']}.md",
                tofile=f"{source_id}.md",
                n=2,
            )
        )
        added = sum(1 for ln in diff_lines if ln.startswith("+") and not ln.startswith("+++"))
        removed = sum(1 for ln in diff_lines if ln.startswith("-") and not ln.startswith("---"))
        diffs_dir.mkdir(parents=True, exist_ok=True)
        diff_file = diffs_dir / f"{source_id}.diff"
        diff_file.write_text("".join(diff_lines), encoding="utf-8")
        try:
            rel_diff_path = diff_file.resolve().relative_to(repo_root.resolve()).as_posix()
        except ValueError:
            rel_diff_path = diff_file.as_posix()
        edit_meta: Optional[Dict[str, Any]] = {
            "previous_version_id": latest_prior["id"],
            "version": version_num,
            "edit_diff_path": rel_diff_path,
            "added_lines": added,
            "removed_lines": removed,
        }
        action = "edit_diff_versioned"
    else:
        source_id = build_source_id(blog, entry)
        # Ensure unique source_id
        existing_ids = {r.get("id") for r in registry}
        suffix = 2
        while source_id in existing_ids:
            source_id = f"{source_id}_{suffix}"
            suffix += 1
        edit_meta = None
        action = "archived_new"

    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    fetched_via = f"fetch_all_blogs.py/{entry.get('discovery_mode', 'http')}"
    language = detect_language(md_body, str(blog.get("region") or "US"))
    platform = urllib.parse.urlparse(url).netloc.replace("www.", "")
    source_type = entry.get("source_type") or (
        "github_release" if "github" in platform else "official_blog"
    )

    header_lines = [
        f"# {title}",
        "",
        f"- Source ID: `{source_id}`",
        f"- Entity ID: `{blog['org_entity_id']}`",
        f"- Blog ID: `{blog['id']}`",
        f"- Original URL: {url}",
        f"- Published At: {published_at or 'unknown'}",
        f"- Fetched At (UTC): {fetched_at}",
        f"- Fetched Via: {fetched_via}",
        "",
        "---",
        "",
    ]
    full_md = "\n".join(header_lines) + md_body + "\n"
    raw_bytes = full_md.encode("utf-8")
    file_hash = compute_sha256_bytes(raw_bytes)

    raw_dir.mkdir(parents=True, exist_ok=True)
    raw_file = raw_dir / f"{source_id}.md"
    raw_file.write_bytes(raw_bytes)

    try:
        rel_path = raw_file.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        rel_path = raw_file.as_posix()

    record: Dict[str, Any] = {
        "id": source_id,
        "entity_id": blog["org_entity_id"],
        "source_type": source_type,
        "platform": platform,
        "language": language,
        "title": str(title)[:300],
        "published_at": published_at,
        "original_url": url,
        "archive_url": None,
        "fetched_via": fetched_via,
        "fetched_at": fetched_at,
        "content_hash": file_hash,
        "body_content_hash": body_hash,
        "raw_text_path": rel_path,
        "status": "fetched",
        "char_count": len(full_md),
        "word_count": len(md_body.split()),
        "visibility": "backend_private",
        "blog_id": blog["id"],
    }
    if edit_meta:
        record["edit_history"] = edit_meta

    registry.append(record)
    return {
        "action": action,
        "source_id": source_id,
        "original_url": url,
        "content_hash": file_hash,
        "body_content_hash": body_hash,
        "char_count": len(full_md),
        "published_at": published_at,
        "edit_history": edit_meta,
    }


def crawl_blogs(
    catalog: Sequence[Dict[str, Any]],
    raw_dir: Path,
    metadata_path: Path,
    repo_root: Path = REPO_ROOT,
    tier: str = "all",
    region: str = "all",
    blog_ids: Optional[Sequence[str]] = None,
    limit_per_blog: int = 2,
    timeout: int = 20,
    dry_run: bool = False,
) -> Dict[str, Any]:
    """Batch crawl official AI blogs selected by tier/region/blog_ids."""
    selected: List[Dict[str, Any]] = []
    wanted_ids = set(blog_ids) if blog_ids else None
    for b in catalog:
        if wanted_ids and b["id"] not in wanted_ids:
            continue
        if tier != "all" and b.get("priority_tier") != tier:
            continue
        if region != "all" and b.get("region") != region:
            continue
        selected.append(b)

    registry = load_registry(metadata_path)
    diffs_dir = raw_dir.parent / "edit_diffs"
    blog_reports: List[Dict[str, Any]] = []

    counts = {
        "blogs_targeted": len(selected),
        "blogs_succeeded": 0,
        "blogs_skipped_browser_only": 0,
        "blogs_failed_or_blocked": 0,
        "articles_new": 0,
        "articles_dedup_unchanged": 0,
        "articles_edit_diff": 0,
        "articles_failed": 0,
    }

    for blog in selected:
        bid = blog["id"]
        mode = blog.get("acquisition_mode", "http_scrape")
        rss_url = blog.get("rss_or_feed_url")
        blog_url = blog.get("blog_url")
        gh_url = blog.get("github_or_alt_url")

        blog_summary: Dict[str, Any] = {
            "blog_id": bid,
            "org_entity_id": blog["org_entity_id"],
            "region": blog.get("region"),
            "priority_tier": blog.get("priority_tier"),
            "acquisition_mode": mode,
            "discovered": 0,
            "status": "pending",
            "articles": [],
            "notes": None,
        }

        if mode == "ego_lite_browser":
            # Respect WAF/Cloudflare boundaries cleanly; optionally fall back to GitHub alt URL if available
            if gh_url and "github.com/" in gh_url:
                entries, err = discover_github_entries(gh_url, limit=limit_per_blog, timeout=timeout)
                if entries:
                    blog_summary["notes"] = f"blog_url requires ego_lite_browser; crawled official GitHub mirror ({gh_url})"
                else:
                    counts["blogs_skipped_browser_only"] += 1
                    blog_summary["status"] = "skipped_requires_ego_lite_browser"
                    blog_summary["notes"] = f"Primary blog_url is browser/WAF-gated; GitHub fallback note: {err}"
                    blog_reports.append(blog_summary)
                    continue
            else:
                counts["blogs_skipped_browser_only"] += 1
                blog_summary["status"] = "skipped_requires_ego_lite_browser"
                blog_summary["notes"] = "Marked ego_lite_browser in official_blogs.json (no anti-bot bypass attempted)."
                blog_reports.append(blog_summary)
                continue
        else:
            entries = []
            err = None
            if mode == "rss" and rss_url:
                entries, err = discover_rss_entries(rss_url, limit=limit_per_blog, timeout=timeout)
            elif mode == "github_api" and gh_url:
                entries, err = discover_github_entries(gh_url, limit=limit_per_blog, timeout=timeout)
                if not entries and blog_url:
                    entries, err2 = discover_html_index_entries(blog_url, limit=limit_per_blog, timeout=timeout)
                    err = f"github: {err}; html: {err2}" if err2 else None
            else:
                entries, err = discover_html_index_entries(blog_url, limit=limit_per_blog, timeout=timeout)
                # If HTML blog is a client-side JS SPA, transparently try official GitHub mirror
                if not entries and gh_url and "github.com/" in gh_url:
                    gh_entries, gh_err = discover_github_entries(gh_url, limit=limit_per_blog, timeout=timeout)
                    if gh_entries:
                        entries = gh_entries
                        blog_summary["notes"] = f"HTML index unavailable ({err}); used official GitHub mirror ({gh_url})"
                        err = None
                    else:
                        err = f"html: {err}; github_fallback: {gh_err}"

        blog_summary["discovered"] = len(entries)
        if not entries:
            counts["blogs_failed_or_blocked"] += 1
            blog_summary["status"] = "blocked_or_empty"
            blog_summary["notes"] = err or "no entries discovered"
            blog_reports.append(blog_summary)
            continue

        if dry_run:
            counts["blogs_succeeded"] += 1
            blog_summary["status"] = "dry_run_discovered"
            blog_summary["articles"] = [
                {"url": e["url"], "title": e.get("title"), "published_at": e.get("published_at"), "mode": e.get("discovery_mode")}
                for e in entries
            ]
            blog_reports.append(blog_summary)
            continue

        blog_ok = 0
        for entry in entries:
            try:
                res = archive_article_with_dedup(
                    blog=blog,
                    entry=entry,
                    raw_dir=raw_dir,
                    diffs_dir=diffs_dir,
                    registry=registry,
                    repo_root=repo_root,
                    timeout=timeout,
                )
                blog_summary["articles"].append(res)
                blog_ok += 1
                if res["action"] == "archived_new":
                    counts["articles_new"] += 1
                elif res["action"] == "unchanged_dedup":
                    counts["articles_dedup_unchanged"] += 1
                elif res["action"] == "edit_diff_versioned":
                    counts["articles_edit_diff"] += 1
            except Exception as exc:
                counts["articles_failed"] += 1
                blog_summary["articles"].append(
                    {"action": "failed", "original_url": entry["url"], "error": str(exc)}
                )

        if blog_ok > 0:
            counts["blogs_succeeded"] += 1
            blog_summary["status"] = "ok"
        else:
            counts["blogs_failed_or_blocked"] += 1
            blog_summary["status"] = "fetch_failed"

        blog_reports.append(blog_summary)

    if not dry_run and registry:
        # Validate saved registry against raw_sources.schema.json
        schema = json.loads((repo_root / "schemas" / "raw_sources.schema.json").read_text(encoding="utf-8"))
        validator = Draft202012Validator(schema)
        errs = list(validator.iter_errors(registry))
        if errs:
            raise RuntimeError(
                f"archive raw_sources_blogs.json schema error: {errs[0].message} at {list(errs[0].path)}"
            )
        save_registry(metadata_path, registry)

    return {
        "crawler": "fetch_all_blogs.py",
        "crawled_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "dry_run": dry_run,
        "filters": {"tier": tier, "region": region, "limit_per_blog": limit_per_blog},
        "counts": counts,
        "registry_total_records": len(registry),
        "blogs": blog_reports,
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Batch crawl official AI blogs & GitHub releases into private archive/raw/blogs/."
    )
    parser.add_argument("--catalog", default=str(REPO_ROOT / "data" / "official_blogs.json"))
    parser.add_argument("--tier", choices=["all", "tier1", "tier2"], default="all")
    parser.add_argument("--region", choices=["all", "US", "CN", "GLOBAL"], default="all")
    parser.add_argument("--blog-ids", nargs="+", help="Optional specific blog IDs to crawl")
    parser.add_argument("--limit-per-blog", type=int, default=2)
    parser.add_argument("--raw-dir", default=str(REPO_ROOT / "archive" / "raw" / "blogs"))
    parser.add_argument("--metadata", default=str(REPO_ROOT / "archive" / "raw_sources_blogs.json"))
    parser.add_argument("--timeout", type=int, default=20)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--report", help="Optional path to save JSON crawl summary report")
    args = parser.parse_args()

    catalog = json.loads(Path(args.catalog).read_text(encoding="utf-8"))
    summary = crawl_blogs(
        catalog=catalog,
        raw_dir=Path(args.raw_dir),
        metadata_path=Path(args.metadata),
        repo_root=REPO_ROOT,
        tier=args.tier,
        region=args.region,
        blog_ids=args.blog_ids,
        limit_per_blog=args.limit_per_blog,
        timeout=args.timeout,
        dry_run=args.dry_run,
    )

    c = summary["counts"]
    print("=" * 72)
    print(f"Official Blogs Batch Crawl ({'DRY-RUN' if args.dry_run else 'LIVE'})")
    print("=" * 72)
    for b in summary["blogs"]:
        ok_n = sum(1 for a in b["articles"] if a.get("action") != "failed")
        extra = f" | {b['notes']}" if b.get("notes") else ""
        print(
            f"  [{b['status']:28s}] {b['blog_id']:22s} ({b['region']:6s}/{b['acquisition_mode']:16s}) "
            f"discovered={b['discovered']} saved/ok={ok_n}{extra}"
        )
    print("-" * 72)
    print(
        f"Blogs: {c['blogs_succeeded']}/{c['blogs_targeted']} succeeded "
        f"(browser_only={c['blogs_skipped_browser_only']}, blocked/failed={c['blogs_failed_or_blocked']}) | "
        f"Articles: new={c['articles_new']}, dedup={c['articles_dedup_unchanged']}, "
        f"edit_diff={c['articles_edit_diff']}, failed={c['articles_failed']} | "
        f"Registry total={summary['registry_total_records']}"
    )
    print("=" * 72)

    if args.report:
        rp = Path(args.report)
        rp.parent.mkdir(parents=True, exist_ok=True)
        rp.write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return 0 if c["blogs_succeeded"] > 0 else 1


if __name__ == "__main__":
    sys.exit(main())
