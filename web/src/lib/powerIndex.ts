import { cleanEnglishText } from "./format";
import type { EnrichedClaim, Entity, Lang, ScorecardSnapshot } from "./types";

export interface PowerIndexBreakdown {
  score: number; // Continuous 50..99
  computePts: number; // 0..32
  capitalPts: number; // 0..32
  mindsharePts: number; // 0..26
  depthPts: number; // 0..10
  capitalUsdB: number;
}

export interface FrequencyIndexBreakdown {
  score: number; // Continuous 10..96
  totalClaims: number;
  distinctDates: number;
  distinctMonths: number;
  distinctSources: number;
}

export interface FrequencyCorpusMax {
  maxClaims: number;
  maxDates: number;
  maxMonths: number;
  maxSources: number;
  maxSpanMonths: number;
  minRaw: number;
  maxRaw: number;
  medianExponent: number;
}

const PUBLIC_SCALE_USD_B: Record<string, number> = {
  // Existing 24 active entities
  ent_elon_musk: 1850,
  ent_jensen_huang: 3600,
  ent_donald_trump: 1500,
  ent_sam_altman: 520,
  ent_openai: 500,
  ent_google_deepmind: 420,
  ent_dario_amodei: 310,
  ent_anthropic: 260,
  ent_liang_wenfeng: 180,
  ent_demis_hassabis: 160,
  ent_wu_yongming: 240,
  ent_deepseek: 150,
  ent_qwen: 135,
  ent_robin_li: 75,
  ent_jeff_dean: 55,
  ent_yang_zhilin: 28,
  ent_wang_xingxing: 24,
  ent_yann_lecun: 22,
  ent_zhu_xiaohu: 16,
  ent_andrej_karpathy: 14,
  ent_yan_junjie: 12,
  ent_zhang_peng: 10,
  ent_kai_fu_lee: 7.5,
  ent_wang_xiaochuan: 3.5,
  // Wave 2 — 15 new Tier-1 individuals
  ent_satya_nadella: 3100,
  ent_sundar_pichai: 2200,
  ent_mark_zuckerberg: 1650,
  ent_lisa_su: 240,
  ent_alexandr_wang: 29,
  ent_ma_huateng: 520,
  ent_liang_rubo: 330,
  ent_ren_zhengfei: 280,
  ent_lei_jun: 145,
  ent_masayoshi_son: 180,
  ent_marc_andreessen: 45,
  ent_ilya_sutskever: 32,
  ent_fei_fei_li: 6,
  ent_geoffrey_hinton: 2.5,
  ent_yoshua_bengio: 2.5,
  // Wave 2 — 12 new Tier-1 official AI labs
  ent_nvidia: 3600,
  ent_microsoft_ai: 3100,
  ent_google_ai: 2200,
  ent_meta_ai: 1650,
  ent_tencent_hunyuan: 520,
  ent_bytedance_seed: 330,
  ent_xai: 120,
  ent_mistral: 14,
  ent_thinking_machines: 12,
  ent_minimax: 12,
  ent_moonshot_kimi: 10,
  ent_zhipu: 10,
  // Wave 3 — 8 Tier-2 Official AI Labs
  ent_aws_ml: 2300,
  ent_apple_ml: 3400,
  ent_cursor: 12,
  ent_huggingface: 5,
  ent_vercel: 4,
  ent_stepfun: 5,
  ent_xiaomi_mimo: 145,
  ent_baidu_ernie: 75,
  // Wave 3 — 18 US / Global Tier-2 Individuals
  ent_andy_jassy: 2300,
  ent_tim_cook: 3400,
  ent_mustafa_suleyman: 3100,
  ent_noam_shazeer: 15,
  ent_andrew_ng: 4,
  ent_mira_murati: 12,
  ent_michael_truell: 12,
  ent_aravind_srinivas: 10,
  ent_scott_wu: 4,
  ent_amjad_masad: 3,
  ent_arthur_mensch: 14,
  ent_guillermo_rauch: 4,
  ent_vinod_khosla: 18,
  ent_garry_tan: 12,
  ent_david_sacks: 8,
  ent_gary_marcus: 1.5,
  ent_ben_thompson: 1.5,
  ent_leopold_aschenbrenner: 2,
  ent_ethan_mollick: 1.2,
  ent_simon_willison: 1.0,
  // Wave 3 — 16 China Tier-2 Individuals
  ent_he_xiaopeng: 22,
  ent_xu_zhijun: 280,
  ent_tang_jie: 10,
  ent_zhou_bowen: 6,
  ent_lin_junyang: 8,
  ent_yao_shunyu: 25,
  ent_wu_yonghui: 35,
  ent_zhu_wenjia: 35,
  ent_jiang_daxin: 5,
  ent_xiao_hong: 3,
  ent_li_dahai: 2.5,
  ent_peng_zhihui: 4,
  ent_neil_shen: 55,
  ent_zhang_ying: 14,
  ent_lu_qi: 6,
  ent_zhou_hongyi: 15,
};

function tierComputePts(tier: string | number | undefined): number {
  const s = String(tier ?? "").trim().toUpperCase();
  if (s === "S" || s === "5") return 32;
  if (s === "A" || s === "4") return 25;
  if (s === "B" || s === "3") return 18;
  if (s === "C" || s === "2") return 12;
  return 8;
}

function tierMindsharePts(tier: string | number | undefined): number {
  const s = String(tier ?? "").trim().toUpperCase();
  if (s === "S" || s === "5") return 25;
  if (s === "A" || s === "4") return 19;
  if (s === "B" || s === "3") return 13;
  if (s === "C" || s === "2") return 8;
  return 10;
}

function fallbackCapitalUsdB(tier: string | number | undefined): number {
  const s = String(tier ?? "").trim().toUpperCase();
  if (s === "S" || s === "5") return 220;
  if (s === "A" || s === "4") return 35;
  if (s === "B" || s === "3") return 8;
  if (s === "C" || s === "2") return 1.5;
  return 0.5;
}

export function computePowerIndex(
  entity: Entity,
  scorecard?: ScorecardSnapshot | null
): PowerIndexBreakdown {
  const sig = entity.selection_signals;
  const met = entity.selection_metrics;

  const computePts = tierComputePts(
    sig?.compute_control_tier ??
      met?.compute_control_tier ??
      (entity.type === "organization" ? "S" : "B")
  );

  const capitalUsdB =
    met?.capital_influence_usd_b ??
    sig?.capital_influence_usd_b ??
    PUBLIC_SCALE_USD_B[entity.id] ??
    fallbackCapitalUsdB(sig?.capital_allocation_tier);

  const logCap = Math.log10(Math.max(1.2, capitalUsdB + 1));
  const capitalPts =
    Math.round(Math.min(32, Math.max(6, (logCap / 3.58) * 32)) * 10) / 10;

  const rawMindshare = met?.search_mindshare;
  const mindshareTier: string | number | undefined =
    sig?.search_mindshare_tier ??
    (typeof rawMindshare === "object" && rawMindshare !== null
      ? rawMindshare.tier ?? rawMindshare.composite_score ?? undefined
      : rawMindshare) ??
    (entity.type === "organization" ? "S" : "A");
  const mindsharePts = tierMindsharePts(mindshareTier);

  const totalClaims = scorecard?.total_claims ?? 0;
  const channelsCount = (entity.channels ?? entity.primary_channels ?? []).length;
  const tierBonus =
    entity.priority_tier === "tier1"
      ? 2.5
      : entity.priority_tier === "tier2"
      ? 0
      : -2;
  const archetypeBonus =
    entity.archetype === "policy_political"
      ? 2.8
      : entity.archetype === "hyperscaler_silicon"
      ? 1.5
      : entity.archetype === "official_org"
      ? 1.2
      : entity.archetype === "top_vc_capital"
      ? 1.8
      : entity.archetype === "star_startup"
      ? 0.8
      : 0;

  const depthPts =
    Math.round(
      Math.min(
        10,
        Math.max(
          0,
          Math.min(4.2, totalClaims * 0.65) +
            Math.min(2.1, channelsCount * 0.7) +
            tierBonus +
            archetypeBonus
        )
      ) * 10
    ) / 10;

  const raw = computePts + capitalPts + mindsharePts + depthPts;
  const score = Math.round(Math.min(99, Math.max(52, raw)) * 10) / 10;

  return {
    score,
    computePts,
    capitalPts,
    mindsharePts,
    depthPts,
    capitalUsdB,
  };
}

function extractRawFrequencyCounts(
  scorecard?: ScorecardSnapshot | null,
  entityClaims: EnrichedClaim[] = []
) {
  const totalClaims =
    entityClaims.length > 0 ? entityClaims.length : scorecard?.total_claims ?? 0;

  const dates = new Set<string>();
  const months = new Set<string>();
  const sources = new Set<string>();

  for (const item of entityClaims) {
    const madeAt = (item.claim.made_at ?? "").trim();
    if (madeAt) {
      dates.add(madeAt);
      months.add(madeAt.slice(0, 7));
    }
    for (const ref of item.claim.source_refs ?? []) {
      const key = ref.source_id || ref.url || ref.title;
      if (key) sources.add(key);
    }
  }

  let spanMonths = 0;
  if (dates.size >= 2) {
    const sorted = [...dates].sort();
    const t0 = Date.parse(`${sorted[0]}T00:00:00Z`);
    const t1 = Date.parse(`${sorted[sorted.length - 1]}T00:00:00Z`);
    if (Number.isFinite(t0) && Number.isFinite(t1) && t1 > t0) {
      spanMonths = Math.round((t1 - t0) / (1000 * 60 * 60 * 24 * 30));
    }
  }

  return {
    totalClaims,
    distinctDates: dates.size > 0 ? dates.size : totalClaims > 0 ? 1 : 0,
    distinctMonths: months.size > 0 ? months.size : totalClaims > 0 ? 1 : 0,
    distinctSources: sources.size > 0 ? sources.size : totalClaims > 0 ? 1 : 0,
    spanMonths,
  };
}

function compositeRawCadence(
  c: ReturnType<typeof extractRawFrequencyCounts>,
  maxDates: number,
  maxClaims: number,
  maxSources: number,
  maxMonths: number,
  maxSpanMonths: number
): number {
  return (
    Math.min(1, c.distinctDates / maxDates) * 0.34 +
    Math.min(1, c.totalClaims / maxClaims) * 0.28 +
    Math.min(1, c.distinctSources / maxSources) * 0.18 +
    Math.min(1, c.distinctMonths / maxMonths) * 0.1 +
    Math.min(1, c.spanMonths / maxSpanMonths) * 0.1
  );
}

/**
 * Compute dynamic corpus bounds & median-centering exponent across all active
 * entities so X-axis spreads naturally across 12..95 with corpus median at ~50
 * as claim depth grows from 80 to 239+ claims.
 */
export function computeFrequencyCorpusMax(
  scorecards: ScorecardSnapshot[],
  claimsByEntity: Map<string, EnrichedClaim[]>
): FrequencyCorpusMax {
  let maxClaims = 6;
  let maxDates = 5;
  let maxMonths = 5;
  let maxSources = 5;
  let maxSpanMonths = 12;

  const counts = scorecards.map((sc) => {
    const c = extractRawFrequencyCounts(sc, claimsByEntity.get(sc.entity_id) ?? []);
    if (c.totalClaims > maxClaims) maxClaims = c.totalClaims;
    if (c.distinctDates > maxDates) maxDates = c.distinctDates;
    if (c.distinctMonths > maxMonths) maxMonths = c.distinctMonths;
    if (c.distinctSources > maxSources) maxSources = c.distinctSources;
    if (c.spanMonths > maxSpanMonths) maxSpanMonths = c.spanMonths;
    return c;
  });

  const raws = counts
    .filter((c) => c.totalClaims > 0)
    .map((c) =>
      compositeRawCadence(
        c,
        maxDates,
        maxClaims,
        maxSources,
        maxMonths,
        maxSpanMonths
      )
    )
    .sort((a, b) => a - b);

  if (raws.length < 3) {
    return {
      maxClaims,
      maxDates,
      maxMonths,
      maxSources,
      maxSpanMonths,
      minRaw: 0.15,
      maxRaw: 1.0,
      medianExponent: 1.0,
    };
  }

  const minRaw = raws[0];
  const maxRaw = raws[raws.length - 1];
  const medRaw = raws[Math.floor(raws.length / 2)];
  const span = Math.max(0.05, maxRaw - minRaw);
  const medNorm = Math.min(0.85, Math.max(0.15, (medRaw - minRaw) / span));
  // Target: map minRaw -> 12, medRaw -> 50, maxRaw -> 95  (so (50-12)/83 = 0.458)
  const medianExponent = Math.min(
    2.2,
    Math.max(0.55, Math.log(0.458) / Math.log(medNorm))
  );

  return {
    maxClaims,
    maxDates,
    maxMonths,
    maxSources,
    maxSpanMonths,
    minRaw,
    maxRaw,
    medianExponent,
  };
}

/**
 * Deterministic continuous Claim Expression Frequency Index (12..95),
 * computed strictly from real archived corpus observations and normalized
 * against the active corpus distribution so entities span both left (selective)
 * and right (prolific) quadrants cleanly.
 */
export function computeFrequencyIndex(
  scorecard?: ScorecardSnapshot | null,
  entityClaims: EnrichedClaim[] = [],
  corpusMax?: FrequencyCorpusMax
): FrequencyIndexBreakdown {
  const c = extractRawFrequencyCounts(scorecard, entityClaims);

  if (c.totalClaims === 0) {
    return {
      score: 12,
      totalClaims: 0,
      distinctDates: 0,
      distinctMonths: 0,
      distinctSources: 0,
    };
  }

  const maxDates = Math.max(4, corpusMax?.maxDates ?? 6);
  const maxClaims = Math.max(5, corpusMax?.maxClaims ?? 7);
  const maxSources = Math.max(4, corpusMax?.maxSources ?? 6);
  const maxMonths = Math.max(4, corpusMax?.maxMonths ?? 6);
  const maxSpanMonths = Math.max(12, corpusMax?.maxSpanMonths ?? 36);

  const raw = compositeRawCadence(
    c,
    maxDates,
    maxClaims,
    maxSources,
    maxMonths,
    maxSpanMonths
  );

  const minRaw = corpusMax?.minRaw ?? 0.15;
  const maxRaw = corpusMax?.maxRaw ?? 1.0;
  const exp = corpusMax?.medianExponent ?? 1.0;
  const t = Math.min(1, Math.max(0, (raw - minRaw) / Math.max(0.05, maxRaw - minRaw)));
  const score = Math.round(Math.min(95, Math.max(12, 12 + Math.pow(t, exp) * 83)) * 10) / 10;

  return {
    score,
    totalClaims: c.totalClaims,
    distinctDates: c.distinctDates,
    distinctMonths: c.distinctMonths,
    distinctSources: c.distinctSources,
  };
}

/**
 * Map Power & Energy score (52..99) monotonically onto SVG/Canvas circle radius
 * using a slightly super-linear curve so 90+ titans are unmistakably LARGE circles
 * while mid-tier (70–85) are medium and <70 are noticeably smaller.
 */
export function powerToBubbleRadius(
  powerScore: number,
  minR = 17,
  maxR = 35
): number {
  const t = Math.min(1, Math.max(0, (powerScore - 52) / 45));
  return Math.round((minR + Math.pow(t, 1.45) * (maxR - minR)) * 10) / 10;
}

/**
 * 100% Latin 2–3 letter monograms for every tracked figure and official lab.
 */
const LATIN_MONOGRAMS: Record<string, string> = {
  // Official Labs (17 Tier-1)
  ent_openai: "OAI",
  ent_anthropic: "ANT",
  ent_google_deepmind: "GDM",
  ent_google_ai: "GAI",
  ent_meta_ai: "MET",
  ent_xai: "xAI",
  ent_nvidia: "NV",
  ent_microsoft_ai: "MS",
  ent_thinking_machines: "TML",
  ent_mistral: "MIS",
  ent_deepseek: "DS",
  ent_qwen: "QW",
  ent_bytedance_seed: "BDS",
  ent_moonshot_kimi: "KMI",
  ent_zhipu: "ZAI",
  ent_minimax: "MMX",
  ent_tencent_hunyuan: "THY",
  // Official Labs (8 Tier-2 Wave 3)
  ent_aws_ml: "AWS",
  ent_apple_ml: "APL",
  ent_cursor: "CUR",
  ent_huggingface: "HF",
  ent_vercel: "VCL",
  ent_stepfun: "STF",
  ent_xiaomi_mimo: "XMI",
  ent_baidu_ernie: "ERN",
  // Individuals — CN
  ent_liang_wenfeng: "LW",
  ent_robin_li: "RL",
  ent_zhu_xiaohu: "ZX",
  ent_wang_xingxing: "WX",
  ent_wang_xiaochuan: "WC",
  ent_yang_zhilin: "YZ",
  ent_wu_yongming: "WY",
  ent_yan_junjie: "YJ",
  ent_zhang_peng: "ZP",
  ent_kai_fu_lee: "KL",
  ent_ma_huateng: "MH",
  ent_liang_rubo: "LR",
  ent_ren_zhengfei: "RZ",
  ent_lei_jun: "LJ",
  ent_he_xiaopeng: "HX",
  ent_xu_zhijun: "XZ",
  ent_tang_jie: "TJ",
  ent_zhou_bowen: "ZB",
  ent_lin_junyang: "LJ",
  ent_yao_shunyu: "YS",
  ent_wu_yonghui: "WY",
  ent_zhu_wenjia: "ZW",
  ent_jiang_daxin: "JD",
  ent_xiao_hong: "XH",
  ent_li_dahai: "LD",
  ent_peng_zhihui: "PZ",
  ent_neil_shen: "NS",
  ent_zhang_ying: "ZY",
  ent_lu_qi: "LQ",
  ent_zhou_hongyi: "ZH",
  // Individuals — US / Global
  ent_jensen_huang: "JH",
  ent_sam_altman: "SA",
  ent_dario_amodei: "DA",
  ent_elon_musk: "EM",
  ent_demis_hassabis: "DH",
  ent_yann_lecun: "YL",
  ent_andrej_karpathy: "AK",
  ent_jeff_dean: "JD",
  ent_donald_trump: "DT",
  ent_satya_nadella: "SN",
  ent_sundar_pichai: "SP",
  ent_mark_zuckerberg: "MZ",
  ent_alexandr_wang: "AW",
  ent_lisa_su: "LS",
  ent_ilya_sutskever: "IS",
  ent_fei_fei_li: "FL",
  ent_geoffrey_hinton: "GH",
  ent_yoshua_bengio: "YB",
  ent_marc_andreessen: "MA",
  ent_masayoshi_son: "MS",
  ent_andy_jassy: "AJ",
  ent_tim_cook: "TC",
  ent_mustafa_suleyman: "MS",
  ent_noam_shazeer: "NS",
  ent_andrew_ng: "AN",
  ent_mira_murati: "MM",
  ent_michael_truell: "MT",
  ent_aravind_srinivas: "AS",
  ent_scott_wu: "SW",
  ent_amjad_masad: "AM",
  ent_arthur_mensch: "AM",
  ent_guillermo_rauch: "GR",
  ent_vinod_khosla: "VK",
  ent_garry_tan: "GT",
  ent_david_sacks: "DS",
  ent_gary_marcus: "GM",
  ent_ben_thompson: "BT",
  ent_leopold_aschenbrenner: "LA",
  ent_ethan_mollick: "EM",
  ent_simon_willison: "SW",
};

export function getEntityMonogram(entity: Entity): string {
  const custom = LATIN_MONOGRAMS[entity.id];
  if (custom) return custom;

  const cleaned = cleanEnglishText(entity.name_en);
  if (entity.type === "organization") {
    const words = cleaned
      .replace(/[^A-Za-z0-9\s]/g, "")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (words.length >= 2) {
      return `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase();
    }
    return (words[0] ?? "LAB").slice(0, 3).toUpperCase();
  }

  const parts = cleaned
    .replace(/\([^)]*\)/g, "")
    .replace(/[^A-Za-z\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }
  return (parts[0] ?? "AI").slice(0, 2).toUpperCase();
}

const SHORT_EN_LABELS: Record<string, string> = {
  // Official Labs
  ent_openai: "OpenAI",
  ent_anthropic: "Anthropic",
  ent_google_deepmind: "DeepMind",
  ent_google_ai: "Google AI",
  ent_meta_ai: "Meta AI",
  ent_xai: "xAI",
  ent_nvidia: "NVIDIA",
  ent_microsoft_ai: "Microsoft AI",
  ent_thinking_machines: "Thinking Mach.",
  ent_mistral: "Mistral AI",
  ent_deepseek: "DeepSeek",
  ent_qwen: "Qwen",
  ent_bytedance_seed: "ByteDance Seed",
  ent_moonshot_kimi: "Moonshot",
  ent_zhipu: "Zhipu AI",
  ent_minimax: "MiniMax",
  ent_tencent_hunyuan: "Hunyuan",
  ent_aws_ml: "AWS ML",
  ent_apple_ml: "Apple ML",
  ent_cursor: "Cursor",
  ent_huggingface: "Hugging Face",
  ent_vercel: "Vercel",
  ent_stepfun: "StepFun",
  ent_xiaomi_mimo: "Xiaomi MiMo",
  ent_baidu_ernie: "Baidu ERNIE",
  // Individuals — CN
  ent_robin_li: "Robin Li",
  ent_zhu_xiaohu: "Zhu Xiaohu",
  ent_wu_yongming: "Wu Yongming",
  ent_liang_wenfeng: "Liang Wenfeng",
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
  ent_he_xiaopeng: "He Xiaopeng",
  ent_xu_zhijun: "Eric Xu",
  ent_tang_jie: "Tang Jie",
  ent_zhou_bowen: "Zhou Bowen",
  ent_lin_junyang: "Justin Lin",
  ent_yao_shunyu: "Shunyu Yao",
  ent_wu_yonghui: "Wu Yonghui",
  ent_zhu_wenjia: "Zhu Wenjia",
  ent_jiang_daxin: "Jiang Daxin",
  ent_xiao_hong: "Xiao Hong",
  ent_li_dahai: "Li Dahai",
  ent_peng_zhihui: "Peng Zhihui",
  ent_neil_shen: "Neil Shen",
  ent_zhang_ying: "David Zhang",
  ent_lu_qi: "Qi Lu",
  ent_zhou_hongyi: "Zhou Hongyi",
  // Individuals — US / Global
  ent_sam_altman: "Sam Altman",
  ent_dario_amodei: "Dario Amodei",
  ent_jensen_huang: "Jensen Huang",
  ent_elon_musk: "Elon Musk",
  ent_donald_trump: "Donald Trump",
  ent_demis_hassabis: "D. Hassabis",
  ent_jeff_dean: "Jeff Dean",
  ent_yann_lecun: "Yann LeCun",
  ent_andrej_karpathy: "A. Karpathy",
  ent_satya_nadella: "Satya Nadella",
  ent_sundar_pichai: "Sundar Pichai",
  ent_mark_zuckerberg: "M. Zuckerberg",
  ent_alexandr_wang: "A. Wang",
  ent_lisa_su: "Lisa Su",
  ent_ilya_sutskever: "I. Sutskever",
  ent_fei_fei_li: "Fei-Fei Li",
  ent_geoffrey_hinton: "G. Hinton",
  ent_yoshua_bengio: "Y. Bengio",
  ent_marc_andreessen: "M. Andreessen",
  ent_masayoshi_son: "Masayoshi Son",
  ent_andy_jassy: "Andy Jassy",
  ent_tim_cook: "Tim Cook",
  ent_mustafa_suleyman: "M. Suleyman",
  ent_noam_shazeer: "Noam Shazeer",
  ent_andrew_ng: "Andrew Ng",
  ent_mira_murati: "Mira Murati",
  ent_michael_truell: "M. Truell",
  ent_aravind_srinivas: "A. Srinivas",
  ent_scott_wu: "Scott Wu",
  ent_amjad_masad: "Amjad Masad",
  ent_arthur_mensch: "A. Mensch",
  ent_guillermo_rauch: "G. Rauch",
  ent_vinod_khosla: "Vinod Khosla",
  ent_garry_tan: "Garry Tan",
  ent_david_sacks: "David Sacks",
  ent_gary_marcus: "Gary Marcus",
  ent_ben_thompson: "Ben Thompson",
  ent_leopold_aschenbrenner: "L. Aschenbrenner",
  ent_ethan_mollick: "Ethan Mollick",
  ent_simon_willison: "S. Willison",
};

const COMPACT_EN_LABELS: Record<string, string> = {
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
  ent_andy_jassy: "Jassy",
  ent_tim_cook: "Cook",
  ent_mustafa_suleyman: "Suleyman",
  ent_noam_shazeer: "Shazeer",
  ent_andrew_ng: "A. Ng",
  ent_mira_murati: "Murati",
  ent_michael_truell: "Truell",
  ent_aravind_srinivas: "Srinivas",
  ent_scott_wu: "Scott Wu",
  ent_amjad_masad: "Masad",
  ent_arthur_mensch: "Mensch",
  ent_guillermo_rauch: "Rauch",
  ent_vinod_khosla: "Khosla",
  ent_garry_tan: "G. Tan",
  ent_david_sacks: "Sacks",
  ent_gary_marcus: "Marcus",
  ent_ben_thompson: "Thompson",
  ent_leopold_aschenbrenner: "Leopold",
  ent_ethan_mollick: "Mollick",
  ent_simon_willison: "Willison",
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
  ent_he_xiaopeng: "He XP",
  ent_xu_zhijun: "Eric Xu",
  ent_tang_jie: "Tang Jie",
  ent_zhou_bowen: "Zhou BW",
  ent_lin_junyang: "Lin JY",
  ent_yao_shunyu: "Yao SY",
  ent_wu_yonghui: "Wu YH",
  ent_zhu_wenjia: "Zhu WJ",
  ent_jiang_daxin: "Jiang DX",
  ent_xiao_hong: "Xiao Hong",
  ent_li_dahai: "Li Dahai",
  ent_peng_zhihui: "Zhihuijun",
  ent_neil_shen: "Neil Shen",
  ent_zhang_ying: "Zhang Y.",
  ent_lu_qi: "Qi Lu",
  ent_zhou_hongyi: "Zhou HY",
  ent_thinking_machines: "Thinking",
  ent_bytedance_seed: "Seed",
  ent_microsoft_ai: "MS AI",
  ent_google_deepmind: "DeepMind",
  ent_google_ai: "Google AI",
  ent_meta_ai: "Meta AI",
  ent_mistral: "Mistral",
  ent_aws_ml: "AWS ML",
  ent_apple_ml: "Apple ML",
  ent_cursor: "Cursor",
  ent_huggingface: "HF",
  ent_vercel: "Vercel",
  ent_stepfun: "StepFun",
  ent_xiaomi_mimo: "MiMo",
  ent_baidu_ernie: "ERNIE",
};

const SHORT_ZH_LABELS: Record<string, string> = {
  // Official Labs (25)
  ent_openai: "OpenAI",
  ent_anthropic: "Anthropic",
  ent_google_deepmind: "DeepMind",
  ent_google_ai: "Google AI",
  ent_meta_ai: "Meta AI",
  ent_xai: "xAI",
  ent_nvidia: "英伟达",
  ent_microsoft_ai: "微软 AI",
  ent_thinking_machines: "Thinking",
  ent_mistral: "Mistral",
  ent_deepseek: "DeepSeek",
  ent_qwen: "通义千问",
  ent_bytedance_seed: "字节 Seed",
  ent_moonshot_kimi: "月之暗面",
  ent_zhipu: "智谱 AI",
  ent_minimax: "MiniMax",
  ent_tencent_hunyuan: "腾讯混元",
  ent_aws_ml: "AWS 机器学习",
  ent_apple_ml: "苹果 ML",
  ent_cursor: "Cursor",
  ent_huggingface: "Hugging Face",
  ent_vercel: "Vercel",
  ent_stepfun: "阶跃星辰",
  ent_xiaomi_mimo: "小米 MiMo",
  ent_baidu_ernie: "百度文心",
  // Individuals — CN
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
  ent_he_xiaopeng: "何小鹏",
  ent_xu_zhijun: "徐直军",
  ent_tang_jie: "唐杰",
  ent_zhou_bowen: "周伯文",
  ent_lin_junyang: "林俊旸",
  ent_yao_shunyu: "姚顺雨",
  ent_wu_yonghui: "吴永辉",
  ent_zhu_wenjia: "朱文佳",
  ent_jiang_daxin: "姜大昕",
  ent_xiao_hong: "肖弘",
  ent_li_dahai: "李大海",
  ent_peng_zhihui: "稚晖君",
  ent_neil_shen: "沈南鹏",
  ent_zhang_ying: "张颖",
  ent_lu_qi: "陆奇",
  ent_zhou_hongyi: "周鸿祎",
  // Individuals — US / Global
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
  ent_andy_jassy: "贾西",
  ent_tim_cook: "库克",
  ent_mustafa_suleyman: "苏莱曼",
  ent_noam_shazeer: "沙泽尔",
  ent_andrew_ng: "吴恩达",
  ent_mira_murati: "穆拉蒂",
  ent_michael_truell: "特鲁埃尔",
  ent_aravind_srinivas: "斯里尼瓦斯",
  ent_scott_wu: "斯科特·吴",
  ent_amjad_masad: "马萨德",
  ent_arthur_mensch: "门施",
  ent_guillermo_rauch: "劳赫",
  ent_vinod_khosla: "科斯拉",
  ent_garry_tan: "陈嘉兴",
  ent_david_sacks: "萨克斯",
  ent_gary_marcus: "马库斯",
  ent_ben_thompson: "汤普森",
  ent_leopold_aschenbrenner: "利奥波德",
  ent_ethan_mollick: "莫利克",
  ent_simon_willison: "威利森",
};

const COMPACT_ZH_LABELS: Record<string, string> = {
  ...SHORT_ZH_LABELS,
  ent_jeff_dean: "迪恩",
  ent_alexandr_wang: "A.王",
  ent_google_ai: "Google",
  ent_microsoft_ai: "微软AI",
  ent_bytedance_seed: "字节Seed",
  ent_moonshot_kimi: "Kimi",
  ent_zhipu: "智谱",
  ent_qwen: "通义",
  ent_tencent_hunyuan: "混元",
  ent_aws_ml: "AWS",
  ent_apple_ml: "苹果",
  ent_huggingface: "HF",
  ent_stepfun: "阶跃",
  ent_xiaomi_mimo: "小米",
  ent_baidu_ernie: "文心",
  ent_aravind_srinivas: "Aravind",
  ent_michael_truell: "特鲁",
  ent_scott_wu: "Scott",
};

export function compactEntityLabel(entity: Entity, lang: Lang = "en"): string {
  if (lang === "zh") {
    if (COMPACT_ZH_LABELS[entity.id]) return COMPACT_ZH_LABELS[entity.id];
    return conciseEntityShortName(entity, "zh");
  }
  if (COMPACT_EN_LABELS[entity.id]) return COMPACT_EN_LABELS[entity.id];
  return conciseEntityShortName(entity, "en");
}

export function getEntityCompactLabel(entity: Entity, lang: Lang = "en"): string {
  return compactEntityLabel(entity, lang);
}

export function conciseEntityShortName(entity: Entity, lang: Lang = "en"): string {
  if (lang === "zh") {
    if (SHORT_ZH_LABELS[entity.id]) return SHORT_ZH_LABELS[entity.id];
    const zh = (entity.name_zh ?? "").trim();
    if (zh) {
      const stripped = zh
        .replace(/官方.*$/, "")
        .replace(/（[^）]*）/g, "")
        .trim();
      if (stripped.length >= 2) {
        return stripped.length > 7 ? `${stripped.slice(0, 6)}…` : stripped;
      }
    }
  }
  if (SHORT_EN_LABELS[entity.id]) return SHORT_EN_LABELS[entity.id];
  const raw = cleanEnglishText(entity.name_en);
  if (entity.type === "organization") {
    const cleaned = raw
      .replace(
        /\s*(Official\s+)?(News\s*&\s*Research|News\s*&\s*Blog|Updates\s*&\s*GitHub\s*Releases|Official\s+Blog|Blog|Portal\s*&\s*GitHub|Newsroom).*$/i,
        ""
      )
      .trim();
    if (cleaned.length >= 2) {
      return cleaned.length > 13 ? `${cleaned.slice(0, 12)}…` : cleaned;
    }
  }
  const noParens = raw.replace(/\s*\([^)]*\)\s*/g, "").trim();
  return noParens.length > 14 ? `${noParens.slice(0, 13)}…` : noParens;
}

export function pickSignatureClaim(claims: EnrichedClaim[]): EnrichedClaim | null {
  if (claims.length === 0) return null;

  const scoreClaim = (item: EnrichedClaim): number => {
    const v = item.verification;
    let s = 0;
    if (!v) return -10;
    if (v.verdict === "refuted") s += 50;
    else if (v.verdict === "confirmed") s += 42;
    else if (v.verdict === "partially_confirmed") s += 38;
    else if (v.verdict === "contested") s += 20;
    else s += 10;

    if (v.gap_taxonomy?.includes("stance_reversal")) s += 18;
    if (v.direction_right_timing_wrong) s += 14;
    if (item.claim.is_contrarian) s += 10;
    if (item.claim.exact_quote.length >= 25 && item.claim.exact_quote.length <= 240)
      s += 6;
    return s;
  };

  return [...claims].sort((a, b) => scoreClaim(b) - scoreClaim(a))[0] ?? claims[0];
}

export function accuracySemanticColor(rate: number | null | undefined): string {
  if (rate === null || rate === undefined) return "#64748B";
  if (rate >= 0.7) return "#047857";
  if (rate >= 0.45) return "#B45309";
  return "#BE123C";
}
