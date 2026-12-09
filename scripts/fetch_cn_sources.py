#!/usr/bin/env python3
"""
fetch_cn_sources.py - Real Chinese AI source acquisition script for AI Claims Radar.

Fetches real Chinese tech media articles, official lab blogs (Qwen, DeepSeek API Docs),
and GitHub official release READMEs; extracts clean Markdown text; computes SHA-256
content hashes; saves full private raw text into poc/cn/raw/*.md; and writes canonical
metadata to poc/cn/raw_sources.json.

Handles Chinese web realities cleanly:
  - Raw GitHub Markdown passthrough (DeepSeek GitHub repos)
  - Static Hugo / Docusaurus official blogs (qwenlm.github.io, api-docs.deepseek.com)
  - Chinese news & tech media DOM selectors (hub.baai.ac.cn, news.qq.com,
    finance.sina.com.cn, www.guancha.cn, m.jiemian.com, www.pingwest.com,
    www.163.com, www.stcn.com, tech.ifeng.com)
  - Honest detection of anti-bot / WAF walls (e.g., 36Kr Volcengine JS check) and
    client-side JS SPAs (e.g., qwen.ai, seed.bytedance.com, wap.eastmoney.com)
    without attempting to bypass access controls or CAPTCHAs.

Usage:
  python3 scripts/fetch_cn_sources.py
  python3 scripts/fetch_cn_sources.py --out-dir poc/cn
"""

import argparse
import datetime as dt
import hashlib
import json
import re
import ssl
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

try:
    from bs4 import BeautifulSoup, NavigableString, Tag
except ImportError:
    BeautifulSoup = None  # type: ignore

USER_AGENT = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36"
)

# Curated China PoC manifest: 2 Official China AI Sources (DeepSeek, Qwen)
# + 2 High-Topic China Figures (Liang Wenfeng, Zhu Xiaohu)
DEFAULT_MANIFEST: List[Dict[str, Any]] = [
    # --- Official China AI Source 1: DeepSeek ---
    {
        "id": "src_deepseek_2024_12_v3_readme",
        "entity_id": "ent_deepseek",
        "source_type": "github_release",
        "platform": "github.com/deepseek-ai",
        "language": "en",
        "title": "DeepSeek-V3 Official Release README",
        "published_at": "2024-12-26",
        "original_url": "https://raw.githubusercontent.com/deepseek-ai/DeepSeek-V3/main/README.md",
        "archive_url": None,
        "notes": "Official DeepSeek-V3 repository README announcing 671B MoE architecture, 2.788M H800 GPU hours (~$5.576M) training cost, and MIT code / DeepSeek model license.",
    },
    {
        "id": "src_deepseek_2025_01_r1_readme",
        "entity_id": "ent_deepseek",
        "source_type": "github_release",
        "platform": "github.com/deepseek-ai",
        "language": "en",
        "title": "DeepSeek-R1 Official Release README",
        "published_at": "2025-01-20",
        "original_url": "https://raw.githubusercontent.com/deepseek-ai/DeepSeek-R1/main/README.md",
        "archive_url": None,
        "notes": "Official DeepSeek-R1 repository README announcing RL-trained reasoning models rivaling OpenAI-o1 and MIT open-source distillation weights.",
    },
    {
        "id": "src_deepseek_2025_02_open_infra",
        "entity_id": "ent_deepseek",
        "source_type": "github_release",
        "platform": "github.com/deepseek-ai",
        "language": "en",
        "title": "DeepSeek Open Source Week — Open Infra Index & Inference Cost-Profit Overview",
        "published_at": "2025-03-01",
        "original_url": "https://raw.githubusercontent.com/deepseek-ai/open-infra-index/main/README.md",
        "archive_url": None,
        "notes": "Official DeepSeek Open Source Week summary disclosing open-source infra repos and inference economics.",
    },
    {
        "id": "src_deepseek_2026_04_v4_preview",
        "entity_id": "ent_deepseek",
        "source_type": "official_blog",
        "platform": "api-docs.deepseek.com",
        "language": "en",
        "title": "DeepSeek-V4 Preview Release",
        "published_at": "2026-04-24",
        "original_url": "https://api-docs.deepseek.com/news/news260424/",
        "archive_url": None,
        "notes": "Official DeepSeek API docs release note for DeepSeek-V4 Preview with 1M context window.",
    },
    # --- Official China AI Source 2: Qwen (Alibaba) ---
    {
        "id": "src_qwen_2024_09_qwen25_blog",
        "entity_id": "ent_qwen",
        "source_type": "official_blog",
        "platform": "qwenlm.github.io",
        "language": "en",
        "title": "Qwen2.5: A Party of Foundation Models!",
        "published_at": "2024-09-19",
        "original_url": "https://qwenlm.github.io/blog/qwen2.5/",
        "archive_url": None,
        "notes": "Official Qwen team blog post announcing Qwen2.5 open-weight family (0.5B–72B), 18T pretraining tokens, and Qwen2.5-Coder/Math.",
    },
    {
        "id": "src_qwen_2025_03_qwq32b_blog",
        "entity_id": "ent_qwen",
        "source_type": "official_blog",
        "platform": "qwenlm.github.io",
        "language": "en",
        "title": "QwQ-32B: Embracing the Power of Reinforcement Learning",
        "published_at": "2025-03-06",
        "original_url": "https://qwenlm.github.io/blog/qwq-32b/",
        "archive_url": None,
        "notes": "Official Qwen blog arguing scaling RL on a 32B model matches 671B DeepSeek-R1 and setting roadmap toward RL + agents + next-gen Qwen foundation models.",
    },
    {
        "id": "src_qwen_2025_04_qwen3_blog",
        "entity_id": "ent_qwen",
        "source_type": "official_blog",
        "platform": "qwenlm.github.io",
        "language": "en",
        "title": "Qwen3: Think Deeper, Act Faster",
        "published_at": "2025-04-29",
        "original_url": "https://qwenlm.github.io/blog/qwen3/",
        "archive_url": None,
        "notes": "Official Qwen3 announcement detailing hybrid thinking/non-thinking architecture, Apache 2.0 release, and agentic roadmap.",
    },
    # --- High-Topic China Individual 1: Liang Wenfeng (梁文锋) ---
    {
        "id": "src_liang_2023_05_waves_qq",
        "entity_id": "ent_liang_wenfeng",
        "source_type": "interview_transcript",
        "platform": "news.qq.com (reprint of 暗涌Waves)",
        "language": "zh-CN",
        "title": "疯狂的幻方：一家隐形AI巨头的大模型之路",
        "published_at": "2023-05-24",
        "original_url": "https://news.qq.com/rain/a/20230524A04F3300/",
        "archive_url": None,
        "notes": "Verbatim Tencent News syndication of 暗涌Waves' May 2023 debut interview with High-Flyer / DeepSeek founder Liang Wenfeng.",
    },
    {
        "id": "src_liang_2024_07_waves_baai",
        "entity_id": "ent_liang_wenfeng",
        "source_type": "interview_transcript",
        "platform": "hub.baai.ac.cn (reprint of 暗涌Waves)",
        "language": "zh-CN",
        "title": "DeepSeek创始人专访：中国的AI不可能永远跟随，需要有人站到技术的前沿",
        "published_at": "2024-07-19",
        "original_url": "https://hub.baai.ac.cn/view/42544",
        "archive_url": "https://finance.sina.com.cn/roll/2025-01-28/doc-inehnsqc8487353.shtml",
        "notes": "Full verbatim BAAI Hub (智源社区) reprint of 暗涌Waves' July 2024 interview with Liang Wenfeng after DeepSeek-V2 (direct 36Kr URL blocked by Volcengine JS wall).",
    },
    # --- High-Topic China Individual 2: Zhu Xiaohu (朱啸虎) ---
    {
        "id": "src_zhu_2024_06_no_standalone_llm_sina",
        "entity_id": "ent_zhu_xiaohu",
        "source_type": "interview_transcript",
        "platform": "finance.sina.com.cn (reprint of 网易科技《态度AGI》)",
        "language": "zh-CN",
        "title": "对话朱啸虎：5年后将没有独立的大模型公司存在，因为没有商业模式",
        "published_at": "2024-06-27",
        "original_url": "https://finance.sina.com.cn/roll/2024-06-27/doc-incacvam9989298.shtml",
        "archive_url": None,
        "notes": "Full Sina Finance syndication of NetEase Tech 《态度AGI》 June 2024 interview with GSR Ventures Managing Partner Zhu Xiaohu.",
    },
    {
        "id": "src_zhu_2025_03_humanoid_exit_guancha",
        "entity_id": "ent_zhu_xiaohu",
        "source_type": "media_article",
        "platform": "guancha.cn",
        "language": "zh-CN",
        "title": "朱啸虎看衰机器人惹众怒：只投400万，过河就拆桥？",
        "published_at": "2025-03-31",
        "original_url": "https://www.guancha.cn/economy/2025_03_31_770410.shtml",
        "archive_url": "https://www.stcn.com/article/detail/1625712.html",
        "notes": "Guancha.cn report quoting Zhu Xiaohu's March 2025 interview on exiting early humanoid robotics startups verbatim, alongside industry responses.",
    },
    {
        "id": "src_zhu_2025_03_jiemian_interview",
        "entity_id": "ent_zhu_xiaohu",
        "source_type": "interview_transcript",
        "platform": "m.jiemian.com",
        "language": "zh-CN",
        "title": "对话朱啸虎：LP感谢我们没在基础模型公司上浪费一分钱",
        "published_at": "2025-03-27",
        "original_url": "https://m.jiemian.com/article/12478160.html",
        "archive_url": None,
        "notes": "Jiemian News exclusive March 2025 Q&A with Zhu Xiaohu covering DeepSeek's open-source impact, AI application wrapper moats, and foundation model investment discipline.",
    },
    {
        "id": "src_zhu_2025_09_pingwest_dialogue",
        "entity_id": "ent_zhu_xiaohu",
        "source_type": "interview_transcript",
        "platform": "pingwest.com",
        "language": "zh-CN",
        "title": "对话朱啸虎：AI创业者要堂堂正正做一家中国公司，“装”是没用的",
        "published_at": "2025-09-22",
        "original_url": "https://www.pingwest.com/a/307812",
        "archive_url": None,
        "notes": "Full PingWest transcript of Luo Yihang's live stage dialogue with Zhu Xiaohu at the AI Creator Carnival (Sept 2025) covering DeepSeek, Manus, AI wrappers, and robotics.",
    },
    {
        "id": "src_zhu_2026_163_last_year_llm",
        "entity_id": "ent_zhu_xiaohu",
        "source_type": "media_article",
        "platform": "163.com",
        "language": "zh-CN",
        "title": "朱啸虎：今年，可能是基础大模型的最后一年",
        "published_at": "2026-09-01",
        "original_url": "https://www.163.com/dy/article/L77J4H7105118PFV.html",
        "archive_url": None,
        "notes": "2026 NetEase compilation of Zhu Xiaohu's updated AI thesis on foundation model IPOs, AI applications, and humanoid robotics.",
    },
]


def fetch_raw_bytes(url: str, timeout: int = 20) -> Tuple[bytes, str, str]:
    ctx = ssl.create_default_context()
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
        data = resp.read()
        final_url = resp.geturl()
        ctype = resp.headers.get("Content-Type", "")
        return data, final_url, ctype


def decode_html(raw: bytes, content_type: str) -> str:
    m = re.search(r"charset=([^\s;]+)", content_type, re.I)
    encodings = []
    if m:
        encodings.append(m.group(1).strip("\"'"))
    encodings.extend(["utf-8", "gb18030", "gbk"])
    for enc in encodings:
        try:
            return raw.decode(enc)
        except Exception:
            continue
    return raw.decode("utf-8", errors="replace")


def select_content_root(soup: Any, url: str) -> Any:
    host = urlparse(url).netloc.lower()

    # Site-specific high-precision selectors for Chinese media & official blogs
    site_selectors: List[Tuple[str, List[str]]] = [
        ("qwenlm.github.io", ["article.post-single", "article", ".post-content", "main"]),
        ("api-docs.deepseek.com", ["article", "main", ".theme-doc-markdown"]),
        ("hub.baai.ac.cn", [".article-content", ".view-content", "article", ".content", "main"]),
        ("news.qq.com", [".content-article", "#ArticleContent", "article", ".LEFT", "main"]),
        ("finance.sina.com.cn", ["#artibody", ".article", "article"]),
        ("www.guancha.cn", [".content.all-txt", ".all-txt", ".article-txt", "article"]),
        ("m.jiemian.com", [".article-content", ".article-main", "article", ".content"]),
        ("www.pingwest.com", [".article-content", ".article-detail", "article", "main"]),
        ("www.163.com", [".post_body", "#content .post_text", "article"]),
        ("www.stcn.com", [".detail-content", ".txt_con", "article"]),
    ]

    for domain_key, selectors in site_selectors:
        if domain_key in host:
            for sel in selectors:
                node = soup.select_one(sel)
                if node and len(node.get_text(strip=True)) >= 300:
                    return node

    # Generic fallback chain
    for sel in ["article", "main", "#artibody", ".article-content", ".post_body", ".content"]:
        node = soup.select_one(sel)
        if node and len(node.get_text(strip=True)) >= 300:
            return node

    return soup.body or soup


def node_to_markdown(root: Any) -> str:
    # Strip noise elements
    for bad in root.select(
        "script, style, noscript, iframe, svg, nav, footer, header, form, button, "
        ".share, .comment, .comments, .recommend, .related, .ad, .advertisement, "
        ".sidebar, .breadcrumb, .toc, .copy-btn"
    ):
        bad.decompose()

    blocks: List[str] = []

    def emit_line(text: str) -> None:
        cleaned = re.sub(r"[ \t\r\f\v]+", " ", text.replace("\u00a0", " ")).strip()
        if cleaned:
            blocks.append(cleaned)

    def walk(el: Any) -> None:
        if isinstance(el, NavigableString):
            return
        if not isinstance(el, Tag):
            return
        name = el.name.lower()
        if name in {"h1", "h2", "h3", "h4", "h5", "h6"}:
            level = int(name[1])
            txt = el.get_text(" ", strip=True)
            if txt:
                emit_line(f"{'#' * level} {txt}")
        elif name == "p":
            txt = el.get_text("", strip=True)
            if txt:
                emit_line(txt)
        elif name == "blockquote":
            txt = el.get_text(" ", strip=True)
            if txt:
                emit_line(f"> {txt}")
        elif name == "li":
            txt = el.get_text(" ", strip=True)
            if txt:
                emit_line(f"- {txt}")
        elif name == "pre":
            code_txt = el.get_text("\n", strip=False).strip("\n")
            if code_txt:
                blocks.append(f"```\n{code_txt}\n```")
        elif name == "table":
            rows = []
            for tr in el.find_all("tr"):
                cells = [re.sub(r"\s+", " ", c.get_text(" ", strip=True)) for c in tr.find_all(["th", "td"])]
                if any(cells):
                    rows.append("| " + " | ".join(cells) + " |")
            if rows:
                blocks.append("\n".join(rows))
        elif name in {"div", "section", "article", "main", "ul", "ol", "figure", "dl", "dt", "dd", "body"}:
            # Check if this div holds mostly direct text without block children
            has_block_child = any(
                isinstance(ch, Tag) and ch.name.lower() in {"p", "div", "section", "article", "h1", "h2", "h3", "h4", "ul", "ol", "table", "blockquote", "pre"}
                for ch in el.children
            )
            if has_block_child:
                for ch in el.children:
                    walk(ch)
            else:
                txt = el.get_text("", strip=True)
                if txt and len(txt) >= 15:
                    emit_line(txt)
        else:
            for ch in el.children:
                walk(ch)

    walk(root)

    # Deduplicate immediate identical lines & join cleanly
    deduped: List[str] = []
    for b in blocks:
        if not deduped or deduped[-1] != b:
            deduped.append(b)
    md = "\n\n".join(deduped).strip()

    # If structured walk yielded too little text (unusual Chinese CMS markup), fall back to plain paragraph split
    if len(md) < 400:
        plain_lines = [
            re.sub(r"[ \t]+", " ", line.replace("\u00a0", " ")).strip()
            for line in root.get_text("\n").splitlines()
        ]
        plain_lines = [ln for ln in plain_lines if ln]
        md = "\n\n".join(plain_lines)

    return md


def build_raw_markdown(item: Dict[str, Any], body_md: str, final_url: str, fetched_at: str) -> str:
    header = (
        f"---\n"
        f"source_id: {item['id']}\n"
        f"entity_id: {item['entity_id']}\n"
        f"title: {item['title']}\n"
        f"published_at: {item['published_at']}\n"
        f"original_url: {item['original_url']}\n"
        f"final_url: {final_url}\n"
        f"fetched_at: {fetched_at}\n"
        f"visibility: backend_private\n"
        f"---\n\n"
    )
    return header + body_md.strip() + "\n"


def estimate_word_count(text: str) -> int:
    # Count CJK characters + ASCII/Latin word tokens
    cjk_chars = len(re.findall(r"[\u4e00-\u9fff]", text))
    latin_words = len(re.findall(r"[A-Za-z0-9_]+", text))
    return cjk_chars + latin_words


def main() -> int:
    parser = argparse.ArgumentParser(description="Fetch real Chinese AI sources for AI Claims Radar PoC.")
    parser.add_argument("--out-dir", default="poc/cn", help="Output directory relative to repo root (default: poc/cn).")
    args = parser.parse_args()

    if BeautifulSoup is None:
        print("ERROR: beautifulsoup4 is required (pip install beautifulsoup4 lxml).", file=sys.stderr)
        return 2

    repo_root = Path(__file__).resolve().parent.parent
    out_dir = (repo_root / args.out_dir).resolve()
    raw_dir = out_dir / "raw"
    raw_dir.mkdir(parents=True, exist_ok=True)

    records: List[Dict[str, Any]] = []
    ok_count = 0
    fail_count = 0

    for item in DEFAULT_MANIFEST:
        sid = item["id"]
        url = item["original_url"]
        fetched_at = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        raw_rel_path = f"{args.out_dir.rstrip('/')}/raw/{sid}.md"
        raw_abs_path = raw_dir / f"{sid}.md"

        try:
            raw_bytes, final_url, ctype = fetch_raw_bytes(url)
            decoded = decode_html(raw_bytes, ctype)

            if url.endswith(".md") or "text/plain" in ctype.lower() or "raw.githubusercontent.com" in url:
                body_md = decoded.strip()
                fetched_via = "fetch_cn_sources.py/github_raw"
            else:
                soup = BeautifulSoup(decoded, "lxml")
                root = select_content_root(soup, final_url)
                body_md = node_to_markdown(root)
                fetched_via = "fetch_cn_sources.py/urllib_bs4"

            # Sanity check: reject WAF / empty SPA shells
            if len(body_md) < 400 or "火山引擎" in body_md[:200] or "正在进行安全检测" in body_md[:200]:
                raise RuntimeError(f"Extracted body too short or blocked ({len(body_md)} chars)")

            full_md = build_raw_markdown(item, body_md, final_url, fetched_at)
            raw_abs_path.write_text(full_md, encoding="utf-8")
            content_hash = hashlib.sha256(raw_abs_path.read_bytes()).hexdigest()

            rec: Dict[str, Any] = {
                "id": sid,
                "entity_id": item["entity_id"],
                "source_type": item["source_type"],
                "platform": item["platform"],
                "language": item["language"],
                "title": item["title"],
                "published_at": item["published_at"],
                "original_url": item["original_url"],
                "archive_url": item.get("archive_url"),
                "fetched_via": fetched_via,
                "fetched_at": fetched_at,
                "content_hash": content_hash,
                "raw_text_path": raw_rel_path,
                "status": "fetched",
                "char_count": len(full_md),
                "word_count": estimate_word_count(body_md),
                "visibility": "backend_private",
                "notes": item.get("notes", ""),
            }
            records.append(rec)
            ok_count += 1
            print(f"[OK]   {sid:40s} | {len(full_md):6d} chars | sha256={content_hash[:12]}... | {url}")
        except Exception as exc:
            fail_count += 1
            print(f"[FAIL] {sid:40s} | {exc} | {url}", file=sys.stderr)

    out_json = out_dir / "raw_sources.json"
    out_json.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("-" * 80)
    print(f"Done: {ok_count} fetched, {fail_count} failed. Metadata written to {out_json}")
    return 0 if fail_count == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
