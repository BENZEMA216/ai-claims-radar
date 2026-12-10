"use client";

import React, { useMemo, useState } from "react";
import { useLanguage } from "./LanguageProvider";
import { QuadrantChart, type HomeRegionFilter } from "./QuadrantChart";
import { exportQuadrantCardPng } from "@/lib/shareCard";
import { BASE_PATH } from "@/lib/basePath";
import {
  CORE_SAMPLE_THRESHOLD,
  MID_SAMPLE_THRESHOLD,
  type SampleScope,
} from "@/lib/sampleTier";
import type {
  DatasetMetadata,
  EnrichedClaim,
  Entity,
  EntityType,
  ScorecardSnapshot,
} from "@/lib/types";

interface HomeDashboardProps {
  metadata: DatasetMetadata;
  entities: Entity[];
  scorecards: ScorecardSnapshot[];
  enrichedClaims: EnrichedClaim[];
}

export function HomeDashboard({
  metadata,
  entities,
  scorecards,
  enrichedClaims,
}: HomeDashboardProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [regionFilter, setRegionFilter] = useState<HomeRegionFilter>("ALL");
  const [entityTypeFilter, setEntityTypeFilter] = useState<"ALL" | EntityType>("ALL");
  const [accuracyMetric, setAccuracyMetric] = useState<"strict" | "directional">("strict");
  const [sampleScope, setSampleScope] = useState<SampleScope>(() =>
    scorecards.filter((s) => s.resolved_predictions >= MID_SAMPLE_THRESHOLD)
      .length >= 10
      ? "qual5"
      : "all"
  );
  const [promptCopied, setPromptCopied] = useState(false);
  const [exportedPng, setExportedPng] = useState(false);

  const entityMap = useMemo(
    () => new Map(entities.map((e) => [e.id, e])),
    [entities]
  );

  const scopeMatchedPoints = useMemo(() => {
    return scorecards
      .map((scorecard) => {
        const entity = entityMap.get(scorecard.entity_id);
        if (!entity) return null;
        if (regionFilter === "US" && entity.region !== "US") return null;
        if (regionFilter === "CN" && entity.region !== "CN") return null;
        if (entityTypeFilter !== "ALL" && entity.type !== entityTypeFilter) {
          return null;
        }
        return { entity, scorecard };
      })
      .filter((r): r is { entity: Entity; scorecard: ScorecardSnapshot } => r !== null);
  }, [scorecards, entityMap, regionFilter, entityTypeFilter]);

  const coreScopeCount = useMemo(
    () =>
      scopeMatchedPoints.filter(
        (p) => p.scorecard.resolved_predictions >= CORE_SAMPLE_THRESHOLD
      ).length,
    [scopeMatchedPoints]
  );

  const qualifiedScopeCount = useMemo(
    () =>
      scopeMatchedPoints.filter(
        (p) => p.scorecard.resolved_predictions >= MID_SAMPLE_THRESHOLD
      ).length,
    [scopeMatchedPoints]
  );

  const midScopeCount = useMemo(
    () =>
      scopeMatchedPoints.filter(
        (p) =>
          p.scorecard.resolved_predictions >= MID_SAMPLE_THRESHOLD &&
          p.scorecard.resolved_predictions < CORE_SAMPLE_THRESHOLD
      ).length,
    [scopeMatchedPoints]
  );

  const earlyScopeCount = useMemo(
    () =>
      scopeMatchedPoints.filter(
        (p) => p.scorecard.resolved_predictions < MID_SAMPLE_THRESHOLD
      ).length,
    [scopeMatchedPoints]
  );

  const effectiveSampleScope: SampleScope = useMemo(() => {
    if (sampleScope === "core10") {
      if (coreScopeCount > 0) return "core10";
      if (qualifiedScopeCount > 0) return "qual5";
      return "all";
    }
    if (sampleScope === "qual5") {
      if (qualifiedScopeCount > 0) return "qual5";
      return "all";
    }
    return "all";
  }, [sampleScope, coreScopeCount, qualifiedScopeCount]);

  const activePoints = useMemo(() => {
    if (effectiveSampleScope === "core10") {
      return scopeMatchedPoints.filter(
        (p) => p.scorecard.resolved_predictions >= CORE_SAMPLE_THRESHOLD
      );
    }
    if (effectiveSampleScope === "qual5") {
      return scopeMatchedPoints.filter(
        (p) => p.scorecard.resolved_predictions >= MID_SAMPLE_THRESHOLD
      );
    }
    return scopeMatchedPoints;
  }, [scopeMatchedPoints, effectiveSampleScope]);

  const handleCopyAgentPrompt = async () => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://benzema216.github.io";
    const base = `${origin}${BASE_PATH}`;
    const promptText = isZh
      ? `请阅读 ${base}/llms.txt，并拉取 ${base}/api/scorecards.json、${base}/api/claims.json 与 ${base}/api/verifications.json。基于四层核验结构（01 观点与一手原文、02 论据与底层前提、03 2026-12 客观事实、04 论点与事实的差距），审计【填写任意 AI 领袖或实验室，如 梁文锋 / 达里奥 / 奥特曼 / 李彦宏】在 2022–2026 年间的严格准确率、方向准确率、时间表偏差及立场反转记录。`
      : `Read ${base}/llms.txt along with ${base}/api/scorecards.json, ${base}/api/claims.json, and ${base}/api/verifications.json. Audit [insert any AI leader or lab, e.g., Dario Amodei / Liang Wenfeng / Sam Altman / Robin Li] across 2022–2026 using the 4-layer anatomy (01 Verbatim Claim, 02 Premises, 03 Dated Fact, 04 Gap Analysis) and report their strict vs. directional accuracy, timing slips, and public stance reversals.`;

    try {
      await navigator.clipboard.writeText(promptText);
    } catch {
      // ignore
    }
    setPromptCopied(true);
    setTimeout(() => setPromptCopied(false), 2400);
  };

  const handleExportQuadrantPng = async () => {
    await exportQuadrantCardPng(
      activePoints,
      enrichedClaims,
      accuracyMetric,
      metadata.as_of_date,
      metadata.min_sample_threshold,
      lang
    );
    setExportedPng(true);
    setTimeout(() => setExportedPng(false), 2400);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8">
      <section
        aria-label={
          isZh ? "AI 观点四象限分析工作台" : "AI Claims Quadrant Workspace"
        }
      >
        <QuadrantChart
          points={activePoints}
          allScorecards={scorecards}
          coreCount={coreScopeCount}
          midCount={midScopeCount}
          earlyCount={earlyScopeCount}
          qualifiedCount={qualifiedScopeCount}
          allCount={scopeMatchedPoints.length}
          totalClaims={metadata.total_claims}
          enrichedClaims={enrichedClaims}
          metric={accuracyMetric}
          onMetricChange={setAccuracyMetric}
          regionFilter={regionFilter}
          onRegionChange={setRegionFilter}
          entityTypeFilter={entityTypeFilter}
          onEntityTypeChange={setEntityTypeFilter}
          sampleScope={effectiveSampleScope}
          onSampleScopeChange={setSampleScope}
          minSampleThreshold={metadata.min_sample_threshold}
          asOfDate={metadata.as_of_date}
          onExportPng={handleExportQuadrantPng}
          exportedPng={exportedPng}
          onCopyAgentPrompt={handleCopyAgentPrompt}
          promptCopied={promptCopied}
        />
      </section>
    </div>
  );
}
