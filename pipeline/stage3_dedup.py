#!/usr/bin/env python3
"""
stage3_dedup.py (REC-167) — Stage 3 Cross-Source Claim Deduplication & Stance-Flip Linker.

Capabilities:
  1. Bilingual (EN + ZH) TF-IDF vectorization & cosine similarity using Python stdlib only
     (word tokens + bigrams for Latin text, CJK character bigrams for Chinese text).
  2. Cross-source deduplication clustering: groups same-entity duplicate/near-duplicate
     claims across interviews, blogs, and X posts, merging `source_refs[]`, preserving the
     earliest `made_at`, unioning `topic_tags`, and assigning deterministic `dedup_group_id`.
  3. Chronological Stance-Flip Detection: flags candidate stance reversals for the same
     entity on overlapping topics via (a) explicit `supersedes_claim_id` links and
     (b) polarity/commitment reversal detection across chronologically ordered claim pairs.

Usage:
  python3 -m pipeline.stage3_dedup poc/us/claims.json poc/cn/claims.json
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any, Dict, Iterable, List, Optional, Sequence, Set, Tuple

EN_STOPWORDS: Set[str] = {
    "the", "and", "for", "that", "with", "this", "from", "will", "have", "are", "was",
    "were", "been", "being", "their", "they", "them", "into", "over", "more", "than",
    "most", "some", "such", "also", "only", "when", "what", "which", "while", "where",
    "would", "could", "should", "about", "after", "before", "between", "through", "under",
    "above", "within", "without", "because", "there", "these", "those", "very", "much",
    "many", "each", "other", "both", "same", "just", "even", "still", "like", "make",
    "made", "claim", "claimed", "argued", "stated", "predicted", "said",
}

AFFIRMATIVE_MARKERS: Tuple[str, ...] = (
    r"\bopen[- ]source\b",
    r"\bopen[- ]weight\b",
    r"\bcapped[- ]profit\b",
    r"\bnonprofit\b",
    r"\bpause\b",
    r"\bwill (?:replace|reach|achieve|invest|dedicate|commit|remain|stay)\b",
    r"\bdedicat(?:e|ing)\b",
    r"\bnever (?:go|close|abandon)\b",
    r"\bworth investing\b",
    r"\bstrong moat\b",
    r"坚持开源",
    r"永远开源",
    r"绝对不会闭源",
    r"回报封顶",
    r"承诺",
    r"看好",
    r"支持",
    r"必须",
)

NEGATIVE_OR_REVERSAL_MARKERS: Tuple[str, ...] = (
    r"\bclosed[- ]source\b",
    r"\bproprietary\b",
    r"\beliminat(?:e|ed|ing)\b",
    r"\babandon(?:ed|ing)?\b",
    r"\bdissolv(?:e|ed|ing)\b",
    r"\bscrap(?:ped|ping)?\b",
    r"\bfor[- ]profit\b",
    r"\bno (?:chance|commercial|viability|moat|standalone)\b",
    r"\bwon'?t\b|\bwill not\b|\bcannot\b|\bimpossible\b",
    r"\bexit(?:ed|ing)?\b",
    r"\bbubble\b|\bcrash\b",
    r"\brevers(?:e|ed|al)\b|\bpivot(?:ed|ing)?\b",
    r"闭源",
    r"取消",
    r"放弃",
    r"退出",
    r"清仓",
    r"泡沫",
    r"没有机会",
    r"没有商业",
    r"不可能",
    r"不会有",
    r"转向",
    r"不再",
)

OPPOSING_STANCE_PAIRS: Tuple[Tuple[str, str, str], ...] = (
    (r"open[- ]source|open[- ]weight|开源", r"closed[- ]source|proprietary|闭源", "open_vs_closed"),
    (r"capped[- ]profit|nonprofit|回报封顶|非营利", r"public benefit corporation|uncapped|for[- ]profit|取消.*封顶|商业化转型", "governance_model"),
    (r"pause|safety threshold|暂停训练|安全暂停", r"accelerate|remove.*pause|relax.*threshold|取消暂停|加速发布", "safety_threshold"),
    (r"bubble|crash|exit|no chance|泡沫|清仓|退出|没有机会", r"bullish|invest|long[- ]term value|看好|重仓|加注", "market_conviction"),
    (r"dedicated.*20%|superalignment|投入.*20%", r"dissolv|reallocate|disband|解散|取消配额", "resource_commitment"),
)


def tokenize_bilingual(text: str) -> List[str]:
    """Tokenize mixed EN/ZH text into normalized unigrams + EN bigrams + CJK bigrams."""
    if not text:
        return []
    lowered = text.lower()
    tokens: List[str] = []

    en_words = [
        w for w in re.findall(r"[a-z0-9]+(?:[-_][a-z0-9]+)*", lowered)
        if len(w) >= 2 and w not in EN_STOPWORDS
    ]
    tokens.extend(en_words)
    for i in range(len(en_words) - 1):
        tokens.append(f"{en_words[i]}_{en_words[i + 1]}")

    # Extract contiguous CJK blocks and emit character bigrams (effective stdlib Chinese TF-IDF)
    for block in re.findall(r"[\u4e00-\u9fff]+", text):
        if len(block) == 1:
            tokens.append(block)
        else:
            for i in range(len(block) - 1):
                tokens.append(block[i : i + 2])
    return tokens


def _claim_text_for_vector(claim: Dict[str, Any]) -> str:
    parts = [
        str(claim.get("claim_summary_en") or ""),
        str(claim.get("claim_summary_zh") or ""),
        str(claim.get("exact_quote") or ""),
        " ".join(str(t) for t in (claim.get("topic_tags") or [])),
    ]
    return " ".join(p for p in parts if p)


def build_tfidf_vectors(claims: Sequence[Dict[str, Any]]) -> List[Dict[str, float]]:
    """Compute L2-normalized TF-IDF vectors for a sequence of claims."""
    n = len(claims)
    if n == 0:
        return []

    docs_tokens: List[List[str]] = [tokenize_bilingual(_claim_text_for_vector(c)) for c in claims]
    df: Counter[str] = Counter()
    for toks in docs_tokens:
        for tok in set(toks):
            df[tok] += 1

    vectors: List[Dict[str, float]] = []
    for toks in docs_tokens:
        tf = Counter(toks)
        total = max(len(toks), 1)
        vec: Dict[str, float] = {}
        norm_sq = 0.0
        for tok, count in tf.items():
            # Smooth IDF so single-pair corpora still weight shared rare terms cleanly
            idf = math.log((n + 1.0) / (df[tok] + 1.0)) + 1.0
            weight = (count / total) * idf
            vec[tok] = weight
            norm_sq += weight * weight
        norm = math.sqrt(norm_sq) or 1.0
        vectors.append({k: v / norm for k, v in vec.items()})
    return vectors


def cosine_similarity(v1: Dict[str, float], v2: Dict[str, float]) -> float:
    if not v1 or not v2:
        return 0.0
    if len(v1) > len(v2):
        v1, v2 = v2, v1
    dot = sum(val * v2[k] for k, val in v1.items() if k in v2)
    return round(max(0.0, min(1.0, dot)), 6)


def topic_jaccard(tags_a: Iterable[str], tags_b: Iterable[str]) -> float:
    sa = {str(t).strip().lower() for t in tags_a if str(t).strip()}
    sb = {str(t).strip().lower() for t in tags_b if str(t).strip()}
    if not sa or not sb:
        return 0.0
    return round(len(sa & sb) / len(sa | sb), 6)


def _date_sort_key(date_str: Optional[str]) -> str:
    if not date_str:
        return "9999-99-99"
    s = str(date_str).strip()
    if re.match(r"^\d{4}$", s):
        return f"{s}-12-31"
    if re.match(r"^\d{4}-\d{2}$", s):
        return f"{s}-28"
    return s


def _parse_year_month(date_str: Optional[str]) -> Optional[int]:
    """Convert ISO partial/full date to approximate month index for window distance."""
    if not date_str:
        return None
    m = re.match(r"^(\d{4})(?:-(\d{2}))?", str(date_str).strip())
    if not m:
        return None
    year = int(m.group(1))
    month = int(m.group(2)) if m.group(2) else 6
    return year * 12 + month


def _has_opposing_polarity(text_a: str, text_b: str) -> Tuple[bool, Optional[str]]:
    """Check if two texts express contrasting stance polarity."""
    # 1. Explicit domain stance pair match
    for pos_pat, neg_pat, axis in OPPOSING_STANCE_PAIRS:
        a_pos = bool(re.search(pos_pat, text_a, re.IGNORECASE))
        a_neg = bool(re.search(neg_pat, text_a, re.IGNORECASE))
        b_pos = bool(re.search(pos_pat, text_b, re.IGNORECASE))
        b_neg = bool(re.search(neg_pat, text_b, re.IGNORECASE))
        if (a_pos and not a_neg and b_neg and not b_pos) or (a_neg and not a_pos and b_pos and not b_neg):
            return True, f"axis:{axis}"

    # 2. General affirmative vs negative/reversal marker polarity check
    a_aff = sum(1 for p in AFFIRMATIVE_MARKERS if re.search(p, text_a, re.IGNORECASE))
    a_neg = sum(1 for p in NEGATIVE_OR_REVERSAL_MARKERS if re.search(p, text_a, re.IGNORECASE))
    b_aff = sum(1 for p in AFFIRMATIVE_MARKERS if re.search(p, text_b, re.IGNORECASE))
    b_neg = sum(1 for p in NEGATIVE_OR_REVERSAL_MARKERS if re.search(p, text_b, re.IGNORECASE))

    a_score = a_aff - a_neg
    b_score = b_aff - b_neg
    if (a_score >= 1 and b_score <= -1) or (a_score <= -1 and b_score >= 1):
        return True, "polarity_inversion"

    return False, None


def _merge_source_refs(claims_cluster: Sequence[Dict[str, Any]]) -> List[Dict[str, Any]]:
    seen: Set[Tuple[str, str, str]] = set()
    merged: List[Dict[str, Any]] = []
    for claim in claims_cluster:
        for ref in claim.get("source_refs") or []:
            if not isinstance(ref, dict):
                continue
            key = (
                str(ref.get("source_id") or ""),
                str(ref.get("locator") or ""),
                str(ref.get("url") or ""),
            )
            if key not in seen:
                seen.add(key)
                merged.append(copy.deepcopy(ref))
    return merged


def deduplicate_claims(
    claims: Sequence[Dict[str, Any]],
    similarity_threshold: float = 0.45,
    min_topic_jaccard: float = 0.34,
    high_similarity_override: float = 0.65,
    max_month_gap: Optional[int] = 18,
) -> Dict[str, Any]:
    """
    Cluster and deduplicate same-entity claims across multiple raw sources.

    Two claims from the SAME entity are merged into one canonical record when:
      - Neither explicitly supersedes the other (`supersedes_claim_id`), AND
      - They do NOT exhibit opposing polarity (opposing pairs are reserved for stance-flip detection), AND
      - Either (`cosine >= similarity_threshold` AND `topic_jaccard >= min_topic_jaccard`)
        OR (`cosine >= high_similarity_override`), AND
      - Their `made_at` month distance is within `max_month_gap` (if both dates parse).
    """
    if not claims:
        return {
            "stage": "stage3_dedup",
            "input_count": 0,
            "output_count": 0,
            "merged_duplicates_count": 0,
            "dedup_groups": [],
            "claims": [],
        }

    vectors = build_tfidf_vectors(claims)
    n = len(claims)

    # Disjoint-set union for connected duplicate components
    parent = list(range(n))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    def union(a: int, b: int) -> None:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    pair_diagnostics: List[Dict[str, Any]] = []

    by_entity: Dict[str, List[int]] = defaultdict(list)
    for idx, c in enumerate(claims):
        by_entity[str(c.get("entity_id") or "")].append(idx)

    for entity_id, indices in by_entity.items():
        if len(indices) < 2:
            continue
        for pos_i in range(len(indices)):
            i = indices[pos_i]
            ci = claims[i]
            for pos_j in range(pos_i + 1, len(indices)):
                j = indices[pos_j]
                cj = claims[j]

                # Never merge explicit superseding claims
                if ci.get("supersedes_claim_id") == cj.get("id") or cj.get("supersedes_claim_id") == ci.get("id"):
                    continue

                cos = cosine_similarity(vectors[i], vectors[j])
                t_jac = topic_jaccard(ci.get("topic_tags") or [], cj.get("topic_tags") or [])

                if cos < similarity_threshold:
                    continue
                if cos < high_similarity_override and t_jac < min_topic_jaccard:
                    continue

                if max_month_gap is not None:
                    mi = _parse_year_month(ci.get("made_at"))
                    mj = _parse_year_month(cj.get("made_at"))
                    if mi is not None and mj is not None and abs(mi - mj) > max_month_gap:
                        continue

                # Avoid merging genuine stance flips into duplicates
                text_i = f"{ci.get('claim_summary_en', '')} {ci.get('claim_summary_zh', '')}"
                text_j = f"{cj.get('claim_summary_en', '')} {cj.get('claim_summary_zh', '')}"
                is_opposing, _ = _has_opposing_polarity(text_i, text_j)
                if is_opposing:
                    continue

                union(i, j)
                pair_diagnostics.append(
                    {
                        "entity_id": entity_id,
                        "claim_a": ci.get("id"),
                        "claim_b": cj.get("id"),
                        "cosine_similarity": cos,
                        "topic_jaccard": t_jac,
                    }
                )

    clusters: Dict[int, List[int]] = defaultdict(list)
    for idx in range(n):
        clusters[find(idx)].append(idx)

    canonical_claims: List[Dict[str, Any]] = []
    dedup_groups: List[Dict[str, Any]] = []
    merged_count = 0

    for root_idx in sorted(clusters.keys()):
        member_indices = clusters[root_idx]
        members = [claims[i] for i in member_indices]
        # Order chronologically by earliest made_at, tie-breaking on claim id
        members_sorted = sorted(members, key=lambda c: (_date_sort_key(c.get("made_at")), str(c.get("id"))))
        primary = copy.deepcopy(members_sorted[0])

        if len(members_sorted) > 1:
            merged_count += len(members_sorted) - 1
            all_ids = [str(m.get("id")) for m in members_sorted]
            group_digest = hashlib.sha256("|".join(all_ids).encode("utf-8")).hexdigest()[:10]
            group_id = f"ddg_{primary.get('entity_id', 'ent')}_{group_digest}"
            primary["dedup_group_id"] = group_id
            primary["source_refs"] = _merge_source_refs(members_sorted)

            # Union topic_tags while preserving order
            tag_list: List[str] = []
            seen_tags: Set[str] = set()
            for m in members_sorted:
                for t in m.get("topic_tags") or []:
                    if t not in seen_tags:
                        seen_tags.add(t)
                        tag_list.append(t)
            primary["topic_tags"] = tag_list

            # Keep richest reasoning_premises (union unique premises preserving order)
            prem_list: List[str] = []
            seen_prem: Set[str] = set()
            for m in members_sorted:
                for p in m.get("reasoning_premises") or []:
                    norm_p = p.strip().lower()
                    if norm_p not in seen_prem:
                        seen_prem.add(norm_p)
                        prem_list.append(p)
            primary["reasoning_premises"] = prem_list

            dedup_groups.append(
                {
                    "dedup_group_id": group_id,
                    "entity_id": primary.get("entity_id"),
                    "canonical_claim_id": primary.get("id"),
                    "merged_claim_ids": all_ids[1:],
                    "earliest_made_at": primary.get("made_at"),
                    "total_source_refs": len(primary["source_refs"]),
                }
            )

        canonical_claims.append(primary)

    return {
        "stage": "stage3_dedup",
        "input_count": n,
        "output_count": len(canonical_claims),
        "merged_duplicates_count": merged_count,
        "dedup_groups": dedup_groups,
        "matched_pairs": pair_diagnostics,
        "claims": canonical_claims,
    }


def detect_stance_flips(
    claims: Sequence[Dict[str, Any]],
    min_topic_overlap: int = 1,
    min_similarity: float = 0.08,
) -> List[Dict[str, Any]]:
    """
    Detect chronological stance-flip candidate pairs for the same entity.

    Combines:
      1. Explicit `supersedes_claim_id` references (confidence = 0.95)
      2. Automated same-entity, overlapping-topic chronological polarity reversals
         (`earlier.made_at < later.made_at`, opposing stance axis or polarity inversion)
    Returns records conforming to `StanceFlipRecord` in `scorecard_snapshots.schema.json`.
    """
    if not claims:
        return []

    claim_by_id: Dict[str, Dict[str, Any]] = {str(c.get("id")): c for c in claims if c.get("id")}
    vectors = build_tfidf_vectors(claims)
    vec_by_id: Dict[str, Dict[str, float]] = {
        str(c.get("id")): vectors[idx] for idx, c in enumerate(claims) if c.get("id")
    }

    flips: List[Dict[str, Any]] = []
    seen_pairs: Set[Tuple[str, str]] = set()

    # 1. Explicit supersedes_claim_id linkage
    for later in claims:
        prior_id = later.get("supersedes_claim_id")
        if not prior_id or str(prior_id) not in claim_by_id:
            continue
        earlier = claim_by_id[str(prior_id)]
        pair_key = (str(earlier["id"]), str(later["id"]))
        if pair_key in seen_pairs:
            continue
        seen_pairs.add(pair_key)

        shared_tags = [
            t for t in (later.get("topic_tags") or [])
            if t in set(earlier.get("topic_tags") or [])
        ]
        primary_tag = shared_tags[0] if shared_tags else (later.get("topic_tags") or ["general"])[0]
        flips.append(
            {
                "entity_id": later.get("entity_id"),
                "topic_tag": primary_tag,
                "earlier_claim_id": earlier["id"],
                "later_claim_id": later["id"],
                "earlier_made_at": earlier.get("made_at"),
                "flip_date": later.get("made_at"),
                "detection_method": "explicit_supersedes_claim_id",
                "confidence": 0.95,
                "summary_en": f"Explicitly updates/reverses earlier stance ({earlier['id']} -> {later['id']}) on {primary_tag}.",
                "summary_zh": f"明确更新/反转此前关于 {primary_tag} 的立场（{earlier['id']} -> {later['id']}）。",
            }
        )

    # 2. Heuristic chronological polarity opposition within same entity + overlapping topic
    by_entity: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for c in claims:
        by_entity[str(c.get("entity_id") or "")].append(c)

    for entity_id, ent_claims in by_entity.items():
        if len(ent_claims) < 2:
            continue
        ordered = sorted(ent_claims, key=lambda c: (_date_sort_key(c.get("made_at")), str(c.get("id"))))
        for i in range(len(ordered)):
            earlier = ordered[i]
            for j in range(i + 1, len(ordered)):
                later = ordered[j]
                if _date_sort_key(earlier.get("made_at")) >= _date_sort_key(later.get("made_at")):
                    continue
                pair_key = (str(earlier["id"]), str(later["id"]))
                if pair_key in seen_pairs:
                    continue

                shared_tags = [
                    t for t in (earlier.get("topic_tags") or [])
                    if t in set(later.get("topic_tags") or [])
                ]
                if len(shared_tags) < min_topic_overlap:
                    continue

                cos = cosine_similarity(
                    vec_by_id.get(str(earlier["id"]), {}),
                    vec_by_id.get(str(later["id"]), {}),
                )
                if cos < min_similarity:
                    continue

                text_early = f"{earlier.get('claim_summary_en', '')} {earlier.get('claim_summary_zh', '')} {earlier.get('exact_quote', '')}"
                text_late = f"{later.get('claim_summary_en', '')} {later.get('claim_summary_zh', '')} {later.get('exact_quote', '')}"
                is_flip, reason = _has_opposing_polarity(text_early, text_late)
                if not is_flip:
                    continue

                seen_pairs.add(pair_key)
                primary_tag = shared_tags[0]
                confidence = 0.80 if (reason and reason.startswith("axis:")) else 0.65
                flips.append(
                    {
                        "entity_id": entity_id,
                        "topic_tag": primary_tag,
                        "earlier_claim_id": earlier["id"],
                        "later_claim_id": later["id"],
                        "earlier_made_at": earlier.get("made_at"),
                        "flip_date": later.get("made_at"),
                        "detection_method": f"chronological_polarity_{reason}",
                        "similarity": cos,
                        "confidence": confidence,
                        "summary_en": f"Potential stance reversal on '{primary_tag}' between {earlier.get('made_at')} ({earlier['id']}) and {later.get('made_at')} ({later['id']}).",
                        "summary_zh": f"检测到在 {primary_tag} 议题上可能存在立场反转：{earlier.get('made_at')}（{earlier['id']}）-> {later.get('made_at')}（{later['id']}）。",
                    }
                )

    return flips


def run_stage3(
    claims: Sequence[Dict[str, Any]],
    similarity_threshold: float = 0.45,
    min_topic_jaccard: float = 0.34,
) -> Dict[str, Any]:
    """Run complete Stage 3 deduplication + chronological stance-flip detection."""
    dedup_res = deduplicate_claims(
        claims=claims,
        similarity_threshold=similarity_threshold,
        min_topic_jaccard=min_topic_jaccard,
    )
    flips = detect_stance_flips(dedup_res["claims"])
    dedup_res["stance_flip_candidates"] = flips
    dedup_res["stance_flip_candidate_count"] = len(flips)
    return dedup_res


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Stage 3: Cross-source claim deduplication & stance-flip detection."
    )
    parser.add_argument("claims_files", nargs="+", help="One or more claims.json files")
    parser.add_argument("--threshold", type=float, default=0.45, help="TF-IDF cosine merge threshold")
    parser.add_argument("--output", help="Optional path to save Stage 3 JSON report")
    args = parser.parse_args()

    all_claims: List[Dict[str, Any]] = []
    for fpath in args.claims_files:
        p = Path(fpath)
        if not p.exists():
            print(f"ERROR: file not found: {p}", file=sys.stderr)
            return 2
        data = json.loads(p.read_text(encoding="utf-8"))
        if isinstance(data, list):
            all_claims.extend(data)

    report = run_stage3(all_claims, similarity_threshold=args.threshold)
    print(
        f"[Stage 3 Dedup] input={report['input_count']} -> output={report['output_count']} "
        f"| merged_duplicates={report['merged_duplicates_count']} "
        f"| stance_flip_candidates={report['stance_flip_candidate_count']}"
    )
    for g in report["dedup_groups"]:
        print(f"  [MERGE] {g['dedup_group_id']}: {g['canonical_claim_id']} <- {g['merged_claim_ids']}")
    for fl in report["stance_flip_candidates"]:
        print(
            f"  [FLIP?] {fl['entity_id']} ({fl['topic_tag']}): "
            f"{fl['earlier_claim_id']} -> {fl['later_claim_id']} ({fl['detection_method']})"
        )

    if args.output:
        out = Path(args.output)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return 0


if __name__ == "__main__":
    sys.exit(main())
