import type { Archetype, ClaimType, Lang, Region, Verdict } from "./types";

export const ARCHETYPE_LABELS: Record<
  Archetype,
  { en: string; shortEn: string; zh: string; shortZh: string }
> = {
  hyperscaler_silicon: {
    en: "Hyperscaler & Silicon",
    shortEn: "SILICON / CLOUD",
    zh: "云巨头与芯片算力",
    shortZh: "算力 / 云巨头",
  },
  frontier_scientist: {
    en: "Frontier Scientist",
    shortEn: "SCIENTIST",
    zh: "前沿科学家",
    shortZh: "科学家",
  },
  star_startup: {
    en: "Star Startup Founder",
    shortEn: "STARTUP",
    zh: "明星创业创始人",
    shortZh: "创业领袖",
  },
  top_vc_capital: {
    en: "Top VC & Capital",
    shortEn: "VC / CAPITAL",
    zh: "顶级风投及资本",
    shortZh: "风投 / 资本",
  },
  policy_political: {
    en: "Policy & Political",
    shortEn: "POLICY",
    zh: "政策与监管领袖",
    shortZh: "政策领袖",
  },
  analyst_contrarian: {
    en: "Analyst & Contrarian",
    shortEn: "ANALYST",
    zh: "分析师与逆向派",
    shortZh: "分析 / 逆向",
  },
  official_org: {
    en: "Official AI Lab",
    shortEn: "OFFICIAL LAB",
    zh: "官方 AI 实验室",
    shortZh: "官方实验室",
  },
};

export const VERDICT_META: Record<
  Verdict,
  {
    en: string;
    zh: string;
    code: string;
    codeZh: string;
    shortZh: string;
    textClass: string;
    bgClass: string;
    borderClass: string;
    dotHex: string;
  }
> = {
  confirmed: {
    en: "Confirmed",
    zh: "已应验",
    code: "CONFIRMED",
    codeZh: "已应验",
    shortZh: "应验",
    textClass: "text-verdict-confirmed",
    bgClass: "bg-verdict-confirmedBg",
    borderClass: "border-verdict-confirmedBorder",
    dotHex: "#047857",
  },
  partially_confirmed: {
    en: "Partially Confirmed",
    zh: "部分应验",
    code: "PARTIAL",
    codeZh: "部分应验",
    shortZh: "部分",
    textClass: "text-verdict-partial",
    bgClass: "bg-verdict-partialBg",
    borderClass: "border-verdict-partialBorder",
    dotHex: "#B45309",
  },
  refuted: {
    en: "Refuted",
    zh: "已被证伪",
    code: "REFUTED",
    codeZh: "已证伪",
    shortZh: "证伪",
    textClass: "text-verdict-refuted",
    bgClass: "bg-verdict-refutedBg",
    borderClass: "border-verdict-refutedBorder",
    dotHex: "#BE123C",
  },
  contested: {
    en: "Contested",
    zh: "存在争议",
    code: "CONTESTED",
    codeZh: "有争议",
    shortZh: "争议",
    textClass: "text-verdict-contested",
    bgClass: "bg-verdict-contestedBg",
    borderClass: "border-verdict-contestedBorder",
    dotHex: "#6D28D9",
  },
  pending: {
    en: "Pending",
    zh: "待验证",
    code: "PENDING",
    codeZh: "待验证",
    shortZh: "待验",
    textClass: "text-verdict-pending",
    bgClass: "bg-verdict-pendingBg",
    borderClass: "border-verdict-pendingBorder",
    dotHex: "#64748B",
  },
};

export const CLAIM_TYPE_LABELS: Record<ClaimType, string> = {
  prediction: "PREDICTION",
  thesis: "THESIS",
  promise: "PROMISE",
};

export const CLAIM_TYPE_LABELS_ZH: Record<ClaimType, string> = {
  prediction: "预测",
  thesis: "论断",
  promise: "承诺",
};

export function formatClaimType(type: ClaimType, lang: Lang = "en"): string {
  return lang === "zh" ? CLAIM_TYPE_LABELS_ZH[type] : CLAIM_TYPE_LABELS[type];
}

export function formatRegion(region: Region | string | undefined, lang: Lang = "en"): string {
  if (!region) return "—";
  if (lang === "en") return region;
  const map: Record<string, string> = {
    ALL: "全部",
    US: "美国",
    CN: "中国",
    GLOBAL: "全球",
  };
  return map[region] ?? region;
}

export function formatDeadline(deadline: string | null | undefined, lang: Lang = "en"): string {
  if (!deadline || deadline.toLowerCase() === "ongoing") {
    return lang === "zh" ? "长期持续" : "ONGOING";
  }
  return deadline;
}

export const GAP_TAXONOMY_DEFINITIONS: Record<
  string,
  { en: string; desc_en: string; zh: string; desc_zh: string }
> = {
  aligned_execution: {
    en: "Aligned Execution",
    desc_en: "Reality closely tracked both claim direction and timeline.",
    zh: "精准兑现",
    desc_zh: "现实进展在核心方向与时间节点上均高度吻合原论断。",
  },
  timeline_overoptimism: {
    en: "Timeline Overoptimism",
    desc_en: "Core trajectory materialized or is underway, but took materially longer than predicted.",
    zh: "时间表过于乐观",
    desc_zh: "核心趋势已经兑现或正在推进，但实际落地节奏明显慢于预测期限。",
  },
  timeline_underestimation: {
    en: "Timeline Underestimation",
    desc_en: "Breakthrough arrived significantly faster than the speaker anticipated.",
    zh: "低估突破速度",
    desc_zh: "技术或行业突破的到来速度显著快于发言者当时的判断。",
  },
  capability_overestimate: {
    en: "Capability Overestimate",
    desc_en: "Promised autonomous or general capability fell short in production environments.",
    zh: "高估模型能力",
    desc_zh: "承诺的自主性或通用能力在真实生产环境中尚未达到宣称水准。",
  },
  capability_underestimate: {
    en: "Capability Underestimate",
    desc_en: "Skeptic dismissed a capability threshold that models subsequently crossed.",
    zh: "低估能力上限",
    desc_zh: "质疑者当时否定的能力门槛随后被前沿模型实质跨越。",
  },
  cost_deflation_surprise: {
    en: "Cost Deflation Surprise",
    desc_en: "Inference or training cost fell orders of magnitude faster than assumed.",
    zh: "成本断崖超预期",
    desc_zh: "训练或推理成本的下降幅度远超原论断设定的经济假设。",
  },
  open_source_catchup: {
    en: "Open-Source Catchup",
    desc_en: "Open-weight models closed the frontier gap faster than proprietary-moat premises assumed.",
    zh: "开源追赶超预期",
    desc_zh: "开源权重模型缩小与闭源前沿差距的速度远快于闭源护城河假设。",
  },
  architecture_shift: {
    en: "Architecture Shift",
    desc_en: "Paradigm pivot (test-time RL, MoE, native multimodal) invalidated earlier premises.",
    zh: "架构范式迁移",
    desc_zh: "推理期强化学习、稀疏 MoE 或原生多模态等新范式改写了早期前提。",
  },
  commercialization_lag: {
    en: "Commercialization Lag",
    desc_en: "Technical capability arrived, but enterprise ROI, integration, or monetization lagged.",
    zh: "商业化滞后",
    desc_zh: "技术指标虽已达标，但企业 ROI、系统集成与规模变现显著滞后。",
  },
  distribution_moat_shift: {
    en: "Distribution Moat Shift",
    desc_en: "Value accrued differently across foundation labs, incumbents, or vertical apps.",
    zh: "分发护城河转移",
    desc_zh: "产业链价值在基础模型、存量巨头与垂直应用间的分配偏离原预期。",
  },
  enterprise_adoption_friction: {
    en: "Enterprise Adoption Friction",
    desc_en: "Compliance, reliability, latency, or organizational change slowed deployment.",
    zh: "企业落地摩擦",
    desc_zh: "合规审查、遗留代码库、可靠性与组织变革阻力拖慢了规模部署。",
  },
  supply_chain_bottleneck: {
    en: "Supply Chain Bottleneck",
    desc_en: "Energy, HBM, foundry, or hardware constraints throttled projected scaling.",
    zh: "供应链硬瓶颈",
    desc_zh: "电力能源、HBM 显存、晶圆代工或硬件交付限制制约了扩张预期。",
  },
  regulatory_geopolitical_shock: {
    en: "Regulatory / Geopolitical Shock",
    desc_en: "Export controls, tariffs, antitrust, or geopolitical rivalry altered the trajectory.",
    zh: "地缘与监管冲击",
    desc_zh: "出口管制、关税政策、反垄断或地缘博弈实质改变了发展路径。",
  },
  benchmark_vs_realworld_gap: {
    en: "Benchmark vs. Real-World Gap",
    desc_en: "Saturated lab benchmarks failed to translate into real-world economic substitution.",
    zh: "跑分与现实落差",
    desc_zh: "实验室榜单的高分突破未能等价转化为真实经济场景中的全面替代。",
  },
  definition_goalpost_shift: {
    en: "Definition / Goalpost Shift",
    desc_en: "Claim hinged on an ambiguous term or idealized metric whose scope drifted over time.",
    zh: "概念口径漂移",
    desc_zh: "观点依赖模糊定义或理想化指标，事后衡量标准发生显著偏移。",
  },
  premise_invalidated: {
    en: "Premise Invalidated",
    desc_en: "One or more explicit Layer 2 premises broke down, cascading into a wrong conclusion.",
    zh: "底层前提失效",
    desc_zh: "第 2 层中一项或多项显性核心前提不成立，导致最终推论落空。",
  },
  stance_reversal: {
    en: "Stance Reversal",
    desc_en: "The entity publicly reversed or dismantled its own earlier commitment or thesis.",
    zh: "立场公开反转",
    desc_zh: "发言者或机构随后公开推翻、撤回或实质背离了自己早期的承诺或论断。",
  },
  premature_to_judge: {
    en: "Premature to Judge",
    desc_en: "Target deadline remains ahead of as-of date; interim evidence is directional only.",
    zh: "尚未到期（待验证）",
    desc_zh: "目标期限仍在基准日之后，当前事实仅具阶段性方向参考。",
  },
};

export interface CanonicalTopicAxis {
  slug: string;
  shortEn: string;
  shortZh: string;
  en: string;
  zh: string;
  reality_en: string;
  reality_zh: string;
  matchTags: string[];
}

export const CANONICAL_TOPIC_AXES: CanonicalTopicAxis[] = [
  {
    slug: "ai_coding",
    shortEn: "AI CODING",
    shortZh: "AI 编程",
    en: "AI Coding & Software Engineering",
    zh: "AI 编程与软件工程变革",
    reality_en:
      "AI agents initiate >40% of GitHub PRs and built multi-billion independent dev tools, yet enterprise friction keeps full autonomy well short of 100%.",
    reality_zh:
      "截至 2026 年底，AI Agent 已发起逾 40% 的 GitHub PR 并催生数十亿美元级独立开发工具，但企业遗留系统与审查摩擦使“全自动 100% 写代码”仍未全面兑现。",
    matchTags: ["ai_coding", "coding_automation", "software_engineering", "coding"],
  },
  {
    slug: "scaling_laws",
    shortEn: "SCALING",
    shortZh: "缩放定律",
    en: "Scaling Laws & Architecture",
    zh: "缩放定律与模型架构演进",
    reality_en:
      "Pure pre-training returns flattened, but test-time RL, sparse MoE, and distillation unlocked a second scaling curve where compact models rival prior flagships.",
    reality_zh:
      "单纯预训练的边际收益趋缓，但推理期强化学习（RL）、稀疏 MoE 与蒸馏开辟了第二条缩放曲线，小参数模型已能逼近前代旗舰水平。",
    matchTags: [
      "scaling_laws",
      "architecture",
      "small_models",
      "reasoning_models",
      "distillation",
      "reinforcement_learning",
    ],
  },
  {
    slug: "open_source",
    shortEn: "OPEN SOURCE",
    shortZh: "开源之争",
    en: "Open Weights vs. Closed Frontier",
    zh: "开源权重 vs 闭源前沿护城河",
    reality_en:
      "DeepSeek and Qwen compressed frontier gaps and triggered high-profile open-source reversals from Baidu and Moonshot, though standalone MaaS margins tightened.",
    reality_zh:
      "DeepSeek 与通义千问大幅压缩了与闭源旗舰的代差，倒逼百度、月之暗面等公开转向开源，但也令纯模型 API（MaaS）毛利承压。",
    matchTags: ["open_source", "open_vs_closed", "open_weights"],
  },
  {
    slug: "agi_timeline",
    shortEn: "AGI TIMELINE",
    shortZh: "AGI 时间表",
    en: "AGI & Powerful AI Timelines",
    zh: "AGI 与强人工智能时间表",
    reality_en:
      "Reasoning and scientific assistance surged, yet consensus AGI has not arrived by Dec 2026; aggressive 2025–2026 forecasts slipped or shifted definitions.",
    reality_zh:
      "深度推理与科研辅助能力跃升显著，但截至 2026 年 12 月行业共识意义上的 AGI 尚未到来；激进的 2025–2026 预测普遍延期或转向口径调整。",
    matchTags: [
      "agi_timeline",
      "agi",
      "superintelligence",
      "labor_impact",
      "scientific_discovery",
    ],
  },
  {
    slug: "agents",
    shortEn: "AGENTS",
    shortZh: "智能体",
    en: "AI Agents & Autonomous Workflows",
    zh: "AI 智能体与自主工作流",
    reality_en:
      "Local coding and tool-use agents broke into daily production in 2026, while enterprise workflows still pair models with deterministic guardrails.",
    reality_zh:
      "本地编程与工具调用智能体在 2026 年进入高频日常生产，但严肃企业级工作流仍普遍采用“模型 + 确定性护栏”的混合编排。",
    matchTags: ["agents", "ai_agents", "autonomous_agents", "computer_use"],
  },
  {
    slug: "compute_infra",
    shortEn: "COMPUTE",
    shortZh: "算力与成本",
    en: "Compute Infra & Cost Economics",
    zh: "算力基建与推理成本经济学",
    reality_en:
      "Algorithmic gains slashed per-token cost an order of magnitude, yet Jevons-paradox inference demand kept gigawatt clusters and power grids bottlenecked.",
    reality_zh:
      "算法与系统优化令单位 Token 成本下降逾一个数量级，但杰文斯悖论驱动的推理需求暴涨仍令吉瓦级算力集群与电网成为硬约束。",
    matchTags: [
      "compute_infra",
      "cost_efficiency",
      "inference_economics",
      "semiconductors",
      "energy",
    ],
  },
  {
    slug: "business_model",
    shortEn: "BUSINESS MODEL",
    shortZh: "商业模式",
    en: "Business Models & Industry Structure",
    zh: "商业模式与行业格局洗牌",
    reality_en:
      "China's standalone LLM startups consolidated sharply while top US labs crossed $10B+ revenue run-rates amid intense CapEx and business-model restructuring.",
    reality_zh:
      "中国独立大模型创业阵营加速分化整合，而头部美国实验室年化营收迈过百亿美元关口，同时深陷巨额资本开支与商业架构重塑。",
    matchTags: [
      "business_model",
      "commercialization",
      "industry_consolidation",
      "moats",
    ],
  },
  {
    slug: "ai_safety",
    shortEn: "AI SAFETY",
    shortZh: "安全与治理",
    en: "AI Safety, Alignment & Governance",
    zh: "AI 安全、对齐与全球治理",
    reality_en:
      "Geopolitical competition sidelined binding IAEA-style treaties, while commercial racing dismantled early pledges like capped-profit ceilings and ring-fenced alignment compute.",
    reality_zh:
      "地缘竞争令具约束力的“国际原子能机构式”条约搁浅，商业竞速则接连打破了利润封顶、专属对齐算力承诺等早期安全护栏。",
    matchTags: [
      "ai_safety",
      "alignment_governance",
      "ai_governance",
      "interpretability",
      "us_cn_competition",
    ],
  },
  {
    slug: "robotics_embodied",
    shortEn: "ROBOTICS",
    shortZh: "具身机器人",
    en: "Robotics & Embodied AI",
    zh: "具身智能与人形机器人",
    reality_en:
      "Hardware makers like Unitree achieved reliable low-cost production, yet general embodied foundation models remain the core bottleneck for mass commercial adoption.",
    reality_zh:
      "以宇树为代表的硬件厂商已攻克低成本可靠量产，但通用具身基础模型（物理世界大脑）仍是决定规模商业落地节奏的核心卡点。",
    matchTags: [
      "robotics_embodied",
      "robotics",
      "embodied_ai",
      "humanoid_robots",
      "physical_ai",
      "autonomous_driving",
    ],
  },
];

export function formatTaxonomyCode(code: string, lang: Lang = "en"): string {
  const def = GAP_TAXONOMY_DEFINITIONS[code];
  if (!def) return code.replaceAll("_", " ");
  return lang === "zh" ? def.zh : def.en;
}

export function formatPercent(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || Number.isNaN(rate)) return "—";
  return `${Math.round(rate * 100)}%`;
}

export function formatScore(score: number | null | undefined): string {
  if (score === null || score === undefined) return "—";
  return score.toFixed(1);
}

export function formatCertaintyTone(tone: string, lang: Lang = "en"): string {
  const mapEn: Record<string, string> = {
    definitive: "DEFINITIVE",
    high_confidence: "HIGH CONFIDENCE",
    high: "HIGH",
    confident: "CONFIDENT",
    assertive: "ASSERTIVE",
    strong: "STRONG",
    probabilistic: "PROBABILISTIC",
    moderate: "MODERATE",
    medium: "MEDIUM",
    conditional: "CONDITIONAL",
    hedged: "HEDGED",
    cautious: "CAUTIOUS",
    speculative: "SPECULATIVE",
    low: "LOW",
    aspirational: "ASPIRATIONAL",
    rhetorical: "RHETORICAL",
  };
  const mapZh: Record<string, string> = {
    definitive: "斩钉截铁",
    high_confidence: "高度确信",
    high: "高确定性",
    confident: "颇为笃定",
    assertive: "强硬断言",
    strong: "强烈肯定",
    probabilistic: "概率估计",
    moderate: "中等把握",
    medium: "中性判断",
    conditional: "附带条件",
    hedged: "留有余地",
    cautious: "谨慎保守",
    speculative: "推测探讨",
    low: "低确定性",
    aspirational: "愿景目标",
    rhetorical: "修辞表态",
  };
  if (lang === "zh") return mapZh[tone] ?? tone;
  return mapEn[tone] ?? tone.toUpperCase();
}

export function formatEvidenceTier(
  tier: string | undefined,
  lang: Lang = "en"
): string {
  const mapEn: Record<string, string> = {
    primary_official: "PRIMARY OFFICIAL",
    peer_reviewed_benchmark: "BENCHMARK / PAPER",
    financial_filing: "FINANCIAL FILING",
    reputable_media: "REPUTABLE MEDIA",
    community_telemetry: "TELEMETRY",
  };
  const mapZh: Record<string, string> = {
    primary_official: "官方一手披露",
    peer_reviewed_benchmark: "基准测评 / 论文",
    financial_filing: "财报与监管文件",
    reputable_media: "权威财经科技媒体",
    community_telemetry: "行业遥测数据",
  };
  if (lang === "zh") {
    if (!tier) return "外部核验证据";
    return mapZh[tier] ?? tier;
  }
  if (!tier) return "EXTERNAL EVIDENCE";
  return mapEn[tier] ?? tier.toUpperCase();
}

export function formatReviewStatus(
  status: string | undefined,
  lang: Lang = "en"
): string {
  if (!status) return "—";
  if (lang === "en") return status.replaceAll("_", " ").toUpperCase();
  const mapZh: Record<string, string> = {
    agent_verified: "AI 核验完成",
    human_verified: "人工复核通过",
    peer_reviewed: "双重复核通过",
    needs_review: "待复核",
    pending: "待核验",
  };
  return mapZh[status] ?? status;
}
