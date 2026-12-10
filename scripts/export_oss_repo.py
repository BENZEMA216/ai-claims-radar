#!/usr/bin/env python3
"""
export_oss_repo.py — Clean, Orphan-History Open-Source Repository Exporter & Firewall Auditor.

Stages a strictly firewall-compliant public export into `<repo_parent>/ai-claims-radar-oss`
(default: `../ai-claims-radar-oss`) containing ONLY Zone-B public Fair-Use datasets,
schemas, modular pipeline code, reproducible insights scripts & charts, Next.js web app,
and OSS documentation.

Strictly excludes:
  - `archive/` (private raw crawls, logs, SQLite state, Wayback index)
  - `datasets/` & `poc/` raw archives and `raw_sources*.json`
  - `.git/` private commit history (initializes a fresh orphan `main` branch if `--init-git`)
  - `.env*`, `*.sqlite3`, `*.db`, `*.log`, `__pycache__/`, `.pytest_cache/`, `node_modules/`, `.next/`
  - Internal workspace notes (`docs/linear-backlog.md`) & personal host scripts (`install_launchd_cron.sh`)

Runs an automated 10-point Post-Export Security & Two-Zone Firewall Audit before exiting 0.

Usage:
  python3 scripts/export_oss_repo.py
  python3 scripts/export_oss_repo.py --target ../ai-claims-radar-oss --require-charts
  python3 scripts/export_oss_repo.py --update-existing --require-charts --require-pages --commit-message "Add GitHub Pages static deployment"
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Dict, List, Set, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_TARGET = REPO_ROOT.parent / "ai-claims-radar-oss"

PUBLIC_ROOT_FILES: Tuple[str, ...] = (
    "README.md",
    "LICENSE",
    "LICENSE-DATA",
    "CONTRIBUTING.md",
)

PUBLIC_DATA_FILES: Tuple[str, ...] = (
    "entities.json",
    "entities.csv",
    "official_blogs.json",
    "recall_benchmark_iconic.json",
    "recall_benchmark_docs.json",
    "README.md",
)

PUBLIC_DOC_FILES: Tuple[str, ...] = (
    "architecture.md",
)

PUBLIC_PIPELINE_FILES: Tuple[str, ...] = (
    "__init__.py",
    "stage1_filter.py",
    "stage2_extract.py",
    "stage3_dedup.py",
    "stage4_verify.py",
)

PUBLIC_SCRIPT_FILES: Tuple[str, ...] = (
    "compute_insights.py",
    "build_public_bundle.py",
    "verify_quotes.py",
    "fetch_all_blogs.py",
    "fetch_blog.py",
    "fetch_cn_sources.py",
    "wayback_archiver.py",
    "run_pipeline.py",
    "batch_process_archive.py",
    "scheduled_refresh.py",
    "census_blogs.py",
    "export_oss_repo.py",
    "render_insight_cards.mjs",
)

WEB_EXCLUDE_NAMES: Set[str] = {
    "node_modules",
    ".next",
    "out",
    ".turbo",
    ".vercel",
    "__pycache__",
    ".DS_Store",
    "tsconfig.tsbuildinfo",
    "next-env.d.ts",
}

WEB_EXCLUDE_RELPATHS: Set[str] = {
    "src/generated",
    "public/api",
    "public/llms.txt",
}

FORBIDDEN_KEYS: Set[str] = {
    "raw_text_path",
    "raw_text",
    "raw_markdown",
    "full_text",
    "body_markdown",
    "private_path",
    "local_raw_path",
    "visibility",
}

FORBIDDEN_RAW_PATH_RE = re.compile(r"(?:poc|datasets|archive)/[A-Za-z0-9_./-]*/raw/")
PERSONAL_HOME_PATH_RE = re.compile(r"/Users/[A-Za-z0-9_.-]+/")
SECRET_PATTERNS: Tuple[Tuple[str, re.Pattern[str]], ...] = (
    ("github_pat", re.compile(r"\bgh[pousr]_[A-Za-z0-9]{20,}\b")),
    ("openai_key", re.compile(r"\bsk-[A-Za-z0-9_-]{24,}\b")),
    ("google_api_key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("private_key_block", re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----")),
)
EXCLUDED_DOC_WORD_RE = re.compile(r"\bthread", re.IGNORECASE)

OSS_GITIGNORE = """# Private Zone-A Archives & Local Crawler State (NEVER commit)
archive/
datasets/*/raw/
poc/*/raw/
**/raw_sources*.json
*.sqlite3
*.db

# Secrets & Environment
.env
.env.*
!.env.example

# Python
__pycache__/
*.py[cod]
.pytest_cache/
.benchmarks/
.venv/
venv/

# Node / Next.js
web/node_modules/
web/.next/
web/out/
web/src/generated/
web/public/api/
web/public/llms.txt
web/next-env.d.ts
web/tsconfig.tsbuildinfo

# OS & Logs
.DS_Store
*.log
"""

OSS_CI_WORKFLOW = """name: Public Dataset & Web Validation

on:
  push:
    branches: [main]
  pull_request:
    branches: [main]

jobs:
  validate-dataset:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version: "3.11"
      - run: python3 -m pip install jsonschema pytest
      - run: python3 scripts/compute_insights.py
      - run: python3 -m pytest -v tests/test_public_dataset.py

  typecheck-web:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: web
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "22"
          cache: npm
          cache-dependency-path: web/package-lock.json
      - run: npm ci
      - run: npm run sync-data
      - run: npx next typegen
      - run: npm run typecheck
"""


def _copy_file(src: Path, dst: Path) -> None:
    dst.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(src, dst)


def _copy_web_tree(src_web: Path, dst_web: Path) -> int:
    count = 0
    for root, dirs, files in os.walk(src_web):
        rel_root = Path(root).relative_to(src_web)
        kept_dirs: List[str] = []
        for d in sorted(dirs):
            if d in WEB_EXCLUDE_NAMES or d.startswith(".env"):
                continue
            rel_d = (rel_root / d).as_posix()
            if rel_d in WEB_EXCLUDE_RELPATHS:
                continue
            kept_dirs.append(d)
        dirs[:] = kept_dirs
        for fname in sorted(files):
            rel_f = (rel_root / fname).as_posix()
            if rel_f in WEB_EXCLUDE_RELPATHS:
                continue
            if fname in WEB_EXCLUDE_NAMES or fname.startswith(".env") or fname.endswith((".log", ".md")):
                # Keep web/README.md if explicitly present; skip stray markdown under web/public
                if not (fname == "README.md" and str(rel_root) == "."):
                    continue
            src_f = Path(root) / fname
            dst_f = dst_web / rel_root / fname
            _copy_file(src_f, dst_f)
            count += 1
    return count


def _walk_forbidden_keys(obj: object, path: str = "") -> List[str]:
    hits: List[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            cur = f"{path}.{k}" if path else str(k)
            if k in FORBIDDEN_KEYS:
                hits.append(cur)
            hits.extend(_walk_forbidden_keys(v, cur))
    elif isinstance(obj, list):
        for idx, item in enumerate(obj):
            hits.extend(_walk_forbidden_keys(item, f"{path}[{idx}]"))
    return hits


def audit_oss_export(
    target_dir: Path,
    require_charts: bool = False,
    require_pages: bool = False,
) -> Tuple[bool, List[str], Dict[str, object]]:
    violations: List[str] = []
    file_count = 0
    total_bytes = 0

    # 1. Hard directory/filename bans
    if (target_dir / "archive").exists():
        violations.append("FORBIDDEN: archive/ directory exists in OSS export")
    if (target_dir / "datasets").exists():
        violations.append("FORBIDDEN: datasets/ directory exists in OSS export")
    if (target_dir / "poc").exists():
        violations.append("FORBIDDEN: poc/ directory exists in OSS export")
    if (target_dir / "insights" / "social").exists():
        violations.append("FORBIDDEN: insights/social/ internal copy drafts exist in OSS export")
    if (target_dir / "web" / "out").exists():
        violations.append("FORBIDDEN: web/out/ generated static build exists in OSS export")

    text_exts = {".json", ".md", ".txt", ".py", ".mjs", ".js", ".ts", ".tsx", ".css", ".yml", ".yaml", ".svg", ""}
    doc_check_paths = {
        "README.md",
        "CONTRIBUTING.md",
        "LICENSE",
        "LICENSE-DATA",
        "docs/architecture.md",
        "public_bundle/llms.txt",
        "web/public/llms.txt",
    }

    for p in sorted(target_dir.rglob("*")):
        if ".git" in p.parts:
            continue
        if p.is_dir():
            if p.name in ("__pycache__", ".pytest_cache", "node_modules", ".next", ".benchmarks"):
                violations.append(f"FORBIDDEN dir in OSS export: {p.relative_to(target_dir)}")
            continue
        file_count += 1
        total_bytes += p.stat().st_size
        rel = p.relative_to(target_dir).as_posix()
        fname = p.name

        if fname.startswith("raw_sources") and fname.endswith(".json") and not fname.endswith(".schema.json"):
            violations.append(f"FORBIDDEN private file: {rel}")
        if fname.endswith((".sqlite3", ".db", ".pyc", ".log")) or fname.startswith(".env"):
            violations.append(f"FORBIDDEN artifact/secret file: {rel}")
        if (rel.startswith("public_bundle/") or rel.startswith("web/public/")) and p.suffix.lower() == ".md":
            violations.append(f"FORBIDDEN raw markdown in public dir: {rel}")

        if p.suffix.lower() in text_exts or fname in ("LICENSE", "LICENSE-DATA", ".gitignore"):
            content = p.read_text(encoding="utf-8", errors="replace")
            if PERSONAL_HOME_PATH_RE.search(content):
                violations.append(f"HARDCODED personal home path in {rel}")
            for sec_name, sec_re in SECRET_PATTERNS:
                if sec_re.search(content):
                    violations.append(f"POTENTIAL SECRET ({sec_name}) in {rel}")
            if rel in doc_check_paths and EXCLUDED_DOC_WORD_RE.search(content):
                violations.append(f"EXCLUDED naming word detected in doc: {rel}")

            if rel.startswith("public_bundle/") or rel.startswith("web/public/api/"):
                if '"raw_text_path"' in content or '"backend_private"' in content:
                    violations.append(f"FIREWALL marker leak in {rel}")
                if FORBIDDEN_RAW_PATH_RE.search(content):
                    violations.append(f"FIREWALL raw path pattern in {rel}")
                if p.suffix.lower() == ".json":
                    bad_keys = _walk_forbidden_keys(json.loads(content))
                    if bad_keys:
                        violations.append(f"FIREWALL forbidden keys in {rel}: {bad_keys[:5]}")

    charts_dir = target_dir / "insights" / "charts"
    png_count = len(list(charts_dir.glob("*.png"))) if charts_dir.exists() else 0
    if require_charts and png_count < 14:
        violations.append(f"Expected 14 rendered PNG cards in insights/charts/, found {png_count}")

    has_pages_workflow = (target_dir / ".github" / "workflows" / "deploy-pages.yml").is_file()
    has_nojekyll = (target_dir / "web" / "public" / ".nojekyll").is_file()
    if require_pages:
        if not has_pages_workflow:
            violations.append("Missing required .github/workflows/deploy-pages.yml")
        if not has_nojekyll:
            violations.append("Missing required web/public/.nojekyll")

    stats = {
        "target_dir": str(target_dir),
        "file_count": file_count,
        "total_size_mb": round(total_bytes / (1024 * 1024), 2),
        "chart_png_count": png_count,
        "has_pages_workflow": has_pages_workflow,
        "has_nojekyll": has_nojekyll,
        "violation_count": len(violations),
    }
    return len(violations) == 0, violations, stats


def export_oss_repo(
    src_root: Path,
    target_dir: Path,
    init_git: bool = True,
    update_existing: bool = False,
    commit_message: str = "",
    require_charts: bool = False,
    require_pages: bool = False,
) -> Dict[str, object]:
    if update_existing:
        if not (target_dir / ".git").is_dir():
            raise RuntimeError(f"--update-existing requires an existing git repo at {target_dir}")
        for child in list(target_dir.iterdir()):
            if child.name == ".git":
                continue
            if child.is_dir() and not child.is_symlink():
                shutil.rmtree(child)
            else:
                child.unlink()
    else:
        # Clean target working tree while never preserving old private git history
        if target_dir.exists():
            shutil.rmtree(target_dir)
        target_dir.mkdir(parents=True, exist_ok=True)

    # 1. Root docs & OSS .gitignore
    for fname in PUBLIC_ROOT_FILES:
        src = src_root / fname
        if not src.exists():
            raise RuntimeError(f"Missing required OSS root doc: {src}")
        _copy_file(src, target_dir / fname)
    (target_dir / ".gitignore").write_text(OSS_GITIGNORE, encoding="utf-8")

    # 2. OSS GitHub Actions workflows (CI validation + GitHub Pages deployment)
    wf_dir = target_dir / ".github" / "workflows"
    wf_dir.mkdir(parents=True, exist_ok=True)
    (wf_dir / "ci-validate.yml").write_text(OSS_CI_WORKFLOW, encoding="utf-8")
    deploy_pages_src = src_root / ".github" / "workflows" / "deploy-pages.yml"
    if deploy_pages_src.exists():
        _copy_file(deploy_pages_src, wf_dir / "deploy-pages.yml")

    # 3. public_bundle/ (all 16 public files)
    pb_src = src_root / "public_bundle"
    for p in sorted(pb_src.iterdir()):
        if p.is_file() and p.suffix.lower() in (".json", ".txt"):
            _copy_file(p, target_dir / "public_bundle" / p.name)

    # 4. data/ (curated public catalogs & recall benchmarks only)
    for fname in PUBLIC_DATA_FILES:
        src = src_root / "data" / fname
        if src.exists():
            _copy_file(src, target_dir / "data" / fname)

    # 5. schemas/
    for p in sorted((src_root / "schemas").glob("*.schema.json")):
        _copy_file(p, target_dir / "schemas" / p.name)

    # 6. docs/
    for fname in PUBLIC_DOC_FILES:
        src = src_root / "docs" / fname
        if src.exists():
            _copy_file(src, target_dir / "docs" / fname)

    # 7. pipeline/ (modular 4-stage engine)
    for fname in PUBLIC_PIPELINE_FILES:
        src = src_root / "pipeline" / fname
        if src.exists():
            _copy_file(src, target_dir / "pipeline" / fname)

    # 8. scripts/ (allowlisted reproducible scripts)
    for fname in PUBLIC_SCRIPT_FILES:
        src = src_root / "scripts" / fname
        if src.exists():
            _copy_file(src, target_dir / "scripts" / fname)

    # 9. tests/ (standalone OSS public dataset validation suite)
    oss_test = src_root / "tests" / "test_public_dataset.py"
    if not oss_test.exists():
        raise RuntimeError(f"Missing required OSS validation test: {oss_test}")
    _copy_file(oss_test, target_dir / "tests" / "test_public_dataset.py")

    # 10. insights/ (strict allowlist: insights_data.json + charts/*.png; never internal social drafts)
    ins_data = src_root / "insights" / "insights_data.json"
    if ins_data.exists():
        _copy_file(ins_data, target_dir / "insights" / "insights_data.json")
    ins_charts = src_root / "insights" / "charts"
    if ins_charts.exists():
        for p in sorted(ins_charts.glob("*.png")):
            if p.is_file():
                _copy_file(p, target_dir / "insights" / "charts" / p.name)

    # 11. web/ (source + public/avatars + public/.nojekyll; excludes node_modules, .next, out, generated)
    _copy_web_tree(src_root / "web", target_dir / "web")

    # 12. Hard Post-Export Security & Two-Zone Firewall Audit
    passed, violations, stats = audit_oss_export(
        target_dir,
        require_charts=require_charts,
        require_pages=require_pages,
    )
    if not passed:
        raise RuntimeError(
            f"OSS EXPORT FIREWALL AUDIT FAILED ({len(violations)} violations):\n"
            + "\n".join(f"  - {v}" for v in violations[:25])
        )

    # 13. Git commit handling (fresh orphan `main` OR incremental commit on existing history; NEVER pushes!)
    if init_git:
        if update_existing:
            subprocess.run(["git", "add", "-A"], cwd=target_dir, check=True, capture_output=True)
            diff_status = subprocess.run(
                ["git", "status", "--porcelain"], cwd=target_dir, check=True, capture_output=True, text=True
            ).stdout.strip()
            if diff_status:
                msg = commit_message or "Sync public OSS release artifacts"
                subprocess.run(["git", "commit", "-m", msg], cwd=target_dir, check=True, capture_output=True)
                stats["git_committed"] = True
            else:
                stats["git_committed"] = False
            stats["git_mode"] = "incremental"
        else:
            subprocess.run(["git", "init", "-b", "main"], cwd=target_dir, check=True, capture_output=True)
            subprocess.run(["git", "add", "."], cwd=target_dir, check=True, capture_output=True)
            msg = (
                commit_message
                or "Initial public open-source release: AI Claims Radar (815 verified claims, 177 entities, Dual 100% Recall)"
            )
            subprocess.run(["git", "commit", "-m", msg], cwd=target_dir, check=True, capture_output=True)
            stats["git_committed"] = True
            stats["git_mode"] = "orphan"
        head_sha = subprocess.run(
            ["git", "rev-parse", "--short", "HEAD"], cwd=target_dir, check=True, capture_output=True, text=True
        ).stdout.strip()
        stats["git_head"] = head_sha
        stats["git_initialized"] = True
    else:
        stats["git_initialized"] = False
        stats["git_committed"] = False
        stats["git_mode"] = "none"

    return stats


def main() -> int:
    parser = argparse.ArgumentParser(description="Stage a clean firewall-audited OSS export of AI Claims Radar.")
    parser.add_argument("--target", default=str(DEFAULT_TARGET), help="Target directory for clean OSS repo")
    parser.add_argument("--no-git", action="store_true", help="Skip git init / git commit")
    parser.add_argument(
        "--update-existing",
        action="store_true",
        help="Sync into an existing OSS git repo preserving .git/, remotes, and commit history (incremental commit)",
    )
    parser.add_argument("--commit-message", default="", help="Custom git commit message")
    parser.add_argument(
        "--require-charts",
        action="store_true",
        help="Fail export unless all 14 rendered PNG cards exist in insights/charts/",
    )
    parser.add_argument(
        "--require-pages",
        action="store_true",
        help="Fail export unless .github/workflows/deploy-pages.yml and web/public/.nojekyll exist",
    )
    args = parser.parse_args()

    try:
        stats = export_oss_repo(
            src_root=REPO_ROOT,
            target_dir=Path(args.target),
            init_git=not args.no_git,
            update_existing=args.update_existing,
            commit_message=args.commit_message,
            require_charts=args.require_charts,
            require_pages=args.require_pages,
        )
    except Exception as exc:
        print(f"[FAIL] export_oss_repo: {exc}", file=sys.stderr)
        return 1

    print(json.dumps({"status": "PASS", **stats}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
