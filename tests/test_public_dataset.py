"""Standalone OSS Public Dataset Integrity, Schema, Insights, and Two-Zone Firewall Test Suite.

Designed to pass cleanly in both the full development workspace AND the public open-source
repository (`ai-claims-radar-oss`) without requiring private `archive/` or `raw_sources*.json` files.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path

from jsonschema import Draft202012Validator

REPO_ROOT = Path(__file__).resolve().parent.parent
PUBLIC_BUNDLE = REPO_ROOT / "public_bundle"
SCHEMAS_DIR = REPO_ROOT / "schemas"
INSIGHTS_PATH = REPO_ROOT / "insights" / "insights_data.json"

CJK_RE = re.compile(r"[\u4e00-\u9fff]")
FORBIDDEN_KEYS = {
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
HARDCODED_PERSONAL_PATH_RE = re.compile(r"/Users/[A-Za-z0-9_.-]+/")


def _walk_forbidden_keys(obj: object, path: str = "") -> list[str]:
    hits: list[str] = []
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


def test_public_bundle_counts_schemas_and_referential_integrity():
    claims = json.loads((PUBLIC_BUNDLE / "claims.json").read_text(encoding="utf-8"))
    verifs = json.loads((PUBLIC_BUNDLE / "verifications.json").read_text(encoding="utf-8"))
    scorecards = json.loads((PUBLIC_BUNDLE / "scorecards.json").read_text(encoding="utf-8"))
    entities = json.loads((PUBLIC_BUNDLE / "entities.json").read_text(encoding="utf-8"))
    blogs = json.loads((PUBLIC_BUNDLE / "official_blogs.json").read_text(encoding="utf-8"))
    rb = json.loads((PUBLIC_BUNDLE / "recall_benchmark.json").read_text(encoding="utf-8"))

    # 1. Exact Wave 9 public dataset counts
    assert len(claims) == 815
    assert len(verifs) == 815
    assert len(scorecards) == 177
    assert len(entities) == 177
    assert len(blogs) == 25

    claim_ids = {c["id"] for c in claims}
    verif_claim_ids = {v["claim_id"] for v in verifs}
    entity_ids = {e["id"] for e in entities} | {b["org_entity_id"] for b in blogs}

    assert len(claim_ids) == 815
    assert verif_claim_ids == claim_ids

    # 2. Foreign-key integrity
    for c in claims:
        assert c["entity_id"] in entity_ids, f"Unknown entity_id {c['entity_id']} on {c['id']}"
        sup = c.get("supersedes_claim_id")
        if sup:
            assert sup in claim_ids, f"Dangling supersedes_claim_id {sup} on {c['id']}"
        assert len(c.get("exact_quote") or "") <= 1500, f"Fair-Use quote cap exceeded on {c['id']}"

    for item in rb["iconic_items"]:
        mcid = item.get("matched_claim_id")
        if mcid:
            assert mcid in claim_ids, f"Dangling iconic matched_claim_id {mcid}"
    for doc in rb["document_audits"]:
        for g in doc["gold_claims"]:
            assert len(g.get("excerpt_quote") or "") <= 240, g["gold_id"]
            mcid = g.get("matched_claim_id")
            if mcid:
                assert mcid in claim_ids, f"Dangling doc matched_claim_id {mcid}"

    # 3. Draft 2020-12 JSON Schema validation
    for fname, schema_name in (
        ("entities.json", "entities.schema.json"),
        ("claims.json", "claims.schema.json"),
        ("verifications.json", "verifications.schema.json"),
        ("scorecards.json", "scorecard_snapshots.schema.json"),
    ):
        schema = json.loads((SCHEMAS_DIR / schema_name).read_text(encoding="utf-8"))
        validator = Draft202012Validator(schema)
        data = json.loads((PUBLIC_BUNDLE / fname).read_text(encoding="utf-8"))
        errs = list(validator.iter_errors(data))
        assert errs == [], f"Schema validation failed for {fname}: {errs[:3]}"

    # Official blogs structural integrity
    for b in blogs:
        assert b.get("org_entity_id") and b.get("name_en") and b.get("blog_url") and b.get("region") in ("US", "CN", "GLOBAL")


def test_two_zone_firewall_and_oss_hygiene():
    # 1. Zero forbidden private keys/paths or raw markdown inside public_bundle/
    bundle_files = sorted(p for p in PUBLIC_BUNDLE.rglob("*") if p.is_file())
    assert len(bundle_files) == 16
    for p in bundle_files:
        assert p.suffix.lower() != ".md", f"Raw markdown forbidden in public_bundle: {p.name}"
        text = p.read_text(encoding="utf-8")
        assert '"raw_text_path"' not in text, p.name
        assert '"backend_private"' not in text, p.name
        assert not FORBIDDEN_RAW_PATH_RE.search(text), p.name
        assert not HARDCODED_PERSONAL_PATH_RE.search(text), p.name
        if p.suffix.lower() == ".json":
            hits = _walk_forbidden_keys(json.loads(text))
            assert hits == [], f"Forbidden keys in {p.name}: {hits}"

    # 2. Zero CJK in llms.txt & zero private leaks in OSS export when run inside OSS repo
    llms_txt = (PUBLIC_BUNDLE / "llms.txt").read_text(encoding="utf-8")
    assert not CJK_RE.search(llms_txt)
    assert "815 verified claims" in llms_txt

    # 3. README relative image links resolve on disk
    readme_path = REPO_ROOT / "README.md"
    assert readme_path.exists()
    readme_text = readme_path.read_text(encoding="utf-8")
    assert not HARDCODED_PERSONAL_PATH_RE.search(readme_text)
    for rel_img in re.findall(r"!\[[^\]]*\]\(([^)]+)\)", readme_text):
        if rel_img.startswith(("http://", "https://")):
            continue
        img_path = REPO_ROOT / rel_img
        assert img_path.exists() and img_path.stat().st_size > 1000, f"Broken README image link: {rel_img}"

    # 4. If running inside the staged OSS repo or GitHub Actions CI, assert ZERO private artifacts & Pages config
    if REPO_ROOT.name.endswith("-oss") or os.environ.get("GITHUB_ACTIONS") == "true":
        assert not (REPO_ROOT / "archive").exists()
        assert not (REPO_ROOT / "insights" / "social").exists()
        assert [p for p in REPO_ROOT.rglob("raw_sources*.json") if not p.name.endswith(".schema.json")] == []
        assert list(REPO_ROOT.rglob("*.sqlite3")) == []
        assert list(REPO_ROOT.rglob(".env*")) == []
        assert (REPO_ROOT / ".github" / "workflows" / "deploy-pages.yml").is_file()
        assert (REPO_ROOT / "web" / "public" / ".nojekyll").is_file()


def test_insights_data_reproducible_and_consistent():
    assert INSIGHTS_PATH.exists(), "insights/insights_data.json missing"
    ins = json.loads(INSIGHTS_PATH.read_text(encoding="utf-8"))
    gs = ins["global_summary"]
    assert gs["total_claims"] == 815
    assert gs["resolved_claims"] == 610
    assert gs["scored_entities"] == 177
    assert gs["qualified_entities"] == 42
    assert gs["iconic_recall_pct"] == 100.0
    assert gs["doc_recall_pct"] == 100.0
    assert len(ins["theme4_iconic_flip_flops"]) == 6
    assert len(ins["theme5_2027_deadlines"]["featured_6"]) == 6
    assert len(ins["qualified_42_leaderboard"]) == 42
