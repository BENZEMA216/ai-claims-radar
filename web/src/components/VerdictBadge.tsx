"use client";

import React from "react";
import { useLanguage } from "./LanguageProvider";
import { VERDICT_META } from "@/lib/i18n";
import type { Lang, Verdict } from "@/lib/types";

interface VerdictBadgeProps {
  verdict: Verdict | null | undefined;
  score?: number | null;
  compact?: boolean;
  lang?: Lang;
}

export function VerdictBadge({
  verdict,
  score,
  compact = false,
  lang: langOverride,
}: VerdictBadgeProps) {
  const { lang: ctxLang } = useLanguage();
  const lang = langOverride ?? ctxLang;
  const isZh = lang === "zh";
  const key: Verdict = verdict ?? "pending";
  const meta = VERDICT_META[key];

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-sans text-[11px] font-medium leading-tight whitespace-nowrap ${meta.bgClass} ${meta.borderClass} ${meta.textClass}`}
    >
      <span
        className="inline-block h-1.5 w-1.5 shrink-0 rounded-full"
        style={{ backgroundColor: meta.dotHex }}
        aria-hidden="true"
      />
      <span>{isZh ? meta.codeZh : meta.en}</span>
      {!compact && score !== undefined && score !== null && (
        <span className="border-l border-current/25 pl-1.5 opacity-85 tabular-nums">
          {score.toFixed(1)}
        </span>
      )}
    </span>
  );
}
