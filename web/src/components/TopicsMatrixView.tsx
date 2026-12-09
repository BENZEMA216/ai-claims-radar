"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { VerdictBadge } from "./VerdictBadge";
import {
  cleanEnglishText,
  formatEntityDisplayName,
  formatEntityOrg,
  hasCjk,
  pickClaimSummary,
  pickCurrentFact,
  pickGapAnalysis,
  pickReasoningSummary,
} from "@/lib/format";
import {
  CANONICAL_TOPIC_AXES,
  VERDICT_META,
  formatClaimType,
  formatDeadline,
  formatRegion,
  formatTaxonomyCode,
} from "@/lib/i18n";
import type { EnrichedClaim } from "@/lib/types";

interface TopicsMatrixViewProps {
  enrichedClaims: EnrichedClaim[];
}

type DebateFilter = "ALL" | "US" | "CN" | "REVERSAL_REFUTED";

export function TopicsMatrixView({ enrichedClaims }: TopicsMatrixViewProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [selectedSlug, setSelectedSlug] = useState<string>(
    CANONICAL_TOPIC_AXES[0].slug
  );
  const [customTag, setCustomTag] = useState<string | null>(null);
  const [debateFilter, setDebateFilter] = useState<DebateFilter>("ALL");
  const [sortOrder, setSortOrder] = useState<"desc" | "asc">("desc");
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const topicParam = params.get("topic");
      const tagParam = params.get("tag");
      if (
        topicParam &&
        CANONICAL_TOPIC_AXES.some((a) => a.slug === topicParam)
      ) {
        setSelectedSlug(topicParam);
        setCustomTag(null);
      } else if (tagParam) {
        const matchedAxis = CANONICAL_TOPIC_AXES.find((a) =>
          a.matchTags.includes(tagParam)
        );
        if (matchedAxis) {
          setSelectedSlug(matchedAxis.slug);
          setCustomTag(null);
        } else {
          setCustomTag(tagParam);
        }
      }
    } catch {
      // ignore
    }
  }, []);

  const axisCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const axis of CANONICAL_TOPIC_AXES) {
      let count = 0;
      for (const item of enrichedClaims) {
        if (item.claim.topic_tags.some((tag) => axis.matchTags.includes(tag))) {
          count += 1;
        }
      }
      map.set(axis.slug, count);
    }
    return map;
  }, [enrichedClaims]);

  const activeAxis =
    CANONICAL_TOPIC_AXES.find((a) => a.slug === selectedSlug) ??
    CANONICAL_TOPIC_AXES[0];

  const topicClaims = useMemo(() => {
    return enrichedClaims.filter((item) => {
      if (customTag) return item.claim.topic_tags.includes(customTag);
      return item.claim.topic_tags.some((tag) =>
        activeAxis.matchTags.includes(tag)
      );
    });
  }, [enrichedClaims, activeAxis, customTag]);

  const summaryStats = useMemo(() => {
    let us = 0;
    let cn = 0;
    let confirmed = 0;
    let partial = 0;
    let refuted = 0;
    let pending = 0;

    for (const item of topicClaims) {
      if (item.entity?.region === "CN") cn += 1;
      else us += 1;
      const v = item.verification?.verdict;
      if (v === "confirmed") confirmed += 1;
      else if (v === "partially_confirmed") partial += 1;
      else if (v === "refuted") refuted += 1;
      else if (v === "pending") pending += 1;
    }

    return {
      us,
      cn,
      confirmed,
      partial,
      refuted,
      pending,
      total: topicClaims.length,
    };
  }, [topicClaims]);

  const visibleClaims = useMemo(() => {
    return topicClaims
      .filter((item) => {
        if (debateFilter === "US") return item.entity?.region !== "CN";
        if (debateFilter === "CN") return item.entity?.region === "CN";
        if (debateFilter === "REVERSAL_REFUTED") {
          return (
            item.verification?.verdict === "refuted" ||
            Boolean(item.claim.supersedes_claim_id) ||
            Boolean(item.verification?.gap_taxonomy?.includes("stance_reversal"))
          );
        }
        return true;
      })
      .sort((a, b) =>
        sortOrder === "desc"
          ? (b.claim.made_at || "").localeCompare(a.claim.made_at || "")
          : (a.claim.made_at || "").localeCompare(b.claim.made_at || "")
      );
  }, [topicClaims, debateFilter, sortOrder]);

  const handleCopySummary = async (item: EnrichedClaim) => {
    const name = item.entity
      ? formatEntityDisplayName(item.entity, lang)
      : item.claim.entity_id;
    const vMeta = VERDICT_META[item.verification?.verdict ?? "pending"];
    const text = isZh
      ? `[${item.claim.made_at}] ${name}：${pickClaimSummary(item.claim, "zh")}\n${
          hasCjk(item.claim.exact_quote)
            ? `「${item.claim.exact_quote}」`
            : pickReasoningSummary(item.claim, "zh")
        }\n2026-12 核验结论：${vMeta.codeZh} — ai claims radar`
      : `[${item.claim.made_at}] ${name}: ${item.claim.claim_summary_en}\n${
          hasCjk(item.claim.exact_quote)
            ? item.claim.reasoning_summary_en
            : `"${item.claim.exact_quote}"`
        }\n2026-12 Verdict: ${vMeta.code} — AI Claims Radar`;

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
    setCopiedId(item.claim.id);
    setTimeout(
      () => setCopiedId((prev) => (prev === item.claim.id ? null : prev)),
      2200
    );
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-7 sm:px-6 lg:px-8">
      {/* Compact Page Eyebrow */}
      <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4">
        <div className="flex items-baseline gap-3">
          <span className="font-mono text-xs text-inkDim">02</span>
          <h1
            className={`text-sm font-semibold text-ink ${
              isZh
                ? "font-sans tracking-wide"
                : "font-mono uppercase tracking-[0.14em]"
            }`}
          >
            {isZh
              ? "中美 AI 核心议题辩论档案"
              : "CROSS-PACIFIC AI DEBATE LEDGER"}
          </h1>
        </div>
        <span
          className={`text-[11px] text-inkDim ${
            isZh ? "font-sans" : "font-mono"
          }`}
        >
          {isZh
            ? "中美领袖同一时间轴同框对照 · 100% 原文逐字核验"
            : "US & CHINA LEADERS ON ONE CHRONOLOGICAL TIMELINE · 100% VERBATIM VERIFIED"}
        </span>
      </div>

      {/* Compact Single-Row 42px Numbered Topic Strip */}
      <div
        className="overflow-x-auto border-y border-hairline bg-canvas"
        role="tablist"
        aria-label={isZh ? "议题选择器" : "Topic selector"}
      >
        <div className="flex min-w-max items-stretch divide-x divide-hairline">
          {CANONICAL_TOPIC_AXES.map((axis, idx) => {
            const count = axisCounts.get(axis.slug) ?? 0;
            const isActive = !customTag && selectedSlug === axis.slug;
            return (
              <button
                key={axis.slug}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setSelectedSlug(axis.slug);
                  setCustomTag(null);
                }}
                className={`flex items-center gap-2 px-3.5 py-2.5 text-[11px] whitespace-nowrap transition-colors ${
                  isZh ? "font-sans tracking-wide" : "font-mono tracking-wider"
                } ${
                  isActive
                    ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                    : "bg-canvas text-inkMuted hover:bg-hover hover:text-ink"
                }`}
              >
                <span
                  className={`font-mono ${
                    isActive ? "text-inkMuted" : "text-inkDim"
                  }`}
                >
                  {String(idx + 1).padStart(2, "0")}
                </span>
                <span>{isZh ? axis.shortZh : axis.shortEn}</span>
                <span
                  className={`font-mono text-[10px] tabular-nums ${
                    isActive ? "text-inkMuted" : "text-inkDim"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {customTag && (
        <div className="flex items-center justify-between border-b border-hairline bg-panel px-4 py-2.5 font-mono text-xs">
          <span>
            {isZh ? "自定义标签筛选：" : "CUSTOM TAG FILTER: "}
            <strong className="text-ink">#{customTag}</strong>
          </span>
          <button
            type="button"
            onClick={() => setCustomTag(null)}
            className="text-inkMuted hover:text-ink"
          >
            {isZh ? "清除标签 ×" : "CLEAR TAG ×"}
          </button>
        </div>
      )}

      {/* Editorial Topic Reality Bar */}
      <section className="grid grid-cols-1 gap-5 border-b border-hairline py-6 lg:grid-cols-12 lg:items-end">
        <div className="lg:col-span-7">
          <div className="flex flex-wrap items-baseline gap-3">
            <h2 className="text-xl font-semibold tracking-tight text-ink sm:text-2xl">
              {customTag ? `#${customTag}` : isZh ? activeAxis.zh : activeAxis.en}
            </h2>
            <span
              className={`text-[11px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase"
              }`}
            >
              {isZh ? "2026-12 现实核验" : "2026-12 REALITY CHECK"}
            </span>
          </div>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-inkMuted">
            {customTag
              ? isZh
                ? "按时间轴呈现该标签下的中美核心观点与 2026-12 核验事实。"
                : "Chronological US & China claims tagged under this topic axis."
              : isZh
              ? activeAxis.reality_zh
              : activeAxis.reality_en}
          </p>
        </div>

        <div className="flex flex-col gap-3 lg:col-span-5 lg:items-end">
          <div
            className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums ${
              isZh ? "font-sans" : "font-mono"
            }`}
          >
            <span className="text-ink">
              {isZh ? `美国 ${summaryStats.us}` : `US ${summaryStats.us}`}
            </span>
            <span className="text-hairlineStrong">·</span>
            <span className="text-ink">
              {isZh ? `中国 ${summaryStats.cn}` : `CN ${summaryStats.cn}`}
            </span>
            <span className="text-hairlineStrong">/</span>
            <span className="text-verdict-confirmed">
              {isZh
                ? `应验 ${summaryStats.confirmed}`
                : `CONF ${summaryStats.confirmed}`}
            </span>
            <span className="text-verdict-partial">
              {isZh
                ? `部分 ${summaryStats.partial}`
                : `PART ${summaryStats.partial}`}
            </span>
            <span className="text-verdict-refuted">
              {isZh
                ? `证伪 ${summaryStats.refuted}`
                : `REFU ${summaryStats.refuted}`}
            </span>
            {summaryStats.pending > 0 && (
              <span className="text-verdict-pending">
                {isZh
                  ? `待验 ${summaryStats.pending}`
                  : `PEND ${summaryStats.pending}`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex border border-hairline bg-canvas">
              {(
                [
                  { v: "ALL", label: isZh ? "全部" : "ALL" },
                  { v: "US", label: isZh ? "美国" : "US" },
                  { v: "CN", label: isZh ? "中国" : "CN" },
                  {
                    v: "REVERSAL_REFUTED",
                    label: isZh ? "反转与证伪" : "REVERSALS & REFUTED",
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  onClick={() => setDebateFilter(opt.v)}
                  className={`border-r border-hairline px-2.5 py-1 text-[10px] last:border-r-0 transition-colors ${
                    isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                  } ${
                    debateFilter === opt.v
                      ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                      : "text-inkMuted hover:bg-hover hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() =>
                setSortOrder((prev) => (prev === "desc" ? "asc" : "desc"))
              }
              className={`border border-hairline bg-canvas px-2.5 py-1 text-[10px] text-inkMuted transition-colors hover:border-ink hover:text-ink ${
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
      </section>

      {/* Chronological Cross-Pacific Debate Ledger */}
      <section className="divide-y divide-hairline">
        {visibleClaims.length === 0 ? (
          <div className="py-16 text-center font-mono text-xs text-inkDim">
            {isZh
              ? "当前筛选条件下暂无观点记录，请切换至「全部」查看完整时间轴。"
              : "NO CLAIMS MATCH THIS FILTER. SWITCH TO ALL TO VIEW THE FULL DEBATE TIMELINE."}
          </div>
        ) : (
          visibleClaims.map((item) => {
            const { claim, entity, verification } = item;
            const isCopied = copiedId === claim.id;
            const isReversal =
              Boolean(claim.supersedes_claim_id) ||
              Boolean(verification?.gap_taxonomy?.includes("stance_reversal"));
            const quoteIsChinese = hasCjk(claim.exact_quote);

            const showChineseQuoteDirectly = isZh && quoteIsChinese;
            const showPremiseBadgeEn = !isZh && quoteIsChinese;
            const showPremiseBadgeZh = isZh && !quoteIsChinese;

            const railText = isZh
              ? showChineseQuoteDirectly
                ? `「${
                    claim.exact_quote.length > 160
                      ? `${claim.exact_quote.slice(0, 160)}…`
                      : claim.exact_quote
                  }」`
                : pickReasoningSummary(claim, "zh")
              : quoteIsChinese
              ? cleanEnglishText(claim.reasoning_summary_en)
              : `“${
                  claim.exact_quote.length > 210
                    ? `${claim.exact_quote.slice(0, 210)}…`
                    : claim.exact_quote
                }”`;

            return (
              <article
                key={claim.id}
                className="grid grid-cols-1 gap-5 py-6 transition-colors hover:bg-panel/60 lg:grid-cols-12 lg:px-3"
              >
                {/* Left Rail (~22% / 3 cols) */}
                <div className="flex flex-col justify-between gap-2.5 lg:col-span-3 lg:border-r lg:border-hairlineSubtle lg:pr-5">
                  <div>
                    <div className="flex items-center gap-2 font-mono text-xs tabular-nums">
                      <span className="font-semibold text-ink">
                        {claim.made_at}
                      </span>
                      <span
                        className={`border px-1.5 py-0.5 text-[10px] font-semibold ${
                          isZh ? "font-sans" : ""
                        } ${
                          entity?.region === "CN"
                            ? "border-hairlineStrong bg-panel text-ink"
                            : "border-hairline bg-canvas text-inkMuted"
                        }`}
                      >
                        {formatRegion(entity?.region ?? "GLOBAL", lang)}
                      </span>
                      <span
                        className={`text-[10px] text-inkDim ${
                          isZh ? "font-sans" : "uppercase"
                        }`}
                      >
                        {formatClaimType(claim.claim_type, lang)}
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-center gap-2.5">
                      {entity && (
                        <Link
                          href={withLang(`/entities/${entity.id}`, lang)}
                          className="shrink-0"
                          aria-label={formatEntityDisplayName(entity, lang)}
                        >
                          <EntityAvatar
                            entity={entity}
                            size={32}
                            ringColor="#C8C2B6"
                            ringWidth={1.5}
                          />
                        </Link>
                      )}
                      <div className="min-w-0 flex-1">
                        {entity ? (
                          <Link
                            href={withLang(`/entities/${entity.id}`, lang)}
                            className="block truncate text-sm font-semibold text-ink hover:underline"
                          >
                            {formatEntityDisplayName(entity, lang)}
                          </Link>
                        ) : (
                          <span className="font-mono text-xs text-ink">
                            {claim.entity_id}
                          </span>
                        )}
                        {entity && (
                          <div className="mt-0.5 truncate text-[11px] text-inkDim">
                            {formatEntityOrg(entity, lang)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <VerdictBadge
                      verdict={verification?.verdict}
                      score={verification?.score}
                    />
                    {verification?.direction_right_timing_wrong && (
                      <span
                        className={`text-[10px] text-verdict-partial ${
                          isZh ? "font-sans" : "font-mono"
                        }`}
                      >
                        {isZh ? "时间偏差" : "TIMING MISS"}
                      </span>
                    )}
                    {isReversal && (
                      <span
                        className={`text-[10px] text-verdict-refuted ${
                          isZh ? "font-sans" : "font-mono"
                        }`}
                      >
                        {isZh ? "立场反转" : "STANCE FLIP"}
                      </span>
                    )}
                  </div>
                </div>

                {/* Main Column (~78% / 9 cols) */}
                <div className="flex flex-col justify-between gap-3 lg:col-span-9">
                  <div>
                    <Link
                      href={withLang(`/claims/${claim.id}`, lang)}
                      className="block text-[15px] font-medium leading-snug text-ink hover:underline"
                    >
                      {pickClaimSummary(claim, lang)}
                    </Link>

                    <blockquote
                      className={`mt-2.5 border-l-2 border-hairlineStrong pl-3.5 text-xs leading-relaxed text-inkMuted ${
                        isZh ? "font-sans" : "font-mono italic"
                      }`}
                    >
                      {showPremiseBadgeEn && (
                        <span className="mr-2 not-italic text-[10px] uppercase text-inkDim">
                          [PREMISE · ORIG. ZH ARCHIVED]
                        </span>
                      )}
                      {showPremiseBadgeZh && (
                        <span className="mr-2 font-mono text-[10px] text-inkDim">
                          [核心论据 · 英文原文已归档]
                        </span>
                      )}
                      {railText}
                    </blockquote>

                    {verification && (
                      <p className="mt-3 line-clamp-2 text-xs leading-relaxed text-inkMuted">
                        <span
                          className={`mr-1.5 text-[10px] font-semibold text-ink ${
                            isZh
                              ? "font-sans"
                              : "font-mono uppercase tracking-wider"
                          }`}
                        >
                          {isZh ? "2026 事实与差距：" : "2026 FACT VS GAP:"}
                        </span>
                        {pickGapAnalysis(verification, lang) ||
                          pickCurrentFact(verification, lang)}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div
                      className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-inkDim ${
                        isZh ? "font-sans" : "font-mono"
                      }`}
                    >
                      <span className="font-mono">
                        {isZh ? "目标期限: " : "DUE: "}
                        {formatDeadline(claim.target_deadline, lang)}
                      </span>
                      {verification?.gap_taxonomy.slice(0, 2).map((code) => (
                        <span key={code}>
                          #{formatTaxonomyCode(code, lang)}
                        </span>
                      ))}
                    </div>

                    <div
                      className={`flex items-center gap-4 text-[11px] ${
                        isZh ? "font-sans" : "font-mono"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleCopySummary(item)}
                        className="text-inkMuted transition-colors hover:text-ink"
                      >
                        {isCopied
                          ? isZh
                            ? "已复制 ✓"
                            : "COPIED ✓"
                          : isZh
                          ? "复制引文"
                          : "COPY QUOTE"}
                      </button>
                      <Link
                        href={withLang(`/claims/${claim.id}`, lang)}
                        className="font-medium text-ink hover:underline"
                      >
                        {isZh ? "四层拆解 →" : "4-LAYER ANATOMY →"}
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            );
          })
        )}
      </section>
    </div>
  );
}
