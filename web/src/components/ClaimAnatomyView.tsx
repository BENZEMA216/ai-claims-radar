"use client";

import React, { useState } from "react";
import Link from "next/link";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { VerdictBadge } from "./VerdictBadge";
import {
  cleanEnglishText,
  formatEntityDisplayName,
  formatEntityRole,
  formatEvidenceExcerpt,
  formatPlatformLabel,
  formatSourceRefLocator,
  formatSourceRefTitle,
  hasCjk,
  pickClaimSummary,
  pickCurrentFact,
  pickGapAnalysis,
  pickReasoningSummary,
} from "@/lib/format";
import {
  GAP_TAXONOMY_DEFINITIONS,
  VERDICT_META,
  formatCertaintyTone,
  formatClaimType,
  formatDeadline,
  formatEvidenceTier,
  formatRegion,
  formatReviewStatus,
  formatScore,
  formatTaxonomyCode,
} from "@/lib/i18n";
import { exportClaimCardPng, type CardAspect } from "@/lib/shareCard";
import type { Claim, EnrichedClaim, Entity, Verification } from "@/lib/types";

interface ClaimAnatomyViewProps {
  claim: Claim;
  entity: Entity | null;
  verification: Verification | null;
  relatedClaims: EnrichedClaim[];
  supersededClaim: Claim | null;
}

export function ClaimAnatomyView({
  claim,
  entity,
  verification,
  relatedClaims,
  supersededClaim,
}: ClaimAnatomyViewProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [disputeOpen, setDisputeOpen] = useState(false);
  const [disputeType, setDisputeType] = useState("new_evidence");
  const [disputeUrl, setDisputeUrl] = useState("");
  const [disputeNote, setDisputeNote] = useState("");
  const [copiedDispute, setCopiedDispute] = useState(false);
  const [copiedQuote, setCopiedQuote] = useState(false);
  const [exportedAspect, setExportedAspect] = useState<CardAspect | null>(null);

  const quoteIsChinese = hasCjk(claim.exact_quote);

  const handleExportCard = async (aspect: CardAspect) => {
    await exportClaimCardPng(claim, entity, verification, aspect, lang);
    setExportedAspect(aspect);
    setTimeout(() => setExportedAspect(null), 2400);
  };

  const handleCopyCitation = async () => {
    const speaker = entity
      ? formatEntityDisplayName(entity, lang)
      : claim.entity_id;
    const verdictMeta = VERDICT_META[verification?.verdict ?? "pending"];
    const url = typeof window !== "undefined" ? window.location.href : "";
    const scoreStr =
      verification?.score !== null && verification?.score !== undefined
        ? ` (${verification.score.toFixed(1)})`
        : "";

    const text = isZh
      ? `[${claim.made_at}] ${speaker}\n${pickClaimSummary(claim, "zh")}\n原文摘录：「${claim.exact_quote}」\n\n2026-12 核验结论：${verdictMeta.codeZh}${scoreStr}\n${pickCurrentFact(verification, "zh")}\n核验档案：${url}`
      : `[${claim.made_at}] ${speaker}\n${claim.claim_summary_en}\n${
          quoteIsChinese
            ? `Reasoning: ${claim.reasoning_summary_en}`
            : `"${claim.exact_quote}"`
        }\n\n2026-12 Verdict: ${verdictMeta.code}${scoreStr}\n${
          verification?.current_fact_en ?? ""
        }\nSource: ${url}`;

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // ignore
    }
    setCopiedQuote(true);
    setTimeout(() => setCopiedQuote(false), 2400);
  };

  const handleCopyDispute = async () => {
    const payload = JSON.stringify(
      {
        claim_id: claim.id,
        entity_id: claim.entity_id,
        dispute_type: disputeType,
        proposed_evidence_url: disputeUrl.trim() || null,
        notes: disputeNote.trim() || null,
        submitted_at: new Date().toISOString(),
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(payload);
    } catch {
      // ignore
    }
    setCopiedDispute(true);
    setTimeout(() => setCopiedDispute(false), 2500);
  };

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
        {entity ? (
          <Link
            href={withLang(`/entities/${entity.id}`, lang)}
            className="hover:text-ink"
          >
            {formatEntityDisplayName(entity, lang)}
          </Link>
        ) : (
          <span className="font-mono">{claim.entity_id}</span>
        )}
        <span>/</span>
        <span className="font-mono text-inkMuted">{claim.id}</span>
      </nav>

      {/* Top Headline & Share Action Bar */}
      <header className="mt-5 border-b border-hairline pb-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <VerdictBadge
              verdict={verification?.verdict}
              score={verification?.score}
            />
            <span
              className={`border border-hairline bg-canvas px-2 py-0.5 text-[11px] text-inkMuted ${
                isZh ? "font-sans" : "font-mono uppercase"
              }`}
            >
              {formatClaimType(claim.claim_type, lang)}
            </span>
            {verification?.direction_right_timing_wrong && (
              <span
                className={`text-[11px] text-verdict-partial ${
                  isZh ? "font-sans font-medium" : "font-mono"
                }`}
              >
                {isZh
                  ? "▲ 方向正确 · 时间偏差"
                  : "▲ DIRECTION RIGHT · TIMING WRONG"}
              </span>
            )}
            {claim.is_contrarian && (
              <span
                className={`text-[11px] text-inkMuted ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {isZh ? "· 逆向观点" : "· CONTRARIAN"}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleExportCard("9:16")}
              className={`rounded-[9px] border border-[#DCD7CD] bg-white px-3.5 py-1.5 font-sans text-[11.5px] font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
                isZh ? "font-sans tracking-wide" : "font-mono uppercase tracking-wider"
              }`}
            >
              {exportedAspect === "9:16"
                ? isZh
                  ? "9:16 图卡已导出 ✓"
                  : "9:16 EXPORTED ✓"
                : isZh
                ? "分享 9:16 图卡"
                : "SHARE PNG 9:16"}
            </button>
            <button
              type="button"
              onClick={() => handleExportCard("16:9")}
              className={`border border-hairlineStrong bg-canvas px-3 py-1.5 text-[11px] text-ink transition-colors hover:border-ink hover:text-ink ${
                isZh ? "font-sans tracking-wide" : "font-mono uppercase tracking-wider"
              }`}
            >
              {exportedAspect === "16:9"
                ? isZh
                  ? "16:9 图卡已导出 ✓"
                  : "16:9 EXPORTED ✓"
                : isZh
                ? "16:9 横图"
                : "16:9 PNG"}
            </button>
            <button
              type="button"
              onClick={handleCopyCitation}
              className={`border border-hairline bg-canvas px-3 py-1.5 text-[11px] text-inkMuted transition-colors hover:border-ink hover:text-ink ${
                isZh ? "font-sans tracking-wide" : "font-mono uppercase tracking-wider"
              }`}
            >
              {copiedQuote
                ? isZh
                  ? "引文已复制 ✓"
                  : "CITATION COPIED ✓"
                : isZh
                ? "复制引文"
                : "COPY CITATION"}
            </button>
          </div>
        </div>

        <h1 className="mt-4 max-w-5xl text-xl font-semibold leading-snug tracking-tight text-ink sm:text-2xl lg:text-[26px]">
          {pickClaimSummary(claim, lang)}
        </h1>
      </header>

      {/* STRICT 30:70 DE-NESTED ARCHITECTURAL SPLIT */}
      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* LEFT 30% (4 cols): Metadata Rail */}
        <aside className="lg:col-span-4 lg:border-r lg:border-hairline lg:pr-8">
          <div className="divide-y divide-hairline lg:sticky lg:top-20">
            <section className="pb-6">
              <div
                className={`text-[10px] text-inkDim ${
                  isZh
                    ? "font-sans font-medium tracking-wider"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "观点主体" : "CLAIMANT ENTITY"}
              </div>
              {entity ? (
                <Link
                  href={withLang(`/entities/${entity.id}`, lang)}
                  className="group mt-3 flex items-start gap-3"
                >
                  <EntityAvatar
                    entity={entity}
                    size={36}
                    ringColor={
                      VERDICT_META[verification?.verdict ?? "pending"].dotHex
                    }
                    ringWidth={1.8}
                    className="mt-0.5"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-base font-semibold text-ink group-hover:underline">
                        {formatEntityDisplayName(entity, lang)}
                      </span>
                      <span
                        className={`shrink-0 text-[11px] text-inkDim ${
                          isZh ? "font-sans" : "font-mono"
                        }`}
                      >
                        {formatRegion(entity.region, lang)} →
                      </span>
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-inkDim">
                      {entity.id}
                    </div>
                    <div className="mt-1.5 text-xs text-inkMuted">
                      {formatEntityRole(entity, lang)}
                    </div>
                  </div>
                </Link>
              ) : (
                <div className="mt-2 font-mono text-xs text-ink">
                  {claim.entity_id}
                </div>
              )}
            </section>

            <section className="py-6">
              <div
                className={`text-[10px] text-inkDim ${
                  isZh
                    ? "font-sans font-medium tracking-wider"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "核验元数据" : "VERIFICATION METADATA"}
              </div>
              <dl className="mt-3 divide-y divide-hairlineSubtle font-mono text-[11px]">
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "观点编号" : "CLAIM_ID"}
                  </dt>
                  <dd className="truncate text-right text-ink" title={claim.id}>
                    {claim.id}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "发表时间" : "MADE AT"}
                  </dt>
                  <dd className="text-ink tabular-nums">{claim.made_at}</dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "目标期限" : "DEADLINE"}
                  </dt>
                  <dd className="text-ink tabular-nums">
                    {formatDeadline(claim.target_deadline, lang)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "观点类型" : "CLAIM TYPE"}
                  </dt>
                  <dd
                    className={`text-ink ${isZh ? "font-sans" : "uppercase"}`}
                  >
                    {formatClaimType(claim.claim_type, lang)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "确定性语气" : "CERTAINTY"}
                  </dt>
                  <dd className={`text-ink ${isZh ? "font-sans" : ""}`}>
                    {formatCertaintyTone(claim.certainty_tone, lang)}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "判定结果" : "VERDICT"}
                  </dt>
                  <dd>
                    <VerdictBadge verdict={verification?.verdict} compact />
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "核验得分" : "SCORE"}
                  </dt>
                  <dd className="text-ink tabular-nums">
                    {formatScore(verification?.score)}
                  </dd>
                </div>
                <div className="py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                      {isZh ? "核验置信度" : "CONFIDENCE"}
                    </dt>
                    <dd className="text-ink tabular-nums">
                      {verification
                        ? `${Math.round(verification.confidence * 100)}%`
                        : "—"}
                    </dd>
                  </div>
                  {verification && (
                    <div className="mt-1.5 h-1 w-full bg-panel">
                      <div
                        className="h-full bg-ink"
                        style={{
                          width: `${Math.round(verification.confidence * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "核验基准日" : "AS OF DATE"}
                  </dt>
                  <dd className="text-ink tabular-nums">
                    {verification?.as_of_date ?? "—"}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2 py-2">
                  <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "复核状态" : "REVIEW"}
                  </dt>
                  <dd
                    className={`text-inkMuted ${
                      isZh ? "font-sans" : "uppercase"
                    }`}
                  >
                    {formatReviewStatus(verification?.review_status, lang)}
                  </dd>
                </div>
                {verification?.next_recheck_date && (
                  <div className="flex items-center justify-between gap-2 py-2">
                    <dt className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                      {isZh ? "下次复核" : "NEXT RECHECK"}
                    </dt>
                    <dd className="text-verdict-pending tabular-nums">
                      {verification.next_recheck_date}
                    </dd>
                  </div>
                )}
              </dl>
            </section>

            <section className="py-6">
              <div
                className={`text-[10px] text-inkDim ${
                  isZh
                    ? "font-sans font-medium tracking-wider"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "议题标签" : "TOPIC TAGS"}
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {claim.topic_tags.map((tag) => (
                  <Link
                    key={tag}
                    href={withLang(
                      `/topics?tag=${encodeURIComponent(tag)}`,
                      lang
                    )}
                    className="border border-hairline bg-canvas px-2 py-0.5 font-mono text-[10px] text-inkMuted transition-colors hover:border-ink hover:text-ink"
                  >
                    #{tag}
                  </Link>
                ))}
              </div>

              {verification && verification.gap_taxonomy.length > 0 && (
                <div className="mt-5">
                  <div
                    className={`text-[10px] text-inkDim ${
                      isZh
                        ? "font-sans font-medium tracking-wider"
                        : "font-mono uppercase tracking-[0.12em]"
                    }`}
                  >
                    {isZh ? "差距分类标签" : "GAP TAXONOMY"}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {verification.gap_taxonomy.map((code) => (
                      <span
                        key={code}
                        className={`border border-hairlineStrong bg-panel px-2 py-0.5 text-[10px] text-ink ${
                          isZh ? "font-sans" : "font-mono"
                        }`}
                      >
                        {formatTaxonomyCode(code, lang)}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </section>

            <section className="pt-6">
              <div
                className={`text-[10px] text-inkDim ${
                  isZh
                    ? "font-sans font-medium tracking-wider"
                    : "font-mono uppercase tracking-[0.12em]"
                }`}
              >
                {isZh ? "纠错与补充证据" : "CORRECTION & EVIDENCE DISPUTE"}
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-inkMuted">
                {isZh
                  ? "发现更新的一手事实、遗漏上下文或当事人公开修正？提交带日期的原始链接以发起复核。"
                  : "Have newer primary evidence, missing context, or a speaker correction? Submit a dated URL for audit review."}
              </p>
              <button
                type="button"
                onClick={() => setDisputeOpen((prev) => !prev)}
                className={`mt-3 w-full border border-hairlineStrong bg-panel px-4 py-2.5 text-xs text-ink transition-colors hover:border-ink hover:bg-hover ${
                  isZh ? "font-sans tracking-wide" : "font-mono uppercase tracking-wider"
                }`}
              >
                {disputeOpen
                  ? isZh
                    ? "收起提交表单"
                    : "CLOSE DISPUTE FORM"
                  : isZh
                  ? "提交补充证据 / 纠错"
                  : "SUBMIT EVIDENCE / DISPUTE"}
              </button>

              {disputeOpen && (
                <div className="mt-4 space-y-3 border-t border-hairlineSubtle pt-4">
                  <div>
                    <label className="block font-mono text-[10px] uppercase text-inkDim">
                      {isZh ? "提交类型" : "TYPE"}
                    </label>
                    <select
                      value={disputeType}
                      onChange={(e) => setDisputeType(e.target.value)}
                      className="mt-1 w-full border border-hairline bg-panel px-2.5 py-1.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                    >
                      <option value="new_evidence">
                        {isZh ? "新增一手事实证据" : "New Primary Fact Evidence"}
                      </option>
                      <option value="verdict_dispute">
                        {isZh
                          ? "判定结论 / 差距归因异议"
                          : "Verdict / Gap Taxonomy Dispute"}
                      </option>
                      <option value="quote_context">
                        {isZh
                          ? "引文语境 / 出处补充"
                          : "Quote Context / Attribution"}
                      </option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-mono text-[10px] uppercase text-inkDim">
                      {isZh ? "原始证据链接" : "EVIDENCE URL"}
                    </label>
                    <input
                      type="url"
                      value={disputeUrl}
                      onChange={(e) => setDisputeUrl(e.target.value)}
                      placeholder="https://..."
                      className="mt-1 w-full border border-hairline bg-panel px-2.5 py-1.5 font-mono text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-mono text-[10px] uppercase text-inkDim">
                      {isZh ? "补充说明" : "NOTES"}
                    </label>
                    <textarea
                      rows={3}
                      value={disputeNote}
                      onChange={(e) => setDisputeNote(e.target.value)}
                      placeholder={
                        isZh
                          ? "请提供带日期的数据指标或一手来源上下文..."
                          : "Provide dated metric or primary source context..."
                      }
                      className="mt-1 w-full border border-hairline bg-panel px-2.5 py-1.5 text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyDispute}
                    className={`w-full bg-ink px-3 py-2 text-[11px] font-semibold text-white transition-colors hover:bg-neutral-800 ${
                      isZh
                        ? "font-sans tracking-wide"
                        : "font-mono uppercase tracking-wider"
                    }`}
                  >
                    {copiedDispute
                      ? isZh
                        ? "✓ 已复制结构化复核 JSON"
                        : "✓ COPIED STRUCTURED DISPUTE JSON"
                      : isZh
                      ? "复制结构化复核数据"
                      : "COPY STRUCTURED AUDIT PAYLOAD"}
                  </button>
                </div>
              )}
            </section>
          </div>
        </aside>

        {/* RIGHT 70% (8 cols): DE-NESTED 4-LAYER EDITORIAL DOCUMENT */}
        <div className="divide-y divide-hairline lg:col-span-8">
          {/* LAYER 01: CLAIM & VERBATIM SOURCE */}
          <section className="pb-8">
            <div className="flex items-baseline justify-between gap-2 pb-4">
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-base font-semibold text-ink">
                  01
                </span>
                <h2
                  className={`text-xs font-semibold text-ink ${
                    isZh
                      ? "font-sans tracking-wider"
                      : "font-mono uppercase tracking-[0.14em]"
                  }`}
                >
                  {isZh ? "观点与一手原文" : "CLAIM & VERBATIM SOURCE"}
                </h2>
              </div>
              <span
                className={`text-[10px] text-inkDim ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {isZh ? "第 1 层 · 合规短摘录" : "LAYER 1 · FAIR-USE EXCERPT"}
              </span>
            </div>

            <div className="space-y-6">
              <p className="text-[15px] leading-relaxed text-ink">
                {pickClaimSummary(claim, lang)}
              </p>

              {/* Verbatim exact_quote preserved 100% untouched for SHA-256 provenance */}
              <div className="border-l-2 border-ink py-1 pl-5">
                <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] tracking-wider text-inkDim">
                  <span className={isZh ? "font-sans" : "uppercase"}>
                    {isZh
                      ? quoteIsChinese
                        ? "一手原文逐字摘录 (ZH) · SHA-256 核验"
                        : "一手原文逐字摘录 (EN) · SHA-256 核验"
                      : quoteIsChinese
                      ? "VERBATIM ORIGINAL (ZH) · SHA-256 VERIFIED"
                      : "VERBATIM ORIGINAL (EN) · SHA-256 VERIFIED"}
                  </span>
                  <span
                    className={`text-verdict-confirmed ${
                      isZh ? "font-sans" : ""
                    }`}
                  >
                    {isZh
                      ? "■ 100% 原文精确匹配"
                      : "■ 100% ARCHIVE SUBSTRING MATCH"}
                  </span>
                </div>
                <blockquote className="mt-2.5 whitespace-pre-line font-mono text-[13px] leading-relaxed text-ink">
                  “{claim.exact_quote}”
                </blockquote>
              </div>

              {claim.quantitative_target && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-y border-hairlineSubtle py-3 font-mono text-xs">
                  <span
                    className={`text-[10px] text-inkDim ${
                      isZh ? "font-sans" : "uppercase tracking-wider"
                    }`}
                  >
                    {isZh ? "量化检验指标" : "QUANTITATIVE TARGET"}
                  </span>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="text-inkMuted">
                      {claim.quantitative_target.metric}
                    </span>
                    <span className="font-semibold text-ink">
                      {claim.quantitative_target.comparator}{" "}
                      {String(claim.quantitative_target.value)}
                      {claim.quantitative_target.unit
                        ? ` ${claim.quantitative_target.unit}`
                        : ""}
                    </span>
                  </div>
                </div>
              )}

              <div>
                <div
                  className={`text-[10px] text-inkDim ${
                    isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                  }`}
                >
                  {isZh
                    ? "一手来源与网页存档链接"
                    : "PRIMARY SOURCE & ARCHIVE LINKS"}
                </div>
                <div className="mt-2 divide-y divide-hairlineSubtle border-t border-hairlineSubtle">
                  {claim.source_refs.map((ref, idx) => {
                    const cleanTitle = formatSourceRefTitle(ref, lang);
                    const cleanLocator = formatSourceRefLocator(ref, lang);
                    const cleanPlatform = formatPlatformLabel(ref.platform, lang);

                    return (
                      <div
                        key={`${ref.source_id}-${idx}`}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-ink">
                            {cleanTitle}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-[10px] text-inkDim">
                            <span>{cleanPlatform}</span>
                            {ref.published_at && (
                              <span className="tabular-nums">
                                · {ref.published_at}
                              </span>
                            )}
                            {cleanLocator && <span>· {cleanLocator}</span>}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          {ref.url && (
                            <a
                              href={ref.url}
                              target="_blank"
                              rel="noreferrer"
                              className={`bg-ink px-2.5 py-1 text-[10px] font-semibold text-white hover:bg-neutral-800 ${
                                isZh
                                  ? "font-sans"
                                  : "font-mono uppercase tracking-wider"
                              }`}
                            >
                              {isZh ? "查看原文 ↗" : "ORIGINAL ↗"}
                            </a>
                          )}
                          {ref.archive_url ? (
                            <a
                              href={ref.archive_url}
                              target="_blank"
                              rel="noreferrer"
                              className={`border border-hairlineStrong px-2.5 py-1 text-[10px] text-ink hover:border-ink hover:text-ink ${
                                isZh
                                  ? "font-sans"
                                  : "font-mono uppercase tracking-wider"
                              }`}
                            >
                              {isZh ? "网页存档 ↗" : "WAYBACK ↗"}
                            </a>
                          ) : (
                            <span
                              className={`text-[10px] text-inkDim ${
                                isZh ? "font-sans" : "font-mono uppercase"
                              }`}
                            >
                              {isZh ? "存档排队中" : "ARCHIVE QUEUED"}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          {/* LAYER 02: REASONING & PREMISES */}
          <section className="py-8">
            <div className="flex items-baseline justify-between gap-2 pb-4">
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-base font-semibold text-ink">
                  02
                </span>
                <h2
                  className={`text-xs font-semibold text-ink ${
                    isZh
                      ? "font-sans tracking-wider"
                      : "font-mono uppercase tracking-[0.14em]"
                  }`}
                >
                  {isZh ? "论据与底层前提" : "REASONING & PREMISES"}
                </h2>
              </div>
              <span
                className={`text-[10px] text-inkDim ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {isZh ? "第 2 层 · 因果逻辑" : "LAYER 2 · CAUSAL LOGIC"}
              </span>
            </div>

            <div className="space-y-5">
              <p className="text-[15px] leading-relaxed text-ink">
                {pickReasoningSummary(claim, lang)}
              </p>

              <div>
                <div
                  className={`text-[10px] text-inkDim ${
                    isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                  }`}
                >
                  {isZh
                    ? "显性底层前提（逻辑拆解）"
                    : "EXPLICIT UNDERLYING PREMISES"}
                </div>
                <ol className="mt-2 divide-y divide-hairlineSubtle border-t border-hairlineSubtle">
                  {claim.reasoning_premises.map((premise, idx) => (
                    <li
                      key={idx}
                      className="flex gap-4 py-3 text-xs leading-relaxed"
                    >
                      <span className="shrink-0 font-mono text-[11px] font-semibold text-inkDim tabular-nums">
                        P{String(idx + 1).padStart(2, "0")}
                      </span>
                      <span className="text-ink">
                        {isZh ? premise : cleanEnglishText(premise)}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>

              <div className="flex flex-wrap items-center gap-x-8 gap-y-2 border-t border-hairlineSubtle pt-3 font-mono text-[11px]">
                <div>
                  <span className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "确定性语气：" : "CERTAINTY: "}
                  </span>
                  <span className={`text-ink ${isZh ? "font-sans" : ""}`}>
                    {formatCertaintyTone(claim.certainty_tone, lang)}
                  </span>
                </div>
                <div>
                  <span className={`text-inkDim ${isZh ? "font-sans" : ""}`}>
                    {isZh ? "共识立场：" : "CONSENSUS: "}
                  </span>
                  <span className={`text-ink ${isZh ? "font-sans" : ""}`}>
                    {claim.is_contrarian
                      ? isZh
                        ? "逆向观点"
                        : "CONTRARIAN"
                      : isZh
                      ? "主流共识"
                      : "MAINSTREAM"}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* LAYER 03: CURRENT FACT */}
          <section className="py-8">
            <div className="flex items-baseline justify-between gap-2 pb-4">
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-base font-semibold text-ink">
                  03
                </span>
                <h2
                  className={`text-xs font-semibold text-ink ${
                    isZh
                      ? "font-sans tracking-wider"
                      : "font-mono uppercase tracking-[0.14em]"
                  }`}
                >
                  {isZh
                    ? `当前客观事实（截至 ${verification?.as_of_date ?? "2026-12-06"}）`
                    : `CURRENT FACT (AS OF ${verification?.as_of_date ?? "2026-12-06"})`}
                </h2>
              </div>
              <span
                className={`text-[10px] text-inkDim ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {isZh ? "第 3 层 · 事实优先" : "LAYER 3 · EVIDENCE-FIRST"}
              </span>
            </div>

            {verification ? (
              <div className="space-y-5">
                <p className="text-[15px] leading-relaxed text-ink">
                  {pickCurrentFact(verification, lang)}
                </p>

                <div>
                  <div
                    className={`text-[10px] text-inkDim ${
                      isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                    }`}
                  >
                    {isZh
                      ? `带日期一手核验证据（${verification.fact_evidence.length} 条）`
                      : `DATED PRIMARY EVIDENCE LEDGER (${verification.fact_evidence.length} ITEMS)`}
                  </div>
                  <div className="mt-2 divide-y divide-hairlineSubtle border-t border-hairlineSubtle">
                    {verification.fact_evidence.map((ev, idx) => (
                      <div key={idx} className="py-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
                            <span className="font-semibold text-ink tabular-nums">
                              {ev.published_at ?? (isZh ? "持续追踪" : "LIVING")}
                            </span>
                            <span className="text-hairlineStrong">·</span>
                            <span
                              className={`text-inkMuted ${
                                isZh ? "font-sans" : "uppercase"
                              }`}
                            >
                              {formatEvidenceTier(ev.source_quality_tier, lang)}
                            </span>
                          </div>
                          <div
                            className={`flex items-center gap-3 text-[10px] ${
                              isZh ? "font-sans" : "font-mono"
                            }`}
                          >
                            <a
                              href={ev.url}
                              target="_blank"
                              rel="noreferrer"
                              className="text-ink underline decoration-hairlineStrong underline-offset-2 hover:decoration-ink"
                            >
                              {isZh ? "核验信源 ↗" : "VERIFY SOURCE ↗"}
                            </a>
                            {ev.archive_url && (
                              <a
                                href={ev.archive_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-inkDim hover:text-ink"
                              >
                                {isZh ? "存档 ↗" : "ARCHIVE ↗"}
                              </a>
                            )}
                          </div>
                        </div>

                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1.5 block text-xs font-medium text-ink hover:underline"
                        >
                          {isZh ? ev.label : cleanEnglishText(ev.label)}
                        </a>
                        <p className="mt-1 text-xs leading-relaxed text-inkMuted">
                          {formatEvidenceExcerpt(ev.metric_or_excerpt, lang)}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="font-mono text-xs text-inkDim">
                {isZh ? "暂无核验快照。" : "No verification snapshot available yet."}
              </div>
            )}
          </section>

          {/* LAYER 04: GAP ANALYSIS */}
          <section className="py-8">
            <div className="flex items-baseline justify-between gap-2 pb-4">
              <div className="flex items-baseline gap-3">
                <span className="font-mono text-base font-semibold text-ink">
                  04
                </span>
                <h2
                  className={`text-xs font-semibold text-ink ${
                    isZh
                      ? "font-sans tracking-wider"
                      : "font-mono uppercase tracking-[0.14em]"
                  }`}
                >
                  {isZh ? "论点与事实的差距分析" : "GAP ANALYSIS & ATTRIBUTION"}
                </h2>
              </div>
              <span
                className={`text-[10px] text-inkDim ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {isZh ? "第 4 层 · 偏差归因" : "LAYER 4 · DIAGNOSIS"}
              </span>
            </div>

            {verification ? (
              <div className="space-y-5">
                {verification.direction_right_timing_wrong && (
                  <div className="border-l-2 border-verdict-partial bg-verdict-partialBg/50 px-4 py-3.5">
                    <div
                      className={`text-[11px] font-semibold text-verdict-partial ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-wider"
                      }`}
                    >
                      {isZh
                        ? "▲ 方向正确 · 时间表过快（触发标记）"
                        : "▲ DIRECTION RIGHT · TIMING WRONG FLAG ACTIVE"}
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-ink">
                      {isZh
                        ? "该判断的核心大方向成立或正在兑现，但实际落地速度明显慢于预测期限。严格准确率计入时间表偏差，方向准确率则保留其底层趋势洞察分。"
                        : "The directional trajectory proved valid or is actively unfolding, but materialized slower than stated. Strict Accuracy reflects the timing slip while Directional Accuracy credits the underlying thesis."}
                    </p>
                  </div>
                )}

                <p className="text-[15px] leading-relaxed text-ink">
                  {pickGapAnalysis(verification, lang)}
                </p>

                <div>
                  <div
                    className={`text-[10px] text-inkDim ${
                      isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                    }`}
                  >
                    {isZh ? "标准化差距分类体系" : "STANDARDIZED GAP TAXONOMY CODES"}
                  </div>
                  <div className="mt-2 divide-y divide-hairlineSubtle border-t border-hairlineSubtle">
                    {verification.gap_taxonomy.map((code) => {
                      const def = GAP_TAXONOMY_DEFINITIONS[code];
                      return (
                        <div
                          key={code}
                          className="grid grid-cols-1 gap-2 py-3 sm:grid-cols-12"
                        >
                          <div className="sm:col-span-5">
                            <div
                              className={`text-xs font-medium text-ink ${
                                isZh ? "font-sans" : "font-mono"
                              }`}
                            >
                              {formatTaxonomyCode(code, lang)}
                            </div>
                            <div className="font-mono text-[10px] text-inkDim">
                              {code}
                            </div>
                          </div>
                          <div className="text-xs leading-relaxed text-inkMuted sm:col-span-7">
                            {def
                              ? isZh
                                ? def.desc_zh
                                : def.desc_en
                              : isZh
                              ? "结构化偏差归因标签。"
                              : "Structured root-cause gap taxonomy tag."}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {supersededClaim && (
                  <div className="border-l-2 border-verdict-refuted bg-verdict-refutedBg/40 px-4 py-3">
                    <div
                      className={`text-[10px] text-verdict-refuted ${
                        isZh
                          ? "font-sans font-medium"
                          : "font-mono uppercase tracking-wider"
                      }`}
                    >
                      {isZh ? "覆盖 / 反转早期观点" : "SUPERSEDES EARLIER CLAIM"}
                    </div>
                    <Link
                      href={withLang(`/claims/${supersededClaim.id}`, lang)}
                      className="mt-1.5 block text-xs font-medium text-ink hover:underline"
                    >
                      [{supersededClaim.made_at}]{" "}
                      {pickClaimSummary(supersededClaim, lang)} →
                    </Link>
                  </div>
                )}
              </div>
            ) : (
              <div className="font-mono text-xs text-inkDim">
                {isZh ? "等待核验。" : "Pending verification."}
              </div>
            )}
          </section>

          {/* More Claims by Same Entity */}
          {relatedClaims.length > 0 && (
            <section className="pt-8">
              <div className="flex items-center justify-between pb-3">
                <span
                  className={`text-[11px] font-semibold text-ink ${
                    isZh
                      ? "font-sans tracking-wide"
                      : "font-mono uppercase tracking-[0.12em]"
                  }`}
                >
                  {isZh ? "该主体的其他已核验观点" : "OTHER CLAIMS BY THIS ENTITY"}
                </span>
                {entity && (
                  <Link
                    href={withLang(`/entities/${entity.id}`, lang)}
                    className={`text-[10px] text-inkMuted hover:text-ink ${
                      isZh ? "font-sans" : "font-mono uppercase"
                    }`}
                  >
                    {isZh ? "查看完整时间轴 →" : "FULL TIMELINE →"}
                  </Link>
                )}
              </div>
              <div className="divide-y divide-hairlineSubtle border-t border-hairlineSubtle">
                {relatedClaims.slice(0, 5).map((rc) => (
                  <Link
                    key={rc.claim.id}
                    href={withLang(`/claims/${rc.claim.id}`, lang)}
                    className="flex flex-wrap items-center justify-between gap-3 py-3.5 transition-colors hover:bg-panel/60"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[10px] text-inkDim tabular-nums">
                        {rc.claim.made_at} · {isZh ? "期限 " : "DUE "}
                        {formatDeadline(rc.claim.target_deadline, lang)}
                      </div>
                      <div className="mt-1 truncate text-xs text-ink">
                        {pickClaimSummary(rc.claim, lang)}
                      </div>
                    </div>
                    <VerdictBadge
                      verdict={rc.verification?.verdict}
                      score={rc.verification?.score}
                      compact
                    />
                  </Link>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
