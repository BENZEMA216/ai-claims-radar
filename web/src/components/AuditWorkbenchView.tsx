"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AUDIT_SAMPLE_50_IDS } from "@/lib/auditSample50";
import { withBasePath } from "@/lib/basePath";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import { RecallAuditPanel } from "./RecallAuditPanel";
import { VerdictBadge } from "./VerdictBadge";
import {
  cleanEnglishText,
  formatEntityDisplayName,
  formatEntityRole,
  formatEvidenceExcerpt,
  hasCjk,
  pickClaimSummary,
  pickCurrentFact,
  pickGapAnalysis,
  pickReasoningSummary,
} from "@/lib/format";
import {
  VERDICT_META,
  formatCertaintyTone,
  formatClaimType,
  formatDeadline,
  formatEvidenceTier,
  formatRegion,
  formatTaxonomyCode,
} from "@/lib/i18n";
import type {
  CalibrationV2Report,
  CalibrationV3Report,
  CalibrationV31Report,
  CalibrationV4R7Report,
  EnrichedClaim,
  Entity,
  RecallBenchmarkReport,
  Verdict,
} from "@/lib/types";

const STORAGE_KEY_R4 = "ai_claims_audit_r4_v1";

export type AuditDecision =
  | "accurate"
  | "too_strict"
  | "too_lenient"
  | "fact_or_quote_error"
  | "low_signal_remove";

interface AuditRecord {
  decision: AuditDecision;
  suggestedVerdict?: Verdict | "";
  note?: string;
  updatedAt: string;
}

type AuditFilter = "all" | "unreviewed" | "flagged";
type AuditMode = "r4" | "recall" | "diff3" | "diff2";
type Diff3Filter = "all" | "v4_r7" | "r2_flagged" | "recalibrated" | "purged";
type Diff2Filter = "all" | "round1_hits" | "recalibrated" | "purged";

interface AuditWorkbenchViewProps {
  round4Items: EnrichedClaim[];
  calibrationV4R7: CalibrationV4R7Report;
  calibrationV31: CalibrationV31Report;
  calibrationV3: CalibrationV3Report;
  calibrationV2: CalibrationV2Report;
  recallBenchmark: RecallBenchmarkReport;
  entities: Entity[];
  asOfDate: string;
}

const DECISION_META: Record<
  AuditDecision,
  {
    key: string;
    zh: string;
    shortZh: string;
    en: string;
    shortEn: string;
    cellBg: string;
    cellText: string;
    activeClass: string;
    dotHex: string;
  }
> = {
  accurate: {
    key: "1",
    zh: "准确 ✓",
    shortZh: "准确",
    en: "Accurate ✓",
    shortEn: "Accurate",
    cellBg: "#D1FAE5",
    cellText: "#065F46",
    activeClass:
      "border-verdict-confirmed bg-verdict-confirmed text-white font-semibold",
    dotHex: "#047857",
  },
  too_strict: {
    key: "2",
    zh: "偏严",
    shortZh: "偏严",
    en: "Too Strict",
    shortEn: "Strict",
    cellBg: "#FEF3C7",
    cellText: "#92400E",
    activeClass:
      "border-verdict-partial bg-verdict-partial text-white font-semibold",
    dotHex: "#B45309",
  },
  too_lenient: {
    key: "3",
    zh: "偏松",
    shortZh: "偏松",
    en: "Too Lenient",
    shortEn: "Lenient",
    cellBg: "#FFEDD5",
    cellText: "#9A3412",
    activeClass: "border-orange-600 bg-orange-600 text-white font-semibold",
    dotHex: "#EA580C",
  },
  fact_or_quote_error: {
    key: "4",
    zh: "事实/引文有误 ✗",
    shortZh: "事实有误",
    en: "Fact / Quote Err ✗",
    shortEn: "Fact Err",
    cellBg: "#FFE4E6",
    cellText: "#9F1239",
    activeClass:
      "border-verdict-refuted bg-verdict-refuted text-white font-semibold",
    dotHex: "#BE123C",
  },
  low_signal_remove: {
    key: "5",
    zh: "观点太水/删",
    shortZh: "太水应删",
    en: "Low Signal / Cut",
    shortEn: "Cut",
    cellBg: "#E2E8F0",
    cellText: "#334155",
    activeClass: "border-slate-600 bg-slate-600 text-white font-semibold",
    dotHex: "#475569",
  },
};

const DECISION_ORDER: AuditDecision[] = [
  "accurate",
  "too_strict",
  "too_lenient",
  "fact_or_quote_error",
  "low_signal_remove",
];

const VERDICT_CHOICES: Verdict[] = [
  "confirmed",
  "partially_confirmed",
  "refuted",
  "contested",
  "pending",
];

const RULE_LABELS: Record<string, { zh: string; en: string }> = {
  "R1+": { zh: "R1+ 自家产品/内部治理 PR", en: "R1+ Own-Product / Policy PR" },
  R1: { zh: "R1 产品宣发/自夸 PR", en: "R1 Product/Launch PR" },
  R2: { zh: "R2 无法证伪口号/政策倡导", en: "R2 Unfalsifiable/Advocacy" },
  R3: { zh: "R3 缺乏独立第三方证据", en: "R3 No 3rd-Party Evidence" },
  R4: { zh: "R4 语境本意纠偏", en: "R4 Contextual Intent" },
  R5: { zh: "R5 反权威崇拜/反和稀泥", en: "R5 Anti-Softball Critic" },
  R6: { zh: "R6 反0.5骑墙 / 核心论点优先", en: "R6 Anti-0.5 Core-Thesis First" },
  R7A: { zh: "R7a 非 AI 无关业务剔除", en: "R7a Off-Topic Non-AI" },
  R7B: { zh: "R7b 零风险常识/复盘剔除", en: "R7b Zero-Risk Truism / Retro" },
};

const ROUND2_FLAG_LABELS: Record<string, { zh: string; en: string; cls: string }> = {
  too_strict: {
    zh: "偏严",
    en: "Too Strict",
    cls: "border-verdict-partialBorder bg-verdict-partialBg text-verdict-partial",
  },
  too_lenient: {
    zh: "偏松",
    en: "Too Lenient",
    cls: "border-orange-300 bg-orange-50 text-orange-700",
  },
  low_signal_purge: {
    zh: "太水应删",
    en: "Low-Signal Purge",
    cls: "border-verdict-refutedBorder bg-verdict-refutedBg text-verdict-refuted",
  },
  factual_update: {
    zh: "事实更新",
    en: "Factual Update",
    cls: "border-sky-300 bg-sky-50 text-sky-700",
  },
};

function parseRound2Order(round2Index?: string): number {
  if (!round2Index) return 9999;
  const m = round2Index.match(/\d+/);
  return m ? Number.parseInt(m[0], 10) : 9999;
}

function asVerdict(v: string | null | undefined): Verdict {
  if (
    v === "confirmed" ||
    v === "partially_confirmed" ||
    v === "refuted" ||
    v === "contested" ||
    v === "pending"
  ) {
    return v;
  }
  return "pending";
}

function formatRulePill(rule: string, isZh: boolean): string {
  const norm = (rule || "R1").trim().toUpperCase();
  if (RULE_LABELS[norm]) {
    return isZh ? RULE_LABELS[norm].zh : RULE_LABELS[norm].en;
  }
  const code = norm.slice(0, 2);
  const meta = RULE_LABELS[code];
  if (!meta) return rule;
  return isZh ? meta.zh : meta.en;
}

export function AuditWorkbenchView({
  round4Items,
  calibrationV4R7,
  calibrationV31,
  calibrationV3,
  calibrationV2,
  recallBenchmark,
  entities,
  asOfDate,
}: AuditWorkbenchViewProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [mode, setMode] = useState<AuditMode>("r4");
  const [records, setRecords] = useState<Record<string, AuditRecord>>({});
  const [activeIndex, setActiveIndex] = useState<number>(0);

  const [filter, setFilter] = useState<AuditFilter>("all");
  const [diff3Filter, setDiff3Filter] = useState<Diff3Filter>("all");
  const [diff2Filter, setDiff2Filter] = useState<Diff2Filter>("all");
  const [autoAdvance, setAutoAdvance] = useState<boolean>(true);
  const [noteOpen, setNoteOpen] = useState<boolean>(false);
  const [copiedFeedback, setCopiedFeedback] = useState<boolean>(false);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [hydrated, setHydrated] = useState<boolean>(false);

  const noteInputRef = useRef<HTMLInputElement | null>(null);
  const advanceTimerRef = useRef<number | null>(null);

  const entityMap = useMemo(
    () => new Map(entities.map((e) => [e.id, e])),
    [entities]
  );

  const round1IndexMap = useMemo(() => {
    const map = new Map<string, number>();
    AUDIT_SAMPLE_50_IDS.forEach((id, idx) => map.set(id, idx + 1));
    return map;
  }, []);

  const switchMode = useCallback((next: AuditMode) => {
    setMode(next);
    setNoteOpen(false);
    if (next === "r4") setFilter("all");
    try {
      const url = new URL(window.location.href);
      if (next === "r4") {
        url.searchParams.delete("tab");
      } else {
        url.searchParams.set("tab", next);
      }
      window.history.replaceState({}, "", url.toString());
    } catch {
      // ignore history errors
    }
  }, []);

  // Hydrate persisted Round 4 audit records & ?tab= query param
  useEffect(() => {
    try {
      const rawR4 = window.localStorage.getItem(STORAGE_KEY_R4);
      if (rawR4) {
        const parsed = JSON.parse(rawR4);
        if (parsed && typeof parsed === "object") {
          setRecords(parsed as Record<string, AuditRecord>);
        }
      }
      const tabParam = new URLSearchParams(window.location.search)
        .get("tab")
        ?.toLowerCase();
      if (tabParam === "recall") setMode("recall");
      else if (tabParam === "diff3" || tabParam === "diff") setMode("diff3");
      else if (tabParam === "diff2") setMode("diff2");
      else if (tabParam === "r4" || tabParam === "r3") setMode("r4");
    } catch {
      // ignore storage errors
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(STORAGE_KEY_R4, JSON.stringify(records));
    } catch {
      // ignore
    }
  }, [records, hydrated]);

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
      }
    };
  }, []);

  const isTriageMode = mode === "r4";
  const items = round4Items;

  const stats = useMemo(() => {
    let accurate = 0;
    let too_strict = 0;
    let too_lenient = 0;
    let fact_or_quote_error = 0;
    let low_signal_remove = 0;

    for (const item of items) {
      const rec = records[item.claim.id];
      if (!rec) continue;
      if (rec.decision === "accurate") accurate += 1;
      else if (rec.decision === "too_strict") too_strict += 1;
      else if (rec.decision === "too_lenient") too_lenient += 1;
      else if (rec.decision === "fact_or_quote_error") fact_or_quote_error += 1;
      else if (rec.decision === "low_signal_remove") low_signal_remove += 1;
    }

    const reviewed =
      accurate +
      too_strict +
      too_lenient +
      fact_or_quote_error +
      low_signal_remove;
    const flagged = reviewed - accurate;
    const unreviewed = items.length - reviewed;
    const accuracyPct =
      reviewed > 0 ? Math.round((accurate / reviewed) * 100) : null;

    return {
      reviewed,
      unreviewed,
      flagged,
      accurate,
      too_strict,
      too_lenient,
      fact_or_quote_error,
      low_signal_remove,
      accuracyPct,
    };
  }, [items, records]);

  const visibleIndices = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < items.length; i++) {
      const rec = records[items[i].claim.id];
      if (filter === "unreviewed" && rec) continue;
      if (filter === "flagged" && (!rec || rec.decision === "accurate")) continue;
      out.push(i);
    }
    return out;
  }, [items, records, filter]);

  const activeItem = items[activeIndex] ?? items[0] ?? null;
  const activeRecord = activeItem ? records[activeItem.claim.id] : undefined;

  const findNextIndex = useCallback(
    (
      fromIdx: number,
      nextRecords: Record<string, AuditRecord>,
      preferUnreviewed: boolean
    ): number => {
      const n = items.length;
      if (n === 0) return 0;

      if (preferUnreviewed) {
        for (let step = 1; step < n; step++) {
          const idx = (fromIdx + step) % n;
          if (!nextRecords[items[idx].claim.id]) return idx;
        }
      }

      const pool =
        filter === "all"
          ? items.map((_, i) => i)
          : items
              .map((it, i) => ({ it, i }))
              .filter(({ it }) => {
                const r = nextRecords[it.claim.id];
                if (filter === "unreviewed") return !r;
                if (filter === "flagged")
                  return Boolean(r && r.decision !== "accurate");
                return true;
              })
              .map((x) => x.i);

      if (pool.length === 0) return fromIdx;
      const after = pool.find((i) => i > fromIdx);
      return after !== undefined ? after : pool[0];
    },
    [items, filter]
  );

  const stepRelative = useCallback(
    (delta: -1 | 1) => {
      if (items.length === 0) return;
      const pool =
        visibleIndices.length > 0 ? visibleIndices : items.map((_, i) => i);
      const pos = pool.indexOf(activeIndex);
      if (pos === -1) {
        setActiveIndex(delta > 0 ? pool[0] : pool[pool.length - 1]);
      } else {
        const nextPos = (pos + delta + pool.length) % pool.length;
        setActiveIndex(pool[nextPos]);
      }
      setNoteOpen(false);
    },
    [items, visibleIndices, activeIndex, setActiveIndex]
  );

  const applyDecision = useCallback(
    (decision: AuditDecision, holdOnCurrent = false) => {
      if (!activeItem) return;
      const claimId = activeItem.claim.id;
      const existing = records[claimId];
      const nextRec: AuditRecord = {
        decision,
        suggestedVerdict:
          decision === "accurate" ? "" : existing?.suggestedVerdict ?? "",
        note: existing?.note ?? "",
        updatedAt: new Date().toISOString(),
      };
      const nextRecords = { ...records, [claimId]: nextRec };
      setRecords(nextRecords);

      if (advanceTimerRef.current !== null) {
        window.clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = null;
      }

      if (holdOnCurrent) {
        if (decision !== "accurate") {
          setNoteOpen(true);
          window.setTimeout(() => noteInputRef.current?.focus(), 40);
        }
        return;
      }

      if (autoAdvance) {
        const nextIdx = findNextIndex(activeIndex, nextRecords, true);
        if (nextIdx !== activeIndex) {
          advanceTimerRef.current = window.setTimeout(() => {
            setActiveIndex(nextIdx);
            setNoteOpen(false);
          }, 120);
        }
      } else if (decision !== "accurate") {
        setNoteOpen(true);
      }
    },
    [
      activeItem,
      records,
      setRecords,
      autoAdvance,
      findNextIndex,
      activeIndex,
      setActiveIndex,
    ]
  );

  const updateActiveExtra = useCallback(
    (patch: Partial<Pick<AuditRecord, "suggestedVerdict" | "note">>) => {
      if (!activeItem) return;
      const claimId = activeItem.claim.id;
      setRecords((prev) => {
        const cur = prev[claimId];
        if (!cur) {
          return {
            ...prev,
            [claimId]: {
              decision: "too_strict",
              suggestedVerdict: patch.suggestedVerdict ?? "",
              note: patch.note ?? "",
              updatedAt: new Date().toISOString(),
            },
          };
        }
        return {
          ...prev,
          [claimId]: {
            ...cur,
            ...patch,
            updatedAt: new Date().toISOString(),
          },
        };
      });
    },
    [activeItem, setRecords]
  );

  // Keyboard shortcuts (active only in triage tabs, disabled while typing)
  useEffect(() => {
    if (!isTriageMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (isTyping) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "1" || e.code === "Digit1") {
        e.preventDefault();
        applyDecision("accurate", e.shiftKey);
      } else if (e.key === "2" || e.code === "Digit2") {
        e.preventDefault();
        applyDecision("too_strict", e.shiftKey);
      } else if (e.key === "3" || e.code === "Digit3") {
        e.preventDefault();
        applyDecision("too_lenient", e.shiftKey);
      } else if (e.key === "4" || e.code === "Digit4") {
        e.preventDefault();
        applyDecision("fact_or_quote_error", e.shiftKey);
      } else if (e.key === "5" || e.code === "Digit5") {
        e.preventDefault();
        applyDecision("low_signal_remove", e.shiftKey);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepRelative(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepRelative(1);
      } else if (e.key === "n" || e.key === "N") {
        e.preventDefault();
        setNoteOpen((prev) => {
          const next = !prev;
          if (next) {
            window.setTimeout(() => noteInputRef.current?.focus(), 30);
          }
          return next;
        });
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTriageMode, applyDecision, stepRelative]);

  const buildMarkdownFeedback = useCallback(() => {
    const accDisplay =
      stats.accuracyPct !== null ? `${stats.accuracyPct}%` : "N/A";
    const header = isZh
      ? `第4轮扩容盲测进度: ${stats.reviewed}/${items.length} | 人工认可准确率: ${accDisplay} (准确 ${stats.accurate} / 偏严 ${stats.too_strict} / 偏松 ${stats.too_lenient} / 事实有误 ${stats.fact_or_quote_error} / 太水应删 ${stats.low_signal_remove})`
      : `Round 4 Expansion Audit Progress: ${stats.reviewed}/${items.length} | Human Agreement Rate: ${accDisplay} (Accurate ${stats.accurate} / Too Strict ${stats.too_strict} / Too Lenient ${stats.too_lenient} / Fact/Quote Err ${stats.fact_or_quote_error} / Low Signal ${stats.low_signal_remove})`;

    const flaggedLines: string[] = [];
    items.forEach((item, idx) => {
      const rec = records[item.claim.id];
      if (!rec || rec.decision === "accurate") return;
      const num = `#${String(idx + 1).padStart(2, "0")}`;
      const who = item.entity
        ? formatEntityDisplayName(item.entity, lang)
        : item.claim.entity_id;
      const aiVerdict = item.verification?.verdict ?? "pending";
      const mark = isZh
        ? DECISION_META[rec.decision].shortZh
        : DECISION_META[rec.decision].shortEn;
      const parts = [
        isZh
          ? `- ${num} [${item.claim.id}] ${who} (AI判: ${aiVerdict}) -> 人工标记: ${mark}`
          : `- ${num} [${item.claim.id}] ${who} (AI: ${aiVerdict}) -> Human: ${mark}`,
      ];
      if (rec.suggestedVerdict) {
        parts.push(
          isZh
            ? `建议改为: ${rec.suggestedVerdict}`
            : `Suggested: ${rec.suggestedVerdict}`
        );
      }
      if (rec.note?.trim()) {
        parts.push(
          isZh ? `备注: ${rec.note.trim()}` : `Note: ${rec.note.trim()}`
        );
      }
      flaggedLines.push(parts.join(" | "));
    });

    if (flaggedLines.length === 0) {
      return `${header}\n${
        isZh ? "- 当前暂无异议条目。" : "- No flagged items so far."
      }`;
    }

    return [header, ...flaggedLines].join("\n");
  }, [items, records, stats, isZh, lang]);

  const handleCopyFeedback = async () => {
    const md = buildMarkdownFeedback();
    try {
      await navigator.clipboard.writeText(md);
    } catch {
      // ignore
    }
    setCopiedFeedback(true);
    setTimeout(() => setCopiedFeedback(false), 2400);
  };

  const handleExportJson = () => {
    const payload = {
      schema: "ai-claims-radar/human-audit-round4-50-v1",
      round: "round4",
      exported_at: new Date().toISOString(),
      as_of_date: asOfDate,
      summary: {
        total_sample: items.length,
        reviewed: stats.reviewed,
        unreviewed: stats.unreviewed,
        human_agreement_rate_pct: stats.accuracyPct,
        counts: {
          accurate: stats.accurate,
          too_strict: stats.too_strict,
          too_lenient: stats.too_lenient,
          fact_or_quote_error: stats.fact_or_quote_error,
          low_signal_remove: stats.low_signal_remove,
        },
      },
      items: items.map((item, idx) => {
        const rec = records[item.claim.id];
        return {
          index: idx + 1,
          claim_id: item.claim.id,
          entity_id: item.claim.entity_id,
          entity_name_en: item.entity?.name_en ?? item.claim.entity_id,
          entity_name_zh: item.entity?.name_zh ?? item.claim.entity_id,
          ai_verdict: item.verification?.verdict ?? "pending",
          ai_score: item.verification?.score ?? null,
          human_decision: rec?.decision ?? null,
          suggested_verdict: rec?.suggestedVerdict || null,
          note: rec?.note?.trim() || null,
          updated_at: rec?.updatedAt ?? null,
        };
      }),
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "human_audit_round4_50_feedback.json";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleClearProgress = () => {
    if (!confirmClear) {
      setConfirmClear(true);
      window.setTimeout(() => setConfirmClear(false), 3000);
      return;
    }
    setRecords({});
    setActiveIndex(0);
    setFilter("all");
    setNoteOpen(false);
    setConfirmClear(false);
    try {
      window.localStorage.removeItem(STORAGE_KEY_R4);
    } catch {
      // ignore
    }
  };

  // Calibration v4 (Rule R7 + Adversarial Miss-Dig) + v3.1 (Round 3 Surgical Fixes) + v3 (Round 2 Anti-0.5 Hedging) Diff Memoizations
  const totalDiff4 = calibrationV4R7.available
    ? calibrationV4R7.summary.total_purged +
      calibrationV4R7.summary.adversarial_misses_added
    : 0;

  const totalDiff31 =
    calibrationV31.summary.total_purged +
    calibrationV31.summary.total_recalibrated;

  const totalDiff3 =
    calibrationV3.summary.total_purged +
    calibrationV3.summary.total_recalibrated;

  const totalDiff3Combined = totalDiff4 + totalDiff31 + totalDiff3;

  const filteredV4Adversarial = useMemo(() => {
    if (!calibrationV4R7.available) return [];
    if (diff3Filter === "all" || diff3Filter === "v4_r7") {
      return calibrationV4R7.adversarial_additions;
    }
    return [];
  }, [calibrationV4R7, diff3Filter]);

  const filteredV4Purged = useMemo(() => {
    if (!calibrationV4R7.available) return [];
    if (
      diff3Filter === "all" ||
      diff3Filter === "v4_r7" ||
      diff3Filter === "purged"
    ) {
      return calibrationV4R7.purged;
    }
    return [];
  }, [calibrationV4R7, diff3Filter]);

  const filteredV31Items = useMemo(() => {
    if (diff3Filter === "v4_r7") return [];
    const out: Array<{
      kind: "recalibrated" | "purged";
      order: number;
      recal?: CalibrationV31Report["recalibrated"][number];
      purged?: CalibrationV31Report["purged"][number];
    }> = [];
    if (diff3Filter !== "purged") {
      for (const r of calibrationV31.recalibrated) {
        out.push({
          kind: "recalibrated",
          order: parseRound2Order(r.round3_index),
          recal: r,
        });
      }
    }
    if (diff3Filter !== "recalibrated") {
      for (const p of calibrationV31.purged) {
        out.push({
          kind: "purged",
          order: parseRound2Order(p.round3_index),
          purged: p,
        });
      }
    }
    return out.sort((a, b) => a.order - b.order);
  }, [calibrationV31, diff3Filter]);

  const r2FlaggedCount = useMemo(() => {
    const pHits = calibrationV3.purged.filter((p) => Boolean(p.round2_index)).length;
    const rHits = calibrationV3.recalibrated.filter((r) => Boolean(r.round2_index)).length;
    return pHits + rHits;
  }, [calibrationV3]);

  const filteredV3Recalibrated = useMemo(() => {
    if (diff3Filter === "purged" || diff3Filter === "v4_r7") return [];
    const arr =
      diff3Filter === "r2_flagged"
        ? calibrationV3.recalibrated.filter((r) => Boolean(r.round2_index))
        : calibrationV3.recalibrated;
    return [...arr].sort(
      (a, b) => parseRound2Order(a.round2_index) - parseRound2Order(b.round2_index)
    );
  }, [calibrationV3.recalibrated, diff3Filter]);

  const filteredV3Purged = useMemo(() => {
    if (diff3Filter === "recalibrated" || diff3Filter === "v4_r7") return [];
    const arr =
      diff3Filter === "r2_flagged"
        ? calibrationV3.purged.filter((p) => Boolean(p.round2_index))
        : calibrationV3.purged;
    return [...arr].sort(
      (a, b) => parseRound2Order(a.round2_index) - parseRound2Order(b.round2_index)
    );
  }, [calibrationV3.purged, diff3Filter]);

  // Calibration v2 (Round 1 Historical Purge) Diff Memoizations
  const totalDiff2 =
    calibrationV2.summary.total_purged +
    calibrationV2.summary.total_recalibrated;

  const round1DiffHitsCount = useMemo(() => {
    const pHits = calibrationV2.purged.filter((p) =>
      round1IndexMap.has(p.id)
    ).length;
    const rHits = calibrationV2.recalibrated.filter((r) =>
      round1IndexMap.has(r.id)
    ).length;
    return pHits + rHits;
  }, [calibrationV2, round1IndexMap]);

  const filteredV2Recalibrated = useMemo(() => {
    if (diff2Filter === "purged") return [];
    const arr =
      diff2Filter === "round1_hits"
        ? calibrationV2.recalibrated.filter((r) => round1IndexMap.has(r.id))
        : calibrationV2.recalibrated;
    return [...arr].sort((a, b) => {
      const aR1 = round1IndexMap.get(a.id) ?? 9999;
      const bR1 = round1IndexMap.get(b.id) ?? 9999;
      return aR1 - bR1;
    });
  }, [calibrationV2.recalibrated, diff2Filter, round1IndexMap]);

  const filteredV2Purged = useMemo(() => {
    if (diff2Filter === "recalibrated") return [];
    const arr =
      diff2Filter === "round1_hits"
        ? calibrationV2.purged.filter((p) => round1IndexMap.has(p.id))
        : calibrationV2.purged;
    return [...arr].sort((a, b) => {
      const aR1 = round1IndexMap.get(a.id) ?? 9999;
      const bR1 = round1IndexMap.get(b.id) ?? 9999;
      return aR1 - bR1;
    });
  }, [calibrationV2.purged, diff2Filter, round1IndexMap]);

  const showNoteRow =
    noteOpen || (Boolean(activeRecord) && activeRecord?.decision !== "accurate");

  return (
    <div className="mx-auto flex max-w-[1520px] flex-col px-4 py-2 sm:px-6 lg:h-[calc(100vh-92px)] lg:min-h-[720px] lg:px-8">
      {/* 1. TOP MODE SWITCHER + LIVE PROGRESS STRIP */}
      <header className="shrink-0 border border-hairline bg-panel">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline bg-canvas px-3 py-2">
          {/* Left: 3-Mode Switcher + Live Counters */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 className="sr-only">
              {isZh
                ? "AI Claims Radar 人工抽检与校准工作台"
                : "AI Claims Radar Human Audit & Calibration Workbench"}
            </h1>

            <div
              className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]"
              role="tablist"
              aria-label={isZh ? "审计视图切换" : "Audit mode tabs"}
            >
              <button
                type="button"
                role="tab"
                data-audit-tab="r4"
                aria-selected={mode === "r4"}
                onClick={() => switchMode("r4")}
                className={`px-2.5 py-1 text-[11px] tabular-nums transition-colors ${
                  isZh ? "font-sans" : "font-mono"
                } ${
                  mode === "r4"
                    ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                    : "text-inkMuted hover:bg-hover hover:text-ink"
                }`}
              >
                {isZh
                  ? `第 4 轮扩容盲测 (${round4Items.length} 条新随机)`
                  : `Round 4 Expansion (${round4Items.length} Fresh)`}
              </button>

              <button
                type="button"
                role="tab"
                data-audit-tab="recall"
                aria-selected={mode === "recall"}
                onClick={() => switchMode("recall")}
                className={`px-2.5 py-1 text-[11px] tabular-nums transition-colors ${
                  isZh ? "font-sans" : "font-mono"
                } ${
                  mode === "recall"
                    ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                    : "text-inkMuted hover:bg-hover hover:text-ink"
                }`}
              >
                {isZh
                  ? `召回率核查 (${recallBenchmark.iconic_recall.total_items || 108}+${recallBenchmark.document_extraction_recall.total_documents || 10})`
                  : `Recall Audit (${recallBenchmark.iconic_recall.total_items || 108}+${recallBenchmark.document_extraction_recall.total_documents || 10})`}
              </button>

              <button
                type="button"
                role="tab"
                data-audit-tab="diff3"
                aria-selected={mode === "diff3"}
                onClick={() => switchMode("diff3")}
                className={`px-2.5 py-1 text-[11px] tabular-nums transition-colors ${
                  isZh ? "font-sans" : "font-mono"
                } ${
                  mode === "diff3"
                    ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                    : "text-inkMuted hover:bg-hover hover:text-ink"
                }`}
              >
                {isZh
                  ? `v4 R7 / v3 校准对照 (${totalDiff3Combined})`
                  : `v4 R7 / v3 Diff (${totalDiff3Combined})`}
              </button>

              <button
                type="button"
                role="tab"
                data-audit-tab="diff2"
                aria-selected={mode === "diff2"}
                onClick={() => switchMode("diff2")}
                className={`px-2.5 py-1 text-[11px] tabular-nums transition-colors ${
                  isZh ? "font-sans" : "font-mono"
                } ${
                  mode === "diff2"
                    ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                    : "text-inkMuted hover:bg-hover hover:text-ink"
                }`}
              >
                {isZh
                  ? `第 1 轮历史对照 (${totalDiff2})`
                  : `Round 1 v2 Diff (${totalDiff2})`}
              </button>
            </div>

            {isTriageMode && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums">
                <span className="font-mono text-sm font-semibold text-ink">
                  {isZh
                    ? `已审 ${stats.reviewed}/${items.length}`
                    : `${stats.reviewed}/${items.length}`}
                </span>
                <span className="text-hairlineStrong">·</span>
                <span
                  className={`text-[11px] text-inkMuted ${
                    isZh ? "font-sans" : "font-mono"
                  }`}
                >
                  {isZh ? "认可准确率 " : "AGREEMENT "}
                  <strong className="font-mono text-xs text-verdict-confirmed">
                    {stats.accuracyPct !== null ? `${stats.accuracyPct}%` : "—"}
                  </strong>
                </span>
                <div className="hidden items-center gap-2 font-mono text-[10.5px] 2xl:flex">
                  <span className="text-hairlineStrong">·</span>
                  <span className="text-verdict-confirmed">
                    {isZh ? "准" : "OK"} {stats.accurate}
                  </span>
                  <span className="text-verdict-partial">
                    {isZh ? "严" : "STR"} {stats.too_strict}
                  </span>
                  <span className="text-orange-700">
                    {isZh ? "松" : "LEN"} {stats.too_lenient}
                  </span>
                  <span className="text-verdict-refuted">
                    {isZh ? "误" : "ERR"} {stats.fact_or_quote_error}
                  </span>
                  <span className="text-slate-600">
                    {isZh ? "删" : "CUT"} {stats.low_signal_remove}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Right: Contextual Actions */}
          {isTriageMode ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]">
                {(
                  [
                    {
                      id: "all",
                      label: isZh
                        ? `全部 ${items.length}`
                        : `ALL (${items.length})`,
                    },
                    {
                      id: "unreviewed",
                      label: isZh
                        ? `未审 (${stats.unreviewed})`
                        : `TODO (${stats.unreviewed})`,
                    },
                    {
                      id: "flagged",
                      label: isZh
                        ? `有异议 (${stats.flagged})`
                        : `FLAGGED (${stats.flagged})`,
                    },
                  ] as const
                ).map((tab, idx) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setFilter(tab.id);
                      const nextPool = items
                        .map((it, i) => ({ it, i }))
                        .filter(({ it }) => {
                          const r = records[it.claim.id];
                          if (tab.id === "unreviewed") return !r;
                          if (tab.id === "flagged")
                            return Boolean(r && r.decision !== "accurate");
                          return true;
                        })
                        .map((x) => x.i);
                      if (
                        nextPool.length > 0 &&
                        !nextPool.includes(activeIndex)
                      ) {
                        setActiveIndex(nextPool[0]);
                      }
                    }}
                    className={`px-2 py-1 text-[10.5px] tabular-nums transition-colors ${
                      isZh ? "font-sans" : "font-mono"
                    }  ${
                      filter === tab.id
                        ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                        : "text-inkMuted hover:bg-hover hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={handleCopyFeedback}
                className={`rounded-[8px] border border-[#DCD7CD] bg-white px-3 py-1 font-sans text-[11px] font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover ${
                  isZh
                    ? "font-sans tracking-wide"
                    : "font-mono uppercase tracking-wider"
                }`}
              >
                {copiedFeedback
                  ? isZh
                    ? "已复制反馈 ✓"
                    : "Feedback Copied ✓"
                  : isZh
                  ? "复制反馈发给 Agent"
                  : "Copy Feedback for Agent"}
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className={`border border-hairlineStrong bg-canvas px-2.5 py-1 text-[10.5px] text-ink transition-colors hover:border-ink hover:text-ink ${
                  isZh ? "font-sans" : "font-mono uppercase"
                }`}
              >
                {isZh ? "导出 JSON" : "Export JSON"}
              </button>

              <button
                type="button"
                onClick={handleClearProgress}
                className={`border px-2 py-1 text-[10.5px] transition-colors ${
                  isZh ? "font-sans" : "font-mono uppercase"
                } ${
                  confirmClear
                    ? "border-verdict-refuted bg-verdict-refutedBg text-verdict-refuted"
                    : "border-hairline bg-canvas text-inkDim hover:border-hairlineStrong hover:text-inkMuted"
                }`}
              >
                {confirmClear
                  ? isZh
                    ? "确认清空?"
                    : "Confirm?"
                  : isZh
                  ? "清空进度"
                  : "Reset"}
              </button>
            </div>
          ) : mode === "recall" ? (
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] text-inkDim tabular-nums">
              <span className="text-verdict-confirmed">
                {isZh
                  ? `精准度 46% → 63% → 83% (110盲测)`
                  : `PRECISION 46% → 63% → 83% (110 BLIND)`}
              </span>
              <span className="text-hairlineStrong">·</span>
              <span className="text-ink">
                {isZh
                  ? `外部代表作召回 ${recallBenchmark.iconic_recall.recall_pct.toFixed(1)}%`
                  : `ICONIC RECALL ${recallBenchmark.iconic_recall.recall_pct.toFixed(1)}%`}
              </span>
            </div>
          ) : mode === "diff3" ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]">
                {(
                  [
                    {
                      id: "all",
                      label: isZh
                        ? `全部 (${totalDiff3Combined})`
                        : `ALL (${totalDiff3Combined})`,
                    },
                    ...(calibrationV4R7.available
                      ? [
                          {
                            id: "v4_r7" as const,
                            label: isZh
                              ? `v4 R7+反向 (${totalDiff4})`
                              : `v4 R7+ADV (${totalDiff4})`,
                          },
                        ]
                      : []),
                    {
                      id: "r2_flagged",
                      label: isZh
                        ? `R3/R2 标记 (${totalDiff31 + r2FlaggedCount})`
                        : `R3/R2 FLAGGED (${totalDiff31 + r2FlaggedCount})`,
                    },
                    {
                      id: "recalibrated",
                      label: isZh
                        ? `R6 改判 (${calibrationV31.recalibrated.length + calibrationV3.recalibrated.length})`
                        : `R6 RECAL (${calibrationV31.recalibrated.length + calibrationV3.recalibrated.length})`,
                    },
                    {
                      id: "purged",
                      label: isZh
                        ? `清洗 (${calibrationV4R7.purged.length + calibrationV31.purged.length + calibrationV3.purged.length})`
                        : `PURGED (${calibrationV4R7.purged.length + calibrationV31.purged.length + calibrationV3.purged.length})`,
                    },
                  ] as const
                ).map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-diff3-filter={opt.id}
                    onClick={() => setDiff3Filter(opt.id)}
                    className={`px-2.5 py-1 text-[10.5px] tabular-nums transition-colors ${
                      isZh ? "font-sans" : "font-mono"
                    }  ${
                      diff3Filter === opt.id
                        ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                        : "text-inkMuted hover:bg-hover hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {calibrationV4R7.available && (
                <a
                  href={withBasePath("/api/calibration_v4_r7.json")}
                  target="_blank"
                  rel="noreferrer"
                  className="border border-hairlineStrong bg-canvas px-2 py-1 font-mono text-[10px] text-ink hover:border-ink"
                >
                  v4_r7.json ↗
                </a>
              )}
              <a
                href={withBasePath("/api/calibration_v3_1.json")}
                target="_blank"
                rel="noreferrer"
                className="border border-hairlineStrong bg-canvas px-2 py-1 font-mono text-[10px] text-ink hover:border-ink hover:text-ink"
              >
                v3.1.json ↗
              </a>
              <a
                href={withBasePath("/api/calibration_v3.json")}
                target="_blank"
                rel="noreferrer"
                className="border border-hairline bg-canvas px-2 py-1 font-mono text-[10px] text-inkMuted hover:border-ink hover:text-ink"
              >
                v3.json ↗
              </a>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-[9px] bg-[#EFECE5] p-[3px]">
                {(
                  [
                    {
                      id: "all",
                      label: isZh
                        ? `全部 (${totalDiff2})`
                        : `ALL (${totalDiff2})`,
                    },
                    {
                      id: "round1_hits",
                      label: isZh
                        ? `R1 标记 (${round1DiffHitsCount})`
                        : `R1 SAMPLE (${round1DiffHitsCount})`,
                    },
                    {
                      id: "recalibrated",
                      label: isZh
                        ? `仅看改判 (${calibrationV2.recalibrated.length})`
                        : `RECALIBRATED (${calibrationV2.recalibrated.length})`,
                    },
                    {
                      id: "purged",
                      label: isZh
                        ? `仅看清除 (${calibrationV2.purged.length})`
                        : `PURGED (${calibrationV2.purged.length})`,
                    },
                  ] as const
                ).map((opt, idx) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-diff2-filter={opt.id}
                    onClick={() => setDiff2Filter(opt.id)}
                    className={`px-2.5 py-1 text-[10.5px] tabular-nums transition-colors ${
                      isZh ? "font-sans" : "font-mono"
                    }  ${
                      diff2Filter === opt.id
                        ? "rounded-[6.5px] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                        : "text-inkMuted hover:bg-hover hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              <a
                href={withBasePath("/api/calibration_v2.json")}
                target="_blank"
                rel="noreferrer"
                className="border border-hairlineStrong bg-canvas px-2.5 py-1 font-mono text-[10.5px] text-ink hover:border-ink hover:text-ink"
              >
                /api/calibration_v2.json ↗
              </a>
            </div>
          )}
        </div>

        {/* 2. INTERACTIVE MINI-MAP (Triage modes) OR SUMMARY BAR (Diff mode) */}
        {isTriageMode ? (
          <div
            className={`grid gap-[2px] bg-canvas p-1.5 ${
              items.length > 35
                ? "grid-cols-10 sm:grid-cols-[repeat(25,minmax(0,1fr))]"
                : "grid-cols-10 lg:grid-cols-[repeat(30,minmax(0,1fr))]"
            }`}
            role="navigation"
            aria-label={
              isZh
                ? `${items.length} 条样本快速跳转网格`
                : `${items.length}-item audit minimap`
            }
          >
            {items.map((it, idx) => {
              const rec = records[it.claim.id];
              const isActive = idx === activeIndex;
              const isDimmed =
                filter !== "all" && !visibleIndices.includes(idx);
              const decMeta = rec ? DECISION_META[rec.decision] : null;
              const speaker = it.entity
                ? formatEntityDisplayName(it.entity, lang)
                : it.claim.entity_id;

              return (
                <button
                  key={it.claim.id}
                  type="button"
                  onClick={() => {
                    setActiveIndex(idx);
                    setNoteOpen(false);
                  }}
                  data-audit-cell={idx + 1}
                  data-decision={rec?.decision ?? "unreviewed"}
                  title={`#${String(idx + 1).padStart(2, "0")} ${speaker} · ${
                    decMeta
                      ? isZh
                        ? decMeta.shortZh
                        : decMeta.shortEn
                      : isZh
                      ? "未审"
                      : "Unreviewed"
                  }`}
                  style={{
                    backgroundColor: decMeta ? decMeta.cellBg : "#F3F1EC",
                    color: decMeta ? decMeta.cellText : "#8F8A80",
                  }}
                  className={`relative flex ${
                    items.length > 35 ? "h-[20px]" : "h-6"
                  } items-center justify-center font-mono text-[9.5px] leading-none tabular-nums transition-all hover:brightness-125 ${
                    isActive
                      ? "z-10 ring-2 ring-ink font-semibold !text-ink"
                      : "border border-hairline/70"
                  } ${isDimmed ? "opacity-25" : "opacity-100"}`}
                >
                  {String(idx + 1).padStart(2, "0")}
                </button>
              );
            })}
          </div>
        ) : mode === "recall" ? null : mode === "diff3" ? (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-canvas px-4 py-2 font-mono text-[11px] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              {calibrationV4R7.available && (
                <span className="text-ink">
                  {isZh
                    ? `v4 R7 去常识清洗 -${calibrationV4R7.summary.total_purged} (R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} · R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64}) + 反向深挖 +${calibrationV4R7.summary.adversarial_misses_added} → ${calibrationV4R7.summary.after_corpus_claims} 条`
                    : `v4 R7 PURGE -${calibrationV4R7.summary.total_purged} (R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} · R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64}) + ADV +${calibrationV4R7.summary.adversarial_misses_added} → ${calibrationV4R7.summary.after_corpus_claims} CLAIMS`}
                </span>
              )}
              <span className="text-verdict-confirmed">
                {isZh
                  ? `v3 R6 0.5 骑墙率 37.5% → ${(calibrationV3.summary.pc_share_total_pct ?? 18.0).toFixed(1)}%`
                  : `v3 R6 0.5 SHARE 37.5% → ${(calibrationV3.summary.pc_share_total_pct ?? 18.0).toFixed(1)}%`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
              {calibrationV4R7.available && (
                <>
                  <span className="border border-verdict-refutedBorder bg-verdict-refutedBg px-2 py-0.5 text-verdict-refuted">
                    {isZh
                      ? `R7 清洗 ×${calibrationV4R7.summary.total_purged}`
                      : `R7 PURGED ×${calibrationV4R7.summary.total_purged}`}
                  </span>
                  <span className="border border-verdict-partialBorder bg-verdict-partialBg px-2 py-0.5 text-verdict-partial">
                    {isZh
                      ? `反向深挖 +${calibrationV4R7.summary.adversarial_misses_added}`
                      : `ADV MISS +${calibrationV4R7.summary.adversarial_misses_added}`}
                  </span>
                </>
              )}
              <span className="border border-verdict-confirmedBorder bg-verdict-confirmedBg px-2 py-0.5 text-verdict-confirmed">
                {isZh
                  ? `+${calibrationV3.summary.recalibrated_by_direction?.upgraded_to_confirmed ?? 29} 升应验 (1.0)`
                  : `+${calibrationV3.summary.recalibrated_by_direction?.upgraded_to_confirmed ?? 29} → 1.0`}
              </span>
              <span className="border border-verdict-refutedBorder/60 bg-panel px-2 py-0.5 text-verdict-refuted">
                {isZh
                  ? `-${calibrationV3.summary.recalibrated_by_direction?.downgraded_to_refuted ?? 12} 降证伪 (0.0)`
                  : `-${calibrationV3.summary.recalibrated_by_direction?.downgraded_to_refuted ?? 12} → 0.0`}
              </span>
              <span className="border border-hairline bg-panel px-2 py-0.5 text-inkMuted">
                {isZh
                  ? `R1+ 清洗 ×${calibrationV3.summary.total_purged}`
                  : `R1+ PURGED ×${calibrationV3.summary.total_purged}`}
              </span>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-canvas px-4 py-2 font-mono text-[11px] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="text-ink">
                {isZh
                  ? `语料净化: ${calibrationV2.summary.before_claims} → ${calibrationV2.summary.after_claims} 条高质量观点`
                  : `CORPUS PURIFIED: ${calibrationV2.summary.before_claims} → ${calibrationV2.summary.after_claims} HIGH-SIGNAL CLAIMS`}
              </span>
              <span className="text-verdict-refuted">
                {isZh
                  ? `已清除 ${calibrationV2.summary.total_purged} 条`
                  : `PURGED ${calibrationV2.summary.total_purged}`}
              </span>
              <span className="text-verdict-partial">
                {isZh
                  ? `已改判 ${calibrationV2.summary.total_recalibrated} 条`
                  : `RECALIBRATED ${calibrationV2.summary.total_recalibrated}`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[10px]">
              {Object.entries(calibrationV2.summary.purged_by_rule).map(
                ([rule, cnt]) => (
                  <span
                    key={rule}
                    className="border border-hairline bg-panel px-2 py-0.5 text-inkMuted"
                  >
                    {formatRulePill(rule, isZh)} ×{cnt}
                  </span>
                )
              )}
            </div>
          </div>
        )}
      </header>

      {/* 3. MAIN BODY: EITHER ZERO-SCROLL 2x2 TRIAGE CANVAS OR BEFORE->AFTER DIFF LEDGER */}
      {isTriageMode ? (
        activeItem ? (
          (() => {
            const { claim, entity, verification } = activeItem;
            const primarySource = claim.source_refs?.[0];
            const waybackUrl = claim.source_refs?.find(
              (r) => r.archive_url
            )?.archive_url;
            const quoteIsChinese = hasCjk(claim.exact_quote);

            return (
              <section
                aria-label={
                  isZh ? "四层核验审查区" : "4-Layer Claim Review Canvas"
                }
                className="mt-2.5 flex min-h-0 flex-1 flex-col border border-hairline bg-panel"
              >
                {/* Compact Item Header Bar */}
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-hairline bg-canvas px-4 py-2.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="shrink-0 border border-hairlineStrong bg-panel px-2 py-1 font-mono text-xs font-semibold text-ink tabular-nums">
                      #{String(activeIndex + 1).padStart(2, "0")}
                      <span className="text-inkDim">/{items.length}</span>
                    </span>

                    {entity && (
                      <EntityAvatar
                        entity={entity}
                        size={40}
                        ringColor={
                          VERDICT_META[verification?.verdict ?? "pending"]
                            .dotHex
                        }
                        ringWidth={2}
                      />
                    )}

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {entity ? (
                          <Link
                            href={withLang(`/entities/${entity.id}`, lang)}
                            className="truncate text-base font-semibold text-ink hover:underline"
                          >
                            {formatEntityDisplayName(entity, lang)}
                          </Link>
                        ) : (
                          <span className="font-mono text-sm font-semibold text-ink">
                            {claim.entity_id}
                          </span>
                        )}
                        <span
                          className={`border border-hairline bg-panel px-1.5 py-0.5 text-[10px] text-inkMuted ${
                            isZh ? "font-sans" : "font-mono"
                          }`}
                        >
                          {formatRegion(entity?.region ?? "GLOBAL", lang)}
                        </span>
                        <span
                          className={`border border-hairline bg-panel px-1.5 py-0.5 text-[10px] text-inkMuted ${
                            isZh ? "font-sans" : "font-mono uppercase"
                          }`}
                        >
                          {formatClaimType(claim.claim_type, lang)}
                        </span>
                        <span className="font-mono text-[11px] text-inkDim tabular-nums">
                          {claim.made_at} →{" "}
                          {formatDeadline(claim.target_deadline, lang)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-inkMuted">
                        {entity && (
                          <span className="max-w-[420px] truncate">
                            {formatEntityRole(entity, lang)}
                          </span>
                        )}
                        <span className="hidden font-mono text-[10px] text-inkDim xl:inline">
                          · {claim.id}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="flex items-center gap-2">
                      <VerdictBadge
                        verdict={verification?.verdict}
                        score={verification?.score}
                      />
                      {verification && (
                        <span className="font-mono text-[11px] text-inkDim tabular-nums">
                          {isZh ? "置信" : "CONF"}{" "}
                          <strong className="text-ink">
                            {Math.round(verification.confidence * 100)}%
                          </strong>
                        </span>
                      )}
                    </div>

                    <span className="hidden text-hairlineStrong sm:inline">
                      |
                    </span>

                    <div
                      className={`flex items-center gap-2 text-[11px] ${
                        isZh ? "font-sans" : "font-mono"
                      }`}
                    >
                      {primarySource?.url && (
                        <a
                          href={primarySource.url}
                          target="_blank"
                          rel="noreferrer"
                          className="border border-hairlineStrong bg-panel px-2 py-1 text-ink transition-colors hover:border-ink hover:text-ink"
                        >
                          {isZh ? "原始出处 ↗" : "Source ↗"}
                        </a>
                      )}
                      {waybackUrl && (
                        <a
                          href={waybackUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="border border-hairline bg-panel px-2 py-1 text-inkMuted transition-colors hover:border-ink hover:text-ink"
                        >
                          Wayback ↗
                        </a>
                      )}
                      <Link
                        href={withLang(`/claims/${claim.id}`, lang)}
                        target="_blank"
                        className="border border-hairline bg-panel px-2 py-1 text-inkMuted transition-colors hover:border-ink hover:text-ink"
                      >
                        {isZh ? "网页详情 ↗" : "Full View ↗"}
                      </Link>
                    </div>
                  </div>
                </div>

                {/* Clean 2x2 Hairline Four-Layer Grid */}
                <div className="grid min-h-0 flex-1 grid-cols-1 divide-y divide-hairline lg:grid-cols-2 lg:grid-rows-2 lg:divide-y-0">
                  {/* TOP-LEFT: 01 Claim & Verbatim Quote */}
                  <section className="flex min-h-0 flex-col overflow-y-auto px-5 py-3.5 lg:border-b lg:border-r lg:border-hairline">
                    <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
                      <h2
                        className={`text-[11px] font-semibold text-ink ${
                          isZh
                            ? "font-sans tracking-wide"
                            : "font-mono uppercase tracking-[0.12em]"
                        }`}
                      >
                        <span className="mr-2 font-mono text-inkDim">01</span>
                        {isZh ? "观点 & 一手原话" : "CLAIM & VERBATIM QUOTE"}
                      </h2>
                      <span className="font-mono text-[10px] text-verdict-confirmed">
                        ■ SHA-256 ({quoteIsChinese ? "ZH" : "EN"})
                      </span>
                    </div>

                    <p className="text-[14px] font-medium leading-snug text-ink">
                      {pickClaimSummary(claim, lang)}
                    </p>

                    <blockquote className="mt-2.5 border-l-2 border-ink/80 pl-3.5 font-mono text-[12px] leading-relaxed text-inkMuted">
                      “{claim.exact_quote}”
                    </blockquote>

                    {claim.quantitative_target && (
                      <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-hairlineSubtle pt-2 font-mono text-[10.5px] text-inkDim">
                        <span>{isZh ? "量化指标:" : "TARGET:"}</span>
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
                    )}
                  </section>

                  {/* TOP-RIGHT: 03 Current Fact */}
                  <section className="flex min-h-0 flex-col overflow-y-auto px-5 py-3.5 lg:border-b lg:border-hairline">
                    <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
                      <h2
                        className={`text-[11px] font-semibold text-ink ${
                          isZh
                            ? "font-sans tracking-wide"
                            : "font-mono uppercase tracking-[0.12em]"
                        }`}
                      >
                        <span className="mr-2 font-mono text-inkDim">03</span>
                        {isZh
                          ? "2026-12 当前客观事实"
                          : `CURRENT FACT (AS OF ${
                              verification?.as_of_date ?? asOfDate
                            })`}
                      </h2>
                      <span className="font-mono text-[10px] text-inkDim tabular-nums">
                        {verification?.fact_evidence.length ?? 0}{" "}
                        {isZh ? "条一手证据" : "SOURCES"}
                      </span>
                    </div>

                    <p className="text-[13.5px] leading-relaxed text-ink">
                      {pickCurrentFact(verification, lang) || "—"}
                    </p>

                    {verification && verification.fact_evidence.length > 0 && (
                      <div className="mt-2.5 space-y-1.5 border-t border-hairlineSubtle pt-2">
                        {verification.fact_evidence.map((ev, idx) => (
                          <div
                            key={idx}
                            className="flex items-start justify-between gap-2 text-[11px] leading-snug"
                          >
                            <div className="min-w-0 flex-1">
                              <a
                                href={ev.url}
                                target="_blank"
                                rel="noreferrer"
                                className="font-medium text-ink underline decoration-hairlineStrong underline-offset-2 hover:decoration-ink"
                              >
                                {isZh ? ev.label : cleanEnglishText(ev.label)} ↗
                              </a>
                              <span className="ml-2 font-mono text-[9.5px] text-inkDim tabular-nums">
                                {ev.published_at ?? (isZh ? "持续" : "LIVING")}{" "}
                                ·{" "}
                                {formatEvidenceTier(
                                  ev.source_quality_tier,
                                  lang
                                )}
                              </span>
                              <div className="mt-0.5 line-clamp-1 text-[11px] text-inkDim">
                                {formatEvidenceExcerpt(
                                  ev.metric_or_excerpt,
                                  lang
                                )}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* BOTTOM-LEFT: 02 Reasoning & Premises */}
                  <section className="flex min-h-0 flex-col overflow-y-auto px-5 py-3.5 lg:border-r lg:border-hairline">
                    <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
                      <h2
                        className={`text-[11px] font-semibold text-ink ${
                          isZh
                            ? "font-sans tracking-wide"
                            : "font-mono uppercase tracking-[0.12em]"
                        }`}
                      >
                        <span className="mr-2 font-mono text-inkDim">02</span>
                        {isZh ? "论据与底层前提" : "REASONING & PREMISES"}
                      </h2>
                      <div className="flex items-center gap-2 font-mono text-[10px] text-inkDim">
                        <span className={isZh ? "font-sans" : ""}>
                          {formatCertaintyTone(claim.certainty_tone, lang)}
                        </span>
                        {claim.is_contrarian && (
                          <span className="text-inkMuted">
                            · {isZh ? "逆向观点" : "CONTRARIAN"}
                          </span>
                        )}
                      </div>
                    </div>

                    <p className="text-[13px] leading-relaxed text-ink">
                      {pickReasoningSummary(claim, lang)}
                    </p>

                    {claim.reasoning_premises.length > 0 && (
                      <ul className="mt-2.5 space-y-1.5 border-t border-hairlineSubtle pt-2 text-[11.5px] leading-snug text-inkMuted">
                        {claim.reasoning_premises.map((p, idx) => (
                          <li key={idx} className="flex gap-2">
                            <span className="shrink-0 font-mono text-[10px] text-inkDim tabular-nums">
                              P{String(idx + 1).padStart(2, "0")}
                            </span>
                            <span>{isZh ? p : cleanEnglishText(p)}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  {/* BOTTOM-RIGHT: 04 Gap Analysis & Verdict */}
                  <section className="flex min-h-0 flex-col overflow-y-auto px-5 py-3.5">
                    <div className="flex shrink-0 items-center justify-between gap-2 pb-2">
                      <h2
                        className={`text-[11px] font-semibold text-ink ${
                          isZh
                            ? "font-sans tracking-wide"
                            : "font-mono uppercase tracking-[0.12em]"
                        }`}
                      >
                        <span className="mr-2 font-mono text-inkDim">04</span>
                        {isZh ? "差距分析与判定" : "GAP ANALYSIS & VERDICT"}
                      </h2>
                      {activeRecord && (
                        <span
                          className={`border px-1.5 py-0.5 text-[10px] font-semibold ${
                            isZh ? "font-sans" : "font-mono uppercase"
                          }`}
                          style={{
                            borderColor:
                              DECISION_META[activeRecord.decision].dotHex,
                            color: DECISION_META[activeRecord.decision].dotHex,
                            backgroundColor:
                              DECISION_META[activeRecord.decision].cellBg,
                          }}
                        >
                          {isZh
                            ? `人工已标：${
                                DECISION_META[activeRecord.decision].shortZh
                              }`
                            : `HUMAN: ${
                                DECISION_META[activeRecord.decision].shortEn
                              }`}
                        </span>
                      )}
                    </div>

                    {verification?.direction_right_timing_wrong && (
                      <div className="mb-2.5 border-l-2 border-verdict-partial bg-verdict-partialBg/50 px-3 py-1.5 text-[11px] text-verdict-partial">
                        {isZh
                          ? "▲ 方向正确 · 时间偏差（严格扣分，方向计分）"
                          : "▲ DIRECTION RIGHT · TIMING WRONG (Strict penalized, Directional credited)"}
                      </div>
                    )}

                    <p className="text-[13.5px] leading-relaxed text-ink">
                      {pickGapAnalysis(verification, lang) || "—"}
                    </p>

                    {verification && verification.gap_taxonomy.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-hairlineSubtle pt-2.5">
                        {verification.gap_taxonomy.map((code) => (
                          <span
                            key={code}
                            className={`border border-hairlineStrong bg-canvas px-2 py-0.5 text-[10.5px] text-ink ${
                              isZh ? "font-sans" : "font-mono"
                            }`}
                          >
                            #{formatTaxonomyCode(code, lang)}
                          </span>
                        ))}
                      </div>
                    )}
                  </section>
                </div>

                {/* 4. LIGHTNING KEYBOARD-DRIVEN BOTTOM ACTION DOCK */}
                <footer className="shrink-0 border-t border-hairline bg-canvas px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {DECISION_ORDER.map((dec) => {
                        const meta = DECISION_META[dec];
                        const isPicked = activeRecord?.decision === dec;
                        return (
                          <button
                            key={dec}
                            type="button"
                            data-audit-btn={dec}
                            aria-pressed={isPicked}
                            onClick={(e) => applyDecision(dec, e.shiftKey)}
                            className={`inline-flex items-center gap-1.5 border px-3 py-1.5 text-xs transition-colors ${
                              isZh ? "font-sans" : "font-mono"
                            } ${
                              isPicked
                                ? meta.activeClass
                                : "border-hairlineStrong bg-panel text-ink hover:border-ink hover:bg-hover hover:text-ink"
                            }`}
                          >
                            <kbd
                              className={`border px-1 py-0.5 font-mono text-[10px] leading-none ${
                                isPicked
                                  ? "border-white/40 bg-white/15 text-white"
                                  : "border-hairlineStrong bg-canvas text-inkMuted"
                              }`}
                            >
                              {meta.key}
                            </kbd>
                            <span>{isZh ? meta.zh : meta.en}</span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setNoteOpen((prev) => {
                            const next = !prev;
                            if (next) {
                              window.setTimeout(
                                () => noteInputRef.current?.focus(),
                                30
                              );
                            }
                            return next;
                          });
                        }}
                        className={`border px-2.5 py-1.5 text-[11px] transition-colors ${
                          isZh ? "font-sans" : "font-mono"
                        } ${
                          showNoteRow
                            ? "border-ink bg-panel text-ink"
                            : "border-hairline bg-panel text-inkMuted hover:border-ink hover:text-ink"
                        }`}
                      >
                        <kbd className="mr-1 font-mono text-[10px] text-inkDim">
                          N
                        </kbd>
                        {isZh ? "备注/改判" : "Note"}
                      </button>

                      <label
                        className={`inline-flex cursor-pointer select-none items-center gap-1.5 border border-hairline bg-panel px-2.5 py-1.5 text-[11px] text-inkMuted hover:text-ink ${
                          isZh ? "font-sans" : "font-mono"
                        }`}
                        title={
                          isZh
                            ? "按住 Shift+1~5 可临时停留在当前条填写备注"
                            : "Hold Shift+1-5 to stay on current item and add notes"
                        }
                      >
                        <input
                          type="checkbox"
                          checked={autoAdvance}
                          onChange={(e) => setAutoAdvance(e.target.checked)}
                          className="h-3 w-3 accent-white"
                        />
                        <span>{isZh ? "自动下一条" : "Auto-next"}</span>
                      </label>

                      <div className="inline-flex border border-hairlineStrong bg-panel">
                        <button
                          type="button"
                          onClick={() => stepRelative(-1)}
                          className={`px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-hover hover:text-ink ${
                            isZh ? "font-sans" : "font-mono"
                          }`}
                        >
                          {isZh ? "← 上一条" : "← Prev"}
                        </button>
                        <button
                          type="button"
                          onClick={() => stepRelative(1)}
                          className={`border-l border-hairlineStrong px-2.5 py-1.5 text-[11px] text-ink transition-colors hover:bg-hover hover:text-ink ${
                            isZh ? "font-sans" : "font-mono"
                          }`}
                        >
                          {isZh ? "下一条 →" : "Next →"}
                        </button>
                      </div>
                    </div>
                  </div>

                  {showNoteRow && (
                    <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-hairlineSubtle pt-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <span
                          className={`mr-1 text-[10.5px] text-inkDim ${
                            isZh ? "font-sans" : "font-mono uppercase"
                          }`}
                        >
                          {isZh ? "建议改为:" : "SUGGEST:"}
                        </span>
                        {VERDICT_CHOICES.map((vc) => {
                          const vm = VERDICT_META[vc];
                          const selected =
                            activeRecord?.suggestedVerdict === vc;
                          return (
                            <button
                              key={vc}
                              type="button"
                              onClick={() =>
                                updateActiveExtra({
                                  suggestedVerdict: selected ? "" : vc,
                                })
                              }
                              className={`border px-2 py-0.5 text-[10.5px] transition-colors ${
                                isZh ? "font-sans" : "font-mono uppercase"
                              } ${
                                selected
                                  ? "rounded-[6.5px] border-[#DDD8CE] bg-white font-semibold text-ink shadow-[0_1px_2px_rgba(20,18,14,0.09)]"
                                  : "border-hairline bg-panel text-inkMuted hover:border-ink hover:text-ink"
                              }`}
                            >
                              {isZh ? vm.codeZh : vm.code}
                            </button>
                          );
                        })}
                      </div>

                      <input
                        ref={noteInputRef}
                        type="text"
                        value={activeRecord?.note ?? ""}
                        onChange={(e) =>
                          updateActiveExtra({ note: e.target.value })
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            (e.currentTarget as HTMLInputElement).blur();
                            const nextIdx = findNextIndex(
                              activeIndex,
                              records,
                              true
                            );
                            if (nextIdx !== activeIndex) {
                              setActiveIndex(nextIdx);
                              setNoteOpen(false);
                            }
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            (e.currentTarget as HTMLInputElement).blur();
                          }
                        }}
                        placeholder={
                          isZh
                            ? "补充原因，按 Enter 保存并跳至下一条（Shift+2~5 可留在本条）..."
                            : "Optional 1-line note — press Enter to save & advance..."
                        }
                        className="min-w-[260px] flex-1 border border-hairlineStrong bg-panel px-2.5 py-1 text-xs text-ink placeholder:text-inkDim focus:border-ink focus:outline-none"
                      />
                    </div>
                  )}
                </footer>
              </section>
            );
          })()
        ) : (
          <div className="mt-3 border border-hairline bg-panel p-12 text-center font-mono text-xs text-inkDim">
            {isZh ? "暂无抽检条目。" : "No sample items loaded."}
          </div>
        )
      ) : mode === "recall" ? (
        <RecallAuditPanel
          recallBenchmark={recallBenchmark}
          entities={entities}
        />
      ) : mode === "diff3" ? (
        /* CALIBRATION V3.1 (ROUND 3 SURGICAL FIXES) + V3 (ROUND 2 ANTI-0.5 HEDGING) BEFORE -> AFTER DIFF VIEW */
        <section
          aria-label={
            isZh
              ? "v3.1 定点修复与 v3 反骑墙校准对照账本"
              : "Calibration v3.1 & v3 Anti-0.5 Hedging Before/After Diff Ledger"
          }
          className="mt-2.5 flex min-h-0 flex-1 flex-col overflow-y-auto border border-hairline bg-panel"
        >
          {!calibrationV4R7.available && !calibrationV3.available && !calibrationV31.available ? (
            <div className="flex flex-1 items-center justify-center p-12 font-mono text-xs text-inkDim">
              {isZh
                ? "Calibration v4 / v3 校准日志尚未合并。"
                : "Calibration v4 / v3 diff log pending bundle merge."}
            </div>
          ) : (
            <div className="divide-y divide-hairline">
              {/* Part 00A: Calibration v4 Adversarial Reverse Miss-Dig (12 items) */}
              {calibrationV4R7.available && filteredV4Adversarial.length > 0 && (
                <div className="bg-canvas/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <h2
                      className={`text-xs font-semibold text-ink ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-[0.12em]"
                      }`}
                    >
                      <span className="mr-2 font-mono text-verdict-partial">00A</span>
                      {isZh
                        ? `v4 反向深挖实锤失准 · ≥85% 核心领袖公平核查 (${filteredV4Adversarial.length} 条)`
                        : `v4 ADVERSARIAL REVERSE MISS-DIG · ≥85% CORE LEADERS (${filteredV4Adversarial.length})`}
                    </h2>
                    <span className="font-mono text-[10px] text-inkMuted tabular-nums">
                      {isZh
                        ? `证伪 ${calibrationV4R7.summary.adversarial_verdict_counts?.refuted ?? 10} · 争议 ${calibrationV4R7.summary.adversarial_verdict_counts?.contested ?? 2} · 0% 骑墙`
                        : `REFUTED ${calibrationV4R7.summary.adversarial_verdict_counts?.refuted ?? 10} · CONTESTED ${calibrationV4R7.summary.adversarial_verdict_counts?.contested ?? 2} · 0% HEDGING`}
                    </span>
                  </div>

                  <div className="divide-y divide-hairlineSubtle border-y border-hairline">
                    {filteredV4Adversarial.map((item) => {
                      const ent = entityMap.get(item.entity_id);
                      return (
                        <div
                          key={item.id}
                          className="grid grid-cols-1 gap-3 py-3 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                        >
                          <div className="flex items-start gap-2.5 lg:col-span-3">
                            {ent && (
                              <EntityAvatar
                                entity={ent}
                                size={30}
                                ringColor={VERDICT_META[asVerdict(item.verdict)].dotHex}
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
                                <span className="border border-verdict-partialBorder bg-verdict-partialBg px-1.5 py-0.5 font-mono text-[9px] text-verdict-partial">
                                  {item.made_at}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                {item.id}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 lg:col-span-2">
                            <VerdictBadge
                              verdict={asVerdict(item.verdict)}
                              score={item.score}
                            />
                          </div>

                          <div className="lg:col-span-6">
                            <p className="text-xs font-medium leading-snug text-ink">
                              {isZh
                                ? item.claim_summary_zh
                                : cleanEnglishText(item.claim_summary_en)}
                            </p>
                          </div>

                          <div className="flex items-center lg:col-span-1 lg:justify-end">
                            <Link
                              href={withLang(`/claims/${item.id}`, lang)}
                              target="_blank"
                              className="font-mono text-[10.5px] text-inkMuted hover:text-ink"
                            >
                              {isZh ? "详情 ↗" : "View ↗"}
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Part 00B: Calibration v4 Rule R7 Anti-Truism & Non-AI Purge (68 items) */}
              {calibrationV4R7.available && filteredV4Purged.length > 0 && (
                <div className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <h2
                      className={`text-xs font-semibold text-ink ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-[0.12em]"
                      }`}
                    >
                      <span className="mr-2 font-mono text-verdict-refuted">00B</span>
                      {isZh
                        ? `v4 Rule R7 去常识与非 AI 清洗 (${filteredV4Purged.length} 条 · R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} / R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64})`
                        : `v4 RULE R7 ANTI-TRUISM & NON-AI PURGE (${filteredV4Purged.length} · R7a:${calibrationV4R7.summary.purged_by_rule.R7a ?? 4} / R7b:${calibrationV4R7.summary.purged_by_rule.R7b ?? 64})`}
                    </h2>
                    <span className="font-mono text-[10px] text-inkDim tabular-nums">
                      {isZh
                        ? `Waves 5–7: ${calibrationV4R7.summary.before_wave5_7_claims} → ${calibrationV4R7.summary.after_wave5_7_claims} (-${calibrationV4R7.summary.purge_rate_wave5_7_pct ?? 16.5}%)`
                        : `WAVES 5–7: ${calibrationV4R7.summary.before_wave5_7_claims} → ${calibrationV4R7.summary.after_wave5_7_claims} (-${calibrationV4R7.summary.purge_rate_wave5_7_pct ?? 16.5}%)`}
                    </span>
                  </div>

                  <div className="divide-y divide-hairlineSubtle border-y border-hairline">
                    {filteredV4Purged.map((item) => {
                      const ent = entityMap.get(item.entity_id);
                      return (
                        <div
                          key={item.id}
                          className="grid grid-cols-1 gap-3 py-3 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                        >
                          <div className="flex items-start gap-2.5 lg:col-span-3">
                            {ent && (
                              <EntityAvatar
                                entity={ent}
                                size={30}
                                ringColor="#C8C2B6"
                                ringWidth={1.4}
                                className="mt-0.5"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-medium text-ink">
                                  {ent
                                    ? formatEntityDisplayName(ent, lang)
                                    : item.entity_id}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                {item.id}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
                            <span className="border border-verdict-refutedBorder bg-verdict-refutedBg px-1.5 py-0.5 font-mono text-[10px] text-verdict-refuted">
                              {formatRulePill(item.rule, isZh)}
                            </span>
                            {item.old_verdict && (
                              <span className="opacity-55 line-through">
                                <VerdictBadge verdict={asVerdict(item.old_verdict)} />
                              </span>
                            )}
                          </div>

                          <div className="lg:col-span-6">
                            <p className="text-xs font-medium leading-snug text-inkMuted line-through decoration-hairlineStrong">
                              {isZh
                                ? item.claim_summary_zh
                                : cleanEnglishText(item.claim_summary_en)}
                            </p>
                            <p className="mt-1 text-[11.5px] leading-relaxed text-ink">
                              <span className="mr-1.5 font-mono text-[10px] text-verdict-refuted">
                                {isZh ? "R7 清除理由:" : "R7 PURGE:"}
                              </span>
                              {isZh
                                ? item.reason_zh
                                : cleanEnglishText(item.reason_en)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Part 00: Round 3 Surgical Fixes (Calibration v3.1 · 5 items) */}
              {calibrationV31.available && filteredV31Items.length > 0 && (
                <div className="bg-canvas/40 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <h2
                      className={`text-xs font-semibold text-ink ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-[0.12em]"
                      }`}
                    >
                      <span className="mr-2 font-mono text-ink">00</span>
                      {isZh
                        ? `第 3 轮终验定点修复 · Calibration v3.1 (${filteredV31Items.length} 条)`
                        : `ROUND 3 SURGICAL FIXES · CALIBRATION v3.1 (${filteredV31Items.length})`}
                    </h2>
                    <span className="font-mono text-[10px] text-verdict-confirmed tabular-nums">
                      {isZh
                        ? `第 3 轮盲测准确度 ${calibrationV31.summary.round3_blind_accuracy_pct.toFixed(0)}% (${calibrationV31.summary.round3_human_agreed}/${calibrationV31.summary.round3_audited}) · 5/5 意见已全部闭环`
                        : `ROUND 3 BLIND ACCURACY ${calibrationV31.summary.round3_blind_accuracy_pct.toFixed(0)}% (${calibrationV31.summary.round3_human_agreed}/${calibrationV31.summary.round3_audited}) · 5/5 CLOSED`}
                    </span>
                  </div>

                  <div className="divide-y divide-hairlineSubtle border-y border-hairline">
                    {filteredV31Items.map((entry) => {
                      if (entry.kind === "recalibrated" && entry.recal) {
                        const item = entry.recal;
                        const ent = entityMap.get(item.entity_id);
                        const flagMeta = item.round3_flag
                          ? ROUND2_FLAG_LABELS[item.round3_flag]
                          : undefined;
                        return (
                          <div
                            key={item.id}
                            className="grid grid-cols-1 gap-3 py-3 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                          >
                            <div className="flex items-start gap-2.5 lg:col-span-3">
                              {ent && (
                                <EntityAvatar
                                  entity={ent}
                                  size={30}
                                  ringColor={
                                    VERDICT_META[asVerdict(item.new_verdict)]
                                      .dotHex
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
                                  {item.round3_index && (
                                    <span
                                      data-r3-badge={item.round3_index}
                                      className="rounded-md border border-[#DCD7CD] bg-white px-1.5 py-0.5 font-sans text-[9.5px] font-semibold text-ink shadow-paper"
                                    >
                                      R3 {item.round3_index}
                                    </span>
                                  )}
                                  {flagMeta && (
                                    <span
                                      className={`border px-1 py-0.5 text-[9px] ${
                                        isZh ? "font-sans" : "font-mono"
                                      } ${flagMeta.cls}`}
                                    >
                                      {isZh
                                        ? item.round3_flag_zh || flagMeta.zh
                                        : flagMeta.en}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                  {item.id}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
                              <span className="opacity-65 line-through">
                                <VerdictBadge
                                  verdict={asVerdict(item.old_verdict)}
                                  score={item.old_score}
                                />
                              </span>
                              <span className="font-mono text-xs text-ink">
                                →
                              </span>
                              <VerdictBadge
                                verdict={asVerdict(item.new_verdict)}
                                score={item.new_score}
                              />
                            </div>

                            <div className="lg:col-span-5">
                              <p className="text-xs font-medium leading-snug text-ink">
                                {isZh
                                  ? item.claim_summary_zh
                                  : cleanEnglishText(item.claim_summary_en)}
                              </p>
                              <p className="mt-1 text-[11.5px] leading-relaxed text-inkMuted">
                                <span className="mr-1.5 font-mono text-[10px] text-ink">
                                  {isZh ? "v3.1 定点修复:" : "v3.1 FIX:"}
                                </span>
                                {isZh
                                  ? item.reason_zh
                                  : cleanEnglishText(item.reason_en)}
                              </p>
                            </div>

                            <div className="flex items-center lg:col-span-1 lg:justify-end">
                              <Link
                                href={withLang(`/claims/${item.id}`, lang)}
                                target="_blank"
                                className="font-mono text-[10.5px] text-inkMuted hover:text-ink"
                              >
                                {isZh ? "详情 ↗" : "View ↗"}
                              </Link>
                            </div>
                          </div>
                        );
                      }
                      if (entry.kind === "purged" && entry.purged) {
                        const item = entry.purged;
                        const ent = entityMap.get(item.entity_id);
                        const flagMeta = item.round3_flag
                          ? ROUND2_FLAG_LABELS[item.round3_flag]
                          : undefined;
                        return (
                          <div
                            key={item.id}
                            className="grid grid-cols-1 gap-3 py-3 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                          >
                            <div className="flex items-start gap-2.5 lg:col-span-3">
                              {ent && (
                                <EntityAvatar
                                  entity={ent}
                                  size={30}
                                  ringColor="#C8C2B6"
                                  ringWidth={1.4}
                                  className="mt-0.5"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate text-xs font-medium text-ink">
                                    {ent
                                      ? formatEntityDisplayName(ent, lang)
                                      : item.entity_id}
                                  </span>
                                  {item.round3_index && (
                                    <span
                                      data-r3-badge={item.round3_index}
                                      className="rounded-md border border-[#DCD7CD] bg-white px-1.5 py-0.5 font-sans text-[9.5px] font-semibold text-ink shadow-paper"
                                    >
                                      R3 {item.round3_index}
                                    </span>
                                  )}
                                  {flagMeta && (
                                    <span
                                      className={`border px-1 py-0.5 text-[9px] ${
                                        isZh ? "font-sans" : "font-mono"
                                      } ${flagMeta.cls}`}
                                    >
                                      {isZh
                                        ? item.round3_flag_zh || flagMeta.zh
                                        : flagMeta.en}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                  {item.id}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
                              <span className="border border-verdict-refutedBorder bg-verdict-refutedBg px-2 py-0.5 font-mono text-[10px] font-semibold text-verdict-refuted">
                                {isZh ? "R2 已清除" : "R2 PURGED"}
                              </span>
                              {item.old_verdict && (
                                <span className="font-mono text-[10px] text-inkDim line-through">
                                  {item.old_verdict}
                                </span>
                              )}
                            </div>

                            <div className="lg:col-span-6">
                              <p className="text-xs leading-snug text-inkMuted line-through decoration-hairlineStrong">
                                {isZh
                                  ? item.claim_summary_zh
                                  : cleanEnglishText(item.claim_summary_en)}
                              </p>
                              <p className="mt-1 text-[11.5px] leading-relaxed text-ink">
                                <span className="mr-1.5 font-mono text-[10px] text-verdict-refuted">
                                  {isZh ? "v3.1 清除原因:" : "v3.1 PURGE:"}
                                </span>
                                {isZh
                                  ? item.reason_zh
                                  : cleanEnglishText(item.reason_en)}
                              </p>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    })}
                  </div>
                </div>
              )}

              {/* Part A: R6 Anti-0.5 Recalibrated Verdicts */}
              {filteredV3Recalibrated.length > 0 && (
                <div className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <h2
                      className={`text-xs font-semibold text-ink ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-[0.12em]"
                      }`}
                    >
                      <span className="mr-2 font-mono text-verdict-confirmed">
                        01
                      </span>
                      {isZh
                        ? `R6 反 0.5 骑墙改判记录 (${filteredV3Recalibrated.length} 条)`
                        : `R6 ANTI-0.5 RECALIBRATIONS (${filteredV3Recalibrated.length})`}
                    </h2>
                    <span className="font-mono text-[10px] text-inkDim">
                      {isZh
                        ? "核心论点优先 · 0.5 占比由 37.5% 降至 18.0%（99 → 45）"
                        : "CORE-THESIS FIRST · 0.5 SHARE CUT 37.5% → 18.0% (99 → 45)"}
                    </span>
                  </div>

                  <div className="divide-y divide-hairlineSubtle border-y border-hairline">
                    {filteredV3Recalibrated.map((item) => {
                      const ent = entityMap.get(item.entity_id);
                      const flagMeta = item.round2_flag
                        ? ROUND2_FLAG_LABELS[item.round2_flag]
                        : undefined;
                      return (
                        <div
                          key={item.id}
                          className="grid grid-cols-1 gap-3 py-3 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                        >
                          <div className="flex items-start gap-2.5 lg:col-span-3">
                            {ent && (
                              <EntityAvatar
                                entity={ent}
                                size={30}
                                ringColor={
                                  VERDICT_META[asVerdict(item.new_verdict)]
                                    .dotHex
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
                                {item.round2_index && (
                                  <span
                                    data-r2-badge={item.round2_index}
                                    className="rounded-md border border-[#DCD7CD] bg-white px-1.5 py-0.5 font-sans text-[9.5px] font-semibold text-ink shadow-paper"
                                  >
                                    R2 {item.round2_index}
                                  </span>
                                )}
                                {flagMeta && (
                                  <span
                                    className={`border px-1 py-0.5 text-[9px] ${
                                      isZh ? "font-sans" : "font-mono"
                                    } ${flagMeta.cls}`}
                                  >
                                    {isZh
                                      ? item.round2_flag_zh || flagMeta.zh
                                      : flagMeta.en}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                {item.id}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
                            <span className="opacity-65 line-through">
                              <VerdictBadge
                                verdict={asVerdict(item.old_verdict)}
                                score={item.old_score}
                              />
                            </span>
                            <span className="font-mono text-xs text-ink">
                              →
                            </span>
                            <VerdictBadge
                              verdict={asVerdict(item.new_verdict)}
                              score={item.new_score}
                            />
                          </div>

                          <div className="lg:col-span-5">
                            <p className="text-xs font-medium leading-snug text-ink">
                              {isZh
                                ? item.claim_summary_zh
                                : cleanEnglishText(item.claim_summary_en)}
                            </p>
                            <p className="mt-1 text-[11.5px] leading-relaxed text-inkMuted">
                              <span className="mr-1.5 font-mono text-[10px] text-verdict-confirmed">
                                {isZh ? "R6 改判依据:" : "R6 RATIONALE:"}
                              </span>
                              {isZh
                                ? item.reason_zh
                                : cleanEnglishText(item.reason_en)}
                            </p>
                          </div>

                          <div className="flex items-center lg:col-span-1 lg:justify-end">
                            <Link
                              href={withLang(`/claims/${item.id}`, lang)}
                              target="_blank"
                              className="font-mono text-[10.5px] text-inkMuted hover:text-ink"
                            >
                              {isZh ? "详情 ↗" : "View ↗"}
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Part B: R1+ Residual Own-Product / Governance Purges */}
              {filteredV3Purged.length > 0 && (
                <div className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
                    <h2
                      className={`text-xs font-semibold text-ink ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-[0.12em]"
                      }`}
                    >
                      <span className="mr-2 font-mono text-verdict-refuted">
                        02
                      </span>
                      {isZh
                        ? `R1+ 残留自家产品/治理公告清除 (${filteredV3Purged.length} 条)`
                        : `R1+ OWN-PRODUCT & GOVERNANCE PURGES (${filteredV3Purged.length})`}
                    </h2>
                    <span className="font-mono text-[10px] text-inkDim">
                      {isZh
                        ? "已从 250 条公开语料库彻底移除"
                        : "REMOVED FROM PUBLIC 250-CLAIM CORPUS"}
                    </span>
                  </div>

                  <div className="divide-y divide-hairlineSubtle border-y border-hairline">
                    {filteredV3Purged.map((item) => {
                      const ent = entityMap.get(item.entity_id);
                      const flagMeta = item.round2_flag
                        ? ROUND2_FLAG_LABELS[item.round2_flag]
                        : undefined;
                      return (
                        <div
                          key={item.id}
                          className="grid grid-cols-1 gap-3 py-2.5 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                        >
                          <div className="flex items-start gap-2.5 lg:col-span-3">
                            {ent && (
                              <EntityAvatar
                                entity={ent}
                                size={26}
                                ringColor="#C8C2B6"
                                ringWidth={1.3}
                                className="mt-0.5"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-medium text-ink">
                                  {ent
                                    ? formatEntityDisplayName(ent, lang)
                                    : item.entity_id}
                                </span>
                                {item.round2_index && (
                                  <span
                                    data-r2-badge={item.round2_index}
                                    className="rounded-md border border-[#DCD7CD] bg-white px-1.5 py-0.5 font-sans text-[9.5px] font-semibold text-ink shadow-paper"
                                  >
                                    R2 {item.round2_index}
                                  </span>
                                )}
                                {flagMeta && (
                                  <span
                                    className={`border px-1 py-0.5 text-[9px] ${
                                      isZh ? "font-sans" : "font-mono"
                                    } ${flagMeta.cls}`}
                                  >
                                    {isZh
                                      ? item.round2_flag_zh || flagMeta.zh
                                      : flagMeta.en}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                {item.id}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
                            <span className="border border-verdict-refutedBorder bg-verdict-refutedBg px-2 py-0.5 font-mono text-[10px] font-semibold text-verdict-refuted">
                              {isZh ? "R1+ 已清除" : "R1+ PURGED"}
                            </span>
                            {item.old_verdict && (
                              <span className="font-mono text-[10px] text-inkDim line-through">
                                {item.old_verdict}
                              </span>
                            )}
                          </div>

                          <div className="lg:col-span-6">
                            <p className="text-xs leading-snug text-inkMuted line-through decoration-hairlineStrong">
                              {isZh
                                ? item.claim_summary_zh
                                : cleanEnglishText(item.claim_summary_en)}
                            </p>
                            <p className="mt-1 text-[11.5px] leading-relaxed text-ink">
                              <span className="mr-1.5 font-mono text-[10px] text-verdict-refuted">
                                {isZh ? "清除原因:" : "PURGE REASON:"}
                              </span>
                              {isZh
                                ? item.reason_zh
                                : cleanEnglishText(item.reason_en)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredV3Recalibrated.length === 0 &&
                filteredV3Purged.length === 0 && (
                  <div className="p-12 text-center font-mono text-xs text-inkDim">
                    {isZh
                      ? "当前筛选条件下暂无变动记录。"
                      : "No diff entries match this filter."}
                  </div>
                )}
            </div>
          )}
        </section>
      ) : (
        /* ROUND 1 CALIBRATION V2 BEFORE -> AFTER DIFF VIEW */
        <section
          aria-label={
            isZh
              ? "第 1 轮历史清洗与改判对照账本 (Calibration v2)"
              : "Round 1 Calibration v2 Before/After Diff Ledger"
          }
          className="mt-2.5 flex min-h-0 flex-1 flex-col overflow-y-auto border border-hairline bg-panel"
        >
          {!calibrationV2.available ? (
            <div className="flex flex-1 items-center justify-center p-12 font-mono text-xs text-inkDim">
              {isZh
                ? "Calibration v2 清洗日志尚未合并。"
                : "Calibration v2 diff log pending bundle merge."}
            </div>
          ) : (
            <div className="divide-y divide-hairline">
              {/* Part A: Recalibrated Verdicts */}
              {filteredV2Recalibrated.length > 0 && (
                <div className="p-4">
                  <div className="flex items-center justify-between pb-3">
                    <h2
                      className={`text-xs font-semibold text-ink ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-[0.12em]"
                      }`}
                    >
                      <span className="mr-2 font-mono text-verdict-partial">
                        01
                      </span>
                      {isZh
                        ? `结论改判记录 (${filteredV2Recalibrated.length} 条)`
                        : `RECALIBRATED VERDICTS (${filteredV2Recalibrated.length})`}
                    </h2>
                    <span className="font-mono text-[10px] text-inkDim">
                      {isZh
                        ? "遵循 R4 语境本意 · R5 反权威崇拜 / 反和稀泥"
                        : "R4 CONTEXTUAL INTENT · R5 ADVERSARIAL CRITIC"}
                    </span>
                  </div>

                  <div className="divide-y divide-hairlineSubtle border-y border-hairline">
                    {filteredV2Recalibrated.map((item) => {
                      const ent = entityMap.get(item.entity_id);
                      const r1Num = round1IndexMap.get(item.id);
                      return (
                        <div
                          key={item.id}
                          className="grid grid-cols-1 gap-3 py-3 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                        >
                          <div className="flex items-start gap-2.5 lg:col-span-3">
                            {ent && (
                              <EntityAvatar
                                entity={ent}
                                size={30}
                                ringColor={
                                  VERDICT_META[asVerdict(item.new_verdict)]
                                    .dotHex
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
                                {r1Num && (
                                  <span className="rounded-md border border-[#DCD7CD] bg-white px-1.5 py-0.5 font-sans text-[9px] font-semibold text-ink shadow-paper">
                                    R1 #{String(r1Num).padStart(2, "0")}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                {item.id}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
                            <span className="opacity-65 line-through">
                              <VerdictBadge
                                verdict={asVerdict(item.old_verdict)}
                                score={item.old_score}
                              />
                            </span>
                            <span className="font-mono text-xs text-ink">
                              →
                            </span>
                            <VerdictBadge
                              verdict={asVerdict(item.new_verdict)}
                              score={item.new_score}
                            />
                          </div>

                          <div className="lg:col-span-5">
                            <p className="text-xs font-medium leading-snug text-ink">
                              {isZh
                                ? item.claim_summary_zh
                                : cleanEnglishText(item.claim_summary_en)}
                            </p>
                            <p className="mt-1 text-[11.5px] leading-relaxed text-inkMuted">
                              <span className="mr-1.5 font-mono text-[10px] text-verdict-partial">
                                {isZh ? "改判依据:" : "RATIONALE:"}
                              </span>
                              {isZh
                                ? item.reason_zh
                                : cleanEnglishText(item.reason_en)}
                            </p>
                          </div>

                          <div className="flex items-center lg:col-span-1 lg:justify-end">
                            <Link
                              href={withLang(`/claims/${item.id}`, lang)}
                              target="_blank"
                              className="font-mono text-[10.5px] text-inkMuted hover:text-ink"
                            >
                              {isZh ? "详情 ↗" : "View ↗"}
                            </Link>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Part B: Purged Claims */}
              {filteredV2Purged.length > 0 && (
                <div className="p-4">
                  <div className="flex items-center justify-between pb-3">
                    <h2
                      className={`text-xs font-semibold text-ink ${
                        isZh
                          ? "font-sans tracking-wide"
                          : "font-mono uppercase tracking-[0.12em]"
                      }`}
                    >
                      <span className="mr-2 font-mono text-verdict-refuted">
                        02
                      </span>
                      {isZh
                        ? `已清除 PR / 无法证伪水贴 (${filteredV2Purged.length} 条)`
                        : `PURGED PR & UNFALSIFIABLE ENTRIES (${filteredV2Purged.length})`}
                    </h2>
                    <span className="font-mono text-[10px] text-inkDim">
                      {isZh
                        ? "已从公开主榜与四层库彻底移除"
                        : "REMOVED FROM PUBLIC BUNDLE & SCORECARDS"}
                    </span>
                  </div>

                  <div className="divide-y divide-hairlineSubtle border-y border-hairline">
                    {filteredV2Purged.map((item) => {
                      const ent = entityMap.get(item.entity_id);
                      const r1Num = round1IndexMap.get(item.id);
                      return (
                        <div
                          key={item.id}
                          className="grid grid-cols-1 gap-3 py-2.5 transition-colors hover:bg-hover/60 lg:grid-cols-12 lg:items-start lg:px-2"
                        >
                          <div className="flex items-start gap-2.5 lg:col-span-3">
                            {ent && (
                              <EntityAvatar
                                entity={ent}
                                size={26}
                                ringColor="#C8C2B6"
                                ringWidth={1.3}
                                className="mt-0.5"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-xs font-medium text-ink">
                                  {ent
                                    ? formatEntityDisplayName(ent, lang)
                                    : item.entity_id}
                                </span>
                                {r1Num && (
                                  <span className="rounded-md border border-[#DCD7CD] bg-white px-1.5 py-0.5 font-sans text-[9px] font-semibold text-ink shadow-paper">
                                    R1 #{String(r1Num).padStart(2, "0")}
                                  </span>
                                )}
                              </div>
                              <div className="mt-0.5 truncate font-mono text-[10px] text-inkDim">
                                {item.id}
                              </div>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 lg:col-span-3">
                            <span className="border border-verdict-refutedBorder bg-verdict-refutedBg px-2 py-0.5 font-mono text-[10px] text-verdict-refuted">
                              {formatRulePill(item.rule, isZh)}
                            </span>
                            {item.old_verdict && (
                              <span className="font-mono text-[10px] text-inkDim line-through">
                                {item.old_verdict}
                              </span>
                            )}
                          </div>

                          <div className="lg:col-span-6">
                            <p className="text-xs leading-snug text-inkMuted line-through decoration-hairlineStrong">
                              {isZh
                                ? item.claim_summary_zh
                                : cleanEnglishText(item.claim_summary_en)}
                            </p>
                            <p className="mt-1 text-[11.5px] leading-relaxed text-ink">
                              <span className="mr-1.5 font-mono text-[10px] text-verdict-refuted">
                                {isZh ? "清除原因:" : "PURGE REASON:"}
                              </span>
                              {isZh
                                ? item.reason_zh
                                : cleanEnglishText(item.reason_en)}
                            </p>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {filteredV2Recalibrated.length === 0 &&
                filteredV2Purged.length === 0 && (
                  <div className="p-12 text-center font-mono text-xs text-inkDim">
                    {isZh
                      ? "当前筛选条件下暂无变动记录。"
                      : "No diff entries match this filter."}
                  </div>
                )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
