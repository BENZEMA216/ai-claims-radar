export type SampleTier = "core" | "mid" | "early";
export type SampleScope = "core10" | "qual5" | "all";

export const CORE_SAMPLE_THRESHOLD = 10;
export const MID_SAMPLE_THRESHOLD = 5;

export function getSampleTier(resolvedCount: number): SampleTier {
  if (resolvedCount >= CORE_SAMPLE_THRESHOLD) return "core";
  if (resolvedCount >= MID_SAMPLE_THRESHOLD) return "mid";
  return "early";
}

export function sampleTierRank(tier: SampleTier): number {
  if (tier === "core") return 0;
  if (tier === "mid") return 1;
  return 2;
}

export interface SampleTierVisualStyle {
  tier: SampleTier;
  ringStyle: "solid" | "dashed" | "dotted";
  iconSizeNormal: number;
  iconSizeDense: number;
  baseOpacity: number;
  labelColor: string;
  subLabelColor: string;
  frameColor: string;
  badgeClass: string;
}

/**
 * Editorial circular 3-tier sample-confidence styling (v22):
 * Pure scale + opacity + subtle typographic weight (ZERO black or dashed rings!).
 */
export const SAMPLE_TIER_VISUALS: Record<SampleTier, SampleTierVisualStyle> = {
  core: {
    tier: "core",
    ringStyle: "solid",
    iconSizeNormal: 46,
    iconSizeDense: 34,
    baseOpacity: 1.0,
    labelColor: "#181715",
    subLabelColor: "#A0988C",
    frameColor: "rgba(24, 20, 14, 0.085)",
    badgeClass: "border-[#DDD8CE] bg-white font-semibold text-ink shadow-paper",
  },
  mid: {
    tier: "mid",
    ringStyle: "solid",
    iconSizeNormal: 38,
    iconSizeDense: 27,
    baseOpacity: 0.9,
    labelColor: "#2C2A26",
    subLabelColor: "#A0988C",
    frameColor: "rgba(24, 20, 14, 0.08)",
    badgeClass: "border-hairline bg-canvas text-inkMuted",
  },
  early: {
    tier: "early",
    ringStyle: "solid",
    iconSizeNormal: 24,
    iconSizeDense: 22,
    baseOpacity: 0.48,
    labelColor: "#8A8479",
    subLabelColor: "#ABA498",
    frameColor: "rgba(24, 20, 14, 0.07)",
    badgeClass: "border-hairlineSubtle bg-canvas text-inkDim",
  },
};

/**
 * Refined editorial ink palette for accuracy numbers directly beneath circular portraits:
 * ≥70% deep forest green, 50%–69% warm archival stone, <50% editorial terracotta.
 */
export function editorialAccuracyInk(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) return "#9E9589";
  const pct = Math.round(rate * 100);
  if (pct >= 70) return "#1F6A4A";
  if (pct >= 50) return "#686259";
  return "#B9382C";
}

export function formatSampleTierDossierBadge(
  resolved: number,
  isZh: boolean
): string {
  const tier = getSampleTier(resolved);
  if (tier === "core") {
    return isZh ? `稳健核心 · N≥10` : `Core · N≥10`;
  }
  if (tier === "mid") {
    return isZh ? `中等样本 · 5–9` : `Mid · 5–9`;
  }
  return isZh ? `早期样本 · N<5` : `Early · N<5`;
}

export function formatSampleTierCompactBadge(
  resolved: number,
  isZh: boolean
): string {
  const tier = getSampleTier(resolved);
  if (tier === "core") return isZh ? "核心 ≥10" : "Core ≥10";
  if (tier === "mid") return isZh ? "中等 5–9" : "Mid 5–9";
  return isZh ? "早期 <5" : "Early <5";
}
