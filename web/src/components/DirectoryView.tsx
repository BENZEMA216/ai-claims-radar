"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { VerdictBadge } from "./VerdictBadge";
import {
  formatEntityDisplayName,
  formatEntityOrg,
  formatEntityRole,
  pickClaimSummary,
} from "@/lib/format";
import {
  ARCHETYPE_LABELS,
  VERDICT_META,
  formatClaimType,
  formatDeadline,
  formatRegion,
} from "@/lib/i18n";
import { getEntityPowerSignals } from "@/lib/data";
import { accuracySemanticColor } from "@/lib/powerIndex";
import type {
  Archetype,
  DatasetMetadata,
  EnrichedClaim,
  Entity,
  EntityType,
  Region,
  ScorecardSnapshot,
  Verdict,
} from "@/lib/types";

interface DirectoryViewProps {
  metadata: DatasetMetadata;
  entities: Entity[];
  scorecards: ScorecardSnapshot[];
  enrichedClaims: EnrichedClaim[];
}

const INDIVIDUAL_ARCHETYPES: Archetype[] = [
  "hyperscaler_silicon",
  "frontier_scientist",
  "star_startup",
  "top_vc_capital",
  "policy_political",
  "analyst_contrarian",
];

export function DirectoryView({
  metadata,
  entities,
  scorecards,
  enrichedClaims,
}: DirectoryViewProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [activeTab, setActiveTab] = useState<"entities" | "claims">("entities");
  const [regionFilter, setRegionFilter] = useState<"ALL" | Region>("ALL");
  const [entityTypeFilter, setEntityTypeFilter] = useState<"ALL" | EntityType>("ALL");
  const [archetypeFilter, setArchetypeFilter] = useState<"ALL" | Archetype>("ALL");
  const [poolTab, setPoolTab] = useState<"ALL" | "VERIFIED" | "QUEUED">("ALL");
  const [claimVerdictFilter, setClaimVerdictFilter] = useState<"ALL" | Verdict>("ALL");
  const [search, setSearch] = useState("");

  const scorecardMap = useMemo(
    () => new Map(scorecards.map((s) => [s.entity_id, s])),
    [scorecards]
  );

  const matchesEntity = (entity: Entity) => {
    if (regionFilter !== "ALL" && entity.region !== regionFilter) return false;
    if (entityTypeFilter !== "ALL" && entity.type !== entityTypeFilter) return false;
    if (archetypeFilter !== "ALL" && entity.archetype !== archetypeFilter) return false;
    return true;
  };

  const filteredEntities = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entities
      .filter((entity) => {
        if (!matchesEntity(entity)) return false;
        const hasClaims = scorecardMap.has(entity.id);
        if (poolTab === "VERIFIED" && !hasClaims) return false;
        if (poolTab === "QUEUED" && hasClaims) return false;
        if (q) {
          const hay = [
            entity.name_en,
            entity.name_zh,
            formatEntityDisplayName(entity, "zh"),
            formatEntityOrg(entity, "zh"),
            formatEntityRole(entity, "zh"),
            entity.id,
            entity.primary_org ?? "",
            entity.current_role_2026 ?? "",
            ...(entity.aliases ?? []),
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const aClaims = scorecardMap.get(a.id)?.total_claims ?? 0;
        const bClaims = scorecardMap.get(b.id)?.total_claims ?? 0;
        if (aClaims !== bClaims) return bClaims - aClaims;
        const tierOrder = { tier1: 0, tier2: 1, tier3: 2 };
        const ta = tierOrder[a.priority_tier ?? "tier3"];
        const tb = tierOrder[b.priority_tier ?? "tier3"];
        if (ta !== tb) return ta - tb;
        return b.impact_mindshare_score - a.impact_mindshare_score;
      });
  }, [
    entities,
    scorecardMap,
    regionFilter,
    entityTypeFilter,
    archetypeFilter,
    poolTab,
    search,
  ]);

  const filteredClaims = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enrichedClaims.filter((item) => {
      if (item.entity && !matchesEntity(item.entity)) return false;
      if (
        claimVerdictFilter !== "ALL" &&
        item.verification?.verdict !== claimVerdictFilter
      ) {
        return false;
      }
      if (q) {
        const hay = [
          item.claim.claim_summary_en,
          item.claim.claim_summary_zh,
          item.claim.id,
          item.entity?.name_en ?? item.claim.entity_id,
          item.entity?.name_zh ?? "",
          ...(item.claim.topic_tags ?? []),
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    enrichedClaims,
    regionFilter,
    entityTypeFilter,
    archetypeFilter,
    claimVerdictFilter,
    search,
  ]);

  return (
    <div className="mx-auto max-w-[1520px] px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-hairline pb-5">
        <div>
          <div
            className={`text-[10.5px] text-inkDim ${
              isZh
                ? "font-sans tracking-wide"
                : "font-mono uppercase tracking-[0.12em]"
            }`}
          >
            {isZh
              ? `完整档案库 · 基准日 ${metadata.as_of_date}`
              : `COMPLETE ARCHIVE · AS OF ${metadata.as_of_date}`}
          </div>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-ink">
            {isZh
              ? "人物与机构名录 · 全量观点库"
              : "Entity Directory & Full Claims Ledger"}
          </h1>
          <p className="mt-1 text-xs text-inkMuted">
            {isZh
              ? `${metadata.total_persons} 位中美 AI 核心人物 + ${metadata.total_official_labs} 家官方实验室 · 共 ${metadata.total_claims} 条逐字核验四层观点。`
              : `${metadata.total_persons} US & China AI leaders + ${metadata.total_official_labs} official labs · ${metadata.total_claims} verbatim-verified 4-layer claims.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "entities"}
              onClick={() => setActiveTab("entities")}
              className={`px-3.5 py-1.5 text-[11px] transition-colors ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              } ${
                activeTab === "entities"
                  ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                  : "text-inkMuted hover:bg-hover hover:text-ink"
              }`}
            >
              {isZh
                ? `人物与机构 (${entities.length})`
                : `Entities (${entities.length})`}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "claims"}
              onClick={() => setActiveTab("claims")}
              className={`px-3.5 py-1.5 text-[11px] transition-colors ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              } ${
                activeTab === "claims"
                  ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                  : "text-inkMuted hover:bg-hover hover:text-ink"
              }`}
            >
              {isZh
                ? `全部观点库 (${enrichedClaims.length})`
                : `Claims Archive (${enrichedClaims.length})`}
            </button>
          </div>

          <Link
            href={withLang("/", lang)}
            className={`border border-hairlineStrong bg-canvas px-3 py-1.5 text-[11px] text-ink transition-colors hover:border-ink hover:text-ink ${
              isZh ? "font-sans" : "font-mono uppercase tracking-wider"
            }`}
          >
            {isZh ? "← 返回图表" : "← Back to Chart"}
          </Link>
        </div>
      </header>

      {/* Filter Bar */}
      <section className="space-y-3 border-b border-hairline py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]">
              {(["ALL", "US", "CN", "GLOBAL"] as const).map((reg) => (
                <button
                  key={reg}
                  type="button"
                  onClick={() => setRegionFilter(reg)}
                  className={`border-r border-hairline px-2.5 py-1 text-[10.5px] last:border-r-0 transition-colors ${
                    isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                  } ${
                    regionFilter === reg
                      ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                      : "text-inkMuted hover:bg-hover hover:text-ink"
                  }`}
                >
                  {formatRegion(reg, lang)}
                </button>
              ))}
            </div>

            <div className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]">
              {(
                [
                  { v: "ALL", label: isZh ? "全部" : "ALL" },
                  { v: "person", label: isZh ? "人物" : "PEOPLE" },
                  { v: "organization", label: isZh ? "实验室" : "LABS" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => {
                    setEntityTypeFilter(opt.v);
                    if (opt.v === "organization") setArchetypeFilter("ALL");
                  }}
                  className={`border-r border-hairline px-2.5 py-1 text-[10.5px] last:border-r-0 transition-colors ${
                    isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                  } ${
                    entityTypeFilter === opt.v
                      ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                      : "text-inkMuted hover:bg-hover hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {activeTab === "entities" ? (
              <div className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]">
                {(
                  [
                    {
                      v: "ALL",
                      label: isZh
                        ? `全部 (${entities.length})`
                        : `ALL (${entities.length})`,
                    },
                    {
                      v: "VERIFIED",
                      label: isZh
                        ? `已核验 (${scorecards.length})`
                        : `VERIFIED (${scorecards.length})`,
                    },
                    {
                      v: "QUEUED",
                      label: isZh
                        ? `待采集 (${entities.length - scorecards.length})`
                        : `QUEUED (${entities.length - scorecards.length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.v}
                    type="button"
                    onClick={() => setPoolTab(tab.v)}
                    className={`border-r border-hairline px-2.5 py-1 text-[10.5px] last:border-r-0 transition-colors ${
                      isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                    } ${
                      poolTab === tab.v
                        ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                        : "text-inkMuted hover:bg-hover hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            ) : (
              <div className="inline-flex flex-wrap rounded-[9px] bg-[#EFECE5] p-[3px]">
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
                    onClick={() => setClaimVerdictFilter(v)}
                    className={`border-r border-hairline px-2.5 py-1 text-[10px] last:border-r-0 transition-colors ${
                      isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                    } ${
                      claimVerdictFilter === v
                        ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                        : "text-inkMuted hover:bg-hover hover:text-ink"
                    }`}
                  >
                    {v === "ALL"
                      ? isZh
                        ? "全部"
                        : "ALL"
                      : isZh
                      ? VERDICT_META[v].codeZh
                      : VERDICT_META[v].code}
                  </button>
                ))}
              </div>
            )}
          </div>

          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={
              activeTab === "entities"
                ? isZh
                  ? "搜索姓名、机构或 ID..."
                  : "Search name, org, id..."
                : isZh
                ? "搜索观点、人物或议题..."
                : "Search claim, speaker, topic..."
            }
            className={`w-60 border border-hairline bg-panel px-3 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none ${
              isZh ? "font-sans" : "font-mono"
            }`}
          />
        </div>

        {/* Archetype Row */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`mr-1 text-[10px] text-inkDim ${
              isZh ? "font-sans" : "font-mono uppercase tracking-wider"
            }`}
          >
            {isZh ? "身份分类" : "ARCHETYPE"}
          </span>
          <button
            type="button"
            onClick={() => setArchetypeFilter("ALL")}
            className={`border px-2.5 py-1 text-[10px] transition-colors ${
              isZh ? "font-sans" : "font-mono uppercase tracking-wider"
            } ${
              archetypeFilter === "ALL"
                ? "rounded-[6.5px] border-[#DDD8CE] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                : "border-hairline bg-panel text-inkMuted hover:bg-hover hover:text-ink"
            }`}
          >
            {isZh ? "全部分类" : "ALL ARCHETYPES"}
          </button>
          {INDIVIDUAL_ARCHETYPES.map((arch) => (
            <button
              key={arch}
              type="button"
              onClick={() => setArchetypeFilter(arch)}
              className={`border px-2.5 py-1 text-[10px] transition-colors ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              } ${
                archetypeFilter === arch
                  ? "rounded-[6.5px] border-[#DDD8CE] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                  : "border-hairline bg-panel text-inkMuted hover:bg-hover hover:text-ink"
              }`}
            >
              {isZh
                ? ARCHETYPE_LABELS[arch].shortZh
                : ARCHETYPE_LABELS[arch].shortEn}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setArchetypeFilter("official_org")}
            className={`border px-2.5 py-1 text-[10px] transition-colors ${
              isZh ? "font-sans" : "font-mono uppercase tracking-wider"
            } ${
              archetypeFilter === "official_org"
                ? "rounded-[6.5px] border-[#DDD8CE] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                : "border-hairline bg-panel text-inkMuted hover:bg-hover hover:text-ink"
            }`}
          >
            {isZh
              ? ARCHETYPE_LABELS.official_org.shortZh
              : ARCHETYPE_LABELS.official_org.shortEn}
          </button>
        </div>
      </section>

      {/* Content */}
      {activeTab === "entities" ? (
        <section className="mt-6">
          <div
            className={`mb-3 text-[10.5px] text-inkDim tabular-nums ${
              isZh ? "font-sans" : "font-mono uppercase tracking-wider"
            }`}
          >
            {isZh
              ? `当前显示 ${filteredEntities.length} / ${entities.length} 位主体`
              : `SHOWING ${filteredEntities.length} OF ${entities.length} ENTITIES`}
          </div>
          <div className="grid grid-cols-1 border-l border-t border-hairline sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredEntities.map((entity) => {
              const sc = scorecardMap.get(entity.id);
              const sig = getEntityPowerSignals(entity);
              const hasClaims = Boolean(sc && sc.total_claims > 0);

              return (
                <Link
                  key={entity.id}
                  href={withLang(`/entities/${entity.id}`, lang)}
                  className="flex flex-col justify-between border-b border-r border-hairline bg-panel p-4 transition-colors hover:bg-hover"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <EntityAvatar
                          entity={entity}
                          size={28}
                          ringColor={
                            hasClaims
                              ? accuracySemanticColor(sc?.strict_accuracy_rate)
                              : "#D8D3C8"
                          }
                          ringStyle={
                            sc?.min_sample_qualified ? "solid" : "dashed"
                          }
                          ringWidth={hasClaims ? 1.5 : 1}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-ink">
                            {formatEntityDisplayName(entity, lang)}
                          </div>
                          <div className="truncate font-mono text-[10px] text-inkDim">
                            {formatEntityOrg(entity, lang)}
                          </div>
                        </div>
                      </div>

                      {hasClaims ? (
                        <span className="shrink-0 font-mono text-[10px] text-verdict-confirmed tabular-nums">
                          {isZh ? `■ ${sc!.total_claims} 条` : `■ ${sc!.total_claims} CLM`}
                        </span>
                      ) : (
                        <span
                          className={`shrink-0 text-[10px] text-inkDim ${
                            isZh ? "font-sans" : "font-mono uppercase"
                          }`}
                        >
                          {isZh ? "待采集" : "QUEUED"}
                        </span>
                      )}
                    </div>

                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-inkMuted">
                      {formatEntityRole(entity, lang)}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-hairlineSubtle pt-2.5 font-mono text-[10px] text-inkDim">
                    <span>
                      {formatRegion(entity.region, lang)} ·{" "}
                      {(entity.priority_tier ?? "tier2").toUpperCase()}
                    </span>
                    <span className="tabular-nums">
                      {isZh
                        ? `算力:${sig.compute} · 资本:${sig.capital} · 心智:${sig.mindshare}`
                        : `C:${sig.compute} · $:${sig.capital} · M:${sig.mindshare}`}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ) : (
        <section className="mt-6">
          <div
            className={`mb-3 text-[10.5px] text-inkDim tabular-nums ${
              isZh ? "font-sans" : "font-mono uppercase tracking-wider"
            }`}
          >
            {isZh
              ? `当前显示 ${filteredClaims.length} / ${enrichedClaims.length} 条已核验观点`
              : `SHOWING ${filteredClaims.length} OF ${enrichedClaims.length} VERIFIED CLAIMS`}
          </div>
          <div className="divide-y divide-hairline border-y border-hairline">
            {filteredClaims.map(({ claim, entity, verification }) => (
              <Link
                key={claim.id}
                href={withLang(`/claims/${claim.id}`, lang)}
                className="grid grid-cols-1 gap-3 px-2 py-3.5 transition-colors hover:bg-panel md:grid-cols-12 md:items-center"
              >
                <div className="flex items-center gap-3 md:col-span-3">
                  <div className="w-20 shrink-0 font-mono text-[11px] text-inkDim tabular-nums">
                    {claim.made_at}
                  </div>
                  {entity && (
                    <EntityAvatar
                      entity={entity}
                      size={28}
                      ringColor="#C8C2B6"
                      ringWidth={1.3}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-ink">
                      {entity
                        ? formatEntityDisplayName(entity, lang)
                        : claim.entity_id}
                    </div>
                    <div
                      className={`mt-0.5 text-[10px] text-inkDim ${
                        isZh ? "font-sans" : "font-mono uppercase"
                      }`}
                    >
                      {formatRegion(entity?.region, lang)} ·{" "}
                      {formatClaimType(claim.claim_type, lang)}
                    </div>
                  </div>
                </div>

                <div className="md:col-span-6">
                  <p className="text-sm leading-snug text-ink">
                    {pickClaimSummary(claim, lang)}
                  </p>
                  <div
                    className={`mt-1 flex flex-wrap items-center gap-3 text-[10px] text-inkDim ${
                      isZh ? "font-sans" : "font-mono"
                    }`}
                  >
                    <span className="font-mono">
                      {isZh ? "目标期限: " : "DUE: "}
                      {formatDeadline(claim.target_deadline, lang)}
                    </span>
                    {verification?.direction_right_timing_wrong && (
                      <span className="text-verdict-partial">
                        {isZh ? "▲ 方向对 · 时间偏差" : "▲ DIR RIGHT · TIMING WRONG"}
                      </span>
                    )}
                    {claim.is_contrarian && (
                      <span className="text-inkMuted">
                        {isZh ? "· 逆向观点" : "· CONTRARIAN"}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-3 md:col-span-3 md:justify-end">
                  <VerdictBadge
                    verdict={verification?.verdict}
                    score={verification?.score}
                  />
                  <span className="font-mono text-xs text-inkDim">→</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
