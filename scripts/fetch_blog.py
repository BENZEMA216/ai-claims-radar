#!/usr/bin/env python3
"""
fetch_blog.py - Fetch real web pages (official AI blogs, essays, transcripts),
extract clean Markdown text, compute SHA-256 content hashes, save raw text files,
and record metadata in raw_sources.json.

Designed to run with minimal dependencies (Python 3 stdlib + system curl fallback;
uses BeautifulSoup4 automatically when available for cleaner article extraction).

Usage (single URL):
  python3 scripts/fetch_blog.py \
    --id src_dario_machines_2024 \
    --entity-id ent_dario_amodei \
    --url https://darioamodei.com/essay/machines-of-loving-grace \
    --source-type essay \
    --platform darioamodei.com \
    --language en \
    --published-at 2024-10-11 \
    --raw-dir poc/us/raw \
    --metadata poc/us/raw_sources.json

Usage (batch manifest JSON):
  python3 scripts/fetch_blog.py \
    --manifest sources.json \
    --raw-dir poc/us/raw \
    --metadata poc/us/raw_sources.json
"""

import argparse
import hashlib
import html
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    from bs4 import BeautifulSoup, NavigableString, Tag  # type: ignore
    HAS_BS4 = True
except ImportError:
    HAS_BS4 = False

DEFAULT_USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

BLOCKED_MARKERS = [
    "just a moment...",
    "enable javascript and cookies to continue",
    "checking if the site connection is secure",
    "attention required! | cloudflare",
    "access denied",
    "verify you are human",
    "bot detection",
    "pardon our interruption",
]

NOISE_TAGS = {
    "script", "style", "noscript", "svg", "canvas", "iframe",
    "nav", "footer", "form", "button", "input", "select", "textarea",
    "template", "dialog",
}

NOISE_CLASS_PATTERNS = re.compile(
    r"(^|[\s_-])(cookie|consent|banner|navbar|nav-bar|navigation|site-header|"
    r"site-footer|breadcrumb|share-buttons|social-share|related-posts|"
    r"newsletter|subscribe|sidebar|promo|modal|popup|menu-drawer|skip-link)([\s_-]|$)",
    re.IGNORECASE,
)


class _StdlibHTMLToMarkdown(HTMLParser):
    """Fallback HTML-to-Markdown extractor using only Python stdlib."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_depth = 0
        self._in_title = False
        self.title = ""
        self._parts: List[str] = []
        self._in_pre = False
        self._in_li = False

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        tag = tag.lower()
        if tag == "title":
            self._in_title = True
            return
        if tag in NOISE_TAGS:
            self._skip_depth += 1
            return
        if self._skip_depth > 0:
            return
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6"):
            level = int(tag[1])
            self._parts.append("\n\n" + ("#" * level) + " ")
        elif tag in ("p", "div", "section", "article", "blockquote", "tr"):
            if tag == "blockquote":
                self._parts.append("\n\n> ")
            else:
                self._parts.append("\n\n")
        elif tag == "br":
            self._parts.append("\n")
        elif tag == "li":
            self._in_li = True
            self._parts.append("\n- ")
        elif tag == "pre":
            self._in_pre = True
            self._parts.append("\n\n```\n")

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag == "title":
            self._in_title = False
            return
        if tag in NOISE_TAGS and self._skip_depth > 0:
            self._skip_depth -= 1
            return
        if self._skip_depth > 0:
            return
        if tag in ("h1", "h2", "h3", "h4", "h5", "h6", "p", "blockquote"):
            self._parts.append("\n\n")
        elif tag == "li":
            self._in_li = False
        elif tag == "pre":
            self._in_pre = False
            self._parts.append("\n```\n\n")

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self.title += data
            return
        if self._skip_depth > 0:
            return
        if self._in_pre:
            self._parts.append(data)
        else:
            cleaned = re.sub(r"[ \t\r\n]+", " ", data)
            if cleaned:
                self._parts.append(cleaned)

    def get_markdown(self) -> str:
        raw = "".join(self._parts)
        return _normalize_markdown(raw)


def _normalize_markdown(text: str) -> str:
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    text = text.replace("\u00a0", " ")
    # Collapse spaces around newlines
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.split("\n")]
    cleaned_lines: List[str] = []
    blank_run = 0
    for line in lines:
        if not line:
            blank_run += 1
            if blank_run <= 1:
                cleaned_lines.append("")
        else:
            blank_run = 0
            cleaned_lines.append(line)
    return "\n".join(cleaned_lines).strip()


def _bs4_node_to_md(node: Any) -> str:
    """Recursively render a BeautifulSoup element to readable Markdown."""
    if isinstance(node, NavigableString):
        text = str(node)
        return re.sub(r"[ \t\r\n]+", " ", text)

    if not isinstance(node, Tag):
        return ""

    name = (node.name or "").lower()
    if name in NOISE_TAGS:
        return ""

    classes = " ".join(node.get("class") or [])
    elem_id = node.get("id") or ""
    role = (node.get("role") or "").lower()
    if role in ("navigation", "banner", "contentinfo", "complementary"):
        return ""
    if classes and NOISE_CLASS_PATTERNS.search(classes):
        return ""
    if elem_id and NOISE_CLASS_PATTERNS.search(elem_id):
        return ""

    if name == "br":
        return "\n"
    if name == "hr":
        return "\n\n---\n\n"

    if name in ("h1", "h2", "h3", "h4", "h5", "h6"):
        level = int(name[1])
        inner = "".join(_bs4_node_to_md(c) for c in node.children).strip()
        inner = re.sub(r"\s+", " ", inner)
        return f"\n\n{'#' * level} {inner}\n\n" if inner else ""

    if name == "blockquote":
        inner = "".join(_bs4_node_to_md(c) for c in node.children).strip()
        if not inner:
            return ""
        quoted = "\n".join(
            f"> {line}" if line.strip() else ">"
            for line in _normalize_markdown(inner).split("\n")
        )
        return f"\n\n{quoted}\n\n"

    if name == "pre":
        code_text = node.get_text("\n")
        return f"\n\n```\n{code_text.strip()}\n```\n\n"

    if name == "code" and node.parent and node.parent.name != "pre":
        code_text = node.get_text()
        return f"`{code_text}`" if code_text.strip() else ""

    if name == "li":
        inner = "".join(_bs4_node_to_md(c) for c in node.children).strip()
        inner = re.sub(r"\n{2,}", "\n  ", inner)
        return f"\n- {inner}" if inner else ""

    if name in ("ul", "ol"):
        inner = "".join(_bs4_node_to_md(c) for c in node.children).strip()
        return f"\n\n{inner}\n\n" if inner else ""

    if name == "p":
        inner = "".join(_bs4_node_to_md(c) for c in node.children).strip()
        inner = re.sub(r"[ \t]+", " ", inner)
        return f"\n\n{inner}\n\n" if inner else ""

    if name == "tr":
        cells = [
            re.sub(r"\s+", " ", c.get_text(" ", strip=True))
            for c in node.find_all(["th", "td"], recursive=False)
        ]
        if cells:
            return "\n| " + " | ".join(cells) + " |"
        return ""

    if name in ("article", "main", "section", "div", "figure", "figcaption", "table"):
        inner = "".join(_bs4_node_to_md(c) for c in node.children)
        if name in ("article", "main", "section", "table"):
            return f"\n\n{inner}\n\n"
        return inner

    # Inline tags (a, span, strong, em, sup, etc.)
    return "".join(_bs4_node_to_md(c) for c in node.children)


def extract_title_and_date(html_text: str) -> Tuple[Optional[str], Optional[str]]:
    """Extract document title and publication date from HTML metadata if present."""
    title: Optional[str] = None
    pub_date: Optional[str] = None

    if HAS_BS4:
        soup = BeautifulSoup(html_text, "lxml" if _has_lxml() else "html.parser")
        og_title = soup.find("meta", attrs={"property": "og:title"})
        if og_title and og_title.get("content"):
            title = og_title["content"].strip()
        if not title:
            h1 = soup.find("h1")
            if h1 and h1.get_text(strip=True):
                title = re.sub(r"\s+", " ", h1.get_text(" ", strip=True))
        if not title and soup.title and soup.title.string:
            title = soup.title.string.strip()

        # Look for ISO publication date in meta tags or JSON-LD
        for attr_name, attr_val in [
            ("property", "article:published_time"),
            ("name", "publish-date"),
            ("name", "date"),
            ("name", "DC.date.issued"),
            ("property", "og:updated_time"),
        ]:
            meta = soup.find("meta", attrs={attr_name: attr_val})
            if meta and meta.get("content"):
                m = re.search(r"(\d{4}-\d{2}-\d{2})", meta["content"])
                if m:
                    pub_date = m.group(1)
                    break

        if not pub_date:
            for script in soup.find_all("script", attrs={"type": "application/ld+json"}):
                raw_json = script.string or ""
                m = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})', raw_json)
                if m:
                    pub_date = m.group(1)
                    break

        if not pub_date:
            time_tag = soup.find("time")
            if time_tag and time_tag.get("datetime"):
                m = re.search(r"(\d{4}-\d{2}-\d{2})", time_tag["datetime"])
                if m:
                    pub_date = m.group(1)
    else:
        m = re.search(r"<title[^>]*>(.*?)</title>", html_text, re.IGNORECASE | re.DOTALL)
        if m:
            title = html.unescape(re.sub(r"\s+", " ", m.group(1)).strip())
        m_date = re.search(r'"datePublished"\s*:\s*"(\d{4}-\d{2}-\d{2})', html_text)
        if m_date:
            pub_date = m_date.group(1)

    return title, pub_date


def _has_lxml() -> bool:
    try:
        import lxml  # type: ignore  # noqa: F401
        return True
    except ImportError:
        return False


def html_to_markdown(html_text: str) -> Tuple[str, Optional[str], Optional[str]]:
    """Convert raw HTML page to clean Markdown body + extracted title and published_at."""
    title, pub_date = extract_title_and_date(html_text)

    if HAS_BS4:
        soup = BeautifulSoup(html_text, "lxml" if _has_lxml() else "html.parser")
        for tag in soup(list(NOISE_TAGS)):
            tag.decompose()

        # Select the richest main content container
        candidates: List[Tag] = []
        for selector in ("article", "main", "[role='main']"):
            found = soup.select(selector)
            candidates.extend(found)

        root: Any = None
        if candidates:
            # Pick the candidate with the largest text volume
            root = max(candidates, key=lambda c: len(c.get_text(" ", strip=True)))
            # If the chosen article/main is unexpectedly tiny compared to body, fall back to body
            body = soup.body or soup
            if len(root.get_text(" ", strip=True)) < 0.25 * len(body.get_text(" ", strip=True)) and len(root.get_text(" ", strip=True)) < 1500:
                root = body
        else:
            root = soup.body or soup

        md = _normalize_markdown(_bs4_node_to_md(root))
        return md, title, pub_date

    parser = _StdlibHTMLToMarkdown()
    parser.feed(html_text)
    md = parser.get_markdown()
    return md, (title or parser.title.strip() or None), pub_date


def is_blocked_or_empty(text: str, min_chars: int = 300) -> Optional[str]:
    """Detect Cloudflare/anti-bot stubs or empty extractions."""
    stripped = text.strip()
    if len(stripped) < min_chars:
        return f"extracted text too short ({len(stripped)} chars < {min_chars})"
    head_lower = stripped[:1500].lower()
    for marker in BLOCKED_MARKERS:
        if marker in head_lower and len(stripped) < 4000:
            return f"anti-bot/challenge page detected ({marker!r})"
    return None


def fetch_via_urllib(url: str, timeout: int = 25) -> Tuple[int, str, str]:
    """Fetch URL with Python stdlib urllib.request. Returns (status_code, final_url, body)."""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": DEFAULT_USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        status = getattr(resp, "status", 200)
        final_url = resp.geturl()
        raw_bytes = resp.read()
        charset = resp.headers.get_content_charset() or "utf-8"
        text = raw_bytes.decode(charset, errors="replace")
        return status, final_url, text


def fetch_via_curl(url: str, timeout: int = 30) -> Tuple[int, str, str]:
    """Fetch URL using system curl binary (bypasses old macOS LibreSSL TLS quirks)."""
    curl_bin = shutil.which("curl")
    if not curl_bin:
        raise RuntimeError("curl binary not found on PATH")
    marker = "\n__FETCH_META__"
    cmd = [
        curl_bin,
        "-sSL",
        "--compressed",
        "--max-time",
        str(timeout),
        "-A",
        DEFAULT_USER_AGENT,
        "-H",
        "Accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "-H",
        "Accept-Language: en-US,en;q=0.9",
        "-w",
        f"{marker}%{{http_code}}\t%{{url_effective}}",
        url,
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True, errors="replace")
    if proc.returncode != 0:
        raise RuntimeError(f"curl exited with code {proc.returncode}: {proc.stderr.strip()}")
    stdout = proc.stdout
    idx = stdout.rfind(marker)
    if idx == -1:
        return 200, url, stdout
    body = stdout[:idx]
    meta = stdout[idx + len(marker):].strip()
    parts = meta.split("\t", 1)
    status = int(parts[0]) if parts and parts[0].isdigit() else 0
    final_url = parts[1] if len(parts) > 1 and parts[1] else url
    return status, final_url, body


def lookup_wayback_url(url: str, timeout: int = 15) -> Optional[str]:
    """Query Internet Archive Wayback Machine for the closest available snapshot."""
    api_url = "https://archive.org/wayback/available?" + urllib.parse.urlencode({"url": url})
    try:
        status, _, body = fetch_via_curl(api_url, timeout=timeout)
        if status != 200:
            return None
        data = json.loads(body)
        closest = data.get("archived_snapshots", {}).get("closest", {})
        if closest.get("available") and closest.get("url"):
            return str(closest["url"])
    except Exception:
        return None
    return None


def fetch_url_content(
    url: str,
    preferred_via: str = "auto",
    timeout: int = 30,
    allow_wayback: bool = True,
) -> Tuple[str, str, Optional[str], str]:
    """
    Fetch HTML from url with resilient fallbacks.
    Returns: (html_body, fetched_via_label, archive_url, final_url)
    """
    errors: List[str] = []
    strategies: List[str]
    if preferred_via == "urllib":
        strategies = ["urllib", "curl"]
    elif preferred_via == "curl":
        strategies = ["curl", "urllib"]
    else:
        # On macOS Python 3.9 with LibreSSL 2.8.3, curl handles modern TLS 1.3 more reliably
        strategies = ["curl", "urllib"]

    for strat in strategies:
        try:
            if strat == "urllib":
                status, final_url, body = fetch_via_urllib(url, timeout=timeout)
            else:
                status, final_url, body = fetch_via_curl(url, timeout=timeout)
            if 200 <= status < 300 and body.strip():
                md_probe, _, _ = html_to_markdown(body)
                block_reason = is_blocked_or_empty(md_probe)
                if block_reason is None:
                    return body, f"fetch_blog.py/{strat}", None, final_url
                errors.append(f"{strat}: HTTP {status} but {block_reason}")
            else:
                errors.append(f"{strat}: HTTP {status}")
        except Exception as exc:
            errors.append(f"{strat}: {exc}")

    if allow_wayback:
        wb_url = lookup_wayback_url(url, timeout=15)
        if wb_url:
            try:
                status, final_url, body = fetch_via_curl(wb_url, timeout=timeout)
                if 200 <= status < 300 and body.strip():
                    md_probe, _, _ = html_to_markdown(body)
                    if is_blocked_or_empty(md_probe) is None:
                        return body, "fetch_blog.py/wayback", wb_url, final_url
            except Exception as exc:
                errors.append(f"wayback ({wb_url}): {exc}")

    raise RuntimeError(f"Failed to fetch {url}: " + "; ".join(errors))


def compute_sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def load_metadata_list(meta_path: Path) -> List[Dict[str, Any]]:
    if not meta_path.exists():
        return []
    with meta_path.open("r", encoding="utf-8") as f:
        data = json.load(f)
    if isinstance(data, list):
        return data
    if isinstance(data, dict) and isinstance(data.get("raw_sources"), list):
        return data["raw_sources"]
    raise ValueError(f"Unsupported metadata JSON format in {meta_path}")


def upsert_metadata(entries: List[Dict[str, Any]], new_entry: Dict[str, Any]) -> List[Dict[str, Any]]:
    updated = False
    out: List[Dict[str, Any]] = []
    for item in entries:
        if item.get("id") == new_entry["id"]:
            out.append(new_entry)
            updated = True
        else:
            out.append(item)
    if not updated:
        out.append(new_entry)
    return out


def fetch_and_save_one(
    spec: Dict[str, Any],
    raw_dir: Path,
    metadata_path: Path,
    repo_root: Path,
    preferred_via: str = "auto",
    timeout: int = 30,
    lookup_archive: bool = False,
) -> Dict[str, Any]:
    source_id = spec["id"]
    entity_id = spec["entity_id"]
    url = spec["original_url"]
    source_type = spec.get("source_type", "official_blog")
    platform = spec.get("platform") or urllib.parse.urlparse(url).netloc.replace("www.", "")
    language = spec.get("language", "en")
    archive_url = spec.get("archive_url")

    html_body, fetched_via, fallback_archive, final_url = fetch_url_content(
        url, preferred_via=preferred_via, timeout=timeout, allow_wayback=True
    )
    md_body, detected_title, detected_date = html_to_markdown(html_body)

    block_reason = is_blocked_or_empty(md_body)
    if block_reason is not None:
        raise RuntimeError(f"Quality gate rejected {source_id}: {block_reason}")

    title = spec.get("title") or detected_title or source_id
    published_at = spec.get("published_at") or detected_date
    if not archive_url and fallback_archive:
        archive_url = fallback_archive
    elif not archive_url and lookup_archive:
        archive_url = lookup_wayback_url(url, timeout=12)

    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Build clean markdown archive file with provenance header
    header_lines = [
        f"# {title}",
        "",
        f"- Source ID: `{source_id}`",
        f"- Entity ID: `{entity_id}`",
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
    content_hash = compute_sha256_bytes(raw_bytes)

    raw_dir.mkdir(parents=True, exist_ok=True)
    raw_file = raw_dir / f"{source_id}.md"
    raw_file.write_bytes(raw_bytes)

    # Store clean repo-relative path if inside repo_root, otherwise posix path
    try:
        rel_path = raw_file.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        rel_path = raw_file.as_posix()

    record: Dict[str, Any] = {
        "id": source_id,
        "entity_id": entity_id,
        "source_type": source_type,
        "platform": platform,
        "language": language,
        "title": title,
        "published_at": published_at,
        "original_url": url,
        "archive_url": archive_url,
        "fetched_via": fetched_via,
        "fetched_at": fetched_at,
        "content_hash": content_hash,
        "raw_text_path": rel_path,
        "status": "fetched",
        "char_count": len(full_md),
        "word_count": len(md_body.split()),
        "visibility": "backend_private",
    }

    metadata_path.parent.mkdir(parents=True, exist_ok=True)
    existing = load_metadata_list(metadata_path)
    merged = upsert_metadata(existing, record)
    with metadata_path.open("w", encoding="utf-8") as f:
        json.dump(merged, f, ensure_ascii=False, indent=2)
        f.write("\n")

    return record


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Fetch real blog/essay/transcript URLs into Markdown and update raw_sources.json."
    )
    parser.add_argument("--manifest", help="Path to JSON array of source specs to batch-fetch.")
    parser.add_argument("--id", dest="source_id", help="Source ID (e.g., src_openai_superalignment_2023).")
    parser.add_argument("--entity-id", help="Entity ID (e.g., ent_openai).")
    parser.add_argument("--url", help="Original URL to fetch.")
    parser.add_argument("--source-type", default="official_blog", help="Source type (official_blog|essay|interview_transcript|...).")
    parser.add_argument("--platform", help="Platform/domain name.")
    parser.add_argument("--language", default="en", help="Language code (en|zh).")
    parser.add_argument("--title", help="Optional explicit title override.")
    parser.add_argument("--published-at", help="Optional ISO date YYYY-MM-DD override.")
    parser.add_argument("--archive-url", help="Optional known archive URL.")
    parser.add_argument("--raw-dir", required=True, help="Directory to save raw *.md files.")
    parser.add_argument("--metadata", required=True, help="Path to raw_sources.json.")
    parser.add_argument("--via", choices=["auto", "curl", "urllib"], default="auto", help="Preferred HTTP backend.")
    parser.add_argument("--timeout", type=int, default=30, help="HTTP timeout seconds.")
    parser.add_argument("--lookup-archive", action="store_true", help="Query Wayback Machine for archive_url on each source.")
    args = parser.parse_args()

    repo_root = Path(__file__).resolve().parent.parent
    raw_dir = Path(args.raw_dir)
    metadata_path = Path(args.metadata)

    specs: List[Dict[str, Any]] = []
    if args.manifest:
        with open(args.manifest, "r", encoding="utf-8") as f:
            loaded = json.load(f)
        if not isinstance(loaded, list):
            print("ERROR: --manifest must be a JSON array", file=sys.stderr)
            return 2
        specs = loaded
    else:
        if not (args.source_id and args.entity_id and args.url):
            parser.error("Provide either --manifest or all of --id, --entity-id, and --url.")
        specs = [
            {
                "id": args.source_id,
                "entity_id": args.entity_id,
                "original_url": args.url,
                "source_type": args.source_type,
                "platform": args.platform,
                "language": args.language,
                "title": args.title,
                "published_at": args.published_at,
                "archive_url": args.archive_url,
            }
        ]

    failures = 0
    for spec in specs:
        sid = spec.get("id", "<unknown>")
        url = spec.get("original_url", "")
        try:
            rec = fetch_and_save_one(
                spec=spec,
                raw_dir=raw_dir,
                metadata_path=metadata_path,
                repo_root=repo_root,
                preferred_via=args.via,
                timeout=args.timeout,
                lookup_archive=args.lookup_archive,
            )
            file_size = (repo_root / rec["raw_text_path"]).stat().st_size if (repo_root / rec["raw_text_path"]).exists() else Path(rec["raw_text_path"]).stat().st_size
            print(
                f"[OK] {rec['id']} | {file_size:,} bytes | sha256={rec['content_hash'][:12]}... "
                f"| via={rec['fetched_via']} | date={rec['published_at']} | {rec['raw_text_path']}"
            )
        except Exception as exc:
            failures += 1
            print(f"[FAIL] {sid} ({url}): {exc}", file=sys.stderr)

    print(f"\nSummary: {len(specs) - failures}/{len(specs)} fetched successfully.")
    return 0 if failures == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
