"use client";

import React, { useState } from "react";
import Link from "next/link";
import { BrandLogo } from "./BrandLogo";
import { useLanguage, withLang } from "./LanguageProvider";
import { withBasePath } from "@/lib/basePath";
import type { DatasetMetadata } from "@/lib/types";

interface SiteFooterProps {
  metadata: DatasetMetadata;
}

export function SiteFooter({ metadata }: SiteFooterProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";
  const [leadCopied, setLeadCopied] = useState(false);

  const handleCopyLeadTemplate = async () => {
    const template = JSON.stringify(
      {
        submission_type: "new_claim_or_counter_evidence",
        speaker_or_lab: "",
        made_at: "YYYY-MM-DD",
        primary_source_url: "https://...",
        verbatim_quote: "",
        evidence_or_notes: "",
      },
      null,
      2
    );
    try {
      await navigator.clipboard.writeText(template);
    } catch {
      // ignore
    }
    setLeadCopied(true);
    setTimeout(() => setLeadCopied(false), 2400);
  };

  return (
    <footer className="mt-2 border-t border-hairlineSubtle bg-canvas">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-x-5 gap-y-1.5 px-4 py-2.5 font-sans text-[11px] text-inkDim sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 tabular-nums">
          <BrandLogo variant="compact" />
          <span className="text-hairlineStrong">·</span>
          <span>
            {isZh
              ? `2022–2026 · ${metadata.total_claims} 条逐字核验观点 · 基准日 ${metadata.as_of_date}`
              : `2022–2026 · ${metadata.total_claims} verbatim-verified claims · As of ${metadata.as_of_date}`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
          <Link
            href={withLang("/methodology", lang)}
            className="transition-colors hover:text-ink"
          >
            {isZh ? "方法论与覆盖账本" : "Methodology"}
          </Link>
          <a
            href={withBasePath("/llms.txt")}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-[10.5px] transition-colors hover:text-ink"
          >
            /llms.txt
          </a>
          <a
            href={withBasePath("/api/claims.json")}
            target="_blank"
            rel="noreferrer"
            className="hidden font-mono text-[10.5px] transition-colors hover:text-ink md:inline"
          >
            /api/claims.json
          </a>
          <button
            type="button"
            onClick={handleCopyLeadTemplate}
            className="text-inkMuted underline decoration-hairlineStrong underline-offset-4 transition-colors hover:text-ink hover:decoration-ink"
          >
            {leadCopied
              ? isZh
                ? "线索模板已复制 ✓"
                : "Lead Template Copied ✓"
              : isZh
              ? "提交证据线索"
              : "Submit Evidence"}
          </button>
        </div>
      </div>
    </footer>
  );
}
