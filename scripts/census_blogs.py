#!/usr/bin/env python3
"""
census_blogs.py — Exhaustive Historical Official AI Blog Census & Stage 1 Signal Audit.

Systematically indexes and archives deep historical posts across ALL 25 official
US, Global, and China AI lab blogs defined in `data/official_blogs.json`:
  - Native RSS 2.0 & Atom 1.0 feeds (including paginated WordPress RSS where available)
  - Public XML sitemaps and sitemap indexes (strictly filtered to editorial/research posts)
  - Paginated HTML blog/news/research indexes
  - Public GitHub organization repositories (`releases.atom` + raw `README.md`)
  - Strictly honors WAF/Cloudflare/anti-bot boundaries: NEVER attempts bypasses; logs
    WAF-gated domains (e.g. `blog_xai` / x.ai) cleanly as `browser_or_wayback_required`.

For every archived post:
  - Saves clean Markdown with provenance header to `archive/raw/blogs_census/<lab>/<source_id>.md`
  - Enforces SHA-256 file `content_hash` and `body_content_hash` deduplication
  - Runs `pipeline.stage1_filter.deterministic_prefilter` to classify `signal_docs` vs `noise_docs`
  - Emits structured summary ledger to `archive/blog_census_report.json` (zero raw-text leaks)
  - Emits private backend metadata registry to `archive/raw/blogs_census/census_sources.json`

Usage:
  python3 scripts/census_blogs.py --max-per-blog 40
  python3 scripts/census_blogs.py --max-per-blog 20 --blog-ids blog_aws_ml blog_apple_ml
  python3 scripts/census_blogs.py --dry-run
"""

from __future__ import annotations

import argparse
import concurrent.futures
import email.utils
import hashlib
import importlib.util
import json
import re
import sys
import urllib.parse
import warnings
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Sequence, Set, Tuple

from bs4 import BeautifulSoup, XMLParsedAsHTMLWarning

warnings.filterwarnings("ignore", category=XMLParsedAsHTMLWarning)

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline import DEFAULT_AS_OF_DATE
from pipeline.stage1_filter import deterministic_prefilter


def _load_module(name: str, path: Path) -> Any:
    spec = importlib.util.spec_from_file_location(name, path)
    if spec is None or spec.loader is None:
        raise RuntimeError(f"Cannot load module {name} from {path}")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


_FETCH_BLOG = _load_module("ai_claims_fetch_blog", REPO_ROOT / "scripts" / "fetch_blog.py")
_FETCH_ALL = _load_module("ai_claims_fetch_all", REPO_ROOT / "scripts" / "fetch_all_blogs.py")

fetch_via_curl = _FETCH_BLOG.fetch_via_curl
fetch_via_urllib = _FETCH_BLOG.fetch_via_urllib
html_to_markdown = _FETCH_BLOG.html_to_markdown
is_blocked_or_empty = _FETCH_BLOG.is_blocked_or_empty
compute_sha256_bytes = _FETCH_BLOG.compute_sha256_bytes
parse_rss_or_atom = _FETCH_ALL.parse_rss_or_atom
detect_language = _FETCH_ALL.detect_language
slugify = _FETCH_ALL.slugify

AI_ERA_FLOOR = "2022-11-01"

EXCLUDED_URL_SUBSTRINGS: Tuple[str, ...] = (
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
    "/sign-in",
    "/contact",
    "/about",
    "/events",
    "/webinars",
    "/customers",
    "/solutions",
    "/enterprise",
    "/security",
    "/intl/",
    "/ja-jp/",
    "/ko-kr/",
    "/fr-fr/",
    "/de-de/",
    "/es-es/",
    "/pt-br/",
    "/zh-tw/",
    "/api/",
    "#",
    "mailto:",
    "javascript:",
)

ASSET_EXT_RE = re.compile(
    r"\.(png|jpg|jpeg|gif|svg|webp|css|js|ico|zip|tar|gz|pdf|mp4|mp3|wav|woff2?|xml|json)$",
    re.IGNORECASE,
)

WAF_MARKERS: Tuple[str, ...] = (
    "just a moment...",
    "attention required! | cloudflare",
    "enable javascript and cookies",
    "verify you are human",
    "access denied",
    "captcha",
    "人机验证",
    "安全验证",
)

MONTH_MAP: Dict[str, str] = {
    "jan": "01", "january": "01",
    "feb": "02", "february": "02",
    "mar": "03", "march": "03",
    "apr": "04", "april": "04",
    "may": "05",
    "jun": "06", "june": "06",
    "jul": "07", "july": "07",
    "aug": "08", "august": "08",
    "sep": "09", "sept": "09", "september": "09",
    "oct": "10", "october": "10",
    "nov": "11", "november": "11",
    "dec": "12", "december": "12",
}

# Per-lab legitimate public discovery supplements (RSS, sitemaps, paginated HTML, GitHub orgs)
LAB_PROFILES: Dict[str, Dict[str, Any]] = {
    "blog_openai": {
        "rss": ["https://openai.com/news/rss.xml"],
        "sitemaps": [],
        "html_pages": [],
        "url_allow_prefixes": ["/index/", "/blog/", "/research/"],
        "use_github": False,
    },
    "blog_anthropic": {
        "rss": [],
        "sitemaps": ["https://www.anthropic.com/sitemap.xml"],
        "html_pages": ["https://www.anthropic.com/news", "https://www.anthropic.com/research"],
        "url_allow_prefixes": ["/news/", "/research/"],
        "url_deny_exact": {"https://www.anthropic.com/news", "https://www.anthropic.com/research"},
        "use_github": False,
    },
    "blog_google_deepmind": {
        "rss": ["https://deepmind.google/blog/rss.xml"],
        "sitemaps": ["https://deepmind.google/sitemap.xml"],
        "html_pages": ["https://deepmind.google/blog/"],
        "url_allow_prefixes": ["/blog/", "/discover/blog/"],
        "use_github": False,
    },
    "blog_google_ai": {
        "rss": [
            "https://blog.google/innovation-and-ai/technology/ai/rss/",
            "https://blog.google/technology/ai/rss/",
        ],
        "sitemaps": ["https://blog.google/en-us/sitemap.xml"],
        "html_pages": ["https://blog.google/innovation-and-ai/technology/ai/"],
        "url_allow_prefixes": ["/technology/ai/", "/innovation-and-ai/technology/ai/", "/technology/google-deepmind/"],
        "use_github": False,
    },
    "blog_meta_ai": {
        # ai.meta.com/blog/ returns HTTP 400 to plain curl; use official Meta Engineering/Newsroom RSS + GitHub meta-llama
        "rss": [
            "https://engineering.fb.com/category/ml-applications/feed/",
            "https://engineering.fb.com/category/ai-research/feed/",
            "https://about.fb.com/news/feed/",
        ],
        "sitemaps": [],
        "html_pages": [],
        "url_allow_prefixes": [],
        "ai_keyword_filter_on_rss": ["ai", "llama", "meta ai", "fair", "jepa", "machine learning", "model", "superintelligence", "neural"],
        "use_github": True,
        "github_org": "meta-llama",
    },
    "blog_xai": {
        "browser_or_wayback_required": True,
    },
    "blog_nvidia": {
        "rss": ["https://blogs.nvidia.com/feed/"],
        "sitemaps": [
            "https://blogs.nvidia.com/post-sitemap.xml",
            "https://blogs.nvidia.com/post-sitemap2.xml",
            "https://blogs.nvidia.com/post-sitemap3.xml",
        ],
        "html_pages": [],
        "url_allow_prefixes": ["/blog/"],
        "use_github": False,
    },
    "blog_microsoft_ai": {
        "rss": [
            "https://www.microsoft.com/en-us/research/feed/",
            "https://www.microsoft.com/en-us/research/blog/feed/",
            "https://www.microsoft.com/en-us/research/blog/feed/?paged=2",
            "https://www.microsoft.com/en-us/research/blog/feed/?paged=3",
        ],
        "sitemaps": [],
        "html_pages": [
            "https://www.microsoft.com/en-us/research/blog/",
            "https://www.microsoft.com/en-us/research/blog/page/2/",
            "https://www.microsoft.com/en-us/research/blog/page/3/",
            "https://microsoft.ai/news/",
        ],
        "url_allow_prefixes": ["/en-us/research/blog/", "/news/"],
        "use_github": False,
    },
    "blog_aws_ml": {
        "rss": [
            "https://aws.amazon.com/blogs/machine-learning/feed/",
            "https://aws.amazon.com/blogs/machine-learning/feed/?paged=2",
            "https://aws.amazon.com/blogs/machine-learning/feed/?paged=3",
        ],
        "sitemaps": [],
        "html_pages": [
            "https://aws.amazon.com/blogs/machine-learning/",
            "https://aws.amazon.com/blogs/machine-learning/page/5/",
            "https://aws.amazon.com/blogs/machine-learning/page/15/",
            "https://aws.amazon.com/blogs/machine-learning/page/35/",
            "https://aws.amazon.com/blogs/machine-learning/page/70/",
            "https://aws.amazon.com/blogs/machine-learning/page/120/",
        ],
        "url_allow_prefixes": ["/blogs/machine-learning/"],
        "use_github": False,
    },
    "blog_apple_ml": {
        "rss": ["https://machinelearning.apple.com/rss.xml"],
        "sitemaps": ["https://machinelearning.apple.com/sitemap.xml"],
        "html_pages": ["https://machinelearning.apple.com/research"],
        "url_allow_prefixes": ["/research/"],
        "use_github": False,
    },
    "blog_thinking_machines": {
        "rss": [],
        "sitemaps": ["https://thinkingmachines.ai/sitemap.xml"],
        "html_pages": ["https://thinkingmachines.ai/blog/"],
        "url_allow_prefixes": ["/blog/"],
        "use_github": True,
        "github_org": "thinking-machines-lab",
    },
    "blog_cursor": {
        "rss": [],
        "sitemaps": ["https://cursor.com/sitemap.xml"],
        "html_pages": ["https://cursor.com/blog"],
        "url_allow_prefixes": ["/blog/"],
        "use_github": False,
    },
    "blog_huggingface": {
        "rss": ["https://huggingface.co/blog/feed.xml"],
        "sitemaps": [],
        "html_pages": ["https://huggingface.co/blog"],
        "url_allow_prefixes": ["/blog/"],
        "use_github": False,
    },
    "blog_vercel": {
        "rss": ["https://vercel.com/atom"],
        "sitemaps": ["https://vercel.com/sitemap.xml"],
        "html_pages": ["https://vercel.com/blog"],
        "url_allow_prefixes": ["/blog/"],
        "use_github": False,
    },
    "blog_mistral": {
        "rss": [],
        "sitemaps": [],
        "html_pages": ["https://mistral.ai/news/"],
        "url_allow_prefixes": ["/news/"],
        "use_github": True,
        "github_org": "mistralai",
    },
    "blog_deepseek": {
        "rss": [],
        "sitemaps": ["https://api-docs.deepseek.com/sitemap.xml"],
        "html_pages": ["https://api-docs.deepseek.com/updates/"],
        "url_allow_prefixes": ["/news/", "/updates/"],
        "use_github": True,
        "github_org": "deepseek-ai",
    },
    "blog_qwen": {
        "rss": ["https://qwenlm.github.io/blog/index.xml"],
        "sitemaps": [],
        "html_pages": ["https://qwenlm.github.io/blog/", "https://qwen.ai/blog"],
        "url_allow_prefixes": ["/blog/"],
        "use_github": True,
        "github_org": "QwenLM",
    },
    "blog_bytedance_seed": {
        "rss": [],
        "sitemaps": ["https://seed.bytedance.com/sitemap.xml"],
        "html_pages": [],
        "url_allow_prefixes": ["/en/blog/", "/en/special/", "/en/tech/"],
        "use_github": True,
        "github_org": "ByteDance-Seed",
    },
    "blog_moonshot_kimi": {
        "rss": [],
        "sitemaps": ["https://www.kimi.com/sitemap.xml"],
        "html_pages": ["https://www.kimi.com/blog/", "https://www.kimi.com/en/blog/"],
        "url_allow_prefixes": ["/blog/", "/en/blog/"],
        "use_github": True,
        "github_org": "MoonshotAI",
    },
    "blog_zhipu": {
        "rss": [],
        "sitemaps": [],
        "html_pages": ["https://www.zhipuai.cn/zh"],
        "url_allow_prefixes": ["/zh/research/", "/zh/news/", "/en/research/"],
        "use_github": True,
        "github_org": "zai-org",
    },
    "blog_minimax": {
        "rss": [],
        "sitemaps": ["https://www.minimax.io/sitemap.xml"],
        "html_pages": ["https://www.minimax.io/news", "https://www.minimax.io/blog"],
        "url_allow_prefixes": ["/news/", "/blog/"],
        "use_github": True,
        "github_org": "MiniMax-AI",
    },
    "blog_tencent_hunyuan": {
        "rss": [],
        "sitemaps": [],
        "html_pages": [],
        "url_allow_prefixes": [],
        "use_github": True,
        "github_org": "Tencent-Hunyuan",
    },
    "blog_stepfun": {
        "rss": [],
        "sitemaps": [],
        "html_pages": [],
        "url_allow_prefixes": [],
        "use_github": True,
        "github_org": "stepfun-ai",
    },
    "blog_xiaomi_mimo": {
        "rss": [],
        "sitemaps": [],
        "html_pages": [],
        "url_allow_prefixes": [],
        "use_github": True,
        "github_org": "XiaomiMiMo",
    },
    "blog_baidu_ernie": {
        "rss": [],
        "sitemaps": [],
        "html_pages": ["https://ernie.baidu.com/blog/", "https://ernie.baidu.com/research/"],
        "url_allow_prefixes": ["/research/posts/", "/release/"],
        "use_github": True,
        "github_org": "PaddlePaddle",
        "github_repo_keyword_filter": ["ernie", "paddle", "fastdeploy", "paddlenlp", "paddleocr", "paddlemix", "paddleformers"],
    },
}


def http_get(url: str, timeout: int = 18) -> Tuple[int, str, str]:
    last_err: Optional[Exception] = None
    for fn in (fetch_via_curl, fetch_via_urllib):
        try:
            return fn(url, timeout=timeout)
        except Exception as exc:
            last_err = exc
    raise RuntimeError(f"HTTP fetch failed for {url}: {last_err}")


def parse_iso_date(raw: Optional[str]) -> Optional[str]:
    if not raw:
        return None
    s = str(raw).strip()
    m = re.search(r"\b(20[12]\d-\d{2}-\d{2})\b", s)
    if m:
        return m.group(1)
    # DeepSeek-style news250929 or news261113
    m_ds = re.search(r"news(2[3-6])(0[1-9]|1[0-2])([0-3]\d)", s)
    if m_ds:
        return f"20{m_ds.group(1)}-{m_ds.group(2)}-{m_ds.group(3)}"
    # URL /YYYY/MM/DD/ or [YYYY/MM/DD] or YYYY.MM.DD
    m_slash = re.search(r"\b(20[12]\d)[/.](0[1-9]|1[0-2])[/.]([0-3]\d)\b", s)
    if m_slash:
        return f"{m_slash.group(1)}-{m_slash.group(2)}-{m_slash.group(3)}"
    # RFC 2822
    try:
        dt = email.utils.parsedate_to_datetime(s)
        if dt is not None and 2015 <= dt.year <= 2027:
            return dt.strftime("%Y-%m-%d")
    except Exception:
        pass
    # Natural English date: "March 14, 2023" or "14 March 2023"
    m_en1 = re.search(
        r"\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
        r"Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(\d{1,2}),?\s+(20[12]\d)\b",
        s,
        re.IGNORECASE,
    )
    if m_en1:
        mo = MONTH_MAP.get(m_en1.group(1).lower())
        if mo:
            return f"{m_en1.group(3)}-{mo}-{int(m_en1.group(2)):02d}"
    m_en2 = re.search(
        r"\b(\d{1,2})\s+(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|"
        r"Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+(20[12]\d)\b",
        s,
        re.IGNORECASE,
    )
    if m_en2:
        mo = MONTH_MAP.get(m_en2.group(2).lower())
        if mo:
            return f"{m_en2.group(3)}-{mo}-{int(m_en2.group(1)):02d}"
    return None


def _strip_ns(tag: str) -> str:
    return tag.split("}", 1)[-1].lower() if "}" in tag else tag.lower()


def _canonicalize_url(url: str) -> str:
    u = url.strip().split("#", 1)[0]
    p = urllib.parse.urlparse(u)
    path = p.path or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")
    # Keep query only if meaningful (drop utm_* tracking params)
    qs = urllib.parse.parse_qsl(p.query, keep_blank_values=False)
    qs_clean = [(k, v) for k, v in qs if not k.lower().startswith("utm_")]
    query = urllib.parse.urlencode(qs_clean)
    return urllib.parse.urlunparse((p.scheme.lower(), p.netloc.lower(), path, "", query, ""))


def _url_allowed(url: str, allow_prefixes: Sequence[str], deny_exact: Set[str]) -> bool:
    low = url.lower()
    if any(ex in low for ex in EXCLUDED_URL_SUBSTRINGS):
        return False
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https"):
        return False
    if ASSET_EXT_RE.search(p.path):
        return False
    clean = _canonicalize_url(url)
    if clean in deny_exact:
        return False
    path = p.path.rstrip("/")
    if not path:
        return False
    if allow_prefixes:
        matched = False
        for pref in allow_prefixes:
            pref_clean = pref.rstrip("/")
            if path.lower().startswith(pref_clean.lower() + "/") and len(path) > len(pref_clean) + 2:
                matched = True
                break
        if not matched:
            return False
    return True


def discover_from_rss(
    feed_url: str,
    timeout: int = 18,
    keyword_filter: Optional[Sequence[str]] = None,
) -> List[Dict[str, Any]]:
    try:
        status, final_url, body = http_get(feed_url, timeout=timeout)
    except Exception:
        return []
    if not (200 <= status < 300) or not body.strip():
        return []
    head = body[:1000].lower()
    if any(m in head for m in WAF_MARKERS) and "<rss" not in head and "<feed" not in head:
        return []
    try:
        items = parse_rss_or_atom(body, base_url=final_url)
    except Exception:
        return []
    out: List[Dict[str, Any]] = []
    for it in items:
        if keyword_filter:
            hay = (str(it.get("title", "")) + " " + str(it.get("url", "")) + " " + str(it.get("feed_summary", ""))[:500]).lower()
            if not any(kw in hay for kw in keyword_filter):
                continue
        out.append({
            "url": it["url"],
            "title": it.get("title") or it["url"],
            "published_at": it.get("published_at") or parse_iso_date(it["url"]),
            "feed_summary": it.get("feed_summary") or "",
            "discovery_mode": it.get("discovery_mode", "rss"),
        })
    return out


def discover_from_sitemap(
    sitemap_url: str,
    allow_prefixes: Sequence[str],
    deny_exact: Set[str],
    timeout: int = 18,
    depth: int = 0,
    max_sub_sitemaps: int = 6,
) -> List[Dict[str, Any]]:
    if depth > 2:
        return []
    try:
        status, _, body = http_get(sitemap_url, timeout=timeout)
    except Exception:
        return []
    if not (200 <= status < 300) or not body.strip():
        return []
    head = body[:400].lower()
    if head.startswith(("<!doctype html", "<html")):
        return []

    try:
        root = ET.fromstring(body.encode("utf-8", errors="ignore"))
    except ET.ParseError:
        return []

    root_tag = _strip_ns(root.tag)
    results: List[Dict[str, Any]] = []

    if root_tag == "sitemapindex":
        sub_urls: List[str] = []
        for sm in root:
            if _strip_ns(sm.tag) != "sitemap":
                continue
            loc = ""
            for child in sm:
                if _strip_ns(child.tag) == "loc" and child.text:
                    loc = child.text.strip()
            if loc:
                sub_urls.append(loc)
        # Prioritize blog/post/news/en-us sitemaps
        prioritized = [u for u in sub_urls if any(k in u.lower() for k in ("post", "blog", "news", "en-us", "research", "index"))]
        chosen = (prioritized or sub_urls)[:max_sub_sitemaps]
        for sub in chosen:
            results.extend(
                discover_from_sitemap(
                    sub,
                    allow_prefixes=allow_prefixes,
                    deny_exact=deny_exact,
                    timeout=timeout,
                    depth=depth + 1,
                    max_sub_sitemaps=max_sub_sitemaps,
                )
            )
    elif root_tag == "urlset":
        for url_el in root:
            if _strip_ns(url_el.tag) != "url":
                continue
            loc = ""
            lastmod = None
            for child in url_el:
                ctag = _strip_ns(child.tag)
                if ctag == "loc" and child.text:
                    loc = child.text.strip()
                elif ctag == "lastmod" and child.text:
                    lastmod = parse_iso_date(child.text.strip())
            if not loc:
                continue
            if not _url_allowed(loc, allow_prefixes, deny_exact):
                continue
            url_date = parse_iso_date(loc)
            results.append({
                "url": loc,
                "title": "",
                "published_at": url_date,
                "sitemap_lastmod": lastmod,
                "discovery_mode": "sitemap",
            })
    return results


def discover_from_html_index(
    index_url: str,
    allow_prefixes: Sequence[str],
    deny_exact: Set[str],
    timeout: int = 18,
) -> List[Dict[str, Any]]:
    try:
        status, final_url, body = http_get(index_url, timeout=timeout)
    except Exception:
        return []
    if not (200 <= status < 300) or not body.strip():
        return []
    head = body[:2500].lower()
    if any(m in head for m in WAF_MARKERS) and len(body) < 12000:
        return []

    soup = BeautifulSoup(body, "html.parser")
    base_host = urllib.parse.urlparse(final_url).netloc.lower()
    out: List[Dict[str, Any]] = []
    seen: Set[str] = set()

    for a in soup.find_all("a", href=True):
        href = str(a.get("href") or "").strip()
        if not href:
            continue
        abs_url = urllib.parse.urljoin(final_url, href).split("#", 1)[0]
        if urllib.parse.urlparse(abs_url).netloc.lower() != base_host:
            continue
        if not _url_allowed(abs_url, allow_prefixes, deny_exact):
            continue
        canon = _canonicalize_url(abs_url)
        if canon in seen:
            continue
        seen.add(canon)

        link_text = re.sub(r"\s+", " ", a.get_text(" ", strip=True))
        if len(link_text) < 5:
            h = a.find(["h1", "h2", "h3", "h4"])
            if h:
                link_text = re.sub(r"\s+", " ", h.get_text(" ", strip=True))
        pub_date = parse_iso_date(abs_url)
        if not pub_date and a.parent:
            t_el = a.parent.find("time")
            if t_el and t_el.get("datetime"):
                pub_date = parse_iso_date(str(t_el["datetime"]))
            elif t_el:
                pub_date = parse_iso_date(t_el.get_text(" ", strip=True))

        out.append({
            "url": abs_url,
            "title": link_text[:180] if len(link_text) >= 5 else "",
            "published_at": pub_date,
            "discovery_mode": "html_index",
        })
    return out


def discover_from_github_org(
    org: str,
    max_pages: int = 3,
    repo_keyword_filter: Optional[Sequence[str]] = None,
    timeout: int = 18,
) -> List[Dict[str, Any]]:
    """
    Discover official repositories via public GitHub org HTML pages (avoids unauthenticated
    60/hr GitHub REST API 403 limits) and map each repo to its raw README.md + releases.atom.
    """
    repos: List[Tuple[str, Optional[str]]] = []
    seen_repos: Set[str] = set()
    prefix = f"/{org.lower()}/"

    for page in range(1, max_pages + 1):
        org_url = f"https://github.com/orgs/{org}/repositories?page={page}"
        try:
            status, _, body = http_get(org_url, timeout=timeout)
        except Exception:
            break
        if not (200 <= status < 300) or not body.strip():
            break
        soup = BeautifulSoup(body, "html.parser")
        found_on_page = 0
        for a in soup.find_all("a", href=True):
            href = str(a["href"]).strip()
            if not href.lower().startswith(prefix):
                continue
            parts = [p for p in href.split("/") if p]
            if len(parts) != 2:
                continue
            rname = parts[1]
            if rname.startswith(".") or rname.lower() in (
                "repositories", "people", "projects", "packages", "teams", "sponsoring", "followers"
            ):
                continue
            if rname in seen_repos:
                continue
            if repo_keyword_filter:
                rlow = rname.lower()
                if not any(kw in rlow for kw in repo_keyword_filter):
                    continue
            seen_repos.add(rname)
            # Try to find relative-time datetime in ancestor li
            pushed_at = None
            li = a.find_parent("li")
            if li:
                rt = li.find("relative-time")
                if rt and rt.get("datetime"):
                    pushed_at = parse_iso_date(str(rt["datetime"]))
            repos.append((rname, pushed_at))
            found_on_page += 1
        if found_on_page == 0:
            break

    entries: List[Dict[str, Any]] = []
    for rname, pushed_at in repos:
        entries.append({
            "url": f"https://raw.githubusercontent.com/{org}/{rname}/main/README.md",
            "fallback_url": f"https://raw.githubusercontent.com/{org}/{rname}/master/README.md",
            "github_html_url": f"https://github.com/{org}/{rname}",
            "title": f"{org}/{rname} Official README",
            "published_at": pushed_at,
            "source_type": "github_release",
            "discovery_mode": "github_raw_readme",
            "is_raw_markdown": True,
        })
    return entries


def stratified_select(entries: List[Dict[str, Any]], max_items: int) -> List[Dict[str, Any]]:
    """
    Deterministically select up to `max_items` entries spanning the historical timeline
    (preferring AI-era >= 2022-11-01 when abundant, keeping both newest and oldest posts,
    and mixing undated sitemap archives when dated RSS only covers a short recent window).
    """
    if len(entries) <= max_items:
        return entries

    def _stride(items: List[Dict[str, Any]], k: int) -> List[Dict[str, Any]]:
        if len(items) <= k:
            return list(items)
        n = len(items)
        out: List[Dict[str, Any]] = []
        seen_idx: Set[int] = set()
        for i in range(k):
            idx = round(i * (n - 1) / (k - 1)) if k > 1 else 0
            if idx not in seen_idx:
                seen_idx.add(idx)
                out.append(items[idx])
        return out

    dated = [e for e in entries if e.get("published_at")]
    undated = [e for e in entries if not e.get("published_at")]

    # Check if dated pool spans >= 180 days (deep RSS archive like OpenAI/HF/Qwen)
    dated_span_days = 0
    if len(dated) >= 2:
        d_sorted = sorted(str(e["published_at"])[:10] for e in dated)
        try:
            d0 = datetime.strptime(d_sorted[0], "%Y-%m-%d")
            d1 = datetime.strptime(d_sorted[-1], "%Y-%m-%d")
            dated_span_days = (d1 - d0).days
        except Exception:
            dated_span_days = 0

    if len(dated) >= max_items and dated_span_days >= 180:
        ai_era = [e for e in dated if str(e.get("published_at") or "") >= AI_ERA_FLOOR]
        pool = ai_era if len(ai_era) >= max_items else dated
        pool = sorted(pool, key=lambda e: (str(e.get("published_at") or ""), e["url"]), reverse=True)
        return _stride(pool, max_items)

    if dated and undated:
        # Mix half from dated (recent RSS/Atom) and half evenly strided across deeper sitemap/HTML archive
        n_dated = min(len(dated), max_items // 2)
        n_undated = max_items - n_dated
        dated_sorted = sorted(dated, key=lambda e: (str(e.get("published_at") or ""), e["url"]), reverse=True)
        return _stride(dated_sorted, n_dated) + _stride(undated, n_undated)

    # All dated (narrow span) or all undated: evenly stride across the entire discovered index
    pool = sorted(entries, key=lambda e: (str(e.get("published_at") or e.get("sitemap_lastmod") or ""), e["url"]), reverse=True)
    return _stride(pool, max_items)


def build_census_source_id(blog_id: str, entry: Dict[str, Any]) -> str:
    org_short = blog_id.replace("blog_", "")
    pub = entry.get("published_at") or entry.get("sitemap_lastmod") or "undated"
    pub_slug = pub.replace("-", "_")[:10]
    url = entry["url"]
    path = urllib.parse.urlparse(url).path.rstrip("/")
    parts = [p for p in path.split("/") if p]
    if parts and parts[-1].lower() in ("readme.md", "index.html"):
        tail = "_".join(parts[-3:-1]) if len(parts) >= 3 else (entry.get("title") or "repo")
    else:
        tail = parts[-1] if parts else (entry.get("title") or "post")
    url_hash = hashlib.sha256(url.encode("utf-8")).hexdigest()[:8]
    return f"cen_{org_short}_{pub_slug}_{slugify(tail, 26)}_{url_hash}"


def _fallback_extract_paragraphs(raw_html: str) -> str:
    """Clean fallback text extraction when main/article class names trip aggressive noise filters."""
    soup = BeautifulSoup(raw_html, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "nav", "footer", "header", "form"]):
        tag.decompose()
    root = soup.find("article") or soup.find("main") or soup.body or soup
    blocks: List[str] = []
    for el in root.find_all(["h1", "h2", "h3", "h4", "p", "li", "blockquote"]):
        txt = re.sub(r"\s+", " ", el.get_text(" ", strip=True))
        if len(txt) < 25:
            continue
        if el.name in ("h1", "h2", "h3", "h4"):
            blocks.append(f"{'#' * int(el.name[1])} {txt}")
        elif el.name == "li":
            blocks.append(f"- {txt}")
        else:
            blocks.append(txt)
    # Deduplicate consecutive identical blocks
    deduped: List[str] = []
    for b in blocks:
        if not deduped or deduped[-1] != b:
            deduped.append(b)
    return "\n\n".join(deduped).strip()


def fetch_and_archive_entry(
    blog: Dict[str, Any],
    entry: Dict[str, Any],
    lab_raw_dir: Path,
    existing_by_url: Dict[str, Dict[str, Any]],
    repo_root: Path,
    timeout: int = 18,
    force: bool = False,
) -> Optional[Dict[str, Any]]:
    url = entry["url"]
    canon = _canonicalize_url(url)
    fallback_canon = _canonicalize_url(str(entry["fallback_url"])) if entry.get("fallback_url") else None

    # Incremental SHA-256 reuse if already archived on disk (checks both primary and master fallback URL)
    cached_key = canon if canon in existing_by_url else (fallback_canon if fallback_canon and fallback_canon in existing_by_url else None)
    if not force and cached_key is not None:
        rec = existing_by_url[cached_key]
        raw_p = repo_root / str(rec.get("raw_text_path") or "")
        if raw_p.exists() and raw_p.is_file():
            raw_text = raw_p.read_text(encoding="utf-8", errors="replace")
            if compute_sha256_bytes(raw_p.read_bytes()) == rec.get("content_hash"):
                s1 = deterministic_prefilter(raw_text, source_meta=rec)
                rec = dict(rec)
                rec["stage1_decision"] = s1["decision"]
                rec["stage1_signal_score"] = s1["signal_score"]
                rec["stage1_reason_code"] = s1.get("reason_code")
                return rec

    is_raw_md = bool(entry.get("is_raw_markdown")) or url.lower().endswith(".md")
    actual_url = url
    try:
        status, final_url, raw_body = http_get(url, timeout=timeout)
    except Exception:
        status, final_url, raw_body = 0, url, ""

    # Try master branch fallback for raw GitHub READMEs
    if not (200 <= status < 300) and entry.get("fallback_url"):
        try:
            status, final_url, raw_body = http_get(str(entry["fallback_url"]), timeout=timeout)
            if 200 <= status < 300:
                actual_url = str(entry["fallback_url"])
        except Exception:
            pass

    if not (200 <= status < 300) or not raw_body.strip():
        # Fallback to embedded RSS summary if substantive
        if entry.get("feed_summary"):
            feed_md, _, _ = html_to_markdown(str(entry["feed_summary"]))
            if is_blocked_or_empty(feed_md, min_chars=240) is None:
                md_body = feed_md
                detected_title = entry.get("title")
                detected_date = entry.get("published_at")
            else:
                return None
        else:
            return None
    else:
        if is_raw_md:
            md_body = raw_body.replace("\r\n", "\n").strip()
            detected_title = entry.get("title")
            detected_date = entry.get("published_at")
            # Extract markdown H1 title if available
            m_h1 = re.search(r"^#\s+(.+)$", md_body, re.MULTILINE)
            if m_h1:
                detected_title = re.sub(r"<[^>]+>", "", m_h1.group(1)).strip()[:180] or detected_title
        else:
            md_body, detected_title, detected_date = html_to_markdown(raw_body)
            if is_blocked_or_empty(md_body, min_chars=240) is not None and entry.get("feed_summary"):
                feed_md, _, _ = html_to_markdown(str(entry["feed_summary"]))
                if is_blocked_or_empty(feed_md, min_chars=240) is None:
                    md_body = feed_md
            if is_blocked_or_empty(md_body, min_chars=240) is not None and len(raw_body) > 5000:
                head_low = raw_body[:3000].lower()
                if not any(m in head_low for m in WAF_MARKERS):
                    fb_md = _fallback_extract_paragraphs(raw_body)
                    if is_blocked_or_empty(fb_md, min_chars=240) is None:
                        md_body = fb_md

    if is_blocked_or_empty(md_body, min_chars=200) is not None:
        return None

    # Best-effort published date resolution
    published_at = (
        entry.get("published_at")
        or detected_date
        or parse_iso_date(actual_url)
        or parse_iso_date(md_body[:3500])
        or entry.get("sitemap_lastmod")
    )
    if published_at and published_at > DEFAULT_AS_OF_DATE:
        # Clamp accidental future/clock-skew dates cleanly
        published_at = DEFAULT_AS_OF_DATE

    title = (entry.get("title") or detected_title or actual_url).strip()[:300]
    if not title:
        title = actual_url

    source_id = build_census_source_id(blog["id"], {**entry, "url": actual_url, "published_at": published_at})
    fetched_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    fetched_via = f"census_blogs.py/{entry.get('discovery_mode', 'http')}"
    language = detect_language(md_body, str(blog.get("region") or "US"))
    platform = urllib.parse.urlparse(actual_url).netloc.replace("www.", "")
    source_type = entry.get("source_type") or ("github_release" if "github" in platform else "official_blog")

    header_lines = [
        f"# {title}",
        "",
        f"- Source ID: `{source_id}`",
        f"- Entity ID: `{blog['org_entity_id']}`",
        f"- Blog ID: `{blog['id']}`",
        f"- Original URL: {actual_url}",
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
    body_hash = compute_sha256_bytes(md_body.encode("utf-8"))

    lab_raw_dir.mkdir(parents=True, exist_ok=True)
    raw_file = lab_raw_dir / f"{source_id}.md"
    raw_file.write_bytes(raw_bytes)

    try:
        rel_path = raw_file.resolve().relative_to(repo_root.resolve()).as_posix()
    except ValueError:
        rel_path = raw_file.as_posix()

    record: Dict[str, Any] = {
        "id": source_id,
        "entity_id": blog["org_entity_id"],
        "blog_id": blog["id"],
        "source_type": source_type,
        "platform": platform,
        "language": language,
        "title": title,
        "published_at": published_at,
        "original_url": actual_url,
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
    }

    s1 = deterministic_prefilter(full_md, source_meta=record)
    record["stage1_decision"] = s1["decision"]
    record["stage1_signal_score"] = s1["signal_score"]
    record["stage1_reason_code"] = s1.get("reason_code")
    return record


def census_one_lab(
    blog: Dict[str, Any],
    raw_root: Path,
    existing_by_url: Dict[str, Dict[str, Any]],
    max_per_blog: int,
    timeout: int,
    dry_run: bool,
    force: bool,
) -> Tuple[Dict[str, Any], List[Dict[str, Any]]]:
    bid = blog["id"]
    profile = LAB_PROFILES.get(bid, {})
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Strictly respect WAF / Cloudflare boundaries — zero bypasses!
    if profile.get("browser_or_wayback_required") or blog.get("acquisition_mode") == "ego_lite_browser":
        lab_summary = {
            "blog_id": bid,
            "org_entity_id": blog["org_entity_id"],
            "name_en": blog["name_en"],
            "name_zh": blog["name_zh"],
            "region": blog["region"],
            "priority_tier": blog["priority_tier"],
            "blog_url": blog["blog_url"],
            "acquisition_mode": blog["acquisition_mode"],
            "discovery_sources": [],
            "status": "browser_or_wayback_required",
            "urls_discovered": 0,
            "docs_archived": 0,
            "signal_docs": 0,
            "noise_docs": 0,
            "earliest_date": None,
            "latest_date": None,
            "last_crawled_at": now_iso,
            "notes": "Primary blog domain is Cloudflare/WAF-gated; logged honestly as browser_or_wayback_required with zero anti-bot bypass attempted.",
        }
        return lab_summary, []

    allow_prefixes = profile.get("url_allow_prefixes") or []
    deny_exact = {_canonicalize_url(u) for u in (profile.get("url_deny_exact") or set())}
    deny_exact.add(_canonicalize_url(blog["blog_url"]))

    discovered_map: Dict[str, Dict[str, Any]] = {}
    used_sources: List[str] = []

    def _add_entries(items: List[Dict[str, Any]], label: str) -> None:
        added = 0
        for item in items:
            canon = _canonicalize_url(item["url"])
            if canon not in discovered_map:
                discovered_map[canon] = item
                added += 1
            else:
                # Merge date/title metadata if missing in earlier record
                prev = discovered_map[canon]
                if not prev.get("published_at") and item.get("published_at"):
                    prev["published_at"] = item["published_at"]
                if not prev.get("title") and item.get("title"):
                    prev["title"] = item["title"]
                if not prev.get("feed_summary") and item.get("feed_summary"):
                    prev["feed_summary"] = item["feed_summary"]
        if added > 0 and label not in used_sources:
            used_sources.append(label)

    # 1. Native RSS/Atom feeds
    rss_urls = list(profile.get("rss") or [])
    if not rss_urls and blog.get("rss_or_feed_url"):
        rss_urls.append(str(blog["rss_or_feed_url"]))
    kw_filter = profile.get("ai_keyword_filter_on_rss")
    for rurl in rss_urls:
        _add_entries(discover_from_rss(rurl, timeout=timeout, keyword_filter=kw_filter), "rss")

    # 2. Public XML sitemaps
    for sm_url in profile.get("sitemaps") or []:
        _add_entries(
            discover_from_sitemap(sm_url, allow_prefixes=allow_prefixes, deny_exact=deny_exact, timeout=timeout),
            "sitemap",
        )

    # 3. Paginated HTML indexes
    html_pages = list(profile.get("html_pages") or [])
    if not html_pages and not rss_urls and not profile.get("sitemaps") and not profile.get("use_github"):
        html_pages.append(blog["blog_url"])
    for hurl in html_pages:
        _add_entries(
            discover_from_html_index(hurl, allow_prefixes=allow_prefixes, deny_exact=deny_exact, timeout=timeout),
            "html_index",
        )

    # 4. Official GitHub org repos (HTML repo list + raw README)
    if profile.get("use_github"):
        gh_org = profile.get("github_org")
        if not gh_org and blog.get("github_or_alt_url"):
            gh_org = urllib.parse.urlparse(str(blog["github_or_alt_url"])).path.strip("/").split("/")[0]
        if gh_org:
            _add_entries(
                discover_from_github_org(
                    gh_org,
                    max_pages=3,
                    repo_keyword_filter=profile.get("github_repo_keyword_filter"),
                    timeout=timeout,
                ),
                "github_repos",
            )

    all_discovered = list(discovered_map.values())
    urls_discovered = len(all_discovered)

    if dry_run:
        dates = sorted(
            d for d in (e.get("published_at") or e.get("sitemap_lastmod") for e in all_discovered) if d
        )
        lab_summary = {
            "blog_id": bid,
            "org_entity_id": blog["org_entity_id"],
            "name_en": blog["name_en"],
            "name_zh": blog["name_zh"],
            "region": blog["region"],
            "priority_tier": blog["priority_tier"],
            "blog_url": blog["blog_url"],
            "acquisition_mode": blog["acquisition_mode"],
            "discovery_sources": used_sources,
            "status": "dry_run" if urls_discovered > 0 else "empty",
            "urls_discovered": urls_discovered,
            "docs_archived": 0,
            "signal_docs": 0,
            "noise_docs": 0,
            "earliest_date": dates[0] if dates else None,
            "latest_date": dates[-1] if dates else None,
            "last_crawled_at": now_iso,
            "notes": None,
        }
        return lab_summary, []

    # Select primary stratified sample (exact max_per_blog spanning newest -> oldest)
    # plus a small overflow buffer only fetched if any primary items fail quality checks.
    primary = stratified_select(all_discovered, max_items=min(len(all_discovered), max_per_blog))
    primary_urls = {_canonicalize_url(e["url"]) for e in primary}
    overflow = [e for e in all_discovered if _canonicalize_url(e["url"]) not in primary_urls][:8]
    lab_raw_dir = raw_root / bid.replace("blog_", "")

    archived_records: List[Dict[str, Any]] = []
    seen_body_hashes: Set[str] = set()

    def _run_batch(batch: List[Dict[str, Any]]) -> None:
        with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
            futs = [
                pool.submit(
                    fetch_and_archive_entry,
                    blog,
                    entry,
                    lab_raw_dir,
                    existing_by_url,
                    REPO_ROOT,
                    timeout,
                    force,
                )
                for entry in batch
            ]
            for fut in futs:
                if len(archived_records) >= max_per_blog:
                    break
                try:
                    rec = fut.result()
                except Exception:
                    rec = None
                if rec is None:
                    continue
                bhash = rec.get("body_content_hash")
                if bhash and bhash in seen_body_hashes:
                    continue
                if bhash:
                    seen_body_hashes.add(bhash)
                archived_records.append(rec)

    _run_batch(primary)
    if len(archived_records) < max_per_blog and overflow:
        needed = max_per_blog - len(archived_records)
        _run_batch(overflow[:needed])

    signal_docs = sum(1 for r in archived_records if r.get("stage1_decision") == "kept")
    noise_docs = sum(1 for r in archived_records if r.get("stage1_decision") != "kept")
    valid_dates = sorted(
        str(r["published_at"])[:10]
        for r in archived_records
        if r.get("published_at") and re.match(r"^20[12]\d-\d{2}-\d{2}", str(r["published_at"]))
    )

    lab_summary = {
        "blog_id": bid,
        "org_entity_id": blog["org_entity_id"],
        "name_en": blog["name_en"],
        "name_zh": blog["name_zh"],
        "region": blog["region"],
        "priority_tier": blog["priority_tier"],
        "blog_url": blog["blog_url"],
        "acquisition_mode": blog["acquisition_mode"],
        "discovery_sources": used_sources,
        "status": "ok" if len(archived_records) > 0 else "blocked_or_empty",
        "urls_discovered": urls_discovered,
        "docs_archived": len(archived_records),
        "signal_docs": signal_docs,
        "noise_docs": noise_docs,
        "earliest_date": valid_dates[0] if valid_dates else None,
        "latest_date": valid_dates[-1] if valid_dates else None,
        "last_crawled_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "notes": None if archived_records else "No substantive documents passed quality/WAF gates.",
    }
    return lab_summary, archived_records


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Exhaustive historical census across all 25 official US/Global/China AI blogs."
    )
    parser.add_argument("--catalog", default="data/official_blogs.json", help="Path to official_blogs.json")
    parser.add_argument("--raw-dir", default="archive/raw/blogs_census", help="Private raw archive directory")
    parser.add_argument("--report", default="archive/blog_census_report.json", help="Output census report JSON")
    parser.add_argument("--max-per-blog", type=int, default=40, help="Max archived posts per lab (default: 40)")
    parser.add_argument("--workers", type=int, default=6, help="Concurrent labs to crawl in parallel (default: 6)")
    parser.add_argument("--timeout", type=int, default=18, help="HTTP timeout in seconds (default: 18)")
    parser.add_argument("--blog-ids", nargs="+", help="Optional subset of blog IDs to crawl")
    parser.add_argument("--dry-run", action="store_true", help="Discover and count URLs only without archiving")
    parser.add_argument("--force", action="store_true", help="Re-fetch even if URL already archived on disk")
    args = parser.parse_args()

    catalog_path = REPO_ROOT / args.catalog
    raw_root = REPO_ROOT / args.raw_dir
    report_path = REPO_ROOT / args.report
    registry_path = raw_root / "census_sources.json"

    catalog: List[Dict[str, Any]] = json.loads(catalog_path.read_text(encoding="utf-8"))
    if args.blog_ids:
        wanted = set(args.blog_ids)
        selected_blogs = [b for b in catalog if b["id"] in wanted]
    else:
        selected_blogs = catalog

    # Load existing registry for SHA-256 dedup & incremental re-runs
    existing_by_url: Dict[str, Dict[str, Any]] = {}
    if registry_path.exists():
        try:
            old_recs = json.loads(registry_path.read_text(encoding="utf-8"))
            if isinstance(old_recs, list):
                for r in old_recs:
                    if isinstance(r, dict) and r.get("original_url"):
                        existing_by_url[_canonicalize_url(str(r["original_url"]))] = r
        except Exception:
            pass

    lab_results_by_id: Dict[str, Dict[str, Any]] = {}
    all_records: List[Dict[str, Any]] = []

    print(f"[census_blogs] Starting census across {len(selected_blogs)} official AI blogs (max_per_blog={args.max_per_blog}, dry_run={args.dry_run})...")
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        futs = {
            pool.submit(
                census_one_lab,
                blog,
                raw_root,
                existing_by_url,
                args.max_per_blog,
                args.timeout,
                args.dry_run,
                args.force,
            ): blog
            for blog in selected_blogs
        }
        for fut in concurrent.futures.as_completed(futs):
            blog = futs[fut]
            try:
                summary, recs = fut.result()
            except Exception as exc:
                summary = {
                    "blog_id": blog["id"],
                    "org_entity_id": blog["org_entity_id"],
                    "name_en": blog["name_en"],
                    "name_zh": blog["name_zh"],
                    "region": blog["region"],
                    "priority_tier": blog["priority_tier"],
                    "blog_url": blog["blog_url"],
                    "acquisition_mode": blog["acquisition_mode"],
                    "discovery_sources": [],
                    "status": "error",
                    "urls_discovered": 0,
                    "docs_archived": 0,
                    "signal_docs": 0,
                    "noise_docs": 0,
                    "earliest_date": None,
                    "latest_date": None,
                    "last_crawled_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                    "notes": str(exc),
                }
                recs = []
            lab_results_by_id[blog["id"]] = summary
            all_records.extend(recs)
            print(
                f"  [{summary['status']:27s}] {summary['blog_id']:24s} | "
                f"indexed={summary['urls_discovered']:4d} | archived={summary['docs_archived']:3d} | "
                f"signal={summary['signal_docs']:3d} | noise={summary['noise_docs']:3d} | "
                f"span={summary['earliest_date'] or '?'}..{summary['latest_date'] or '?'}"
            )

    # Preserve canonical catalog order
    ordered_labs = [lab_results_by_id[b["id"]] for b in selected_blogs if b["id"] in lab_results_by_id]

    labs_crawled_ok = sum(1 for x in ordered_labs if x["status"] == "ok")
    labs_browser_req = sum(1 for x in ordered_labs if x["status"] == "browser_or_wayback_required")
    total_urls_indexed = sum(int(x["urls_discovered"]) for x in ordered_labs)
    total_docs_archived = sum(int(x["docs_archived"]) for x in ordered_labs)
    total_signal_docs = sum(int(x["signal_docs"]) for x in ordered_labs)
    total_noise_docs = sum(int(x["noise_docs"]) for x in ordered_labs)

    report: Dict[str, Any] = {
        "generated_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "as_of_date": DEFAULT_AS_OF_DATE,
        "crawler": "census_blogs.py",
        "max_per_blog": args.max_per_blog,
        "total_labs": len(ordered_labs),
        "labs_crawled_ok": labs_crawled_ok,
        "labs_browser_or_wayback_required": labs_browser_req,
        "total_urls_indexed": total_urls_indexed,
        "total_docs_archived": total_docs_archived,
        "total_signal_docs": total_signal_docs,
        "total_noise_docs": total_noise_docs,
        "labs": ordered_labs,
    }

    if not args.dry_run:
        raw_root.mkdir(parents=True, exist_ok=True)
        # Keep only records produced or retained in registry
        merged_registry: Dict[str, Dict[str, Any]] = dict(existing_by_url)
        for rec in all_records:
            merged_registry[_canonicalize_url(rec["original_url"])] = rec
        registry_list = sorted(merged_registry.values(), key=lambda r: (r.get("blog_id", ""), r.get("published_at") or "", r.get("id", "")))
        registry_path.write_text(json.dumps(registry_list, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

        report_path.parent.mkdir(parents=True, exist_ok=True)
        report_path.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(f"\n[census_blogs] Saved report -> {report_path}")
        print(f"[census_blogs] Saved private registry ({len(registry_list)} records) -> {registry_path}")

    print(
        f"\n[census_blogs] TOTALS: labs_ok={labs_crawled_ok}/{len(ordered_labs)} "
        f"(browser_or_wayback={labs_browser_req}) | urls_indexed={total_urls_indexed:,} | "
        f"docs_archived={total_docs_archived:,} | signal={total_signal_docs:,} | noise={total_noise_docs:,}"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
