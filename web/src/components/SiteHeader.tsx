"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandLogo } from "./BrandLogo";
import { useLanguage, withLang } from "./LanguageProvider";
import type { DatasetMetadata } from "@/lib/types";

interface SiteHeaderProps {
  metadata: DatasetMetadata;
}

export function SiteHeader({ metadata: _metadata }: SiteHeaderProps) {
  const pathname = usePathname();
  const { lang, setLang } = useLanguage();
  const isZh = lang === "zh";

  const navItems = [
    { href: "/", label: isZh ? "图表" : "Chart" },
    { href: "/topics", label: isZh ? "议题" : "Topics" },
    { href: "/deadlines", label: isZh ? "节点" : "Deadlines" },
    { href: "/directory", label: isZh ? "名录" : "Directory" },
  ];

  return (
    <header className="sticky top-0 z-40 bg-canvas/95 backdrop-blur-sm">
      <div className="mx-auto flex h-11 max-w-[1440px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Link href={withLang("/", lang)} className="group flex items-center">
          <BrandLogo />
        </Link>

        <div className="flex items-center gap-4 sm:gap-5">
          <nav
            aria-label={isZh ? "主导航" : "Primary"}
            className="flex items-center gap-1 sm:gap-2"
          >
            {navItems.map((item) => {
              const isActive =
                item.href === "/"
                  ? pathname === "/" || pathname === ""
                  : pathname.startsWith(item.href);
              return (
                <Link
                  key={item.href}
                  href={withLang(item.href, lang)}
                  className={`px-2 py-1 font-sans text-[12.5px] transition-colors sm:px-2.5 ${
                    isActive
                      ? "font-semibold text-ink"
                      : "font-normal text-inkMuted hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          {/* Whisper-Quiet Text EN / 中文 Toggle (Zero Black Boxes!) */}
          <div
            className="inline-flex shrink-0 items-center gap-1 font-sans text-[12px] select-none"
            role="group"
            aria-label="Language switch"
          >
            <button
              type="button"
              onClick={() => setLang("en")}
              aria-pressed={lang === "en"}
              data-lang-toggle="en"
              className={`px-1 py-0.5 transition-colors ${
                lang === "en"
                  ? "font-semibold text-ink"
                  : "font-normal text-inkDim hover:text-ink"
              }`}
            >
              EN
            </button>
            <span className="text-hairlineStrong" aria-hidden="true">
              /
            </span>
            <button
              type="button"
              onClick={() => setLang("zh")}
              aria-pressed={lang === "zh"}
              data-lang-toggle="zh"
              className={`px-1 py-0.5 transition-colors ${
                lang === "zh"
                  ? "font-semibold text-ink"
                  : "font-normal text-inkDim hover:text-ink"
              }`}
            >
              中文
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
