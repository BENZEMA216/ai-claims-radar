#!/usr/bin/env python3
"""
batch_process_archive.py (REC-175) — Resumable SQLite-Checkpointed Batch LLM Extractor & Verifier.

Orchestrates the full 4-stage pipeline over archived private raw documents:
  Stage 1 (`pipeline/stage1_filter.py`)  -> Deterministic + optional LLM signal/noise filter
  Stage 2 (`pipeline/stage2_extract.py`) -> Bilingual Layer 1-2 extraction + mandatory
                                            deterministic `verify_quotes.py` auto-retry gate
  Stage 3 (`pipeline/stage3_dedup.py`)   -> Cross-source TF-IDF dedup & stance-flip linker
  Stage 4 (`pipeline/stage4_verify.py`)  -> Evidence-First Layer 3-4 verification & validator

Key engineering guarantees:
  - Resumable SQLite checkpoint store (`archive/batch_state.sqlite3`) keyed by `(source_id, content_hash)`
    so interrupted or recurring batch runs never re-bill already processed documents.
  - Multi-provider LLM adapter reading API keys strictly from environment variables
    (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) — ZERO hardcoded secrets.
  - Deterministic `--dry-run` mode exercising all 4 stages, real `verify_quotes.py` substring
    verification, schema validation, and SQLite checkpointing completely offline.

Usage:
  python3 scripts/batch_process_archive.py --dry-run --limit 5
  python3 scripts/batch_process_archive.py --raw-sources archive/raw_sources_blogs.json --dry-run --limit 10
  python3 scripts/batch_process_archive.py --provider anthropic --raw-sources archive/raw_sources_blogs.json --limit 20
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sqlite3
import sys
import urllib.error
import urllib.request
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Sequence, Tuple

REPO_ROOT = Path(__file__).resolve().parent.parent
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from pipeline import DEFAULT_AS_OF_DATE
from pipeline.stage1_filter import deterministic_prefilter, resolve_raw_file, strip_archive_header
from pipeline.stage2_extract import extract_claims_with_gate
from pipeline.stage3_dedup import run_stage3
from pipeline.stage4_verify import (
    build_stage4_prompt,
    parse_stage4_response,
    validate_verification,
    validate_verifications_batch,
)

DEFAULT_STATE_DB = REPO_ROOT / "archive" / "batch_state.sqlite3"
DEFAULT_OUTPUT_DIR = REPO_ROOT / "archive" / "batch_outputs"

DEFAULT_MODELS: Dict[str, str] = {
    "openai": "gpt-4.1-mini",
    "anthropic": "claude-sonnet-4-5",
    "gemini": "gemini-2.5-flash",
}


class BatchCheckpointDB:
    """SQLite-backed resumable checkpoint store for batch archive processing."""

    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self.conn = sqlite3.connect(str(self.db_path))
        self.conn.row_factory = sqlite3.Row
        self._init_schema()

    def _init_schema(self) -> None:
        self.conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS batch_runs (
                run_id TEXT PRIMARY KEY,
                started_at TEXT NOT NULL,
                finished_at TEXT,
                provider TEXT NOT NULL,
                model TEXT NOT NULL,
                dry_run INTEGER NOT NULL,
                status TEXT NOT NULL,
                summary_json TEXT
            );

            CREATE TABLE IF NOT EXISTS source_checkpoints (
                source_id TEXT PRIMARY KEY,
                content_hash TEXT NOT NULL,
                entity_id TEXT,
                stage1_status TEXT NOT NULL,
                stage1_score REAL DEFAULT 0.0,
                stage2_status TEXT,
                accepted_claims INTEGER DEFAULT 0,
                quarantined_claims INTEGER DEFAULT 0,
                stage3_status TEXT,
                stage4_status TEXT,
                verified_claims INTEGER DEFAULT 0,
                last_error TEXT,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS extracted_claims (
                claim_id TEXT PRIMARY KEY,
                source_id TEXT NOT NULL,
                claim_json TEXT NOT NULL,
                verification_json TEXT,
                updated_at TEXT NOT NULL
            );
            """
        )
        self.conn.commit()

    def start_run(self, run_id: str, provider: str, model: str, dry_run: bool) -> None:
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.conn.execute(
            """
            INSERT INTO batch_runs (run_id, started_at, provider, model, dry_run, status)
            VALUES (?, ?, ?, ?, ?, 'running')
            """,
            (run_id, now, provider, model, 1 if dry_run else 0),
        )
        self.conn.commit()

    def finish_run(self, run_id: str, status: str, summary: Dict[str, Any]) -> None:
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.conn.execute(
            """
            UPDATE batch_runs
               SET finished_at = ?, status = ?, summary_json = ?
             WHERE run_id = ?
            """,
            (now, status, json.dumps(summary, ensure_ascii=False), run_id),
        )
        self.conn.commit()

    def is_completed(self, source_id: str, content_hash: str) -> bool:
        row = self.conn.execute(
            """
            SELECT content_hash, stage1_status, stage4_status
              FROM source_checkpoints
             WHERE source_id = ?
            """,
            (source_id,),
        ).fetchone()
        if row is None:
            return False
        if row["content_hash"] != content_hash:
            return False
        return row["stage1_status"] == "skipped_noise" or row["stage4_status"] == "done"

    def upsert_checkpoint(
        self,
        source_id: str,
        content_hash: str,
        entity_id: str,
        stage1_status: str,
        stage1_score: float,
        stage2_status: Optional[str] = None,
        accepted_claims: int = 0,
        quarantined_claims: int = 0,
        stage3_status: Optional[str] = None,
        stage4_status: Optional[str] = None,
        verified_claims: int = 0,
        last_error: Optional[str] = None,
    ) -> None:
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.conn.execute(
            """
            INSERT INTO source_checkpoints (
                source_id, content_hash, entity_id, stage1_status, stage1_score,
                stage2_status, accepted_claims, quarantined_claims, stage3_status,
                stage4_status, verified_claims, last_error, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(source_id) DO UPDATE SET
                content_hash = excluded.content_hash,
                entity_id = excluded.entity_id,
                stage1_status = excluded.stage1_status,
                stage1_score = excluded.stage1_score,
                stage2_status = excluded.stage2_status,
                accepted_claims = excluded.accepted_claims,
                quarantined_claims = excluded.quarantined_claims,
                stage3_status = excluded.stage3_status,
                stage4_status = excluded.stage4_status,
                verified_claims = excluded.verified_claims,
                last_error = excluded.last_error,
                updated_at = excluded.updated_at
            """,
            (
                source_id,
                content_hash,
                entity_id,
                stage1_status,
                float(stage1_score),
                stage2_status,
                int(accepted_claims),
                int(quarantined_claims),
                stage3_status,
                stage4_status,
                int(verified_claims),
                last_error,
                now,
            ),
        )
        self.conn.commit()

    def save_claim_and_verification(
        self,
        source_id: str,
        claim: Dict[str, Any],
        verification: Optional[Dict[str, Any]],
    ) -> None:
        now = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.conn.execute(
            """
            INSERT INTO extracted_claims (claim_id, source_id, claim_json, verification_json, updated_at)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(claim_id) DO UPDATE SET
                source_id = excluded.source_id,
                claim_json = excluded.claim_json,
                verification_json = excluded.verification_json,
                updated_at = excluded.updated_at
            """,
            (
                str(claim["id"]),
                source_id,
                json.dumps(claim, ensure_ascii=False),
                json.dumps(verification, ensure_ascii=False) if verification else None,
                now,
            ),
        )
        self.conn.commit()

    def list_checkpoints(self) -> List[Dict[str, Any]]:
        rows = self.conn.execute("SELECT * FROM source_checkpoints ORDER BY updated_at DESC").fetchall()
        return [dict(r) for r in rows]

    def close(self) -> None:
        self.conn.close()


def detect_provider(requested: str) -> Tuple[str, Optional[str]]:
    """Resolve LLM provider from environment variables without any hardcoded credentials."""
    if requested == "dry-run":
        return "dry-run", None
    if requested != "auto":
        env_map = {
            "openai": "OPENAI_API_KEY",
            "anthropic": "ANTHROPIC_API_KEY",
            "gemini": "GEMINI_API_KEY",
        }
        env_name = env_map.get(requested)
        if not env_name:
            raise ValueError(f"Unsupported provider: {requested}")
        key = os.environ.get(env_name, "").strip()
        if not key:
            raise RuntimeError(f"Environment variable {env_name} is not set for provider={requested!r}.")
        return requested, key

    for prov, env_name in (
        ("anthropic", "ANTHROPIC_API_KEY"),
        ("openai", "OPENAI_API_KEY"),
        ("gemini", "GEMINI_API_KEY"),
    ):
        key = os.environ.get(env_name, "").strip()
        if key:
            return prov, key
    raise RuntimeError(
        "No LLM API key found in environment (checked ANTHROPIC_API_KEY, OPENAI_API_KEY, GEMINI_API_KEY). "
        "Pass --dry-run for deterministic offline execution."
    )


def call_llm_provider(
    provider: str,
    api_key: str,
    model: str,
    system_prompt: str,
    user_prompt: str,
    timeout: int = 90,
) -> str:
    """Minimal stdlib HTTP adapter for OpenAI, Anthropic, and Gemini REST APIs."""
    if provider == "openai":
        base_url = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        url = f"{base_url}/chat/completions"
        payload = {
            "model": model,
            "temperature": 0.0,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        return str(body["choices"][0]["message"]["content"])

    if provider == "anthropic":
        url = os.environ.get("ANTHROPIC_BASE_URL", "https://api.anthropic.com/v1/messages")
        payload = {
            "model": model,
            "max_tokens": 4096,
            "temperature": 0.0,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "x-api-key": api_key,
                "anthropic-version": "2023-06-01",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        blocks = body.get("content") or []
        return "".join(str(b.get("text") or "") for b in blocks if isinstance(b, dict))

    if provider == "gemini":
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"temperature": 0.0},
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8"))
        candidates = body.get("candidates") or []
        parts = candidates[0]["content"]["parts"]
        return "".join(str(p.get("text") or "") for p in parts if isinstance(p, dict))

    raise ValueError(f"Unsupported provider: {provider}")


def _extract_verbatim_dry_run_quote(raw_text: str) -> str:
    """Pick a real verbatim substring (40-220 chars) from raw_text for offline dry-run gate tests."""
    body = strip_archive_header(raw_text)
    for para in re.split(r"\n\s*\n+", body):
        cleaned = para.strip()
        if cleaned.startswith("#") or cleaned.startswith("![") or len(cleaned) < 40:
            continue
        # Preserve an exact contiguous slice directly from raw_text so verify_quotes passes exact match
        slice_len = min(len(cleaned), 200)
        candidate = cleaned[:slice_len].strip()
        if len(candidate) >= 20 and candidate in raw_text:
            return candidate
    fallback = body[:180].strip()
    return fallback if len(fallback) >= 10 else raw_text[:120].strip()


def _make_dry_run_extractor(
    source_meta: Dict[str, Any],
    raw_text: str,
) -> Callable[[str, str, int], str]:
    """Deterministic dry-run Stage 2 extractor that exercises real verbatim quote & schema gates."""
    sid = str(source_meta["id"])
    eid = str(source_meta["entity_id"])
    pub = str(source_meta.get("published_at") or "2026-01-01")[:10]
    if not re.match(r"^\d{4}(-\d{2}(-\d{2})?)?$", pub):
        pub = "2026-01-01"
    url = str(source_meta.get("original_url") or "https://openai.com/news/")
    quote = _extract_verbatim_dry_run_quote(raw_text)
    short_hash = hashlib.sha256(sid.encode("utf-8")).hexdigest()[:8]

    claim = {
        "id": f"clm_dryrun_{short_hash}",
        "entity_id": eid,
        "claim_type": "thesis",
        "topic_tags": ["scaling_laws", "foundation_models"],
        "made_at": pub,
        "target_deadline": "2027-12-31",
        "claim_summary_zh": f"【Dry-Run 模拟提取】源自 {sid} 的核心 AI 技术或战略论断。",
        "claim_summary_en": f"[Dry-Run Deterministic Extraction] Substantive AI technical or strategic thesis from {sid}.",
        "exact_quote": quote,
        "source_refs": [
            {
                "source_id": sid,
                "locator": "Dry-run excerpt (body paragraph)",
                "url": url,
            }
        ],
        "reasoning_summary_zh": "基于原始档案正文自动触发的 Stage 2 确定性抽样与逐字引用校验。",
        "reasoning_summary_en": "Deterministic Stage 2 dry-run extraction validating verbatim substring and schema gates against archived primary text.",
        "reasoning_premises": [
            "Primary archived document passed Stage 1 deterministic claim-density pre-filter."
        ],
        "certainty_tone": "probabilistic",
        "is_contrarian": False,
    }

    def _fn(_sys: str, _usr: str, _attempt: int) -> str:
        return json.dumps([claim], ensure_ascii=False)

    return _fn


def _make_dry_run_verification(
    claim: Dict[str, Any],
    source_meta: Dict[str, Any],
    as_of_date: str,
) -> Dict[str, Any]:
    url = str(source_meta.get("original_url") or "https://openai.com/news/")
    pub = str(source_meta.get("published_at") or as_of_date)[:10]
    if not re.match(r"^\d{4}(-\d{2}(-\d{2})?)?$", pub):
        pub = as_of_date
    return {
        "id": f"ver_{claim['id']}_{as_of_date.replace('-', '_')}",
        "claim_id": claim["id"],
        "as_of_date": as_of_date,
        "current_fact_zh": "Dry-run 模式下保留原始来源链接作为待人工/联网核验的基线事实占位。",
        "current_fact_en": "Dry-run deterministic pipeline check recording primary source provenance prior to live evidence retrieval.",
        "fact_evidence": [
            {
                "label": str(source_meta.get("title") or source_meta.get("id"))[:120],
                "url": url,
                "published_at": pub,
                "metric_or_excerpt": "Primary archived source registered for downstream Evidence-First web verification.",
                "source_quality_tier": "primary_official",
            }
        ],
        "verdict": "pending",
        "score": None,
        "gap_analysis_zh": "Dry-run 离线验证流程：等待 Stage 4 联网证据检索完成最终裁定。",
        "gap_analysis_en": "Offline dry-run verification placeholder awaiting live Stage 4 external evidence retrieval.",
        "gap_taxonomy": ["premature_to_judge"],
        "direction_right_timing_wrong": False,
        "confidence": 0.80,
        "review_status": "draft",
        "next_recheck_date": as_of_date,
        "verified_by": "batch_process_archive.py/dry_run",
    }


def load_archive_sources(raw_sources_paths: Sequence[Path]) -> List[Dict[str, Any]]:
    records: List[Dict[str, Any]] = []
    seen: set = set()
    for path in raw_sources_paths:
        if not path.exists():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        if not isinstance(data, list):
            continue
        for item in data:
            if not isinstance(item, dict) or not item.get("id"):
                continue
            sid = str(item["id"])
            if sid not in seen:
                seen.add(sid)
                records.append(item)
    return records


def process_batch_archive(
    raw_sources: Sequence[Dict[str, Any]],
    state_db_path: Path = DEFAULT_STATE_DB,
    output_dir: Optional[Path] = None,
    provider: str = "dry-run",
    model: Optional[str] = None,
    as_of_date: str = DEFAULT_AS_OF_DATE,
    max_retries: int = 2,
    limit: Optional[int] = None,
    force: bool = False,
    base_dir: Path = REPO_ROOT,
) -> Dict[str, Any]:
    """Execute resumable SQLite-checkpointed Stage 1 -> Stage 2 -> Stage 3 -> Stage 4 batch run."""
    dry_run = provider == "dry-run"
    resolved_provider, api_key = detect_provider(provider)
    resolved_model = model or ("deterministic-dry-run" if dry_run else DEFAULT_MODELS.get(resolved_provider, "default"))

    db = BatchCheckpointDB(state_db_path)
    run_id = f"run_{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}_{uuid.uuid4().hex[:6]}"
    db.start_run(run_id, resolved_provider, resolved_model, dry_run=dry_run)

    targets = list(raw_sources[:limit]) if (limit is not None and limit > 0) else list(raw_sources)
    counts = {
        "targeted": len(targets),
        "resumed_skipped": 0,
        "stage1_kept": 0,
        "stage1_skipped_noise": 0,
        "stage2_accepted_claims": 0,
        "stage2_quarantined_claims": 0,
        "stage4_verified_claims": 0,
        "errors": 0,
    }

    extracted_claims_all: List[Dict[str, Any]] = []
    claim_to_source_meta: Dict[str, Dict[str, Any]] = {}
    verifications_all: List[Dict[str, Any]] = []

    try:
        for src in targets:
            sid = str(src.get("id") or "<missing>")
            eid = str(src.get("entity_id") or "")
            chash = str(src.get("content_hash") or "")

            if not force and db.is_completed(sid, chash):
                counts["resumed_skipped"] += 1
                continue

            raw_file = resolve_raw_file(str(src.get("raw_text_path") or ""), base_dir=base_dir)
            if raw_file is None:
                counts["errors"] += 1
                db.upsert_checkpoint(
                    source_id=sid,
                    content_hash=chash,
                    entity_id=eid,
                    stage1_status="error",
                    stage1_score=0.0,
                    last_error=f"missing raw_text_path: {src.get('raw_text_path')}",
                )
                continue

            raw_text = raw_file.read_text(encoding="utf-8", errors="replace")

            # Stage 1: Signal/Noise Filter
            s1 = deterministic_prefilter(raw_text, source_meta=src)
            if s1["decision"] == "skipped_noise":
                counts["stage1_skipped_noise"] += 1
                db.upsert_checkpoint(
                    source_id=sid,
                    content_hash=chash,
                    entity_id=eid,
                    stage1_status="skipped_noise",
                    stage1_score=float(s1.get("signal_score", 0.0)),
                    stage2_status="skipped",
                    stage3_status="skipped",
                    stage4_status="skipped",
                )
                continue

            counts["stage1_kept"] += 1

            # Stage 2: Bilingual Extraction + Verbatim Quote Gate with Auto-Retry
            if dry_run:
                extractor_fn = _make_dry_run_extractor(src, raw_text)
            else:
                def extractor_fn(sys_p: str, usr_p: str, _attempt: int) -> str:
                    return call_llm_provider(
                        resolved_provider, api_key or "", resolved_model, sys_p, usr_p
                    )

            try:
                s2 = extract_claims_with_gate(
                    source_meta=src,
                    raw_text=raw_text,
                    extractor_fn=extractor_fn,
                    max_retries=max_retries,
                )
            except Exception as exc:
                counts["errors"] += 1
                db.upsert_checkpoint(
                    source_id=sid,
                    content_hash=chash,
                    entity_id=eid,
                    stage1_status="kept",
                    stage1_score=float(s1.get("signal_score", 0.0)),
                    stage2_status="error",
                    last_error=str(exc)[:400],
                )
                continue

            accepted = s2["accepted"]
            quarantined = s2["quarantined"]
            counts["stage2_accepted_claims"] += len(accepted)
            counts["stage2_quarantined_claims"] += len(quarantined)

            for clm in accepted:
                extracted_claims_all.append(clm)
                claim_to_source_meta[str(clm["id"])] = src

            db.upsert_checkpoint(
                source_id=sid,
                content_hash=chash,
                entity_id=eid,
                stage1_status="kept",
                stage1_score=float(s1.get("signal_score", 0.0)),
                stage2_status="done",
                accepted_claims=len(accepted),
                quarantined_claims=len(quarantined),
                stage3_status="pending",
                stage4_status="pending",
            )

        # Stage 3: Cross-Source Dedup & Stance-Flip Detection across newly extracted claims
        s3 = run_stage3(extracted_claims_all)
        deduped_claims = s3["claims"]

        # Stage 4: Evidence-First Verification + Deterministic Schema/URL/Taxonomy Gate
        verified_by_source: Dict[str, int] = {}
        for clm in deduped_claims:
            cid = str(clm["id"])
            src = claim_to_source_meta.get(cid, {})
            sid = str(src.get("id") or (clm.get("source_refs") or [{}])[0].get("source_id", ""))
            if dry_run:
                verif = _make_dry_run_verification(clm, src, as_of_date=as_of_date)
            else:
                # Provide primary source as baseline evidence anchor for live LLM verification
                anchor_ev = [
                    {
                        "label": src.get("title") or sid,
                        "url": src.get("original_url"),
                        "published_at": src.get("published_at"),
                        "metric_or_excerpt": clm.get("exact_quote", "")[:240],
                        "source_quality_tier": "primary_official",
                    }
                ]
                sp, up = build_stage4_prompt(clm, anchor_ev, as_of_date=as_of_date)
                raw_resp = call_llm_provider(resolved_provider, api_key or "", resolved_model, sp, up)
                verif = parse_stage4_response(raw_resp)

            chk = validate_verification(verif, claim=clm)
            if chk["passed"]:
                verifications_all.append(verif)
                verified_by_source[sid] = verified_by_source.get(sid, 0) + 1
                counts["stage4_verified_claims"] += 1
                db.save_claim_and_verification(sid, clm, verif)
            else:
                counts["errors"] += 1
                db.save_claim_and_verification(sid, clm, None)

        # Finalize checkpoints for processed sources
        for src in targets:
            sid = str(src.get("id") or "")
            chash = str(src.get("content_hash") or "")
            row = db.conn.execute(
                "SELECT * FROM source_checkpoints WHERE source_id = ?", (sid,)
            ).fetchone()
            if row and row["stage2_status"] == "done" and row["stage4_status"] != "done":
                db.upsert_checkpoint(
                    source_id=sid,
                    content_hash=chash,
                    entity_id=str(src.get("entity_id") or ""),
                    stage1_status=row["stage1_status"],
                    stage1_score=row["stage1_score"],
                    stage2_status="done",
                    accepted_claims=row["accepted_claims"],
                    quarantined_claims=row["quarantined_claims"],
                    stage3_status="done",
                    stage4_status="done",
                    verified_claims=verified_by_source.get(sid, 0),
                )

        batch_val = validate_verifications_batch(verifications_all, claims=deduped_claims) if verifications_all else {
            "total": 0, "passed": 0, "failed": 0
        }

        if output_dir is not None and deduped_claims:
            output_dir.mkdir(parents=True, exist_ok=True)
            (output_dir / f"{run_id}_claims.json").write_text(
                json.dumps(deduped_claims, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )
            (output_dir / f"{run_id}_verifications.json").write_text(
                json.dumps(verifications_all, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
            )

        summary = {
            "run_id": run_id,
            "provider": resolved_provider,
            "model": resolved_model,
            "dry_run": dry_run,
            "as_of_date": as_of_date,
            "state_db": str(state_db_path),
            "counts": counts,
            "stage3_dedup": {
                "input_claims": s3["input_count"],
                "output_claims": s3["output_count"],
                "merged_duplicates": s3["merged_duplicates_count"],
                "stance_flip_candidates": s3["stance_flip_candidate_count"],
            },
            "stage4_validation": {
                "total": batch_val["total"],
                "passed": batch_val["passed"],
                "failed": batch_val["failed"],
            },
        }
        db.finish_run(run_id, "completed", summary)
        return summary
    except Exception as exc:
        db.finish_run(run_id, "failed", {"error": str(exc)})
        raise
    finally:
        db.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Resumable SQLite-checkpointed batch 4-stage LLM extractor & verifier (REC-175)."
    )
    parser.add_argument(
        "--raw-sources",
        nargs="+",
        default=[str(REPO_ROOT / "archive" / "raw_sources_blogs.json")],
        help="One or more raw_sources JSON registries to process",
    )
    parser.add_argument("--state-db", default=str(DEFAULT_STATE_DB), help="SQLite checkpoint database path")
    parser.add_argument("--output-dir", default=str(DEFAULT_OUTPUT_DIR), help="Directory for batch output JSONs")
    parser.add_argument(
        "--provider",
        choices=["auto", "openai", "anthropic", "gemini", "dry-run"],
        default="auto",
        help="LLM provider (reads API key from env; pass --dry-run for deterministic offline mode)",
    )
    parser.add_argument("--model", help="Optional provider model override")
    parser.add_argument("--as-of-date", default=DEFAULT_AS_OF_DATE)
    parser.add_argument("--max-retries", type=int, default=2, help="Stage 2 quote-gate retry budget")
    parser.add_argument("--limit", type=int, default=25, help="Maximum sources to process per run")
    parser.add_argument("--force", action="store_true", help="Ignore prior SQLite checkpoints and reprocess")
    parser.add_argument("--dry-run", action="store_true", help="Run deterministic offline 4-stage pipeline")
    args = parser.parse_args()

    provider = "dry-run" if args.dry_run else args.provider
    src_paths = [Path(p) for p in args.raw_sources]
    raw_sources = load_archive_sources(src_paths)
    if not raw_sources:
        print(f"[WARN] No raw source records found in {args.raw_sources}", file=sys.stderr)
        return 0

    summary = process_batch_archive(
        raw_sources=raw_sources,
        state_db_path=Path(args.state_db),
        output_dir=Path(args.output_dir),
        provider=provider,
        model=args.model,
        as_of_date=args.as_of_date,
        max_retries=args.max_retries,
        limit=args.limit,
        force=args.force,
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))
    return 0 if summary["counts"]["errors"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
