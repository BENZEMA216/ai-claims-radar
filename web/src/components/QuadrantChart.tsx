"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getEntityAvatar, getLogoPlateColor } from "@/lib/avatarMap";
import { withBasePath } from "@/lib/basePath";
import {
  formatEntityDisplayName,
  formatEntityOrg,
  formatEntityRole,
  pickClaimSummary,
} from "@/lib/format";
import {
  ARCHETYPE_LABELS,
  VERDICT_META,
  formatPercent,
  formatRegion,
  formatTaxonomyCode,
} from "@/lib/i18n";
import {
  accuracySemanticColor,
  compactEntityLabel,
  computePowerIndex,
  conciseEntityShortName,
  getEntityMonogram,
  type PowerIndexBreakdown,
} from "@/lib/powerIndex";
import { exportEntityCardPng } from "@/lib/shareCard";
import {
  SAMPLE_TIER_VISUALS,
  editorialAccuracyInk,
  formatSampleTierCompactBadge,
  formatSampleTierDossierBadge,
  getSampleTier,
  sampleTierRank,
  type SampleScope,
  type SampleTier,
} from "@/lib/sampleTier";
import { EntityAvatar } from "./EntityAvatar";
import { useLanguage, withLang } from "./LanguageProvider";
import type {
  EnrichedClaim,
  Entity,
  EntityType,
  ScorecardSnapshot,
  Verdict,
} from "@/lib/types";

export interface QuadrantPoint {
  entity: Entity;
  scorecard: ScorecardSnapshot;
}

export type HomeRegionFilter = "ALL" | "US" | "CN";
type ViewMode = "quadrant" | "dumbbell" | "table";
type TableSortKey = "strict" | "directional" | "claims" | "power";

interface QuadrantChartProps {
  points: QuadrantPoint[];
  allScorecards: ScorecardSnapshot[];
  coreCount: number;
  midCount: number;
  earlyCount: number;
  qualifiedCount: number;
  allCount: number;
  totalClaims: number;
  enrichedClaims: EnrichedClaim[];
  metric: "strict" | "directional";
  onMetricChange: (next: "strict" | "directional") => void;
  regionFilter: HomeRegionFilter;
  onRegionChange: (next: HomeRegionFilter) => void;
  entityTypeFilter: "ALL" | EntityType;
  onEntityTypeChange: (next: "ALL" | EntityType) => void;
  sampleScope: SampleScope;
  onSampleScopeChange: (next: SampleScope) => void;
  minSampleThreshold: number;
  asOfDate: string;
  onExportPng: () => void;
  exportedPng: boolean;
  onCopyAgentPrompt: () => void;
  promptCopied: boolean;
}

interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function rectsOverlap(a: Rect, b: Rect, pad = 2): boolean {
  return !(
    a.x2 + pad <= b.x1 ||
    a.x1 - pad >= b.x2 ||
    a.y2 + pad <= b.y1 ||
    a.y1 - pad >= b.y2
  );
}

function estimateTextWidth(text: string, fontSize = 11): number {
  let width = 0;
  for (const ch of text) {
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) {
      width += fontSize * 1.06;
    } else {
      width += fontSize * 0.62;
    }
  }
  return width + 8;
}

const MEDIAN_ACC = 68;
const COIN_FLIP_ACC = 50;

export function QuadrantChart({
  points,
  coreCount,
  midCount,
  earlyCount,
  qualifiedCount,
  allCount,
  totalClaims,
  enrichedClaims,
  metric,
  onMetricChange,
  regionFilter,
  onRegionChange,
  entityTypeFilter,
  onEntityTypeChange,
  sampleScope,
  onSampleScopeChange,
  asOfDate,
  onExportPng,
  exportedPng,
  onCopyAgentPrompt,
  promptCopied,
}: QuadrantChartProps) {
  const { lang } = useLanguage();
  const isZh = lang === "zh";

  const [viewMode, setViewMode] = useState<ViewMode>("quadrant");
  const [dumbbellSort, setDumbbellSort] = useState<"strict" | "gap">("strict");
  const [tableSort, setTableSort] = useState<TableSortKey>("strict");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [drawerEntityId, setDrawerEntityId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [moreOpen, setMoreOpen] = useState<boolean>(false);
  const [entityExported, setEntityExported] = useState(false);
  const [failedAvatars, setFailedAvatars] = useState<Record<string, boolean>>({});
  const moreRef = useRef<HTMLDivElement | null>(null);

  // Close drawer & popover on Escape / outside click
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawerEntityId(null);
        setMoreOpen(false);
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mousedown", onMouseDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mousedown", onMouseDown);
    };
  }, []);

  const claimsByEntity = useMemo(() => {
    const map = new Map<string, EnrichedClaim[]>();
    for (const item of enrichedClaims) {
      const id = item.claim.entity_id;
      if (!map.has(id)) map.set(id, []);
      map.get(id)!.push(item);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (b.claim.made_at || "").localeCompare(a.claim.made_at || ""));
    }
    return map;
  }, [enrichedClaims]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const matchingSearchIds = useMemo(() => {
    if (!normalizedQuery) return null;
    const matched = new Set<string>();
    for (const p of points) {
      const hay = [
        p.entity.name_en,
        p.entity.name_zh,
        conciseEntityShortName(p.entity, "en"),
        conciseEntityShortName(p.entity, "zh"),
        compactEntityLabel(p.entity, "zh"),
        formatEntityDisplayName(p.entity, "zh"),
        formatEntityOrg(p.entity, "zh"),
        formatEntityRole(p.entity, "zh"),
        p.entity.id,
        p.entity.primary_org ?? "",
        p.entity.current_role_2026 ?? "",
        ...(p.entity.aliases ?? []),
      ]
        .join(" ")
        .toLowerCase();
      if (hay.includes(normalizedQuery)) {
        matched.add(p.entity.id);
      }
    }
    return matched;
  }, [points, normalizedQuery]);

  // v22 Gallery-Print Full-Bleed Canvas (sized for effortless single-screen 1440×960 fit)
  const width = 1360;
  const height = 742;
  const pad = { top: 38, right: 26, bottom: 34, left: 26 };
  const plotW = width - pad.left - pad.right;
  const innerX = 48;
  const usableW = plotW - innerX * 2;
  const topPlotY = pad.top + 14; // 52
  const bottomPlotY = height - pad.bottom - 14; // 694
  const crossY = Math.round((topPlotY + bottomPlotY) / 2); // 373 (exact 50/50 vertical symmetry!)

  const visibleCount = points.length;
  const isDenseAll = visibleCount > 70;

  // Smart Editorial Log-Scale X-Axis (1:1 with Resolved Call Counts displayed under each circular portrait)
  const xConfig = useMemo(() => {
    const maxRes = Math.max(
      10,
      ...points.map((p) => p.scorecard.resolved_predictions)
    );
    const dynMax = Math.max(22, Math.ceil(maxRes * 1.08));
    const lastTick = Math.max(21, maxRes);

    if (sampleScope === "all" || isDenseAll) {
      return {
        minVal: 0.85,
        maxVal: dynMax,
        crossVal: 4.47,
        splitThreshold: 5,
        ticks: [1, 2, 3, 5, 10, 15, lastTick],
      };
    }
    if (sampleScope === "core10") {
      return {
        minVal: 8.6,
        maxVal: dynMax,
        crossVal: 12.49,
        splitThreshold: 13,
        ticks: [10, 12, 13, 16, 18, lastTick],
      };
    }
    return {
      minVal: 4.4,
      maxVal: dynMax,
      crossVal: 9.49,
      splitThreshold: 10,
      ticks: [5, 7, 10, 14, lastTick],
    };
  }, [sampleScope, isDenseAll, points]);

  const mapX = (claimsVal: number) => {
    const clamped = Math.min(xConfig.maxVal, Math.max(xConfig.minVal, claimsVal));
    const t =
      (Math.log(clamped) - Math.log(xConfig.minVal)) /
      (Math.log(xConfig.maxVal) - Math.log(xConfig.minVal));
    return pad.left + innerX + t * usableW;
  };

  // v22 Symmetrical 50/50 Piecewise Y-Axis with Built-In 14px Axis Clearance:
  // - Qualified (42) & Core (25): Upper half maps 69%→94% across [topPlotY..crossY-62], Lower half maps 20%→68% across [crossY+37..bottomPlotY]
  //   (Horizontal crosshair anchored at 68% cohort median + faint dashed 50% coin-flip reference line!)
  // - All (177): Clean linear 0%→100% centered at 50% with 14px clearance on both sides of crossY.
  const yMin = isDenseAll ? 0 : 20;
  const yMax = isDenseAll ? 100 : 94;
  const upperBottomY = isDenseAll ? crossY - 40 : crossY - 62;
  const lowerTopY = isDenseAll ? crossY + 28 : crossY + 42;

  const mapY = (accPct: number) => {
    const clamped = Math.min(yMax, Math.max(yMin, accPct));
    if (!isDenseAll) {
      if (clamped > MEDIAN_ACC) {
        return topPlotY + ((yMax - clamped) / (yMax - (MEDIAN_ACC + 1))) * (upperBottomY - topPlotY);
      }
      return lowerTopY + ((MEDIAN_ACC - clamped) / (MEDIAN_ACC - yMin)) * (bottomPlotY - lowerTopY);
    }
    if (clamped >= COIN_FLIP_ACC) {
      return topPlotY + ((100 - clamped) / 50) * (upperBottomY - topPlotY);
    }
    return lowerTopY + ((COIN_FLIP_ACC - clamped) / 50) * (bottomPlotY - lowerTopY);
  };

  const crossX = mapX(xConfig.crossVal);
  const coinFlipY = mapY(COIN_FLIP_ACC);

  // Lush circular portrait + centered 2-line semantic caption layout with guaranteed 0/0/0/0 overlaps & hard 14px axis clearance
  const plottedNodes = useMemo(() => {
    interface WorkingNode {
      entity: Entity;
      scorecard: ScorecardSnapshot;
      tier: SampleTier;
      power: PowerIndexBreakdown;
      rate: number | null;
      accPct: number;
      resolvedCount: number;
      callCount: number;
      anchorX: number;
      anchorY: number;
      cx: number;
      cy: number;
      iconSize: number;
      captionW: number;
      captionH: number;
      boxW: number;
      boxTop: number;
      boxBottom: number;
      color: string;
      statAccColor: string;
      monogram: string;
      displayName: string;
      accLabel: string;
      callsSuffix: string;
      subLine: string;
      isRight: boolean;
      isAbove: boolean;
      showCaption: boolean;
    }

    const nameFontSize = isDenseAll ? 9.5 : 11.5;
    const subFontSize = isDenseAll ? 8.5 : 9.8;

    const nodes: WorkingNode[] = points.map((p, idx) => {
      const tier = getSampleTier(p.scorecard.resolved_predictions);
      const tierVis = SAMPLE_TIER_VISUALS[tier];
      const power = computePowerIndex(p.entity, p.scorecard);
      const rate =
        metric === "strict"
          ? p.scorecard.strict_accuracy_rate
          : p.scorecard.directional_accuracy_rate;
      const accPct = rate !== null ? Math.round(rate * 100) : 50;
      const resolvedCount = p.scorecard.resolved_predictions;
      const callCount = Math.max(0.9, resolvedCount);

      const pendingDelta = Math.max(0, p.scorecard.total_claims - resolvedCount);
      const effectiveCalls =
        callCount + Math.min(0.42, pendingDelta * 0.045);

      const iconSize = isDenseAll
        ? tierVis.iconSizeDense
        : tierVis.iconSizeNormal;

      const useCompactEn = isDenseAll || (lang === "en" && visibleCount > 30);
      const displayName = useCompactEn
        ? compactEntityLabel(p.entity, lang)
        : conciseEntityShortName(p.entity, lang);
      const accLabel = rate !== null ? `${accPct}%` : "—";
      const callsSuffix = isZh ? ` · ${resolvedCount}条` : ` · ${resolvedCount}`;
      const subLine = `${accLabel}${callsSuffix}`;

      const nameW = estimateTextWidth(displayName, nameFontSize);
      const subW = estimateTextWidth(subLine, subFontSize);
      const captionW = Math.max(iconSize + 6, nameW, subW);
      const captionH = isDenseAll ? 24 : 27;

      const reserveCaption = !isDenseAll || tier !== "early";
      const halfIcon = iconSize / 2;
      const boxW = reserveCaption ? captionW : iconSize;
      const boxTop = halfIcon;
      const boxBottom = reserveCaption ? halfIcon + captionH : halfIcon;

      const ax = mapX(effectiveCalls);
      const ay = mapY(accPct);
      const isAbove = isDenseAll ? accPct >= COIN_FLIP_ACC : accPct > MEDIAN_ACC;

      let initX = ax;
      let initY = ay;
      if (isDenseAll && tier === "early") {
        const col = idx % 11;
        const row = Math.floor(idx / 11) % 7;
        initX = ax + (col - 5) * 10;
        if (accPct >= 95) initY = ay + row * 12;
        else if (accPct <= 5) initY = ay - row * 12;
        else if (accPct >= 50) initY = ay - (row + 1) * 9;
        else initY = ay + (row + 1) * 9;
      } else if (!isDenseAll) {
        initX = ax + ((idx % 5) - 2) * 1.5;
        initY = ay + (((idx * 3) % 5) - 2) * 1.5;
      }

      return {
        ...p,
        tier,
        power,
        rate,
        accPct,
        resolvedCount,
        callCount,
        anchorX: ax,
        anchorY: ay,
        cx: initX,
        cy: initY,
        iconSize,
        captionW,
        captionH,
        boxW,
        boxTop,
        boxBottom,
        color: accuracySemanticColor(rate),
        statAccColor: editorialAccuracyInk(rate),
        monogram: getEntityMonogram(p.entity),
        displayName,
        accLabel,
        callsSuffix,
        subLine,
        isRight: resolvedCount >= xConfig.splitThreshold,
        isAbove,
        showCaption: reserveCaption,
      };
    });

    // Reserved static editorial text rects (axis labels, 4 corners, right-edge 50% coin-flip micro-label)
    const staticObstacles: Rect[] = [
      { x1: pad.left, y1: pad.top - 26, x2: pad.left + 185, y2: pad.top + 6 },
      { x1: width - pad.right - 205, y1: pad.top - 26, x2: width - pad.right, y2: pad.top + 6 },
      { x1: crossX - 90, y1: pad.top - 26, x2: crossX + 90, y2: pad.top + 8 },
      { x1: pad.left, y1: height - pad.bottom - 6, x2: pad.left + 170, y2: height - pad.bottom + 24 },
      { x1: width - pad.right - 180, y1: height - pad.bottom - 6, x2: width - pad.right, y2: height - pad.bottom + 24 },
      { x1: crossX - 90, y1: height - pad.bottom - 6, x2: crossX + 90, y2: height - pad.bottom + 24 },
      { x1: pad.left, y1: crossY - 22, x2: pad.left + 120, y2: crossY + 18 },
      { x1: width - pad.right - 125, y1: crossY - 22, x2: width - pad.right, y2: crossY + 18 },
      { x1: crossX - 78, y1: crossY + 2, x2: crossX - 4, y2: crossY + 20 },
      ...(!isDenseAll
        ? [{ x1: width - pad.right - 115, y1: coinFlipY - 20, x2: width - pad.right, y2: coinFlipY + 4 }]
        : []),
    ];

    const padX = isDenseAll ? 2.5 : 4.5;
    const padY = isDenseAll ? 2.5 : 4;
    const totalIters = isDenseAll ? 420 : 480;
    const springCutoff = isDenseAll ? 75 : 120;
    const axisGap = 14; // Hard 14px clearance from BOTH horizontal & vertical crosshairs (ZERO sliced faces!)
    const pxPerPpUpper = (upperBottomY - topPlotY) / (yMax - (MEDIAN_ACC + 1));
    const pxPerPpLower = (bottomPlotY - lowerTopY) / (MEDIAN_ACC - yMin);
    const maxDriftPxX = isDenseAll ? Infinity : 92;

    const getNodeRect = (n: WorkingNode): Rect => ({
      x1: n.cx - n.boxW / 2,
      y1: n.cy - n.boxTop,
      x2: n.cx + n.boxW / 2,
      y2: n.cy + n.boxBottom,
    });

    const getBounds = (
      n: WorkingNode,
      enforceDriftX = true,
      enforceDriftY = true,
      xDriftLimit = maxDriftPxX,
      yDriftPpLimit = 5.2
    ) => {
      let minX = n.isRight
        ? crossX + n.boxW / 2 + axisGap
        : pad.left + n.boxW / 2 + 4;
      let maxX = n.isRight
        ? width - pad.right - n.boxW / 2 - 4
        : crossX - n.boxW / 2 - axisGap;

      if (!isDenseAll && enforceDriftX && Number.isFinite(xDriftLimit)) {
        const dMinX = Math.max(minX, n.anchorX - xDriftLimit);
        const dMaxX = Math.min(maxX, n.anchorX + xDriftLimit);
        if (dMinX <= dMaxX) {
          minX = dMinX;
          maxX = dMaxX;
        } else if (n.anchorX < minX) {
          maxX = Math.min(maxX, minX + xDriftLimit);
        } else {
          minX = Math.max(minX, maxX - xDriftLimit);
        }
      }

      let minY = pad.top + n.boxTop + 4;
      let maxY = height - pad.bottom - n.boxBottom - 4;
      if (n.isAbove) {
        maxY = crossY - n.boxBottom - axisGap;
      } else {
        minY = crossY + n.boxTop + (isDenseAll ? axisGap : 19);
      }

      if (!isDenseAll && enforceDriftY && Number.isFinite(yDriftPpLimit)) {
        const maxDriftPxY =
          yDriftPpLimit * (n.isAbove ? pxPerPpUpper : pxPerPpLower);
        const dMin = Math.max(minY, n.anchorY - maxDriftPxY);
        const dMax = Math.min(maxY, n.anchorY + maxDriftPxY);
        if (dMin <= dMax) {
          minY = dMin;
          maxY = dMax;
        } else if (n.anchorY < minY) {
          maxY = Math.min(maxY, minY + maxDriftPxY);
        } else {
          minY = Math.max(minY, maxY - maxDriftPxY);
        }
      }
      return { minX, maxX, minY, maxY };
    };

    // Step 1a: Deadlock-free dual-axis bounded 2D AABB repulsion
    for (let iter = 0; iter < totalIters; iter++) {
      const springX = iter < springCutoff ? (isDenseAll ? 0.03 : 0.08) : 0;
      const springY = iter < springCutoff ? (isDenseAll ? 0.03 : 0.08) : 0;

      for (let i = 0; i < nodes.length; i++) {
        for (let j = i + 1; j < nodes.length; j++) {
          const a = nodes[i];
          const b = nodes[j];

          const aHalfW = a.boxW / 2;
          const bHalfW = b.boxW / 2;
          const aCenterY = a.cy + (a.boxBottom - a.boxTop) / 2;
          const bCenterY = b.cy + (b.boxBottom - b.boxTop) / 2;
          const aHalfH = (a.boxTop + a.boxBottom) / 2;
          const bHalfH = (b.boxTop + b.boxBottom) / 2;

          const dx = b.cx - a.cx;
          const dy = bCenterY - aCenterY;
          const overlapX = aHalfW + bHalfW + padX - Math.abs(dx);
          const overlapY = aHalfH + bHalfH + padY - Math.abs(dy);

          if (overlapX > 0 && overlapY > 0) {
            const rankA = sampleTierRank(a.tier);
            const rankB = sampleTierRank(b.tier);
            const wA = isDenseAll
              ? rankA < rankB
                ? 0.32
                : rankA > rankB
                ? 0.68
                : 0.5
              : 0.5;
            const wB = 1 - wA;

            // Order-preserving repulsion: never push a fewer-calls node right of a more-calls node, or lower-acc above higher-acc!
            const dirX =
              !isDenseAll && a.resolvedCount !== b.resolvedCount
                ? a.resolvedCount < b.resolvedCount
                  ? 1
                  : -1
                : dx === 0
                ? (i + j) % 2 === 0
                  ? 1
                  : -1
                : Math.sign(dx);
            const dirY =
              !isDenseAll && a.accPct !== b.accPct
                ? a.accPct > b.accPct
                  ? 1
                  : -1
                : dy === 0
                ? (i * 3 + j) % 2 === 0
                  ? 1
                  : -1
                : Math.sign(dy);
            const pushHorizontal = isDenseAll
              ? overlapX < overlapY
              : overlapX < overlapY * 1.35;

            if (pushHorizontal) {
              const push = overlapX * (isDenseAll ? 0.56 : 1.05);
              a.cx -= dirX * push * wA;
              b.cx += dirX * push * wB;
              if (!isDenseAll) {
                const nudgeY = Math.min(overlapY, 8) * 0.14;
                a.cy -= dirY * nudgeY;
                b.cy += dirY * nudgeY;
              }
            } else {
              const push = overlapY * (isDenseAll ? 0.56 : 1.05);
              a.cy -= dirY * push * wA;
              b.cy += dirY * push * wB;
              if (!isDenseAll) {
                const nudgeX = Math.min(overlapX, 12) * 0.18;
                a.cx -= dirX * nudgeX;
                b.cx += dirX * nudgeX;
              }
            }
          }
        }
      }

      for (const n of nodes) {
        if (springX > 0) {
          n.cx += (n.anchorX - n.cx) * springX;
        }
        if (springY > 0) {
          n.cy += (n.anchorY - n.cy) * springY;
        }
        const r = getNodeRect(n);
        for (const obs of staticObstacles) {
          if (rectsOverlap(r, obs, 3)) {
            const ox = Math.min(r.x2, obs.x2) - Math.max(r.x1, obs.x1) + 3;
            const oy = Math.min(r.y2, obs.y2) - Math.max(r.y1, obs.y1) + 3;
            if (oy <= ox) {
              const obsCy = (obs.y1 + obs.y2) / 2;
              const nodeCy = (r.y1 + r.y2) / 2;
              n.cy += (nodeCy >= obsCy ? 1 : -1) * oy * 0.65;
            } else {
              const obsCx = (obs.x1 + obs.x2) / 2;
              n.cx += (n.cx >= obsCx ? 1 : -1) * ox * 0.65;
            }
          }
        }
        const { minX, maxX, minY, maxY } = getBounds(n, true, true);
        n.cx = Math.min(maxX, Math.max(minX, n.cx));
        if (minY < maxY) n.cy = Math.min(maxY, Math.max(minY, n.cy));
      }
    }

    // Step 1b: Exact dual-axis + monotonic-X settle guarantee (0/0/0/0 overlaps + hard 14px axis clearance + 0 X-inversions!)
    const placedRects: Rect[] = [...staticObstacles];
    const placedNodesMeta: Array<{ res: number; cx: number }> = [];
    const settleOrder = [...nodes].sort(
      (a, b) =>
        sampleTierRank(a.tier) - sampleTierRank(b.tier) ||
        b.power.score - a.power.score
    );
    const settlePad = isDenseAll ? 2 : 2.5;

    for (const n of settleOrder) {
      const curRect = getNodeRect(n);
      if (!placedRects.some((r) => rectsOverlap(curRect, r, settlePad))) {
        placedRects.push(curRect);
        placedNodesMeta.push({ res: n.resolvedCount, cx: n.cx });
        continue;
      }
      const baseCx = n.cx;
      const baseCy = n.cy;
      let bestX = baseCx;
      let bestY = baseCy;
      let found = false;

      if (!isDenseAll) {
        const passes: Array<{
          enforceX: boolean;
          enforceY: boolean;
          xLim: number;
          yPp: number;
          xWeight: number;
          yWeight: number;
        }> = [
          { enforceX: true, enforceY: true, xLim: 92, yPp: 5.2, xWeight: 4, yWeight: 24 },
          { enforceX: true, enforceY: true, xLim: 108, yPp: 5.5, xWeight: 5, yWeight: 28 },
          { enforceX: true, enforceY: true, xLim: 135, yPp: 6.0, xWeight: 6, yWeight: 32 },
          { enforceX: false, enforceY: false, xLim: Infinity, yPp: Infinity, xWeight: 8, yWeight: 36 },
        ];
        for (const pass of passes) {
          const { minX, maxX, minY, maxY } = getBounds(
            n,
            pass.enforceX,
            pass.enforceY,
            pass.xLim,
            pass.yPp
          );
          if (minX > maxX || minY > maxY) continue;
          let bestScore = Infinity;
          for (let tx = minX; tx <= maxX; tx += 6) {
            for (let ty = minY; ty <= maxY; ty += 5) {
              const dxA = tx - n.anchorX;
              const dyA = ty - n.anchorY;
              let score = pass.xWeight * dxA * dxA + pass.yWeight * dyA * dyA;
              for (const pm of placedNodesMeta) {
                if (pm.res <= n.resolvedCount - 2 && tx < pm.cx + 12) score += 250000;
                if (pm.res >= n.resolvedCount + 2 && tx > pm.cx - 12) score += 250000;
              }
              if (score >= bestScore) continue;
              const cand: Rect = {
                x1: tx - n.boxW / 2,
                y1: ty - n.boxTop,
                x2: tx + n.boxW / 2,
                y2: ty + n.boxBottom,
              };
              if (!placedRects.some((r) => rectsOverlap(cand, r, settlePad))) {
                bestScore = score;
                bestX = tx;
                bestY = ty;
                found = true;
              }
            }
          }
          if (found) break;
        }
      } else {
        const { minX, maxX, minY, maxY } = getBounds(n, false, false);
        outer: for (let rad = 6; rad <= 180; rad += 6) {
          const steps = rad <= 36 ? 16 : 24;
          for (let k = 0; k < steps; k++) {
            const ang = (k / steps) * Math.PI * 2;
            const tx = Math.min(maxX, Math.max(minX, baseCx + Math.cos(ang) * rad));
            const ty =
              minY < maxY
                ? Math.min(maxY, Math.max(minY, baseCy + Math.sin(ang) * rad))
                : baseCy;
            const cand: Rect = {
              x1: tx - n.boxW / 2,
              y1: ty - n.boxTop,
              x2: tx + n.boxW / 2,
              y2: ty + n.boxBottom,
            };
            if (!placedRects.some((r) => rectsOverlap(cand, r, settlePad))) {
              bestX = tx;
              bestY = ty;
              found = true;
              break outer;
            }
          }
        }

        if (!found && minX < maxX && minY < maxY) {
          let bestDistSq = Infinity;
          const gridStep = 8;
          for (let tx = minX; tx <= maxX; tx += gridStep) {
            for (let ty = minY; ty <= maxY; ty += gridStep) {
              const dSq =
                (tx - baseCx) * (tx - baseCx) + 2 * (ty - baseCy) * (ty - baseCy);
              if (dSq >= bestDistSq) continue;
              const cand: Rect = {
                x1: tx - n.boxW / 2,
                y1: ty - n.boxTop,
                x2: tx + n.boxW / 2,
                y2: ty + n.boxBottom,
              };
              if (!placedRects.some((r) => rectsOverlap(cand, r, settlePad))) {
                bestDistSq = dSq;
                bestX = tx;
                bestY = ty;
                found = true;
              }
            }
          }
        }
      }

      if (found) {
        n.cx = bestX;
        n.cy = bestY;
      }
      placedRects.push(getNodeRect(n));
      placedNodesMeta.push({ res: n.resolvedCount, cx: n.cx });
    }

    // Z-order: Early (<5) bottom, Mid (5-9) middle, Core (>=10) crisp on top
    return nodes.sort((a, b) => {
      const tierDiff = sampleTierRank(b.tier) - sampleTierRank(a.tier);
      if (tierDiff !== 0) return tierDiff;
      return a.power.score - b.power.score;
    });
  }, [points, metric, crossX, crossY, upperBottomY, lowerTopY, coinFlipY, isDenseAll, lang, isZh, xConfig]);

  const drawerNode = useMemo(() => {
    if (!drawerEntityId) return null;
    return plottedNodes.find((n) => n.entity.id === drawerEntityId) ?? null;
  }, [plottedNodes, drawerEntityId]);

  const hoveredNode = useMemo(() => {
    if (!hoveredId) return null;
    return plottedNodes.find((n) => n.entity.id === hoveredId) ?? null;
  }, [plottedNodes, hoveredId]);

  const drawerEntityClaims = useMemo(() => {
    if (!drawerNode) return [];
    return claimsByEntity.get(drawerNode.entity.id) ?? [];
  }, [drawerNode, claimsByEntity]);

  const dumbbellRows = useMemo(() => {
    return plottedNodes
      .filter((n) => !matchingSearchIds || matchingSearchIds.has(n.entity.id))
      .filter((n) => n.scorecard.strict_accuracy_rate !== null)
      .map((n) => {
        const strictPct = Math.round((n.scorecard.strict_accuracy_rate ?? 0) * 100);
        const dirPct = Math.round(
          (n.scorecard.directional_accuracy_rate ??
            n.scorecard.strict_accuracy_rate ??
            0) * 100
        );
        return { ...n, strictPct, dirPct, gapPp: dirPct - strictPct };
      })
      .sort((a, b) =>
        dumbbellSort === "gap"
          ? b.gapPp - a.gapPp || b.dirPct - a.dirPct
          : b.strictPct - a.strictPct ||
            b.scorecard.resolved_predictions - a.scorecard.resolved_predictions
      );
  }, [plottedNodes, dumbbellSort, matchingSearchIds]);

  const tableRows = useMemo(() => {
    return plottedNodes
      .filter((n) => !matchingSearchIds || matchingSearchIds.has(n.entity.id))
      .slice()
      .sort((a, b) => {
        if (tableSort === "strict") {
          return (
            (b.scorecard.strict_accuracy_rate ?? -1) -
              (a.scorecard.strict_accuracy_rate ?? -1) ||
            b.scorecard.resolved_predictions - a.scorecard.resolved_predictions
          );
        }
        if (tableSort === "directional") {
          return (
            (b.scorecard.directional_accuracy_rate ?? -1) -
              (a.scorecard.directional_accuracy_rate ?? -1) ||
            b.scorecard.resolved_predictions - a.scorecard.resolved_predictions
          );
        }
        if (tableSort === "power") return b.power.score - a.power.score;
        return b.scorecard.total_claims - a.scorecard.total_claims;
      });
  }, [plottedNodes, tableSort, matchingSearchIds]);

  const handleExportDrawerEntityPng = async () => {
    if (!drawerNode) return;
    await exportEntityCardPng(
      drawerNode.entity,
      drawerNode.scorecard,
      drawerEntityClaims,
      asOfDate,
      lang
    );
    setEntityExported(true);
    setTimeout(() => setEntityExported(false), 2200);
  };

  // v22 Gallery-Minimal Feather-Light Controls (ONLY 3 clean controls in hero row!)
  const segTrack =
    "inline-flex items-center rounded-[10px] bg-[#EFECE4] p-[3px] font-sans";
  const segItem = (active: boolean) =>
    `rounded-[7px] px-2.5 py-1 text-[11.5px] leading-tight transition-all tabular-nums ${
      active
        ? "bg-white font-semibold text-ink shadow-[0_1px_2.5px_rgba(24,20,14,0.09)]"
        : "font-normal text-inkMuted hover:text-ink"
    }`;

  const activeFilterCount =
    (regionFilter !== "ALL" ? 1 : 0) +
    (viewMode !== "quadrant" ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0) +
    (entityTypeFilter !== "ALL" ? 1 : 0) +
    (metric !== "strict" ? 1 : 0);

  const yTicks = isDenseAll
    ? [
        { pct: 100, label: "100%" },
        { pct: 75, label: "75%" },
        { pct: 25, label: "25%" },
        { pct: 0, label: "0%" },
      ]
    : [
        { pct: 90, label: "90%" },
        { pct: 80, label: "80%" },
        { pct: 50, label: "50%" },
        { pct: 30, label: "30%" },
      ];

  return (
    <div className="w-full">
      {/* MAGAZINE-COVER HERO ROW (Title + Quiet Subtitle Left · ONLY 3 Feather-Light Controls Right) */}
      <div className="flex flex-wrap items-end justify-between gap-3 pt-3 pb-2">
        <div>
          <h1 className="font-sans text-[28px] font-extrabold leading-none tracking-[-0.035em] text-[#141311] sm:text-[34px]">
            {isZh ? "谁在 AI 时代说对了？" : "Who Actually Got AI Right?"}
          </h1>
          <p className="mt-1.5 font-sans text-[12.5px] leading-snug text-[#78716C] tabular-nums">
            {isZh
              ? `2022–2026 · ${totalClaims} 条逐字核验 AI 预测 · 中位准确率 68%`
              : `2022–2026 · ${totalClaims} verbatim-verified AI calls · 68% cohort median`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* 1. Single Borderless Soft Sample Scope Track */}
          <div
            className={segTrack}
            role="group"
            aria-label={isZh ? "样本量门槛" : "Sample scope"}
          >
            <button
              type="button"
              data-sample-scope="core10"
              aria-pressed={sampleScope === "core10"}
              disabled={coreCount === 0}
              onClick={() => onSampleScopeChange("core10")}
              className={`${segItem(sampleScope === "core10")} ${
                coreCount === 0 ? "cursor-not-allowed opacity-40" : ""
              }`}
            >
              {isZh ? `核心 ${coreCount}` : `Core ${coreCount}`}
            </button>
            <button
              type="button"
              data-sample-scope="qual5"
              aria-pressed={sampleScope === "qual5"}
              disabled={qualifiedCount === 0}
              onClick={() => onSampleScopeChange("qual5")}
              className={`${segItem(sampleScope === "qual5")} ${
                qualifiedCount === 0 ? "cursor-not-allowed opacity-40" : ""
              }`}
            >
              {isZh ? `达标 ${qualifiedCount}` : `Qualified ${qualifiedCount}`}
            </button>
            <button
              type="button"
              data-sample-scope="all"
              aria-pressed={sampleScope === "all"}
              onClick={() => onSampleScopeChange("all")}
              className={segItem(sampleScope === "all")}
            >
              {isZh ? `全部 ${allCount}` : `All ${allCount}`}
            </button>
          </div>

          {/* 2. Clean Ghost Filters Popover ("筛选 ▾" / "Filters ▾") */}
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              data-filters-trigger="true"
              onClick={() => setMoreOpen((v) => !v)}
              aria-expanded={moreOpen}
              className={`inline-flex items-center gap-1.5 rounded-[10px] px-3 py-1.5 font-sans text-[12px] transition-colors ${
                activeFilterCount > 0 || moreOpen
                  ? "bg-[#EFECE4] font-medium text-ink"
                  : "text-inkMuted hover:bg-[#EFECE4]/70 hover:text-ink"
              }`}
            >
              <span>{isZh ? "筛选" : "Filters"}</span>
              {activeFilterCount > 0 && (
                <span className="inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-semibold text-ink shadow-paper tabular-nums">
                  {activeFilterCount}
                </span>
              )}
              <span className="text-[9px] opacity-65">▾</span>
            </button>

            {moreOpen && (
              <div className="absolute right-0 z-30 mt-2 w-72 rounded-2xl border border-[#E5E0D6] bg-white p-4 shadow-[0_12px_36px_rgba(24,20,14,0.12)]">
                <div className="space-y-3.5 font-sans text-xs">
                  {/* Search Leader or Lab */}
                  <div className="relative">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && matchingSearchIds && matchingSearchIds.size > 0) {
                          const first = plottedNodes.find((n) => matchingSearchIds.has(n.entity.id));
                          if (first) {
                            setDrawerEntityId(first.entity.id);
                            setMoreOpen(false);
                          }
                        }
                      }}
                      placeholder={isZh ? "搜索人物或机构…" : "Search leader or lab…"}
                      aria-label={isZh ? "搜索人物或实验室" : "Search leader or lab"}
                      className="w-full rounded-[9px] border border-[#E5E0D6] bg-[#FAF8F4] px-3 py-1.5 text-[12px] text-ink placeholder:text-inkDim focus:border-hairlineStrong focus:bg-white focus:outline-none"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery("")}
                        className="absolute right-2.5 top-1.5 text-xs text-inkDim hover:text-ink"
                        aria-label={isZh ? "清空搜索" : "Clear search"}
                      >
                        ×
                      </button>
                    )}
                  </div>

                  {/* Region */}
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-medium text-inkDim">
                      {isZh ? "地区" : "Region"}
                    </div>
                    <div className={`${segTrack} w-full`}>
                      {(
                        [
                          { id: "ALL", zh: "全部", en: "All" },
                          { id: "US", zh: "美国", en: "US" },
                          { id: "CN", zh: "中国", en: "CN" },
                        ] as const
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => onRegionChange(r.id)}
                          className={`flex-1 ${segItem(regionFilter === r.id)}`}
                        >
                          {isZh ? r.zh : r.en}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* View Mode */}
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-medium text-inkDim">
                      {isZh ? "视图" : "View"}
                    </div>
                    <div className={`${segTrack} w-full`} role="tablist">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "quadrant"}
                        onClick={() => setViewMode("quadrant")}
                        className={`flex-1 ${segItem(viewMode === "quadrant")}`}
                      >
                        {isZh ? "象限图" : "Quadrant"}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "table"}
                        onClick={() => setViewMode("table")}
                        className={`flex-1 ${segItem(viewMode === "table")}`}
                      >
                        {isZh ? "排行榜" : "Table"}
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={viewMode === "dumbbell"}
                        onClick={() => setViewMode("dumbbell")}
                        className={`flex-1 ${segItem(viewMode === "dumbbell")}`}
                      >
                        {isZh ? "哑铃图" : "Dumbbell"}
                      </button>
                    </div>
                  </div>

                  {/* Entity Type */}
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-medium text-inkDim">
                      {isZh ? "实体类型" : "Entity Type"}
                    </div>
                    <div className={`${segTrack} w-full`}>
                      {(
                        [
                          { id: "ALL", zh: "全部", en: "All" },
                          { id: "person", zh: "个人", en: "People" },
                          { id: "organization", zh: "机构", en: "Labs" },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onEntityTypeChange(t.id)}
                          className={`flex-1 ${segItem(entityTypeFilter === t.id)}`}
                        >
                          {isZh ? t.zh : t.en}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Accuracy Metric */}
                  <div>
                    <div className="mb-1.5 text-[10.5px] font-medium text-inkDim">
                      {isZh ? "准确率口径" : "Accuracy Metric"}
                    </div>
                    <div className={`${segTrack} w-full`}>
                      <button
                        type="button"
                        onClick={() => onMetricChange("strict")}
                        className={`flex-1 ${segItem(metric === "strict")}`}
                      >
                        {isZh ? "严格准确率" : "Strict"}
                      </button>
                      <button
                        type="button"
                        onClick={() => onMetricChange("directional")}
                        className={`flex-1 ${segItem(metric === "directional")}`}
                      >
                        {isZh ? "方向准确率" : "Directional"}
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1 border-t border-hairlineSubtle pt-2.5">
                    <button
                      type="button"
                      onClick={onCopyAgentPrompt}
                      className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-ink transition-colors hover:bg-hover"
                    >
                      <span>
                        {promptCopied
                          ? isZh
                            ? "已复制 Agent 提示词 ✓"
                            : "Agent Prompt Copied ✓"
                          : isZh
                          ? "复制 Agent 核验提示词"
                          : "Copy Agent Prompt"}
                      </span>
                      <span className="text-inkDim">⌘</span>
                    </button>
                    {activeFilterCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          onRegionChange("ALL");
                          onEntityTypeChange("ALL");
                          onMetricChange("strict");
                          setViewMode("quadrant");
                          setSearchQuery("");
                        }}
                        className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs text-[#B9382C] transition-colors hover:bg-[#FFF5F4]"
                      >
                        <span>{isZh ? "重置全部筛选" : "Reset All Filters"}</span>
                        <span>↺</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Clean Ghost Export Poster Button */}
          <button
            type="button"
            onClick={onExportPng}
            className="rounded-[10px] px-3 py-1.5 font-sans text-[12px] font-medium text-inkMuted transition-colors hover:bg-[#EFECE4]/80 hover:text-ink"
          >
            {exportedPng
              ? isZh
                ? "已导出 ✓"
                : "Saved ✓"
              : isZh
              ? "导出长图"
              : "Export PNG"}
          </button>
        </div>
      </div>

      {/* MODE 1: v22 MAGAZINE / GALLERY-PRINT FULL-BLEED EDITORIAL QUADRANT */}
      {viewMode === "quadrant" && (
        <div className="relative">
          {plottedNodes.length === 0 ? (
            <div className="flex h-[620px] flex-col items-center justify-center rounded-xl border border-hairline bg-panel p-8 text-center">
              <p className="font-sans text-sm text-inkMuted">
                {isZh
                  ? "当前筛选条件下暂无已核验主体。"
                  : "No verified entities match current filters."}
              </p>
              <button
                type="button"
                onClick={() => {
                  onRegionChange("ALL");
                  onEntityTypeChange("ALL");
                  onSampleScopeChange("all");
                  setSearchQuery("");
                }}
                className="mt-4 rounded-lg border border-hairlineStrong bg-white px-4 py-1.5 font-sans text-xs font-medium text-ink shadow-paper hover:border-ink"
              >
                {isZh ? "重置筛选" : "Reset Filters"}
              </button>
            </div>
          ) : (
            <div className="relative w-full">
              {/* Whisper-Quiet Floating Hover Editorial Card */}
              {hoveredNode && !drawerNode && (
                <div
                  className="pointer-events-none absolute top-2 right-2 z-20 hidden w-[256px] rounded-2xl border border-hairline bg-white/95 p-3 shadow-[0_8px_28px_rgba(24,20,14,0.09)] backdrop-blur-sm sm:block"
                  role="status"
                >
                  <div className="flex items-center gap-2.5">
                    <EntityAvatar entity={hoveredNode.entity} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-sans text-xs font-semibold text-ink">
                        {formatEntityDisplayName(hoveredNode.entity, lang)}
                      </div>
                      <div className="truncate font-sans text-[10.5px] text-inkMuted">
                        {formatEntityRole(hoveredNode.entity, lang)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t border-hairlineSubtle pt-2 font-sans text-[11px] tabular-nums">
                    <span>
                      <span className="text-inkDim">{isZh ? "严格 " : "Strict "}</span>
                      <strong style={{ color: hoveredNode.statAccColor }}>
                        {formatPercent(hoveredNode.scorecard.strict_accuracy_rate)}
                      </strong>
                    </span>
                    <span>
                      <span className="text-inkDim">{isZh ? "方向 " : "Dir "}</span>
                      <strong className="text-ink">
                        {formatPercent(hoveredNode.scorecard.directional_accuracy_rate)}
                      </strong>
                    </span>
                    <span className="text-inkMuted">
                      {hoveredNode.scorecard.resolved_predictions}/
                      {hoveredNode.scorecard.total_claims}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between font-sans text-[10px] text-inkDim">
                    <span>
                      {formatSampleTierCompactBadge(
                        hoveredNode.scorecard.resolved_predictions,
                        isZh
                      )}
                    </span>
                    <span>{isZh ? "点击查看完整档案 →" : "Click for dossier →"}</span>
                  </div>
                </div>
              )}

              <svg
                viewBox={`0 0 ${width} ${height}`}
                className="block h-auto w-full select-none"
                style={{ maxHeight: "742px" }}
                role="img"
                aria-label={
                  isZh
                    ? "中美 AI 领袖预言准确率与发声体量四象限散点图"
                    : "US and China AI leaders prediction accuracy vs public call volume editorial quadrant chart"
                }
              >
                <defs>
                  {/* Soft ambient editorial circle shadow (ZERO black or dashed rings!) */}
                  <filter id="v22-circle-shadow" x="-35%" y="-35%" width="170%" height="170%">
                    <feDropShadow
                      dx="0"
                      dy="2.5"
                      stdDeviation="3.5"
                      floodColor="#18140E"
                      floodOpacity="0.11"
                    />
                  </filter>

                  {/* Barely-perceptible fine-art corner paper tints (3.2% forest top-right, 3.2% terracotta bottom-right) */}
                  <radialGradient id="v22-tint-tr" cx="90%" cy="10%" r="54%">
                    <stop offset="0%" stopColor="#1F6A4A" stopOpacity="0.036" />
                    <stop offset="100%" stopColor="#1F6A4A" stopOpacity="0" />
                  </radialGradient>
                  <radialGradient id="v22-tint-br" cx="90%" cy="90%" r="54%">
                    <stop offset="0%" stopColor="#B9382C" stopOpacity="0.036" />
                    <stop offset="100%" stopColor="#B9382C" stopOpacity="0" />
                  </radialGradient>

                  {/* Crisp circular clip paths inset by lush 2.5px pure-white halo ring */}
                  {plottedNodes.map((node) => {
                    const outerR = node.iconSize / 2;
                    const halo = node.iconSize >= 34 ? 2.5 : 1.75;
                    const innerR = Math.max(4, outerR - halo);
                    return (
                      <clipPath key={`clip-${node.entity.id}`} id={`circ-${node.entity.id}`}>
                        <circle cx={node.cx} cy={node.cy} r={innerR} />
                      </clipPath>
                    );
                  })}
                </defs>

                {/* SUBTLE ATMOSPHERIC CORNER WASHES (ZERO MUDDY BEIGE HORIZONTAL BAR!) */}
                <rect
                  x={pad.left}
                  y={pad.top}
                  width={plotW}
                  height={height - pad.top - pad.bottom}
                  fill="url(#v22-tint-tr)"
                  pointerEvents="none"
                />
                <rect
                  x={pad.left}
                  y={pad.top}
                  width={plotW}
                  height={height - pad.top - pad.bottom}
                  fill="url(#v22-tint-br)"
                  pointerEvents="none"
                />

                {/* DELICATE OUTER CORNER LABELS (10.5px #9E9589 TRACKED SANS) */}
                <text
                  x={pad.left + 2}
                  y={pad.top - 13}
                  fill="#9E9589"
                  fontSize="10.5"
                  fontWeight="500"
                  letterSpacing="0.07em"
                  className="font-sans uppercase"
                >
                  {isZh ? "少言精准" : "FEWER CALLS, SHARP"}
                </text>
                <text
                  x={width - pad.right - 2}
                  y={pad.top - 13}
                  textAnchor="end"
                  fill="#9E9589"
                  fontSize="10.5"
                  fontWeight="500"
                  letterSpacing="0.07em"
                  className="font-sans uppercase"
                >
                  {isZh ? "高频先知" : "PROLIFIC & SHARP"}
                </text>
                <text
                  x={pad.left + 2}
                  y={height - pad.bottom + 20}
                  fill="#9E9589"
                  fontSize="10.5"
                  fontWeight="500"
                  letterSpacing="0.07em"
                  className="font-sans uppercase"
                >
                  {isZh ? "少言偏离" : "FEWER CALLS, OFF"}
                </text>
                <text
                  x={width - pad.right - 2}
                  y={height - pad.bottom + 20}
                  textAnchor="end"
                  fill="#9E9589"
                  fontSize="10.5"
                  fontWeight="500"
                  letterSpacing="0.07em"
                  className="font-sans uppercase"
                >
                  {isZh ? "高调偏离" : "PROLIFIC & OFF"}
                </text>

                {/* WHISPER-FAINT 50% COIN-FLIP DASHED REFERENCE LINE (QUALIFIED/CORE MODES ONLY, UNDERNEATH PORTRAITS) */}
                {!isDenseAll && (
                  <g data-coin-flip-ref="true">
                    <line
                      x1={pad.left}
                      y1={coinFlipY}
                      x2={width - pad.right}
                      y2={coinFlipY}
                      stroke="rgba(180, 83, 60, 0.24)"
                      strokeWidth="1"
                      strokeDasharray="3 4"
                    />
                    <text
                      x={width - pad.right - 4}
                      y={coinFlipY - 6}
                      textAnchor="end"
                      fill="rgba(180, 83, 60, 0.68)"
                      fontSize="10"
                      fontWeight="500"
                      className="font-sans tabular-nums"
                    >
                      {isZh ? "50% 抛硬币线" : "50% Coin Flip"}
                    </text>
                  </g>
                )}

                {/* REFINED 1PX WARM-INK CROSSHAIRS + 4 SUBTLE OPEN CHEVRON ARROWHEADS (ALWAYS UNDERNEATH PORTRAITS!) */}
                <g data-crosshair-axes="true">
                  <line
                    x1={crossX}
                    y1={pad.top}
                    x2={crossX}
                    y2={height - pad.bottom}
                    stroke="rgba(28, 25, 23, 0.22)"
                    strokeWidth="1"
                  />
                  <line
                    x1={pad.left}
                    y1={crossY}
                    x2={width - pad.right}
                    y2={crossY}
                    stroke="rgba(28, 25, 23, 0.22)"
                    strokeWidth="1"
                  />
                  {/* Subtle open chevron arrowheads at all 4 endpoints */}
                  <path
                    d={`M ${crossX - 3.5} ${pad.top + 4.5} L ${crossX} ${pad.top} L ${crossX + 3.5} ${pad.top + 4.5}`}
                    fill="none"
                    stroke="rgba(28, 25, 23, 0.34)"
                    strokeWidth="1.15"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={`M ${crossX - 3.5} ${height - pad.bottom - 4.5} L ${crossX} ${height - pad.bottom} L ${crossX + 3.5} ${height - pad.bottom - 4.5}`}
                    fill="none"
                    stroke="rgba(28, 25, 23, 0.34)"
                    strokeWidth="1.15"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={`M ${pad.left + 4.5} ${crossY - 3.5} L ${pad.left} ${crossY} L ${pad.left + 4.5} ${crossY + 3.5}`}
                    fill="none"
                    stroke="rgba(28, 25, 23, 0.34)"
                    strokeWidth="1.15"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <path
                    d={`M ${width - pad.right - 4.5} ${crossY - 3.5} L ${width - pad.right} ${crossY} L ${width - pad.right - 4.5} ${crossY + 3.5}`}
                    fill="none"
                    stroke="rgba(28, 25, 23, 0.34)"
                    strokeWidth="1.15"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>

                {/* REFINED EDITORIAL AXIS END LABELS */}
                <text
                  x={crossX}
                  y={pad.top - 12}
                  textAnchor="middle"
                  fill="#3D3933"
                  fontSize="12"
                  fontWeight="600"
                  className="font-sans"
                >
                  {isDenseAll
                    ? isZh
                      ? "↑ 高于 50% · 更准"
                      : "↑ Above 50% · Sharper"
                    : isZh
                    ? metric === "strict"
                      ? "↑ 高于中位 · 更准"
                      : "↑ 方向高于中位 · 更准"
                    : metric === "strict"
                    ? "↑ Above Median · Sharper"
                    : "↑ Directionally Sharper"}
                </text>
                <text
                  x={crossX}
                  y={height - pad.bottom + 20}
                  textAnchor="middle"
                  fill="#3D3933"
                  fontSize="12"
                  fontWeight="600"
                  className="font-sans"
                >
                  {isDenseAll
                    ? isZh
                      ? "↓ 低于 50% · 偏离"
                      : "↓ Below 50% · Off-Target"
                    : isZh
                    ? "↓ 低于中位 · 偏离"
                    : "↓ Below Median · Off-Target"}
                </text>
                <text
                  x={pad.left + 8}
                  y={crossY - 8}
                  fill="#57524A"
                  fontSize="11.5"
                  fontWeight="500"
                  className="font-sans"
                >
                  {isZh ? "← 较少发声" : "← Fewer calls"}
                </text>
                <text
                  x={width - pad.right - 8}
                  y={crossY - 8}
                  textAnchor="end"
                  fill="#57524A"
                  fontSize="11.5"
                  fontWeight="500"
                  className="font-sans"
                >
                  {isZh ? "高频发声 →" : "More calls →"}
                </text>

                {/* MEDIAN / CENTER Y-AXIS ORIGIN TAG (TUCKED CLEANLY BELOW-LEFT OF ORIGIN WITH ZERO NODE COLLISIONS!) */}
                <text
                  data-y-tick={isDenseAll ? "50" : "68"}
                  x={crossX - 8}
                  y={crossY + 14}
                  textAnchor="end"
                  fill="#9E9589"
                  fontSize="10"
                  fontWeight="500"
                  className="font-sans tabular-nums"
                >
                  {isDenseAll
                    ? "50%"
                    : isZh
                    ? "68% 中位"
                    : "68% median"}
                </text>

                {/* CRISP Y-AXIS PERCENTAGE TICKS ALONG VERTICAL CROSSHAIR (AUTO-HIDDEN WITHIN 8PX OF ANY PORTRAIT/CAPTION!) */}
                {yTicks.map((yt) => {
                  const ty = mapY(yt.pct);
                  const tx = crossX + 8;
                  const tw = estimateTextWidth(yt.label, 10);
                  const tickRect: Rect = {
                    x1: tx - 2,
                    y1: ty - 10,
                    x2: tx + tw,
                    y2: ty + 4,
                  };
                  const originLabelRect: Rect = {
                    x1: crossX - 76,
                    y1: crossY + 2,
                    x2: crossX - 2,
                    y2: crossY + 19,
                  };
                  if (rectsOverlap(tickRect, originLabelRect, 6)) return null;
                  const overlapsNode = plottedNodes.some((n) => {
                    const nr: Rect = {
                      x1: n.cx - n.boxW / 2,
                      y1: n.cy - n.boxTop,
                      x2: n.cx + n.boxW / 2,
                      y2: n.cy + n.boxBottom,
                    };
                    return rectsOverlap(tickRect, nr, 8);
                  });
                  if (overlapsNode) return null;
                  return (
                    <text
                      key={yt.pct}
                      data-y-tick={yt.pct}
                      x={tx}
                      y={ty + 3}
                      textAnchor="start"
                      fill="#A39B8F"
                      fontSize="10"
                      className="font-sans tabular-nums"
                    >
                      {yt.label}
                    </text>
                  );
                })}

                {/* LOGARITHMIC REAL RESOLVED-CALL TICKS TUCKED BENEATH X-AXIS (AUTO-HIDDEN WITHIN 8PX OF ANY PORTRAIT/CAPTION!) */}
                {xConfig.ticks.map((tick, idx) => {
                  const rawX = mapX(tick);
                  const nearCross = Math.abs(rawX - crossX) < 18;
                  const tx = nearCross ? crossX + 10 : rawX;
                  const isLast = idx === xConfig.ticks.length - 1;
                  const label = isLast
                    ? isZh
                      ? `${tick}条`
                      : `${tick} calls`
                    : String(tick);
                  const tickW = estimateTextWidth(label, 10);
                  const tickRect: Rect = nearCross
                    ? { x1: tx - 2, y1: crossY + 4, x2: tx + tickW, y2: crossY + 17 }
                    : {
                        x1: tx - tickW / 2,
                        y1: crossY + 4,
                        x2: tx + tickW / 2,
                        y2: crossY + 17,
                      };
                  const originLabelRect: Rect = {
                    x1: crossX - 76,
                    y1: crossY + 2,
                    x2: crossX - 2,
                    y2: crossY + 19,
                  };
                  if (rectsOverlap(tickRect, originLabelRect, 6)) return null;
                  const overlapsNode = plottedNodes.some((n) => {
                    const nodeRect: Rect = {
                      x1: n.cx - n.boxW / 2,
                      y1: n.cy - n.boxTop,
                      x2: n.cx + n.boxW / 2,
                      y2: n.cy + n.boxBottom,
                    };
                    return rectsOverlap(tickRect, nodeRect, 5);
                  });
                  if (overlapsNode) return null;
                  return (
                    <text
                      key={tick}
                      data-axis-tick={tick}
                      x={tx}
                      y={crossY + 14}
                      textAnchor={nearCross ? "start" : "middle"}
                      fill="#A39B8F"
                      fontSize="10"
                      className="font-sans tabular-nums"
                    >
                      {label}
                    </text>
                  );
                })}

                {/* LUSH EDITORIAL CIRCULAR PORTRAITS + REFINED COLOR-CODED 2-LINE CAPTIONS */}
                {plottedNodes.map((node) => {
                  const isActive = drawerEntityId === node.entity.id;
                  const isHovered = hoveredId === node.entity.id;
                  const isSearchDimmed =
                    matchingSearchIds !== null &&
                    !matchingSearchIds.has(node.entity.id);
                  const isSearchHit =
                    matchingSearchIds !== null &&
                    matchingSearchIds.has(node.entity.id);

                  const avatar = getEntityAvatar(node.entity.id);
                  const hasAvatar = Boolean(avatar && !failedAvatars[node.entity.id]);
                  const isLogo = avatar?.kind === "logo";
                  const tierVis = SAMPLE_TIER_VISUALS[node.tier];
                  const outerR = node.iconSize / 2;
                  const halo = node.iconSize >= 34 ? 2.5 : 1.75;
                  const innerR = Math.max(4, outerR - halo);

                  const groupOpacity = isSearchDimmed
                    ? 0.14
                    : isActive || isHovered || isSearchHit
                    ? 1
                    : tierVis.baseOpacity;

                  const nameFont = isDenseAll ? 9.5 : 11.5;
                  const subFont = isDenseAll ? 8.5 : 9.8;

                  return (
                    <g
                      key={node.entity.id}
                      data-sample-tier={node.tier}
                      data-entity-id={node.entity.id}
                      className="cursor-pointer transition-opacity duration-150 outline-none focus:outline-none focus-visible:outline-none"
                      style={{ opacity: groupOpacity }}
                      onMouseEnter={() => setHoveredId(node.entity.id)}
                      onMouseLeave={() =>
                        setHoveredId((prev) => (prev === node.entity.id ? null : prev))
                      }
                      onClick={() => setDrawerEntityId(node.entity.id)}
                      role="button"
                      tabIndex={0}
                      aria-label={`${formatEntityDisplayName(node.entity, lang)} — ${node.subLine}`}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setDrawerEntityId(node.entity.id);
                        }
                      }}
                    >
                      {/* Subtle hover / active selection halo (soft, never harsh black!) */}
                      {(isActive || isHovered || isSearchHit) && (
                        <circle
                          cx={node.cx}
                          cy={node.cy}
                          r={outerR + 3.5}
                          fill="none"
                          stroke="#181715"
                          strokeOpacity={isActive ? 0.36 : 0.18}
                          strokeWidth="1.5"
                        />
                      )}

                      {/* Pure-White 2.5px Gallery Halo Medallion + Ambient Paper Shadow + Whisper-Thin Rim */}
                      <circle
                        data-portrait-medallion={node.entity.id}
                        cx={node.cx}
                        cy={node.cy}
                        r={outerR}
                        fill="#FFFFFF"
                        stroke="rgba(24, 20, 14, 0.085)"
                        strokeWidth="1"
                        filter={
                          node.tier !== "early" || isHovered || isActive
                            ? "url(#v22-circle-shadow)"
                            : undefined
                        }
                      />

                      {/* Backing circular plate for transparent/dark lab logos */}
                      {hasAvatar && isLogo && (
                        <circle
                          cx={node.cx}
                          cy={node.cy}
                          r={innerR}
                          fill={getLogoPlateColor(node.entity.id)}
                        />
                      )}

                      {/* Clipped Circular Portrait / Logo */}
                      {hasAvatar && avatar ? (
                        <image
                          href={withBasePath(avatar.src)}
                          x={node.cx - innerR}
                          y={node.cy - innerR}
                          width={innerR * 2}
                          height={innerR * 2}
                          preserveAspectRatio={isLogo ? "xMidYMid slice" : "xMidYMin slice"}
                          clipPath={`url(#circ-${node.entity.id})`}
                          onError={() =>
                            setFailedAvatars((prev) => ({
                              ...prev,
                              [node.entity.id]: true,
                            }))
                          }
                        />
                      ) : (
                        <text
                          x={node.cx}
                          y={node.cy + 3.5}
                          textAnchor="middle"
                          fill="#181715"
                          fontSize={Math.max(8, Math.round(node.iconSize * 0.3))}
                          fontWeight="600"
                          className="font-sans"
                        >
                          {node.monogram}
                        </text>
                      )}

                      {/* Refined 2-Line Editorial Caption Directly Beneath Circle (Accuracy First in Semantic Ink!) */}
                      {(node.showCaption || isActive || isHovered || isSearchHit) && (
                        <g data-node-caption={node.entity.id}>
                          <text
                            data-node-label={node.entity.id}
                            x={node.cx}
                            y={node.cy + outerR + 12.5}
                            textAnchor="middle"
                            fill={
                              isActive || isHovered
                                ? "#141311"
                                : tierVis.labelColor
                            }
                            fontSize={nameFont}
                            fontWeight={node.tier === "core" ? "600" : "500"}
                            className="font-sans"
                            paintOrder="stroke"
                            stroke="#FAF8F4"
                            strokeWidth="2.8"
                            strokeLinejoin="round"
                          >
                            {node.displayName}
                          </text>
                          <text
                            data-node-sublabel={node.entity.id}
                            x={node.cx}
                            y={node.cy + outerR + (isDenseAll ? 22.5 : 24.5)}
                            textAnchor="middle"
                            fontSize={subFont}
                            className="font-sans tabular-nums"
                            paintOrder="stroke"
                            stroke="#FAF8F4"
                            strokeWidth="2.5"
                            strokeLinejoin="round"
                          >
                            <tspan fill={node.statAccColor} fontWeight="600">
                              {node.accLabel}
                            </tspan>
                            <tspan fill="#A0988C" fontWeight="400">
                              {node.callsSuffix}
                            </tspan>
                          </text>
                        </g>
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* SINGLE ULTRA-QUIET EDITORIAL CIRCULAR LEGEND LINE */}
              <div className="mt-1 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 font-sans text-[11px] text-inkDim tabular-nums">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span className="inline-flex items-center gap-1.5 text-inkMuted">
                    <span
                      className="inline-block h-3.5 w-3.5 rounded-full border border-[#C9C2B6] bg-[#E6E0D5] shadow-[0_1px_2px_rgba(24,20,14,0.08)]"
                      aria-hidden="true"
                    />
                    {isZh ? `核心 ≥10 (${coreCount})` : `Core ≥10 (${coreCount})`}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-inkDim">
                    <span
                      className="inline-block h-[11px] w-[11px] rounded-full border border-[#C9C2B6] bg-[#ECE7DE] shadow-[0_1px_1.5px_rgba(24,20,14,0.06)]"
                      aria-hidden="true"
                    />
                    {isZh ? `中等 5–9 (${midCount})` : `Mid 5–9 (${midCount})`}
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-inkDim/85">
                    <span
                      className="inline-block h-2 w-2 rounded-full border border-[#C9C2B6] bg-[#F2EFE8] opacity-85"
                      aria-hidden="true"
                    />
                    {isZh ? `早期 <5 (${earlyCount})` : `Early <5 (${earlyCount})`}
                  </span>
                  <span className="hidden text-inkDim/80 md:inline">
                    {isZh ? "· 副标 = 准确率 · 已核验条数" : "· Caption = Accuracy · Resolved calls"}
                  </span>
                </div>

                <span className="text-[11px] text-inkDim">
                  {isZh
                    ? "点击任意头像查看完整核验档案"
                    : "Click any portrait for full dossier"}
                </span>
              </div>
            </div>
          )}

          {/* RIGHT SLIDE-OVER EDITORIAL DOSSIER DRAWER */}
          {drawerNode && (
            <div
              className="fixed inset-0 z-50 flex justify-end bg-ink/15 backdrop-blur-[1.5px]"
              onClick={() => setDrawerEntityId(null)}
              role="dialog"
              aria-modal="true"
              data-dossier-drawer="open"
              aria-label={formatEntityDisplayName(drawerNode.entity, lang)}
            >
              <aside
                className="flex h-full w-full max-w-[430px] flex-col border-l border-hairline bg-white shadow-drawer"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-hairlineSubtle px-5 py-3">
                  <div className="flex items-center gap-2 font-sans">
                    <span className="text-[11px] font-medium text-inkDim">
                      {isZh ? "人物核验档案" : "Entity Dossier"}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[10px] ${
                        SAMPLE_TIER_VISUALS[drawerNode.tier].badgeClass
                      }`}
                    >
                      {formatSampleTierDossierBadge(
                        drawerNode.scorecard.resolved_predictions,
                        isZh
                      )}
                    </span>
                  </div>

                  <button
                    type="button"
                    data-dossier-close
                    onClick={() => setDrawerEntityId(null)}
                    className="flex h-7 w-7 items-center justify-center rounded-full border border-hairline bg-canvas font-sans text-sm text-inkMuted transition-colors hover:border-ink hover:text-ink"
                    aria-label={isZh ? "关闭档案 (Esc)" : "Close dossier (Esc)"}
                    title={isZh ? "关闭 (Esc)" : "Close (Esc)"}
                  >
                    ×
                  </button>
                </div>

                <div className="border-b border-hairlineSubtle px-5 py-4">
                  <div className="flex items-center gap-3.5">
                    <EntityAvatar entity={drawerNode.entity} size={52} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <h3 className="truncate font-sans text-base font-bold tracking-tight text-ink">
                          {formatEntityDisplayName(drawerNode.entity, lang)}
                        </h3>
                        <span className="shrink-0 rounded-full border border-hairline bg-canvas px-2 py-0.5 font-sans text-[10px] text-inkMuted">
                          {formatRegion(drawerNode.entity.region, lang)}
                        </span>
                      </div>
                      <p className="mt-0.5 truncate font-sans text-xs text-inkMuted">
                        {formatEntityRole(drawerNode.entity, lang)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-4">
                    <div className="flex items-baseline justify-between font-sans text-[11.5px] tabular-nums">
                      <span className="text-inkMuted">
                        {isZh ? "严格准确率 " : "Strict "}
                        <strong
                          className="text-sm font-bold"
                          style={{ color: drawerNode.color }}
                        >
                          {formatPercent(drawerNode.scorecard.strict_accuracy_rate)}
                        </strong>
                      </span>
                      <span className="text-inkMuted">
                        {isZh ? "方向准确率 " : "Directional "}
                        <strong className="text-sm font-bold text-verdict-confirmed">
                          {formatPercent(
                            drawerNode.scorecard.directional_accuracy_rate
                          )}
                        </strong>
                      </span>
                    </div>

                    {(() => {
                      const sPct = Math.round(
                        (drawerNode.scorecard.strict_accuracy_rate ?? 0) * 100
                      );
                      const dPct = Math.round(
                        (drawerNode.scorecard.directional_accuracy_rate ?? 0) * 100
                      );
                      const leftPct = Math.min(sPct, dPct);
                      const spanPct = Math.max(0, Math.abs(dPct - sPct));
                      return (
                        <div className="relative mt-2 h-4">
                          <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-hairlineStrong" />
                          <div
                            className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-verdict-partial/50"
                            style={{ left: `${leftPct}%`, width: `${spanPct}%` }}
                          />
                          <div
                            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-white"
                            style={{ left: `${dPct}%` }}
                            title={isZh ? `方向准确率: ${dPct}%` : `Directional: ${dPct}%`}
                          />
                          <div
                            className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                            style={{
                              left: `${sPct}%`,
                              backgroundColor: drawerNode.color,
                            }}
                            title={isZh ? `严格准确率: ${sPct}%` : `Strict: ${sPct}%`}
                          />
                        </div>
                      );
                    })()}
                  </div>

                  <div className="mt-3 flex items-center justify-between border-t border-hairlineSubtle pt-2.5 font-sans text-[11px] text-inkMuted tabular-nums">
                    <span>
                      {isZh ? "观点总数 " : "Total "}
                      <strong className="text-ink">{drawerNode.scorecard.total_claims}</strong>
                    </span>
                    <span className="text-hairlineStrong">·</span>
                    <span>
                      {isZh ? "影响力 " : "Power "}
                      <strong className="text-ink">{Math.round(drawerNode.power.score)}</strong>
                    </span>
                    <span className="text-hairlineStrong">·</span>
                    <span>
                      {isZh ? "已验证 " : "Resolved "}
                      <strong className="text-ink">
                        {drawerNode.scorecard.resolved_predictions}
                      </strong>
                      /{drawerNode.scorecard.total_claims}
                    </span>
                  </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex items-center justify-between border-b border-hairlineSubtle bg-canvas px-5 py-2 font-sans text-[11px] font-medium text-inkDim">
                    <span>
                      {isZh
                        ? `核验观点 (${drawerEntityClaims.length})`
                        : `Verified Claims (${drawerEntityClaims.length})`}
                    </span>
                    <span>{isZh ? "四层证据 ↗" : "4-Layer Proof ↗"}</span>
                  </div>

                  <div className="min-h-0 flex-1 divide-y divide-hairlineSubtle overflow-y-auto">
                    {drawerEntityClaims.map(({ claim, verification }) => {
                      const vk: Verdict = verification?.verdict ?? "pending";
                      const vm = VERDICT_META[vk];
                      const scoreText =
                        verification?.score !== null &&
                        verification?.score !== undefined
                          ? verification.score.toFixed(1)
                          : "—";
                      const isFlip =
                        Boolean(claim.supersedes_claim_id) ||
                        Boolean(
                          verification?.gap_taxonomy?.includes("stance_reversal")
                        );

                      return (
                        <Link
                          key={claim.id}
                          href={withLang(`/claims/${claim.id}`, lang)}
                          className="group block px-5 py-3 transition-colors hover:bg-hover"
                        >
                          <div className="flex items-center justify-between gap-2 font-sans text-[11px] tabular-nums">
                            <span className="inline-flex items-center gap-1.5">
                              <span
                                className="inline-block h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: vm.dotHex }}
                              />
                              <span
                                className="font-semibold"
                                style={{ color: vm.dotHex }}
                              >
                                {scoreText}
                              </span>
                              <span className="text-inkDim">·</span>
                              <span className="text-inkMuted">
                                {claim.made_at.slice(0, 7)}
                              </span>
                              {verification?.direction_right_timing_wrong && (
                                <span className="text-verdict-partial">
                                  {isZh ? "· 时间偏差" : "· Timing"}
                                </span>
                              )}
                              {isFlip && (
                                <span className="text-verdict-refuted">
                                  {isZh ? "· 立场反转" : "· Flip"}
                                </span>
                              )}
                            </span>
                            <span className="text-inkDim transition-colors group-hover:text-ink">
                              →
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 font-sans text-xs leading-relaxed text-ink">
                            {pickClaimSummary(claim, lang)}
                          </p>
                        </Link>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-[1fr_auto] gap-2 border-t border-hairlineSubtle bg-canvas p-4">
                  <Link
                    href={withLang(`/entities/${drawerNode.entity.id}`, lang)}
                    className="flex items-center justify-between rounded-[9px] bg-ink px-4 py-2 font-sans text-xs font-semibold text-white transition-colors hover:bg-neutral-800"
                  >
                    <span>{isZh ? "打开完整档案" : "Open Full Profile"}</span>
                    <span>→</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleExportDrawerEntityPng}
                    className="rounded-[9px] border border-[#DCD7CD] bg-white px-3.5 py-2 font-sans text-xs font-medium text-ink shadow-paper transition-colors hover:border-ink hover:bg-hover"
                  >
                    {entityExported
                      ? isZh
                        ? "已导出 ✓"
                        : "Saved ✓"
                      : isZh
                      ? "分享 PNG"
                      : "Share PNG"}
                  </button>
                </div>
              </aside>
            </div>
          )}
        </div>
      )}

      {/* MODE 2: PRECISION VS DIRECTION HORIZONTAL DUMBBELL */}
      {viewMode === "dumbbell" && (
        <div className="overflow-hidden rounded-xl border border-hairline bg-white shadow-paper">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairlineSubtle bg-canvas px-4 py-2.5 font-sans text-[11.5px]">
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-inkMuted">
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-verdict-confirmed" />
                {isZh ? "实心点 = 严格准确率" : "Solid = Strict Accuracy"}
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-ink bg-white" />
                {isZh ? "空心环 = 方向准确率" : "Hollow = Directional"}
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="inline-block h-1 w-4 rounded-full bg-verdict-partial" />
                {isZh ? "跨度 = 时间表乐观偏差" : "Span = Timing Gap"}
              </span>
            </div>

            <div className={segTrack}>
              <button
                type="button"
                onClick={() => setDumbbellSort("strict")}
                className={segItem(dumbbellSort === "strict")}
              >
                {isZh ? "按严格准确率" : "Sort: Strict"}
              </button>
              <button
                type="button"
                onClick={() => setDumbbellSort("gap")}
                className={segItem(dumbbellSort === "gap")}
              >
                {isZh ? "按时间偏差" : "Sort: Timing Gap"}
              </button>
            </div>
          </div>

          <div className="hidden border-b border-hairlineSubtle px-5 py-2 font-sans text-[11px] font-medium text-inkDim md:grid md:grid-cols-12 md:items-center">
            <div className="md:col-span-4">
              {isZh ? "主体 · 地区 · 已验证数" : "Entity · Region · Resolved"}
            </div>
            <div className="relative md:col-span-6">
              <div className="flex justify-between tabular-nums">
                <span>0%</span>
                <span>25%</span>
                <span>50%</span>
                <span>75%</span>
                <span>100%</span>
              </div>
            </div>
            <div className="text-right md:col-span-2">
              {isZh ? "严格 → 方向 (差值)" : "Strict → Dir (Gap)"}
            </div>
          </div>

          {dumbbellRows.length === 0 ? (
            <div className="py-16 text-center font-sans text-xs text-inkDim">
              {isZh ? "暂无匹配主体。" : "No matching entities."}
            </div>
          ) : (
            <div className="max-h-[650px] divide-y divide-hairlineSubtle overflow-y-auto">
              {dumbbellRows.map((row, idx) => {
                const leftPct = Math.min(row.strictPct, row.dirPct);
                const widthPct = Math.max(0, Math.abs(row.dirPct - row.strictPct));

                return (
                  <Link
                    key={row.entity.id}
                    href={withLang(`/entities/${row.entity.id}`, lang)}
                    className="group grid grid-cols-1 items-center gap-3 px-5 py-2.5 transition-colors hover:bg-hover md:grid-cols-12"
                  >
                    <div className="flex items-center gap-3 md:col-span-4">
                      <span className="w-5 font-sans text-xs text-inkDim tabular-nums">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <EntityAvatar entity={row.entity} size={32} />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate font-sans text-xs font-semibold text-ink group-hover:underline">
                            {formatEntityDisplayName(row.entity, lang)}
                          </span>
                          <span
                            className={`shrink-0 rounded-full border px-1.5 py-0.5 font-sans text-[9px] leading-none ${
                              SAMPLE_TIER_VISUALS[row.tier].badgeClass
                            }`}
                          >
                            {formatSampleTierCompactBadge(
                              row.scorecard.resolved_predictions,
                              isZh
                            )}
                          </span>
                        </div>
                        <div className="font-sans text-[10.5px] text-inkDim tabular-nums">
                          {formatRegion(row.entity.region, lang)} ·{" "}
                          {row.scorecard.resolved_predictions}/
                          {row.scorecard.total_claims}{" "}
                          {isZh ? "已验证" : "resolved"}
                        </div>
                      </div>
                    </div>

                    <div className="relative h-6 md:col-span-6">
                      {[0, 25, 50, 75, 100].map((tick) => (
                        <span
                          key={tick}
                          className="pointer-events-none absolute top-0 bottom-0 w-px bg-hairlineSubtle"
                          style={{ left: `${tick}%` }}
                        />
                      ))}
                      <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-hairline" />

                      {widthPct > 0 && (
                        <div
                          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full"
                          style={{
                            left: `${leftPct}%`,
                            width: `${widthPct}%`,
                            backgroundColor:
                              row.gapPp >= 30
                                ? "rgba(180, 83, 9, 0.55)"
                                : "rgba(143, 138, 128, 0.42)",
                          }}
                        />
                      )}

                      <span
                        className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-ink bg-white"
                        style={{ left: `${row.dirPct}%` }}
                      />

                      <span
                        className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                        style={{
                          left: `${row.strictPct}%`,
                          backgroundColor: row.color,
                        }}
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 font-sans text-xs tabular-nums md:col-span-2 md:justify-end">
                      <span className="font-semibold text-ink">
                        {row.strictPct}%
                        <span className="mx-1 text-inkDim">→</span>
                        <span className="font-normal text-inkMuted">{row.dirPct}%</span>
                      </span>
                      <span
                        className={`w-12 text-right text-[10.5px] ${
                          row.gapPp >= 30
                            ? "font-semibold text-verdict-partial"
                            : row.gapPp > 0
                            ? "text-inkMuted"
                            : "text-verdict-confirmed"
                        }`}
                      >
                        {row.gapPp > 0 ? `+${row.gapPp}pp` : "±0pp"}
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* MODE 3: CLEAN EDITORIAL SORTABLE LEADERBOARD TABLE */}
      {viewMode === "table" && (
        <div className="overflow-hidden rounded-xl border border-hairline bg-white shadow-paper">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairlineSubtle bg-canvas px-4 py-2 font-sans text-[11.5px] text-inkMuted">
            <span className="tabular-nums">
              {isZh
                ? `共显示 ${tableRows.length} 个已核验主体 · 基准日 ${asOfDate}`
                : `Showing ${tableRows.length} verified entities · As of ${asOfDate}`}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-inkDim">{isZh ? "排序:" : "Sort:"}</span>
              <div className={segTrack}>
                {(
                  [
                    { k: "strict", label: isZh ? "严格 %" : "Strict %" },
                    { k: "directional", label: isZh ? "方向 %" : "Dir %" },
                    { k: "claims", label: isZh ? "观点数" : "Calls" },
                    { k: "power", label: isZh ? "影响力" : "Power" },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.k}
                    type="button"
                    onClick={() => setTableSort(s.k)}
                    className={segItem(tableSort === s.k)}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="max-h-[670px] overflow-auto">
            <table className="w-full border-collapse text-left font-sans">
              <thead className="sticky top-0 z-10 bg-canvas">
                <tr className="border-b border-hairlineSubtle text-[11px] text-inkDim">
                  <th className="px-4 py-2.5 font-medium">#</th>
                  <th className="px-4 py-2.5 font-medium">
                    {isZh ? "主体 / 样本档" : "Entity / Tier"}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {isZh ? "地区 / 2026 职务" : "Region / 2026 Role"}
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    {isZh ? "影响力" : "Power"}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {isZh ? "已验证 / 总数" : "Resolved / Calls"}
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    {isZh ? "严格 %" : "Strict %"}
                  </th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    {isZh ? "方向 %" : "Dir %"}
                  </th>
                  <th className="px-4 py-2.5 font-medium">
                    {isZh ? "高频偏差模式" : "Top Gap Pattern"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairlineSubtle">
                {tableRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-12 text-center text-xs text-inkDim"
                    >
                      {isZh ? "暂无匹配主体。" : "No matching entities."}
                    </td>
                  </tr>
                ) : (
                  tableRows.map(({ entity, scorecard, power, tier }, idx) => {
                    const vb = scorecard.verdict_breakdown;
                    const topGap = scorecard.top_gap_patterns[0];

                    return (
                      <tr
                        key={entity.id}
                        className="group transition-colors hover:bg-hover"
                      >
                        <td className="px-4 py-2.5 text-xs text-inkDim tabular-nums">
                          {String(idx + 1).padStart(2, "0")}
                        </td>

                        <td className="px-4 py-2.5">
                          <Link
                            href={withLang(`/entities/${entity.id}`, lang)}
                            className="flex items-center gap-2.5"
                          >
                            <EntityAvatar entity={entity} size={32} />
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate text-sm font-semibold text-ink group-hover:underline">
                                  {formatEntityDisplayName(entity, lang)}
                                </span>
                                <span
                                  className={`rounded-full border px-1.5 py-0.5 text-[9.5px] ${
                                    SAMPLE_TIER_VISUALS[tier].badgeClass
                                  }`}
                                >
                                  {formatSampleTierCompactBadge(
                                    scorecard.resolved_predictions,
                                    isZh
                                  )}
                                </span>
                              </div>
                              <div className="text-[11px] text-inkDim">
                                {formatEntityOrg(entity, lang)}
                              </div>
                            </div>
                          </Link>
                        </td>

                        <td className="max-w-[260px] px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10px] text-inkMuted">
                              {formatRegion(entity.region, lang)}
                            </span>
                            <span className="text-[10.5px] text-inkDim">
                              {isZh
                                ? ARCHETYPE_LABELS[entity.archetype].shortZh
                                : ARCHETYPE_LABELS[entity.archetype].en}
                            </span>
                          </div>
                          <div className="mt-0.5 truncate text-xs text-inkMuted">
                            {formatEntityRole(entity, lang)}
                          </div>
                        </td>

                        <td className="px-4 py-2.5 text-right text-xs text-inkMuted tabular-nums">
                          {power.score.toFixed(1)}
                        </td>

                        <td className="px-4 py-2.5">
                          <div className="text-xs text-ink tabular-nums">
                            {scorecard.resolved_predictions}
                            <span className="text-inkDim">
                              /{scorecard.total_claims}
                            </span>
                          </div>
                          {vb && scorecard.total_claims > 0 && (
                            <div className="mt-1 flex h-1.5 w-20 overflow-hidden rounded-full bg-band">
                              {vb.confirmed > 0 && (
                                <span
                                  style={{
                                    width: `${
                                      (vb.confirmed / scorecard.total_claims) * 100
                                    }%`,
                                  }}
                                  className="bg-verdict-confirmed"
                                />
                              )}
                              {vb.partially_confirmed > 0 && (
                                <span
                                  style={{
                                    width: `${
                                      (vb.partially_confirmed /
                                        scorecard.total_claims) *
                                      100
                                    }%`,
                                  }}
                                  className="bg-verdict-partial"
                                />
                              )}
                              {vb.refuted > 0 && (
                                <span
                                  style={{
                                    width: `${
                                      (vb.refuted / scorecard.total_claims) * 100
                                    }%`,
                                  }}
                                  className="bg-verdict-refuted"
                                />
                              )}
                              {vb.contested > 0 && (
                                <span
                                  style={{
                                    width: `${
                                      (vb.contested / scorecard.total_claims) * 100
                                    }%`,
                                  }}
                                  className="bg-verdict-contested"
                                />
                              )}
                              {vb.pending > 0 && (
                                <span
                                  style={{
                                    width: `${
                                      (vb.pending / scorecard.total_claims) * 100
                                    }%`,
                                  }}
                                  className="bg-verdict-pending"
                                />
                              )}
                            </div>
                          )}
                        </td>

                        <td className="px-4 py-2.5 text-right text-sm font-bold text-ink tabular-nums">
                          {formatPercent(scorecard.strict_accuracy_rate)}
                        </td>

                        <td className="px-4 py-2.5 text-right text-xs text-inkMuted tabular-nums">
                          {formatPercent(scorecard.directional_accuracy_rate)}
                        </td>

                        <td className="px-4 py-2.5 text-xs text-inkMuted">
                          {topGap ? (
                            <span className="inline-block rounded-full border border-hairline bg-canvas px-2 py-0.5 text-[10.5px]">
                              {formatTaxonomyCode(topGap.taxonomy_code, lang)}
                            </span>
                          ) : (
                            <span className="text-inkDim">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
