"use client";

import { getEntityAvatar, getLogoPlateColor } from "./avatarMap";
import { withBasePath } from "./basePath";
import {
  SAMPLE_TIER_VISUALS,
  editorialAccuracyInk,
  formatSampleTierDossierBadge,
  getSampleTier,
  sampleTierRank,
  type SampleTier,
} from "./sampleTier";
import {
  formatEntityDisplayName,
  formatEntityRole,
  hasCjk,
  pickClaimSummary,
  pickCurrentFact,
  pickGapAnalysis,
  pickReasoningSummary,
} from "./format";
import {
  formatDeadline,
  formatPercent,
  formatRegion,
  formatTaxonomyCode,
  VERDICT_META,
} from "./i18n";
import {
  accuracySemanticColor,
  compactEntityLabel,
  computePowerIndex,
  conciseEntityShortName,
  getEntityMonogram,
} from "./powerIndex";
import type {
  Claim,
  EnrichedClaim,
  Entity,
  Lang,
  ScorecardSnapshot,
  Verdict,
  Verification,
} from "./types";

export interface ShareQuadrantPoint {
  entity: Entity;
  scorecard: ScorecardSnapshot;
}

export type CardAspect = "16:9" | "9:16";

const FONT_SANS =
  '"Inter", -apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';

const PAPER_BG = "#FAF8F4";
const PANEL_BG = "#FFFFFF";
const HAIRLINE = "#E5E0D6";
const INK = "#141311";
const INK_MUTED = "#686259";
const INK_DIM = "#918A7E";

function triggerDownload(dataUrl: string, filename: string): void {
  const link = document.createElement("a");
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof window === "undefined") {
      resolve(null);
      return;
    }
    const img = new Image();
    img.decoding = "async";
    const timer = window.setTimeout(() => resolve(null), 4000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = withBasePath(src);
  });
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/**
 * Lush editorial circular portrait/logo medallion (2.5px pure-white halo + whisper-thin rim + soft ambient shadow, ZERO black/dashed borders!).
 */
function drawEditorialCircle(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  cx: number,
  cy: number,
  size: number,
  tier: SampleTier,
  monogram: string,
  entityId: string,
  kind: "portrait" | "logo" = "portrait"
): void {
  const tierVis = SAMPLE_TIER_VISUALS[tier];
  const outerR = size / 2;
  const halo = size >= 34 ? 2.8 : 2;
  const innerR = Math.max(4, outerR - halo);

  ctx.save();
  ctx.globalAlpha = tierVis.baseOpacity;

  // Soft ambient gallery drop shadow + pure-white halo circle
  ctx.save();
  if (tier !== "early") {
    ctx.shadowColor = "rgba(24, 20, 14, 0.12)";
    ctx.shadowBlur = 8;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 2.5;
  }
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.closePath();
  ctx.fillStyle = "#FFFFFF";
  ctx.fill();
  ctx.restore();

  // Whisper-thin rim (zero black/dashed ring!)
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.closePath();
  ctx.strokeStyle = "rgba(24, 20, 14, 0.085)";
  ctx.lineWidth = 1;
  ctx.stroke();

  if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    if (kind === "logo") {
      ctx.fillStyle = getLogoPlateColor(entityId);
      ctx.fillRect(cx - innerR, cy - innerR, innerR * 2, innerR * 2);
    }
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    const side = Math.min(iw, ih);
    const sx = (iw - side) / 2;
    const sy =
      kind === "portrait" ? Math.max(0, (ih - side) * 0.12) : (ih - side) / 2;
    ctx.drawImage(
      img,
      sx,
      sy,
      side,
      side,
      cx - innerR,
      cy - innerR,
      innerR * 2,
      innerR * 2
    );
    ctx.restore();
  } else {
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.closePath();
    ctx.fillStyle = "#EFECE4";
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.font = `600 ${Math.max(8, Math.round(size * 0.3))}px ${FONT_SANS}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(monogram, cx, cy + 0.5);
  }
  ctx.restore();
}

function drawWordmark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  fontSize = 14
): void {
  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.font = `400 ${fontSize}px ${FONT_SANS}`;
  ctx.fillStyle = INK_DIM;
  ctx.fillText("ai ", x, y);
  const w1 = ctx.measureText("ai ").width;
  ctx.font = `600 ${fontSize}px ${FONT_SANS}`;
  ctx.fillStyle = INK;
  ctx.fillText("claims", x + w1, y);
  const w2 = ctx.measureText("claims").width;
  ctx.font = `400 ${fontSize}px ${FONT_SANS}`;
  ctx.fillStyle = INK_DIM;
  ctx.fillText(" radar", x + w1 + w2, y);
  const w3 = ctx.measureText(" radar").width;
  ctx.font = `700 ${fontSize}px ${FONT_SANS}`;
  ctx.fillStyle = INK;
  ctx.fillText(".", x + w1 + w2 + w3, y);
  ctx.restore();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = (text || "").replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const cjk = hasCjk(clean);
  const tokens = cjk ? Array.from(clean) : clean.split(" ");
  const lines: string[] = [];
  let current = "";

  for (const tok of tokens) {
    const candidate = current ? (cjk ? `${current}${tok}` : `${current} ${tok}`) : tok;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = tok;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) lines.push(current);

  if (lines.length === maxLines) {
    const joined = cjk ? lines.join("") : lines.join(" ");
    if (joined.length < clean.length) {
      let last = lines[maxLines - 1];
      while (last.length > 4 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      lines[maxLines - 1] = `${last.trimEnd()}…`;
    }
  }
  return lines;
}

interface CanvasRect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function cRectsOverlap(a: CanvasRect, b: CanvasRect, pad = 3): boolean {
  return !(
    a.x2 + pad <= b.x1 ||
    a.x1 - pad >= b.x2 ||
    a.y2 + pad <= b.y1 ||
    a.y1 - pad >= b.y2
  );
}

/**
 * 1. Export v22 Magazine/Gallery Editorial Circular Quadrant Poster PNG (1600×1080)
 */
export async function exportQuadrantCardPng(
  points: ShareQuadrantPoint[],
  enrichedClaims: EnrichedClaim[],
  metric: "strict" | "directional",
  asOfDate: string,
  _minSampleThreshold = 5,
  lang: Lang = "en"
): Promise<string> {
  const isZh = lang === "zh";
  const W = 1600;
  const H = 1080;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  ctx.fillStyle = PAPER_BG;
  ctx.fillRect(0, 0, W, H);

  // Magazine-cover headline + quiet editorial subtitle
  ctx.fillStyle = INK;
  ctx.font = `800 44px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(
    isZh ? "谁在 AI 时代说对了？" : "Who Actually Got AI Right?",
    48,
    70
  );
  ctx.fillStyle = "#78716C";
  ctx.font = `400 16px ${FONT_SANS}`;
  ctx.fillText(
    isZh
      ? `2022–2026 · ${enrichedClaims.length} 条逐字核验 AI 预测 · 中位准确率 68%`
      : `2022–2026 · ${enrichedClaims.length} verbatim-verified AI calls · 68% cohort median`,
    48,
    98
  );

  const isDenseAll = points.length > 70;
  const isCoreOnly = !isDenseAll && points.every((p) => p.scorecard.resolved_predictions >= 10);
  const maxRes = Math.max(10, ...points.map((p) => p.scorecard.resolved_predictions));
  const minVal = isDenseAll ? 0.85 : isCoreOnly ? 8.6 : 4.4;
  const maxVal = Math.max(22, Math.ceil(maxRes * 1.08));
  const crossVal = isDenseAll ? 4.47 : isCoreOnly ? 12.49 : 9.49;
  const splitThreshold = isDenseAll ? 5 : isCoreOnly ? 13 : 10;
  const lastTick = Math.max(21, maxRes);
  const ticks = isDenseAll
    ? [1, 2, 3, 5, 10, 15, lastTick]
    : isCoreOnly
    ? [10, 12, 13, 16, 18, lastTick]
    : [5, 7, 10, 14, lastTick];

  const padL = 48;
  const padR = 48;
  const padT = 152;
  const padB = 78;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const innerX = 56;
  const usableW = plotW - innerX * 2;
  const topPlotY = padT + 18;
  const bottomPlotY = H - padB - 18;
  const crossY = Math.round((topPlotY + bottomPlotY) / 2);
  const upperBottomY = isDenseAll ? crossY - 46 : crossY - 72;
  const lowerTopY = isDenseAll ? crossY + 32 : crossY + 46;
  const MEDIAN_ACC = 68;

  const mapX = (val: number) => {
    const c = Math.min(maxVal, Math.max(minVal, val));
    const t = (Math.log(c) - Math.log(minVal)) / (Math.log(maxVal) - Math.log(minVal));
    return padL + innerX + t * usableW;
  };
  const mapY = (acc: number) => {
    const yMin = isDenseAll ? 0 : 20;
    const yMax = isDenseAll ? 100 : 94;
    const c = Math.min(yMax, Math.max(yMin, acc));
    if (!isDenseAll) {
      if (c > MEDIAN_ACC) {
        return topPlotY + ((yMax - c) / (yMax - (MEDIAN_ACC + 1))) * (upperBottomY - topPlotY);
      }
      return lowerTopY + ((MEDIAN_ACC - c) / (MEDIAN_ACC - yMin)) * (bottomPlotY - lowerTopY);
    }
    if (c >= 50) return topPlotY + ((100 - c) / 50) * (upperBottomY - topPlotY);
    return lowerTopY + ((50 - c) / 50) * (bottomPlotY - lowerTopY);
  };

  const crossX = mapX(crossVal);
  const coinFlipY = mapY(50);

  // Ultra-subtle atmospheric corner paper tints (ZERO muddy beige horizontal bar!)
  const gradTr = ctx.createRadialGradient(W - padR - 140, padT + 80, 10, W - padR - 140, padT + 80, 680);
  gradTr.addColorStop(0, "rgba(31, 106, 74, 0.036)");
  gradTr.addColorStop(1, "rgba(31, 106, 74, 0)");
  ctx.fillStyle = gradTr;
  ctx.fillRect(padL, padT, plotW, plotH);

  const gradBr = ctx.createRadialGradient(W - padR - 140, H - padB - 80, 10, W - padR - 140, H - padB - 80, 680);
  gradBr.addColorStop(0, "rgba(185, 56, 44, 0.036)");
  gradBr.addColorStop(1, "rgba(185, 56, 44, 0)");
  ctx.fillStyle = gradBr;
  ctx.fillRect(padL, padT, plotW, plotH);

  // Corner micro-labels
  ctx.fillStyle = "#9E9589";
  ctx.font = `500 12px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(isZh ? "少言精准" : "FEWER CALLS, SHARP", padL, padT - 14);
  ctx.fillText(isZh ? "少言偏离" : "FEWER CALLS, OFF", padL, H - padB + 26);
  ctx.textAlign = "right";
  ctx.fillText(isZh ? "高频先知" : "PROLIFIC & SHARP", W - padR, padT - 14);
  ctx.fillText(isZh ? "高调偏离" : "PROLIFIC & OFF", W - padR, H - padB + 26);

  // Whisper-faint 50% coin-flip dashed reference line (Qualified/Core modes)
  if (!isDenseAll) {
    ctx.save();
    ctx.strokeStyle = "rgba(180, 83, 60, 0.24)";
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 5]);
    ctx.beginPath();
    ctx.moveTo(padL, coinFlipY);
    ctx.lineTo(W - padR, coinFlipY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(180, 83, 60, 0.68)";
    ctx.font = `500 11.5px ${FONT_SANS}`;
    ctx.textAlign = "right";
    ctx.fillText(isZh ? "50% 抛硬币线" : "50% Coin Flip", W - padR - 4, coinFlipY - 8);
    ctx.restore();
  }

  // Refined 1px warm-ink hairlines + 4 open chevron arrowheads
  ctx.strokeStyle = "rgba(28, 25, 23, 0.22)";
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.moveTo(crossX, padT);
  ctx.lineTo(crossX, H - padB);
  ctx.moveTo(padL, crossY);
  ctx.lineTo(W - padR, crossY);
  ctx.stroke();

  ctx.strokeStyle = "rgba(28, 25, 23, 0.34)";
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(crossX - 4.5, padT + 6); ctx.lineTo(crossX, padT); ctx.lineTo(crossX + 4.5, padT + 6);
  ctx.moveTo(crossX - 4.5, H - padB - 6); ctx.lineTo(crossX, H - padB); ctx.lineTo(crossX + 4.5, H - padB - 6);
  ctx.moveTo(padL + 6, crossY - 4.5); ctx.lineTo(padL, crossY); ctx.lineTo(padL + 6, crossY + 4.5);
  ctx.moveTo(W - padR - 6, crossY - 4.5); ctx.lineTo(W - padR, crossY); ctx.lineTo(W - padR - 6, crossY + 4.5);
  ctx.stroke();

  // Axis endpoint labels
  ctx.fillStyle = "#3D3933";
  ctx.font = `600 14.5px ${FONT_SANS}`;
  ctx.textAlign = "center";
  ctx.fillText(
    isDenseAll
      ? isZh
        ? "↑ 高于 50% · 更准"
        : "↑ Above 50% · Sharper"
      : isZh
      ? metric === "strict"
        ? "↑ 高于中位 · 更准"
        : "↑ 方向高于中位 · 更准"
      : metric === "strict"
      ? "↑ Above Median · Sharper"
      : "↑ Directionally Sharper",
    crossX,
    padT - 14
  );
  ctx.fillText(
    isDenseAll
      ? isZh
        ? "↓ 低于 50% · 偏离"
        : "↓ Below 50% · Off-Target"
      : isZh
      ? "↓ 低于中位 · 偏离"
      : "↓ Below Median · Off-Target",
    crossX,
    H - padB + 26
  );

  ctx.fillStyle = "#57524A";
  ctx.font = `500 13.5px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(isZh ? "← 较少发声" : "← Fewer calls", padL + 10, crossY - 10);
  ctx.textAlign = "right";
  ctx.fillText(isZh ? "高频发声 →" : "More calls →", W - padR - 10, crossY - 10);

  // Center median label (tucked cleanly below-left of origin in open space)
  ctx.fillStyle = "#9E9589";
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.fillText(isDenseAll ? "50%" : isZh ? "68% 中位" : "68% median", crossX - 10, crossY + 18);

  // Preload avatars (ticks rendered after node layout to guarantee zero collisions!)
  const imgEntries = await Promise.all(
    points.map(async (p) => {
      const av = getEntityAvatar(p.entity.id);
      const img = av ? await loadImage(av.src) : null;
      return [p.entity.id, { img, kind: av?.kind ?? "portrait" }] as const;
    })
  );
  const imgMap = new Map(imgEntries);

  const nameFontPx = isDenseAll ? 11 : 13.5;
  const subFontPx = isDenseAll ? 10 : 11.5;

  interface WorkingNode {
    entity: Entity;
    scorecard: ScorecardSnapshot;
    tier: SampleTier;
    powerScore: number;
    accPct: number;
    resolvedCount: number;
    statAccColor: string;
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
    displayName: string;
    accLabel: string;
    callsSuffix: string;
    subLine: string;
    isRight: boolean;
    isAbove: boolean;
    showCaption: boolean;
  }

  const nodes: WorkingNode[] = points.map((p, idx) => {
    const tier = getSampleTier(p.scorecard.resolved_predictions);
    const power = computePowerIndex(p.entity, p.scorecard);
    const rate =
      metric === "strict"
        ? p.scorecard.strict_accuracy_rate
        : p.scorecard.directional_accuracy_rate;
    const accPct = rate !== null ? Math.round(rate * 100) : 50;
    const resolved = p.scorecard.resolved_predictions;
    const calls = Math.max(0.9, resolved);
    const pendingDelta = Math.max(0, p.scorecard.total_claims - resolved);
    const effCalls = calls + Math.min(0.42, pendingDelta * 0.045);
    const iconSize = isDenseAll
      ? tier === "core"
        ? 40
        : tier === "mid"
        ? 32
        : 26
      : tier === "core"
      ? 54
      : tier === "mid"
      ? 44
      : 32;
    const useCompactEn = isDenseAll || (lang === "en" && points.length > 30);
    const displayName = useCompactEn
      ? compactEntityLabel(p.entity, lang)
      : conciseEntityShortName(p.entity, lang);
    const accLabel = rate !== null ? `${accPct}%` : "—";
    const callsSuffix = isZh ? ` · ${resolved}条` : ` · ${resolved}`;
    const subLine = `${accLabel}${callsSuffix}`;

    ctx.font = `600 ${nameFontPx}px ${FONT_SANS}`;
    const nameW = ctx.measureText(displayName).width + 10;
    ctx.font = `500 ${subFontPx}px ${FONT_SANS}`;
    const subW = ctx.measureText(subLine).width + 10;
    const captionW = Math.max(iconSize + 8, nameW, subW);
    const captionH = isDenseAll ? 28 : 34;
    const reserveCaption = !isDenseAll || tier !== "early";
    const half = iconSize / 2;

    let initX = mapX(effCalls);
    let initY = mapY(accPct);
    if (isDenseAll && tier === "early") {
      initX += ((idx % 11) - 5) * 11;
      initY += accPct >= 95 ? (Math.floor(idx / 11) % 6) * 14 : -((Math.floor(idx / 11) % 5) * 10);
    } else if (!isDenseAll) {
      initX += ((idx % 5) - 2) * 1.5;
      initY += (((idx * 3) % 5) - 2) * 1.5;
    }

    return {
      entity: p.entity,
      scorecard: p.scorecard,
      tier,
      powerScore: power.score,
      accPct,
      resolvedCount: resolved,
      statAccColor: editorialAccuracyInk(rate),
      anchorX: mapX(effCalls),
      anchorY: mapY(accPct),
      cx: initX,
      cy: initY,
      iconSize,
      captionW,
      captionH,
      boxW: reserveCaption ? captionW : iconSize,
      boxTop: half,
      boxBottom: reserveCaption ? half + captionH : half,
      displayName,
      accLabel,
      callsSuffix,
      subLine,
      isRight: resolved >= splitThreshold,
      isAbove: isDenseAll ? accPct >= 50 : accPct > MEDIAN_ACC,
      showCaption: reserveCaption,
    };
  });

  // Dual-axis fidelity repulsion + zero-overlap settle with hard 16px axis clearance & monotonic X
  const padX = isDenseAll ? 4 : 6.5;
  const padY = isDenseAll ? 4 : 5.5;
  const axisGap = 16;
  const pxPerPpUpper = (upperBottomY - topPlotY) / (94 - (MEDIAN_ACC + 1));
  const pxPerPpLower = (bottomPlotY - lowerTopY) / (MEDIAN_ACC - 20);
  const maxDriftPxX = isDenseAll ? Infinity : 100;

  const getCanvasBounds = (
    n: WorkingNode,
    enforceDriftX = true,
    enforceDriftY = true,
    xLim = maxDriftPxX,
    yPp = 5.2
  ) => {
    let minX = n.isRight ? crossX + n.boxW / 2 + axisGap : padL + n.boxW / 2 + 4;
    let maxX = n.isRight ? W - padR - n.boxW / 2 - 4 : crossX - n.boxW / 2 - axisGap;
    if (!isDenseAll && enforceDriftX && Number.isFinite(xLim)) {
      const dMinX = Math.max(minX, n.anchorX - xLim);
      const dMaxX = Math.min(maxX, n.anchorX + xLim);
      if (dMinX <= dMaxX) {
        minX = dMinX;
        maxX = dMaxX;
      } else if (n.anchorX < minX) {
        maxX = Math.min(maxX, minX + xLim);
      } else {
        minX = Math.max(minX, maxX - xLim);
      }
    }
    let minY = padT + n.boxTop + 4;
    let maxY = H - padB - n.boxBottom - 4;
    if (n.isAbove) maxY = crossY - n.boxBottom - axisGap;
    else minY = crossY + n.boxTop + axisGap;

    if (!isDenseAll && enforceDriftY && Number.isFinite(yPp)) {
      const maxDriftPxY = yPp * (n.isAbove ? pxPerPpUpper : pxPerPpLower);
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

  const totalIters = isDenseAll ? 280 : 440;
  for (let iter = 0; iter < totalIters; iter++) {
    const sp = iter < (isDenseAll ? 90 : 120) ? (isDenseAll ? 0.03 : 0.08) : 0;
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        const aCy = a.cy + (a.boxBottom - a.boxTop) / 2;
        const bCy = b.cy + (b.boxBottom - b.boxTop) / 2;
        const aH = (a.boxTop + a.boxBottom) / 2;
        const bH = (b.boxTop + b.boxBottom) / 2;
        const dx = b.cx - a.cx;
        const dy = bCy - aCy;
        const ox = a.boxW / 2 + b.boxW / 2 + padX - Math.abs(dx);
        const oy = aH + bH + padY - Math.abs(dy);
        if (ox > 0 && oy > 0) {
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
          if (ox < oy * (isDenseAll ? 1.0 : 1.35)) {
            a.cx -= dirX * ox * (isDenseAll ? 0.28 : 0.52);
            b.cx += dirX * ox * (isDenseAll ? 0.28 : 0.52);
            if (!isDenseAll) {
              const nudgeY = Math.min(oy, 9) * 0.14;
              a.cy -= dirY * nudgeY;
              b.cy += dirY * nudgeY;
            }
          } else {
            a.cy -= dirY * oy * (isDenseAll ? 0.28 : 0.52);
            b.cy += dirY * oy * (isDenseAll ? 0.28 : 0.52);
            if (!isDenseAll) {
              const nudgeX = Math.min(ox, 14) * 0.18;
              a.cx -= dirX * nudgeX;
              b.cx += dirX * nudgeX;
            }
          }
        }
      }
    }
    for (const n of nodes) {
      if (sp > 0) {
        n.cx += (n.anchorX - n.cx) * sp;
        n.cy += (n.anchorY - n.cy) * sp;
      }
      const { minX, maxX, minY, maxY } = getCanvasBounds(n, true, true);
      n.cx = Math.min(maxX, Math.max(minX, n.cx));
      if (minY < maxY) n.cy = Math.min(maxY, Math.max(minY, n.cy));
    }
  }

  // Exact dual-axis-preserving settle pass
  const placed: CanvasRect[] = [];
  for (const n of [...nodes].sort(
    (a, b) => sampleTierRank(a.tier) - sampleTierRank(b.tier) || b.powerScore - a.powerScore
  )) {
    const r: CanvasRect = {
      x1: n.cx - n.boxW / 2,
      y1: n.cy - n.boxTop,
      x2: n.cx + n.boxW / 2,
      y2: n.cy + n.boxBottom,
    };
    if (placed.some((o) => cRectsOverlap(r, o, 3))) {
      if (!isDenseAll) {
        let found = false;
        for (const pass of [
          { enforceX: true, enforceY: true, xLim: 110, yPp: 4.8, xWeight: 2, yWeight: 24 },
          { enforceX: true, enforceY: true, xLim: 145, yPp: 5.5, xWeight: 2, yWeight: 28 },
          { enforceX: true, enforceY: true, xLim: 185, yPp: 6.2, xWeight: 3, yWeight: 32 },
          { enforceX: false, enforceY: false, xLim: Infinity, yPp: Infinity, xWeight: 3, yWeight: 40 },
        ]) {
          const { minX, maxX, minY, maxY } = getCanvasBounds(
            n,
            pass.enforceX,
            pass.enforceY,
            pass.xLim,
            pass.yPp
          );
          if (minX > maxX || minY > maxY) continue;
          let bestScore = Infinity;
          let bestX = n.cx;
          let bestY = n.cy;
          for (let tx = minX; tx <= maxX; tx += 8) {
            for (let ty = minY; ty <= maxY; ty += 6) {
              const dxA = tx - n.anchorX;
              const dyA = ty - n.anchorY;
              const score = pass.xWeight * dxA * dxA + pass.yWeight * dyA * dyA;
              if (score >= bestScore) continue;
              const cand: CanvasRect = {
                x1: tx - n.boxW / 2,
                y1: ty - n.boxTop,
                x2: tx + n.boxW / 2,
                y2: ty + n.boxBottom,
              };
              if (!placed.some((o) => cRectsOverlap(cand, o, 3))) {
                bestScore = score;
                bestX = tx;
                bestY = ty;
                found = true;
              }
            }
          }
          if (found) {
            n.cx = bestX;
            n.cy = bestY;
            break;
          }
        }
      } else {
        const { minX, maxX, minY, maxY } = getCanvasBounds(n, false, false);
        outer: for (let rad = 8; rad <= 220; rad += 8) {
          for (let k = 0; k < 20; k++) {
            const ang = (k / 20) * Math.PI * 2;
            const tx = Math.min(maxX, Math.max(minX, n.cx + Math.cos(ang) * rad));
            const ty = minY < maxY ? Math.min(maxY, Math.max(minY, n.cy + Math.sin(ang) * rad)) : n.cy;
            const cand: CanvasRect = {
              x1: tx - n.boxW / 2,
              y1: ty - n.boxTop,
              x2: tx + n.boxW / 2,
              y2: ty + n.boxBottom,
            };
            if (!placed.some((o) => cRectsOverlap(cand, o, 3))) {
              n.cx = tx;
              n.cy = ty;
              break outer;
            }
          }
        }
      }
    }
    placed.push({
      x1: n.cx - n.boxW / 2,
      y1: n.cy - n.boxTop,
      x2: n.cx + n.boxW / 2,
      y2: n.cy + n.boxBottom,
    });
  }

  // Render crisp Y-axis % ticks along vertical crosshair (auto-suppressed within 8px of any portrait)
  const yTickVals = isDenseAll ? [100, 75, 25, 0] : [90, 80, 50, 30];
  ctx.fillStyle = "#A39B8F";
  ctx.font = `400 11.5px ${FONT_SANS}`;
  ctx.textAlign = "left";
  for (const pct of yTickVals) {
    const ty = mapY(pct);
    const lbl = `${pct}%`;
    const tw = ctx.measureText(lbl).width + 6;
    const tr: CanvasRect = { x1: crossX + 8, y1: ty - 11, x2: crossX + 8 + tw, y2: ty + 4 };
    if (placed.some((p) => cRectsOverlap(tr, p, 8))) continue;
    ctx.fillText(lbl, crossX + 10, ty + 4);
  }

  // Render log-X resolved-call ticks underneath X-axis (auto-suppressed within 8px of any portrait)
  ticks.forEach((tick, idx) => {
    const rawX = mapX(tick);
    const nearCross = Math.abs(rawX - crossX) < 18;
    const tx = nearCross ? crossX + 12 : rawX;
    const lbl =
      idx === ticks.length - 1
        ? isZh
          ? `${tick}条`
          : `${tick} calls`
        : String(tick);
    const tw = ctx.measureText(lbl).width + 6;
    const tickRect: CanvasRect = nearCross
      ? { x1: tx - 2, y1: crossY + 6, x2: tx + tw, y2: crossY + 21 }
      : { x1: tx - tw / 2, y1: crossY + 6, x2: tx + tw / 2, y2: crossY + 21 };
    const originLabelRect: CanvasRect = {
      x1: crossX - 90,
      y1: crossY + 2,
      x2: crossX - 2,
      y2: crossY + 22,
    };
    if (cRectsOverlap(tickRect, originLabelRect, 6)) return;
    if (placed.some((p) => cRectsOverlap(tickRect, p, 8))) return;
    ctx.textAlign = nearCross ? "left" : "center";
    ctx.fillText(lbl, tx, crossY + 18);
  });

  const ordered = nodes.sort(
    (a, b) =>
      sampleTierRank(b.tier) - sampleTierRank(a.tier) ||
      a.powerScore - b.powerScore
  );

  for (const n of ordered) {
    const entry = imgMap.get(n.entity.id);
    const tierVis = SAMPLE_TIER_VISUALS[n.tier];
    drawEditorialCircle(
      ctx,
      entry?.img ?? null,
      n.cx,
      n.cy,
      n.iconSize,
      n.tier,
      getEntityMonogram(n.entity),
      n.entity.id,
      entry?.kind ?? "portrait"
    );

    if (n.showCaption) {
      const half = n.iconSize / 2;
      ctx.save();
      ctx.globalAlpha = tierVis.baseOpacity;
      ctx.textAlign = "center";
      ctx.textBaseline = "alphabetic";
      ctx.font = `${n.tier === "core" ? 600 : 500} ${nameFontPx}px ${FONT_SANS}`;
      ctx.fillStyle = tierVis.labelColor;
      ctx.fillText(n.displayName, n.cx, n.cy + half + 16);

      // Accuracy-first dual-colored stat line ("85% · 13条" / "85% · 13")
      ctx.font = `600 ${subFontPx}px ${FONT_SANS}`;
      const accW = ctx.measureText(n.accLabel).width;
      ctx.font = `400 ${subFontPx}px ${FONT_SANS}`;
      const sufW = ctx.measureText(n.callsSuffix).width;
      const startX = n.cx - (accW + sufW) / 2;
      const subY = n.cy + half + (isDenseAll ? 27 : 31);
      ctx.textAlign = "left";
      ctx.font = `600 ${subFontPx}px ${FONT_SANS}`;
      ctx.fillStyle = n.statAccColor;
      ctx.fillText(n.accLabel, startX, subY);
      ctx.font = `400 ${subFontPx}px ${FONT_SANS}`;
      ctx.fillStyle = "#A0988C";
      ctx.fillText(n.callsSuffix, startX + accW, subY);
      ctx.restore();
    }
  }

  // Quiet bottom editorial credit
  ctx.strokeStyle = "#EFECE4";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, H - 38);
  ctx.lineTo(W - padR, H - 38);
  ctx.stroke();

  drawWordmark(ctx, padL, H - 15, 13.5);
  ctx.fillStyle = INK_DIM;
  ctx.font = `400 11.5px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.fillText(
    isZh
      ? `2022–2026 · ${enrichedClaims.length} 条逐字核验观点 · 基准日 ${asOfDate}`
      : `2022–2026 · ${enrichedClaims.length} verbatim-verified claims · As of ${asOfDate}`,
    W - padR,
    H - 15
  );

  const dataUrl = canvas.toDataURL("image/png");
  triggerDownload(
    dataUrl,
    `ai-claims-radar-quadrant-${metric}-${lang}-${asOfDate}.png`
  );
  return dataUrl;
}

/**
 * 2. Export Frameless Warm-Paper 4-Layer Claim Receipt PNG (16:9 or 9:16)
 */
export async function exportClaimCardPng(
  claim: Claim,
  entity: Entity | null,
  verification: Verification | null,
  aspect: CardAspect = "9:16",
  lang: Lang = "en"
): Promise<string> {
  const isZh = lang === "zh";
  const isVertical = aspect === "9:16";
  const W = isVertical ? 1080 : 1200;
  const H = isVertical ? 1920 : 675;
  const padX = isVertical ? 64 : 52;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const av = entity ? getEntityAvatar(entity.id) : null;
  const avatarImg = av ? await loadImage(av.src) : null;

  ctx.fillStyle = PAPER_BG;
  ctx.fillRect(0, 0, W, H);

  drawWordmark(ctx, padX, isVertical ? 70 : 48, isVertical ? 18 : 15);

  const vk: Verdict = verification?.verdict ?? "pending";
  const vm = VERDICT_META[vk];
  const verdictLabel = `${isZh ? vm.codeZh : vm.en}${
    verification?.score !== null && verification?.score !== undefined
      ? ` · ${verification.score.toFixed(1)}`
      : ""
  }`;
  ctx.font = `600 ${isVertical ? 15 : 12.5}px ${FONT_SANS}`;
  const badgeW = ctx.measureText(verdictLabel).width + 28;
  const badgeH = isVertical ? 34 : 26;
  const badgeX = W - padX - badgeW;
  const badgeY = (isVertical ? 70 : 48) - badgeH + 6;
  traceRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, 999);
  ctx.fillStyle = PANEL_BG;
  ctx.fill();
  ctx.strokeStyle = vm.dotHex;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  ctx.fillStyle = vm.dotHex;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(verdictLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);

  let curY = isVertical ? 120 : 82;
  ctx.strokeStyle = HAIRLINE;
  ctx.beginPath();
  ctx.moveTo(padX, curY);
  ctx.lineTo(W - padX, curY);
  ctx.stroke();
  curY += isVertical ? 34 : 22;

  const avSize = isVertical ? 72 : 50;
  if (entity) {
    drawEditorialCircle(
      ctx,
      avatarImg,
      padX + avSize / 2,
      curY + avSize / 2,
      avSize,
      "core",
      getEntityMonogram(entity),
      entity.id,
      av?.kind ?? "portrait"
    );
  }
  const textX = padX + avSize + 18;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = INK;
  ctx.font = `800 ${isVertical ? 30 : 22}px ${FONT_SANS}`;
  ctx.fillText(
    entity ? formatEntityDisplayName(entity, lang) : claim.entity_id,
    textX,
    curY + (isVertical ? 28 : 20)
  );
  ctx.fillStyle = INK_MUTED;
  ctx.font = `400 ${isVertical ? 16 : 12.5}px ${FONT_SANS}`;
  ctx.fillText(
    `${entity ? formatEntityRole(entity, lang) : ""} · ${claim.made_at} · ${formatDeadline(
      claim.target_deadline,
      lang
    )}`,
    textX,
    curY + (isVertical ? 56 : 40)
  );

  curY += avSize + (isVertical ? 32 : 20);

  const layers = [
    {
      idx: "01",
      title: isZh ? "观点与一手原文" : "Claim & Verbatim Quote",
      body: `${pickClaimSummary(claim, lang)}  "${claim.exact_quote}"`,
    },
    {
      idx: "02",
      title: isZh ? "论据与底层前提" : "Reasoning & Premises",
      body: pickReasoningSummary(claim, lang),
    },
    {
      idx: "03",
      title: isZh ? "当前客观事实 (2026-12)" : "Current Fact (As of 2026-12)",
      body: verification ? pickCurrentFact(verification, lang) : "—",
    },
    {
      idx: "04",
      title: isZh ? "差距分析" : "Gap Analysis",
      body: verification ? pickGapAnalysis(verification, lang) : "—",
    },
  ];

  const availH = H - curY - (isVertical ? 72 : 44);
  const gapY = isVertical ? 18 : 10;
  const cardH = Math.floor((availH - gapY * 3) / 4);

  for (const layer of layers) {
    traceRoundedRect(ctx, padX, curY, W - padX * 2, cardH, 12);
    ctx.fillStyle = PANEL_BG;
    ctx.fill();
    ctx.strokeStyle = HAIRLINE;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = INK_DIM;
    ctx.font = `600 ${isVertical ? 14 : 11}px ${FONT_SANS}`;
    ctx.fillText(`${layer.idx} · ${layer.title}`, padX + 20, curY + (isVertical ? 30 : 22));

    const bodyFont = isVertical ? 18 : 13;
    ctx.fillStyle = INK;
    ctx.font = `400 ${bodyFont}px ${FONT_SANS}`;
    const lines = wrapTextLines(ctx, layer.body, W - padX * 2 - 40, isVertical ? 8 : 3);
    const lineH = isVertical ? 28 : 19;
    let ly = curY + (isVertical ? 60 : 44);
    for (const line of lines) {
      ctx.fillText(line, padX + 20, ly);
      ly += lineH;
    }

    curY += cardH + gapY;
  }

  ctx.fillStyle = INK_DIM;
  ctx.font = `400 ${isVertical ? 13 : 11}px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(`${claim.id}`, padX, H - (isVertical ? 28 : 16));
  ctx.textAlign = "right";
  ctx.fillText(
    isZh ? "AI Claims Radar · 四层逐字核验档案" : "AI Claims Radar · 4-Layer Verbatim Proof",
    W - padX,
    H - (isVertical ? 28 : 16)
  );

  const dataUrl = canvas.toDataURL("image/png");
  triggerDownload(
    dataUrl,
    `ai-claims-radar-${claim.id}-${aspect.replace(":", "x")}-${lang}.png`
  );
  return dataUrl;
}

/**
 * 3. Export Frameless Warm-Paper Entity Scorecard Poster PNG (1200×675)
 */
export async function exportEntityCardPng(
  entity: Entity,
  scorecard: ScorecardSnapshot | null,
  claims: EnrichedClaim[],
  asOfDate = "2026-12-06",
  lang: Lang = "en"
): Promise<string> {
  const isZh = lang === "zh";
  const W = 1200;
  const H = 675;
  const padX = 52;

  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";

  const av = getEntityAvatar(entity.id);
  const avatarImg = av ? await loadImage(av.src) : null;
  const tier = getSampleTier(scorecard?.resolved_predictions ?? 0);

  ctx.fillStyle = PAPER_BG;
  ctx.fillRect(0, 0, W, H);

  drawWordmark(ctx, padX, 46, 15);
  ctx.fillStyle = INK_DIM;
  ctx.font = `400 12px ${FONT_SANS}`;
  ctx.textAlign = "right";
  ctx.fillText(
    `${formatSampleTierDossierBadge(scorecard?.resolved_predictions ?? 0, isZh)} · ${asOfDate}`,
    W - padX,
    46
  );

  ctx.strokeStyle = HAIRLINE;
  ctx.beginPath();
  ctx.moveTo(padX, 64);
  ctx.lineTo(W - padX, 64);
  ctx.stroke();

  drawEditorialCircle(
    ctx,
    avatarImg,
    padX + 40,
    126,
    80,
    tier,
    getEntityMonogram(entity),
    entity.id,
    av?.kind ?? "portrait"
  );

  ctx.textAlign = "left";
  ctx.fillStyle = INK;
  ctx.font = `800 32px ${FONT_SANS}`;
  ctx.fillText(formatEntityDisplayName(entity, lang), padX + 100, 118);

  ctx.fillStyle = INK_MUTED;
  ctx.font = `400 14px ${FONT_SANS}`;
  ctx.fillText(
    `${formatEntityRole(entity, lang)} · ${formatRegion(entity.region, lang)}`,
    padX + 100,
    146
  );

  const strictColor = accuracySemanticColor(scorecard?.strict_accuracy_rate);
  ctx.textAlign = "right";
  ctx.fillStyle = INK_DIM;
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.fillText(isZh ? "严格准确率" : "Strict Accuracy", W - padX - 165, 102);
  ctx.fillStyle = strictColor;
  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillText(
    formatPercent(scorecard?.strict_accuracy_rate ?? null),
    W - padX - 165,
    148
  );

  ctx.fillStyle = INK_DIM;
  ctx.font = `500 11.5px ${FONT_SANS}`;
  ctx.fillText(isZh ? "方向准确率" : "Directional", W - padX, 102);
  ctx.fillStyle = INK;
  ctx.font = `700 40px ${FONT_SANS}`;
  ctx.fillText(
    formatPercent(scorecard?.directional_accuracy_rate ?? null),
    W - padX,
    148
  );

  const cardTop = 192;
  const cardH = 420;
  traceRoundedRect(ctx, padX, cardTop, W - padX * 2, cardH, 12);
  ctx.fillStyle = PANEL_BG;
  ctx.fill();
  ctx.strokeStyle = HAIRLINE;
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = INK_DIM;
  ctx.font = `600 12px ${FONT_SANS}`;
  ctx.fillText(
    isZh
      ? `代表性核验记录 (${scorecard?.resolved_predictions ?? 0}/${scorecard?.total_claims ?? claims.length} 已验证)`
      : `Verified Claims Snapshot (${scorecard?.resolved_predictions ?? 0}/${scorecard?.total_claims ?? claims.length} resolved)`,
    padX + 24,
    cardTop + 30
  );

  const topClaims = claims.slice(0, 3);
  let rowY = cardTop + 50;
  const rowH = 114;
  for (let i = 0; i < topClaims.length; i++) {
    const item = topClaims[i];
    const vk: Verdict = item.verification?.verdict ?? "pending";
    const vm = VERDICT_META[vk];
    if (i > 0) {
      ctx.strokeStyle = "#EFECE4";
      ctx.beginPath();
      ctx.moveTo(padX + 24, rowY - 8);
      ctx.lineTo(W - padX - 24, rowY - 8);
      ctx.stroke();
    }

    ctx.fillStyle = vm.dotHex;
    ctx.font = `600 12px ${FONT_SANS}`;
    ctx.fillText(
      `● ${isZh ? vm.codeZh : vm.en} · ${item.claim.made_at}`,
      padX + 24,
      rowY + 14
    );

    const gapCode = item.verification?.gap_taxonomy?.[0];
    if (gapCode) {
      ctx.textAlign = "right";
      ctx.fillStyle = INK_DIM;
      ctx.font = `400 11px ${FONT_SANS}`;
      ctx.fillText(formatTaxonomyCode(gapCode, lang), W - padX - 24, rowY + 14);
      ctx.textAlign = "left";
    }

    ctx.fillStyle = INK;
    ctx.font = `500 15px ${FONT_SANS}`;
    const lines = wrapTextLines(
      ctx,
      pickClaimSummary(item.claim, lang),
      W - padX * 2 - 48,
      3
    );
    let ly = rowY + 40;
    for (const l of lines) {
      ctx.fillText(l, padX + 24, ly);
      ly += 22;
    }
    rowY += rowH;
  }

  ctx.fillStyle = INK_DIM;
  ctx.font = `400 11px ${FONT_SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(
    isZh
      ? "双区合规防火墙 · 100% 逐字短引文与溯源链接"
      : "Two-Zone Fair-Use Firewall · 100% Verbatim Quotes + Links",
    padX,
    H - 22
  );
  ctx.textAlign = "right";
  ctx.fillText(`ai claims radar. · /entities/${entity.id}`, W - padX, H - 22);

  const dataUrl = canvas.toDataURL("image/png");
  triggerDownload(dataUrl, `ai-claims-radar-${entity.id}-${lang}-${asOfDate}.png`);
  return dataUrl;
}
