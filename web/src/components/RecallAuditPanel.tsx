"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { withBasePath } from "@/lib/basePath";
import { VerdictBadge } from "./VerdictBadge";
import { cleanEnglishText, formatEntityDisplayName } from "@/lib/format";
import { formatRegion } from "@/lib/i18n";
import type {
  Entity,
  RecallBenchmarkReport,
  RecallIconicItem,
  Verdict,
} from "@/lib/types";

const STORAGE_KEY_RECALL = "ai_claims_audit_recall_v1";

type RecallSubMode = "iconic" | "docs";
type IconicFilter =
  | "all"
  | "missed_gap"
  | "captured"
  | "excluded_by_policy"
  | "us"
  | "cn";

export type RecallTriageDecision =
  | "confirmed_captured"
  | "confirm_gap_backfill"
  | "fluff_exclude"
  | "selection_bias";

interface RecallTriageRecord {
  decision: RecallTriageDecision;
  updatedAt: string;
}

interface RecallAuditPanelProps {
  recallBenchmark: RecallBenchmarkReport;
  entities: Entity[];
}

const RECALL_DECISIONS: {
  id: RecallTriageDecision;
  key: string;
  zh: string;
  shortZh: string;
  en: string;
  shortEn: string;
  activeCls: string;
}[] = [
  {
    id: "confirmed_captured",
    key: "1",
    zh: "1 确认已收",
    shortZh: "确认已收",
    en: "1 Verified",
    shortEn: "Verified",
    activeCls:
      "border-verdict-confirmed bg-verdict-confirmed text-white font-semibold",
  },
  {
    id: "confirm_gap_backfill",
    key: "2",
    zh: "2 确认漏收应补",
    shortZh: "漏收应补",
    en: "2 Backfill Gap",
    shortEn: "Backfill",
    activeCls:
      "border-verdict-partial bg-verdict-partial text-white font-semibold",
  },
  {
    id: "fluff_exclude",
    key: "3",
    zh: "3 太水不该收",
    shortZh: "太水不该收",
    en: "3 Exclude Fluff",
    shortEn: "Exclude",
    activeCls: "border-slate-600 bg-slate-600 text-white font-semibold",
  },
  {
    id: "selection_bias",
    key: "4",
    zh: "4 立场有偏",
    shortZh: "立场有偏",
    en: "4 Bias Flag",
    shortEn: "Bias",
    activeCls:
      "border-verdict-refuted bg-verdict-refuted text-white font-semibold",
  },
];

function asVerdict(v: string | null | undefined): Verdict | null {
  if (
    v === "confirmed" ||
    v === "partially_confirmed" ||
    v === "refuted" ||
    v === "contested" ||
    v === "pending"
  ) {
    return v;
  }
  return null;
}

function formatPolarity(
  polarity: string,
  isZh: boolean
): { label: string; cls: string } {
  const p = (polarity || "").toLowerCase();
  if (p === "hit") {
    return {
      label: isZh ? "命中案例" : "HIT",
      cls: "border-verdict-confirmedBorder/60 text-verdict-confirmed",
    };
  }
  if (p === "miss") {
    return {
      label: isZh ? "失准/翻车" : "MISS",
      cls: "border-verdict-refutedBorder/60 text-verdict-refuted",
    };
  }
  if (p === "mixed") {
    return {
      label: isZh ? "半中/分化" : "MIXED",
      cls: "border-verdict-partialBorder/60 text-verdict-partial",
    };
  }
  return {
    label: isZh ? "远期/待验" : "PENDING",
    cls: "border-hairlineStrong text-inkDim",
  };
}

function statusSortRank(status: string): number {
  if (status === "missed_gap") return 0;
  if (status === "captured") return 1;
  return 2;
}

export function RecallAuditPanel({
  recallBenchmark,
  entities,
}: RecallAuditPanelProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [subMode, setSubMode] = useState<RecallSubMode>("iconic");
  const [iconicFilter, setIconicFilter] = useState<IconicFilter>("all");
  const [selectedDocId, setSelectedDocId] = useState<string>(
    () => recallBenchmark.document_audits[0]?.doc_id ?? ""
  );
  const [triageMap, setTriageMap] = useState<
    Record<string, RecallTriageRecord>
  >({});
  const [hydrated, setHydrated] = useState(false);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  const entityMap = useMemo(
    () => new Map(entities.map((e) => [e.id, e])),
    [entities]
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY_RECALL);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") {
          setTriageMap(parsed as Record<string, RecallTriageRecord>);
        }
      }
    } catch {
      // ignore storage errors
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEY_RECALL,
        JSON.stringify(triageMap)
      );
    } catch {
      // ignore
    }
  }, [triageMap, hydrated]);

  const toggleTriage = useCallback(
    (itemId: string, decision: RecallTriageDecision) => {
      setTriageMap((prev) => {
        if (prev[itemId]?.decision === decision) {
          const next = { ...prev };
          delete next[itemId];
          return next;
        }
        return {
          ...prev,
          [itemId]: {
            decision,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },
    []
  );

  const iconic = recallBenchmark.iconic_recall;
  const docs = recallBenchmark.document_extraction_recall;
  const tier1 = recallBenchmark.tier1_coverage;

  const counts = useMemo(() => {
    let missed = 0;
    let captured = 0;
    let excluded = 0;
    let usEligible = 0;
    let cnEligible = 0;
    for (const item of recallBenchmark.iconic_items) {
      if (item.status === "missed_gap") missed += 1;
      else if (item.status === "captured") captured += 1;
      else excluded += 1;
      if (item.policy_eligible) {
        if (item.region === "CN") cnEligible += 1;
        else usEligible += 1;
      }
    }
    return {
      total: recallBenchmark.iconic_items.length,
      missed,
      captured,
      excluded,
      usEligible,
      cnEligible,
    };
  }, [recallBenchmark.iconic_items]);

  const filteredIconic = useMemo(() => {
    const arr = recallBenchmark.iconic_items.filter((item) => {
      if (iconicFilter === "missed_gap") return item.status === "missed_gap";
      if (iconicFilter === "captured") return item.status === "captured";
      if (iconicFilter === "excluded_by_policy")
        return item.status === "excluded_by_policy";
      if (iconicFilter === "us")
        return item.policy_eligible && item.region !== "CN";
      if (iconicFilter === "cn")
        return item.policy_eligible && item.region === "CN";
      return true;
    });
    return [...arr].sort((a, b) => {
      const rankDiff = statusSortRank(a.status) - statusSortRank(b.status);
      if (rankDiff !== 0) return rankDiff;
      return a.id.localeCompare(b.id);
    });
  }, [recallBenchmark.iconic_items, iconicFilter]);

  const triageStats = useMemo(() => {
    let reviewed = 0;
    let confirmed_captured = 0;
    let confirm_gap_backfill = 0;
    let fluff_exclude = 0;
    let selection_bias = 0;
    for (const item of recallBenchmark.iconic_items) {
      const rec = triageMap[item.id];
      if (!rec) continue;
      reviewed += 1;
      if (rec.decision === "confirmed_captured") confirmed_captured += 1;
      else if (rec.decision === "confirm_gap_backfill")
        confirm_gap_backfill += 1;
      else if (rec.decision === "fluff_exclude") fluff_exclude += 1;
      else if (rec.decision === "selection_bias") selection_bias += 1;
    }
    return {
      reviewed,
      confirmed_captured,
      confirm_gap_backfill,
      fluff_exclude,
      selection_bias,
    };
  }, [recallBenchmark.iconic_items, triageMap]);

  const handleCopyRecallFeedback = async () => {
    const header = isZh
      ? `召回率核查反馈 | 外部代表作召回: ${iconic.recall_pct.toFixed(1)}% (${iconic.captured}/${iconic.policy_eligible}) | 人工已核查: ${triageStats.reviewed}/${counts.total} (确认已收 ${triageStats.confirmed_captured} / 确认漏收应补 ${triageStats.confirm_gap_backfill} / 太水不该收 ${triageStats.fluff_exclude} / 立场有偏 ${triageStats.selection_bias})`
      : `Recall Audit Feedback | Iconic Recall: ${iconic.recall_pct.toFixed(1)}% (${iconic.captured}/${iconic.policy_eligible}) | Human Reviewed: ${triageStats.reviewed}/${counts.total} (Verified ${triageStats.confirmed_captured} / Backfill ${triageStats.confirm_gap_backfill} / Exclude ${triageStats.fluff_exclude} / Bias ${triageStats.selection_bias})`;

    const lines: string[] = [];
    for (const item of recallBenchmark.iconic_items) {
      const rec = triageMap[item.id];
      if (!rec || rec.decision === "confirmed_captured") continue;
      const ent = entityMap.get(item.entity_id);
      const who = ent ? formatEntityDisplayName(ent, lang) : item.entity_id;
      const meta = RECALL_DECISIONS.find((d) => d.id === rec.decision);
      const tag = meta ? (isZh ? meta.shortZh : meta.shortEn) : rec.decision;
      const title = isZh
        ? item.claim_title_zh
        : cleanEnglishText(item.claim_title_en);
      lines.push(
        `- [${item.id}] ${who} (${item.made_at}, ${item.status}) -> ${tag} | ${title} | ${item.external_source_url}`
      );
    }

    const body =
      lines.length > 0
        ? [header, ...lines].join("\n")
        : `${header}\n${
            isZh
              ? "- 当前暂无漏收补录或偏见异议标记。"
              : "- No gap backfill or bias items flagged yet."
          }`;

    try {
      await navigator.clipboard.writeText(body);
    } catch {
      // ignore
    }
    setCopiedFeedback(true);
    setTimeout(() => setCopiedFeedback(false), 2400);
  };

  const selectedDoc = useMemo(
    () =>
      recallBenchmark.document_audits.find((d) => d.doc_id === selectedDocId) ??
      recallBenchmark.document_audits[0] ??
      null,
    [recallBenchmark.document_audits, selectedDocId]
  );

  if (!recallBenchmark.available) {
    return (
      <section className="mt-2.5 flex min-h-0 flex-1 items-center justify-center border border-hairline bg-panel p-12 font-mono text-xs text-inkDim">
        {isZh
          ? "召回率基准数据尚未同步。"
          : "Recall benchmark payload pending sync."}
      </section>
    );
  }

  return (
    <section
      aria-label={isZh ? "召回率双维度核查工作台" : "Recall Audit Workbench"}
      className="mt-2.5 flex min-h-0 flex-1 flex-col border border-hairline bg-panel"
    >
      {/* Top Sub-Mode Switcher & Live Recall Metrics Strip */}
      <div className="shrink-0 border-b border-hairline bg-canvas px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {/* Sub-mode switcher */}
          <div
            className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]"
            role="tablist"
            aria-label={isZh ? "召回率评测子视图" : "Recall benchmark sub-modes"}
          >
            <button
              type="button"
              role="tab"
              data-recall-submode="iconic"
              aria-selected={subMode === "iconic"}
              onClick={() => setSubMode("iconic")}
              className={`px-3 py-1 text-[11px] tabular-nums transition-colors ${
                isZh ? "font-sans" : "font-mono"
              } ${
                subMode === "iconic"
                  ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                  : "text-inkMuted hover:bg-hover hover:text-ink"
              }`}
            >
              {isZh
                ? `外部 Wiki 代表作召回 · ${iconic.recall_pct.toFixed(1)}%`
                : `External Wiki Iconic Recall · ${iconic.recall_pct.toFixed(1)}%`}
            </button>
            <button
              type="button"
              role="tab"
              data-recall-submode="docs"
              aria-selected={subMode === "docs"}
              onClick={() => setSubMode("docs")}
              className={`px-3 py-1 text-[11px] tabular-nums transition-colors ${
                isZh ? "font-sans" : "font-mono"
              } ${
                subMode === "docs"
                  ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                  : "text-inkMuted hover:bg-hover hover:text-ink"
              }`}
            >
              {isZh
                ? `10 篇原文漏抽核查 · ${docs.recall_pct.toFixed(1)}%`
                : `10-Doc Extraction Recall · ${docs.recall_pct.toFixed(1)}%`}
            </button>
          </div>

          {/* Right actions */}
          <div className="flex flex-wrap items-center gap-2">
            {subMode === "iconic" && (
              <>
                <span className="font-mono text-[10.5px] text-inkDim tabular-nums">
                  {isZh
                    ? `已核查 ${triageStats.reviewed}/${counts.total}`
                    : `REVIEWED ${triageStats.reviewed}/${counts.total}`}
                </span>
                <button
                  type="button"
                  data-copy-recall-feedback
                  onClick={handleCopyRecallFeedback}
                  className={`rounded-[8px] border border-[#DCD7CD] bg-white px-3 py-1 font-sans text-[10.5px] font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
                    isZh
                      ? "font-sans tracking-wide"
                      : "font-mono uppercase tracking-wider"
                  }`}
                >
                  {copiedFeedback
                    ? isZh
                      ? "已复制召回反馈 ✓"
                      : "Recall Feedback Copied ✓"
                    : isZh
                    ? "复制召回反馈发给 Agent"
                    : "Copy Recall Feedback"}
                </button>
              </>
            )}
            <a
              href={withBasePath("/api/recall_benchmark.json")}
              target="_blank"
              rel="noreferrer"
              className="border border-hairlineStrong bg-panel px-2.5 py-1 font-mono text-[10.5px] text-ink hover:border-ink hover:text-ink"
            >
              /api/recall_benchmark.json ↗
            </a>
          </div>
        </div>

        {/* Metrics Summary Bar */}
        {subMode === "iconic" ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-hairlineSubtle pt-2">
            <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 font-mono text-[11px] tabular-nums">
              <span className="text-verdict-confirmed font-semibold">
                {isZh
                  ? `Iconic Recall ${iconic.recall_pct.toFixed(1)}% (${iconic.captured}/${iconic.policy_eligible})`
                  : `ICONIC RECALL ${iconic.recall_pct.toFixed(1)}% (${iconic.captured}/${iconic.policy_eligible})`}
              </span>
              <span className="text-hairlineStrong">|</span>
              <span className="text-ink">
                US/Global{" "}
                <strong className="text-ink">
                  {iconic.us_global_recall_pct.toFixed(1)}%
                </strong>{" "}
                <span className="text-inkDim">
                  ({iconic.us_global_captured}/{iconic.us_global_eligible})
                </span>
              </span>
              <span className="text-ink">
                CN{" "}
                <strong className="text-ink">
                  {iconic.cn_recall_pct.toFixed(1)}%
                </strong>{" "}
                <span className="text-inkDim">
                  ({iconic.cn_captured}/{iconic.cn_eligible})
                </span>
              </span>
              <span className="text-hairlineStrong">|</span>
              <span className="text-verdict-confirmed">
                {isZh
                  ? `Tier-1 达标 ${tier1.qualified_tier1_persons}/${tier1.total_tier1_persons} (${tier1.tier1_qualified_pct.toFixed(0)}%)`
                  : `TIER-1 ${tier1.qualified_tier1_persons}/${tier1.total_tier1_persons} (${tier1.tier1_qualified_pct.toFixed(0)}%)`}
              </span>
              <span className="text-inkMuted">
                {isZh
                  ? `R1/R2 合规 ${iconic.policy_excluded_clean}/${iconic.policy_excluded_controls}`
                  : `R1/R2 CONTROLS ${iconic.policy_excluded_clean}/${iconic.policy_excluded_controls}`}
              </span>
            </div>

            {/* Quick filter pills */}
            <div className="inline-flex flex-wrap rounded-[9px] bg-[#EFECE5] p-[3px]">
              {(
                [
                  {
                    id: "all",
                    label: isZh ? `全部 ${counts.total}` : `ALL ${counts.total}`,
                  },
                  {
                    id: "missed_gap",
                    label: isZh
                      ? `漏收待补 ${counts.missed}`
                      : `MISSED ${counts.missed}`,
                  },
                  {
                    id: "captured",
                    label: isZh
                      ? `已收录 ${counts.captured}`
                      : `CAPTURED ${counts.captured}`,
                  },
                  {
                    id: "excluded_by_policy",
                    label: isZh
                      ? `政策拦截 ${counts.excluded}`
                      : `EXCLUDED ${counts.excluded}`,
                  },
                  {
                    id: "us",
                    label: isZh
                      ? `美国 ${counts.usEligible}`
                      : `US ${counts.usEligible}`,
                  },
                  {
                    id: "cn",
                    label: isZh
                      ? `中国 ${counts.cnEligible}`
                      : `CN ${counts.cnEligible}`,
                  },
                ] as const
              ).map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  data-recall-filter={opt.id}
                  onClick={() => setIconicFilter(opt.id)}
                  className={`px-2 py-1 text-[10.5px] tabular-nums transition-colors ${
                    isZh ? "font-sans" : "font-mono"
                  }  ${
                    iconicFilter === opt.id
                      ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                      : "text-inkMuted hover:bg-hover hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-hairlineSubtle pt-2 font-mono text-[11px] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-ink font-semibold">
                {isZh
                  ? `10 篇一手归档原文 (${docs.us_documents} 美 / ${docs.cn_documents} 中)`
                  : `10 ARCHIVED PRIMARY DOCS (${docs.us_documents} US / ${docs.cn_documents} CN)`}
              </span>
              <span
                className={
                  docs.recall_pct >= 100
                    ? "font-semibold text-verdict-confirmed"
                    : "text-verdict-partial"
                }
              >
                {isZh
                  ? `全文抽取召回 ${docs.recall_pct.toFixed(1)}% (${docs.captured}/${docs.total_gold_eligible})`
                  : `EXTRACTION RECALL ${docs.recall_pct.toFixed(1)}% (${docs.captured}/${docs.total_gold_eligible})`}
              </span>
              {docs.missed_extraction === 0 && (
                <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-1.5 py-0.5 text-[10px] font-semibold text-verdict-confirmed">
                  {isZh ? "0 漏抽" : "0 MISSED"}
                </span>
              )}
              <span className="text-inkMuted">
                US {docs.us_recall_pct.toFixed(1)}% ({docs.us_captured}/
                {docs.us_gold_eligible}) · CN {docs.cn_recall_pct.toFixed(1)}%
                ({docs.cn_captured}/{docs.cn_gold_eligible})
              </span>
              <span className="text-verdict-confirmed">
                {isZh
                  ? `R1/R2 噪音拦截 ${docs.noise_rejected_clean}/${docs.noise_excluded_r1_r2} (100%)`
                  : `NOISE REJECTED ${docs.noise_rejected_clean}/${docs.noise_excluded_r1_r2} (100%)`}
              </span>
            </div>
            <span className="text-[10px] text-inkDim">
              {isZh
                ? "仅展示 ≤240 字 Fair-Use 短摘录"
                : "FAIR-USE EXCERPTS ≤240 CHARS ONLY"}
            </span>
          </div>
        )}
      </div>

      {/* Main Scrollable Content */}
      {subMode === "iconic" ? (
        <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-hairlineSubtle">
          {filteredIconic.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-2.5 py-1 font-mono text-[11px] font-semibold text-verdict-confirmed">
                {iconicFilter === "missed_gap"
                  ? isZh
                    ? "100.0% 全部收录 · 0 漏收"
                    : "100.0% CAPTURED · 0 MISSED GAPS"
                  : isZh
                  ? "暂无匹配条目"
                  : "NO MATCHING ITEMS"}
              </span>
              <p className="mt-2.5 max-w-lg text-xs text-inkMuted">
                {iconicFilter === "missed_gap"
                  ? isZh
                    ? `外部中立 Wiki 汇编的全部 ${iconic.policy_eligible} 条合规格代表性预言已 100% 捕获并完成四层核验，另有 ${iconic.policy_excluded_controls} 条公关/口号对照项按 R1/R2 拦截。`
                    : `All ${iconic.policy_eligible} policy-eligible iconic predictions from external neutral wikis are 100% captured and 4-layer verified, with ${iconic.policy_excluded_controls} PR/slogan controls cleanly excluded under R1/R2.`
                  : isZh
                  ? "请切换上方筛选条件查看全部条目。"
                  : "Switch the filter pills above to inspect all items."}
              </p>
            </div>
          ) : null}
          {filteredIconic.map((item: RecallIconicItem) => {
            const ent = entityMap.get(item.entity_id);
            const polarity = formatPolarity(item.expected_polarity, isZh);
            const rec = triageMap[item.id];
            const matchedVerdict = asVerdict(item.matched_verdict);

            return (
              <div
                key={item.id}
                data-recall-item={item.id}
                data-recall-status={item.status}
                className="grid grid-cols-1 gap-3 px-4 py-3 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start"
              >
                {/* Col 1-3: Entity + ID + Status */}
                <div className="flex items-start gap-2.5 lg:col-span-3">
                  {ent && (
                    <EntityAvatar
                      entity={ent}
                      size={30}
                      ringColor={
                        item.status === "captured"
                          ? "#047857"
                          : item.status === "missed_gap"
                          ? "#B45309"
                          : "#C8C2B6"
                      }
                      ringWidth={1.6}
                      className="mt-0.5"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-ink">
                        {ent
                          ? formatEntityDisplayName(ent, lang)
                          : item.entity_id}
                      </span>
                      <span className="border border-hairline bg-canvas px-1 py-0.5 font-mono text-[9px] text-inkDim">
                        {formatRegion(item.region, lang)}
                      </span>
                      <span
                        className={`border px-1 py-0.5 font-mono text-[9px] ${polarity.cls}`}
                      >
                        {polarity.label}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-inkDim tabular-nums">
                      <span>{item.id}</span>
                      <span>·</span>
                      <span>{item.made_at}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      {item.status === "captured" ? (
                        <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-verdict-confirmed">
                          {isZh ? "已收录" : "CAPTURED"}
                        </span>
                      ) : item.status === "missed_gap" ? (
                        <span className="border border-verdict-partialBorder bg-verdict-partialBg px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-verdict-partial">
                          {isZh ? "漏收待补" : "MISSED GAP"}
                        </span>
                      ) : (
                        <span className="border border-hairlineStrong bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-inkMuted">
                          {isZh
                            ? `政策拦截 (${item.exclusion_rule ?? "R1/R2"})`
                            : `EXCLUDED (${item.exclusion_rule ?? "R1/R2"})`}
                        </span>
                      )}
                      {matchedVerdict && (
                        <VerdictBadge verdict={matchedVerdict} compact />
                      )}
                    </div>
                  </div>
                </div>

                {/* Col 4-8: Iconic claim title + notes + external wiki source */}
                <div className="lg:col-span-5">
                  <p
                    className={`text-xs font-medium leading-snug ${
                      item.status === "excluded_by_policy"
                        ? "text-inkMuted line-through decoration-hairlineStrong"
                        : "text-ink"
                    }`}
                  >
                    {isZh
                      ? item.claim_title_zh
                      : cleanEnglishText(item.claim_title_en)}
                  </p>
                  <p className="mt-1 text-[11px] leading-relaxed text-inkMuted">
                    {isZh ? item.notes_zh : cleanEnglishText(item.notes_en)}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[10px]">
                    <a
                      href={item.external_source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-inkMuted underline decoration-hairlineStrong underline-offset-2 hover:text-ink"
                    >
                      {cleanEnglishText(item.external_wiki_source)} ↗
                    </a>
                    {item.matched_claim_id && (
                      <Link
                        href={withLang(`/claims/${item.matched_claim_id}`, lang)}
                        target="_blank"
                        className="text-verdict-confirmed hover:underline"
                      >
                        {isZh ? "查看库内核验 ↗" : "Inspect Live Claim ↗"}
                      </Link>
                    )}
                  </div>
                </div>

                {/* Col 9-12: Interactive 1-4 Recall Triage Buttons */}
                <div className="flex flex-wrap items-center gap-1 lg:col-span-4 lg:justify-end">
                  {RECALL_DECISIONS.map((btn) => {
                    const isSelected = rec?.decision === btn.id;
                    return (
                      <button
                        key={btn.id}
                        type="button"
                        data-recall-triage={`${item.id}:${btn.id}`}
                        aria-pressed={isSelected}
                        onClick={() => toggleTriage(item.id, btn.id)}
                        className={`border px-2 py-1 text-[10px] transition-colors ${
                          isZh ? "font-sans" : "font-mono"
                        } ${
                          isSelected
                            ? btn.activeCls
                            : "border-hairline bg-canvas text-inkMuted hover:border-hairlineStrong hover:text-ink"
                        }`}
                      >
                        {isZh ? btn.zh : btn.en}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        /* SUB-MODE B: 10-DOC FULL-TRANSCRIPT EXTRACTION RECALL AUDIT */
        <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-hairline lg:grid-cols-12 lg:divide-x lg:divide-y-0">
          {/* Left 4 cols: 10 Archived Primary Documents Selector */}
          <aside className="min-h-0 overflow-y-auto bg-canvas lg:col-span-4">
            <div className="border-b border-hairline px-3.5 py-2 font-mono text-[10px] uppercase tracking-wider text-inkDim">
              {isZh
                ? "选择归档一手长文 / 访谈 (10 篇)"
                : "SELECT ARCHIVED PRIMARY TRANSCRIPT (10)"}
            </div>
            <div className="divide-y divide-hairlineSubtle">
              {recallBenchmark.document_audits.map((doc) => {
                const ent = entityMap.get(doc.entity_id);
                const isSelected = doc.doc_id === selectedDoc?.doc_id;
                const cap = doc.gold_claims.filter(
                  (g) => g.status === "captured"
                ).length;
                const elig = doc.gold_claims.filter(
                  (g) => g.status !== "excluded_r1_r2"
                ).length;
                const rej = doc.gold_claims.filter(
                  (g) => g.status === "excluded_r1_r2"
                ).length;

                return (
                  <button
                    key={doc.doc_id}
                    type="button"
                    data-recall-doc={doc.doc_id}
                    onClick={() => setSelectedDocId(doc.doc_id)}
                    className={`flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                      isSelected
                        ? "bg-hover border-l-2 border-l-white"
                        : "hover:bg-panel"
                    }`}
                  >
                    {ent && (
                      <EntityAvatar
                        entity={ent}
                        size={26}
                        ringColor={isSelected ? "#111111" : "#C8C2B6"}
                        ringWidth={1.4}
                        className="mt-0.5 shrink-0"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-semibold text-ink">
                          {ent
                            ? formatEntityDisplayName(ent, lang)
                            : doc.entity_id}
                        </span>
                        <span
                          className={`shrink-0 font-mono text-[10px] tabular-nums ${
                            cap >= elig
                              ? "font-semibold text-verdict-confirmed"
                              : "text-verdict-partial"
                          }`}
                        >
                          {cap}/{elig}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-inkMuted">
                        {isZh ? doc.title_zh : cleanEnglishText(doc.title_en)}
                      </p>
                      <div className="mt-1 flex items-center gap-2 font-mono text-[9.5px] text-inkDim tabular-nums">
                        <span>{formatRegion(doc.region, lang)}</span>
                        <span>·</span>
                        <span>{doc.published_at}</span>
                        <span>·</span>
                        <span>
                          {isZh ? `拦截 ${rej}` : `REJ ${rej}`}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Right 8 cols: Selected Document Gold Claims Breakdown */}
          <div className="min-h-0 overflow-y-auto p-4 lg:col-span-8">
            {selectedDoc ? (
              <div>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-inkDim">
                      <span className="border border-hairline bg-canvas px-1.5 py-0.5 text-ink">
                        {selectedDoc.doc_id}
                      </span>
                      <span>{formatRegion(selectedDoc.region, lang)}</span>
                      <span>·</span>
                      <span>{selectedDoc.published_at}</span>
                    </div>
                    <h3 className="mt-1 text-sm font-semibold text-ink">
                      {isZh
                        ? selectedDoc.title_zh
                        : cleanEnglishText(selectedDoc.title_en)}
                    </h3>
                  </div>

                  <a
                    href={selectedDoc.source_url}
                    target="_blank"
                    rel="noreferrer"
                    className="border border-hairlineStrong bg-canvas px-2.5 py-1 font-mono text-[10.5px] text-ink hover:border-ink hover:text-ink"
                  >
                    {isZh ? "原始出处 ↗" : "Primary Source ↗"}
                  </a>
                </div>

                <div className="mt-3 divide-y divide-hairlineSubtle border-y border-hairline">
                  {selectedDoc.gold_claims.map((g) => {
                    const matchedVerdict = asVerdict(g.matched_verdict);
                    return (
                      <div key={g.gold_id} className="py-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-[10px] text-inkDim">
                              {g.gold_id}
                            </span>
                            {g.status === "captured" ? (
                              <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-verdict-confirmed">
                                {isZh ? "已抽取" : "CAPTURED"}
                              </span>
                            ) : g.status === "missed_extraction" ? (
                              <span className="border border-verdict-partialBorder bg-verdict-partialBg px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-verdict-partial">
                                {isZh ? "漏抽次级观点" : "MISSED EXTRACTION"}
                              </span>
                            ) : (
                              <span className="border border-hairlineStrong bg-canvas px-1.5 py-0.5 font-mono text-[9.5px] text-inkMuted">
                                {isZh
                                  ? "R1/R2 噪音已拦截"
                                  : "EXCLUDED (R1/R2 NOISE)"}
                              </span>
                            )}
                            {matchedVerdict && (
                              <VerdictBadge verdict={matchedVerdict} compact />
                            )}
                          </div>

                          {g.matched_claim_id && (
                            <Link
                              href={withLang(`/claims/${g.matched_claim_id}`, lang)}
                              target="_blank"
                              className="font-mono text-[10.5px] text-verdict-confirmed hover:underline"
                            >
                              {isZh ? "查看已抽取观点 ↗" : "View Extracted Claim ↗"}
                            </Link>
                          )}
                        </div>

                        <p
                          className={`mt-1.5 text-xs font-medium leading-snug ${
                            g.status === "excluded_r1_r2"
                              ? "text-inkMuted line-through decoration-hairlineStrong"
                              : "text-ink"
                          }`}
                        >
                          {isZh ? g.summary_zh : cleanEnglishText(g.summary_en)}
                        </p>

                        <blockquote className="mt-1.5 border-l-2 border-hairlineStrong pl-3 font-mono text-[11px] leading-relaxed text-inkDim">
                          “{g.excerpt_quote}”
                        </blockquote>

                        <p className="mt-1.5 text-[11px] leading-relaxed text-inkMuted">
                          {isZh ? g.reason_zh : cleanEnglishText(g.reason_en)}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="p-8 text-center font-mono text-xs text-inkDim">
                {isZh ? "暂无归档文献。" : "No documents available."}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
