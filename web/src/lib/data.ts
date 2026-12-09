import rawDataset from "@/generated/dataset.json";
import type {
  CalibrationV2Report,
  CalibrationV3Report,
  CalibrationV31Report,
  CalibrationV4R7Report,
  Claim,
  CoverageLedger,
  DatasetMetadata,
  EnrichedClaim,
  Entity,
  FullDataset,
  RecallBenchmarkReport,
  ScorecardSnapshot,
  Verification,
} from "./types";

const dataset = rawDataset as unknown as FullDataset;

export function getDataset(): FullDataset {
  return dataset;
}

export function getMetadata(): DatasetMetadata {
  return dataset.metadata;
}

export function getEntities(): Entity[] {
  return dataset.entities;
}

export function getEntityById(id: string): Entity | undefined {
  return dataset.entities.find((e) => e.id === id);
}

export function getClaims(): Claim[] {
  return dataset.claims;
}

export function getClaimById(id: string): Claim | undefined {
  return dataset.claims.find((c) => c.id === id);
}

export function getVerifications(): Verification[] {
  return dataset.verifications;
}

export function getLatestVerificationForClaim(claimId: string): Verification | null {
  const matches = dataset.verifications
    .filter((v) => v.claim_id === claimId)
    .sort((a, b) => (b.as_of_date || "").localeCompare(a.as_of_date || ""));
  return matches[0] ?? null;
}

export function getVerificationHistoryForClaim(claimId: string): Verification[] {
  return dataset.verifications
    .filter((v) => v.claim_id === claimId)
    .sort((a, b) => (b.as_of_date || "").localeCompare(a.as_of_date || ""));
}

export function getScorecards(): ScorecardSnapshot[] {
  return dataset.scorecards;
}

export function getCoverageLedger(): CoverageLedger {
  return dataset.coverage_ledger;
}

export function getCalibrationV2(): CalibrationV2Report {
  return dataset.calibration_v2;
}

export function getCalibrationV3(): CalibrationV3Report {
  return dataset.calibration_v3;
}

export function getCalibrationV31(): CalibrationV31Report {
  return dataset.calibration_v3_1;
}

export function getCalibrationV4R7(): CalibrationV4R7Report {
  return dataset.calibration_v4_r7;
}

export function getRecallBenchmark(): RecallBenchmarkReport {
  return dataset.recall_benchmark;
}

export function getAuditRound2Ids(): string[] {
  return Array.isArray(dataset.audit_round2_30) ? dataset.audit_round2_30 : [];
}

export function getAuditRound3Ids(): string[] {
  return Array.isArray(dataset.audit_round3_30) ? dataset.audit_round3_30 : [];
}

export function getAuditRound4Ids(): string[] {
  return Array.isArray(dataset.audit_round4_50) ? dataset.audit_round4_50 : [];
}

export function getScorecardForEntity(entityId: string): ScorecardSnapshot | null {
  return dataset.scorecards.find((s) => s.entity_id === entityId) ?? null;
}

export function getEnrichedClaims(): EnrichedClaim[] {
  const entityMap = new Map(dataset.entities.map((e) => [e.id, e]));
  const verMap = new Map<string, Verification>();
  for (const v of dataset.verifications) {
    const cur = verMap.get(v.claim_id);
    if (!cur || (v.as_of_date || "") >= (cur.as_of_date || "")) {
      verMap.set(v.claim_id, v);
    }
  }
  return dataset.claims.map((claim) => ({
    claim,
    entity: entityMap.get(claim.entity_id) ?? null,
    verification: verMap.get(claim.id) ?? null,
  }));
}

export function getEnrichedClaimsForEntity(entityId: string): EnrichedClaim[] {
  return getEnrichedClaims()
    .filter((item) => item.claim.entity_id === entityId)
    .sort((a, b) => (b.claim.made_at || "").localeCompare(a.claim.made_at || ""));
}

export function getEntityPowerSignals(entity: Entity): {
  compute: string;
  capital: string;
  mindshare: string;
  discoursePassed: boolean;
  rationale_zh: string;
  rationale_en: string;
} {
  const s = entity.selection_signals;
  const m = entity.selection_metrics;
  const compute = String(
    s?.compute_control_tier ?? m?.compute_control_tier ?? (entity.type === "organization" ? "LAB" : "—")
  );
  const capital =
    s?.capital_allocation_tier !== undefined
      ? String(s.capital_allocation_tier)
      : m?.capital_influence_usd_b !== undefined && m.capital_influence_usd_b !== null
      ? `$${m.capital_influence_usd_b}B`
      : entity.type === "organization"
      ? "LAB"
      : "—";
  const mindshare =
    s?.search_mindshare_tier !== undefined
      ? String(s.search_mindshare_tier)
      : typeof m?.search_mindshare === "object" && m.search_mindshare
      ? String(m.search_mindshare.tier ?? m.search_mindshare.composite_score ?? "—")
      : m?.search_mindshare !== undefined
      ? String(m.search_mindshare)
      : entity.type === "organization"
      ? "LAB"
      : "—";

  return {
    compute,
    capital,
    mindshare,
    discoursePassed: Boolean(
      s?.public_discourse_gate_passed ?? m?.public_discourse_gate_passed ?? true
    ),
    rationale_zh: s?.rationale_zh ?? m?.rationale_zh ?? entity.notes ?? "",
    rationale_en: s?.rationale_en ?? m?.rationale_en ?? entity.notes ?? "",
  };
}
