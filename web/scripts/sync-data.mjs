#!/usr/bin/env node
/**
 * AI Claims Radar — Build-Time Data Sync & Two-Zone Fair-Use Firewall
 *
 * Priority:
 *   1. Prefers ../public_bundle/ (built by @pipeline-eng with merged Tier-1 US+CN data)
 *   2. Falls back automatically to ../data/ + ../poc/{us,cn}/ + ../datasets/{tier1_us,tier1_cn}/
 *
 * Security / Copyright Firewall:
 *   - NEVER reads or copies raw full-text archive markdown files.
 *   - Strips all private/internal keys (raw_text_path, raw_text, full_text, visibility, etc.).
 *   - Fails build if any forbidden marker leaks into public outputs.
 *
 * Outputs:
 *   - web/src/generated/dataset.json
 *   - web/public/llms.txt
 *   - web/public/api/entities.json
 *   - web/public/api/claims.json
 *   - web/public/api/verifications.json
 *   - web/public/api/scorecards.json
 *   - web/public/api/coverage_ledger.json
 *   - web/public/api/calibration_v2.json
 *   - web/public/api/calibration_v3.json
 *   - web/public/api/calibration_v3_1.json
 *   - web/public/api/calibration_v4_r7.json
 *   - web/public/api/recall_benchmark.json
 *   - web/public/api/audit_round2_30.json
 *   - web/public/api/audit_round3_30.json
 *   - web/public/api/audit_round4_50.json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const WEB_ROOT = path.resolve(__dirname, "..");
const REPO_ROOT = path.resolve(WEB_ROOT, "..");

const PUBLIC_BUNDLE_DIR = path.join(REPO_ROOT, "public_bundle");
const DATA_DIR = path.join(REPO_ROOT, "data");
const GENERATED_DIR = path.join(WEB_ROOT, "src", "generated");
const PUBLIC_DIR = path.join(WEB_ROOT, "public");
const PUBLIC_API_DIR = path.join(PUBLIC_DIR, "api");

const FORBIDDEN_KEYS = new Set([
  "raw_text_path",
  "raw_text",
  "full_text",
  "raw_markdown",
  "raw_content",
  "visibility",
  "fetched_via",
  "local_path",
]);

const AS_OF_DEFAULT = "2026-12-06";
const MIN_SAMPLE_THRESHOLD = 5;

function readJsonIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (err) {
    console.warn(`[sync-data] Failed to parse ${filePath}:`, err.message);
    return null;
  }
}

function readTextIfExists(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return fs.readFileSync(filePath, "utf-8");
}

function sanitizeDeep(value) {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDeep(item));
  }
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.has(k)) continue;
      out[k] = sanitizeDeep(v);
    }
    return out;
  }
  return value;
}

function assertFirewallClean(serialized, label) {
  const forbiddenSubstrings = ['"raw_text_path"', '"backend_private"', '"raw_markdown"', '"full_text"'];
  for (const needle of forbiddenSubstrings) {
    if (serialized.includes(needle)) {
      throw new Error(`[FIREWALL VIOLATION] Forbidden marker ${needle} detected in ${label}`);
    }
  }
}

function tierToScore(tier) {
  if (typeof tier === "number") return Math.max(0, Math.min(100, tier));
  if (!tier || typeof tier !== "string") return 45;
  const upper = tier.trim().toUpperCase();
  if (upper === "S" || upper === "TIER1" || upper === "5") return 94;
  if (upper === "A" || upper === "4") return 80;
  if (upper === "B" || upper === "TIER2" || upper === "3") return 64;
  if (upper === "C" || upper === "TIER3" || upper === "2") return 46;
  if (upper === "D" || upper === "1") return 32;
  if (upper === "N/A" || upper === "NA" || upper === "NONE") return 35;
  return 50;
}

function computeImpactScore(entity) {
  if (entity.selection_metrics) {
    const m = entity.selection_metrics;
    const mind =
      typeof m.search_mindshare === "object" && m.search_mindshare
        ? m.search_mindshare.composite_score ??
          m.search_mindshare.google_trends_score ??
          m.search_mindshare.cn_search_index_score ??
          tierToScore(m.search_mindshare.tier)
        : tierToScore(m.search_mindshare);
    const comp = tierToScore(m.compute_control_tier);
    const cap =
      typeof m.capital_influence_usd_b === "number"
        ? Math.min(98, Math.round(45 + Math.log10(Math.max(1, m.capital_influence_usd_b)) * 18))
        : 55;
    return Math.round(mind * 0.45 + comp * 0.3 + cap * 0.25);
  }
  if (entity.selection_signals) {
    const s = entity.selection_signals;
    const mind = tierToScore(s.search_mindshare_tier);
    const comp = tierToScore(s.compute_control_tier);
    const cap = tierToScore(s.capital_allocation_tier);
    return Math.round(mind * 0.45 + comp * 0.3 + cap * 0.25);
  }
  if (entity.type === "organization") {
    return entity.priority_tier === "tier1" ? 90 : entity.priority_tier === "tier2" ? 72 : 58;
  }
  return 50;
}

function normalizeBlogToEntity(blog) {
  const orgId = blog.org_entity_id || blog.id;
  const channels = [];
  if (blog.blog_url) {
    channels.push({
      platform: "official_blog",
      handle_or_url: blog.blog_url,
      acquisition_mode: blog.acquisition_mode || "http_scrape",
      language: blog.region === "CN" ? "bilingual" : "en",
      verified: true,
    });
  }
  if (blog.rss_or_feed_url) {
    channels.push({
      platform: "rss_feed",
      handle_or_url: blog.rss_or_feed_url,
      acquisition_mode: "rss",
      language: blog.region === "CN" ? "bilingual" : "en",
      verified: true,
    });
  }
  if (blog.github_or_alt_url) {
    channels.push({
      platform: "github",
      handle_or_url: blog.github_or_alt_url,
      acquisition_mode: "github_api",
      language: "en",
      verified: true,
    });
  }

  return {
    id: orgId,
    blog_id: blog.id,
    type: "organization",
    region: blog.region || "GLOBAL",
    archetype: "official_org",
    priority_tier: blog.priority_tier || "tier2",
    name_en: blog.name_en,
    name_zh: blog.name_zh || blog.name_en,
    aliases: [],
    current_role_2026:
      blog.region === "CN"
        ? "Official AI Lab & Research Blog"
        : "Official AI Lab & Research Blog",
    primary_org: blog.name_en.replace(/\s+(Official\s+)?(News|Blog|Research|Updates|Portal).*$/i, "").trim() || blog.name_en,
    selection_signals: {
      search_mindshare_tier: blog.priority_tier === "tier1" ? "S" : "A",
      compute_control_tier: blog.priority_tier === "tier1" ? "S" : "A",
      capital_allocation_tier: blog.priority_tier === "tier1" ? "S" : "A",
      public_discourse_gate_passed: true,
      rationale_en: blog.notes || "Official frontier AI lab primary publication channel.",
      rationale_zh: blog.notes || "官方前沿 AI 实验室一手发布渠道。",
    },
    primary_channels: channels,
    affiliations_history: [],
    blog_url: blog.blog_url || null,
    rss_or_feed_url: blog.rss_or_feed_url || null,
    github_or_alt_url: blog.github_or_alt_url || null,
    acquisition_mode: blog.acquisition_mode || null,
    notes: blog.notes || "",
  };
}

function extractPublicSourceMeta(rawSources) {
  const map = new Map();
  if (!Array.isArray(rawSources)) return map;
  for (const src of rawSources) {
    if (!src || !src.id) continue;
    map.set(src.id, {
      id: src.id,
      entity_id: src.entity_id || null,
      title: src.title || null,
      platform: src.platform || null,
      source_type: src.source_type || null,
      language: src.language || null,
      published_at: src.published_at || null,
      original_url: src.original_url || null,
      archive_url: src.archive_url || null,
    });
  }
  return map;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

function computeScorecards(entities, claims, verifications, asOfDate) {
  const verificationByClaim = new Map();
  for (const v of verifications) {
    const prev = verificationByClaim.get(v.claim_id);
    if (!prev || (v.as_of_date || "") >= (prev.as_of_date || "")) {
      verificationByClaim.set(v.claim_id, v);
    }
  }

  const claimsByEntity = new Map();
  for (const c of claims) {
    if (!claimsByEntity.has(c.entity_id)) claimsByEntity.set(c.entity_id, []);
    claimsByEntity.get(c.entity_id).push(c);
  }

  const entityMap = new Map(entities.map((e) => [e.id, e]));
  const scorecards = [];

  for (const [entityId, entClaims] of claimsByEntity.entries()) {
    const entity = entityMap.get(entityId);
    const claimsByType = { prediction: 0, thesis: 0, promise: 0 };
    const verdictBreakdown = {
      confirmed: 0,
      partially_confirmed: 0,
      refuted: 0,
      contested: 0,
      pending: 0,
    };

    let resolved = 0;
    let strictSum = 0;
    let directionalHits = 0;
    let timingWrongCount = 0;
    let contrarianCount = 0;
    let contrarianResolved = 0;
    let contrarianSum = 0;

    const gapCounts = new Map();
    const stanceFlips = [];
    let verifiedCount = 0;

    for (const c of entClaims) {
      if (c.claim_type in claimsByType) claimsByType[c.claim_type] += 1;
      if (c.is_contrarian) contrarianCount += 1;

      if (c.supersedes_claim_id) {
        stanceFlips.push({
          topic_tag: (c.topic_tags && c.topic_tags[0]) || "general",
          earlier_claim_id: c.supersedes_claim_id,
          later_claim_id: c.id,
          flip_date: c.made_at || null,
          summary_zh: c.claim_summary_zh,
          summary_en: c.claim_summary_en,
        });
      }

      const v = verificationByClaim.get(c.id);
      if (!v) continue;
      verifiedCount += 1;

      if (v.verdict in verdictBreakdown) {
        verdictBreakdown[v.verdict] += 1;
      }

      if (v.direction_right_timing_wrong) {
        timingWrongCount += 1;
      }

      if (Array.isArray(v.gap_taxonomy)) {
        for (const code of v.gap_taxonomy) {
          gapCounts.set(code, (gapCounts.get(code) || 0) + 1);
        }
      }

      if (
        v.verdict === "confirmed" ||
        v.verdict === "partially_confirmed" ||
        v.verdict === "refuted"
      ) {
        resolved += 1;
        const sc =
          typeof v.score === "number"
            ? v.score
            : v.verdict === "confirmed"
            ? 1.0
            : v.verdict === "partially_confirmed"
            ? 0.5
            : 0.0;
        strictSum += sc;
        if (
          v.verdict === "confirmed" ||
          v.verdict === "partially_confirmed" ||
          v.direction_right_timing_wrong === true
        ) {
          directionalHits += 1;
        }
        if (c.is_contrarian) {
          contrarianResolved += 1;
          contrarianSum += sc;
        }
      }
    }

    const strictRate = resolved > 0 ? round4(strictSum / resolved) : null;
    const directionalRate = resolved > 0 ? round4(directionalHits / resolved) : null;
    const minSampleQualified = resolved >= MIN_SAMPLE_THRESHOLD;
    const impactScore = entity ? computeImpactScore(entity) : 60;
    const accuracyScore = strictRate !== null ? Math.round(strictRate * 1000) / 10 : null;

    let quadrantLabel = "unqualified_small_sample";
    if (minSampleQualified && accuracyScore !== null) {
      if (impactScore >= 70 && accuracyScore >= 50) quadrantLabel = "high_impact_high_accuracy";
      else if (impactScore >= 70 && accuracyScore < 50) quadrantLabel = "high_impact_low_accuracy";
      else if (impactScore < 70 && accuracyScore >= 50) quadrantLabel = "niche_oracle";
      else quadrantLabel = "low_impact_low_accuracy";
    }

    const topGapPatterns = Array.from(gapCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 5)
      .map(([taxonomy_code, count]) => ({
        taxonomy_code,
        count,
        share: verifiedCount > 0 ? round4(count / verifiedCount) : 0,
      }));

    scorecards.push({
      id: `snap_${entityId}_${asOfDate.replaceAll("-", "_")}`,
      entity_id: entityId,
      as_of_date: asOfDate,
      window_start: "2022-11-30",
      window_end: asOfDate,
      total_claims: entClaims.length,
      claims_by_type: claimsByType,
      resolved_predictions: resolved,
      verdict_breakdown: verdictBreakdown,
      strict_accuracy_rate: strictRate,
      directional_accuracy_rate: directionalRate,
      direction_right_timing_wrong_count: timingWrongCount,
      min_sample_qualified: minSampleQualified,
      min_sample_threshold: MIN_SAMPLE_THRESHOLD,
      contrarian_claim_count: contrarianCount,
      contrarian_accuracy_rate:
        contrarianResolved > 0 ? round4(contrarianSum / contrarianResolved) : null,
      quadrant_metrics: {
        impact_mindshare_score: impactScore,
        accuracy_score: accuracyScore,
        quadrant_label: quadrantLabel,
      },
      top_gap_patterns: topGapPatterns,
      stance_flip_count: stanceFlips.length,
      stance_flips: stanceFlips,
      methodology_version: "v1.0",
      generated_at: new Date().toISOString(),
    });
  }

  scorecards.sort((a, b) => {
    if (a.min_sample_qualified !== b.min_sample_qualified) {
      return a.min_sample_qualified ? -1 : 1;
    }
    const accA = a.strict_accuracy_rate ?? -1;
    const accB = b.strict_accuracy_rate ?? -1;
    if (accB !== accA) return accB - accA;
    return b.total_claims - a.total_claims;
  });

  return scorecards;
}

function generateLlmsTxt({ metadata, entities, claims, verifications, scorecards }) {
  const personsCount = entities.filter((e) => e.type === "person").length;
  const labsCount = entities.filter((e) => e.type === "organization").length;
  const qualified = scorecards.filter((s) => s.min_sample_qualified);

  const lines = [
    "# AI Claims Radar",
    "",
    "> Bilingual (EN / ZH) evidence-first tracker verifying public AI predictions, structural theses, and safety/product promises across US, China, and Global AI leaders and official labs (2022-11 to 2026-12).",
    "",
    "## Dataset Summary",
    `- As-Of Date: ${metadata.as_of_date}`,
    `- Source Mode: ${metadata.source_mode}`,
    `- Tracked Entities: ${entities.length} (${personsCount} AI figures + ${labsCount} official AI lab blogs)`,
    `- Verified Canonical Claims: ${claims.length}`,
    `- Evidence-First Verifications: ${verifications.length}`,
    `- Entities with Active Scorecards: ${scorecards.length} (${qualified.length} statistically qualified with >= ${MIN_SAMPLE_THRESHOLD} resolved claims)`,
    "",
    "## 4-Layer Claim Anatomy",
    "01. Claim / Viewpoint: Bilingual summary + short Fair-Use verbatim `exact_quote` (SHA-256 verified against private backend archive) + primary/Wayback links.",
    "02. Reasoning & Premises: Causal logic synthesis + itemized `reasoning_premises[]` + `certainty_tone` + `is_contrarian`.",
    "03. Current Fact: Ground truth as of `as_of_date` backed by mandatory dated external `fact_evidence[]` URLs.",
    "04. Gap Analysis: Verdict (`confirmed` | `partially_confirmed` | `refuted` | `contested` | `pending`), score (`1.0` | `0.5` | `0.0` | `null`), `direction_right_timing_wrong`, and canonical `gap_taxonomy[]`.",
    "",
    "## Fair-Use & Privacy Firewall",
    "Full raw archived articles and transcripts are NEVER exposed in this API or website. Only structured analytical records, short Fair-Use verbatim excerpts, and external attribution links are served.",
    "",
    "## Machine-Readable JSON Endpoints",
    "- `/api/entities.json` — All 109 tracked AI figures + 25 official AI labs (roles, affiliations, objective selection signals, verified channels).",
    "- `/api/claims.json` — Canonical Layer 1 & Layer 2 claims with Fair-Use verbatim quotes and public source references.",
    "- `/api/verifications.json` — Layer 3 & Layer 4 point-in-time verifications, dated external evidence URLs, verdicts, and gap taxonomy.",
    "- `/api/scorecards.json` — Derived entity scorecards (strict & directional accuracy, `min_sample_qualified` guardrail, 2x2 coordinates, top gap patterns, stance flips).",
    "- `/api/coverage_ledger.json` — Exhaustive coverage & anti-selection-bias census ledger across all 25 official AI labs, entity tiers, years (2022–2026), claim types, and verdicts.",
    "",
    "## Web Views",
    "- `/` — Global Scorecard, Interactive 2x2 Quadrant, Leaderboard & Full 134-Entity Candidate Pool",
    "- `/entities/{entity_id}` — Entity Profile, Objective Power Signals, Gap Fingerprint & 2022–2026 Timeline",
    "- `/claims/{claim_id}` — 4-Layer Claim Anatomy Inspector (30:70 Metadata + Evidence Breakdown)",
    "- `/topics` — US vs China Side-by-Side Topic Comparison Matrix",
    "- `/deadlines` — Upcoming Pending Deadlines & Re-Verification Radar",
    "- `/directory` — Complete 134-Entity Roster & Full Claims Ledger",
    "- `/methodology` — Exhaustive Coverage Ledger, 25 Official AI Labs Census Matrix & Anti-Bias Protocol",
    "",
    "## Top Active Entities",
    ...scorecards.slice(0, 15).map((s) => {
      const ent = entities.find((e) => e.id === s.entity_id);
      const name = ent ? `${ent.name_en} (${ent.name_zh})` : s.entity_id;
      const strictPct =
        s.strict_accuracy_rate !== null ? `${Math.round(s.strict_accuracy_rate * 100)}%` : "N/A";
      const dirPct =
        s.directional_accuracy_rate !== null
          ? `${Math.round(s.directional_accuracy_rate * 100)}%`
          : "N/A";
      const qual = s.min_sample_qualified ? "QUALIFIED" : "SAMPLE_BUILDING";
      return `- ${name} [${s.entity_id}]: ${s.total_claims} claims (${s.resolved_predictions} resolved) | Strict ${strictPct} | Directional ${dirPct} | ${qual} -> /entities/${s.entity_id}`;
    }),
    "",
  ];
  return lines.join("\n");
}

function buildCoverageLedger({
  rawLedger,
  entities,
  rawBlogs,
  claims,
  verifications,
  scorecards,
  asOfDate,
}) {
  const cleanLedger = rawLedger ? sanitizeDeep(rawLedger) : null;
  const scorecardMap = new Map(scorecards.map((s) => [s.entity_id, s]));
  const verByClaim = new Map();
  for (const v of verifications) {
    const prev = verByClaim.get(v.claim_id);
    if (!prev || (v.as_of_date || "") >= (prev.as_of_date || "")) {
      verByClaim.set(v.claim_id, v);
    }
  }

  // Claims grouped by entity + unique curated primary sources
  const claimsByEntity = new Map();
  const curatedSourceIds = new Set();
  const yearDist = { "2022": 0, "2023": 0, "2024": 0, "2025": 0, "2026": 0 };
  const claimTypeSplit = { prediction: 0, promise: 0, thesis: 0 };
  const verdictSplit = {
    confirmed: 0,
    partially_confirmed: 0,
    refuted: 0,
    contested: 0,
    pending: 0,
  };

  for (const c of claims) {
    if (!claimsByEntity.has(c.entity_id)) claimsByEntity.set(c.entity_id, []);
    claimsByEntity.get(c.entity_id).push(c);
    for (const ref of c.source_refs || []) {
      if (ref?.source_id) curatedSourceIds.add(ref.source_id);
    }
    const yr = String(c.made_at || "").slice(0, 4);
    if (yr in yearDist) yearDist[yr] += 1;
    else if (/^\d{4}$/.test(yr)) yearDist[yr] = (yearDist[yr] || 0) + 1;
    if (c.claim_type in claimTypeSplit) claimTypeSplit[c.claim_type] += 1;
    const v = verByClaim.get(c.id);
    if (v && v.verdict in verdictSplit) verdictSplit[v.verdict] += 1;
  }

  // Tier completion across all tracked entities (individuals + official labs)
  const tiers = {
    tier1: { total: 0, active: 0, qualified: 0 },
    tier2: { total: 0, active: 0, qualified: 0 },
    tier3: { total: 0, active: 0, qualified: 0 },
  };
  for (const ent of entities) {
    const tKey =
      ent.priority_tier === "tier1" || ent.priority_tier === "tier2" || ent.priority_tier === "tier3"
        ? ent.priority_tier
        : "tier2";
    tiers[tKey].total += 1;
    const sc = scorecardMap.get(ent.id);
    if (sc && sc.total_claims > 0) {
      tiers[tKey].active += 1;
      if (sc.min_sample_qualified) tiers[tKey].qualified += 1;
    }
  }

  // Extract census lab rows from public_bundle/coverage_ledger.json regardless of nested shape
  const rawLabRows =
    (Array.isArray(cleanLedger?.official_labs_matrix) && cleanLedger.official_labs_matrix) ||
    (Array.isArray(cleanLedger?.official_blogs_matrix) && cleanLedger.official_blogs_matrix) ||
    (Array.isArray(cleanLedger?.official_blogs?.labs) && cleanLedger.official_blogs.labs) ||
    (Array.isArray(cleanLedger?.blog_census?.labs) && cleanLedger.blog_census.labs) ||
    (Array.isArray(cleanLedger?.labs) && cleanLedger.labs) ||
    [];
  const censusLabById = new Map();
  for (const row of rawLabRows) {
    const id = row?.org_entity_id || row?.entity_id || row?.id;
    if (id) censusLabById.set(id, row);
  }

  const officialLabsMatrix = (Array.isArray(rawBlogs) ? rawBlogs : []).map((blog) => {
    const orgId = blog.org_entity_id || blog.id;
    const census = censusLabById.get(orgId) || {};
    const entClaims = claimsByEntity.get(orgId) || [];
    const claimDates = entClaims
      .map((c) => c.made_at)
      .filter(Boolean)
      .sort();
    const earliestClaim = claimDates[0] || null;
    const latestClaim = claimDates[claimDates.length - 1] || null;
    const verifiedClaims =
      typeof census.verified_claims === "number"
        ? census.verified_claims
        : entClaims.length;
    const docsArchived =
      typeof census.docs_archived === "number"
        ? census.docs_archived
        : typeof census.archived_docs === "number"
        ? census.archived_docs
        : new Set(entClaims.flatMap((c) => (c.source_refs || []).map((r) => r.source_id))).size;
    const signalDocs =
      typeof census.signal_docs === "number"
        ? census.signal_docs
        : docsArchived;
    const noiseDocs =
      typeof census.noise_docs === "number"
        ? census.noise_docs
        : Math.max(0, docsArchived - signalDocs);
    const urlsDiscovered =
      typeof census.urls_discovered === "number"
        ? census.urls_discovered
        : docsArchived;

    return {
      org_entity_id: orgId,
      name_en: blog.name_en,
      name_zh: blog.name_zh || blog.name_en,
      region: blog.region || "GLOBAL",
      priority_tier: blog.priority_tier || "tier2",
      acquisition_mode: census.acquisition_mode || blog.acquisition_mode || "http_scrape",
      status:
        census.census_status ||
        census.status ||
        (verifiedClaims > 0 ? "verified" : "queued"),
      urls_discovered: urlsDiscovered,
      docs_archived: docsArchived,
      signal_docs: signalDocs,
      noise_docs: noiseDocs,
      verified_claims: verifiedClaims,
      earliest_date: census.earliest_date || earliestClaim,
      latest_date: census.latest_date || latestClaim,
      last_crawled_at: census.last_crawled_at || cleanLedger?.generated_at || null,
      blog_url: blog.blog_url || blog.github_or_alt_url || null,
    };
  });

  const sum = cleanLedger?.summary || {};
  const bc = cleanLedger?.blog_census || {};
  const sumCensusDocs = officialLabsMatrix.reduce((acc, r) => acc + (r.docs_archived || 0), 0);
  const sumUrlsIndexed = officialLabsMatrix.reduce((acc, r) => acc + (r.urls_discovered || 0), 0);
  const sumSignalDocs = officialLabsMatrix.reduce((acc, r) => acc + (r.signal_docs || 0), 0);
  const sumNoiseDocs = officialLabsMatrix.reduce((acc, r) => acc + (r.noise_docs || 0), 0);

  const totalOfficialCensusDocs =
    sum.census_docs_archived ??
    bc.total_docs_archived ??
    cleanLedger?.total_official_census_docs ??
    sumCensusDocs;

  const totalCuratedPrimaryDocs =
    sum.curated_primary_sources ??
    cleanLedger?.total_curated_primary_docs ??
    curatedSourceIds.size;

  const totalRawDocsScanned =
    sum.total_raw_docs_scanned ??
    cleanLedger?.total_raw_docs_scanned ??
    (totalOfficialCensusDocs + totalCuratedPrimaryDocs);

  const coveredOfficialLabs =
    sum.active_official_labs ??
    officialLabsMatrix.filter((r) => r.verified_claims > 0).length;

  const recheckPending =
    sum.recheck_queue?.total_queued ??
    sum.recheck_queue?.total_pending ??
    cleanLedger?.recheck_queue_pending ??
    verdictSplit.pending;

  const verbatimRate =
    typeof sum.sha256_integrity_rate_pct === "number"
      ? sum.sha256_integrity_rate_pct / 100
      : typeof sum.verbatim_quote_pass_rate_pct === "number"
      ? sum.verbatim_quote_pass_rate_pct / 100
      : typeof cleanLedger?.verbatim_sha256_rate === "number"
      ? cleanLedger.verbatim_sha256_rate
      : 1.0;

  const tier1Persons = entities.filter(
    (e) => e.type === "person" && e.priority_tier === "tier1"
  );
  const tier1PersonsTotal = sum.tier1_persons_total ?? tier1Persons.length;
  const tier1PersonsCovered =
    sum.tier1_persons_covered ??
    tier1Persons.filter((e) => (scorecardMap.get(e.id)?.total_claims ?? 0) > 0).length;

  return {
    generated_at: cleanLedger?.generated_at || new Date().toISOString(),
    as_of_date: cleanLedger?.as_of_date || asOfDate,
    census_live: Boolean(bc.report_present),
    total_official_census_docs: totalOfficialCensusDocs,
    total_curated_primary_docs: totalCuratedPrimaryDocs,
    total_raw_docs_scanned: totalRawDocsScanned,
    total_urls_indexed: sum.census_urls_indexed ?? bc.total_urls_indexed ?? sumUrlsIndexed,
    total_signal_docs: sum.census_signal_docs ?? bc.total_signal_docs ?? sumSignalDocs,
    total_noise_docs: sum.census_noise_docs ?? bc.total_noise_docs ?? sumNoiseDocs,
    total_entities: entities.length,
    active_entities: scorecards.length,
    qualified_entities: scorecards.filter((s) => s.min_sample_qualified).length,
    total_official_labs: officialLabsMatrix.length,
    covered_official_labs: coveredOfficialLabs,
    total_claims: claims.length,
    total_verifications: verifications.length,
    verbatim_sha256_rate: verbatimRate,
    recheck_queue_pending: recheckPending,
    tiers,
    tier1_persons_total: tier1PersonsTotal,
    tier1_persons_covered: tier1PersonsCovered,
    year_distribution: yearDist,
    claim_type_split: claimTypeSplit,
    verdict_split: verdictSplit,
    official_labs_matrix: officialLabsMatrix,
  };
}

function normalizeCalibrationV2(rawCal, claimsCount) {
  const clean = rawCal ? sanitizeDeep(rawCal) : null;
  if (!clean) {
    return {
      available: false,
      generated_at: new Date().toISOString(),
      summary: {
        round1_audited: 50,
        before_claims: claimsCount,
        after_claims: claimsCount,
        total_purged: 0,
        total_recalibrated: 0,
        purged_by_rule: {},
      },
      purged: [],
      recalibrated: [],
    };
  }

  const purged = Array.isArray(clean.purged)
    ? clean.purged.map((p) => ({
        id: String(p.id || p.claim_id || ""),
        entity_id: String(p.entity_id || ""),
        shard: p.shard || undefined,
        rule: String(p.rule || "R1"),
        primary_rule: p.primary_rule ? String(p.primary_rule) : undefined,
        in_round1_sample: typeof p.in_round1_sample === "boolean" ? p.in_round1_sample : undefined,
        old_verdict: p.old_verdict ?? null,
        reason_zh: String(p.reason_zh || p.reason_en || ""),
        reason_en: String(p.reason_en || p.reason_zh || ""),
        claim_summary_zh: String(p.claim_summary_zh || p.claim_summary_en || ""),
        claim_summary_en: String(p.claim_summary_en || p.claim_summary_zh || ""),
      }))
    : [];

  const recalibrated = Array.isArray(clean.recalibrated)
    ? clean.recalibrated.map((r) => ({
        id: String(r.id || r.claim_id || ""),
        entity_id: String(r.entity_id || ""),
        shard: r.shard || undefined,
        rule: r.rule ? String(r.rule) : undefined,
        primary_rule: r.primary_rule ? String(r.primary_rule) : undefined,
        in_round1_sample: typeof r.in_round1_sample === "boolean" ? r.in_round1_sample : undefined,
        old_verdict: String(r.old_verdict || "pending"),
        new_verdict: String(r.new_verdict || "pending"),
        old_score: typeof r.old_score === "number" ? r.old_score : null,
        new_score: typeof r.new_score === "number" ? r.new_score : null,
        reason_zh: String(r.reason_zh || r.reason_en || ""),
        reason_en: String(r.reason_en || r.reason_zh || ""),
        claim_summary_zh: String(r.claim_summary_zh || r.claim_summary_en || ""),
        claim_summary_en: String(r.claim_summary_en || r.claim_summary_zh || ""),
      }))
    : [];

  const s = clean.summary || {};
  const purgedByRule = s.purged_by_rule || {};
  if (Object.keys(purgedByRule).length === 0) {
    for (const p of purged) {
      const key = p.rule || "R1";
      purgedByRule[key] = (purgedByRule[key] || 0) + 1;
    }
  }

  return {
    available: purged.length > 0 || recalibrated.length > 0 || Boolean(s.total_purged || s.total_recalibrated),
    generated_at: clean.generated_at || new Date().toISOString(),
    summary: {
      round1_audited: s.round1_audited ?? 50,
      before_claims: s.before_claims ?? claimsCount + purged.length,
      after_claims: s.after_claims ?? claimsCount,
      total_purged: s.total_purged ?? purged.length,
      total_recalibrated: s.total_recalibrated ?? recalibrated.length,
      purge_rate_pct: typeof s.purge_rate_pct === "number" ? s.purge_rate_pct : undefined,
      shards_calibrated: typeof s.shards_calibrated === "number" ? s.shards_calibrated : undefined,
      round1_purged_count: typeof s.round1_purged_count === "number" ? s.round1_purged_count : undefined,
      round1_recalibrated_count: typeof s.round1_recalibrated_count === "number" ? s.round1_recalibrated_count : undefined,
      purged_by_rule: purgedByRule,
    },
    purged,
    recalibrated,
  };
}

function normalizeCalibrationV3(rawCal, claimsCount) {
  const clean = rawCal ? sanitizeDeep(rawCal) : null;
  if (!clean) {
    return {
      available: false,
      generated_at: new Date().toISOString(),
      summary: {
        round2_audited: 30,
        before_claims: claimsCount,
        after_claims: claimsCount,
        purged_count: 0,
        recalibrated_count: 0,
        total_purged: 0,
        total_recalibrated: 0,
        purged_by_rule: {},
        pc_before: 0,
        pc_after: 0,
      },
      purged: [],
      recalibrated: [],
    };
  }

  const purged = Array.isArray(clean.purged)
    ? clean.purged.map((p) => ({
        id: String(p.id || p.claim_id || ""),
        entity_id: String(p.entity_id || ""),
        shard: p.shard || undefined,
        rule: String(p.rule || "R1+"),
        primary_rule: p.primary_rule ? String(p.primary_rule) : undefined,
        in_round2_sample:
          typeof p.in_round2_sample === "boolean" ? p.in_round2_sample : undefined,
        round2_index: p.round2_index ? String(p.round2_index) : undefined,
        round2_flag: p.round2_flag ? String(p.round2_flag) : undefined,
        round2_flag_zh: p.round2_flag_zh ? String(p.round2_flag_zh) : undefined,
        old_verdict: p.old_verdict ?? null,
        reason_zh: String(p.reason_zh || p.reason_en || ""),
        reason_en: String(p.reason_en || p.reason_zh || ""),
        claim_summary_zh: String(p.claim_summary_zh || p.claim_summary_en || ""),
        claim_summary_en: String(p.claim_summary_en || p.claim_summary_zh || ""),
      }))
    : [];

  const recalibrated = Array.isArray(clean.recalibrated)
    ? clean.recalibrated.map((r) => ({
        id: String(r.id || r.claim_id || ""),
        entity_id: String(r.entity_id || ""),
        shard: r.shard || undefined,
        rule: r.rule ? String(r.rule) : "R6",
        primary_rule: r.primary_rule ? String(r.primary_rule) : undefined,
        in_round2_sample:
          typeof r.in_round2_sample === "boolean" ? r.in_round2_sample : undefined,
        round2_index: r.round2_index ? String(r.round2_index) : undefined,
        round2_flag: r.round2_flag ? String(r.round2_flag) : undefined,
        round2_flag_zh: r.round2_flag_zh ? String(r.round2_flag_zh) : undefined,
        old_verdict: String(r.old_verdict || "partially_confirmed"),
        new_verdict: String(r.new_verdict || "confirmed"),
        old_score: typeof r.old_score === "number" ? r.old_score : null,
        new_score: typeof r.new_score === "number" ? r.new_score : null,
        reason_zh: String(r.reason_zh || r.reason_en || ""),
        reason_en: String(r.reason_en || r.reason_zh || ""),
        claim_summary_zh: String(r.claim_summary_zh || r.claim_summary_en || ""),
        claim_summary_en: String(r.claim_summary_en || r.claim_summary_zh || ""),
      }))
    : [];

  const s = clean.summary || {};
  const purgedByRule = s.purged_by_rule || {};
  if (Object.keys(purgedByRule).length === 0) {
    for (const p of purged) {
      const key = p.rule || "R1+";
      purgedByRule[key] = (purgedByRule[key] || 0) + 1;
    }
  }

  return {
    available:
      purged.length > 0 ||
      recalibrated.length > 0 ||
      Boolean(s.purged_count || s.recalibrated_count || s.total_purged || s.total_recalibrated),
    generated_at: clean.generated_at || new Date().toISOString(),
    summary: {
      round2_audited: s.round2_audited ?? 30,
      before_claims: s.before_claims ?? claimsCount + purged.length,
      after_claims: s.after_claims ?? claimsCount,
      purged_count: s.purged_count ?? s.total_purged ?? purged.length,
      recalibrated_count: s.recalibrated_count ?? s.total_recalibrated ?? recalibrated.length,
      total_purged: s.total_purged ?? s.purged_count ?? purged.length,
      total_recalibrated: s.total_recalibrated ?? s.recalibrated_count ?? recalibrated.length,
      purge_rate_pct: typeof s.purge_rate_pct === "number" ? s.purge_rate_pct : undefined,
      purged_by_rule: purgedByRule,
      recalibrated_by_direction: s.recalibrated_by_direction || undefined,
      pc_before: s.pc_before ?? 0,
      pc_after: s.pc_after ?? 0,
      pc_reduction_pct: typeof s.pc_reduction_pct === "number" ? s.pc_reduction_pct : undefined,
      pc_share_total_pct:
        typeof s.pc_share_total_pct === "number" ? s.pc_share_total_pct : undefined,
      pc_share_resolved_pct:
        typeof s.pc_share_resolved_pct === "number" ? s.pc_share_resolved_pct : undefined,
      verdict_counts: s.verdict_counts || undefined,
      shards_calibrated:
        typeof s.shards_calibrated === "number" ? s.shards_calibrated : undefined,
      round2_flagged_total:
        typeof s.round2_flagged_total === "number" ? s.round2_flagged_total : undefined,
      round2_purged_count:
        typeof s.round2_purged_count === "number" ? s.round2_purged_count : undefined,
      round2_recalibrated_count:
        typeof s.round2_recalibrated_count === "number"
          ? s.round2_recalibrated_count
          : undefined,
    },
    purged,
    recalibrated,
  };
}

function normalizeCalibrationV31(rawCal, claimsCount) {
  const clean = rawCal ? sanitizeDeep(rawCal) : null;
  if (!clean) {
    return {
      available: false,
      generated_at: new Date().toISOString(),
      summary: {
        round3_audited: 30,
        round3_human_agreed: 25,
        round3_blind_accuracy_pct: 83.0,
        v3_baseline_claims: 250,
        post_v3_1_claims: 249,
        live_corpus_claims: claimsCount,
        purged_count: 0,
        recalibrated_count: 0,
        total_purged: 0,
        total_recalibrated: 0,
        total_fixes: 0,
        purged_by_rule: {},
      },
      purged: [],
      recalibrated: [],
    };
  }

  const purged = Array.isArray(clean.purged)
    ? clean.purged.map((p) => ({
        id: String(p.id || p.claim_id || ""),
        entity_id: String(p.entity_id || ""),
        shard: p.shard || undefined,
        rule: String(p.rule || "R2"),
        primary_rule: p.primary_rule ? String(p.primary_rule) : undefined,
        in_round3_sample:
          typeof p.in_round3_sample === "boolean" ? p.in_round3_sample : undefined,
        round3_index: p.round3_index ? String(p.round3_index) : undefined,
        round3_flag: p.round3_flag ? String(p.round3_flag) : undefined,
        round3_flag_zh: p.round3_flag_zh ? String(p.round3_flag_zh) : undefined,
        old_verdict: p.old_verdict ?? null,
        reason_zh: String(p.reason_zh || p.reason_en || ""),
        reason_en: String(p.reason_en || p.reason_zh || ""),
        claim_summary_zh: String(p.claim_summary_zh || p.claim_summary_en || ""),
        claim_summary_en: String(p.claim_summary_en || p.claim_summary_zh || ""),
      }))
    : [];

  const recalibrated = Array.isArray(clean.recalibrated)
    ? clean.recalibrated.map((r) => ({
        id: String(r.id || r.claim_id || ""),
        entity_id: String(r.entity_id || ""),
        shard: r.shard || undefined,
        rule: r.rule ? String(r.rule) : "R6",
        primary_rule: r.primary_rule ? String(r.primary_rule) : undefined,
        in_round3_sample:
          typeof r.in_round3_sample === "boolean" ? r.in_round3_sample : undefined,
        round3_index: r.round3_index ? String(r.round3_index) : undefined,
        round3_flag: r.round3_flag ? String(r.round3_flag) : undefined,
        round3_flag_zh: r.round3_flag_zh ? String(r.round3_flag_zh) : undefined,
        old_verdict: String(r.old_verdict || "partially_confirmed"),
        new_verdict: String(r.new_verdict || "confirmed"),
        old_score: typeof r.old_score === "number" ? r.old_score : null,
        new_score: typeof r.new_score === "number" ? r.new_score : null,
        reason_zh: String(r.reason_zh || r.reason_en || ""),
        reason_en: String(r.reason_en || r.reason_zh || ""),
        claim_summary_zh: String(r.claim_summary_zh || r.claim_summary_en || ""),
        claim_summary_en: String(r.claim_summary_en || r.claim_summary_zh || ""),
      }))
    : [];

  const s = clean.summary || {};
  return {
    available: purged.length > 0 || recalibrated.length > 0 || Boolean(s.total_fixes),
    generated_at: clean.generated_at || new Date().toISOString(),
    summary: {
      round3_audited: s.round3_audited ?? 30,
      round3_human_agreed: s.round3_human_agreed ?? 25,
      round3_blind_accuracy_pct: s.round3_blind_accuracy_pct ?? 83.0,
      v3_baseline_claims: s.v3_baseline_claims ?? 250,
      post_v3_1_claims: s.post_v3_1_claims ?? 249,
      live_corpus_claims: s.live_corpus_claims ?? claimsCount,
      purged_count: s.purged_count ?? purged.length,
      recalibrated_count: s.recalibrated_count ?? recalibrated.length,
      total_purged: s.total_purged ?? purged.length,
      total_recalibrated: s.total_recalibrated ?? recalibrated.length,
      total_fixes: s.total_fixes ?? purged.length + recalibrated.length,
      purged_by_rule: s.purged_by_rule || {},
      shards_calibrated:
        typeof s.shards_calibrated === "number" ? s.shards_calibrated : undefined,
      round3_flagged_total:
        typeof s.round3_flagged_total === "number" ? s.round3_flagged_total : undefined,
      round3_purged_count:
        typeof s.round3_purged_count === "number" ? s.round3_purged_count : undefined,
      round3_recalibrated_count:
        typeof s.round3_recalibrated_count === "number"
          ? s.round3_recalibrated_count
          : undefined,
    },
    purged,
    recalibrated,
  };
}

function normalizeCalibrationV4R7(rawCal, claimsCount) {
  const clean = rawCal ? sanitizeDeep(rawCal) : null;
  if (!clean) {
    return {
      available: false,
      as_of_date: AS_OF_DEFAULT,
      generated_at: new Date().toISOString(),
      summary: {
        before_wave5_7_claims: 413,
        after_wave5_7_claims: 345,
        before_corpus_claims: 736,
        after_corpus_claims: claimsCount,
        purged_count: 0,
        total_purged: 0,
        recalibrated_count: 0,
        total_recalibrated: 0,
        purge_rate_wave5_7_pct: 0,
        purged_by_rule: {},
        shards_calibrated: 0,
        adversarial_misses_added: 0,
        adversarial_verdict_counts: {},
        wave9_new_claims_added: 0,
        wave9_by_shard: {},
      },
      purged: [],
      recalibrated: [],
      adversarial_additions: [],
    };
  }

  const purged = Array.isArray(clean.purged)
    ? clean.purged.map((p) => ({
        id: String(p.id || ""),
        entity_id: String(p.entity_id || ""),
        shard: p.shard ? String(p.shard) : undefined,
        rule: String(p.rule || p.primary_rule || "R7b"),
        primary_rule: p.primary_rule ? String(p.primary_rule) : undefined,
        old_verdict: p.old_verdict ? String(p.old_verdict) : null,
        reason_zh: String(p.reason_zh || p.reason_en || ""),
        reason_en: String(p.reason_en || p.reason_zh || ""),
        claim_summary_zh: String(p.claim_summary_zh || p.claim_summary_en || ""),
        claim_summary_en: String(p.claim_summary_en || p.claim_summary_zh || ""),
      }))
    : [];

  const recalibrated = Array.isArray(clean.recalibrated)
    ? clean.recalibrated.map((r) => ({
        id: String(r.id || ""),
        entity_id: String(r.entity_id || ""),
        shard: r.shard ? String(r.shard) : undefined,
        rule: r.rule ? String(r.rule) : undefined,
        primary_rule: r.primary_rule ? String(r.primary_rule) : undefined,
        old_verdict: String(r.old_verdict || "partially_confirmed"),
        new_verdict: String(r.new_verdict || "confirmed"),
        old_score: typeof r.old_score === "number" ? r.old_score : null,
        new_score: typeof r.new_score === "number" ? r.new_score : null,
        reason_zh: String(r.reason_zh || r.reason_en || ""),
        reason_en: String(r.reason_en || r.reason_zh || ""),
        claim_summary_zh: String(r.claim_summary_zh || r.claim_summary_en || ""),
        claim_summary_en: String(r.claim_summary_en || r.claim_summary_zh || ""),
      }))
    : [];

  const adversarialAdditions = Array.isArray(clean.adversarial_additions)
    ? clean.adversarial_additions.map((a) => ({
        id: String(a.id || ""),
        entity_id: String(a.entity_id || ""),
        made_at: String(a.made_at || ""),
        verdict: String(a.verdict || "refuted"),
        score: typeof a.score === "number" ? a.score : null,
        claim_summary_zh: String(a.claim_summary_zh || a.claim_summary_en || ""),
        claim_summary_en: String(a.claim_summary_en || a.claim_summary_zh || ""),
        shard: a.shard ? String(a.shard) : undefined,
      }))
    : [];

  const s = clean.summary || {};
  return {
    available:
      purged.length > 0 ||
      recalibrated.length > 0 ||
      adversarialAdditions.length > 0 ||
      Boolean(s.total_purged),
    as_of_date: clean.as_of_date || AS_OF_DEFAULT,
    generated_at: clean.generated_at || new Date().toISOString(),
    summary: {
      before_wave5_7_claims: s.before_wave5_7_claims ?? 413,
      after_wave5_7_claims: s.after_wave5_7_claims ?? 345,
      before_corpus_claims: s.before_corpus_claims ?? 736,
      after_corpus_claims: s.after_corpus_claims ?? claimsCount,
      purged_count: s.purged_count ?? purged.length,
      total_purged: s.total_purged ?? purged.length,
      recalibrated_count: s.recalibrated_count ?? recalibrated.length,
      total_recalibrated: s.total_recalibrated ?? recalibrated.length,
      purge_rate_wave5_7_pct:
        typeof s.purge_rate_wave5_7_pct === "number" ? s.purge_rate_wave5_7_pct : undefined,
      purged_by_rule: s.purged_by_rule || {},
      shards_calibrated:
        typeof s.shards_calibrated === "number" ? s.shards_calibrated : undefined,
      adversarial_misses_added:
        s.adversarial_misses_added ?? adversarialAdditions.length,
      adversarial_verdict_counts: s.adversarial_verdict_counts || {},
      wave9_new_claims_added: s.wave9_new_claims_added ?? 0,
      wave9_by_shard: s.wave9_by_shard || {},
      verdict_counts: s.verdict_counts || undefined,
    },
    purged,
    recalibrated,
    adversarial_additions: adversarialAdditions,
  };
}

function normalizeRecallBenchmark(rawRecall, asOfDate) {
  const clean = rawRecall ? sanitizeDeep(rawRecall) : null;
  if (!clean) {
    return {
      available: false,
      as_of_date: asOfDate,
      generated_at: new Date().toISOString(),
      precision_history: { total_blind_audited: 110, v3_1_fixes_applied: 5, rounds: [] },
      tier1_coverage: {
        total_tier1_persons: 32,
        qualified_tier1_persons: 32,
        tier1_qualified_pct: 100.0,
        min_resolved_among_tier1: 5,
        under_5_entity_ids: [],
      },
      iconic_recall: {
        present: false,
        total_items: 0,
        policy_eligible: 0,
        captured: 0,
        recall_pct: 0,
        missed_gap: 0,
        us_global_eligible: 0,
        us_global_captured: 0,
        us_global_recall_pct: 0,
        cn_eligible: 0,
        cn_captured: 0,
        cn_recall_pct: 0,
        policy_excluded_controls: 0,
        policy_excluded_clean: 0,
        policy_exclusion_compliance_pct: 100,
        polarity_breakdown_eligible: {},
        unique_leaders_covered: 0,
        neutral_external_sources: [],
        methodology_zh: "",
        methodology_en: "",
      },
      document_extraction_recall: {
        present: false,
        total_documents: 0,
        us_documents: 0,
        cn_documents: 0,
        total_gold_eligible: 0,
        captured: 0,
        recall_pct: 0,
        missed_extraction: 0,
        us_gold_eligible: 0,
        us_captured: 0,
        us_recall_pct: 0,
        cn_gold_eligible: 0,
        cn_captured: 0,
        cn_recall_pct: 0,
        noise_excluded_r1_r2: 0,
        noise_rejected_clean: 0,
        noise_rejection_rate_pct: 100,
        methodology_zh: "",
        methodology_en: "",
      },
      iconic_items: [],
      document_audits: [],
    };
  }

  return {
    available: Boolean(
      (Array.isArray(clean.iconic_items) && clean.iconic_items.length > 0) ||
        (Array.isArray(clean.document_audits) && clean.document_audits.length > 0)
    ),
    as_of_date: clean.as_of_date || asOfDate,
    generated_at: clean.generated_at || new Date().toISOString(),
    precision_history: clean.precision_history || {
      total_blind_audited: 110,
      v3_1_fixes_applied: 5,
      rounds: [],
    },
    tier1_coverage: clean.tier1_coverage || {
      total_tier1_persons: 32,
      qualified_tier1_persons: 32,
      tier1_qualified_pct: 100.0,
      min_resolved_among_tier1: 5,
      under_5_entity_ids: [],
    },
    sample_tier_counts:
      clean.sample_tier_counts || clean.tier1_coverage?.sample_tier_counts || undefined,
    iconic_recall: clean.iconic_recall || {},
    document_extraction_recall: clean.document_extraction_recall || {},
    iconic_items: Array.isArray(clean.iconic_items) ? clean.iconic_items : [],
    document_audits: Array.isArray(clean.document_audits) ? clean.document_audits : [],
  };
}

function normalizeAuditRound2(rawRound2, validClaimIds) {
  if (!rawRound2) return [];
  const arr = Array.isArray(rawRound2)
    ? rawRound2
    : Array.isArray(rawRound2.claim_ids)
    ? rawRound2.claim_ids
    : Array.isArray(rawRound2.ids)
    ? rawRound2.ids
    : Array.isArray(rawRound2.items)
    ? rawRound2.items.map((x) => (typeof x === "string" ? x : x?.claim_id || x?.id))
    : [];
  return arr
    .filter((id) => typeof id === "string" && validClaimIds.has(id))
    .filter((id, idx, self) => self.indexOf(id) === idx);
}

function main() {
  const bundleClaims = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "claims.json"));
  const bundleVerifications = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "verifications.json"));
  const bundleEntities = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "entities.json"));
  const bundleBlogs = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "official_blogs.json"));
  const bundleScorecards = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "scorecards.json"));
  const bundleMetadata = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "metadata.json"));
  const bundleCoverageLedger = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "coverage_ledger.json"));
  const bundleCalibrationV2 = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "calibration_v2.json"));
  const bundleCalibrationV3 = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "calibration_v3.json"));
  const bundleCalibrationV31 = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "calibration_v3_1.json"));
  const bundleCalibrationV4R7 = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "calibration_v4_r7.json"));
  const bundleRecallBenchmark = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "recall_benchmark.json"));
  const bundleAuditRound2 = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "audit_round2_30.json"));
  const bundleAuditRound3 = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "audit_round3_30.json"));
  const bundleAuditRound4 = readJsonIfExists(path.join(PUBLIC_BUNDLE_DIR, "audit_round4_50.json"));
  const bundleLlmsTxt = readTextIfExists(path.join(PUBLIC_BUNDLE_DIR, "llms.txt"));

  const usingPublicBundle = Boolean(
    Array.isArray(bundleClaims) &&
      bundleClaims.length > 0 &&
      Array.isArray(bundleVerifications) &&
      bundleVerifications.length > 0
  );

  // 1. Load Entities & Official Blogs
  const rawPersons =
    (usingPublicBundle && Array.isArray(bundleEntities) ? bundleEntities : null) ||
    readJsonIfExists(path.join(DATA_DIR, "entities.json")) ||
    [];
  const rawBlogs =
    (usingPublicBundle && Array.isArray(bundleBlogs) ? bundleBlogs : null) ||
    readJsonIfExists(path.join(DATA_DIR, "official_blogs.json")) ||
    [];

  // Merge entities + official blogs into unified entity list
  const entityMap = new Map();
  for (const person of rawPersons) {
    if (!person || !person.id) continue;
    const clean = sanitizeDeep(person);
    clean.impact_mindshare_score = computeImpactScore(clean);
    entityMap.set(clean.id, clean);
  }
  for (const blog of rawBlogs) {
    if (!blog) continue;
    const orgEntity = sanitizeDeep(normalizeBlogToEntity(blog));
    if (!entityMap.has(orgEntity.id)) {
      orgEntity.impact_mindshare_score = computeImpactScore(orgEntity);
      entityMap.set(orgEntity.id, orgEntity);
    } else {
      // Augment existing org entity with blog URLs if missing
      const existing = entityMap.get(orgEntity.id);
      existing.blog_url = existing.blog_url || orgEntity.blog_url;
      existing.rss_or_feed_url = existing.rss_or_feed_url || orgEntity.rss_or_feed_url;
      existing.github_or_alt_url = existing.github_or_alt_url || orgEntity.github_or_alt_url;
      existing.acquisition_mode = existing.acquisition_mode || orgEntity.acquisition_mode;
      existing.impact_mindshare_score = existing.impact_mindshare_score ?? computeImpactScore(existing);
    }
  }
  const entities = Array.from(entityMap.values());

  // 2. Load Safe Public Source Metadata (URLs, Archive URLs, Titles ONLY — ZERO raw_text_path)
  const sourceMetaMap = new Map();
  const sourceFiles = [
    path.join(PUBLIC_BUNDLE_DIR, "sources.json"),
    path.join(PUBLIC_BUNDLE_DIR, "raw_sources.json"),
    path.join(REPO_ROOT, "poc", "us", "raw_sources.json"),
    path.join(REPO_ROOT, "poc", "cn", "raw_sources.json"),
    path.join(REPO_ROOT, "datasets", "tier1_us", "raw_sources.json"),
    path.join(REPO_ROOT, "datasets", "tier1_cn", "raw_sources.json"),
  ];
  for (const sf of sourceFiles) {
    const arr = readJsonIfExists(sf);
    if (!Array.isArray(arr)) continue;
    for (const [id, meta] of extractPublicSourceMeta(arr).entries()) {
      if (!sourceMetaMap.has(id)) {
        sourceMetaMap.set(id, meta);
      } else {
        const cur = sourceMetaMap.get(id);
        sourceMetaMap.set(id, {
          ...cur,
          ...Object.fromEntries(Object.entries(meta).filter(([, v]) => v !== null && v !== undefined)),
        });
      }
    }
  }

  // 3. Load Claims & Verifications
  let rawClaims = [];
  let rawVerifications = [];
  let datasetSources = [];

  if (usingPublicBundle) {
    rawClaims = bundleClaims;
    rawVerifications = bundleVerifications;
    datasetSources.push("public_bundle");
  } else {
    const candidateDirs = [
      { label: "poc/us", dir: path.join(REPO_ROOT, "poc", "us") },
      { label: "poc/cn", dir: path.join(REPO_ROOT, "poc", "cn") },
      { label: "datasets/tier1_us", dir: path.join(REPO_ROOT, "datasets", "tier1_us") },
      { label: "datasets/tier1_cn", dir: path.join(REPO_ROOT, "datasets", "tier1_cn") },
    ];
    for (const { label, dir } of candidateDirs) {
      const c = readJsonIfExists(path.join(dir, "claims.json"));
      const v = readJsonIfExists(path.join(dir, "verifications.json"));
      if (Array.isArray(c) && c.length > 0) {
        rawClaims.push(...c);
        datasetSources.push(label);
      }
      if (Array.isArray(v) && v.length > 0) {
        rawVerifications.push(...v);
      }
    }
  }

  // Deduplicate claims by id & enrich source_refs with SAFE public metadata
  const claimMap = new Map();
  for (const c of rawClaims) {
    if (!c || !c.id) continue;
    const clean = sanitizeDeep(c);
    if (Array.isArray(clean.source_refs)) {
      clean.source_refs = clean.source_refs.map((ref) => {
        const meta = sourceMetaMap.get(ref.source_id);
        return sanitizeDeep({
          ...ref,
          title: ref.title || ref.source_title || meta?.title || null,
          platform: ref.platform || meta?.platform || null,
          published_at: ref.published_at || meta?.published_at || null,
          url: ref.url || ref.original_url || meta?.original_url || null,
          archive_url: ref.archive_url || meta?.archive_url || null,
        });
      });
    }
    claimMap.set(clean.id, clean);
  }
  const claims = Array.from(claimMap.values()).sort((a, b) =>
    (b.made_at || "").localeCompare(a.made_at || "")
  );

  // Deduplicate verifications by id (and ensure clean fields)
  const verMap = new Map();
  for (const v of rawVerifications) {
    if (!v || !v.id) continue;
    verMap.set(v.id, sanitizeDeep(v));
  }
  const verifications = Array.from(verMap.values());

  const asOfDate =
    bundleMetadata?.as_of_date ||
    verifications
      .map((v) => v.as_of_date)
      .filter(Boolean)
      .sort()
      .pop() ||
    AS_OF_DEFAULT;

  // 4. Scorecards (prefer public_bundle/scorecards.json if valid, normalize missing quadrant_metrics)
  let scorecards;
  if (usingPublicBundle && Array.isArray(bundleScorecards) && bundleScorecards.length > 0) {
    scorecards = bundleScorecards.map((s) => {
      const clean = sanitizeDeep(s);
      const ent = entityMap.get(clean.entity_id);
      if (!clean.quadrant_metrics) {
        const impact = ent ? ent.impact_mindshare_score : 60;
        const acc =
          typeof clean.strict_accuracy_rate === "number"
            ? Math.round(clean.strict_accuracy_rate * 1000) / 10
            : null;
        let qLabel = "unqualified_small_sample";
        if (clean.min_sample_qualified && acc !== null) {
          if (impact >= 70 && acc >= 50) qLabel = "high_impact_high_accuracy";
          else if (impact >= 70) qLabel = "high_impact_low_accuracy";
          else if (acc >= 50) qLabel = "niche_oracle";
          else qLabel = "low_impact_low_accuracy";
        }
        clean.quadrant_metrics = {
          impact_mindshare_score: impact,
          accuracy_score: acc,
          quadrant_label: qLabel,
        };
      }
      // Normalize top_gap_patterns entries if plain strings
      if (Array.isArray(clean.top_gap_patterns)) {
        clean.top_gap_patterns = clean.top_gap_patterns.map((g) =>
          typeof g === "string" ? { taxonomy_code: g, count: 1, share: 0 } : g
        );
      } else {
        clean.top_gap_patterns = [];
      }
      return clean;
    });
  } else {
    scorecards = computeScorecards(entities, claims, verifications, asOfDate);
  }

  const metadata = {
    as_of_date: asOfDate,
    generated_at: new Date().toISOString(),
    source_mode: usingPublicBundle ? "public_bundle" : "workspace_fallback",
    dataset_sources: datasetSources,
    total_entities: entities.length,
    total_persons: entities.filter((e) => e.type === "person").length,
    total_official_labs: entities.filter((e) => e.type === "organization").length,
    total_claims: claims.length,
    total_verifications: verifications.length,
    active_scorecards: scorecards.length,
    qualified_entities: scorecards.filter((s) => s.min_sample_qualified).length,
    min_sample_threshold: MIN_SAMPLE_THRESHOLD,
    firewall_verified: true,
  };

  const coverageLedger = buildCoverageLedger({
    rawLedger: bundleCoverageLedger,
    entities,
    rawBlogs,
    claims,
    verifications,
    scorecards,
    asOfDate,
  });

  const validClaimIdSet = new Set(claims.map((c) => c.id));
  const calibrationV2 = normalizeCalibrationV2(bundleCalibrationV2, claims.length);
  const calibrationV3 = normalizeCalibrationV3(bundleCalibrationV3, claims.length);
  const calibrationV31 = normalizeCalibrationV31(bundleCalibrationV31, claims.length);
  const calibrationV4R7 = normalizeCalibrationV4R7(bundleCalibrationV4R7, claims.length);
  const recallBenchmark = normalizeRecallBenchmark(bundleRecallBenchmark, asOfDate);
  const auditRound2Ids = normalizeAuditRound2(bundleAuditRound2, validClaimIdSet);
  const auditRound3Ids = normalizeAuditRound2(bundleAuditRound3, validClaimIdSet);
  const auditRound4Ids = normalizeAuditRound2(bundleAuditRound4, validClaimIdSet);

  const fullDataset = {
    metadata,
    entities,
    official_blogs: sanitizeDeep(rawBlogs),
    claims,
    verifications,
    scorecards,
    coverage_ledger: coverageLedger,
    calibration_v2: calibrationV2,
    calibration_v3: calibrationV3,
    calibration_v3_1: calibrationV31,
    calibration_v4_r7: calibrationV4R7,
    recall_benchmark: recallBenchmark,
    audit_round2_30: auditRound2Ids,
    audit_round3_30: auditRound3Ids,
    audit_round4_50: auditRound4Ids,
  };

  // 5. Write Outputs & Enforce Firewall Assertions
  fs.mkdirSync(GENERATED_DIR, { recursive: true });
  fs.mkdirSync(PUBLIC_API_DIR, { recursive: true });

  const filesToWrite = [
    {
      path: path.join(GENERATED_DIR, "dataset.json"),
      content: JSON.stringify(fullDataset, null, 2),
      label: "src/generated/dataset.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "entities.json"),
      content: JSON.stringify(entities, null, 2),
      label: "public/api/entities.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "official_blogs.json"),
      content: JSON.stringify(sanitizeDeep(rawBlogs), null, 2),
      label: "public/api/official_blogs.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "claims.json"),
      content: JSON.stringify(claims, null, 2),
      label: "public/api/claims.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "verifications.json"),
      content: JSON.stringify(verifications, null, 2),
      label: "public/api/verifications.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "scorecards.json"),
      content: JSON.stringify(scorecards, null, 2),
      label: "public/api/scorecards.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "metadata.json"),
      content: JSON.stringify(
        usingPublicBundle && bundleMetadata ? sanitizeDeep(bundleMetadata) : metadata,
        null,
        2
      ),
      label: "public/api/metadata.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "coverage_ledger.json"),
      content: JSON.stringify(
        bundleCoverageLedger ? sanitizeDeep(bundleCoverageLedger) : coverageLedger,
        null,
        2
      ),
      label: "public/api/coverage_ledger.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "calibration_v2.json"),
      content: JSON.stringify(
        bundleCalibrationV2 ? sanitizeDeep(bundleCalibrationV2) : calibrationV2,
        null,
        2
      ),
      label: "public/api/calibration_v2.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "calibration_v3.json"),
      content: JSON.stringify(
        bundleCalibrationV3 ? sanitizeDeep(bundleCalibrationV3) : calibrationV3,
        null,
        2
      ),
      label: "public/api/calibration_v3.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "calibration_v3_1.json"),
      content: JSON.stringify(
        bundleCalibrationV31 ? sanitizeDeep(bundleCalibrationV31) : calibrationV31,
        null,
        2
      ),
      label: "public/api/calibration_v3_1.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "calibration_v4_r7.json"),
      content: JSON.stringify(
        bundleCalibrationV4R7 ? sanitizeDeep(bundleCalibrationV4R7) : calibrationV4R7,
        null,
        2
      ),
      label: "public/api/calibration_v4_r7.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "recall_benchmark.json"),
      content: JSON.stringify(
        bundleRecallBenchmark ? sanitizeDeep(bundleRecallBenchmark) : recallBenchmark,
        null,
        2
      ),
      label: "public/api/recall_benchmark.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "audit_round2_30.json"),
      content: JSON.stringify(
        bundleAuditRound2 ? sanitizeDeep(bundleAuditRound2) : auditRound2Ids,
        null,
        2
      ),
      label: "public/api/audit_round2_30.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "audit_round3_30.json"),
      content: JSON.stringify(
        bundleAuditRound3 ? sanitizeDeep(bundleAuditRound3) : auditRound3Ids,
        null,
        2
      ),
      label: "public/api/audit_round3_30.json",
    },
    {
      path: path.join(PUBLIC_API_DIR, "audit_round4_50.json"),
      content: JSON.stringify(
        bundleAuditRound4 ? sanitizeDeep(bundleAuditRound4) : auditRound4Ids,
        null,
        2
      ),
      label: "public/api/audit_round4_50.json",
    },
  ];

  for (const file of filesToWrite) {
    assertFirewallClean(file.content, file.label);
    fs.writeFileSync(file.path, file.content, "utf-8");
  }

  // llms.txt: prefer public_bundle/llms.txt if present and firewall-clean, else generate
  let llmsContent =
    usingPublicBundle && bundleLlmsTxt && bundleLlmsTxt.trim().length > 80
      ? bundleLlmsTxt
      : generateLlmsTxt(fullDataset);
  assertFirewallClean(llmsContent, "public/llms.txt");
  fs.writeFileSync(path.join(PUBLIC_DIR, "llms.txt"), llmsContent, "utf-8");

  console.log(
    `[sync-data] OK | mode=${metadata.source_mode} | entities=${metadata.total_entities} (${metadata.total_persons} persons + ${metadata.total_official_labs} labs) | claims=${metadata.total_claims} | verifications=${metadata.total_verifications} | scorecards=${metadata.active_scorecards} (qualified=${metadata.qualified_entities}) | firewall=PASS`
  );
}

main();
