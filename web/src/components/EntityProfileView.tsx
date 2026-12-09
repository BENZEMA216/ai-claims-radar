"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { VerdictBadge } from "./VerdictBadge";
import {
  cleanEnglishText,
  formatChannelHandle,
  formatEntityDisplayName,
  formatEntityOrg,
  formatEntityRationale,
  formatEntityRole,
  hasCjk,
  pickClaimSummary,
  pickReasoningSummary,
} from "@/lib/format";
import {
  ARCHETYPE_LABELS,
  VERDICT_META,
  formatClaimType,
  formatDeadline,
  formatPercent,
  formatRegion,
  formatTaxonomyCode,
} from "@/lib/i18n";
import { getEntityPowerSignals } from "@/lib/data";
import {
  accuracySemanticColor,
  computePowerIndex,
} from "@/lib/powerIndex";
import { exportEntityCardPng } from "@/lib/shareCard";
import type {
  EnrichedClaim,
  Entity,
  ScorecardSnapshot,
  Verdict,
} from "@/lib/types";

interface EntityProfileViewProps {
  entity: Entity;
  scorecard: ScorecardSnapshot | null;
  claims: EnrichedClaim[];
  minSampleThreshold: number;
  totalEntities?: number;
}

function tierToBars(tier: string): number {
  const u = tier.trim().toUpperCase();
  if (u === "S" || u === "5") return 4;
  if (u === "A" || u === "4") return 3;
  if (u === "B" || u === "3") return 2;
  if (u === "C" || u === "2" || u === "1") return 1;
  return 0;
}

export function EntityProfileView({
  entity,
  scorecard,
  claims,
  minSampleThreshold,
  totalEntities = 202,
}: EntityProfileViewProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [verdictFilter, setVerdictFilter] = useState<"ALL" | Verdict>("ALL");
  const [exported, setExported] = useState(false);

  const signals = getEntityPowerSignals(entity);
  const power = computePowerIndex(entity, scorecard);
  const channels = entity.channels ?? entity.primary_channels ?? [];
  const affiliations = entity.affiliations_history ?? [];

  const reversalClaims = useMemo(() => {
    return claims.filter(
      (item) =>
        Boolean(item.claim.supersedes_claim_id) ||
        Boolean(item.verification?.gap_taxonomy?.includes("stance_reversal"))
    );
  }, [claims]);

  const filteredClaims = useMemo(() => {
    const arr = claims.filter((item) => {
      if (verdictFilter === "ALL") return true;
      return item.verification?.verdict === verdictFilter;
    });
    return [...arr].sort((a, b) =>
      sortOrder === "desc"
        ? (b.claim.made_at || "").localeCompare(a.claim.made_at || "")
        : (a.claim.made_at || "").localeCompare(b.claim.made_at || "")
    );
  }, [claims, verdictFilter, sortOrder]);

  const maxGapCount = useMemo(() => {
    if (!scorecard || scorecard.top_gap_patterns.length === 0) return 1;
    return Math.max(...scorecard.top_gap_patterns.map((g) => g.count), 1);
  }, [scorecard]);

  const handleExportReport = async () => {
    await exportEntityCardPng(
      entity,
      scorecard,
      claims,
      scorecard?.as_of_date ?? "2026-12-06",
      lang
    );
    setExported(true);
    setTimeout(() => setExported(false), 2400);
  };

  const renderTierBlocks = (tier: string) => {
    const filled = tierToBars(tier);
    return (
      <div className="flex items-center gap-1" aria-hidden="true">
        {[1, 2, 3, 4].map((slot) => (
          <span
            key={slot}
            className={`inline-block h-2 w-4 ${
              slot <= filled ? "bg-ink" : "bg-hairline"
            }`}
          />
        ))}
      </div>
    );
  };

  const displayRole = formatEntityRole(entity, lang);
  const displayOrg = formatEntityOrg(entity, lang);
  const showOrgSuffix =
    Boolean(entity.primary_org) &&
    displayOrg &&
    !displayRole.toLowerCase().includes(displayOrg.toLowerCase());

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      {/* Breadcrumb */}
      <nav
        aria-label={isZh ? "面包屑导航" : "Breadcrumb"}
        className={`flex flex-wrap items-center gap-2 text-[11px] text-inkDim ${
          isZh ? "font-sans" : "font-mono uppercase tracking-wider"
        }`}
      >
        <Link href={withLang("/", lang)} className="hover:text-ink">
          {isZh ? "01 战绩图表" : "01 SCORECARD"}
        </Link>
        <span>/</span>
        <Link href={withLang("/directory", lang)} className="hover:text-ink">
          {isZh ? "人物与机构名录" : "ENTITIES"}
        </Link>
        <span>/</span>
        <span className="font-mono text-inkMuted">{entity.id}</span>
      </nav>

      {/* Entity Header */}
      <header className="mt-5 border-b border-hairline pb-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <EntityAvatar
              entity={entity}
              size={56}
              ringColor={
                scorecard
                  ? accuracySemanticColor(scorecard.strict_accuracy_rate)
                  : "#C8C2B6"
              }
              ringStyle={
                scorecard && !scorecard.min_sample_qualified ? "dashed" : "solid"
              }
              ringWidth={2.5}
              className="mt-1"
            />
            <div>
              <div
                className={`flex flex-wrap items-center gap-2 text-[11px] ${
                  isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                }`}
              >
                <span className="border border-hairline bg-canvas px-2 py-0.5 text-inkMuted">
                  {formatRegion(entity.region, lang)}
                </span>
                <span className="border border-hairline bg-canvas px-2 py-0.5 text-inkMuted">
                  {isZh
                    ? ARCHETYPE_LABELS[entity.archetype].zh
                    : ARCHETYPE_LABELS[entity.archetype].en}
                </span>
                <span className="font-mono text-[11px] text-inkDim">
                  {(entity.priority_tier ?? "tier2").toUpperCase()}
                </span>
                {scorecard ? (
                  <span
                    className={`border px-2 py-0.5 font-semibold ${
                      scorecard.min_sample_qualified
                        ? "border-ink bg-ink text-white"
                        : "border-hairlineStrong bg-canvas text-inkMuted"
                    }`}
                  >
                    {scorecard.min_sample_qualified
                      ? isZh
                        ? "统计达标主榜"
                        : "STATISTICALLY QUALIFIED"
                      : isZh
                      ? `样本积累中 (${scorecard.resolved_predictions}/${minSampleThreshold})`
                      : `SAMPLE BUILDING (${scorecard.resolved_predictions}/${minSampleThreshold})`}
                  </span>
                ) : (
                  <span className="border border-hairline bg-canvas px-2 py-0.5 text-inkDim">
                    {isZh ? "待采集候选主体" : "QUEUED FOR ACQUISITION"}
                  </span>
                )}
              </div>

              <h1 className="mt-3 text-2xl font-semibold tracking-tight text-ink sm:text-3xl lg:text-4xl">
                {formatEntityDisplayName(entity, lang)}
              </h1>

              <p className="mt-2 text-sm text-inkMuted">
                {displayRole}
                {showOrgSuffix ? ` · ${displayOrg}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportReport}
              className={`rounded-[9px] border border-[#DCD7CD] bg-white px-4 py-2 font-sans text-xs font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
                isZh ? "font-sans tracking-wide" : "font-mono uppercase tracking-wider"
              }`}
            >
              {exported
                ? isZh
                  ? "战绩图卡已导出 ✓"
                  : "REPORT PNG EXPORTED ✓"
                : isZh
                ? "导出战绩图卡 PNG"
                : "EXPORT REPORT CARD PNG"}
            </button>
            <Link
              href={withLang("/", lang)}
              className={`border border-hairlineStrong bg-canvas px-4 py-2.5 text-xs text-ink transition-colors hover:border-ink hover:bg-hover ${
                isZh ? "font-sans tracking-wide" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "← 返回图表" : "← SCORECARD"}
            </Link>
          </div>
        </div>

        {/* Crisp 3-Pillar Power Signal Bar + Discourse Gate */}
        <div className="mt-7 grid grid-cols-1 border-y border-hairline py-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="py-2 sm:pr-5 lg:border-r lg:border-hairline">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "01 · 算力掌控" : "01 · COMPUTE CONTROL"}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="font-mono text-2xl font-semibold text-ink">
                {signals.compute}
              </span>
              {renderTierBlocks(signals.compute)}
            </div>
          </div>

          <div className="border-t border-hairlineSubtle py-2 sm:border-t-0 sm:px-5 lg:border-r lg:border-hairline">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "02 · 资本影响力" : "02 · CAPITAL INFLUENCE"}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <span className="font-mono text-2xl font-semibold text-ink">
                {signals.capital}
              </span>
              {renderTierBlocks(signals.capital)}
            </div>
          </div>

          <div className="border-t border-hairlineSubtle py-2 sm:pr-5 lg:border-r lg:border-t-0 lg:border-hairline lg:px-5">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "03 · 搜索心智与影响力" : "03 · SEARCH MINDSHARE & POWER"}
            </div>
            <div className="mt-2 flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2">
                <span className="font-mono text-2xl font-semibold text-ink">
                  {signals.mindshare}
                </span>
                <span className="font-mono text-[11px] text-inkDim tabular-nums">
                  {isZh ? "影响力 " : "POWER "}
                  {power.score.toFixed(1)}/100
                </span>
              </div>
              {renderTierBlocks(signals.mindshare)}
            </div>
          </div>

          <div className="border-t border-hairlineSubtle py-2 sm:pl-5 lg:border-t-0">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "04 · 公开讨论门槛" : "04 · PUBLIC DISCOURSE GATE"}
            </div>
            <div className="mt-2.5 flex items-center gap-2">
              <span className="inline-block h-2 w-2 bg-verdict-confirmed" />
              <span
                className={`text-xs font-semibold text-verdict-confirmed ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {signals.discoursePassed
                  ? isZh
                    ? "已通过 (2022–2026)"
                    : "PASSED (2022–2026)"
                  : isZh
                  ? "待核验"
                  : "PENDING"}
              </span>
            </div>
          </div>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-inkMuted">
          <span
            className={`mr-2 text-[10px] text-inkDim ${
              isZh ? "font-sans font-medium" : "font-mono uppercase tracking-wider"
            }`}
          >
            {isZh ? "入选客观依据：" : "SELECTION RATIONALE:"}
          </span>
          {formatEntityRationale(entity, lang)}
        </p>
      </header>

      {/* 30:70 DE-NESTED BODY */}
      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-12">
        <aside className="divide-y divide-hairline lg:col-span-4 lg:border-r lg:border-hairline lg:pr-8">
          <section className="pb-6">
            <div
              className={`text-[11px] font-semibold text-ink ${
                isZh
                  ? "font-sans tracking-wide"
                  : "font-mono uppercase tracking-[0.12em]"
              }`}
            >
              {isZh ? "01 · 准确率战绩卡" : "01 · ACCURACY SCORECARD"}
            </div>

            {scorecard ? (
              <div className="mt-4">
                <div className="grid grid-cols-2 border-y border-hairline py-3">
                  <div className="border-r border-hairline pr-3">
                    <div
                      className={`text-[10px] text-inkDim ${
                        isZh ? "font-sans" : "font-mono uppercase"
                      }`}
                    >
                      {isZh ? "严格准确率" : "STRICT ACC"}
                    </div>
                    <div className="mt-1 font-mono text-3xl font-semibold text-ink tabular-nums">
                      {formatPercent(scorecard.strict_accuracy_rate)}
                    </div>
                  </div>
                  <div className="pl-4">
                    <div
                      className={`text-[10px] text-inkDim ${
                        isZh ? "font-sans" : "font-mono uppercase"
                      }`}
                    >
                      {isZh ? "方向准确率" : "DIRECTIONAL"}
                    </div>
                    <div className="mt-1 font-mono text-3xl font-semibold text-verdict-confirmed tabular-nums">
                      {formatPercent(scorecard.directional_accuracy_rate)}
                    </div>
                  </div>
                </div>

                <dl className="mt-3 divide-y divide-hairlineSubtle font-mono text-xs">
                  <div className="flex items-center justify-between py-2">
                    <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                      {isZh ? "已收录观点总数" : "TOTAL CLAIMS"}
                    </dt>
                    <dd className="text-ink tabular-nums">
                      {scorecard.total_claims}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                      {isZh ? "已出结果观点数" : "RESOLVED"}
                    </dt>
                    <dd className="text-ink tabular-nums">
                      {scorecard.resolved_predictions}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                      {isZh ? "方向对 · 时间偏差" : "DIR RIGHT · TIMING WRONG"}
                    </dt>
                    <dd className="text-verdict-partial tabular-nums">
                      {scorecard.direction_right_timing_wrong_count ?? 0}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                      {isZh ? "逆向观点数" : "CONTRARIAN"}
                    </dt>
                    <dd className="text-ink tabular-nums">
                      {scorecard.contrarian_claim_count ?? 0}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                      {isZh ? "公开立场反转" : "STANCE FLIPS"}
                    </dt>
                    <dd className="text-ink tabular-nums">
                      {Math.max(scorecard.stance_flip_count, reversalClaims.length)}
                    </dd>
                  </div>
                </dl>

                {scorecard.verdict_breakdown && (
                  <div className="mt-4 pt-2">
                    <div
                      className={`text-[10px] text-inkDim ${
                        isZh ? "font-sans" : "font-mono uppercase"
                      }`}
                    >
                      {isZh ? "判定结果分布" : "VERDICT BREAKDOWN"}
                    </div>
                    <div className="mt-2 grid grid-cols-5 border border-hairline font-mono text-[10px] tabular-nums">
                      <div className="border-r border-hairline py-1.5 text-center text-verdict-confirmed">
                        <div className="font-semibold">
                          {scorecard.verdict_breakdown.confirmed}
                        </div>
                        <div className={`text-[8.5px] opacity-80 ${isZh ? "font-sans" : ""}`}>
                          {isZh ? "应验" : "CONF"}
                        </div>
                      </div>
                      <div className="border-r border-hairline py-1.5 text-center text-verdict-partial">
                        <div className="font-semibold">
                          {scorecard.verdict_breakdown.partially_confirmed}
                        </div>
                        <div className={`text-[8.5px] opacity-80 ${isZh ? "font-sans" : ""}`}>
                          {isZh ? "部分" : "PART"}
                        </div>
                      </div>
                      <div className="border-r border-hairline py-1.5 text-center text-verdict-refuted">
                        <div className="font-semibold">
                          {scorecard.verdict_breakdown.refuted}
                        </div>
                        <div className={`text-[8.5px] opacity-80 ${isZh ? "font-sans" : ""}`}>
                          {isZh ? "证伪" : "REFU"}
                        </div>
                      </div>
                      <div className="border-r border-hairline py-1.5 text-center text-verdict-contested">
                        <div className="font-semibold">
                          {scorecard.verdict_breakdown.contested}
                        </div>
                        <div className={`text-[8.5px] opacity-80 ${isZh ? "font-sans" : ""}`}>
                          {isZh ? "争议" : "CONT"}
                        </div>
                      </div>
                      <div className="py-1.5 text-center text-verdict-pending">
                        <div className="font-semibold">
                          {scorecard.verdict_breakdown.pending}
                        </div>
                        <div className={`text-[8.5px] opacity-80 ${isZh ? "font-sans" : ""}`}>
                          {isZh ? "待验" : "PEND"}
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="mt-3 font-mono text-xs text-inkDim">
                {isZh
                  ? `已纳入 ${totalEntities} 个客观名录池，等待首批四层观点抽取与核验。`
                  : `Included in the ${totalEntities}-entity objective roster; awaiting initial 4-layer extraction pass.`}
              </p>
            )}
          </section>

          {scorecard && scorecard.top_gap_patterns.length > 0 && (
            <section className="py-6">
              <div
                className={`text-[11px] font-semibold text-ink ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "02 · 高频偏差指纹" : "02 · RECURRING GAP FINGERPRINT"}
              </div>
              <div className="mt-4 space-y-3">
                {scorecard.top_gap_patterns.map((item) => {
                  const pct = Math.round((item.count / maxGapCount) * 100);
                  return (
                    <div key={item.taxonomy_code}>
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span
                          className={`truncate text-ink ${
                            isZh ? "font-sans" : "font-mono"
                          }`}
                        >
                          {formatTaxonomyCode(item.taxonomy_code, lang)}
                        </span>
                        <span className="shrink-0 font-mono text-inkDim tabular-nums">
                          ×{item.count}
                        </span>
                      </div>
                      <div className="mt-1 h-1.5 w-full bg-panel">
                        <div
                          className="h-full bg-ink"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <div className="mt-0.5 font-mono text-[9px] text-inkDim">
                        {item.taxonomy_code}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {affiliations.length > 0 && (
            <section className="py-6">
              <div
                className={`text-[11px] font-semibold text-ink ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "03 · 任职与机构履历" : "03 · AFFILIATIONS HISTORY"}
              </div>
              <div className="mt-3 divide-y divide-hairlineSubtle">
                {affiliations.map((aff, idx) => (
                  <div key={`${aff.org}-${idx}`} className="py-2.5 first:pt-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-ink">
                        {isZh ? aff.org : cleanEnglishText(aff.org)}
                      </span>
                      <span className="font-mono text-[10px] text-inkDim tabular-nums">
                        {aff.start_date ?? "?"} —{" "}
                        {aff.is_current
                          ? isZh
                            ? "至今"
                            : "PRESENT"
                          : aff.end_date ?? "?"}
                      </span>
                    </div>
                    <div className="mt-0.5 text-xs text-inkMuted">
                      {isZh ? aff.role : cleanEnglishText(aff.role)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {channels.length > 0 && (
            <section className="pt-6">
              <div
                className={`text-[11px] font-semibold text-ink ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "04 · 一手采集信源渠道" : "04 · VERIFIED ACQUISITION CHANNELS"}
              </div>
              <div className="mt-3 divide-y divide-hairlineSubtle">
                {channels.map((ch, idx) => {
                  const formatted = formatChannelHandle(ch, lang);
                  return (
                    <div key={`${ch.platform}-${idx}`} className="py-2.5 first:pt-0">
                      <div className="flex items-center justify-between gap-2 font-mono text-[10px] uppercase">
                        <span className="text-inkMuted">{ch.platform}</span>
                        <span className="text-inkDim">{ch.acquisition_mode}</span>
                      </div>
                      <div className="mt-1 break-all font-mono text-[11px]">
                        {formatted.isUrl ? (
                          <a
                            href={formatted.label}
                            target="_blank"
                            rel="noreferrer"
                            className="text-ink underline decoration-hairlineStrong underline-offset-2 hover:decoration-ink"
                          >
                            {formatted.label} ↗
                          </a>
                        ) : (
                          <span className="text-ink">{formatted.label}</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </aside>

        {/* RIGHT 70% (8 cols): Stance Flips + Chronological Claims Ledger */}
        <div className="space-y-8 lg:col-span-8">
          <section className="border-b border-hairline pb-6">
            <div className="flex items-center justify-between pb-3">
              <span
                className={`text-[11px] font-semibold text-ink ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "公开立场反转与修正标记" : "STANCE-FLIP & REVERSAL MARKERS"}
              </span>
              <span className="font-mono text-[11px] text-inkDim tabular-nums">
                {isZh
                  ? `${reversalClaims.length} 条已标记`
                  : `${reversalClaims.length} FLAGGED`}
              </span>
            </div>

            {reversalClaims.length > 0 ? (
              <div className="divide-y divide-hairlineSubtle border-t border-hairlineSubtle">
                {reversalClaims.map(({ claim, verification }) => (
                  <Link
                    key={claim.id}
                    href={withLang(`/claims/${claim.id}`, lang)}
                    className="flex flex-wrap items-start justify-between gap-3 py-3.5 transition-colors hover:bg-panel/60"
                  >
                    <div className="min-w-0 flex-1 border-l-2 border-verdict-refuted pl-3">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                        <span
                          className={`font-semibold text-verdict-refuted ${
                            isZh ? "font-sans" : "uppercase"
                          }`}
                        >
                          {isZh ? "立场反转" : "STANCE REVERSAL"}
                        </span>
                        <span className="text-inkDim">{claim.made_at}</span>
                        {claim.supersedes_claim_id && (
                          <span className="text-inkMuted">
                            {isZh ? "替代 " : "SUPERSEDES "}
                            {claim.supersedes_claim_id}
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-ink">
                        {pickClaimSummary(claim, lang)}
                      </p>
                    </div>
                    <VerdictBadge
                      verdict={verification?.verdict}
                      score={verification?.score}
                    />
                  </Link>
                ))}
              </div>
            ) : (
              <p className="font-mono text-[11px] text-inkDim">
                {isZh
                  ? "在当前已核验观点中暂未标记公开立场反转记录。"
                  : "No explicit stance reversals (stance_reversal or supersedes_claim_id) flagged in currently verified claims."}
              </p>
            )}
          </section>

          <section>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
              <div className="flex items-baseline gap-2">
                <h2
                  className={`text-xs font-semibold text-ink ${
                    isZh
                      ? "font-sans tracking-wide"
                      : "font-mono uppercase tracking-[0.12em]"
                  }`}
                >
                  {isZh
                    ? "2022–2026 已核验观点时间轴"
                    : "2022–2026 CHRONOLOGICAL CLAIMS TIMELINE"}
                </h2>
                <span className="font-mono text-[11px] text-inkDim tabular-nums">
                  ({filteredClaims.length})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex border border-hairline bg-canvas">
                  {(
                    [
                      "ALL",
                      "confirmed",
                      "partially_confirmed",
                      "refuted",
                      "contested",
                      "pending",
                    ] as const
                  ).map((v) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setVerdictFilter(v)}
                      className={`border-r border-hairline px-2 py-1 text-[10px] last:border-r-0 ${
                        isZh ? "font-sans" : "font-mono uppercase"
                      } ${
                        verdictFilter === v
                          ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                          : "text-inkMuted hover:bg-hover hover:text-ink"
                      }`}
                    >
                      {v === "ALL"
                        ? isZh
                          ? "全部"
                          : "ALL"
                        : isZh
                        ? VERDICT_META[v].shortZh
                        : v === "partially_confirmed"
                        ? "PART"
                        : v === "confirmed"
                        ? "CONF"
                        : v === "refuted"
                        ? "REFU"
                        : v === "contested"
                        ? "CONT"
                        : "PEND"}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))
                  }
                  className={`border border-hairline bg-canvas px-2.5 py-1 text-[10px] text-inkMuted hover:border-ink hover:text-ink ${
                    isZh ? "font-sans" : "font-mono uppercase"
                  }`}
                >
                  {sortOrder === "desc"
                    ? isZh
                      ? "最新 ↓"
                      : "NEWEST ↓"
                    : isZh
                    ? "最早 ↑"
                    : "OLDEST ↑"}
                </button>
              </div>
            </div>

            {filteredClaims.length === 0 ? (
              <div className="py-12 text-center">
                <p className="font-mono text-xs text-inkMuted">
                  {claims.length === 0
                    ? isZh
                      ? "该主体已纳入候选采集名录，目前暂无已核验观点。"
                      : "This entity is currently queued in the candidate acquisition pool with 0 verified claims so far."
                    : isZh
                    ? "当前判定筛选条件下暂无观点。"
                    : "No claims match the selected verdict filter."}
                </p>
                <div className="mt-4">
                  <Link
                    href={withLang("/", lang)}
                    className={`inline-block bg-ink px-4 py-2 text-xs font-semibold text-white hover:bg-neutral-800 ${
                      isZh
                        ? "font-sans tracking-wide"
                        : "font-mono uppercase tracking-wider"
                    }`}
                  >
                    {isZh ? "浏览已核验战绩图表" : "EXPLORE VERIFIED SCORECARD"}
                  </Link>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-hairline">
                {filteredClaims.map(({ claim, verification }) => {
                  const quoteIsChinese = hasCjk(claim.exact_quote);
                  return (
                    <Link
                      key={claim.id}
                      href={withLang(`/claims/${claim.id}`, lang)}
                      className="group block py-5 transition-colors hover:bg-panel/60 md:px-2"
                    >
                      <div className="grid grid-cols-1 gap-4 md:grid-cols-12">
                        <div className="md:col-span-3">
                          <div className="font-mono text-xs font-semibold text-ink tabular-nums">
                            {claim.made_at}
                          </div>
                          <div className="mt-1 font-mono text-[10px] text-inkDim tabular-nums">
                            {isZh ? "期限: " : "DUE: "}
                            {formatDeadline(claim.target_deadline, lang)}
                          </div>
                          <div
                            className={`mt-2 flex flex-wrap gap-2 text-[10px] text-inkDim ${
                              isZh ? "font-sans" : "font-mono uppercase"
                            }`}
                          >
                            <span>{formatClaimType(claim.claim_type, lang)}</span>
                            {claim.is_contrarian && (
                              <span className="text-inkMuted">
                                {isZh ? "· 逆向" : "· CONTRARIAN"}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="md:col-span-9">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <VerdictBadge
                              verdict={verification?.verdict}
                              score={verification?.score}
                            />
                            <div className="flex items-center gap-3">
                              {verification?.direction_right_timing_wrong && (
                                <span
                                  className={`text-[10px] text-verdict-partial ${
                                    isZh ? "font-sans" : "font-mono"
                                  }`}
                                >
                                  {isZh ? "▲ 时间偏差" : "▲ TIMING MISS"}
                                </span>
                              )}
                              <span
                                className={`text-[11px] text-inkDim group-hover:text-ink ${
                                  isZh ? "font-sans" : "font-mono"
                                }`}
                              >
                                {isZh ? "四层拆解 →" : "4-LAYER VIEW →"}
                              </span>
                            </div>
                          </div>

                          <h3 className="mt-2.5 text-[15px] font-medium leading-snug text-ink group-hover:underline">
                            {pickClaimSummary(claim, lang)}
                          </h3>

                          <blockquote
                            className={`mt-2.5 border-l-2 border-hairlineStrong pl-3.5 text-xs leading-relaxed text-inkMuted ${
                              isZh ? "font-sans" : "font-mono italic"
                            }`}
                          >
                            {isZh ? (
                              quoteIsChinese ? (
                                `「${
                                  claim.exact_quote.length > 160
                                    ? `${claim.exact_quote.slice(0, 160)}…`
                                    : claim.exact_quote
                                }」`
                              ) : (
                                <>
                                  <span className="mr-2 font-mono text-[10px] text-inkDim">
                                    [核心论据 · 英文原文已归档]
                                  </span>
                                  {pickReasoningSummary(claim, "zh")}
                                </>
                              )
                            ) : quoteIsChinese ? (
                              <>
                                <span className="mr-2 not-italic text-[10px] uppercase text-inkDim">
                                  [PREMISE · ORIG. ZH ARCHIVED]
                                </span>
                                {cleanEnglishText(claim.reasoning_summary_en)}
                              </>
                            ) : (
                              `“${
                                claim.exact_quote.length > 220
                                  ? `${claim.exact_quote.slice(0, 220)}…`
                                  : claim.exact_quote
                              }”`
                            )}
                          </blockquote>

                          {verification && (
                            <div
                              className={`mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-inkDim ${
                                isZh ? "font-sans" : "font-mono"
                              }`}
                            >
                              {verification.gap_taxonomy.map((code) => (
                                <span key={code}>
                                  #{formatTaxonomyCode(code, lang)}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
