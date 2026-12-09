#!/usr/bin/env node
/**
 * AI Claims Radar — Editorial Data-Visualization Card Renderer
 *
 * Reads structured analytics from `insights/insights_data.json` plus local entity
 * portraits from `web/public/avatars/` and renders 14 publication-grade PNG cards
 * into `insights/charts/`:
 *   - 6 Xiaohongshu 3:4 carousel slides (1242 x 1660 px, ZH)
 *   - 8 X (Twitter) 16:9 widescreen cards (1600 x 900 px, 4 EN + 4 ZH)
 *
 * Usage:
 *   ego-browser nodejs scripts/render_insight_cards.mjs
 *   node scripts/render_insight_cards.mjs          (auto-uses Playwright or ego-browser)
 *   node scripts/render_insight_cards.mjs --only=xhs_01_cover_quadrant,x_01_quadrant_en
 */

import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");

const INSIGHTS_PATH = path.join(REPO_ROOT, "insights", "insights_data.json");
const SCORECARDS_PATH = path.join(REPO_ROOT, "public_bundle", "scorecards.json");
const AVATARS_JSON_PATH = path.join(REPO_ROOT, "web", "src", "lib", "avatars.json");
const AVATARS_DIR = path.join(REPO_ROOT, "web", "public", "avatars");
const INTER_FONTS_DIR = path.join(
  REPO_ROOT,
  "web",
  "node_modules",
  "@fontsource",
  "inter",
  "files"
);
const OUTPUT_DIR = path.join(REPO_ROOT, "insights", "charts");

// ---------------------------------------------------------------------------
// Palette & Metadata Constants (v22 Archival Magazine / Gallery Standard)
// ---------------------------------------------------------------------------

const COLORS = {
  paper: "#FAF8F4",
  surface: "#FFFFFF",
  surfaceTint: "#F5F1E9",
  ink: "#181715",
  inkBody: "#3A3732",
  inkMuted: "#686259",
  inkDim: "#8F887D",
  inkFaint: "#B1AAA0",
  hairline: "#E4DFD5",
  hairlineStrong: "#D4CDC1",
  emerald: "#1F6A4A",
  emeraldSoft: "#ECF5F0",
  emeraldBorder: "#C5E0D1",
  terracotta: "#B9382C",
  terracottaSoft: "#FBF0EE",
  terracottaBorder: "#EEC9C4",
  amber: "#A86214",
  amberSoft: "#FDF5E7",
  amberBorder: "#EAD3AF",
  usBlue: "#2B5B84",
  usBlueSoft: "#EDF3F8",
  cnRed: "#C2412D",
  cnRedSoft: "#FBF0ED",
  darkCard: "#181715",
  darkBorder: "#2E2C28",
};

const LOGO_PLATE_OVERRIDES = {
  ent_openai: "#FFFFFF",
  ent_anthropic: "#141413",
  ent_google_deepmind: "#FFFFFF",
  ent_deepseek: "#FFFFFF",
  ent_qwen: "#FFFFFF",
  ent_google_ai: "#FFFFFF",
  ent_meta_ai: "#FFFFFF",
  ent_nvidia: "#FFFFFF",
  ent_microsoft_ai: "#FFFFFF",
  ent_thinking_machines: "#FFFFFF",
  ent_tencent_hunyuan: "#FFFFFF",
  ent_xai: "#000000",
  ent_bytedance_seed: "#000000",
  ent_moonshot_kimi: "#0A0B0E",
  ent_zhipu: "#0D0D0F",
  ent_mistral: "#FF7000",
  ent_minimax: "#E11D6D",
  ent_aws_ml: "#FFFFFF",
  ent_apple_ml: "#FFFFFF",
  ent_cursor: "#F7F7F4",
  ent_huggingface: "#FFFFFF",
  ent_vercel: "#000000",
  ent_stepfun: "#000000",
  ent_xiaomi_mimo: "#000000",
  ent_baidu_ernie: "#FFFFFF",
};

const COMPACT_EN = {
  ent_sam_altman: "Altman",
  ent_dario_amodei: "Dario",
  ent_jensen_huang: "Jensen",
  ent_elon_musk: "Musk",
  ent_donald_trump: "Trump",
  ent_demis_hassabis: "Hassabis",
  ent_jeff_dean: "J. Dean",
  ent_yann_lecun: "LeCun",
  ent_andrej_karpathy: "Karpathy",
  ent_satya_nadella: "Nadella",
  ent_sundar_pichai: "Pichai",
  ent_mark_zuckerberg: "Zuckerberg",
  ent_alexandr_wang: "A. Wang",
  ent_lisa_su: "Lisa Su",
  ent_ilya_sutskever: "Ilya",
  ent_fei_fei_li: "Fei-Fei",
  ent_geoffrey_hinton: "Hinton",
  ent_yoshua_bengio: "Bengio",
  ent_marc_andreessen: "Andreessen",
  ent_masayoshi_son: "M. Son",
  ent_michael_truell: "Truell",
  ent_gary_marcus: "Marcus",
  ent_liang_wenfeng: "Liang WF",
  ent_robin_li: "Robin Li",
  ent_zhu_xiaohu: "Zhu XH",
  ent_wu_yongming: "Eddie Wu",
  ent_wang_xingxing: "Wang XX",
  ent_wang_xiaochuan: "Wang XC",
  ent_yang_zhilin: "Yang ZL",
  ent_yan_junjie: "Yan JJ",
  ent_zhang_peng: "Zhang P.",
  ent_kai_fu_lee: "Kai-Fu",
  ent_ma_huateng: "Pony Ma",
  ent_liang_rubo: "Liang RB",
  ent_ren_zhengfei: "Ren ZF",
  ent_lei_jun: "Lei Jun",
  ent_yao_shunyu: "Yao SY",
  ent_xiao_hong: "Xiao Hong",
  ent_lu_qi: "Qi Lu",
  ent_fu_sheng: "Fu Sheng",
  ent_openai: "OpenAI",
  ent_anthropic: "Anthropic",
  ent_meta_ai: "Meta AI",
};

const DISPLAY_EN = {
  ent_sam_altman: "Sam Altman",
  ent_dario_amodei: "Dario Amodei",
  ent_jensen_huang: "Jensen Huang",
  ent_elon_musk: "Elon Musk",
  ent_donald_trump: "Donald Trump",
  ent_demis_hassabis: "Demis Hassabis",
  ent_jeff_dean: "Jeff Dean",
  ent_yann_lecun: "Yann LeCun",
  ent_andrej_karpathy: "Andrej Karpathy",
  ent_satya_nadella: "Satya Nadella",
  ent_sundar_pichai: "Sundar Pichai",
  ent_mark_zuckerberg: "Mark Zuckerberg",
  ent_alexandr_wang: "Alexandr Wang",
  ent_lisa_su: "Lisa Su",
  ent_ilya_sutskever: "Ilya Sutskever",
  ent_fei_fei_li: "Fei-Fei Li",
  ent_geoffrey_hinton: "Geoffrey Hinton",
  ent_yoshua_bengio: "Yoshua Bengio",
  ent_marc_andreessen: "Marc Andreessen",
  ent_masayoshi_son: "Masayoshi Son",
  ent_michael_truell: "Michael Truell",
  ent_gary_marcus: "Gary Marcus",
  ent_liang_wenfeng: "Liang Wenfeng",
  ent_robin_li: "Robin Li",
  ent_zhu_xiaohu: "Allen Zhu",
  ent_wu_yongming: "Eddie Wu",
  ent_wang_xingxing: "Wang Xingxing",
  ent_wang_xiaochuan: "Wang Xiaochuan",
  ent_yang_zhilin: "Yang Zhilin",
  ent_yan_junjie: "Yan Junjie",
  ent_zhang_peng: "Zhang Peng",
  ent_kai_fu_lee: "Kai-Fu Lee",
  ent_ma_huateng: "Pony Ma",
  ent_liang_rubo: "Liang Rubo",
  ent_ren_zhengfei: "Ren Zhengfei",
  ent_lei_jun: "Lei Jun",
  ent_yao_shunyu: "Shunyu Yao",
  ent_xiao_hong: "Xiao Hong",
  ent_lu_qi: "Qi Lu",
  ent_fu_sheng: "Fu Sheng",
  ent_openai: "OpenAI",
  ent_anthropic: "Anthropic",
  ent_meta_ai: "Meta AI",
};

const SHORT_ZH = {
  ent_openai: "OpenAI",
  ent_anthropic: "Anthropic",
  ent_meta_ai: "Meta AI",
  ent_robin_li: "李彦宏",
  ent_zhu_xiaohu: "朱啸虎",
  ent_wu_yongming: "吴泳铭",
  ent_liang_wenfeng: "梁文锋",
  ent_wang_xingxing: "王兴兴",
  ent_wang_xiaochuan: "王小川",
  ent_yang_zhilin: "杨植麟",
  ent_yan_junjie: "闫俊杰",
  ent_zhang_peng: "张鹏",
  ent_kai_fu_lee: "李开复",
  ent_ma_huateng: "马化腾",
  ent_liang_rubo: "梁汝波",
  ent_ren_zhengfei: "任正非",
  ent_lei_jun: "雷军",
  ent_yao_shunyu: "姚顺雨",
  ent_xiao_hong: "肖弘",
  ent_lu_qi: "陆奇",
  ent_fu_sheng: "傅盛",
  ent_sam_altman: "奥特曼",
  ent_dario_amodei: "达里奥",
  ent_jensen_huang: "黄仁勋",
  ent_elon_musk: "马斯克",
  ent_donald_trump: "特朗普",
  ent_demis_hassabis: "哈萨比斯",
  ent_jeff_dean: "杰夫·迪恩",
  ent_yann_lecun: "杨立昆",
  ent_andrej_karpathy: "卡帕西",
  ent_satya_nadella: "纳德拉",
  ent_sundar_pichai: "皮查伊",
  ent_mark_zuckerberg: "扎克伯格",
  ent_alexandr_wang: "亚历山大·王",
  ent_lisa_su: "苏姿丰",
  ent_ilya_sutskever: "伊利亚",
  ent_fei_fei_li: "李飞飞",
  ent_geoffrey_hinton: "辛顿",
  ent_yoshua_bengio: "本吉奥",
  ent_marc_andreessen: "安德森",
  ent_masayoshi_son: "孙正义",
  ent_michael_truell: "特鲁埃尔",
  ent_gary_marcus: "马库斯",
};

const ENTITY_AFFILIATION = {
  ent_sam_altman: { en: "OpenAI", zh: "OpenAI" },
  ent_robin_li: { en: "Baidu", zh: "百度" },
  ent_yang_zhilin: { en: "Moonshot / Kimi", zh: "月之暗面 Kimi" },
  ent_openai: { en: "Official Blog", zh: "官方实验室" },
  ent_lei_jun: { en: "Xiaomi", zh: "小米" },
  ent_michael_truell: { en: "Cursor", zh: "Cursor" },
  ent_zhang_peng: { en: "Zhipu AI", zh: "智谱 AI" },
  ent_demis_hassabis: { en: "Google DeepMind", zh: "DeepMind" },
  ent_liang_wenfeng: { en: "DeepSeek", zh: "DeepSeek" },
  ent_elon_musk: { en: "Tesla / xAI", zh: "Tesla · xAI" },
  ent_zhu_xiaohu: { en: "GSR Ventures", zh: "金沙江创投" },
  ent_dario_amodei: { en: "Anthropic", zh: "Anthropic" },
  ent_mark_zuckerberg: { en: "Meta", zh: "Meta" },
  ent_masayoshi_son: { en: "SoftBank", zh: "软银" },
  ent_jeff_dean: { en: "Google", zh: "Google" },
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function accInk(pct) {
  if (pct === null || pct === undefined) return COLORS.inkDim;
  if (pct >= 70) return COLORS.emerald;
  if (pct >= 50) return COLORS.inkMuted;
  return COLORS.terracotta;
}

function accBarFill(pct) {
  if (pct >= 70) return COLORS.emerald;
  if (pct >= 55) return "#5C584F";
  if (pct >= 50) return "#8C7A5B";
  return COLORS.terracotta;
}

function nameFor(entityId, fallback, lang, compact = false) {
  if (lang === "zh") return SHORT_ZH[entityId] || fallback || entityId;
  if (compact) return COMPACT_EN[entityId] || DISPLAY_EN[entityId] || fallback || entityId;
  return DISPLAY_EN[entityId] || fallback || entityId;
}

function estimateTextWidth(text, fontSize = 11.5) {
  let width = 0;
  for (const ch of String(text)) {
    if (/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch)) {
      width += fontSize * 1.06;
    } else {
      width += fontSize * 0.62;
    }
  }
  return width + 8;
}

function rectsOverlap(a, b, pad = 2) {
  return !(
    a.x2 + pad <= b.x1 ||
    a.x1 - pad >= b.x2 ||
    a.y2 + pad <= b.y1 ||
    a.y1 - pad >= b.y2
  );
}

function truncateQuote(quote, maxChars) {
  const clean = String(quote || "").replace(/\s+/g, " ").trim();
  if (clean.length <= maxChars) return clean;
  let cut = clean.slice(0, maxChars);
  const isAsciiHeavy = /^[A-Za-z0-9\s.,;:'"!?()\-–—%$/]+$/.test(cut.slice(0, 24));
  if (isAsciiHeavy) {
    const lastSpace = cut.lastIndexOf(" ");
    if (lastSpace > maxChars * 0.6) {
      cut = cut.slice(0, lastSpace);
    }
    cut = cut.replace(/[,;:\-–—\s]+$/, "");
  } else {
    // Avoid leaving a dangling single character right after Chinese sentence/clause punctuation
    cut = cut.replace(/[，。、；：！？][^，。、；：！？]{1,2}$/, "");
    cut = cut.replace(/[，。、；：！？\s]+$/, "");
  }
  return cut.trimEnd() + "…";
}

function avatarHtml(avatars, entityId, size, extraStyle = "") {
  const entry = avatars[entityId];
  const src = entry?.src ? entry.src : "";
  const isLogo = entry?.kind === "logo";
  const plate = isLogo ? LOGO_PLATE_OVERRIDES[entityId] || "#FFFFFF" : "#EDE9E0";
  const imgStyle = isLogo
    ? `width:72%;height:72%;object-fit:contain;`
    : `width:100%;height:100%;object-fit:cover;object-position:50% 18%;`;
  return `
    <div style="
      width:${size}px;height:${size}px;border-radius:9999px;overflow:hidden;
      background:${plate};border:2.5px solid #FFFFFF;
      box-shadow:0 2px 8px rgba(24,20,14,0.12), 0 0 0 1px rgba(24,20,14,0.08);
      display:flex;align-items:center;justify-content:center;flex-shrink:0;${extraStyle}
    ">
      ${src ? `<img src="${esc(src)}" alt="" style="${imgStyle}" />` : ""}
    </div>
  `;
}

function avatarClusterHtml(avatars, entityIds, size = 34, overlap = -9) {
  return `
    <div style="display:flex;align-items:center;flex-shrink:0;">
      ${entityIds
        .map((id, i) =>
          avatarHtml(
            avatars,
            id,
            size,
            `${i > 0 ? `margin-left:${overlap}px;` : ""}position:relative;z-index:${
              entityIds.length - i
            };`
          )
        )
        .join("")}
    </div>
  `;
}

// ---------------------------------------------------------------------------
// Shared HTML Document Shell (Local Inter WOFF2 + Crisp @2x Half-Scale Frame)
// ---------------------------------------------------------------------------

function buildPageHtml({ width, height, title, bodyHtml }) {
  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${esc(title)}</title>
<style>
  @font-face {
    font-family: "Inter";
    src: url("/fonts/inter-latin-400-normal.woff2") format("woff2");
    font-weight: 400;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: "Inter";
    src: url("/fonts/inter-latin-500-normal.woff2") format("woff2");
    font-weight: 500;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: "Inter";
    src: url("/fonts/inter-latin-600-normal.woff2") format("woff2");
    font-weight: 600;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: "Inter";
    src: url("/fonts/inter-latin-700-normal.woff2") format("woff2");
    font-weight: 700;
    font-style: normal;
    font-display: block;
  }
  @font-face {
    font-family: "Inter";
    src: url("/fonts/inter-latin-800-normal.woff2") format("woff2");
    font-weight: 800;
    font-style: normal;
    font-display: block;
  }
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }
  html, body {
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    background: ${COLORS.paper};
    font-family: "Inter", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", -apple-system, BlinkMacSystemFont, sans-serif;
    color: ${COLORS.ink};
  }
  .artboard {
    width: ${width}px;
    height: ${height}px;
    background: ${COLORS.paper};
    position: relative;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .tabular {
    font-variant-numeric: tabular-nums;
  }
  .panel {
    background: ${COLORS.surface};
    border: 1px solid ${COLORS.hairline};
    border-radius: 16px;
    box-shadow: 0 2px 10px rgba(24, 20, 14, 0.028);
  }
  .eyebrow {
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: ${COLORS.inkDim};
    display: inline-flex;
    align-items: center;
    gap: 10px;
  }
  .eyebrow-bar {
    width: 24px;
    height: 3px;
    border-radius: 2px;
    background: ${COLORS.emerald};
    display: inline-block;
  }
  .eyebrow-bar.red {
    background: ${COLORS.terracotta};
  }
  .eyebrow-bar.amber {
    background: ${COLORS.amber};
  }
  .colophon {
    display: flex;
    align-items: center;
    justify-content: space-between;
    border-top: 1px solid ${COLORS.hairline};
    color: ${COLORS.inkDim};
    font-size: 14px;
    font-weight: 500;
    flex-shrink: 0;
  }
  .repo-pill {
    font-weight: 600;
    color: ${COLORS.inkMuted};
    letter-spacing: 0.01em;
  }
  .slide-pill {
    display: inline-flex;
    align-items: center;
    padding: 5px 13px;
    border-radius: 999px;
    background: ${COLORS.surfaceTint};
    border: 1px solid ${COLORS.hairline};
    color: ${COLORS.inkMuted};
    font-size: 14px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
</style>
</head>
<body>
  <div class="artboard" id="artboard">
    ${bodyHtml}
  </div>
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// Proven v22 Zero-Overlap, Monotonic-X Quadrant SVG Builder
// ---------------------------------------------------------------------------

function buildQuadrantSvg({
  leaders,
  avatars,
  lang,
  svgW,
  svgH,
  coreIconSize = 46,
  midIconSize = 38,
  nameFontSize = 11.5,
  subFontSize = 9.8,
  maxDriftPxX = 92,
}) {
  const isZh = lang === "zh";
  const MEDIAN_ACC = 68;
  const COIN_FLIP_ACC = 50;

  const pad = { top: 44, right: 32, bottom: 40, left: 32 };
  const plotW = svgW - pad.left - pad.right;
  const innerX = Math.round(plotW * 0.042);
  const usableW = plotW - innerX * 2;
  const topPlotY = pad.top + 16;
  const bottomPlotY = svgH - pad.bottom - 16;
  const crossY = Math.round((topPlotY + bottomPlotY) / 2);

  const maxRes = Math.max(21, ...leaders.map((l) => l.resolved_predictions));
  const xMinVal = 4.4;
  const xMaxVal = Math.max(22, Math.ceil(maxRes * 1.08));
  const xCrossVal = 9.49;
  const splitThreshold = 10;
  const xTicks = [5, 7, 10, 14, maxRes];

  const mapX = (val) => {
    const clamped = Math.min(xMaxVal, Math.max(xMinVal, val));
    const t =
      (Math.log(clamped) - Math.log(xMinVal)) /
      (Math.log(xMaxVal) - Math.log(xMinVal));
    return pad.left + innerX + t * usableW;
  };

  const yMin = 20;
  const yMax = 94;
  const upperBottomY = crossY - 64;
  const lowerTopY = crossY + 44;

  const mapY = (accPct) => {
    const clamped = Math.min(yMax, Math.max(yMin, accPct));
    if (clamped > MEDIAN_ACC) {
      return (
        topPlotY +
        ((yMax - clamped) / (yMax - (MEDIAN_ACC + 1))) * (upperBottomY - topPlotY)
      );
    }
    return (
      lowerTopY + ((MEDIAN_ACC - clamped) / (MEDIAN_ACC - yMin)) * (bottomPlotY - lowerTopY)
    );
  };

  const crossX = mapX(xCrossVal);
  const coinFlipY = mapY(COIN_FLIP_ACC);

  // Build working nodes
  const nodes = leaders.map((l, idx) => {
    const isCore = l.resolved_predictions >= 10;
    const accPct =
      typeof l.exact_strict_rate === "number"
        ? Math.round(l.exact_strict_rate * 100)
        : Math.round(l.strict_accuracy_pct);
    const resolvedCount = l.resolved_predictions;
    const pendingDelta = Math.max(0, l.total_claims - resolvedCount);
    const effectiveCalls = Math.max(0.9, resolvedCount) + Math.min(0.42, pendingDelta * 0.045);

    const iconSize = isCore ? coreIconSize : midIconSize;
    const displayName = nameFor(l.entity_id, isZh ? l.name_zh : l.name_en, lang, !isZh);
    const accLabel = `${accPct}%`;
    const callsSuffix = isZh ? ` · ${resolvedCount}条` : ` · ${resolvedCount}`;
    const subLine = `${accLabel}${callsSuffix}`;

    const nameW = estimateTextWidth(displayName, nameFontSize);
    const subW = estimateTextWidth(subLine, subFontSize);
    const captionW = Math.max(iconSize + 8, nameW, subW);
    const captionH = Math.round(nameFontSize + subFontSize + 9);

    const halfIcon = iconSize / 2;
    const boxW = captionW;
    const boxTop = halfIcon;
    const boxBottom = halfIcon + captionH;

    const ax = mapX(effectiveCalls);
    const ay = mapY(accPct);

    return {
      ...l,
      isCore,
      tierRank: isCore ? 0 : 1,
      accPct,
      resolvedCount,
      anchorX: ax,
      anchorY: ay,
      cx: ax + ((idx % 5) - 2) * 1.5,
      cy: ay + (((idx * 3) % 5) - 2) * 1.5,
      iconSize,
      captionW,
      captionH,
      boxW,
      boxTop,
      boxBottom,
      displayName,
      accLabel,
      callsSuffix,
      subLine,
      statAccColor: accInk(accPct),
      isRight: resolvedCount >= splitThreshold,
      isAbove: accPct > MEDIAN_ACC,
    };
  });

  // Static obstacles (corner tags, axis labels, median badge, 50% coin-flip label)
  const staticObstacles = [
    { x1: pad.left, y1: pad.top - 28, x2: pad.left + 215, y2: pad.top + 8 },
    { x1: svgW - pad.right - 225, y1: pad.top - 28, x2: svgW - pad.right, y2: pad.top + 8 },
    { x1: crossX - 105, y1: pad.top - 28, x2: crossX + 105, y2: pad.top + 10 },
    { x1: pad.left, y1: svgH - pad.bottom - 8, x2: pad.left + 195, y2: svgH - pad.bottom + 26 },
    {
      x1: svgW - pad.right - 200,
      y1: svgH - pad.bottom - 8,
      x2: svgW - pad.right,
      y2: svgH - pad.bottom + 26,
    },
    { x1: crossX - 105, y1: svgH - pad.bottom - 8, x2: crossX + 105, y2: svgH - pad.bottom + 26 },
    { x1: pad.left, y1: crossY - 24, x2: pad.left + 135, y2: crossY + 20 },
    { x1: svgW - pad.right - 140, y1: crossY - 24, x2: svgW - pad.right, y2: crossY + 20 },
    { x1: crossX - 96, y1: crossY + 2, x2: crossX - 4, y2: crossY + 24 },
    { x1: svgW - pad.right - 145, y1: coinFlipY - 22, x2: svgW - pad.right, y2: coinFlipY + 5 },
  ];

  const padX = 5.0;
  const padY = 4.5;
  const totalIters = 520;
  const springCutoff = 120;
  const axisGap = 15;
  const pxPerPpUpper = (upperBottomY - topPlotY) / (yMax - (MEDIAN_ACC + 1));
  const pxPerPpLower = (bottomPlotY - lowerTopY) / (MEDIAN_ACC - yMin);

  const getNodeRect = (n) => ({
    x1: n.cx - n.boxW / 2,
    y1: n.cy - n.boxTop,
    x2: n.cx + n.boxW / 2,
    y2: n.cy + n.boxBottom,
  });

  const getBounds = (n, enforceX = true, enforceY = true, xLim = maxDriftPxX, yPp = 5.2) => {
    let minX = n.isRight ? crossX + n.boxW / 2 + axisGap : pad.left + n.boxW / 2 + 6;
    let maxX = n.isRight ? svgW - pad.right - n.boxW / 2 - 6 : crossX - n.boxW / 2 - axisGap;

    if (enforceX && Number.isFinite(xLim)) {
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

    let minY = pad.top + n.boxTop + 6;
    let maxY = svgH - pad.bottom - n.boxBottom - 6;
    if (n.isAbove) {
      maxY = crossY - n.boxBottom - axisGap;
    } else {
      minY = crossY + n.boxTop + 20;
    }

    if (enforceY && Number.isFinite(yPp)) {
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

  // Step 1a: Order-preserving bounded 2D repulsion
  for (let iter = 0; iter < totalIters; iter++) {
    const spring = iter < springCutoff ? 0.08 : 0;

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
          const dirX =
            a.resolvedCount !== b.resolvedCount
              ? a.resolvedCount < b.resolvedCount
                ? 1
                : -1
              : dx === 0
              ? (i + j) % 2 === 0
                ? 1
                : -1
              : Math.sign(dx);
          const dirY =
            a.accPct !== b.accPct
              ? a.accPct > b.accPct
                ? 1
                : -1
              : dy === 0
              ? (i * 3 + j) % 2 === 0
                ? 1
                : -1
              : Math.sign(dy);

          if (overlapX < overlapY * 1.35) {
            const push = overlapX * 1.05;
            a.cx -= dirX * push * 0.5;
            b.cx += dirX * push * 0.5;
            const nudgeY = Math.min(overlapY, 8) * 0.14;
            a.cy -= dirY * nudgeY;
            b.cy += dirY * nudgeY;
          } else {
            const push = overlapY * 1.05;
            a.cy -= dirY * push * 0.5;
            b.cy += dirY * push * 0.5;
            const nudgeX = Math.min(overlapX, 12) * 0.18;
            a.cx -= dirX * nudgeX;
            b.cx += dirX * nudgeX;
          }
        }
      }
    }

    for (const n of nodes) {
      if (spring > 0) {
        n.cx += (n.anchorX - n.cx) * spring;
        n.cy += (n.anchorY - n.cy) * spring;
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
      const bnd = getBounds(n, true, true);
      n.cx = Math.min(bnd.maxX, Math.max(bnd.minX, n.cx));
      if (bnd.minY < bnd.maxY) n.cy = Math.min(bnd.maxY, Math.max(bnd.minY, n.cy));
    }
  }

  // Step 1b: Exact monotonic-X settle pass
  const placedRects = [...staticObstacles];
  const placedMeta = [];
  const settleOrder = [...nodes].sort(
    (a, b) => a.tierRank - b.tierRank || b.resolvedCount - a.resolvedCount
  );
  const settlePad = 3.0;

  for (const n of settleOrder) {
    const curRect = getNodeRect(n);
    if (!placedRects.some((r) => rectsOverlap(curRect, r, settlePad))) {
      placedRects.push(curRect);
      placedMeta.push({ res: n.resolvedCount, cx: n.cx });
      continue;
    }
    let bestX = n.cx;
    let bestY = n.cy;
    let found = false;
    const passes = [
      { ex: true, ey: true, xl: maxDriftPxX, yp: 5.2, xw: 4, yw: 24 },
      { ex: true, ey: true, xl: maxDriftPxX * 1.25, yp: 5.8, xw: 5, yw: 28 },
      { ex: true, ey: true, xl: maxDriftPxX * 1.55, yp: 6.5, xw: 6, yw: 32 },
      { ex: false, ey: false, xl: Infinity, yp: Infinity, xw: 8, yw: 36 },
    ];
    for (const p of passes) {
      const { minX, maxX, minY, maxY } = getBounds(n, p.ex, p.ey, p.xl, p.yp);
      if (minX > maxX || minY > maxY) continue;
      let bestScore = Infinity;
      for (let tx = minX; tx <= maxX; tx += 6) {
        for (let ty = minY; ty <= maxY; ty += 5) {
          const dxA = tx - n.anchorX;
          const dyA = ty - n.anchorY;
          let score = p.xw * dxA * dxA + p.yw * dyA * dyA;
          for (const pm of placedMeta) {
            if (pm.res <= n.resolvedCount - 2 && tx < pm.cx + 12) score += 250000;
            if (pm.res >= n.resolvedCount + 2 && tx > pm.cx - 12) score += 250000;
          }
          if (score >= bestScore) continue;
          const cand = {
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
    if (found) {
      n.cx = bestX;
      n.cy = bestY;
    }
    placedRects.push(getNodeRect(n));
    placedMeta.push({ res: n.resolvedCount, cx: n.cx });
  }

  // Compute exact solver diagnostics
  let boxOv = 0;
  let sliced = 0;
  let xInv = 0;
  let maxDriftY = 0;
  let aboveCount = 0;
  let belowCount = 0;
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    if (a.isAbove) aboveCount++;
    else belowCount++;
    const ar = getNodeRect(a);
    if (ar.x1 < crossX && ar.x2 > crossX) sliced++;
    if (ar.y1 < crossY && ar.y2 > crossY) sliced++;
    const driftY = Math.abs(
      (a.cy - a.anchorY) / (a.isAbove ? pxPerPpUpper : pxPerPpLower)
    );
    if (driftY > maxDriftY) maxDriftY = driftY;
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      const br = getNodeRect(b);
      if (rectsOverlap(ar, br, 0)) boxOv++;
      if (a.resolvedCount <= b.resolvedCount - 2 && a.cx > b.cx + 14) xInv++;
      if (b.resolvedCount <= a.resolvedCount - 2 && b.cx > a.cx + 14) xInv++;
    }
  }

  // Z-order: mid below, core on top
  const ordered = [...nodes].sort((a, b) => b.tierRank - a.tierRank);
  const allNodeRects = ordered.map(getNodeRect);
  const originLabelRect = { x1: crossX - 96, y1: crossY + 2, x2: crossX - 4, y2: crossY + 24 };

  // Build tick marks (auto-suppressed if colliding with portrait/caption or origin label)
  const yTickValues = [90, 80, 60, 40, 25];
  const yTicksSvg = yTickValues
    .map((pct) => {
      const ty = mapY(pct);
      const tickRect = { x1: crossX - 36, y1: ty - 9, x2: crossX - 4, y2: ty + 9 };
      const collides =
        rectsOverlap(tickRect, originLabelRect, 3) ||
        allNodeRects.some((r) => rectsOverlap(tickRect, r, 3));
      if (collides) {
        return `<line x1="${(crossX - 3).toFixed(1)}" y1="${ty.toFixed(1)}" x2="${(crossX + 3).toFixed(
          1
        )}" y2="${ty.toFixed(1)}" stroke="#C8C0B4" stroke-width="1" />`;
      }
      return `
        <line x1="${(crossX - 4).toFixed(1)}" y1="${ty.toFixed(1)}" x2="${(crossX + 4).toFixed(
        1
      )}" y2="${ty.toFixed(1)}" stroke="#C2B9AC" stroke-width="1" />
        <text x="${(crossX - 9).toFixed(1)}" y="${(ty + 3.5).toFixed(
        1
      )}" text-anchor="end" fill="#8C857A" font-size="11" font-weight="600" class="tabular">${pct}%</text>
      `;
    })
    .join("");

  const xTicksSvg = xTicks
    .map((cnt) => {
      const tx = mapX(cnt);
      const tickRect = { x1: tx - 18, y1: crossY + 4, x2: tx + 18, y2: crossY + 22 };
      const collides =
        rectsOverlap(tickRect, originLabelRect, 4) ||
        allNodeRects.some((r) => rectsOverlap(tickRect, r, 3));
      if (collides) {
        return `<line x1="${tx.toFixed(1)}" y1="${(crossY - 3).toFixed(1)}" x2="${tx.toFixed(
          1
        )}" y2="${(crossY + 3).toFixed(1)}" stroke="#C8C0B4" stroke-width="1" />`;
      }
      return `
        <line x1="${tx.toFixed(1)}" y1="${(crossY - 4).toFixed(1)}" x2="${tx.toFixed(
        1
      )}" y2="${(crossY + 4).toFixed(1)}" stroke="#C2B9AC" stroke-width="1" />
        <text x="${tx.toFixed(1)}" y="${(crossY + 17).toFixed(
        1
      )}" text-anchor="middle" fill="#8C857A" font-size="11" font-weight="600" class="tabular">${cnt}${
        isZh ? "条" : ""
      }</text>
      `;
    })
    .join("");

  const defsSvg = ordered
    .map((n, i) => {
      const r = n.iconSize / 2;
      return `<clipPath id="qclip-${i}"><circle cx="${n.cx.toFixed(1)}" cy="${n.cy.toFixed(
        1
      )}" r="${r.toFixed(1)}" /></clipPath>`;
    })
    .join("\n");

  const nodesSvg = ordered
    .map((n, i) => {
      const av = avatars[n.entity_id];
      const src = av?.src || "";
      const isLogo = av?.kind === "logo";
      const plate = isLogo ? LOGO_PLATE_OVERRIDES[n.entity_id] || "#FFFFFF" : "#EDE9E0";
      const r = n.iconSize / 2;
      const imgPad = isLogo ? n.iconSize * 0.14 : 0;
      const imgSize = n.iconSize - imgPad * 2;
      const op = n.isCore ? 1 : 0.92;
      const nameY = n.cy + r + nameFontSize + 2.5;
      const subY = nameY + subFontSize + 2.5;
      return `
        <g opacity="${op}">
          <circle cx="${n.cx.toFixed(1)}" cy="${n.cy.toFixed(1)}" r="${(r + 2.5).toFixed(
        1
      )}" fill="#FFFFFF" filter="url(#qShadow)" />
          <circle cx="${n.cx.toFixed(1)}" cy="${n.cy.toFixed(1)}" r="${r.toFixed(
        1
      )}" fill="${plate}" />
          ${
            src
              ? `<image href="${esc(src)}" x="${(n.cx - imgSize / 2).toFixed(1)}" y="${(
                  n.cy -
                  imgSize / 2
                ).toFixed(1)}" width="${imgSize.toFixed(1)}" height="${imgSize.toFixed(
                  1
                )}" preserveAspectRatio="${
                  isLogo ? "xMidYMid meet" : "xMidYMin slice"
                }" clip-path="url(#qclip-${i})" />`
              : ""
          }
          <circle cx="${n.cx.toFixed(1)}" cy="${n.cy.toFixed(1)}" r="${r.toFixed(
        1
      )}" fill="none" stroke="rgba(24,20,14,0.10)" stroke-width="1" />
          <text x="${n.cx.toFixed(1)}" y="${nameY.toFixed(
        1
      )}" text-anchor="middle" fill="${n.isCore ? "#181715" : "#2D2A26"}" font-size="${nameFontSize}" font-weight="${
        n.isCore ? 700 : 600
      }" letter-spacing="-0.01em">${esc(n.displayName)}</text>
          <text x="${n.cx.toFixed(1)}" y="${subY.toFixed(
        1
      )}" text-anchor="middle" font-size="${subFontSize}" class="tabular">
            <tspan fill="${n.statAccColor}" font-weight="700">${esc(n.accLabel)}</tspan>
            <tspan fill="#9E968B" font-weight="500">${esc(n.callsSuffix)}</tspan>
          </text>
        </g>
      `;
    })
    .join("\n");

  const corners = isZh
    ? {
        tl: "精准狙击手 · 少而精",
        tr: "高频预言王 · 多且准",
        bl: "谨慎失准区",
        br: "高频画饼区 · 多且偏",
        topAxis: "高准确率",
        bottomAxis: "低准确率",
        leftAxis: "克制发声",
        rightAxis: "高频发声",
        medianTag: "68% 中位数",
        coinTag: "50% 抛硬币线",
      }
    : {
        tl: "SELECTIVE SNIPERS",
        tr: "HIGH-VOLUME ORACLES",
        bl: "QUIET MISSES",
        br: "LOUD & WRONG",
        topAxis: "HIGHER ACCURACY",
        bottomAxis: "LOWER ACCURACY",
        leftAxis: "FEWER CALLS",
        rightAxis: "MORE CALLS",
        medianTag: "68% Median",
        coinTag: "50% Coin Flip",
      };

  const svg = `
  <svg viewBox="0 0 ${svgW} ${svgH}" width="${svgW}" height="${svgH}" xmlns="http://www.w3.org/2000/svg" style="display:block;">
    <defs>
      <filter id="qShadow" x="-25%" y="-25%" width="150%" height="150%">
        <feDropShadow dx="0" dy="2" stdDeviation="2.6" flood-color="#18140E" flood-opacity="0.11" />
      </filter>
      <linearGradient id="trWash" x1="0%" y1="100%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#1F6A4A" stop-opacity="0" />
        <stop offset="100%" stop-color="#1F6A4A" stop-opacity="0.048" />
      </linearGradient>
      <linearGradient id="brWash" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#B9382C" stop-opacity="0" />
        <stop offset="100%" stop-color="#B9382C" stop-opacity="0.042" />
      </linearGradient>
      ${defsSvg}
    </defs>

    <!-- Subtle Archival Quadrant Washes -->
    <rect x="${crossX.toFixed(1)}" y="${pad.top}" width="${(svgW - pad.right - crossX).toFixed(
    1
  )}" height="${(crossY - pad.top).toFixed(1)}" fill="url(#trWash)" />
    <rect x="${crossX.toFixed(1)}" y="${crossY.toFixed(1)}" width="${(
    svgW -
    pad.right -
    crossX
  ).toFixed(1)}" height="${(svgH - pad.bottom - crossY).toFixed(1)}" fill="url(#brWash)" />

    <!-- Subtle 50% Coin-Flip Reference Line -->
    <line x1="${pad.left}" y1="${coinFlipY.toFixed(1)}" x2="${svgW - pad.right}" y2="${coinFlipY.toFixed(
    1
  )}" stroke="#C8C0B4" stroke-width="1.2" stroke-dasharray="5 5" />
    <text x="${svgW - pad.right - 2}" y="${(coinFlipY - 6).toFixed(
    1
  )}" text-anchor="end" fill="#9E9589" font-size="11" font-weight="600" letter-spacing="0.02em">${esc(
    corners.coinTag
  )}</text>

    <!-- Main Hairline Axes -->
    <line x1="${pad.left}" y1="${crossY.toFixed(1)}" x2="${svgW - pad.right}" y2="${crossY.toFixed(
    1
  )}" stroke="#C9C1B5" stroke-width="1.4" />
    <line x1="${crossX.toFixed(1)}" y1="${pad.top}" x2="${crossX.toFixed(1)}" y2="${
    svgH - pad.bottom
  }" stroke="#C9C1B5" stroke-width="1.4" />

    <!-- 4 Crisp Open Chevrons -->
    <path d="M ${(crossX - 5).toFixed(1)} ${pad.top + 7} L ${crossX.toFixed(1)} ${
    pad.top
  } L ${(crossX + 5).toFixed(1)} ${pad.top + 7}" fill="none" stroke="#9C9488" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M ${(crossX - 5).toFixed(1)} ${svgH - pad.bottom - 7} L ${crossX.toFixed(1)} ${
    svgH - pad.bottom
  } L ${(crossX + 5).toFixed(1)} ${svgH - pad.bottom - 7}" fill="none" stroke="#9C9488" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M ${pad.left + 7} ${(crossY - 5).toFixed(1)} L ${pad.left} ${crossY.toFixed(
    1
  )} L ${pad.left + 7} ${(crossY + 5).toFixed(1)}" fill="none" stroke="#9C9488" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M ${svgW - pad.right - 7} ${(crossY - 5).toFixed(1)} L ${
    svgW - pad.right
  } ${crossY.toFixed(1)} L ${svgW - pad.right - 7} ${(crossY + 5).toFixed(
    1
  )}" fill="none" stroke="#9C9488" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" />

    <!-- Axis Terminal Labels -->
    <text x="${crossX.toFixed(1)}" y="${pad.top - 12}" text-anchor="middle" fill="#686259" font-size="11.5" font-weight="700" letter-spacing="0.08em">${esc(
    corners.topAxis
  )}</text>
    <text x="${crossX.toFixed(1)}" y="${
    svgH - pad.bottom + 22
  }" text-anchor="middle" fill="#8C857A" font-size="11.5" font-weight="700" letter-spacing="0.08em">${esc(
    corners.bottomAxis
  )}</text>
    <text x="${pad.left + 4}" y="${(crossY - 10).toFixed(
    1
  )}" text-anchor="start" fill="#8C857A" font-size="11" font-weight="700" letter-spacing="0.07em">${esc(
    corners.leftAxis
  )}</text>
    <text x="${svgW - pad.right - 4}" y="${(crossY - 10).toFixed(
    1
  )}" text-anchor="end" fill="#8C857A" font-size="11" font-weight="700" letter-spacing="0.07em">${esc(
    corners.rightAxis
  )}</text>

    <!-- Origin Median Pill -->
    <text x="${(crossX - 10).toFixed(1)}" y="${(crossY + 17).toFixed(
    1
  )}" text-anchor="end" fill="#686259" font-size="11.5" font-weight="700" class="tabular">${esc(
    corners.medianTag
  )}</text>

    <!-- Corner Quadrant Archetypes -->
    <text x="${pad.left + 2}" y="${pad.top - 12}" text-anchor="start" fill="#7D766B" font-size="11.5" font-weight="700" letter-spacing="0.05em">${esc(
    corners.tl
  )}</text>
    <text x="${svgW - pad.right - 2}" y="${pad.top - 12}" text-anchor="end" fill="${
    COLORS.emerald
  }" font-size="11.5" font-weight="700" letter-spacing="0.05em">${esc(corners.tr)}</text>
    <text x="${pad.left + 2}" y="${
    svgH - pad.bottom + 22
  }" text-anchor="start" fill="#9A9388" font-size="11.5" font-weight="700" letter-spacing="0.05em">${esc(
    corners.bl
  )}</text>
    <text x="${svgW - pad.right - 2}" y="${svgH - pad.bottom + 22}" text-anchor="end" fill="${
    COLORS.terracotta
  }" font-size="11.5" font-weight="700" letter-spacing="0.05em">${esc(corners.br)}</text>

    <!-- Adaptive Axis Ticks -->
    ${yTicksSvg}
    ${xTicksSvg}

    <!-- Circular Portrait Nodes -->
    ${nodesSvg}
  </svg>`;

  return {
    svg,
    metrics: {
      count: nodes.length,
      aboveCount,
      belowCount,
      boxOv,
      sliced,
      xInv,
      maxDriftY: Number(maxDriftY.toFixed(2)),
    },
  };
}

// ---------------------------------------------------------------------------
// Reusable Visualization Components (Archetypes, Topics, US vs CN, Dumbbell)
// ---------------------------------------------------------------------------

function buildDumbbellRowSvg({ strictPct, dirPct, width, height = 34 }) {
  const padL = 50;
  const padR = 56;
  const trackW = width - padL - padR;
  const cy = height / 2;
  const xFor = (v) => padL + (Math.min(100, Math.max(0, v)) / 100) * trackW;
  const sx = xFor(strictPct);
  const dx = xFor(dirPct);
  const strictColor = accInk(strictPct);

  return `
    <svg width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" xmlns="http://www.w3.org/2000/svg" style="display:block;overflow:visible;">
      <!-- Track & 50% Guide -->
      <line x1="${padL}" y1="${cy}" x2="${padL + trackW}" y2="${cy}" stroke="#ECE7DE" stroke-width="3" stroke-linecap="round" />
      <line x1="${xFor(50).toFixed(1)}" y1="4" x2="${xFor(50).toFixed(1)}" y2="${height - 4}" stroke="#D0C8BC" stroke-width="1.2" stroke-dasharray="3 3" />
      <!-- Connector Bar -->
      <line x1="${sx.toFixed(1)}" y1="${cy}" x2="${dx.toFixed(1)}" y2="${cy}" stroke="#D59546" stroke-width="5.5" stroke-linecap="round" />
      <!-- Strict Dot -->
      <circle cx="${sx.toFixed(1)}" cy="${cy}" r="6.5" fill="${strictColor}" stroke="#FFFFFF" stroke-width="2" />
      <!-- Directional Dot -->
      <circle cx="${dx.toFixed(1)}" cy="${cy}" r="7" fill="${COLORS.emerald}" stroke="#FFFFFF" stroke-width="2" />
      <!-- Crisp White-Haloed Non-Overlapping Labels -->
      <text x="${(sx - 12).toFixed(1)}" y="${(cy + 4.5).toFixed(
    1
  )}" text-anchor="end" fill="${strictColor}" font-size="13.5" font-weight="700" class="tabular" style="paint-order:stroke;stroke:#FFFFFF;stroke-width:6px;stroke-linejoin:round;">${strictPct}%</text>
      <text x="${(dx + 12).toFixed(1)}" y="${(cy + 4.5).toFixed(
    1
  )}" text-anchor="start" fill="${COLORS.emerald}" font-size="14" font-weight="800" class="tabular" style="paint-order:stroke;stroke:#FFFFFF;stroke-width:6px;stroke-linejoin:round;">${dirPct}%</text>
    </svg>
  `;
}

function getCuratedTopics10(data) {
  const t2 = data.theme2_topics_and_us_cn;
  const byKey = new Map();
  for (const t of [...t2.graveyard_topics, ...t2.sure_bet_topics]) {
    byKey.set(t.topic, t);
  }
  const order = [
    "autonomous_driving",
    "consumer_ai",
    "frontier_models",
    "agi_timeline",
    "business_model",
    "embodied_ai",
    "agents",
    "architecture",
    "developer_tools",
    "reinforcement_learning",
  ];
  return order.map((k) => byKey.get(k)).filter(Boolean);
}

function getCuratedUsCn8(data) {
  const list = data.theme2_topics_and_us_cn.us_vs_cn_specialization;
  const byKey = new Map(list.map((x) => [x.topic, x]));
  const order = [
    "reinforcement_learning",
    "architecture",
    "coding_automation",
    "agents",
    "open_vs_closed",
    "robotics",
    "embodied_ai",
    "autonomous_driving",
  ];
  return order.map((k) => byKey.get(k)).filter(Boolean);
}

// ---------------------------------------------------------------------------
// GROUP A: 6 XIAOHONGSHU 3:4 VERTICAL CARDS (1242 x 1660 px, ZH)
// ---------------------------------------------------------------------------

function renderXhs01Cover(data, avatars) {
  const gs = data.global_summary;
  const t1 = data.theme1_archetype_loudness_promise;
  const t2 = data.theme2_topics_and_us_cn;
  const topArch = t1.archetypes[0];
  const botArch = t1.archetypes[t1.archetypes.length - 1];
  const promiseItem = t1.promise_tax.find((p) => p.claim_type === "promise");

  const { svg, metrics } = buildQuadrantSvg({
    leaders: data.qualified_42_leaderboard,
    avatars,
    lang: "zh",
    svgW: 1154,
    svgH: 1138,
    coreIconSize: 48,
    midIconSize: 40,
    nameFontSize: 12,
    subFontSize: 10.2,
    maxDriftPxX: 78,
  });

  const bodyHtml = `
    <div style="padding:36px 44px 28px;display:flex;flex-direction:column;height:100%;justify-content:space-between;">
      <!-- Masthead -->
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <span class="eyebrow"><span class="eyebrow-bar"></span>AI CLAIMS RADAR · 2022.11 — 2026.12 实证复盘</span>
          <span class="slide-pill">01 / 06</span>
        </div>
        <h1 style="font-size:50px;font-weight:800;letter-spacing:-0.03em;line-height:1.12;color:${COLORS.ink};">
          追踪 ${gs.total_claims} 条原话：谁在 AI 时代说对了？
        </h1>
        <p style="margin-top:10px;font-size:20px;color:${COLORS.inkMuted};font-weight:500;">
          ${gs.qualified_entities} 位核心 AI 领袖（≥5 条已验真）严格准确率 × 公开表态量全景象限
        </p>
      </div>

      <!-- Full-Bleed Archival Quadrant Plate -->
      <div class="panel" style="padding:10px 0 6px;background:${COLORS.paper};border-color:${COLORS.hairlineStrong};position:relative;">
        ${svg}
      </div>

      <!-- Bottom Teaser Strip -->
      <div class="panel" style="padding:18px 24px;display:flex;align-items:center;justify-content:space-between;gap:18px;">
        <div style="display:flex;align-items:center;gap:26px;">
          <div>
            <div style="font-size:13px;font-weight:600;color:${COLORS.inkDim};">前沿科学家 vs 政界</div>
            <div class="tabular" style="font-size:23px;font-weight:800;margin-top:2px;">
              <span style="color:${COLORS.emerald};">${topArch.strict_accuracy_pct}%</span>
              <span style="color:${COLORS.inkFaint};font-weight:500;font-size:16px;"> vs </span>
              <span style="color:${COLORS.terracotta};">${botArch.strict_accuracy_pct}%</span>
            </div>
          </div>
          <div style="width:1px;height:40px;background:${COLORS.hairline};"></div>
          <div>
            <div style="font-size:13px;font-weight:600;color:${COLORS.inkDim};">公开承诺兑现率</div>
            <div class="tabular" style="font-size:23px;font-weight:800;color:${COLORS.terracotta};margin-top:2px;">
              仅 ${promiseItem.strict_accuracy_pct.toFixed(1)}%
            </div>
          </div>
          <div style="width:1px;height:40px;background:${COLORS.hairline};"></div>
          <div>
            <div style="font-size:13px;font-weight:600;color:${COLORS.inkDim};">中国 vs 美国总胜率</div>
            <div class="tabular" style="font-size:23px;font-weight:800;margin-top:2px;">
              <span style="color:${COLORS.cnRed};">${t2.region_overall.CN.strict_accuracy_pct}%</span>
              <span style="color:${COLORS.inkFaint};font-weight:500;font-size:16px;"> vs </span>
              <span style="color:${COLORS.usBlue};">${t2.region_overall.US.strict_accuracy_pct}%</span>
            </div>
          </div>
        </div>
        <div style="
          padding:12px 20px;border-radius:12px;background:${COLORS.ink};color:${COLORS.paper};
          font-size:17px;font-weight:700;letter-spacing:0.01em;white-space:nowrap;
        ">
          左滑看 5 大发现 →
        </div>
      </div>

      <!-- Footer -->
      <div class="colophon" style="padding-top:14px;">
        <span>AI Claims Radar · ${gs.total_claims} 条原话 / ${gs.scored_entities} 位人物 · 截至 ${gs.as_of_date}</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({ width: 1242, height: 1660, title: "XHS 01 Cover", bodyHtml }),
    metrics,
  };
}

function renderXhs02RoleLoudness(data, avatars) {
  const gs = data.global_summary;
  const t1 = data.theme1_archetype_loudness_promise;
  const topA = t1.archetypes[0];
  const botA = t1.archetypes[t1.archetypes.length - 1];
  const deltaPP = (topA.strict_accuracy_pct - botA.strict_accuracy_pct).toFixed(1);

  const archRowsHtml = t1.archetypes
    .map((a, idx) => {
      const color = accBarFill(a.strict_accuracy_pct);
      const pctColor = accInk(a.strict_accuracy_pct);
      return `
        <div style="
          display:grid;grid-template-columns:116px 212px 1fr 188px;align-items:center;gap:14px;
          padding:12px 0;${idx > 0 ? `border-top:1px solid #F1EDE5;` : ""}
        ">
          ${avatarClusterHtml(avatars, a.representative_entity_ids, 36, -9)}
          <div>
            <div style="font-size:19px;font-weight:700;color:${COLORS.ink};">${esc(a.label_zh)}</div>
            <div class="tabular" style="font-size:13.5px;color:${COLORS.inkDim};margin-top:2px;">已验真 n=${a.resolved_n}</div>
          </div>
          <div style="position:relative;height:24px;background:#F2EEE6;border-radius:6px;overflow:visible;">
            <div style="
              position:relative;z-index:1;height:100%;width:${a.strict_accuracy_pct}%;
              background:${color};border-radius:6px;
            "></div>
            <div style="position:absolute;left:50%;top:-4px;bottom:-4px;border-left:1.5px dashed ${
              a.strict_accuracy_pct >= 50 ? "rgba(255,255,255,0.65)" : "#BEB5A6"
            };z-index:2;"></div>
          </div>
          <div style="display:flex;align-items:baseline;justify-content:flex-end;gap:10px;">
            <span class="tabular" style="font-size:24px;font-weight:800;color:${pctColor};">${a.strict_accuracy_pct.toFixed(1)}%</span>
            <span class="tabular" style="font-size:13px;font-weight:600;color:${COLORS.inkDim};min-width:74px;text-align:right;">证伪 ${a.refuted_rate_pct.toFixed(1)}%</span>
          </div>
        </div>
      `;
    })
    .join("");

  const bucketShowcase = [
    ["ent_liang_wenfeng", "ent_jeff_dean", "ent_xiao_hong"],
    ["ent_andrej_karpathy", "ent_sundar_pichai", "ent_ilya_sutskever"],
    ["ent_elon_musk", "ent_sam_altman", "ent_jensen_huang", "ent_dario_amodei", "ent_marc_andreessen"],
  ];
  const bucketPalette = [
    { accent: COLORS.emerald, bg: COLORS.emeraldSoft, border: COLORS.emeraldBorder },
    { accent: COLORS.inkMuted, bg: "#F4F1EA", border: COLORS.hairline },
    { accent: COLORS.terracotta, bg: COLORS.terracottaSoft, border: COLORS.terracottaBorder },
  ];

  const loudCardsHtml = t1.loudness_penalty.buckets
    .map((b, i) => {
      const p = bucketPalette[i];
      const barH = Math.round(((b.mean_accuracy_pct - 40) / 38) * 62) + 22;
      return `
        <div style="
          flex:1;padding:18px 20px;border-radius:14px;background:${p.bg};border:1px solid ${p.border};
          display:flex;flex-direction:column;justify-content:space-between;gap:12px;
        ">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span style="font-size:18px;font-weight:800;color:${COLORS.ink};">${esc(b.label_zh)}</span>
            <span class="tabular" style="font-size:14px;font-weight:600;color:${COLORS.inkMuted};">${b.entity_count} 位领袖</span>
          </div>
          <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;min-height:84px;">
            <div>
              <div class="tabular" style="font-size:40px;font-weight:800;line-height:1;color:${p.accent};">
                ${b.mean_accuracy_pct.toFixed(1)}%
              </div>
              <div class="tabular" style="font-size:14px;font-weight:600;color:${COLORS.inkMuted};margin-top:6px;">
                群体均值 · 中位 ${b.median_accuracy_pct.toFixed(1)}%
              </div>
            </div>
            <div style="width:28px;height:${barH}px;border-radius:6px 6px 3px 3px;background:${p.accent};opacity:0.88;"></div>
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;padding-top:10px;border-top:1px solid rgba(24,20,14,0.08);">
            ${avatarClusterHtml(avatars, bucketShowcase[i], 32, -8)}
            <span style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">代表人物</span>
          </div>
        </div>
      `;
    })
    .join("");

  const promiseRowsHtml = t1.promise_tax
    .map((p, idx) => {
      const isPromise = p.claim_type === "promise";
      const fill = isPromise ? COLORS.terracotta : idx === 0 ? COLORS.emerald : COLORS.inkMuted;
      return `
        <div style="display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;">
            <span style="font-size:17px;font-weight:700;color:${COLORS.ink};">
              ${esc(p.label_zh)}
              <span class="tabular" style="font-size:13.5px;font-weight:500;color:${COLORS.inkDim};"> (n=${p.resolved_n})</span>
            </span>
            <div style="display:flex;align-items:baseline;gap:10px;">
              <span class="tabular" style="font-size:22px;font-weight:800;color:${fill};">${p.strict_accuracy_pct.toFixed(1)}%</span>
              <span class="tabular" style="
                font-size:13px;font-weight:700;padding:2px 8px;border-radius:6px;
                background:${isPromise ? COLORS.terracottaSoft : "#F3EFE8"};
                color:${isPromise ? COLORS.terracotta : COLORS.inkMuted};
              ">${isPromise ? `跳票 ${p.refuted_rate_pct}%` : `证伪 ${p.refuted_rate_pct}%`}</span>
            </div>
          </div>
          <div style="height:12px;background:#F1EDE5;border-radius:6px;overflow:hidden;">
            <div style="height:100%;width:${p.strict_accuracy_pct}%;background:${fill};border-radius:6px;"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const cm = t1.contrarian_vs_mainstream;
  const cmDiff = (cm.mainstream.strict_accuracy_pct - cm.contrarian.strict_accuracy_pct).toFixed(1);

  const bodyHtml = `
    <div style="padding:36px 44px 28px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:18px;">
      <!-- Header -->
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <span class="eyebrow"><span class="eyebrow-bar"></span>洞察 01 · 身份、发声频次与承诺税</span>
          <span class="slide-pill">02 / 06</span>
        </div>
        <h1 style="font-size:46px;font-weight:800;letter-spacing:-0.03em;line-height:1.12;">
          越爱喊口号，翻车越惨？
        </h1>
        <p style="margin-top:8px;font-size:20px;color:${COLORS.inkMuted};font-weight:500;">
          一线科学家最稳，高频发声者与公开 Flag 命中率断崖下跌
        </p>
      </div>

      <!-- Card 1: 7-Archetype Ladder -->
      <div class="panel" style="padding:22px 26px;">
        <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px;">
          <h2 style="font-size:22px;font-weight:800;color:${COLORS.ink};">谁最靠谱？7 大角色严格准确率阶梯</h2>
          <span class="tabular" style="font-size:14px;font-weight:600;color:${COLORS.inkDim};">全库已验真 N=${gs.resolved_claims} · 虚线 = 50%</span>
        </div>
        ${archRowsHtml}
        <div style="
          margin-top:10px;padding:10px 14px;border-radius:10px;background:${COLORS.emeraldSoft};
          border:1px solid ${COLORS.emeraldBorder};font-size:15px;font-weight:600;color:${COLORS.emerald};
        ">
          核心结论：${topA.label_zh}（${topA.strict_accuracy_pct}%）领先${botA.label_zh}（${botA.strict_accuracy_pct}%）整整 +${deltaPP} 个百分点
        </div>
      </div>

      <!-- Card 2: Loudness Penalty -->
      <div class="panel" style="padding:20px 26px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;">
          <h2 style="font-size:22px;font-weight:800;color:${COLORS.ink};">「大嗓门惩罚」：发声越多，准确率越低</h2>
          <span class="tabular" style="
            padding:5px 12px;border-radius:999px;background:${COLORS.terracottaSoft};
            border:1px solid ${COLORS.terracottaBorder};color:${COLORS.terracotta};
            font-size:14px;font-weight:700;
          ">Pearson r = ${t1.loudness_penalty.pearson_r.toFixed(3)} · N=${t1.loudness_penalty.qualified_n}</span>
        </div>
        <div style="display:flex;gap:16px;">
          ${loudCardsHtml}
        </div>
      </div>

      <!-- Card 3: Bottom Split (Promise Tax + Contrarian vs Mainstream) -->
      <div style="display:grid;grid-template-columns:1.42fr 1fr;gap:18px;">
        <div class="panel" style="padding:20px 24px;display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;">
            <h2 style="font-size:21px;font-weight:800;">「公开承诺税」Promise Tax</h2>
            <span style="font-size:13.5px;font-weight:600;color:${COLORS.inkDim};">立 Flag 最易跳票</span>
          </div>
          ${promiseRowsHtml}
        </div>

        <div class="panel" style="padding:20px 24px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <h2 style="font-size:21px;font-weight:800;">逆向爆论 vs 主流共识</h2>
            <p style="font-size:14px;color:${COLORS.inkDim};margin-top:4px;">特立独行更容易上热搜，也更易翻车</p>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:10px 0;">
            <div style="padding:14px;border-radius:12px;background:${COLORS.emeraldSoft};border:1px solid ${COLORS.emeraldBorder};text-align:center;">
              <div style="font-size:14px;font-weight:700;color:${COLORS.inkMuted};">主流共识</div>
              <div class="tabular" style="font-size:34px;font-weight:800;color:${COLORS.emerald};margin:6px 0 2px;">${cm.mainstream.strict_accuracy_pct}%</div>
              <div class="tabular" style="font-size:13px;color:${COLORS.inkDim};">n=${cm.mainstream.resolved_n} · 证伪 ${cm.mainstream.refuted_rate_pct}%</div>
            </div>
            <div style="padding:14px;border-radius:12px;background:${COLORS.terracottaSoft};border:1px solid ${COLORS.terracottaBorder};text-align:center;">
              <div style="font-size:14px;font-weight:700;color:${COLORS.inkMuted};">逆向爆论</div>
              <div class="tabular" style="font-size:34px;font-weight:800;color:${COLORS.terracotta};margin:6px 0 2px;">${cm.contrarian.strict_accuracy_pct}%</div>
              <div class="tabular" style="font-size:13px;color:${COLORS.inkDim};">n=${cm.contrarian.resolved_n} · 证伪 ${cm.contrarian.refuted_rate_pct}%</div>
            </div>
          </div>
          <div style="font-size:14px;font-weight:600;color:${COLORS.inkMuted};">
            逆向观点较主流共识准确度低 <strong style="color:${COLORS.terracotta};">-${cmDiff} pp</strong>
          </div>
        </div>
      </div>

      <!-- Footer -->
      <div class="colophon" style="padding-top:12px;">
        <span>AI Claims Radar · 数据来源：${gs.resolved_claims} 条已验真记录（截至 ${gs.as_of_date}）</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({ width: 1242, height: 1660, title: "XHS 02 Role & Loudness", bodyHtml }),
  };
}

function renderXhs03TopicsUsCn(data) {
  const gs = data.global_summary;
  const t2 = data.theme2_topics_and_us_cn;
  const topics10 = getCuratedTopics10(data);
  const usCn8 = getCuratedUsCn8(data);

  const topicRowsHtml = topics10
    .map((t, idx) => {
      const pct = t.strict_accuracy_pct;
      const isLow = pct < 56;
      const fill = isLow ? COLORS.terracotta : COLORS.emerald;
      const divider =
        idx === 5
          ? `<div style="margin:6px 0;border-top:1.5px dashed #DED8CC;position:relative;height:2px;">
               <span style="position:absolute;right:0;top:-11px;background:#FFFFFF;padding:0 8px;font-size:12px;font-weight:700;color:${COLORS.inkDim};">▲ 预言坟墓区 · ▼ 高命中稳赢区</span>
             </div>`
          : "";
      return `
        ${divider}
        <div style="display:grid;grid-template-columns:168px 1fr 122px;align-items:center;gap:14px;padding:8.5px 0;">
          <div style="font-size:18px;font-weight:700;color:${COLORS.ink};display:flex;align-items:baseline;justify-content:space-between;">
            <span>${esc(t.label_zh)}</span>
          </div>
          <div style="position:relative;height:20px;display:flex;align-items:center;">
            <div style="position:absolute;inset:7px 0;background:#F1EDE5;border-radius:99px;"></div>
            <div style="position:absolute;left:50%;top:0;bottom:0;border-left:1.5px dashed #C7BEB0;"></div>
            <div style="position:relative;height:8px;width:${pct}%;background:${fill};border-radius:99px;"></div>
            <div style="
              position:relative;margin-left:-7px;width:15px;height:15px;border-radius:999px;
              background:${fill};border:2.5px solid #FFFFFF;box-shadow:0 1px 4px rgba(24,20,14,0.18);
            "></div>
          </div>
          <div style="display:flex;align-items:baseline;justify-content:flex-end;gap:8px;">
            <span class="tabular" style="font-size:19.5px;font-weight:800;color:${fill};">${pct.toFixed(1)}%</span>
            <span class="tabular" style="font-size:13px;font-weight:600;color:${COLORS.inkDim};min-width:44px;text-align:right;">n=${t.resolved_n}</span>
          </div>
        </div>
      `;
    })
    .join("");

  const pairRowsHtml = usCn8
    .map((p, idx) => {
      const us = p.us_accuracy_pct ?? 0;
      const cn = p.cn_accuracy_pct ?? 0;
      const usWins = us > cn;
      const diff = Math.abs(us - cn).toFixed(0);
      const badgeColor = usWins ? COLORS.usBlue : COLORS.cnRed;
      const badgeBg = usWins ? COLORS.usBlueSoft : COLORS.cnRedSoft;
      const badgeText = usWins ? `美 +${diff}pp` : `中 +${diff}pp`;
      return `
        <div style="
          display:grid;grid-template-columns:148px 1fr 106px;align-items:center;gap:14px;
          padding:10px 0;${idx > 0 ? "border-top:1px solid #F2EEE7;" : ""}
        ">
          <div>
            <div style="font-size:17px;font-weight:700;color:${COLORS.ink};">${esc(p.label_zh)}</div>
            <div class="tabular" style="font-size:12.5px;color:${COLORS.inkDim};margin-top:1px;">美 n=${p.us_n} · 中 n=${p.cn_n}</div>
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <div style="display:flex;align-items:center;gap:10px;">
              <div style="flex:1;height:11px;background:#F2EEE7;border-radius:4px;overflow:hidden;">
                <div style="height:100%;width:${us}%;background:${COLORS.usBlue};border-radius:4px;"></div>
              </div>
              <span class="tabular" style="width:52px;font-size:14px;font-weight:700;color:${COLORS.usBlue};text-align:right;">${us.toFixed(1)}%</span>
            </div>
            <div style="display:flex;align-items:center;gap:10px;">
              <div style="flex:1;height:11px;background:#F2EEE7;border-radius:4px;overflow:hidden;">
                <div style="height:100%;width:${cn}%;background:${COLORS.cnRed};border-radius:4px;"></div>
              </div>
              <span class="tabular" style="width:52px;font-size:14px;font-weight:700;color:${COLORS.cnRed};text-align:right;">${cn.toFixed(1)}%</span>
            </div>
          </div>
          <div style="text-align:right;">
            <span class="tabular" style="
              display:inline-block;padding:5px 10px;border-radius:8px;
              background:${badgeBg};color:${badgeColor};font-size:13.5px;font-weight:800;
            ">${badgeText}</span>
          </div>
        </div>
      `;
    })
    .join("");

  const bodyHtml = `
    <div style="padding:36px 44px 28px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:18px;">
      <!-- Header -->
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <span class="eyebrow"><span class="eyebrow-bar red"></span>洞察 02 · 赛道难度分化与中美专长</span>
          <span class="slide-pill">03 / 06</span>
        </div>
        <h1 style="font-size:44px;font-weight:800;letter-spacing:-0.03em;line-height:1.12;">
          哪个赛道最易翻车？中美各赢哪一局
        </h1>
        <p style="margin-top:8px;font-size:20px;color:${COLORS.inkMuted};font-weight:500;">
          自动驾驶成「预言坟墓」，美国胜在底层算法，中国胜在物理落地与智能体
        </p>
      </div>

      <!-- Top Card: 10-Topic Graveyard vs Sure Bets -->
      <div class="panel" style="padding:20px 26px;">
        <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:10px;">
          <h2 style="font-size:21px;font-weight:800;">十大核心赛道严格准确率榜</h2>
          <span style="font-size:13.5px;font-weight:600;color:${COLORS.inkDim};">中轴虚线 = 50% 抛硬币线</span>
        </div>
        ${topicRowsHtml}
      </div>

      <!-- Bottom Card: US vs CN Specialization -->
      <div class="panel" style="padding:20px 26px;">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;gap:14px;">
          <div>
            <h2 style="font-size:21px;font-weight:800;">中美领袖赛道专长对照</h2>
            <div class="tabular" style="font-size:13.5px;color:${COLORS.inkDim};margin-top:3px;">
              含 23 家官方实验室 · 全球其余 ${t2.region_overall.GLOBAL.strict_accuracy_pct}% (n=${t2.region_overall.GLOBAL.resolved_n})
            </div>
          </div>
          <div style="display:flex;gap:10px;">
            <div style="
              padding:8px 14px;border-radius:10px;background:${COLORS.cnRedSoft};
              border:1px solid #EDC9C2;display:flex;align-items:center;gap:8px;
            ">
              <span style="width:10px;height:10px;border-radius:3px;background:${COLORS.cnRed};"></span>
              <span class="tabular" style="font-size:15px;font-weight:800;color:${COLORS.cnRed};">中国总胜率 ${t2.region_overall.CN.strict_accuracy_pct}% (n=${t2.region_overall.CN.resolved_n})</span>
            </div>
            <div style="
              padding:8px 14px;border-radius:10px;background:${COLORS.usBlueSoft};
              border:1px solid #C6D8E8;display:flex;align-items:center;gap:8px;
            ">
              <span style="width:10px;height:10px;border-radius:3px;background:${COLORS.usBlue};"></span>
              <span class="tabular" style="font-size:15px;font-weight:800;color:${COLORS.usBlue};">美国总胜率 ${t2.region_overall.US.strict_accuracy_pct}% (n=${t2.region_overall.US.resolved_n})</span>
            </div>
          </div>
        </div>
        ${pairRowsHtml}
        <div style="
          margin-top:10px;padding:10px 14px;border-radius:10px;background:#F6F3EC;
          border:1px solid ${COLORS.hairline};font-size:14.5px;font-weight:600;color:${COLORS.inkBody};
        ">
          分工格局：<span style="color:${COLORS.usBlue};font-weight:800;">美国</span>领跑底层算法（RL 94.4% · 架构 92.5% · 编程 75.9%），<span style="color:${COLORS.cnRed};font-weight:800;">中国</span>领跑具身智能（81.6%）、智能体（81.6%）与机器人（79.5%）
        </div>
      </div>

      <!-- Footer -->
      <div class="colophon" style="padding-top:12px;">
        <span>注：细分赛道标注各地区实际样本量 n · AI Claims Radar（截至 ${gs.as_of_date}）</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({ width: 1242, height: 1660, title: "XHS 03 Topics & US vs CN", bodyHtml }),
  };
}

function renderXhs04WhyWrongTiming(data, avatars) {
  const gs = data.global_summary;
  const t3 = data.theme3_failure_causes_and_timing;
  const top6Causes = t3.failure_causes.slice(0, 6);
  const top7Timing = t3.timing_dumbbell_leaders.slice(0, 7);

  const causeColors = [
    COLORS.terracotta,
    "#C85B38",
    COLORS.amber,
    "#686259",
    "#7D766C",
    "#968E82",
  ];

  const causesHtml = top6Causes
    .map((c, i) => {
      const barPct = Math.min(100, (c.share_of_missed_pct / 45) * 100);
      return `
        <div style="display:grid;grid-template-columns:228px 1fr 158px;align-items:center;gap:14px;padding:12px 0;">
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="tabular" style="font-size:14px;font-weight:800;color:${COLORS.inkFaint};width:22px;">0${i + 1}</span>
            <span style="font-size:18.5px;font-weight:700;color:${COLORS.ink};">${esc(c.label_zh)}</span>
          </div>
          <div style="height:24px;background:#F2EEE6;border-radius:6px;overflow:hidden;">
            <div style="height:100%;width:${barPct.toFixed(1)}%;background:${causeColors[i]};border-radius:6px;"></div>
          </div>
          <div style="display:flex;align-items:baseline;justify-content:flex-end;gap:8px;">
            <span class="tabular" style="font-size:21.5px;font-weight:800;color:${
              i === 0 ? COLORS.terracotta : COLORS.ink
            };">${c.share_of_missed_pct.toFixed(1)}%</span>
            <span class="tabular" style="font-size:14px;font-weight:600;color:${COLORS.inkDim};">(${c.count}次)</span>
          </div>
        </div>
      `;
    })
    .join("");

  const dumbbellRowsHtml = top7Timing
    .map((l, idx) => {
      const zhName = nameFor(l.entity_id, l.name_zh, "zh");
      const aff = ENTITY_AFFILIATION[l.entity_id]?.zh || "";
      return `
        <div style="
          display:grid;grid-template-columns:56px 168px 1fr 94px;align-items:center;gap:14px;
          padding:16.5px 0;${idx > 0 ? "border-top:1px solid #F2EEE7;" : ""}
        ">
          ${avatarHtml(avatars, l.entity_id, 52)}
          <div>
            <div style="font-size:19px;font-weight:700;color:${COLORS.ink};">${esc(zhName)}</div>
            <div class="tabular" style="font-size:13.5px;color:${COLORS.inkDim};margin-top:2px;">${esc(aff)} · n=${l.resolved_predictions}</div>
          </div>
          <div>
            ${buildDumbbellRowSvg({
              strictPct: l.strict_rounded_pct,
              dirPct: l.directional_rounded_pct,
              width: 720,
              height: 38,
            })}
          </div>
          <div style="text-align:right;">
            <span class="tabular" style="
              display:inline-block;padding:6px 12px;border-radius:9px;
              background:${COLORS.amberSoft};border:1px solid ${COLORS.amberBorder};
              color:${COLORS.amber};font-size:16.5px;font-weight:800;
            ">+${l.gap_rounded_pp}pp</span>
          </div>
        </div>
      `;
    })
    .join("");

  const bodyHtml = `
    <div style="padding:36px 44px 28px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:18px;">
      <!-- Header -->
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <span class="eyebrow"><span class="eyebrow-bar amber"></span>洞察 03 · 翻车归因与时间乐观偏差</span>
          <span class="slide-pill">04 / 06</span>
        </div>
        <h1 style="font-size:44px;font-weight:800;letter-spacing:-0.03em;line-height:1.12;">
          ${t3.missed_total} 条预言为何翻车？方向对、时间画大饼
        </h1>
        <p style="margin-top:8px;font-size:20px;color:${COLORS.inkMuted};font-weight:500;">
          ${t3.refuted_count} 条证伪 + ${t3.partially_confirmed_count} 条部分应验的四层解剖（单条可含多项归因）
        </p>
      </div>

      <!-- Top Card: Top 6 Failure Causes -->
      <div class="panel" style="padding:20px 26px;">
        <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px;">
          <h2 style="font-size:21px;font-weight:800;">六大翻车元凶（占 ${t3.missed_total} 条未完全应验观点比例）</h2>
          <span style="font-size:13.5px;font-weight:600;color:${COLORS.inkDim};">40.2% 死于底层前提失效</span>
        </div>
        ${causesHtml}
      </div>

      <!-- Bottom Card: Strict -> Directional Timing Gap Dumbbell -->
      <div class="panel" style="padding:22px 26px;flex:1;display:flex;flex-direction:column;justify-content:space-between;">
        <div>
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
            <h2 style="font-size:21.5px;font-weight:800;">「方向对、时间画大饼」落差榜 TOP 7</h2>
            <div style="display:flex;align-items:center;gap:16px;font-size:13.5px;font-weight:700;">
              <span style="display:inline-flex;align-items:center;gap:6px;color:${COLORS.inkMuted};">
                <span style="width:10px;height:10px;border-radius:99px;background:${COLORS.terracotta};"></span>严格准确率（含期限）
              </span>
              <span style="display:inline-flex;align-items:center;gap:6px;color:${COLORS.emerald};">
                <span style="width:10px;height:10px;border-radius:99px;background:${COLORS.emerald};"></span>方向准确率（忽略跳票）
              </span>
            </div>
          </div>
          <!-- Scale Guide Header -->
          <div style="display:grid;grid-template-columns:56px 168px 1fr 94px;gap:14px;padding:4px 0 6px;border-bottom:1px solid #ECE7DE;">
            <span></span>
            <span style="font-size:12px;font-weight:700;color:${COLORS.inkDim};letter-spacing:0.04em;">人物 / 样本量</span>
            <div style="display:flex;justify-content:space-between;padding:0 54px 0 48px;font-size:12px;font-weight:700;color:${COLORS.inkDim};" class="tabular">
              <span>0%</span><span>25%</span><span>50%</span><span>75%</span><span>100%</span>
            </div>
            <span style="font-size:12px;font-weight:700;color:${COLORS.inkDim};text-align:right;">时间落差</span>
          </div>
          ${dumbbellRowsHtml}
        </div>
        <div style="
          margin-top:10px;padding:12px 16px;border-radius:10px;background:${COLORS.amberSoft};
          border:1px solid ${COLORS.amberBorder};font-size:15.5px;font-weight:600;color:#7D470C;
        ">
          解读：马斯克（26% → 52%, +26pp）与达里奥（75% → 94%, +19pp）领跑——看对技术大方向，却总把 3 年进度说成 1 年
        </div>
      </div>

      <!-- Footer -->
      <div class="colophon" style="padding-top:12px;">
        <span>AI Claims Radar · 四层结构化核验框架（观点 · 论据 · 事实 · 差距）</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({ width: 1242, height: 1660, title: "XHS 04 Failure Causes & Timing", bodyHtml }),
  };
}

function renderXhs05FlipFlops(data, avatars) {
  const gs = data.global_summary;
  const flips = data.theme4_iconic_flip_flops;

  const cardsHtml = flips
    .map((f, idx) => {
      const isPositive = f.direction === "positive_flip";
      const accent = isPositive ? COLORS.emerald : COLORS.terracotta;
      const softBg = isPositive ? COLORS.emeraldSoft : COLORS.terracottaSoft;
      const softBorder = isPositive ? COLORS.emeraldBorder : COLORS.terracottaBorder;
      const badgeLabel = isPositive
        ? "正向反转"
        : f.direction === "broken_promise"
        ? "公开跳票"
        : "立场大反转";
      const zhName = nameFor(f.entity_id, f.name_zh, "zh");
      const aff = ENTITY_AFFILIATION[f.entity_id]?.zh || "";
      const quoteText = truncateQuote(f.exact_quote, f.region === "CN" ? 50 : 96);

      return `
        <div class="panel" style="
          padding:20px 24px 20px 20px;border-left:5px solid ${accent};
          display:grid;grid-template-columns:112px 1fr;gap:20px;align-items:center;
        ">
          <div style="display:flex;flex-direction:column;align-items:center;text-align:center;gap:7px;">
            ${avatarHtml(avatars, f.entity_id, 72)}
            <div style="font-size:18px;font-weight:800;color:${COLORS.ink};line-height:1.15;">${esc(zhName)}</div>
            <div style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">${esc(aff)}</div>
          </div>

          <div style="display:flex;flex-direction:column;gap:9px;min-width:0;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
              <div style="display:flex;align-items:center;gap:8px;">
                <span class="tabular" style="font-size:12.5px;font-weight:800;color:${COLORS.inkFaint};">CASE 0${idx + 1}</span>
                <span style="
                  padding:3px 10px;border-radius:99px;background:${softBg};border:1px solid ${softBorder};
                  color:${accent};font-size:13px;font-weight:800;
                ">${badgeLabel}</span>
              </div>
              <span class="tabular" style="font-size:13px;font-weight:700;color:${COLORS.inkDim};">${esc(f.before_date)} → ${esc(f.after_date)}</span>
            </div>

            <!-- Before row -->
            <div style="
              display:flex;align-items:baseline;gap:10px;padding:8px 12px;border-radius:9px;
              background:#F5F2EB;border:1px solid #EAE4D9;
            ">
              <span style="
                font-size:12.5px;font-weight:800;color:${COLORS.inkMuted};
                background:#FFFFFF;padding:2px 8px;border-radius:5px;flex-shrink:0;
              ">当时原话</span>
              <span style="font-size:17px;font-weight:700;color:${COLORS.inkBody};line-height:1.3;">${esc(f.before_label_zh)}</span>
            </div>

            <!-- After row -->
            <div style="
              display:flex;align-items:baseline;gap:10px;padding:8px 12px;border-radius:9px;
              background:${softBg};border:1px solid ${softBorder};
            ">
              <span style="
                font-size:12.5px;font-weight:800;color:#FFFFFF;
                background:${accent};padding:2px 8px;border-radius:5px;flex-shrink:0;
              ">${isPositive ? "现实提速" : "现实反转"}</span>
              <span style="font-size:17.5px;font-weight:800;color:${accent};line-height:1.3;">${esc(f.after_label_zh)}</span>
            </div>

            <!-- Verbatim Micro-Quote -->
            <div style="font-size:13.5px;color:${COLORS.inkDim};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              原话摘录：“${esc(quoteText)}”
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  const bodyHtml = `
    <div style="padding:34px 44px 26px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:14px;">
      <!-- Header -->
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">
          <span class="eyebrow"><span class="eyebrow-bar red"></span>洞察 04 · 真实档案 · 立场大反转</span>
          <span class="slide-pill">05 / 06</span>
        </div>
        <h1 style="font-size:44px;font-weight:800;letter-spacing:-0.03em;line-height:1.12;">
          AI 圈 6 大教科书级「公开打脸」名场面
        </h1>
        <p style="margin-top:6px;font-size:19.5px;color:${COLORS.inkMuted};font-weight:500;">
          从国会听证到开源大战，每条均附原始逐字引文与公开事实验证
        </p>
      </div>

      <!-- 6 Archival Dossier Cards -->
      <div style="display:flex;flex-direction:column;gap:12px;flex:1;justify-content:space-between;">
        ${cardsHtml}
      </div>

      <!-- Footer -->
      <div class="colophon" style="padding-top:12px;">
        <span>AI Claims Radar · 全部反转案例均带时间戳与原始来源链接（截至 ${gs.as_of_date}）</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({ width: 1242, height: 1660, title: "XHS 05 Iconic Flip-Flops", bodyHtml }),
  };
}

function renderXhs06BetsOss(data, avatars) {
  const gs = data.global_summary;
  const t5 = data.theme5_2027_deadlines;

  const betCardsHtml = t5.featured_6
    .map((b) => {
      const zhName = nameFor(b.entity_id, b.name_zh, "zh");
      const aff = ENTITY_AFFILIATION[b.entity_id]?.zh || "";
      const histAcc = Math.round(b.entity_strict_accuracy_pct ?? 0);
      const histColor = accInk(histAcc);
      const snippet = truncateQuote(b.exact_quote, b.region === "CN" ? 48 : 96);
      return `
        <div class="panel" style="
          padding:20px 22px;display:flex;flex-direction:column;justify-content:space-between;gap:12px;
        ">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
            <div style="display:flex;align-items:center;gap:12px;">
              ${avatarHtml(avatars, b.entity_id, 52)}
              <div>
                <div style="font-size:20px;font-weight:800;color:${COLORS.ink};">${esc(zhName)}</div>
                <div style="font-size:13.5px;font-weight:600;color:${COLORS.inkDim};margin-top:2px;">${esc(aff)}</div>
              </div>
            </div>
            <span class="tabular" style="
              padding:6px 12px;border-radius:99px;background:${COLORS.amberSoft};
              border:1px solid ${COLORS.amberBorder};color:${COLORS.amber};
              font-size:14.5px;font-weight:800;white-space:nowrap;
            ">${esc(b.deadline_tag)} 到期</span>
          </div>

          <div style="font-size:20.5px;font-weight:800;line-height:1.32;color:${COLORS.ink};">
            ${esc(b.headline_zh)}
          </div>

          <div style="
            font-size:14px;color:${COLORS.inkMuted};line-height:1.45;
            background:#F6F3EC;padding:9px 12px;border-radius:9px;
          ">
            “${esc(snippet)}”
          </div>

          <div style="
            display:flex;align-items:center;justify-content:space-between;
            padding-top:10px;border-top:1px solid #F0EBE2;font-size:13.5px;
          ">
            <span class="tabular" style="font-weight:700;color:${histColor};">
              历史严格准确率 ${histAcc}%（n=${b.entity_resolved_predictions}）
            </span>
            <span class="tabular" style="font-weight:600;color:${COLORS.inkDim};">立档 ${esc(b.made_at.slice(0, 7))}</span>
          </div>
        </div>
      `;
    })
    .join("");

  const bodyHtml = `
    <div style="padding:36px 44px 28px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:18px;">
      <!-- Header -->
      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;">
          <span class="eyebrow"><span class="eyebrow-bar amber"></span>洞察 05 · 2027 验真倒计时 & 项目开源</span>
          <span class="slide-pill">06 / 06</span>
        </div>
        <h1 style="font-size:44px;font-weight:800;letter-spacing:-0.03em;line-height:1.12;">
          2027 即将验真的 6 大豪赌 · 全部开源
        </h1>
        <p style="margin-top:8px;font-size:20px;color:${COLORS.inkMuted};font-weight:500;">
          全库共有 ${t5.total_pending_2027} 条 2027 到期预测实时追踪，先立档、到期见分晓
        </p>
      </div>

      <!-- 2x3 Ticking Deadline Grid -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;flex:1;">
        ${betCardsHtml}
      </div>

      <!-- Dark Archival Open-Source Finale Card -->
      <div style="
        padding:26px 30px;border-radius:18px;background:${COLORS.darkCard};color:${COLORS.paper};
        display:flex;flex-direction:column;gap:18px;border:1px solid ${COLORS.darkBorder};
      ">
        <div style="display:flex;align-items:center;justify-content:space-between;">
          <span style="
            padding:5px 12px;border-radius:99px;background:rgba(31,106,74,0.24);
            border:1px solid rgba(93,204,151,0.35);color:#7DE0AE;
            font-size:13.5px;font-weight:800;letter-spacing:0.06em;
          ">OPEN SOURCE · MIT 代码 + CC BY 4.0 数据集</span>
          <span style="font-size:14px;color:#A8A298;font-weight:600;">含完整 JSON + 评测与可视化复现脚本</span>
        </div>

        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;">
          <div style="padding:14px 16px;border-radius:12px;background:#22201D;border:1px solid #322F2B;">
            <div class="tabular" style="font-size:34px;font-weight:800;color:#FAF8F4;">${gs.total_claims}</div>
            <div style="font-size:14px;color:#B5AEA3;margin-top:4px;font-weight:600;">条逐字原话核验</div>
          </div>
          <div style="padding:14px 16px;border-radius:12px;background:#22201D;border:1px solid #322F2B;">
            <div class="tabular" style="font-size:34px;font-weight:800;color:#FAF8F4;">${gs.scored_entities}</div>
            <div style="font-size:14px;color:#B5AEA3;margin-top:4px;font-weight:600;">位中美 AI 领袖/机构</div>
          </div>
          <div style="padding:14px 16px;border-radius:12px;background:#22201D;border:1px solid #322F2B;">
            <div class="tabular" style="font-size:34px;font-weight:800;color:#7DE0AE;">${gs.iconic_recall_pct}%</div>
            <div style="font-size:14px;color:#B5AEA3;margin-top:4px;font-weight:600;">经典观点 & 文献双召回</div>
          </div>
          <div style="padding:14px 16px;border-radius:12px;background:#22201D;border:1px solid #322F2B;">
            <div class="tabular" style="font-size:34px;font-weight:800;color:#F0B86A;">${t5.total_pending_2027}</div>
            <div style="font-size:14px;color:#B5AEA3;margin-top:4px;font-weight:600;">条 2027 待验真赌约</div>
          </div>
        </div>

        <div style="
          display:flex;align-items:center;justify-content:space-between;gap:16px;
          padding:14px 18px;border-radius:12px;background:#FAF8F4;color:${COLORS.ink};
        ">
          <div>
            <div style="font-size:13px;font-weight:700;color:${COLORS.inkDim};letter-spacing:0.05em;">GITHUB REPOSITORY</div>
            <div style="font-size:22px;font-weight:800;letter-spacing:-0.01em;margin-top:2px;">github.com/BENZEMA216/ai-claims-radar</div>
          </div>
          <div style="
            padding:10px 16px;border-radius:10px;background:${COLORS.emerald};color:#FFFFFF;
            font-size:15px;font-weight:800;white-space:nowrap;
          ">欢迎 Star & 提 PR 纠错</div>
        </div>
      </div>

      <!-- Footer -->
      <div class="colophon" style="padding-top:10px;">
        <span>AI Claims Radar · 截至 ${gs.as_of_date} · 开源公开数据集</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({ width: 1242, height: 1660, title: "XHS 06 2027 Bets & OSS", bodyHtml }),
  };
}

// ---------------------------------------------------------------------------
// GROUP B: 8 X (TWITTER) 16:9 WIDESCREEN CARDS (1600 x 900 px, 4 EN + 4 ZH)
// ---------------------------------------------------------------------------

function renderX01Quadrant(data, avatars, lang) {
  const isZh = lang === "zh";
  const gs = data.global_summary;

  const { svg, metrics } = buildQuadrantSvg({
    leaders: data.qualified_42_leaderboard,
    avatars,
    lang,
    svgW: 1512,
    svgH: 718,
    coreIconSize: 46,
    midIconSize: 38,
    nameFontSize: 11.5,
    subFontSize: 9.8,
    maxDriftPxX: 92,
  });

  const bodyHtml = `
    <div style="padding:26px 44px 18px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:12px;">
      <!-- Clean Editorial Masthead (Zero Web UI Chrome) -->
      <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:24px;">
        <div>
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:4px;">
            <span class="eyebrow" style="font-size:13px;"><span class="eyebrow-bar"></span>${
              isZh
                ? `AI CLAIMS RADAR · 2022–2026 公开预测实证档案`
                : `AI CLAIMS RADAR · 2022–2026 VERIFIED PUBLIC PREDICTIONS`
            }</span>
          </div>
          <h1 style="font-size:34px;font-weight:800;letter-spacing:-0.025em;line-height:1.14;">
            ${
              isZh
                ? `谁在 AI 时代说对了？${gs.qualified_entities} 位核心领袖严格准确率象限`
                : `Who Got AI Right? ${gs.qualified_entities} Qualified Leaders by Accuracy & Volume`
            }
          </h1>
          <p style="margin-top:4px;font-size:15px;color:${COLORS.inkMuted};font-weight:500;">
            ${
              isZh
                ? `核验 ${gs.total_claims} 条逐字原话（${gs.resolved_claims} 条已验真 · ${gs.pending} 条待验真）· 横轴为已验真表态量，纵轴以 68% 群体中位数对称锚定`
                : `${gs.total_claims} verbatim public calls verified through Dec 2026 (${gs.resolved_claims} resolved, ${gs.pending} pending) · Y-axis centered at 68% cohort median`
            }
          </p>
        </div>

        <div style="
          display:flex;align-items:center;gap:18px;padding:10px 16px;border-radius:12px;
          background:${COLORS.surface};border:1px solid ${COLORS.hairline};font-size:13px;font-weight:700;flex-shrink:0;
        ">
          <span style="display:inline-flex;align-items:center;gap:6px;color:${COLORS.ink};">
            <span style="width:12px;height:12px;border-radius:99px;background:${COLORS.ink};"></span>${isZh ? "核心 ≥10条" : "Core ≥10"}
          </span>
          <span style="display:inline-flex;align-items:center;gap:6px;color:${COLORS.inkMuted};">
            <span style="width:9px;height:9px;border-radius:99px;background:${COLORS.inkDim};"></span>${isZh ? "中等 5–9条" : "Mid 5–9"}
          </span>
          <span style="width:1px;height:16px;background:${COLORS.hairline};"></span>
          <span style="color:${COLORS.emerald};">≥70%</span>
          <span style="color:${COLORS.inkMuted};">50–69%</span>
          <span style="color:${COLORS.terracotta};">&lt;50%</span>
        </div>
      </div>

      <!-- Quadrant Print Plate -->
      <div class="panel" style="padding:4px 0 2px;background:${COLORS.paper};border-color:${COLORS.hairlineStrong};">
        ${svg}
      </div>

      <!-- Colophon -->
      <div class="colophon" style="padding-top:10px;font-size:13px;">
        <span>${
          isZh
            ? `AI Claims Radar · 177 位中美 AI 领袖与官方实验室 · 数据截至 ${gs.as_of_date}`
            : `AI Claims Radar · ${gs.scored_entities} US & China AI Leaders & Official Labs · As of ${gs.as_of_date}`
        }</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({
      width: 1600,
      height: 900,
      title: `X 01 Quadrant (${lang.toUpperCase()})`,
      bodyHtml,
    }),
    metrics,
  };
}

function renderX02RolePromise(data, avatars, lang) {
  const isZh = lang === "zh";
  const gs = data.global_summary;
  const t1 = data.theme1_archetype_loudness_promise;
  const topA = t1.archetypes[0];
  const botA = t1.archetypes[t1.archetypes.length - 1];
  const deltaPP = (topA.strict_accuracy_pct - botA.strict_accuracy_pct).toFixed(1);
  const cm = t1.contrarian_vs_mainstream;

  const archRowsHtml = t1.archetypes
    .map((a, idx) => {
      const fill = accBarFill(a.strict_accuracy_pct);
      const pctColor = accInk(a.strict_accuracy_pct);
      return `
        <div style="
          display:grid;grid-template-columns:104px 205px 1fr 144px;align-items:center;gap:12px;
          padding:14px 0;${idx > 0 ? "border-top:1px solid #F2EEE7;" : ""}
        ">
          ${avatarClusterHtml(avatars, a.representative_entity_ids, 34, -9)}
          <div>
            <div style="font-size:16.5px;font-weight:700;color:${COLORS.ink};">${esc(
        isZh ? a.label_zh : a.label_en
      )}</div>
            <div class="tabular" style="font-size:12.5px;color:${COLORS.inkDim};margin-top:2px;">n=${a.resolved_n} · ${
        isZh ? `证伪 ${a.refuted_rate_pct}%` : `${a.refuted_rate_pct}% refuted`
      }</div>
          </div>
          <div style="position:relative;height:20px;background:#F2EEE6;border-radius:5px;">
            <div style="position:relative;z-index:1;height:100%;width:${a.strict_accuracy_pct}%;background:${fill};border-radius:5px;"></div>
            <div style="position:absolute;left:50%;top:-4px;bottom:-4px;border-left:1.5px dashed ${
              a.strict_accuracy_pct >= 50 ? "rgba(255,255,255,0.65)" : "#BEB5A6"
            };z-index:2;"></div>
          </div>
          <div style="text-align:right;">
            <span class="tabular" style="font-size:22px;font-weight:800;color:${pctColor};">${a.strict_accuracy_pct.toFixed(1)}%</span>
          </div>
        </div>
      `;
    })
    .join("");

  const bucketShowcase = [
    ["ent_liang_wenfeng", "ent_jeff_dean", "ent_xiao_hong"],
    ["ent_andrej_karpathy", "ent_sundar_pichai", "ent_ilya_sutskever"],
    ["ent_elon_musk", "ent_sam_altman", "ent_jensen_huang", "ent_dario_amodei", "ent_marc_andreessen"],
  ];
  const bucketPalette = [
    { accent: COLORS.emerald, bg: COLORS.emeraldSoft, border: COLORS.emeraldBorder },
    { accent: COLORS.inkMuted, bg: "#F4F1EA", border: COLORS.hairline },
    { accent: COLORS.terracotta, bg: COLORS.terracottaSoft, border: COLORS.terracottaBorder },
  ];

  const loudColsHtml = t1.loudness_penalty.buckets
    .map((b, i) => {
      const p = bucketPalette[i];
      return `
        <div style="
          flex:1;padding:15px 16px;border-radius:12px;background:${p.bg};border:1px solid ${p.border};
          display:flex;flex-direction:column;justify-content:space-between;gap:10px;
        ">
          <div style="display:flex;align-items:baseline;justify-content:space-between;">
            <span style="font-size:15.5px;font-weight:800;color:${COLORS.ink};">${esc(
        isZh ? b.label_zh : b.label_en
      )}</span>
            <span class="tabular" style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">n=${b.entity_count}</span>
          </div>
          <div>
            <div class="tabular" style="font-size:34px;font-weight:800;line-height:1;color:${p.accent};">${b.mean_accuracy_pct.toFixed(1)}%</div>
            <div class="tabular" style="font-size:12.5px;font-weight:600;color:${COLORS.inkMuted};margin-top:5px;">
              ${isZh ? `中位数 ${b.median_accuracy_pct.toFixed(1)}%` : `Median ${b.median_accuracy_pct.toFixed(1)}%`}
            </div>
          </div>
          <div style="padding-top:8px;border-top:1px solid rgba(24,20,14,0.08);">
            ${avatarClusterHtml(avatars, bucketShowcase[i], 28, -8)}
          </div>
        </div>
      `;
    })
    .join("");

  const promiseRowsHtml = t1.promise_tax
    .map((p, idx) => {
      const isPromise = p.claim_type === "promise";
      const fill = isPromise ? COLORS.terracotta : idx === 0 ? COLORS.emerald : COLORS.inkMuted;
      return `
        <div style="display:flex;flex-direction:column;gap:5px;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;">
            <span style="font-size:15.5px;font-weight:700;color:${COLORS.ink};">
              ${esc(isZh ? p.label_zh : p.label_en)}
              <span class="tabular" style="font-size:12.5px;font-weight:500;color:${COLORS.inkDim};"> (n=${p.resolved_n})</span>
            </span>
            <div style="display:flex;align-items:baseline;gap:8px;">
              <span class="tabular" style="font-size:20px;font-weight:800;color:${fill};">${p.strict_accuracy_pct.toFixed(1)}%</span>
              <span class="tabular" style="
                font-size:12px;font-weight:700;padding:2px 7px;border-radius:5px;
                background:${isPromise ? COLORS.terracottaSoft : "#F3EFE8"};
                color:${isPromise ? COLORS.terracotta : COLORS.inkMuted};
              ">${isZh ? (isPromise ? `跳票 ${p.refuted_rate_pct}%` : `证伪 ${p.refuted_rate_pct}%`) : `${p.refuted_rate_pct}% refuted`}</span>
            </div>
          </div>
          <div style="height:10px;background:#F1EDE5;border-radius:5px;overflow:hidden;">
            <div style="height:100%;width:${p.strict_accuracy_pct}%;background:${fill};border-radius:5px;"></div>
          </div>
        </div>
      `;
    })
    .join("");

  const bodyHtml = `
    <div style="padding:28px 44px 20px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:16px;">
      <!-- Header -->
      <div>
        <span class="eyebrow" style="font-size:13px;margin-bottom:6px;"><span class="eyebrow-bar"></span>${
          isZh ? "洞察 01 · 角色准确率、发声频次与公开承诺税" : "FINDING 01 · ROLE HIERARCHY, LOUDNESS PENALTY & PROMISE TAX"
        }</span>
        <h1 style="font-size:35px;font-weight:800;letter-spacing:-0.025em;line-height:1.15;">
          ${
            isZh
              ? "越爱喊口号，翻车越惨？一线科学家领先政界 +26.2pp"
              : "The Louder the Megaphone, the Worse the Track Record"
          }
        </h1>
        <p style="margin-top:4px;font-size:15.5px;color:${COLORS.inkMuted};font-weight:500;">
          ${
            isZh
              ? `基于 ${gs.resolved_claims} 条已验真观点与 ${t1.loudness_penalty.qualified_n} 位核心领袖：高频表态者与公开 Flag 命中率断崖下跌`
              : `Across ${gs.resolved_claims} resolved calls and ${t1.loudness_penalty.qualified_n} qualified leaders, scientists lead politicians by +${deltaPP}pp while public promises hit 50%`
          }
        </p>
      </div>

      <!-- 2-Col Body -->
      <div style="display:grid;grid-template-columns:1.14fr 1fr;gap:22px;flex:1;min-height:0;">
        <!-- Left: 7-Archetype Hierarchy -->
        <div class="panel" style="padding:20px 24px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:6px;">
              <h2 style="font-size:19px;font-weight:800;">${
                isZh ? "7 大角色严格准确率阶梯" : "Strict Accuracy by Role Archetype"
              }</h2>
              <span class="tabular" style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">${
                isZh ? "虚线 = 50% 基准" : "Dashed = 50% baseline"
              }</span>
            </div>
            ${archRowsHtml}
          </div>
          <div style="
            padding:10px 14px;border-radius:10px;background:${COLORS.emeraldSoft};
            border:1px solid ${COLORS.emeraldBorder};font-size:13.5px;font-weight:700;color:${COLORS.emerald};
          ">
            ${
              isZh
                ? `科学家（${topA.strict_accuracy_pct}%）领先政界领袖（${botA.strict_accuracy_pct}%）达 +${deltaPP} 个百分点`
                : `Frontier Scientists (${topA.strict_accuracy_pct}%) beat Policy & Political leaders (${botA.strict_accuracy_pct}%) by +${deltaPP} percentage points`
            }
          </div>
        </div>

        <!-- Right Stack -->
        <div style="display:flex;flex-direction:column;gap:18px;justify-content:space-between;">
          <!-- Loudness Penalty -->
          <div class="panel" style="padding:18px 22px;display:flex;flex-direction:column;gap:14px;">
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <h2 style="font-size:19px;font-weight:800;">${
                isZh ? "「大嗓门惩罚」Loudness Penalty" : "The Loudness Penalty"
              }</h2>
              <span class="tabular" style="
                padding:4px 11px;border-radius:99px;background:${COLORS.terracottaSoft};
                border:1px solid ${COLORS.terracottaBorder};color:${COLORS.terracotta};
                font-size:13px;font-weight:800;
              ">r = ${t1.loudness_penalty.pearson_r.toFixed(3)} · N=${t1.loudness_penalty.qualified_n}</span>
            </div>
            <div style="display:flex;gap:12px;">
              ${loudColsHtml}
            </div>
          </div>

          <!-- Promise Tax + Contrarian vs Mainstream -->
          <div class="panel" style="padding:20px 22px;flex:1;display:flex;flex-direction:column;gap:18px;">
            <div style="display:flex;align-items:baseline;justify-content:space-between;">
              <h2 style="font-size:19px;font-weight:800;">${
                isZh ? "「公开承诺税」The Promise Tax" : "The Promise Tax"
              }</h2>
              <span style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">${
                isZh ? "公开承诺跳票率高达 41.5%" : "41.5% of public promises broken"
              }</span>
            </div>
            <div style="display:flex;flex-direction:column;gap:18px;margin-top:2px;">
              ${promiseRowsHtml}
            </div>
            <div style="
              margin-top:auto;display:grid;grid-template-columns:1fr 1fr;gap:10px;padding-top:14px;
              border-top:1px solid ${COLORS.hairline};
            ">
              <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-radius:9px;background:${COLORS.emeraldSoft};">
                <span style="font-size:13.5px;font-weight:700;color:${COLORS.inkBody};">${
                  isZh ? `主流共识 (n=${cm.mainstream.resolved_n})` : `Mainstream (n=${cm.mainstream.resolved_n})`
                }</span>
                <span class="tabular" style="font-size:17px;font-weight:800;color:${COLORS.emerald};">${cm.mainstream.strict_accuracy_pct}%</span>
              </div>
              <div style="display:flex;align-items:center;justify-content:space-between;padding:8px 12px;border-radius:9px;background:${COLORS.terracottaSoft};">
                <span style="font-size:13.5px;font-weight:700;color:${COLORS.inkBody};">${
                  isZh ? `逆向爆论 (n=${cm.contrarian.resolved_n})` : `Contrarian (n=${cm.contrarian.resolved_n})`
                }</span>
                <span class="tabular" style="font-size:17px;font-weight:800;color:${COLORS.terracotta};">${cm.contrarian.strict_accuracy_pct}%</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Colophon -->
      <div class="colophon" style="padding-top:10px;font-size:13px;">
        <span>${
          isZh
            ? `AI Claims Radar · 截至 ${gs.as_of_date} · ${gs.total_claims} 条逐字原话核验`
            : `AI Claims Radar · ${gs.total_claims} Verbatim Calls Verified Through ${gs.as_of_date}`
        }</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({
      width: 1600,
      height: 900,
      title: `X 02 Role & Promise (${lang.toUpperCase()})`,
      bodyHtml,
    }),
  };
}

function renderX03TopicsUsCn(data, lang) {
  const isZh = lang === "zh";
  const gs = data.global_summary;
  const t2 = data.theme2_topics_and_us_cn;
  const topics10 = getCuratedTopics10(data);
  const usCn8 = getCuratedUsCn8(data);

  const topicRowsHtml = topics10
    .map((t, idx) => {
      const pct = t.strict_accuracy_pct;
      const fill = pct < 56 ? COLORS.terracotta : COLORS.emerald;
      const divider =
        idx === 5
          ? `<div style="margin:6px 0;border-top:1.5px dashed #DED8CC;position:relative;height:2px;">
               <span style="position:absolute;right:0;top:-10px;background:#FFFFFF;padding:0 6px;font-size:11.5px;font-weight:700;color:${COLORS.inkDim};">${
                 isZh ? "▲ 高翻车坟墓 · ▼ 稳赢赛道" : "▲ Graveyard · ▼ Sure Bets"
               }</span>
             </div>`
          : "";
      return `
        ${divider}
        <div style="display:grid;grid-template-columns:190px 1fr 114px;align-items:center;gap:12px;padding:11px 0;">
          <div style="font-size:16px;font-weight:700;color:${COLORS.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${esc(isZh ? t.label_zh : t.label_en)}
          </div>
          <div style="position:relative;height:18px;display:flex;align-items:center;">
            <div style="position:absolute;inset:6px 0;background:#F1EDE5;border-radius:99px;"></div>
            <div style="position:absolute;left:50%;top:0;bottom:0;border-left:1.5px dashed #C7BEB0;"></div>
            <div style="position:relative;height:8px;width:${pct}%;background:${fill};border-radius:99px;"></div>
            <div style="
              position:relative;margin-left:-6px;width:14px;height:14px;border-radius:999px;
              background:${fill};border:2px solid #FFFFFF;box-shadow:0 1px 3px rgba(24,20,14,0.18);
            "></div>
          </div>
          <div style="display:flex;align-items:baseline;justify-content:flex-end;gap:7px;">
            <span class="tabular" style="font-size:18px;font-weight:800;color:${fill};">${pct.toFixed(1)}%</span>
            <span class="tabular" style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};min-width:42px;text-align:right;">n=${t.resolved_n}</span>
          </div>
        </div>
      `;
    })
    .join("");

  const pairRowsHtml = usCn8
    .map((p, idx) => {
      const us = p.us_accuracy_pct ?? 0;
      const cn = p.cn_accuracy_pct ?? 0;
      const usWins = us > cn;
      const diff = Math.abs(us - cn).toFixed(0);
      const badgeColor = usWins ? COLORS.usBlue : COLORS.cnRed;
      const badgeBg = usWins ? COLORS.usBlueSoft : COLORS.cnRedSoft;
      const badgeText = isZh
        ? usWins
          ? `美 +${diff}pp`
          : `中 +${diff}pp`
        : usWins
        ? `US +${diff}pp`
        : `CN +${diff}pp`;

      return `
        <div style="
          display:grid;grid-template-columns:196px 1fr 94px;align-items:center;gap:12px;
          padding:12px 0;${idx > 0 ? "border-top:1px solid #F2EEE7;" : ""}
        ">
          <div>
            <div style="font-size:15.5px;font-weight:700;color:${COLORS.ink};white-space:nowrap;">${esc(
        isZh ? p.label_zh : p.label_en
      )}</div>
            <div class="tabular" style="font-size:12px;color:${COLORS.inkDim};margin-top:2px;">
              ${isZh ? `美 n=${p.us_n} · 中 n=${p.cn_n}` : `US n=${p.us_n} · CN n=${p.cn_n}`}
            </div>
          </div>
          <div style="display:flex;flex-direction:column;gap:5px;">
            <div style="display:flex;align-items:center;gap:8px;">
              <div style="flex:1;height:11px;background:#F2EEE7;border-radius:4px;overflow:hidden;">
                <div style="height:100%;width:${us}%;background:${COLORS.usBlue};border-radius:4px;"></div>
              </div>
              <span class="tabular" style="width:46px;font-size:13px;font-weight:700;color:${COLORS.usBlue};text-align:right;">${us.toFixed(1)}%</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              <div style="flex:1;height:11px;background:#F2EEE7;border-radius:4px;overflow:hidden;">
                <div style="height:100%;width:${cn}%;background:${COLORS.cnRed};border-radius:4px;"></div>
              </div>
              <span class="tabular" style="width:46px;font-size:13px;font-weight:700;color:${COLORS.cnRed};text-align:right;">${cn.toFixed(1)}%</span>
            </div>
          </div>
          <div style="text-align:right;">
            <span class="tabular" style="
              display:inline-block;padding:4px 9px;border-radius:7px;
              background:${badgeBg};color:${badgeColor};font-size:12.5px;font-weight:800;
            ">${badgeText}</span>
          </div>
        </div>
      `;
    })
    .join("");

  const bodyHtml = `
    <div style="padding:28px 44px 20px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:16px;">
      <!-- Header -->
      <div>
        <span class="eyebrow" style="font-size:13px;margin-bottom:6px;"><span class="eyebrow-bar red"></span>${
          isZh ? "洞察 02 · 赛道难度分化与中美专长版图" : "FINDING 02 · DOMAIN ACCURACY & US VS CHINA SPECIALIZATION"
        }</span>
        <h1 style="font-size:35px;font-weight:800;letter-spacing:-0.025em;line-height:1.15;">
          ${
            isZh
              ? "AI 预言的「坟墓」与「稳赢区」，以及中美各赢哪一局"
              : "Where AI Predictions Die — and Where US & China Leaders Each Win"
          }
        </h1>
        <p style="margin-top:4px;font-size:15.5px;color:${COLORS.inkMuted};font-weight:500;">
          ${
            isZh
              ? `自动驾驶仅 31.0% 命中成头号坟墓；中国总胜率 ${t2.region_overall.CN.strict_accuracy_pct}% 领先美国 ${t2.region_overall.US.strict_accuracy_pct}%，中美在底层算法与物理落地各占高地`
              : `Autonomous driving (31.0%) is AI's prediction graveyard; China leads overall (${t2.region_overall.CN.strict_accuracy_pct}% vs. US ${t2.region_overall.US.strict_accuracy_pct}%) on embodied AI, robotics & agents`
          }
        </p>
      </div>

      <!-- 2-Col Body -->
      <div style="display:grid;grid-template-columns:0.96fr 1.04fr;gap:22px;flex:1;min-height:0;">
        <!-- Left: Graveyard vs Sure Bets -->
        <div class="panel" style="padding:20px 24px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:10px;">
              <h2 style="font-size:19px;font-weight:800;">${
                isZh ? "十大核心赛道严格准确率" : "Graveyard vs. Sure Bets (10 Topics)"
              }</h2>
              <span style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">${
                isZh ? "虚线 = 50% 抛硬币" : "Dashed = 50% coin flip"
              }</span>
            </div>
            ${topicRowsHtml}
          </div>
          <div style="
            padding:10px 14px;border-radius:10px;background:${COLORS.terracottaSoft};
            border:1px solid ${COLORS.terracottaBorder};font-size:13.5px;font-weight:700;color:${COLORS.terracotta};
          ">
            ${
              isZh
                ? "强化学习（85.0%）与自动驾驶（31.0%）之间存在高达 54.0 个百分点的预测难度鸿沟"
                : "A 54.0pp predictability gap separates Reinforcement Learning (85.0%) from Autonomous Driving (31.0%)"
            }
          </div>
        </div>

        <!-- Right: US vs China Specialization -->
        <div class="panel" style="padding:20px 24px;display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;gap:10px;">
              <h2 style="font-size:19px;font-weight:800;">${
                isZh ? "中美领袖赛道胜率对照" : "US vs. China Domain Specialization"
              }</h2>
              <div style="display:flex;gap:8px;">
                <span class="tabular" style="
                  padding:4px 10px;border-radius:8px;background:${COLORS.usBlueSoft};
                  color:${COLORS.usBlue};font-size:13px;font-weight:800;
                ">${isZh ? `美 ${t2.region_overall.US.strict_accuracy_pct}% (n=${t2.region_overall.US.resolved_n})` : `US ${t2.region_overall.US.strict_accuracy_pct}% (${t2.region_overall.US.resolved_n})`}</span>
                <span class="tabular" style="
                  padding:4px 10px;border-radius:8px;background:${COLORS.cnRedSoft};
                  color:${COLORS.cnRed};font-size:13px;font-weight:800;
                ">${isZh ? `中 ${t2.region_overall.CN.strict_accuracy_pct}% (n=${t2.region_overall.CN.resolved_n})` : `CN ${t2.region_overall.CN.strict_accuracy_pct}% (${t2.region_overall.CN.resolved_n})`}</span>
              </div>
            </div>
            ${pairRowsHtml}
          </div>
          <div style="font-size:12.5px;color:${COLORS.inkDim};font-weight:500;">
            ${
              isZh
                ? `含 23 家官方实验室 · 全球其余地区 ${t2.region_overall.GLOBAL.strict_accuracy_pct}% (n=${t2.region_overall.GLOBAL.resolved_n})`
                : `Includes 23 active official AI labs · Global ex-US/CN overall: ${t2.region_overall.GLOBAL.strict_accuracy_pct}% (n=${t2.region_overall.GLOBAL.resolved_n})`
            }
          </div>
        </div>
      </div>

      <!-- Colophon -->
      <div class="colophon" style="padding-top:10px;font-size:13px;">
        <span>${
          isZh
            ? `AI Claims Radar · 数据来源：${gs.resolved_claims} 条已验真观点（截至 ${gs.as_of_date}）`
            : `AI Claims Radar · Source: ${gs.resolved_claims} Resolved Calls (As of ${gs.as_of_date})`
        }</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({
      width: 1600,
      height: 900,
      title: `X 03 Topics & US vs CN (${lang.toUpperCase()})`,
      bodyHtml,
    }),
  };
}

function renderX04TimingFlips(data, avatars, lang) {
  const isZh = lang === "zh";
  const gs = data.global_summary;
  const t3 = data.theme3_failure_causes_and_timing;
  const top6Timing = t3.timing_dumbbell_leaders.slice(0, 6);
  const top5Causes = t3.failure_causes.slice(0, 5);

  // Pick 5 iconic flip-flops for crisp 16:9 widescreen legibility (Altman, Robin Li, Yang Zhilin, OpenAI 20%, Cursor positive flip)
  const wantedSlugs = [
    "altman_ads",
    "robin_open_source",
    "yang_open_source",
    "openai_superalignment",
    "cursor_cloud_agents",
  ];
  const bySlug = new Map(data.theme4_iconic_flip_flops.map((f) => [f.slug, f]));
  const flips5 = wantedSlugs.map((s) => bySlug.get(s)).filter(Boolean);

  const dumbbellHtml = top6Timing
    .map((l, idx) => {
      const disp = nameFor(l.entity_id, isZh ? l.name_zh : l.name_en, lang);
      return `
        <div style="
          display:grid;grid-template-columns:40px 134px 1fr 72px;align-items:center;gap:10px;
          padding:8px 0;${idx > 0 ? "border-top:1px solid #F2EEE7;" : ""}
        ">
          ${avatarHtml(avatars, l.entity_id, 36)}
          <div>
            <div style="font-size:15px;font-weight:700;color:${COLORS.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(disp)}</div>
            <div class="tabular" style="font-size:11.5px;color:${COLORS.inkDim};">n=${l.resolved_predictions}</div>
          </div>
          <div>
            ${buildDumbbellRowSvg({
              strictPct: l.strict_rounded_pct,
              dirPct: l.directional_rounded_pct,
              width: 416,
              height: 30,
            })}
          </div>
          <div style="text-align:right;">
            <span class="tabular" style="
              display:inline-block;padding:4px 8px;border-radius:7px;
              background:${COLORS.amberSoft};border:1px solid ${COLORS.amberBorder};
              color:${COLORS.amber};font-size:13.5px;font-weight:800;
            ">+${l.gap_rounded_pp}pp</span>
          </div>
        </div>
      `;
    })
    .join("");

  const causeColors = [COLORS.terracotta, "#C85B38", COLORS.amber, "#686259", "#878075"];
  const causesHtml = top5Causes
    .map((c, i) => {
      const barPct = Math.min(100, (c.share_of_missed_pct / 44) * 100);
      return `
        <div style="display:grid;grid-template-columns:196px 1fr 112px;align-items:center;gap:10px;padding:5px 0;">
          <span style="font-size:14px;font-weight:700;color:${COLORS.ink};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
            ${esc(isZh ? c.label_zh : c.label_en)}
          </span>
          <div style="height:14px;background:#F2EEE6;border-radius:4px;overflow:hidden;">
            <div style="height:100%;width:${barPct.toFixed(1)}%;background:${causeColors[i]};border-radius:4px;"></div>
          </div>
          <div class="tabular" style="text-align:right;font-size:14px;font-weight:800;color:${
            i === 0 ? COLORS.terracotta : COLORS.inkBody
          };">${c.share_of_missed_pct.toFixed(1)}% <span style="font-weight:500;color:${COLORS.inkDim};font-size:12px;">(${c.count})</span></div>
        </div>
      `;
    })
    .join("");

  const flipsHtml = flips5
    .map((f, idx) => {
      const isPositive = f.direction === "positive_flip";
      const accent = isPositive ? COLORS.emerald : COLORS.terracotta;
      const softBg = isPositive ? COLORS.emeraldSoft : COLORS.terracottaSoft;
      const softBorder = isPositive ? COLORS.emeraldBorder : COLORS.terracottaBorder;
      const disp = nameFor(f.entity_id, isZh ? f.name_zh : f.name_en, lang);
      const aff = ENTITY_AFFILIATION[f.entity_id]?.[lang] || "";
      const tag = isZh
        ? isPositive
          ? "正向反转"
          : f.direction === "broken_promise"
          ? "公开跳票"
          : "立场反转"
        : isPositive
        ? "POSITIVE FLIP"
        : f.direction === "broken_promise"
        ? "BROKEN PLEDGE"
        : "REVERSAL";

      return `
        <div style="
          display:grid;grid-template-columns:62px 1fr;gap:14px;align-items:center;
          padding:15px 16px;border-radius:12px;background:#FAF8F4;
          border:1px solid ${COLORS.hairline};border-left:4px solid ${accent};
        ">
          <div style="display:flex;flex-direction:column;align-items:center;">
            ${avatarHtml(avatars, f.entity_id, 56)}
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;min-width:0;">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
              <div style="display:flex;align-items:center;gap:8px;min-width:0;">
                <span style="font-size:16px;font-weight:800;color:${COLORS.ink};">${esc(disp)}</span>
                <span style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">${esc(aff)}</span>
              </div>
              <span style="
                padding:2px 8px;border-radius:99px;background:${softBg};border:1px solid ${softBorder};
                color:${accent};font-size:11.5px;font-weight:800;white-space:nowrap;
              ">${tag}</span>
            </div>
            <div style="font-size:13.5px;font-weight:600;color:${COLORS.inkMuted};line-height:1.28;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              <span style="font-weight:800;color:${COLORS.inkDim};">${isZh ? "原话：" : "Before: "}</span>${esc(
        isZh ? f.before_label_zh : f.before_label_en
      )}
            </div>
            <div style="font-size:14px;font-weight:800;color:${accent};line-height:1.28;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
              <span>${isZh ? "反转：" : "After: "}</span>${esc(
        isZh ? f.after_label_zh : f.after_label_en
      )}
            </div>
          </div>
        </div>
      `;
    })
    .join("");

  const bodyHtml = `
    <div style="padding:28px 44px 20px;display:flex;flex-direction:column;height:100%;justify-content:space-between;gap:14px;">
      <!-- Header -->
      <div>
        <span class="eyebrow" style="font-size:13px;margin-bottom:6px;"><span class="eyebrow-bar amber"></span>${
          isZh ? "洞察 03 & 04 · 时间画大饼榜、翻车归因与立场反转" : "FINDINGS 03 & 04 · TIMING BIAS, FAILURE CAUSES & PUBLIC FLIP-FLOPS"
        }</span>
        <h1 style="font-size:35px;font-weight:800;letter-spacing:-0.025em;line-height:1.15;">
          ${
            isZh
              ? "方向对了，时间画大饼 — 附 5 大教科书级公开反转"
              : "Right Idea, Wrong Year — Plus 5 Textbook Public Flip-Flops"
          }
        </h1>
        <p style="margin-top:4px;font-size:15.5px;color:${COLORS.inkMuted};font-weight:500;">
          ${
            isZh
              ? `解剖 ${t3.missed_total} 条未完全应验观点：严格 vs 方向准确率最大落差，以及白纸黑字的公开立场转向`
              : `Anatomy of ${t3.missed_total} missed calls (${t3.refuted_count} refuted, ${t3.partially_confirmed_count} partial): widest strict-vs-directional gaps & verified U-turns`
          }
        </p>
      </div>

      <!-- 2-Col Body -->
      <div style="display:grid;grid-template-columns:1fr 1.02fr;gap:22px;flex:1;min-height:0;">
        <!-- Left Stack: Dumbbell + Failure Causes -->
        <div style="display:flex;flex-direction:column;gap:14px;justify-content:space-between;">
          <div class="panel" style="padding:16px 20px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <h2 style="font-size:18px;font-weight:800;">${
                isZh ? "「方向对、时间画大饼」落差榜" : "Widest Strict → Directional Gaps"
              }</h2>
              <div style="display:flex;align-items:center;gap:12px;font-size:12px;font-weight:700;">
                <span style="display:inline-flex;align-items:center;gap:5px;color:${COLORS.inkMuted};">
                  <span style="width:8px;height:8px;border-radius:99px;background:${COLORS.terracotta};"></span>${isZh ? "严格" : "Strict"}
                </span>
                <span style="display:inline-flex;align-items:center;gap:5px;color:${COLORS.emerald};">
                  <span style="width:8px;height:8px;border-radius:99px;background:${COLORS.emerald};"></span>${isZh ? "方向" : "Directional"}
                </span>
              </div>
            </div>
            ${dumbbellHtml}
          </div>

          <div class="panel" style="padding:15px 20px;flex:1;display:flex;flex-direction:column;justify-content:space-between;">
            <div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:4px;">
              <h2 style="font-size:17.5px;font-weight:800;">${
                isZh ? `五大翻车元凶（N=${t3.missed_total}）` : `Top 5 Failure Causes (N=${t3.missed_total} Missed)`
              }</h2>
              <span style="font-size:12px;font-weight:600;color:${COLORS.inkDim};">${
                isZh ? "多标签归因" : "Multi-label share"
              }</span>
            </div>
            ${causesHtml}
          </div>
        </div>

        <!-- Right: 5 Textbook Flip-Flops -->
        <div class="panel" style="padding:18px 20px;display:flex;flex-direction:column;justify-content:space-between;gap:10px;">
          <div style="display:flex;align-items:baseline;justify-content:space-between;">
            <h2 style="font-size:19px;font-weight:800;">${
              isZh ? "5 大教科书级公开立场反转" : "5 Textbook Verified Flip-Flops"
            }</h2>
            <span style="font-size:12.5px;font-weight:600;color:${COLORS.inkDim};">${
              isZh ? "含正向反转（Cursor）" : "Includes 1 positive flip (Cursor)"
            }</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;flex:1;justify-content:space-between;">
            ${flipsHtml}
          </div>
        </div>
      </div>

      <!-- Colophon -->
      <div class="colophon" style="padding-top:10px;font-size:13px;">
        <span>${
          isZh
            ? `AI Claims Radar · 每条反转附逐字原话与公开事实验证（截至 ${gs.as_of_date}）`
            : `AI Claims Radar · Every Reversal Linked to Verbatim Quotes & Dated Evidence (${gs.as_of_date})`
        }</span>
        <span class="repo-pill">github.com/BENZEMA216/ai-claims-radar</span>
      </div>
    </div>
  `;

  return {
    html: buildPageHtml({
      width: 1600,
      height: 900,
      title: `X 04 Timing & Flip-Flops (${lang.toUpperCase()})`,
      bodyHtml,
    }),
  };
}

// ---------------------------------------------------------------------------
// Card Registry
// ---------------------------------------------------------------------------

function buildAllCards(data, avatars) {
  return [
    // Group A: Xiaohongshu 3:4 Vertical Carousel (1242 x 1660, ZH)
    {
      name: "xhs_01_cover_quadrant",
      width: 1242,
      height: 1660,
      render: () => renderXhs01Cover(data, avatars),
    },
    {
      name: "xhs_02_role_loudness",
      width: 1242,
      height: 1660,
      render: () => renderXhs02RoleLoudness(data, avatars),
    },
    {
      name: "xhs_03_topics_us_cn",
      width: 1242,
      height: 1660,
      render: () => renderXhs03TopicsUsCn(data),
    },
    {
      name: "xhs_04_why_wrong_timing",
      width: 1242,
      height: 1660,
      render: () => renderXhs04WhyWrongTiming(data, avatars),
    },
    {
      name: "xhs_05_flip_flops",
      width: 1242,
      height: 1660,
      render: () => renderXhs05FlipFlops(data, avatars),
    },
    {
      name: "xhs_06_2027_bets_oss",
      width: 1242,
      height: 1660,
      render: () => renderXhs06BetsOss(data, avatars),
    },
    // Group B: X (Twitter) 16:9 Widescreen Pack (1600 x 900, 4 EN + 4 ZH)
    {
      name: "x_01_quadrant_en",
      width: 1600,
      height: 900,
      render: () => renderX01Quadrant(data, avatars, "en"),
    },
    {
      name: "x_01_quadrant_zh",
      width: 1600,
      height: 900,
      render: () => renderX01Quadrant(data, avatars, "zh"),
    },
    {
      name: "x_02_role_promise_en",
      width: 1600,
      height: 900,
      render: () => renderX02RolePromise(data, avatars, "en"),
    },
    {
      name: "x_02_role_promise_zh",
      width: 1600,
      height: 900,
      render: () => renderX02RolePromise(data, avatars, "zh"),
    },
    {
      name: "x_03_topics_us_cn_en",
      width: 1600,
      height: 900,
      render: () => renderX03TopicsUsCn(data, "en"),
    },
    {
      name: "x_03_topics_us_cn_zh",
      width: 1600,
      height: 900,
      render: () => renderX03TopicsUsCn(data, "zh"),
    },
    {
      name: "x_04_timing_flips_en",
      width: 1600,
      height: 900,
      render: () => renderX04TimingFlips(data, avatars, "en"),
    },
    {
      name: "x_04_timing_flips_zh",
      width: 1600,
      height: 900,
      render: () => renderX04TimingFlips(data, avatars, "zh"),
    },
  ];
}

// ---------------------------------------------------------------------------
// Local Ephemeral Asset & Card Server (Zero External Network Requests)
// ---------------------------------------------------------------------------

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".woff2") return "font/woff2";
  if (ext === ".html") return "text/html; charset=utf-8";
  return "application/octet-stream";
}

function startLocalServer(cardHtmlMap) {
  let postedResults = null;
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
      if (req.method === "POST" && urlPath === "/__results") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk.toString();
        });
        req.on("end", () => {
          try {
            postedResults = JSON.parse(body);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end('{"ok":true}');
          } catch {
            res.writeHead(400);
            res.end("Bad JSON");
          }
        });
        return;
      }
      if (urlPath.startsWith("/cards/") && urlPath.endsWith(".html")) {
        const key = urlPath.slice("/cards/".length, -".html".length);
        const html = cardHtmlMap.get(key);
        if (html) {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(html);
          return;
        }
      }
      if (urlPath.startsWith("/avatars/")) {
        const rel = path.basename(urlPath);
        const fp = path.join(AVATARS_DIR, rel);
        if (fs.existsSync(fp)) {
          res.writeHead(200, { "Content-Type": mimeFor(fp) });
          fs.createReadStream(fp).pipe(res);
          return;
        }
      }
      if (urlPath.startsWith("/fonts/")) {
        const rel = path.basename(urlPath);
        const fp = path.join(INTER_FONTS_DIR, rel);
        if (fs.existsSync(fp)) {
          res.writeHead(200, { "Content-Type": mimeFor(fp) });
          fs.createReadStream(fp).pipe(res);
          return;
        }
      }
      res.writeHead(404);
      res.end("Not Found");
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      resolve({
        server,
        baseUrl: `http://127.0.0.1:${addr.port}`,
        getPostedResults: () => postedResults,
      });
    });
  });
}

// ---------------------------------------------------------------------------
// DOM Readiness & Zero-Defect Gate Executed Inside Chromium
// ---------------------------------------------------------------------------

const DOM_READY_AND_AUDIT_FN = async () => {
  await document.fonts.ready;

  // Decode all HTML <img> elements
  const htmlImgs = Array.from(document.querySelectorAll("img"));
  await Promise.all(
    htmlImgs.map(async (img) => {
      if (!img.complete) {
        await new Promise((r) => {
          img.addEventListener("load", r, { once: true });
          img.addEventListener("error", r, { once: true });
        });
      }
      if (img.decode) {
        try {
          await img.decode();
        } catch {
          // handled below by naturalWidth check
        }
      }
    })
  );

  // Preload all SVG <image> hrefs so embedded SVG portraits are guaranteed decoded
  const svgImgs = Array.from(document.querySelectorAll("svg image"));
  let brokenSvgImgs = 0;
  await Promise.all(
    svgImgs.map(async (el) => {
      const href = el.getAttribute("href") || el.getAttribute("xlink:href");
      if (!href) return;
      await new Promise((resolve) => {
        const probe = new Image();
        probe.onload = () => resolve();
        probe.onerror = () => {
          brokenSvgImgs++;
          resolve();
        };
        probe.src = href;
      });
    })
  );

  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const brokenHtmlImgs = htmlImgs.filter((i) => !i.complete || i.naturalWidth === 0).length;
  const ab = document.getElementById("artboard");
  const overflowX = ab ? Math.max(0, Math.round(ab.scrollWidth - ab.clientWidth)) : 0;
  const overflowY = ab ? Math.max(0, Math.round(ab.scrollHeight - ab.clientHeight)) : 0;

  return {
    htmlImgCount: htmlImgs.length,
    svgImgCount: svgImgs.length,
    brokenImgs: brokenHtmlImgs + brokenSvgImgs,
    overflowX,
    overflowY,
    fontsLoaded: document.fonts.size,
  };
};

// ---------------------------------------------------------------------------
// PNG Dimensions Helper
// ---------------------------------------------------------------------------

function readPngDimensions(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.length < 24 || buf.toString("ascii", 1, 4) !== "PNG") {
    return { width: 0, height: 0 };
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

// ---------------------------------------------------------------------------
// Main Execution (Supports Playwright OR ego-browser nodejs seamlessly)
// ---------------------------------------------------------------------------

async function renderWithEgoSubprocess(cards, baseUrl, getPostedResults) {
  const jobs = cards.map((c) => ({
    name: c.name,
    width: c.width,
    height: c.height,
    url: `${baseUrl}/cards/${c.name}.html`,
    outPath: path.join(OUTPUT_DIR, `${c.name}.png`),
  }));

  const driverScript = `
const fsMod = await import("node:fs");
const jobs = ${JSON.stringify(jobs)};
const resultsUrl = ${JSON.stringify(`${baseUrl}/__results`)};
const auditFn = ${DOM_READY_AND_AUDIT_FN.toString()};
const task = await taskSpace("render-insight-cards-" + Date.now());
const page = task.page("p1");
const out = [];
try {
  for (const job of jobs) {
    await page.cdp("Emulation.setDeviceMetricsOverride", {
      width: job.width,
      height: job.height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await page.goto(job.url, { waitUntil: "load" });
    const audit = await page.evaluate(auditFn);
    const shot = await page.cdp("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      clip: { x: 0, y: 0, width: job.width, height: job.height, scale: 1 },
    });
    fsMod.writeFileSync(job.outPath, Buffer.from(shot.data, "base64"));
    out.push({ name: job.name, outPath: job.outPath, audit });
  }
} finally {
  await task.finish({ keep: [] });
}
await fetch(resultsUrl, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(out),
});
`;

  await new Promise((resolve, reject) => {
    const child = spawn("ego-browser", ["nodejs"], {
      stdio: ["pipe", "pipe", "pipe"],
    });
    let outBuf = "";
    let errBuf = "";
    child.stdout.on("data", (d) => {
      outBuf += d.toString();
    });
    child.stderr.on("data", (d) => {
      errBuf += d.toString();
    });
    child.on("error", (err) => reject(err));
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`ego-browser exited ${code}: ${errBuf || outBuf}`));
        return;
      }
      resolve();
    });
    child.stdin.write(driverScript);
    child.stdin.end();
  });

  const parsed = getPostedResults();
  if (!parsed) {
    throw new Error("ego-browser finished without posting render audit payload.");
  }
  const byName = new Map(cards.map((c) => [c.name, c]));
  return parsed.map((r) => ({
    ...r,
    dims: readPngDimensions(r.outPath),
    metrics: byName.get(r.name)?.metrics || null,
  }));
}

async function renderWithPlaywright(cards, baseUrl) {
  const { chromium } = await import("playwright");
  const browser = await chromium.launch();
  const results = [];
  try {
    for (const card of cards) {
      const context = await browser.newContext({
        viewport: { width: card.width, height: card.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();
      await page.goto(`${baseUrl}/cards/${card.name}.html`, { waitUntil: "networkidle" });
      const audit = await page.evaluate(DOM_READY_AND_AUDIT_FN);
      const outPath = path.join(OUTPUT_DIR, `${card.name}.png`);
      await page.screenshot({ path: outPath });
      await context.close();
      const dims = readPngDimensions(outPath);
      results.push({ name: card.name, outPath, dims, audit, metrics: card.metrics || null });
    }
  } finally {
    await browser.close();
  }
  return results;
}

async function main() {
  const data = JSON.parse(fs.readFileSync(INSIGHTS_PATH, "utf8"));
  const avatars = JSON.parse(fs.readFileSync(AVATARS_JSON_PATH, "utf8"));

  // Attach exact unrounded strict_accuracy_rate from public_bundle/scorecards.json
  // to prevent double-rounding (e.g., 5/13 = 0.3846 -> 38.5 -> 39% instead of exact 38%)
  if (fs.existsSync(SCORECARDS_PATH)) {
    const rawSc = JSON.parse(fs.readFileSync(SCORECARDS_PATH, "utf8"));
    const scList = Array.isArray(rawSc) ? rawSc : rawSc.scorecards || [];
    const exactRateById = new Map(
      scList.map((s) => [s.entity_id, s.strict_accuracy_rate])
    );
    for (const row of data.qualified_42_leaderboard || []) {
      const exact = exactRateById.get(row.entity_id);
      if (typeof exact === "number") {
        row.exact_strict_rate = exact;
      }
    }
  }

  fs.mkdirSync(OUTPUT_DIR, { recursive: true });

  const onlyArg = process.argv.find((a) => a.startsWith("--only="));
  const onlySet = onlyArg
    ? new Set(
        onlyArg
          .slice("--only=".length)
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      )
    : null;

  const allCards = buildAllCards(data, avatars).filter(
    (c) => !onlySet || onlySet.has(c.name)
  );

  const cardHtmlMap = new Map();
  const preparedCards = allCards.map((c) => {
    const out = c.render();
    cardHtmlMap.set(c.name, out.html);
    return { ...c, metrics: out.metrics || null };
  });

  let hasPlaywright = false;
  try {
    await import("playwright");
    hasPlaywright = true;
  } catch {
    hasPlaywright = false;
  }

  const { server, baseUrl, getPostedResults } = await startLocalServer(cardHtmlMap);
  let results = [];
  try {
    results = hasPlaywright
      ? await renderWithPlaywright(preparedCards, baseUrl)
      : await renderWithEgoSubprocess(preparedCards, baseUrl, getPostedResults);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  let hasError = false;
  console.log(`\nRendered ${results.length} insight cards to ${path.relative(REPO_ROOT, OUTPUT_DIR)}/\n`);
  for (const r of results) {
    const spec = preparedCards.find((c) => c.name === r.name);
    const sizeOk = r.dims.width === spec.width && r.dims.height === spec.height;
    const clean =
      sizeOk &&
      r.audit.brokenImgs === 0 &&
      r.audit.overflowX === 0 &&
      r.audit.overflowY === 0;
    if (!clean) hasError = true;
    const qNote = r.metrics
      ? ` | Q(n=${r.metrics.count}, ${r.metrics.aboveCount}/${r.metrics.belowCount}, ov=${r.metrics.boxOv}, sliced=${r.metrics.sliced}, xInv=${r.metrics.xInv}, maxDriftY=${r.metrics.maxDriftY}pp)`
      : "";
    console.log(
      `${clean ? "PASS" : "FAIL"} ${r.name.padEnd(26)} ${r.dims.width}x${r.dims.height} | imgs=${
        r.audit.htmlImgCount + r.audit.svgImgCount
      } broken=${r.audit.brokenImgs} ovX=${r.audit.overflowX} ovY=${r.audit.overflowY}${qNote}`
    );
  }

  if (hasError) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
