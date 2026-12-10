"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { withBasePath } from "@/lib/basePath";
import { formatEntityDisplayName } from "@/lib/format";
import { VERDICT_META, formatRegion } from "@/lib/i18n";
import type {
  CalibrationV2Report,
  CalibrationV3Report,
  CalibrationV31Report,
  CalibrationV4R7Report,
  CoverageLedger,
  DatasetMetadata,
  Entity,
  RecallBenchmarkReport,
  Region,
} from "@/lib/types";

interface MethodologyViewProps {
  metadata: DatasetMetadata;
  ledger: CoverageLedger;
  calibrationV2: CalibrationV2Report;
  calibrationV3: CalibrationV3Report;
  calibrationV31: CalibrationV31Report;
  calibrationV4R7: CalibrationV4R7Report;
  recallBenchmark: RecallBenchmarkReport;
  entities: Entity[];
}

function formatAcquisitionMode(mode: string, isZh: boolean): string {
  const lower = (mode || "").toLowerCase();
  if (lower.includes("rss")) return isZh ? "RSS 订阅" : "RSS";
  if (lower.includes("github")) return "GitHub";
  if (lower.includes("wayback")) return isZh ? "Wayback 存档" : "Wayback";
  if (lower.includes("browser")) return isZh ? "浏览器采集" : "Browser";
  if (lower.includes("sitemap")) return isZh ? "Sitemap 索引" : "Sitemap";
  if (lower.includes("http") || lower.includes("scrape"))
    return isZh ? "HTTP 抓取" : "HTTP";
  return mode || "HTTP";
}

function formatLabStatus(status: string, verifiedClaims: number, isZh: boolean): {
  label: string;
  tone: "ok" | "warn" | "dim";
} {
  const s = (status || "").toLowerCase();
  if (s.includes("browser") || s.includes("wayback") || s.includes("waf")) {
    return {
      label: isZh
        ? verifiedClaims > 0
          ? "存档核验"
          : "需 Wayback/浏览器"
        : verifiedClaims > 0
        ? "WAYBACK / VERIFIED"
        : "WAYBACK / BROWSER",
      tone: verifiedClaims > 0 ? "ok" : "warn",
    };
  }
  if (s === "ok" || s === "crawled" || s === "verified" || verifiedClaims > 0) {
    return {
      label: isZh ? "已覆盖" : "COVERED",
      tone: "ok",
    };
  }
  return {
    label: isZh ? "待采集" : "QUEUED",
    tone: "dim",
  };
}

export function MethodologyView({
  metadata,
  ledger,
  calibrationV2,
  calibrationV3,
  calibrationV31,
  calibrationV4R7,
  recallBenchmark,
  entities,
}: MethodologyViewProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [regionFilter, setRegionFilter] = useState<"ALL" | Region>("ALL");
  const [auditType, setAuditType] = useState<
    "missing_prediction" | "counter_evidence" | "stance_reversal"
  >("missing_prediction");
  const [auditSpeaker, setAuditSpeaker] = useState("");
  const [auditDate, setAuditDate] = useState("2025-06-01");
  const [auditUrl, setAuditUrl] = useState("");
  const [auditQuote, setAuditQuote] = useState("");
  const [auditNotes, setAuditNotes] = useState("");
  const [copiedJson, setCopiedJson] = useState(false);
  const [copiedPr, setCopiedPr] = useState(false);

  const entityMap = useMemo(
    () => new Map(entities.map((e) => [e.id, e])),
    [entities]
  );

  const filteredLabs = useMemo(() => {
    return [...ledger.official_labs_matrix]
      .filter((row) => regionFilter === "ALL" || row.region === regionFilter)
      .sort((a, b) => {
        if (b.verified_claims !== a.verified_claims) {
          return b.verified_claims - a.verified_claims;
        }
        if (b.docs_archived !== a.docs_archived) {
          return b.docs_archived - a.docs_archived;
        }
        return a.name_en.localeCompare(b.name_en);
      });
  }, [ledger.official_labs_matrix, regionFilter]);

  const years = useMemo(() => {
    const keys = ["2022", "2023", "2024", "2025", "2026"];
    const entries = keys.map((y) => ({
      year: y,
      count: ledger.year_distribution[y] ?? 0,
    }));
    const maxCount = Math.max(...entries.map((e) => e.count), 1);
    return entries.map((e) => ({
      ...e,
      pct: Math.round((e.count / maxCount) * 100),
      share:
        ledger.total_claims > 0
          ? Math.round((e.count / ledger.total_claims) * 100)
          : 0,
    }));
  }, [ledger.year_distribution, ledger.total_claims]);

  const totalTypes = Math.max(
    1,
    ledger.claim_type_split.prediction +
      ledger.claim_type_split.promise +
      ledger.claim_type_split.thesis
  );

  const totalVerdicts = Math.max(
    1,
    ledger.verdict_split.confirmed +
      ledger.verdict_split.partially_confirmed +
      ledger.verdict_split.refuted +
      ledger.verdict_split.contested +
      ledger.verdict_split.pending
  );

  const labsPct =
    ledger.total_official_labs > 0
      ? Math.round(
          (ledger.covered_official_labs / ledger.total_official_labs) * 100
        )
      : 0;
  const tier1Pct =
    ledger.tier1_persons_total > 0
      ? Math.round(
          (ledger.tier1_persons_covered / ledger.tier1_persons_total) * 100
        )
      : 0;

  const structuredPayload = useMemo(
    () =>
      JSON.stringify(
        {
          submission_type: auditType,
          entity_or_lab: auditSpeaker.trim() || "<entity_id or name>",
          made_at: auditDate.trim() || "YYYY-MM-DD",
          primary_source_url: auditUrl.trim() || "https://...",
          verbatim_exact_quote:
            auditQuote.trim() ||
            "<exact substring copied from primary transcript/blog>",
          counter_evidence_or_notes: auditNotes.trim() || null,
          audit_protocol: "ai-claims-radar/v1.2-two-zone-firewall",
        },
        null,
        2
      ),
    [auditType, auditSpeaker, auditDate, auditUrl, auditQuote, auditNotes]
  );

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(structuredPayload);
    } catch {
      // ignore
    }
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 2400);
  };

  const handleCopyPrTemplate = async () => {
    const md = isZh
      ? `### AI Claims Radar 外部审计提交\n- **提交类型**: \`${auditType}\`\n- **人物 / 实验室**: ${auditSpeaker.trim() || "<待填写>"}\n- **发表日期**: ${auditDate.trim() || "YYYY-MM-DD"}\n- **一手原文链接**: ${auditUrl.trim() || "https://..."}\n- **逐字摘录（SHA-256 核验用）**:\n  > ${auditQuote.trim() || "<粘贴未修改的原文短摘录>"}\n- **补充事实或反证说明**: ${auditNotes.trim() || "<带日期的公开证据链接与指标>"}\n\n\`\`\`json\n${structuredPayload}\n\`\`\``
      : `### AI Claims Radar Open Audit Submission\n- **Type**: \`${auditType}\`\n- **Entity / Lab**: ${auditSpeaker.trim() || "<entity_id or name>"}\n- **Date**: ${auditDate.trim() || "YYYY-MM-DD"}\n- **Primary Source URL**: ${auditUrl.trim() || "https://..."}\n- **Verbatim Excerpt (for SHA-256 gate)**:\n  > ${auditQuote.trim() || "<paste exact primary substring>"}\n- **Evidence / Notes**: ${auditNotes.trim() || "<dated external evidence URL & metric>"}\n\n\`\`\`json\n${structuredPayload}\n\`\`\``;
    try {
      await navigator.clipboard.writeText(md);
    } catch {
      // ignore
    }
    setCopiedPr(true);
    setTimeout(() => setCopiedPr(false), 2400);
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-7 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="border-b border-hairline pb-6">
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
                ? `04 / 全量覆盖账本与反选择偏见协议 · 基准日 ${ledger.as_of_date}`
                : `04 / COVERAGE LEDGER & ANTI-BIAS PROTOCOL · AS OF ${ledger.as_of_date}`}
            </div>
            <h1 className="mt-2 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {isZh
                ? "方法论与全量覆盖账本"
                : "Methodology & Exhaustive Coverage Ledger"}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-inkMuted">
              {isZh
                ? `不靠事后挑拣“打脸语录”，而是通过对 ${metadata.total_official_labs} 家官方实验室与 ${metadata.total_persons} 位中美 AI 领袖进行预注册信源普查、SHA-256 逐字锚定与带日期事实核验，让每一次命中与失准都经得起外部复查。`
                : `Built against hindsight cherry-picking: pre-registered source censuses across ${metadata.total_official_labs} official AI labs and ${metadata.total_persons} US & China leaders, mandatory SHA-256 verbatim verification, and dated evidence audits open to external challenge.`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={withBasePath("/api/coverage_ledger.json")}
              target="_blank"
              rel="noreferrer"
              className="border border-hairlineStrong bg-canvas px-3 py-1.5 font-mono text-[11px] text-ink transition-colors hover:border-ink hover:text-ink"
            >
              /api/coverage_ledger.json ↗
            </a>
            <Link
              href={withLang("/", lang)}
              className={`rounded-[9px] border border-[#DCD7CD] bg-white px-3.5 py-1.5 font-sans text-[11.5px] font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
                isZh
                  ? "font-sans tracking-wide"
                  : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "← 返回四象限图表" : "← Back to Quadrant"}
            </Link>
          </div>
        </div>
      </header>

      {/* PRECISION + RECALL DUAL-CERTIFICATION LEDGER */}
      {(recallBenchmark.available ||
        calibrationV3.available ||
        calibrationV2.available) && (
        <section
          aria-label={
            isZh
              ? "精准度与召回率双维度科学认证账本"
              : "Precision + Recall Dual-Certification Quality Ledger"
          }
          className="mt-6 border border-hairlineStrong bg-panel"
        >
          {/* Top Certification Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline px-5 py-3.5">
            <div className="flex flex-wrap items-center gap-2.5 font-mono text-[10.5px]">
              <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-2 py-0.5 font-semibold text-verdict-confirmed">
                {isZh
                  ? "PRECISION + RECALL · 双维度科学认证"
                  : "PRECISION + RECALL · DUAL-CERTIFIED"}
              </span>
              <span className="text-ink tabular-nums">
                {isZh
                  ? `${ledger.total_claims} 条核验观点 · ${recallBenchmark.tier1_coverage.qualified_tier1_persons}/${recallBenchmark.tier1_coverage.total_tier1_persons} Tier-1 领袖 100% 达标 (≥5)`
                  : `${ledger.total_claims} VERIFIED CLAIMS · ${recallBenchmark.tier1_coverage.qualified_tier1_persons}/${recallBenchmark.tier1_coverage.total_tier1_persons} TIER-1 QUALIFIED (≥5)`}
              </span>
              <span className="text-inkDim tabular-nums">
                {calibrationV4R7.available
                  ? isZh
                    ? `· 清洗演化 ${calibrationV2.summary.before_claims} → ${calibrationV2.summary.after_claims} → ${calibrationV3.summary.after_claims} → ${calibrationV4R7.summary.before_corpus_claims} → R7 -${calibrationV4R7.summary.total_purged} / +${calibrationV4R7.summary.wave9_new_claims_added} → ${ledger.total_claims}`
                    : `· CORPUS ${calibrationV2.summary.before_claims} → ${calibrationV2.summary.after_claims} → ${calibrationV3.summary.after_claims} → ${calibrationV4R7.summary.before_corpus_claims} → R7 -${calibrationV4R7.summary.total_purged} / +${calibrationV4R7.summary.wave9_new_claims_added} → ${ledger.total_claims}`
                  : isZh
                  ? `· 清洗演化 ${calibrationV2.summary.before_claims} → ${calibrationV2.summary.after_claims} → ${calibrationV3.summary.after_claims} → 补全 ${ledger.total_claims}`
                  : `· CORPUS ${calibrationV2.summary.before_claims} → ${calibrationV2.summary.after_claims} → ${calibrationV3.summary.after_claims} → ${ledger.total_claims}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={withLang("/audit?tab=recall", lang)}
                className={`rounded-[9px] border border-[#DCD7CD] bg-white px-3.5 py-1.5 font-sans text-[11.5px] font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-wider"
                }`}
              >
                {isZh
                  ? `召回率核查工作台 (${recallBenchmark.iconic_recall.total_items}+${recallBenchmark.document_extraction_recall.total_documents}) →`
                  : `Open Recall Audit (${recallBenchmark.iconic_recall.total_items}+${recallBenchmark.document_extraction_recall.total_documents}) →`}
              </Link>
              <Link
                href={withLang("/audit?tab=diff3", lang)}
                className={`border border-hairlineStrong bg-canvas px-3 py-1.5 text-[10.5px] text-ink transition-colors hover:border-ink hover:text-ink ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {isZh
                  ? `v4 R7 / v3 校准对照 (${
                      (calibrationV4R7.available
                        ? calibrationV4R7.summary.total_purged +
                          calibrationV4R7.summary.adversarial_misses_added
                        : 0) +
                      calibrationV31.summary.total_fixes +
                      calibrationV3.summary.total_recalibrated +
                      calibrationV3.summary.total_purged
                    }) →`
                  : `v4 R7 / v3 Diff (${
                      (calibrationV4R7.available
                        ? calibrationV4R7.summary.total_purged +
                          calibrationV4R7.summary.adversarial_misses_added
                        : 0) +
                      calibrationV31.summary.total_fixes +
                      calibrationV3.summary.total_recalibrated +
                      calibrationV3.summary.total_purged
                    }) →`}
              </Link>
              <a
                href={withBasePath("/api/recall_benchmark.json")}
                target="_blank"
                rel="noreferrer"
                className="border border-hairline bg-canvas px-2.5 py-1.5 font-mono text-[10px] text-inkMuted hover:border-ink hover:text-ink"
              >
                /api/recall_benchmark.json ↗
              </a>
            </div>
          </div>

          {/* 2-Column Dual-Certification Split (Precision Left | Recall Right) */}
          <div className="grid grid-cols-1 divide-y divide-hairline lg:grid-cols-2 lg:divide-x lg:divide-y-0">
            {/* LEFT COLUMN: PRECISION AUDIT */}
            <div className="px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
                <span className="font-semibold text-ink">
                  {isZh
                    ? "A / 精准度审计 · PRECISION AUDIT (110 条零重叠人工盲测)"
                    : "A / PRECISION AUDIT · 110 ZERO-OVERLAP BLIND CLAIMS"}
                </span>
                <span className="text-verdict-confirmed tabular-nums">
                  {isZh ? "水贴率 38% → 3.3%" : "FLUFF 38% → 3.3%"}
                </span>
              </div>

              <div className="mt-2.5 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <span className="font-mono text-2xl font-semibold tracking-tight text-ink tabular-nums">
                  46% → 63% →{" "}
                  <span className="text-verdict-confirmed">83%</span>
                </span>
                <span className="font-mono text-[11px] text-inkDim tabular-nums">
                  {isZh
                    ? `+ ${calibrationV31.summary.total_fixes}/${calibrationV31.summary.total_fixes} v3.1 定点闭环`
                    : `+ ${calibrationV31.summary.total_fixes}/${calibrationV31.summary.total_fixes} v3.1 FIXES CLOSED`}
                </span>
              </div>

              {/* 3-Round Precision Trajectory Bars */}
              <div className="mt-3 space-y-1.5">
                {recallBenchmark.precision_history.rounds.map((r) => (
                  <div
                    key={r.round}
                    className="grid grid-cols-[155px_1fr_82px] items-center gap-2.5 text-[11px]"
                  >
                    <span
                      className={`truncate text-inkMuted ${
                        isZh ? "font-sans" : "font-mono text-[10.5px]"
                      }`}
                    >
                      {isZh ? r.label_zh : r.label_en}
                    </span>
                    <div className="h-2 w-full bg-hairlineSubtle">
                      <div
                        className={`h-full ${
                          r.accuracy_pct >= 80
                            ? "bg-verdict-confirmed"
                            : r.accuracy_pct >= 60
                            ? "bg-verdict-partial"
                            : "bg-inkDim"
                        }`}
                        style={{ width: `${Math.min(100, r.accuracy_pct)}%` }}
                      />
                    </div>
                    <span className="text-right font-mono text-[10.5px] text-ink tabular-nums">
                      {r.accuracy_pct.toFixed(0)}%{" "}
                      <span className="text-inkDim">
                        ({r.agreed_claims}/{r.audited_claims})
                      </span>
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5 font-mono text-[10px] tabular-nums">
                <span className="border border-hairline bg-canvas px-2 py-0.5 text-inkMuted">
                  {isZh
                    ? `v2 R1–R5 清洗 ×${calibrationV2.summary.total_purged}`
                    : `v2 R1–R5 PURGED ×${calibrationV2.summary.total_purged}`}
                </span>
                <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-2 py-0.5 text-verdict-confirmed">
                  {isZh
                    ? `v3 R6 反骑墙 ${calibrationV3.summary.total_recalibrated} 条 (0.5: 37.5%→${(
                        calibrationV3.summary.pc_share_total_pct ?? 18.0
                      ).toFixed(1)}%)`
                    : `v3 R6 ANTI-0.5 ×${calibrationV3.summary.total_recalibrated} (37.5%→${(
                        calibrationV3.summary.pc_share_total_pct ?? 18.0
                      ).toFixed(1)}%)`}
                </span>
                <span className="border border-hairlineStrong bg-canvas px-2 py-0.5 text-ink">
                  {isZh
                    ? `v3.1 定点修复 ${calibrationV31.summary.total_fixes}/5`
                    : `v3.1 FIXES ${calibrationV31.summary.total_fixes}/5`}
                </span>
                {calibrationV4R7.available && (
                  <span className="border border-verdict-refutedBorder bg-verdict-refutedBg px-2 py-0.5 text-verdict-refuted">
                    {isZh
                      ? `v4 R7 去常识 -${calibrationV4R7.summary.total_purged} (R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} · R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64}) · 反向 +${calibrationV4R7.summary.adversarial_misses_added}`
                      : `v4 R7 PURGE -${calibrationV4R7.summary.total_purged} (R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} · R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64}) · ADV +${calibrationV4R7.summary.adversarial_misses_added}`}
                  </span>
                )}
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-3 font-mono text-[10px] text-inkDim">
                {calibrationV4R7.available && (
                  <a
                    href={withBasePath("/api/calibration_v4_r7.json")}
                    target="_blank"
                    rel="noreferrer"
                    className="text-ink hover:text-ink"
                  >
                    /api/calibration_v4_r7.json ↗
                  </a>
                )}
                <a
                  href={withBasePath("/api/calibration_v3_1.json")}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-ink"
                >
                  /api/calibration_v3_1.json ↗
                </a>
                <a
                  href={withBasePath("/api/calibration_v3.json")}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-ink"
                >
                  /api/calibration_v3.json ↗
                </a>
                <a
                  href={withBasePath("/api/calibration_v2.json")}
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-ink"
                >
                  /api/calibration_v2.json ↗
                </a>
              </div>
            </div>

            {/* RIGHT COLUMN: RECALL AUDIT */}
            <div className="px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px]">
                <span className="font-semibold text-ink">
                  {isZh
                    ? "B / 召回率审计 · RECALL AUDIT (外部 Wiki + 原文穷举)"
                    : "B / RECALL AUDIT · EXTERNAL WIKI + TRANSCRIPT AUDIT"}
                </span>
                <Link
                  href={withLang("/audit?tab=recall", lang)}
                  className="text-verdict-confirmed hover:underline"
                >
                  {isZh ? "逐条核查 108+10 →" : "Audit 108+10 Items →"}
                </Link>
              </div>

              {/* 3 Inline Recall Metrics */}
              <div className="mt-3 grid grid-cols-3 divide-x divide-hairline border border-hairline bg-canvas">
                <div className="px-3 py-2.5">
                  <div className="font-mono text-[9.5px] uppercase tracking-wider text-inkDim">
                    {isZh ? "Tier-1 达标" : "TIER-1 ≥5"}
                  </div>
                  <div className="mt-1 font-mono text-xl font-semibold text-verdict-confirmed tabular-nums">
                    {recallBenchmark.tier1_coverage.qualified_tier1_persons}/
                    {recallBenchmark.tier1_coverage.total_tier1_persons}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-inkMuted tabular-nums">
                    {recallBenchmark.tier1_coverage.tier1_qualified_pct.toFixed(0)}%{" "}
                    {isZh ? "全员上榜" : "QUALIFIED"}
                  </div>
                </div>

                <div className="px-3 py-2.5">
                  <div className="font-mono text-[9.5px] uppercase tracking-wider text-inkDim">
                    {isZh ? "外部代表作召回" : "ICONIC RECALL"}
                  </div>
                  <div
                    className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                      recallBenchmark.iconic_recall.recall_pct >= 100
                        ? "text-verdict-confirmed"
                        : "text-ink"
                    }`}
                  >
                    {recallBenchmark.iconic_recall.recall_pct.toFixed(1)}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-inkMuted tabular-nums">
                    {recallBenchmark.iconic_recall.captured}/
                    {recallBenchmark.iconic_recall.policy_eligible} · US{" "}
                    {recallBenchmark.iconic_recall.us_global_recall_pct.toFixed(0)}%
                    / CN{" "}
                    {recallBenchmark.iconic_recall.cn_recall_pct.toFixed(0)}%
                  </div>
                </div>

                <div className="px-3 py-2.5">
                  <div className="font-mono text-[9.5px] uppercase tracking-wider text-inkDim">
                    {isZh ? "10 篇原文抽取" : "10-DOC EXTRACT"}
                  </div>
                  <div
                    className={`mt-1 font-mono text-xl font-semibold tabular-nums ${
                      recallBenchmark.document_extraction_recall.recall_pct >= 100
                        ? "text-verdict-confirmed"
                        : "text-verdict-partial"
                    }`}
                  >
                    {recallBenchmark.document_extraction_recall.recall_pct.toFixed(1)}%
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-inkMuted tabular-nums">
                    {recallBenchmark.document_extraction_recall.captured}/
                    {recallBenchmark.document_extraction_recall.total_gold_eligible}{" "}
                    ·{" "}
                    {isZh
                      ? `噪音拦截 ${recallBenchmark.document_extraction_recall.noise_rejected_clean}/${recallBenchmark.document_extraction_recall.noise_excluded_r1_r2}`
                      : `NOISE ${recallBenchmark.document_extraction_recall.noise_rejected_clean}/${recallBenchmark.document_extraction_recall.noise_excluded_r1_r2}`}
                  </div>
                </div>
              </div>

              <p className="mt-2.5 text-[11.5px] leading-relaxed text-inkMuted">
                {isZh ? (
                  <>
                    对照外部中立预测维基（timelines.issarice.com、howcloseisagi.com、aiimpacts.org、Wikipedia、晚点、暗涌）独立汇编{" "}
                    <strong className="font-mono text-ink">
                      {recallBenchmark.iconic_recall.total_items}
                    </strong>{" "}
                    条代表性预言，实名映射捕获{" "}
                    <strong className="font-mono text-verdict-confirmed">
                      {recallBenchmark.iconic_recall.captured}/
                      {recallBenchmark.iconic_recall.policy_eligible} (
                      {recallBenchmark.iconic_recall.recall_pct.toFixed(1)}%)
                    </strong>
                    ，政策排除对照{" "}
                    <strong className="font-mono text-ink">
                      {recallBenchmark.iconic_recall.policy_excluded_clean}/
                      {recallBenchmark.iconic_recall.policy_excluded_controls}
                    </strong>{" "}
                    零误入，
                    {recallBenchmark.iconic_recall.missed_gap === 0 &&
                    recallBenchmark.document_extraction_recall.missed_extraction === 0 ? (
                      <>
                        已实现外部代表作{" "}
                        <strong className="font-mono text-verdict-confirmed">
                          0
                        </strong>{" "}
                        漏收与 10 篇归档全文{" "}
                        <strong className="font-mono text-verdict-confirmed">
                          0
                        </strong>{" "}
                        漏抽（双{" "}
                        <strong className="font-mono text-verdict-confirmed">
                          100.0%
                        </strong>{" "}
                        召回，R1/R2 噪音拦截{" "}
                        <strong className="font-mono text-ink">
                          {recallBenchmark.document_extraction_recall.noise_rejected_clean}/
                          {recallBenchmark.document_extraction_recall.noise_excluded_r1_r2}
                        </strong>
                        ），供外部随时复核。
                      </>
                    ) : (
                      <>
                        {recallBenchmark.iconic_recall.missed_gap === 0 ? (
                          <>
                            已实现外部代表作{" "}
                            <strong className="font-mono text-verdict-confirmed">
                              0
                            </strong>{" "}
                            漏收，同时公开披露 10 篇长文内{" "}
                          </>
                        ) : (
                          <>
                            公开披露{" "}
                            <strong className="font-mono text-verdict-partial">
                              {recallBenchmark.iconic_recall.missed_gap}
                            </strong>{" "}
                            条待补目标及 10 篇长文内{" "}
                          </>
                        )}
                        <strong className="font-mono text-verdict-partial">
                          {recallBenchmark.document_extraction_recall.missed_extraction}
                        </strong>{" "}
                        条次级漏抽项，供外部随时复核。
                      </>
                    )}
                  </>
                ) : (
                  <>
                    Independently compiled{" "}
                    <strong className="font-mono text-ink">
                      {recallBenchmark.iconic_recall.total_items}
                    </strong>{" "}
                    iconic predictions from neutral trackers (timelines.issarice.com,
                    howcloseisagi.com, aiimpacts.org, Wikipedia, LatePost, Waves):{" "}
                    <strong className="font-mono text-verdict-confirmed">
                      {recallBenchmark.iconic_recall.captured}/
                      {recallBenchmark.iconic_recall.policy_eligible} (
                      {recallBenchmark.iconic_recall.recall_pct.toFixed(1)}%)
                    </strong>{" "}
                    captured with{" "}
                    <strong className="font-mono text-ink">
                      {recallBenchmark.iconic_recall.policy_excluded_clean}/
                      {recallBenchmark.iconic_recall.policy_excluded_controls}
                    </strong>{" "}
                    R1/R2 exclusion compliance
                    {recallBenchmark.iconic_recall.missed_gap === 0 &&
                    recallBenchmark.document_extraction_recall.missed_extraction === 0 ? (
                      <>
                        {" "}
                        and{" "}
                        <strong className="font-mono text-verdict-confirmed">
                          {recallBenchmark.document_extraction_recall.captured}/
                          {recallBenchmark.document_extraction_recall.total_gold_eligible}{" "}
                          (100.0%)
                        </strong>{" "}
                        exhaustive 10-document transcript recall (
                        <strong className="font-mono text-verdict-confirmed">
                          0
                        </strong>{" "}
                        missed gaps,{" "}
                        <strong className="font-mono text-ink">
                          {recallBenchmark.document_extraction_recall.noise_rejected_clean}/
                          {recallBenchmark.document_extraction_recall.noise_excluded_r1_r2}
                        </strong>{" "}
                        R1/R2 noise rejected).
                      </>
                    ) : (
                      <>
                        {recallBenchmark.iconic_recall.missed_gap === 0 ? (
                          <>
                            {" "}
                            (<strong className="font-mono text-verdict-confirmed">0</strong>{" "}
                            missed iconic gaps), while transparently publishing{" "}
                          </>
                        ) : (
                          <>
                            , transparently publishing{" "}
                            <strong className="font-mono text-verdict-partial">
                              {recallBenchmark.iconic_recall.missed_gap}
                            </strong>{" "}
                            honest backfill gaps and{" "}
                          </>
                        )}
                        <strong className="font-mono text-verdict-partial">
                          {recallBenchmark.document_extraction_recall.missed_extraction}
                        </strong>{" "}
                        secondary long-transcript omissions for open verification.
                      </>
                    )}
                  </>
                )}
              </p>
            </div>
          </div>

          {/* Wave 9 Rule R7 Anti-Truism Purge + Deep Research Transparency Strip */}
          {calibrationV4R7.available && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-hairline bg-canvas/80 px-5 py-2.5 text-[11px] text-inkMuted">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-mono text-[10.5px] font-semibold text-ink">
                  {isZh
                    ? "v4 RULE R7 反常识净化 + WAVE 9 深度研究:"
                    : "v4 RULE R7 ANTI-TRUISM + WAVE 9 DEEP RESEARCH:"}
                </span>
                <span className="font-mono text-[10.5px] text-verdict-refuted tabular-nums">
                  {isZh
                    ? `R7 清除 -${calibrationV4R7.summary.total_purged} 条零风险常识/非 AI (R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} · R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64})`
                    : `R7 Purged -${calibrationV4R7.summary.total_purged} zero-risk truisms/non-AI (R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} · R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64})`}
                </span>
                <span className="font-mono text-[10.5px] text-verdict-partial tabular-nums">
                  {isZh
                    ? `· ≥85% 领袖反向深挖 +${calibrationV4R7.summary.adversarial_misses_added} 条实锤失准`
                    : `· Adversarial Miss-Dig +${calibrationV4R7.summary.adversarial_misses_added} fair misses on ≥85% leaders`}
                </span>
                <span className="font-mono text-[10.5px] text-ink tabular-nums">
                  {isZh
                    ? `· 深度补全 +${calibrationV4R7.summary.wave9_new_claims_added} (X 20 + YouTube 20 + 中文播客/实验室 ${calibrationV4R7.summary.wave9_by_shard?.["datasets/wave9_cn_deep_podcasts"] ?? 40} + 2026 美区/实验室 ${calibrationV4R7.summary.wave9_by_shard?.["datasets/wave9_2026_us_deep"] ?? 55} + 反向 ${calibrationV4R7.summary.adversarial_misses_added}) → ${ledger.total_claims} 观点 · ${ledger.active_entities}/${ledger.total_entities} 活跃 · ${ledger.covered_official_labs}/${ledger.total_official_labs} 官方实验室 · ${ledger.total_raw_docs_scanned.toLocaleString("en-US")} 扫描文档`
                    : `· Deep Research +${calibrationV4R7.summary.wave9_new_claims_added} (X 20 + YT 20 + CN podcasts/labs ${calibrationV4R7.summary.wave9_by_shard?.["datasets/wave9_cn_deep_podcasts"] ?? 40} + 2026 US/labs ${calibrationV4R7.summary.wave9_by_shard?.["datasets/wave9_2026_us_deep"] ?? 55} + adv ${calibrationV4R7.summary.adversarial_misses_added}) → ${ledger.total_claims} claims · ${ledger.active_entities}/${ledger.total_entities} active · ${ledger.covered_official_labs}/${ledger.total_official_labs} official labs · ${ledger.total_raw_docs_scanned.toLocaleString("en-US")} raw docs`}
                </span>
              </div>
              <a
                href={withBasePath("/api/calibration_v4_r7.json")}
                target="_blank"
                rel="noreferrer"
                className="shrink-0 font-mono text-[10px] text-ink hover:text-ink"
              >
                /api/calibration_v4_r7.json ↗
              </a>
            </div>
          )}

          {/* 3-Tier Sample-Confidence Visual Guardrail Strip */}
          {recallBenchmark.sample_tier_counts && (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline bg-canvas/60 px-5 py-2.5 text-[11px] text-inkMuted">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10.5px] tabular-nums">
                <span className="font-semibold text-ink">
                  {isZh
                    ? "三档样本量视觉防误导协议:"
                    : "3-TIER SAMPLE-CONFIDENCE GUARDRAIL:"}
                </span>
                <span className="inline-flex items-center gap-1.5 font-sans text-ink">
                  <span
                    className="inline-block h-3.5 w-3.5 rounded-full border border-[#C9C2B6] bg-[#E6E0D5] shadow-[0_1px_2px_rgba(24,20,14,0.08)]"
                    aria-hidden="true"
                  />
                  {isZh
                    ? `核心 ≥10 (${recallBenchmark.sample_tier_counts.core_10})`
                    : `Core ≥10 (${recallBenchmark.sample_tier_counts.core_10})`}
                </span>
                <span className="inline-flex items-center gap-1.5 font-sans text-inkMuted">
                  <span
                    className="inline-block h-[11px] w-[11px] rounded-full border border-[#C9C2B6] bg-[#ECE7DE] shadow-[0_1px_1.5px_rgba(24,20,14,0.06)]"
                    aria-hidden="true"
                  />
                  {isZh
                    ? `中等 5–9 (${recallBenchmark.sample_tier_counts.mid_5_9})`
                    : `Mid 5–9 (${recallBenchmark.sample_tier_counts.mid_5_9})`}
                </span>
                <span className="inline-flex items-center gap-1.5 font-sans text-inkDim">
                  <span
                    className="inline-block h-2 w-2 rounded-full border border-[#C9C2B6] bg-[#F2EFE8] opacity-85"
                    aria-hidden="true"
                  />
                  {isZh
                    ? `早期 <5 (${recallBenchmark.sample_tier_counts.early_lt5})`
                    : `Early <5 (${recallBenchmark.sample_tier_counts.early_lt5})`}
                </span>
              </div>
              <span className="text-[10.5px] text-inkDim">
                {isZh
                  ? "圆形肖像三档尺寸与透明度降噪，防止 <5 条早期样本的极端值混同 20 条样本领袖"
                  : "Circular portraits scale & dim across 3 tiers so <5-claim speakers never impersonate 20-claim leaders"}
              </span>
            </div>
          )}
        </section>
      )}

      {/* SECTION 01: EXHAUSTIVE COVERAGE LEDGER */}
      <section className="border-b border-hairline py-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4">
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
              {isZh ? "全量覆盖账本（实时同步）" : "EXHAUSTIVE COVERAGE LEDGER"}
            </h2>
          </div>
          <span
            className={`text-[10.5px] text-inkDim ${
              isZh ? "font-sans" : "font-mono"
            }`}
          >
            {ledger.census_live
              ? isZh
                ? "● 已接入 25 实验室实时普查报告"
                : "● LIVE 25-LAB CENSUS SYNCED"
              : isZh
              ? "● 基于当前主包快照计算"
              : "● DERIVED FROM ACTIVE BUNDLE"}
          </span>
        </div>

        {/* 5-Column Flat Hairline KPI Strip */}
        <div className="grid grid-cols-2 border-y border-hairline sm:grid-cols-3 lg:grid-cols-5">
          <div className="border-b border-r border-hairline py-4 pr-4 lg:border-b-0">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "扫描原始文档总数" : "RAW DOCS SCANNED"}
            </div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-ink tabular-nums sm:text-3xl">
              {ledger.total_raw_docs_scanned.toLocaleString()}
            </div>
            <div className="mt-1 font-mono text-[10px] text-inkDim tabular-nums">
              {isZh
                ? `官方普查 ${ledger.total_official_census_docs} · 精选一手 ${ledger.total_curated_primary_docs}`
                : `${ledger.total_official_census_docs} census · ${ledger.total_curated_primary_docs} primary`}
            </div>
          </div>

          <div className="border-b border-hairline py-4 px-4 sm:border-r lg:border-b-0">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "活跃核验主体" : "ACTIVE ENTITIES"}
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span className="text-2xl font-semibold text-ink sm:text-3xl">
                {ledger.active_entities}
              </span>
              <span className="text-sm text-inkDim">
                /{ledger.total_entities}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-inkDim tabular-nums">
              {isZh
                ? `${ledger.qualified_entities} 位达标主榜 (≥${metadata.min_sample_threshold})`
                : `${ledger.qualified_entities} qualified (≥${metadata.min_sample_threshold} resolved)`}
            </div>
          </div>

          <div className="border-b border-r border-hairline py-4 pr-4 sm:px-4 sm:border-r-0 lg:border-b-0 lg:border-r">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "官方 AI 实验室覆盖" : "OFFICIAL AI LABS"}
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-2xl font-semibold text-ink sm:text-3xl">
                {ledger.covered_official_labs}/{ledger.total_official_labs}
              </span>
              {labsPct === 100 && (
                <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-1.5 py-0.5 text-[10px] font-semibold text-verdict-confirmed">
                  100%
                </span>
              )}
            </div>
            <div className="mt-1 font-mono text-[10px] text-inkDim tabular-nums">
              {isZh
                ? `中美官方博客与开源仓库 · ${labsPct}%`
                : `US + CN official channels · ${labsPct}%`}
            </div>
          </div>

          <div className="border-b border-hairline py-4 px-4 sm:border-b-0 sm:border-r">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "Tier-1 领袖完成率" : "TIER-1 LEADERS"}
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-2xl font-semibold text-ink sm:text-3xl">
                {ledger.tier1_persons_covered}/{ledger.tier1_persons_total}
              </span>
              {tier1Pct === 100 && (
                <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-1.5 py-0.5 text-[10px] font-semibold text-verdict-confirmed">
                  100%
                </span>
              )}
            </div>
            <div className="mt-1 font-mono text-[10px] text-inkDim tabular-nums">
              {isZh
                ? `Tier-2 ${ledger.tiers.tier2.active}/${ledger.tiers.tier2.total} · Tier-3 ${ledger.tiers.tier3.active}/${ledger.tiers.tier3.total}`
                : `T2 ${ledger.tiers.tier2.active}/${ledger.tiers.tier2.total} · T3 ${ledger.tiers.tier3.active}/${ledger.tiers.tier3.total}`}
            </div>
          </div>

          <div className="col-span-2 py-4 sm:col-span-1 lg:pl-4">
            <div
              className={`text-[10px] text-inkDim ${
                isZh ? "font-sans" : "font-mono uppercase tracking-wider"
              }`}
            >
              {isZh ? "原文 SHA-256 核验门禁" : "VERBATIM SHA-256 GATE"}
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-2xl font-semibold text-verdict-confirmed sm:text-3xl">
                {Math.round(ledger.verbatim_sha256_rate * 100)}%
              </span>
              <span className="text-xs text-inkMuted">
                {ledger.total_claims} {isZh ? "条观点" : "claims"}
              </span>
            </div>
            <div className="mt-1 font-mono text-[10px] text-inkDim tabular-nums">
              {isZh
                ? `待周期复核队列: ${ledger.recheck_queue_pending} 条`
                : `Recheck queue pending: ${ledger.recheck_queue_pending}`}
            </div>
          </div>
        </div>

        {/* 3-Column Distribution Breakdowns: Year / Claim Type / Verdict */}
        <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* 1. 2022–2026 Year Distribution */}
          <div className="border-t border-hairlineSubtle pt-4 lg:border-r lg:border-t-0 lg:border-hairline lg:pr-6 lg:pt-0">
            <div className="flex items-center justify-between">
              <span
                className={`text-[10.5px] font-semibold text-ink ${
                  isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                }`}
              >
                {isZh ? "2022–2026 年份分布" : "2022–2026 YEAR DISTRIBUTION"}
              </span>
              <span className="font-mono text-[10px] text-inkDim tabular-nums">
                N = {ledger.total_claims}
              </span>
            </div>
            <div className="mt-3 space-y-2">
              {years.map((row) => (
                <div
                  key={row.year}
                  className="grid grid-cols-[44px_1fr_68px] items-center gap-2.5 font-mono text-[11px] tabular-nums"
                >
                  <span className="text-inkMuted">{row.year}</span>
                  <div className="h-2 w-full bg-panel">
                    <div
                      className={`h-full ${
                        row.year === "2022" ? "bg-verdict-confirmed" : "bg-ink"
                      }`}
                      style={{
                        width: `${row.count > 0 ? Math.max(4, row.pct) : 0}%`,
                      }}
                    />
                  </div>
                  <span className="text-right text-ink">
                    {row.count}
                    <span className="ml-1 text-[10px] text-inkDim">
                      ({row.share}%)
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* 2. Claim Type Split */}
          <div className="border-t border-hairlineSubtle pt-4 lg:border-r lg:border-t-0 lg:border-hairline lg:pr-6 lg:pt-0">
            <div className="flex items-center justify-between">
              <span
                className={`text-[10.5px] font-semibold text-ink ${
                  isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                }`}
              >
                {isZh
                  ? "观点类型结构（可证伪度）"
                  : "CLAIM TYPE SPLIT (FALSIFIABILITY)"}
              </span>
              <span className="font-mono text-[10px] text-inkDim">
                {isZh ? "预测 / 承诺 / 论断" : "PRED / PROM / THES"}
              </span>
            </div>

            <div className="mt-3 flex h-3 w-full overflow-hidden border border-hairline bg-canvas">
              <div
                className="bg-ink"
                style={{
                  width: `${
                    (ledger.claim_type_split.prediction / totalTypes) * 100
                  }%`,
                }}
              />
              <div
                className="bg-verdict-partial"
                style={{
                  width: `${
                    (ledger.claim_type_split.promise / totalTypes) * 100
                  }%`,
                }}
              />
              <div
                className="bg-hairlineStrong"
                style={{
                  width: `${
                    (ledger.claim_type_split.thesis / totalTypes) * 100
                  }%`,
                }}
              />
            </div>

            <dl className="mt-3.5 divide-y divide-hairlineSubtle font-mono text-xs tabular-nums">
              {[
                {
                  key: "prediction",
                  label: isZh ? "硬期限预测 (Prediction)" : "PREDICTION (Dated)",
                  swatch: "bg-ink",
                  count: ledger.claim_type_split.prediction,
                },
                {
                  key: "promise",
                  label: isZh ? "公开承诺 (Promise)" : "PROMISE (Deliverable)",
                  swatch: "bg-verdict-partial",
                  count: ledger.claim_type_split.promise,
                },
                {
                  key: "thesis",
                  label: isZh ? "结构性论断 (Thesis)" : "THESIS (Structural)",
                  swatch: "bg-hairlineStrong",
                  count: ledger.claim_type_split.thesis,
                },
              ].map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between py-2"
                >
                  <dt
                    className={`flex items-center gap-2 text-inkMuted ${
                      isZh ? "font-sans text-[11.5px]" : "text-[11px]"
                    }`}
                  >
                    <span className={`inline-block h-2 w-2 ${item.swatch}`} />
                    {item.label}
                  </dt>
                  <dd className="text-ink">
                    {item.count}{" "}
                    <span className="text-[10px] text-inkDim">
                      ({Math.round((item.count / totalTypes) * 100)}%)
                    </span>
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          {/* 3. Verdict Distribution */}
          <div className="border-t border-hairlineSubtle pt-4 lg:border-t-0 lg:pt-0">
            <div className="flex items-center justify-between">
              <span
                className={`text-[10.5px] font-semibold text-ink ${
                  isZh ? "font-sans" : "font-mono uppercase tracking-wider"
                }`}
              >
                {isZh
                  ? "核验判定分布（命中与失准平衡）"
                  : "VERDICT DISTRIBUTION (HIT VS MISS)"}
              </span>
              <span className="font-mono text-[10px] text-inkDim tabular-nums">
                {ledger.total_verifications} {isZh ? "条核验" : "audited"}
              </span>
            </div>

            <div className="mt-3 flex h-3 w-full overflow-hidden border border-hairline bg-canvas">
              {(
                [
                  ["confirmed", "bg-verdict-confirmed"],
                  ["partially_confirmed", "bg-verdict-partial"],
                  ["refuted", "bg-verdict-refuted"],
                  ["contested", "bg-verdict-contested"],
                  ["pending", "bg-verdict-pending"],
                ] as const
              ).map(([k, cls]) => (
                <div
                  key={k}
                  className={cls}
                  style={{
                    width: `${(ledger.verdict_split[k] / totalVerdicts) * 100}%`,
                  }}
                />
              ))}
            </div>

            <div className="mt-3.5 grid grid-cols-5 border border-hairline font-mono text-[10.5px] tabular-nums">
              {(
                [
                  "confirmed",
                  "partially_confirmed",
                  "refuted",
                  "contested",
                  "pending",
                ] as const
              ).map((vk, idx) => {
                const vm = VERDICT_META[vk];
                const cnt = ledger.verdict_split[vk];
                return (
                  <div
                    key={vk}
                    className={`py-2.5 text-center ${
                      idx < 4 ? "border-r border-hairline" : ""
                    }`}
                  >
                    <div
                      className="text-base font-semibold"
                      style={{ color: vm.dotHex }}
                    >
                      {cnt}
                    </div>
                    <div
                      className={`mt-0.5 text-[9.5px] text-inkMuted ${
                        isZh ? "font-sans" : ""
                      }`}
                    >
                      {isZh ? vm.shortZh : vm.code.slice(0, 4)}
                    </div>
                    <div className="text-[9px] text-inkDim">
                      {Math.round((cnt / totalVerdicts) * 100)}%
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 02: 25 OFFICIAL AI LABS CENSUS MATRIX */}
      <section className="border-b border-hairline py-7">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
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
              {isZh
                ? `25 家官方 AI 实验室博客普查矩阵 (${ledger.covered_official_labs}/${ledger.total_official_labs})`
                : `25 OFFICIAL AI LABS CENSUS MATRIX (${ledger.covered_official_labs}/${ledger.total_official_labs})`}
            </h2>
          </div>

          <div className="inline-flex border border-hairline bg-canvas">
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
        </div>

        <div className="overflow-x-auto border border-hairline bg-panel">
          <table className="w-full border-collapse text-left">
            <thead className="bg-canvas">
              <tr
                className={`border-b border-hairline text-[10px] text-inkDim ${
                  isZh ? "font-sans" : "font-mono uppercase tracking-[0.1em]"
                }`}
              >
                <th className="px-3.5 py-2.5 font-mono font-medium">#</th>
                <th className="px-3.5 py-2.5 font-medium">
                  {isZh ? "官方 AI 实验室" : "OFFICIAL AI LAB"}
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  {isZh ? "地区 / 级别" : "REGION / TIER"}
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  {isZh ? "采集模式" : "MODE"}
                </th>
                <th className="px-3.5 py-2.5 text-right font-medium">
                  {isZh ? "归档文档" : "DOCS ARCHIVED"}
                </th>
                <th className="px-3.5 py-2.5 text-right font-medium">
                  {isZh ? "高信号文档" : "SIGNAL DOCS"}
                </th>
                <th className="px-3.5 py-2.5 text-right font-medium">
                  {isZh ? "核验观点" : "VERIFIED CLAIMS"}
                </th>
                <th className="px-3.5 py-2.5 font-medium">
                  {isZh ? "时间跨度" : "DATE SPAN"}
                </th>
                <th className="px-3.5 py-2.5 text-right font-medium">
                  {isZh ? "普查状态" : "STATUS"}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairlineSubtle">
              {filteredLabs.map((row, idx) => {
                const ent = entityMap.get(row.org_entity_id);
                const statusInfo = formatLabStatus(
                  row.status,
                  row.verified_claims,
                  isZh
                );
                const spanText =
                  row.earliest_date && row.latest_date
                    ? `${row.earliest_date.slice(0, 7)} → ${row.latest_date.slice(0, 7)}`
                    : row.earliest_date
                    ? row.earliest_date.slice(0, 7)
                    : "—";

                return (
                  <tr
                    key={row.org_entity_id}
                    className="transition-colors hover:bg-hover"
                  >
                    <td className="px-3.5 py-2 font-mono text-[11px] text-inkDim tabular-nums">
                      {String(idx + 1).padStart(2, "0")}
                    </td>
                    <td className="px-3.5 py-2">
                      <Link
                        href={withLang(`/entities/${row.org_entity_id}`, lang)}
                        className="group inline-flex items-center gap-2.5"
                      >
                        {ent && (
                          <EntityAvatar
                            entity={ent}
                            size={24}
                            ringColor={
                              row.verified_claims > 0 ? "#047857" : "#C8C2B6"
                            }
                            ringWidth={1.4}
                          />
                        )}
                        <span className="text-xs font-medium text-ink group-hover:underline">
                          {ent
                            ? formatEntityDisplayName(ent, lang)
                            : isZh
                            ? row.name_zh
                            : row.name_en}
                        </span>
                      </Link>
                    </td>
                    <td className="px-3.5 py-2 font-mono text-[10.5px] text-inkMuted">
                      <span className={isZh ? "font-sans" : ""}>
                        {formatRegion(row.region, lang)}
                      </span>{" "}
                      <span className="text-inkDim">
                        · {(row.priority_tier || "tier2").toUpperCase()}
                      </span>
                    </td>
                    <td className="px-3.5 py-2">
                      <span className="border border-hairline bg-canvas px-1.5 py-0.5 font-mono text-[10px] text-inkMuted">
                        {formatAcquisitionMode(row.acquisition_mode, isZh)}
                      </span>
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono text-xs text-ink tabular-nums">
                      {row.docs_archived}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono text-xs text-inkMuted tabular-nums">
                      {row.signal_docs}
                    </td>
                    <td className="px-3.5 py-2 text-right font-mono text-xs font-semibold text-ink tabular-nums">
                      {row.verified_claims}
                    </td>
                    <td className="px-3.5 py-2 font-mono text-[10.5px] text-inkDim tabular-nums">
                      {spanText}
                    </td>
                    <td className="px-3.5 py-2 text-right">
                      <span
                        className={`inline-block border px-1.5 py-0.5 text-[9.5px] ${
                          isZh ? "font-sans" : "font-mono uppercase"
                        } ${
                          statusInfo.tone === "ok"
                            ? "border-verdict-confirmedBorder bg-verdict-confirmedBg text-verdict-confirmed"
                            : statusInfo.tone === "warn"
                            ? "border-verdict-partialBorder bg-verdict-partialBg text-verdict-partial"
                            : "border-hairline bg-canvas text-inkDim"
                        }`}
                      >
                        {statusInfo.label}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* SECTION 03: ANTI-SELECTION-BIAS & SCORING PROTOCOL */}
      <section className="border-b border-hairline py-7">
        <div className="flex items-baseline gap-3 pb-5">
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
              ? "反选择偏见与评分核验协议"
              : "ANTI-SELECTION-BIAS & SCORING PROTOCOL"}
          </h2>
        </div>

        <div className="grid grid-cols-1 border-t border-hairline md:grid-cols-2">
          <div className="border-b border-hairline py-5 md:border-r md:pr-7">
            <div className="font-mono text-[10.5px] text-inkDim">03.1</div>
            <h3 className="mt-1 text-sm font-semibold text-ink">
              {isZh
                ? "预注册信源普查，杜绝事后挑拣"
                : "Pre-Registered Source Census vs. Cherry-Picking"}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-inkMuted">
              {isZh
                ? `所有 ${metadata.total_persons} 位人物与 ${metadata.total_official_labs} 家官方实验室均在抽取前按算力掌控、资本体量与搜索心智客观入池；官方博客经由 RSS / Sitemap / GitHub Releases 自动化全量普查与 Stage-1 信号过滤，同时纳入 2022–2026 年间的高调命中与公开失准，不因结果立场筛选样本。`
                : `All ${metadata.total_persons} individuals and ${metadata.total_official_labs} official labs are pre-registered by objective compute, capital, and search-mindshare criteria before extraction. Official blogs undergo systematic RSS/Sitemap/GitHub census sweeps with deterministic Stage-1 filtering, balancing verifiable hits, timing misses, and public stance reversals across 2022–2026.`}
            </p>
          </div>

          <div className="border-b border-hairline py-5 md:pl-7">
            <div className="font-mono text-[10.5px] text-inkDim">03.2</div>
            <h3 className="mt-1 text-sm font-semibold text-ink">
              {isZh
                ? "严格准确率 vs 方向准确率与 ≥5 样本门槛"
                : "Strict vs. Directional Accuracy & ≥5 Sample Gate"}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-inkMuted">
              {isZh
                ? "每条已出结果的观点按客观事实打分：已应验 = 1.0，部分应验 = 0.5，已被证伪 = 0.0；待验证与争议项不计入分母。主榜严格要求 ≥5 条已出结果观点，防止“只说对一两次即霸榜”的小样本噪声。"
                : "Each resolved claim is scored against dated evidence: Confirmed = 1.0, Partially Confirmed = 0.5, Refuted = 0.0 (Pending & Contested excluded from denominator). The default Qualified view enforces ≥5 resolved claims so small samples never skew headline rankings."}
            </p>
            <div className="mt-3 space-y-1 border-l-2 border-hairlineStrong pl-3 font-mono text-[11px] text-ink">
              <div>Strict Acc = Σ(score) / N_resolved</div>
              <div>
                Directional Acc = (Confirmed + Partial + TimingMiss) / N_resolved
              </div>
            </div>
          </div>

          <div className="border-b border-hairline py-5 md:border-b-0 md:border-r md:pr-7">
            <div className="font-mono text-[10.5px] text-inkDim">03.3</div>
            <h3 className="mt-1 text-sm font-semibold text-ink">
              {isZh
                ? "三通道四象限可视化编码"
                : "Three-Channel Quadrant Visual Encoding"}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-inkMuted">
              {isZh
                ? "X 轴 = 已核验公开预言数（1:1 对数刻度，与头像副标完全对应）；Y 轴 = 严格/方向准确率，横轴锚定 68% 群体中位数并辅以 50% 抛硬币虚线参考线，保证上下半区均衡可读；圆形肖像通过尺寸与透明度三档区分样本量（核心 ≥10 · 中等 5–9 · 早期 <5 淡化），杜绝小样本误导。"
                : "X-axis plots resolved tracked calls on a 1:1 logarithmic scale; Y-axis plots Strict or Directional Accuracy split symmetrically at the 68% cohort median with a faint dashed 50% Coin Flip reference line; circular portraits encode 3 sample tiers purely via scale & opacity (Core ≥10 · Mid 5–9 · Early <5 dimmed) so tiny samples never impersonate prolific leaders."}
            </p>
          </div>

          <div className="py-5 md:pl-7">
            <div className="font-mono text-[10.5px] text-inkDim">03.4</div>
            <h3 className="mt-1 text-sm font-semibold text-ink">
              {isZh
                ? "双区版权防火墙与 SHA-256 逐字锚定"
                : "Two-Zone Fair-Use Firewall & SHA-256 Verbatim Gate"}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-inkMuted">
              {isZh
                ? "后台私有原文库永不进入前端构建或公开 API；公开发布仅保留结构化四层分析、合理使用范围内的逐字短摘录（构建前强制通过确定性 SHA-256 精确子串校验）及一手原文/Wayback 溯源链接。"
                : "Full raw archived transcripts remain strictly backend-private and never ship to web/public/ or public APIs. Public endpoints expose only structured 4-layer records, short Fair-Use verbatim excerpts verified by deterministic SHA-256 substring checks, and clickable primary/Wayback links."}
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 04: OPEN AUDIT & SUBMIT MISSING CLAIM / COUNTER-EVIDENCE */}
      <section className="py-7">
        <div className="flex flex-wrap items-baseline justify-between gap-2 pb-5">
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
              {isZh
                ? "公开审计：提交遗漏预测或反证"
                : "OPEN AUDIT & SUBMIT MISSING CLAIM / COUNTER-EVIDENCE"}
            </h2>
          </div>
          <span className="font-mono text-[10.5px] text-inkDim">
            {isZh
              ? "所有外部提交均须附带可核验一手链接与逐字引文"
              : "ALL SUBMISSIONS REQUIRE PRIMARY URL + VERBATIM EXCERPT"}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
          <div className="space-y-3.5 lg:col-span-6">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-mono text-[10px] uppercase text-inkDim">
                  {isZh ? "提交类型" : "SUBMISSION TYPE"}
                </label>
                <select
                  value={auditType}
                  onChange={(e) =>
                    setAuditType(
                      e.target.value as
                        | "missing_prediction"
                        | "counter_evidence"
                        | "stance_reversal"
                    )
                  }
                  className="mt-1 w-full border border-hairline bg-panel px-2.5 py-2 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                >
                  <option value="missing_prediction">
                    {isZh
                      ? "补充遗漏的可证伪预测"
                      : "Missing Falsifiable Prediction"}
                  </option>
                  <option value="counter_evidence">
                    {isZh
                      ? "补充反证或最新客观事实"
                      : "Counter-Evidence / Newer Fact"}
                  </option>
                  <option value="stance_reversal">
                    {isZh
                      ? "补充公开立场反转记录"
                      : "Public Stance Reversal Lead"}
                  </option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase text-inkDim">
                  {isZh ? "发表日期 (YYYY-MM-DD)" : "MADE AT DATE"}
                </label>
                <input
                  type="text"
                  value={auditDate}
                  onChange={(e) => setAuditDate(e.target.value)}
                  placeholder="2025-03-10"
                  className="mt-1 w-full border border-hairline bg-panel px-2.5 py-2 font-mono text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="block font-mono text-[10px] uppercase text-inkDim">
                  {isZh ? "人物或实验室" : "SPEAKER OR OFFICIAL LAB"}
                </label>
                <input
                  type="text"
                  value={auditSpeaker}
                  onChange={(e) => setAuditSpeaker(e.target.value)}
                  placeholder={
                    isZh ? "例如：ent_sam_altman / 梁文锋" : "e.g. ent_sam_altman"
                  }
                  className="mt-1 w-full border border-hairline bg-panel px-2.5 py-2 font-mono text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase text-inkDim">
                  {isZh ? "一手来源链接" : "PRIMARY SOURCE URL"}
                </label>
                <input
                  type="url"
                  value={auditUrl}
                  onChange={(e) => setAuditUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full border border-hairline bg-panel px-2.5 py-2 font-mono text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block font-mono text-[10px] uppercase text-inkDim">
                {isZh
                  ? "未修改的原话逐字摘录"
                  : "VERBATIM EXACT QUOTE (UNMODIFIED)"}
              </label>
              <textarea
                rows={2}
                value={auditQuote}
                onChange={(e) => setAuditQuote(e.target.value)}
                placeholder={
                  isZh
                    ? "请直接从公开原文、访谈逐字稿或官方博客粘贴原句..."
                    : "Paste exact unmodified substring from primary transcript or official blog..."
                }
                className="mt-1 w-full border border-hairline bg-panel px-2.5 py-2 text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-mono text-[10px] uppercase text-inkDim">
                {isZh ? "反证数据或核验备注" : "EVIDENCE METRICS OR NOTES"}
              </label>
              <textarea
                rows={2}
                value={auditNotes}
                onChange={(e) => setAuditNotes(e.target.value)}
                placeholder={
                  isZh
                    ? "附带日期的官方公告、财报或第三方基准链接..."
                    : "Dated official announcement, filing, or benchmark citation..."
                }
                className="mt-1 w-full border border-hairline bg-panel px-2.5 py-2 text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col justify-between border-t border-hairline pt-4 lg:col-span-6 lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
            <div>
              <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider text-inkDim">
                <span>
                  {isZh
                    ? "结构化审计负载预览"
                    : "STRUCTURED AUDIT PAYLOAD PREVIEW"}
                </span>
                <span>JSON / PR READY</span>
              </div>
              <pre className="mt-2 overflow-x-auto border border-hairline bg-panel p-3.5 font-mono text-[11px] leading-relaxed text-ink">
                {structuredPayload}
              </pre>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleCopyJson}
                className={`rounded-[9px] border border-[#DCD7CD] bg-white px-4 py-2 font-sans text-xs font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-wider"
                }`}
              >
                {copiedJson
                  ? isZh
                    ? "✓ 已复制结构化 JSON"
                    : "✓ COPIED AUDIT JSON"
                  : isZh
                  ? "复制结构化审计 JSON"
                  : "COPY AUDIT JSON"}
              </button>
              <button
                type="button"
                onClick={handleCopyPrTemplate}
                className={`border border-hairlineStrong bg-canvas px-4 py-2 text-[11px] text-ink transition-colors hover:border-ink hover:text-ink ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-wider"
                }`}
              >
                {copiedPr
                  ? isZh
                    ? "✓ 已复制 PR 模板"
                    : "✓ COPIED PR TEMPLATE"
                  : isZh
                  ? "复制 Markdown / PR 模板"
                  : "COPY PR MARKDOWN TEMPLATE"}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
