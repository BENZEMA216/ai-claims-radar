"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { VerdictBadge } from "./VerdictBadge";
import {
  formatEntityDisplayName,
  pickClaimSummary,
  pickCurrentFact,
} from "@/lib/format";
import { formatClaimType, formatDeadline, formatRegion } from "@/lib/i18n";
import type { EnrichedClaim } from "@/lib/types";

interface DeadlinesRadarViewProps {
  enrichedClaims: EnrichedClaim[];
  asOfDate: string;
}

function parseDeadlineDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return new Date(`${trimmed}T00:00:00Z`);
  if (/^\d{4}-\d{2}$/.test(trimmed)) return new Date(`${trimmed}-28T00:00:00Z`);
  if (/^\d{4}\+?$/.test(trimmed)) return new Date(`${trimmed.slice(0, 4)}-12-31T00:00:00Z`);
  const rangeMatch = trimmed.match(/(\d{4})\s*[-–]\s*(\d{4})/);
  if (rangeMatch) return new Date(`${rangeMatch[2]}-12-31T00:00:00Z`);
  const yearMatch = trimmed.match(/\b(20\d{2})\b/);
  if (yearMatch) return new Date(`${yearMatch[1]}-12-31T00:00:00Z`);
  return null;
}

function formatTargetQuarter(d: Date | null, isZh: boolean): string {
  if (!d) return isZh ? "长期持续" : "ONGOING";
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  return `${d.getUTCFullYear()} Q${q}`;
}

function daysBetween(fromIso: string, target: Date | null): number | null {
  if (!target) return null;
  const base = new Date(`${fromIso}T00:00:00Z`);
  const diff = target.getTime() - base.getTime();
  return Math.round(diff / (1000 * 60 * 60 * 24));
}

export function DeadlinesRadarView({
  enrichedClaims,
  asOfDate,
}: DeadlinesRadarViewProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [scope, setScope] = useState<"pending" | "recheck" | "all_dated">("pending");
  const [regionFilter, setRegionFilter] = useState<"ALL" | "US" | "CN">("ALL");
  const [copiedSchedule, setCopiedSchedule] = useState(false);

  const annotated = useMemo(() => {
    return enrichedClaims.map((item) => {
      const deadlineDate = parseDeadlineDate(item.claim.target_deadline);
      const recheckDate = parseDeadlineDate(item.verification?.next_recheck_date);
      const effectiveDate = deadlineDate ?? recheckDate;
      const daysUntilDeadline = daysBetween(asOfDate, deadlineDate);
      return {
        ...item,
        deadlineDate,
        recheckDate,
        effectiveDate,
        daysUntilDeadline,
        quarterLabel: formatTargetQuarter(deadlineDate, isZh),
      };
    });
  }, [enrichedClaims, asOfDate, isZh]);

  const counts = useMemo(() => {
    const pending = annotated.filter((a) => a.verification?.verdict === "pending").length;
    const recheck = annotated.filter(
      (a) =>
        a.verification?.verdict === "pending" ||
        a.verification?.verdict === "contested" ||
        Boolean(a.verification?.next_recheck_date)
    ).length;
    const nextDue = annotated
      .filter(
        (a) =>
          a.verification?.verdict === "pending" &&
          a.daysUntilDeadline !== null &&
          a.daysUntilDeadline > 0
      )
      .sort((a, b) => (a.daysUntilDeadline ?? 99999) - (b.daysUntilDeadline ?? 99999))[0];
    return { pending, recheck, nextDue };
  }, [annotated]);

  const filtered = useMemo(() => {
    return annotated
      .filter((item) => {
        if (regionFilter === "US" && item.entity?.region === "CN") return false;
        if (regionFilter === "CN" && item.entity?.region !== "CN") return false;

        if (scope === "pending") {
          return item.verification?.verdict === "pending";
        }
        if (scope === "recheck") {
          return (
            item.verification?.verdict === "pending" ||
            item.verification?.verdict === "contested" ||
            Boolean(item.verification?.next_recheck_date)
          );
        }
        return Boolean(
          item.claim.target_deadline && item.claim.target_deadline !== "ongoing"
        );
      })
      .sort((a, b) => {
        const ta = a.effectiveDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
        const tb = b.effectiveDate?.getTime() ?? Number.MAX_SAFE_INTEGER;
        return ta - tb;
      });
  }, [annotated, scope, regionFilter]);

  const handleCopyWatchlist = async () => {
    const lines = [
      isZh
        ? `ai claims radar — 即将到期 AI 预言追踪清单（基准日 ${asOfDate}）`
        : `AI Claims Radar — Upcoming Deadlines Watchlist (as of ${asOfDate})`,
      ...filtered.slice(0, 12).map((item) => {
        const who = item.entity
          ? formatEntityDisplayName(item.entity, lang)
          : item.claim.entity_id;
        return `- [${formatDeadline(item.claim.target_deadline, lang)}] ${who}: ${pickClaimSummary(item.claim, lang)}`;
      }),
    ].join("\n");
    try {
      await navigator.clipboard.writeText(lines);
    } catch {
      // ignore
    }
    setCopiedSchedule(true);
    setTimeout(() => setCopiedSchedule(false), 2400);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      <header className="border-b border-hairline pb-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-3xl">
            <div
              className={`text-[11px] text-inkDim ${
                isZh
                  ? "font-sans tracking-wide"
                  : "font-mono uppercase tracking-[0.12em]"
              }`}
            >
              {isZh
                ? `03 / 预言到期倒计时与周期复核雷达 · 基准日 ${asOfDate}`
                : `03 / CHRONOLOGICAL EXPIRY & RE-VERIFICATION RADAR · AS OF ${asOfDate}`}
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {isZh
                ? "即将到期的 AI 预言与复核倒计时"
                : "Upcoming AI Deadlines & Re-Verification Countdown"}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-inkMuted">
              {isZh
                ? "按目标期限顺序追踪尚未到期的公开预测与承诺，随关键节点临近自动触发第 4 阶段事实复核。"
                : "Bookmark to track what matures next: pending predictions and promises ordered chronologically, queued for automated Stage 4 re-verification as each deadline arrives."}
            </p>
          </div>

          <button
            type="button"
            onClick={handleCopyWatchlist}
            className={`rounded-[9px] border border-[#DCD7CD] bg-white px-4 py-2 font-sans text-xs font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
              isZh ? "font-sans tracking-wide" : "font-mono uppercase tracking-wider"
            }`}
          >
            {copiedSchedule
              ? isZh
                ? "已复制追踪清单 ✓"
                : "WATCHLIST COPIED ✓"
              : isZh
              ? "复制节点追踪清单"
              : "COPY DEADLINE WATCHLIST"}
          </button>
        </div>

        {/* Flat Hairline Countdown KPI Strip */}
        <div className="mt-7 grid grid-cols-1 border-y border-hairline py-4 sm:grid-cols-3">
          <div className="py-1 sm:border-r sm:border-hairline sm:pr-6">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "最近到期节点" : "NEXT MATURING DEADLINE"}
            </div>
            <div className="mt-1 flex items-baseline gap-3">
              <span className="font-mono text-3xl font-semibold text-verdict-partial tabular-nums">
                {counts.nextDue?.daysUntilDeadline
                  ? `T-${counts.nextDue.daysUntilDeadline}D`
                  : "—"}
              </span>
              <span className="font-mono text-xs text-inkMuted tabular-nums">
                {counts.nextDue?.claim.target_deadline ?? ""} ·{" "}
                {counts.nextDue?.quarterLabel ?? ""}
              </span>
            </div>
          </div>

          <div className="mt-4 border-t border-hairlineSubtle pt-3 sm:mt-0 sm:border-r sm:border-t-0 sm:border-hairline sm:px-6 sm:pt-1">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "待验证观点数" : "ACTIVE PENDING CLAIMS"}
            </div>
            <div className="mt-1 font-mono text-3xl font-semibold text-ink tabular-nums">
              {counts.pending}
            </div>
          </div>

          <div className="mt-4 border-t border-hairlineSubtle pt-3 sm:mt-0 sm:border-t-0 sm:pl-6 sm:pt-1">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "复核与争议队列" : "RECHECK & CONTESTED QUEUE"}
            </div>
            <div className="mt-1 font-mono text-3xl font-semibold text-verdict-pending tabular-nums">
              {counts.recheck}
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex border border-hairline bg-canvas">
            {(
              [
                {
                  v: "pending",
                  label: isZh
                    ? `待验证倒计时 (${counts.pending})`
                    : `PENDING COUNTDOWN (${counts.pending})`,
                },
                {
                  v: "recheck",
                  label: isZh
                    ? `复核队列 (${counts.recheck})`
                    : `RECHECK QUEUE (${counts.recheck})`,
                },
                {
                  v: "all_dated",
                  label: isZh ? "全部带期限观点" : "ALL DATED CLAIMS",
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.v}
                type="button"
                onClick={() => setScope(opt.v)}
                className={`border-r border-hairline px-3 py-1.5 text-[11px] last:border-r-0 transition-colors ${
                  isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                } ${
                  scope === opt.v
                    ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                    : "text-inkMuted hover:bg-hover hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="inline-flex border border-hairline bg-canvas">
            {(["ALL", "US", "CN"] as const).map((reg) => (
              <button
                key={reg}
                type="button"
                onClick={() => setRegionFilter(reg)}
                className={`border-r border-hairline px-3 py-1.5 text-[11px] last:border-r-0 transition-colors ${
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
        </div>
      </header>

      {/* Flat Hairline Chronological Radar Ledger */}
      <section className="divide-y divide-hairline">
        {filtered.length === 0 ? (
          <div className="py-12 text-center font-mono text-xs text-inkDim">
            {isZh
              ? "当前筛选条件下暂无到期节点记录。"
              : "NO DEADLINE ENTRIES MATCH CURRENT FILTERS."}
          </div>
        ) : (
          filtered.map((item) => {
            const { claim, entity, verification, daysUntilDeadline, quarterLabel } = item;
            const isFuture = daysUntilDeadline !== null && daysUntilDeadline > 0;
            const isUrgent = isFuture && daysUntilDeadline <= 400;

            return (
              <div
                key={claim.id}
                className="grid grid-cols-1 gap-5 py-6 transition-colors hover:bg-panel/60 md:grid-cols-12 md:px-2"
              >
                <div className="md:col-span-3 md:border-r md:border-hairlineSubtle md:pr-4">
                  <div className="flex items-baseline gap-2.5">
                    <span
                      className={`font-mono text-xl font-semibold tabular-nums ${
                        isUrgent
                          ? "text-verdict-partial"
                          : isFuture
                          ? "text-ink"
                          : "text-inkMuted"
                      }`}
                    >
                      {daysUntilDeadline === null
                        ? isZh
                          ? "长期"
                          : "ONGOING"
                        : isFuture
                        ? `T-${daysUntilDeadline}D`
                        : `+${Math.abs(daysUntilDeadline)}D`}
                    </span>
                    <span className="border border-hairline bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-inkMuted tabular-nums">
                      {quarterLabel}
                    </span>
                  </div>

                  <div className="mt-1.5 font-mono text-xs text-ink tabular-nums">
                    {isZh ? "目标期限: " : "TARGET: "}
                    {formatDeadline(claim.target_deadline, lang)}
                  </div>

                  <div className="mt-2 space-y-0.5 font-mono text-[10px] text-inkDim tabular-nums">
                    <div>
                      {isZh ? "发表日期: " : "MADE: "}
                      {claim.made_at}
                    </div>
                    <div>
                      {isZh ? "下次复核: " : "RECHECK: "}
                      <span className="text-inkMuted">
                        {verification?.next_recheck_date ??
                          formatDeadline(claim.target_deadline, lang)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="md:col-span-7">
                  <div className="flex flex-wrap items-center gap-2">
                    {entity ? (
                      <Link
                        href={withLang(`/entities/${entity.id}`, lang)}
                        className="inline-flex items-center gap-2 text-sm font-semibold text-ink hover:underline"
                      >
                        <EntityAvatar
                          entity={entity}
                          size={26}
                          ringColor="#C8C2B6"
                          ringWidth={1.3}
                        />
                        <span>{formatEntityDisplayName(entity, lang)}</span>
                      </Link>
                    ) : (
                      <span className="font-mono text-xs text-ink">
                        {claim.entity_id}
                      </span>
                    )}
                    <span
                      className={`border border-hairline bg-canvas px-1.5 py-0.5 text-[9.5px] text-inkMuted ${
                        isZh ? "font-sans" : "font-mono"
                      }`}
                    >
                      {formatRegion(entity?.region, lang)}
                    </span>
                    <span
                      className={`text-[10px] text-inkDim ${
                        isZh ? "font-sans" : "font-mono uppercase"
                      }`}
                    >
                      {formatClaimType(claim.claim_type, lang)}
                    </span>
                  </div>

                  <Link
                    href={withLang(`/claims/${claim.id}`, lang)}
                    className="group mt-2 block"
                  >
                    <h3 className="text-[15px] font-medium leading-snug text-ink group-hover:underline">
                      {pickClaimSummary(claim, lang)}
                    </h3>
                  </Link>

                  {verification && (
                    <p className="mt-2.5 border-l-2 border-hairlineStrong pl-3.5 text-xs leading-relaxed text-inkMuted">
                      <span
                        className={`mr-1.5 text-[10px] text-ink ${
                          isZh ? "font-sans font-semibold" : "font-mono uppercase"
                        }`}
                      >
                        {isZh ? "阶段性事实：" : "INTERIM FACT:"}
                      </span>
                      {pickCurrentFact(verification, lang)}
                    </p>
                  )}
                </div>

                <div className="flex flex-row items-center justify-between gap-3 md:col-span-2 md:flex-col md:items-end md:justify-between">
                  <VerdictBadge
                    verdict={verification?.verdict}
                    score={verification?.score}
                  />
                  <Link
                    href={withLang(`/claims/${claim.id}`, lang)}
                    className={`text-[11px] text-ink hover:underline ${
                      isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                    }`}
                  >
                    {isZh ? "查看四层拆解 →" : "INSPECT →"}
                  </Link>
                </div>
              </div>
            );
          })
        )}
      </section>
    </div>
  );
}
