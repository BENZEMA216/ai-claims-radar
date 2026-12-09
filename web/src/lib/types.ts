export type Lang = "zh" | "en";

export type Region = "US" | "CN" | "GLOBAL";
export type EntityType = "person" | "organization";
export type Archetype =
  | "hyperscaler_silicon"
  | "frontier_scientist"
  | "star_startup"
  | "top_vc_capital"
  | "policy_political"
  | "analyst_contrarian"
  | "official_org";

export type ClaimType = "prediction" | "thesis" | "promise";
export type Verdict =
  | "confirmed"
  | "partially_confirmed"
  | "refuted"
  | "contested"
  | "pending";

export interface Affiliation {
  org: string;
  role: string;
  start_date?: string | null;
  end_date?: string | null;
  is_current?: boolean;
  notes?: string;
}

export interface Channel {
  platform: string;
  handle_or_url: string;
  acquisition_mode: string;
  language?: string;
  verified?: boolean;
  notes?: string;
}

export interface SelectionSignals {
  search_mindshare_tier?: string | number;
  compute_control_tier?: string | number;
  capital_allocation_tier?: string | number;
  capital_influence_usd_b?: number | null;
  public_discourse_gate_passed?: boolean;
  rationale_zh?: string;
  rationale_en?: string;
}

export interface SelectionMetrics {
  search_mindshare?:
    | number
    | string
    | {
        google_trends_score?: number | null;
        cn_search_index_score?: number | null;
        composite_score?: number | null;
        tier?: string;
      };
  compute_control_tier?: string | number;
  capital_influence_usd_b?: number | null;
  public_discourse_gate_passed?: boolean;
  rationale_zh?: string;
  rationale_en?: string;
}

export interface Entity {
  id: string;
  blog_id?: string;
  type: EntityType;
  region: Region;
  archetype: Archetype;
  priority_tier?: "tier1" | "tier2" | "tier3";
  name_en: string;
  name_zh: string;
  aliases?: string[];
  current_role_2026?: string;
  current_role?: string;
  primary_org?: string;
  affiliations_history?: Affiliation[];
  selection_signals?: SelectionSignals;
  selection_metrics?: SelectionMetrics;
  channels?: Channel[];
  primary_channels?: Channel[];
  impact_mindshare_score: number;
  blog_url?: string | null;
  rss_or_feed_url?: string | null;
  github_or_alt_url?: string | null;
  acquisition_mode?: string | null;
  notes?: string;
}

export interface SourceRef {
  source_id: string;
  locator?: string | null;
  url?: string | null;
  archive_url?: string | null;
  title?: string | null;
  platform?: string | null;
  published_at?: string | null;
}

export interface QuantitativeTarget {
  metric: string;
  comparator: ">=" | ">" | "=" | "<=" | "<" | "range" | "qualitative";
  value: number | string;
  unit?: string;
}

export interface Claim {
  id: string;
  entity_id: string;
  claim_type: ClaimType;
  topic_tags: string[];
  made_at: string;
  target_deadline: string | null;
  claim_summary_zh: string;
  claim_summary_en: string;
  exact_quote: string;
  source_refs: SourceRef[];
  reasoning_summary_zh: string;
  reasoning_summary_en: string;
  reasoning_premises: string[];
  certainty_tone: string;
  is_contrarian: boolean;
  dedup_group_id?: string | null;
  supersedes_claim_id?: string | null;
  quantitative_target?: QuantitativeTarget | null;
  notes?: string;
}

export interface FactEvidence {
  label: string;
  url: string;
  published_at: string | null;
  metric_or_excerpt: string;
  archive_url?: string | null;
  source_quality_tier?:
    | "primary_official"
    | "peer_reviewed_benchmark"
    | "financial_filing"
    | "reputable_media"
    | "community_telemetry"
    | string;
}

export interface Verification {
  id: string;
  claim_id: string;
  as_of_date: string;
  current_fact_zh: string;
  current_fact_en: string;
  fact_evidence: FactEvidence[];
  verdict: Verdict;
  score: number | null;
  gap_analysis_zh: string;
  gap_analysis_en: string;
  gap_taxonomy: string[];
  direction_right_timing_wrong: boolean;
  confidence: number;
  review_status: string;
  previous_verification_id?: string | null;
  next_recheck_date?: string | null;
  verified_by?: string;
  reviewer_notes?: string;
}

export interface GapPatternEntry {
  taxonomy_code: string;
  count: number;
  share?: number;
}

export interface StanceFlipRecord {
  topic_tag: string;
  earlier_claim_id: string;
  later_claim_id: string;
  flip_date?: string | null;
  summary_zh?: string;
  summary_en?: string;
}

export interface ScorecardSnapshot {
  id: string;
  entity_id: string;
  as_of_date: string;
  window_start?: string;
  window_end?: string;
  total_claims: number;
  claims_by_type?: {
    prediction: number;
    thesis: number;
    promise: number;
  };
  resolved_predictions: number;
  verdict_breakdown?: {
    confirmed: number;
    partially_confirmed: number;
    refuted: number;
    contested: number;
    pending: number;
  };
  strict_accuracy_rate: number | null;
  directional_accuracy_rate: number | null;
  direction_right_timing_wrong_count?: number;
  min_sample_qualified: boolean;
  min_sample_threshold?: number;
  contrarian_claim_count?: number;
  contrarian_accuracy_rate?: number | null;
  quadrant_metrics?: {
    impact_mindshare_score: number;
    accuracy_score: number | null;
    quadrant_label:
      | "high_impact_high_accuracy"
      | "high_impact_low_accuracy"
      | "niche_oracle"
      | "low_impact_low_accuracy"
      | "unqualified_small_sample";
  };
  top_gap_patterns: GapPatternEntry[];
  stance_flip_count: number;
  stance_flips?: StanceFlipRecord[];
  methodology_version?: string;
  generated_at?: string;
}

export interface DatasetMetadata {
  as_of_date: string;
  generated_at: string;
  source_mode: "public_bundle" | "workspace_fallback";
  dataset_sources: string[];
  total_entities: number;
  total_persons: number;
  total_official_labs: number;
  total_claims: number;
  total_verifications: number;
  active_scorecards: number;
  qualified_entities: number;
  min_sample_threshold: number;
  firewall_verified: boolean;
}

export interface CoverageLabRow {
  org_entity_id: string;
  name_en: string;
  name_zh: string;
  region: Region;
  priority_tier: string;
  acquisition_mode: string;
  status: string;
  urls_discovered: number;
  docs_archived: number;
  signal_docs: number;
  noise_docs: number;
  verified_claims: number;
  earliest_date: string | null;
  latest_date: string | null;
  last_crawled_at: string | null;
  blog_url?: string | null;
}

export interface CoverageTierStat {
  total: number;
  active: number;
  qualified: number;
}

export interface CoverageLedger {
  generated_at: string;
  as_of_date: string;
  census_live: boolean;
  total_official_census_docs: number;
  total_curated_primary_docs: number;
  total_raw_docs_scanned: number;
  total_urls_indexed: number;
  total_signal_docs: number;
  total_noise_docs: number;
  total_entities: number;
  active_entities: number;
  qualified_entities: number;
  total_official_labs: number;
  covered_official_labs: number;
  total_claims: number;
  total_verifications: number;
  verbatim_sha256_rate: number;
  recheck_queue_pending: number;
  tiers: {
    tier1: CoverageTierStat;
    tier2: CoverageTierStat;
    tier3: CoverageTierStat;
  };
  tier1_persons_total: number;
  tier1_persons_covered: number;
  year_distribution: Record<string, number>;
  claim_type_split: {
    prediction: number;
    promise: number;
    thesis: number;
  };
  verdict_split: {
    confirmed: number;
    partially_confirmed: number;
    refuted: number;
    contested: number;
    pending: number;
  };
  official_labs_matrix: CoverageLabRow[];
}

export interface CalibrationPurgedItem {
  id: string;
  entity_id: string;
  shard?: string;
  rule: string;
  primary_rule?: string;
  in_round1_sample?: boolean;
  in_round2_sample?: boolean;
  in_round3_sample?: boolean;
  round2_index?: string;
  round2_flag?: string;
  round2_flag_zh?: string;
  round3_index?: string;
  round3_flag?: string;
  round3_flag_zh?: string;
  old_verdict?: Verdict | string | null;
  reason_zh: string;
  reason_en: string;
  claim_summary_zh: string;
  claim_summary_en: string;
}

export interface CalibrationRecalibratedItem {
  id: string;
  entity_id: string;
  shard?: string;
  rule?: string;
  primary_rule?: string;
  in_round1_sample?: boolean;
  in_round2_sample?: boolean;
  in_round3_sample?: boolean;
  round2_index?: string;
  round2_flag?: string;
  round2_flag_zh?: string;
  round3_index?: string;
  round3_flag?: string;
  round3_flag_zh?: string;
  old_verdict: Verdict | string;
  new_verdict: Verdict | string;
  old_score: number | null;
  new_score: number | null;
  reason_zh: string;
  reason_en: string;
  claim_summary_zh: string;
  claim_summary_en: string;
}

export interface CalibrationV2Report {
  available: boolean;
  generated_at: string;
  summary: {
    round1_audited: number;
    before_claims: number;
    after_claims: number;
    total_purged: number;
    total_recalibrated: number;
    purge_rate_pct?: number;
    shards_calibrated?: number;
    round1_purged_count?: number;
    round1_recalibrated_count?: number;
    purged_by_rule: Record<string, number>;
  };
  purged: CalibrationPurgedItem[];
  recalibrated: CalibrationRecalibratedItem[];
}

export interface CalibrationV3Report {
  available: boolean;
  generated_at: string;
  summary: {
    round2_audited: number;
    before_claims: number;
    after_claims: number;
    purged_count: number;
    recalibrated_count: number;
    total_purged: number;
    total_recalibrated: number;
    purge_rate_pct?: number;
    purged_by_rule: Record<string, number>;
    recalibrated_by_direction?: {
      upgraded_to_confirmed?: number;
      downgraded_to_refuted?: number;
      deferred_to_pending?: number;
    };
    pc_before: number;
    pc_after: number;
    pc_reduction_pct?: number;
    pc_share_total_pct?: number;
    pc_share_resolved_pct?: number;
    verdict_counts?: Record<string, number>;
    shards_calibrated?: number;
    round2_flagged_total?: number;
    round2_purged_count?: number;
    round2_recalibrated_count?: number;
  };
  purged: CalibrationPurgedItem[];
  recalibrated: CalibrationRecalibratedItem[];
}

export interface CalibrationV31Report {
  available: boolean;
  generated_at: string;
  summary: {
    round3_audited: number;
    round3_human_agreed: number;
    round3_blind_accuracy_pct: number;
    v3_baseline_claims: number;
    post_v3_1_claims: number;
    live_corpus_claims: number;
    purged_count: number;
    recalibrated_count: number;
    total_purged: number;
    total_recalibrated: number;
    total_fixes: number;
    purged_by_rule: Record<string, number>;
    shards_calibrated?: number;
    round3_flagged_total?: number;
    round3_purged_count?: number;
    round3_recalibrated_count?: number;
  };
  purged: CalibrationPurgedItem[];
  recalibrated: CalibrationRecalibratedItem[];
}

export interface CalibrationV4R7AdversarialItem {
  id: string;
  entity_id: string;
  made_at: string;
  verdict: Verdict | string;
  score: number | null;
  claim_summary_zh: string;
  claim_summary_en: string;
  shard?: string;
}

export interface CalibrationV4R7Report {
  available: boolean;
  as_of_date?: string;
  generated_at: string;
  summary: {
    before_wave5_7_claims: number;
    after_wave5_7_claims: number;
    before_corpus_claims: number;
    after_corpus_claims: number;
    purged_count: number;
    total_purged: number;
    recalibrated_count: number;
    total_recalibrated: number;
    purge_rate_wave5_7_pct?: number;
    purged_by_rule: Record<string, number>;
    shards_calibrated?: number;
    adversarial_misses_added: number;
    adversarial_verdict_counts?: Record<string, number>;
    wave9_new_claims_added: number;
    wave9_by_shard?: Record<string, number>;
    verdict_counts?: Record<string, number>;
  };
  purged: CalibrationPurgedItem[];
  recalibrated: CalibrationRecalibratedItem[];
  adversarial_additions: CalibrationV4R7AdversarialItem[];
}

export interface RecallPrecisionRound {
  round: number;
  label_en: string;
  label_zh: string;
  audited_claims: number;
  agreed_claims: number;
  accuracy_pct: number;
  flagged_claims: number;
  calibration_version: string;
}

export interface RecallIconicItem {
  id: string;
  entity_id: string;
  region: Region;
  made_at: string;
  claim_title_zh: string;
  claim_title_en: string;
  external_wiki_source: string;
  external_source_url: string;
  expected_polarity: "hit" | "miss" | "mixed" | "pending" | string;
  policy_eligible: boolean;
  exclusion_rule: string | null;
  status: "captured" | "missed_gap" | "excluded_by_policy" | string;
  matched_claim_id: string | null;
  matched_verdict?: Verdict | string | null;
  notes_zh: string;
  notes_en: string;
}

export interface RecallDocumentGoldClaim {
  gold_id: string;
  excerpt_quote: string;
  summary_zh: string;
  summary_en: string;
  status: "captured" | "missed_extraction" | "excluded_r1_r2" | string;
  matched_claim_id: string | null;
  matched_verdict?: Verdict | string | null;
  reason_zh: string;
  reason_en: string;
}

export interface RecallDocumentAudit {
  doc_id: string;
  source_id: string;
  entity_id: string;
  region: Region;
  title_zh: string;
  title_en: string;
  published_at: string;
  source_url: string;
  gold_claims: RecallDocumentGoldClaim[];
}

export interface SampleTierCounts {
  core_10: number;
  mid_5_9: number;
  early_lt5: number;
}

export interface RecallBenchmarkReport {
  available: boolean;
  as_of_date: string;
  generated_at: string;
  precision_history: {
    total_blind_audited: number;
    v3_1_fixes_applied: number;
    rounds: RecallPrecisionRound[];
  };
  tier1_coverage: {
    total_tier1_persons: number;
    qualified_tier1_persons: number;
    tier1_qualified_pct: number;
    min_resolved_among_tier1: number;
    under_5_entity_ids: string[];
    sample_tier_counts?: SampleTierCounts;
  };
  sample_tier_counts?: SampleTierCounts;
  iconic_recall: {
    present: boolean;
    total_items: number;
    policy_eligible: number;
    captured: number;
    recall_pct: number;
    missed_gap: number;
    us_global_eligible: number;
    us_global_captured: number;
    us_global_recall_pct: number;
    cn_eligible: number;
    cn_captured: number;
    cn_recall_pct: number;
    policy_excluded_controls: number;
    policy_excluded_clean: number;
    policy_exclusion_compliance_pct: number;
    polarity_breakdown_eligible: Record<string, number>;
    unique_leaders_covered: number;
    neutral_external_sources: string[];
    methodology_zh: string;
    methodology_en: string;
  };
  document_extraction_recall: {
    present: boolean;
    total_documents: number;
    us_documents: number;
    cn_documents: number;
    total_gold_eligible: number;
    captured: number;
    recall_pct: number;
    missed_extraction: number;
    us_gold_eligible: number;
    us_captured: number;
    us_recall_pct: number;
    cn_gold_eligible: number;
    cn_captured: number;
    cn_recall_pct: number;
    noise_excluded_r1_r2: number;
    noise_rejected_clean: number;
    noise_rejection_rate_pct: number;
    methodology_zh: string;
    methodology_en: string;
  };
  iconic_items: RecallIconicItem[];
  document_audits: RecallDocumentAudit[];
}

export interface FullDataset {
  metadata: DatasetMetadata;
  entities: Entity[];
  claims: Claim[];
  verifications: Verification[];
  scorecards: ScorecardSnapshot[];
  coverage_ledger: CoverageLedger;
  calibration_v2: CalibrationV2Report;
  calibration_v3: CalibrationV3Report;
  calibration_v3_1: CalibrationV31Report;
  calibration_v4_r7: CalibrationV4R7Report;
  recall_benchmark: RecallBenchmarkReport;
  audit_round2_30: string[];
  audit_round3_30: string[];
  audit_round4_50: string[];
}

export interface EnrichedClaim {
  claim: Claim;
  entity: Entity | null;
  verification: Verification | null;
}
