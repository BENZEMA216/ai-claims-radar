import { ARCHETYPE_LABELS } from "./i18n";
import type { Channel, Claim, Entity, Lang, SourceRef, Verification } from "./types";

const CJK_REGEX = /[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]/;

export function hasCjk(text: string | null | undefined): boolean {
  if (!text) return false;
  return CJK_REGEX.test(text);
}

/**
 * Display-only sanitizer that removes parenthetical CJK annotations from English metadata
 * without ever mutating underlying data files.
 */
export function cleanEnglishText(text: string | null | undefined): string {
  if (!text) return "";

  let out = text.replace(/[（(]([^）)]*)[）)]/g, (match, inner: string) => {
    if (!CJK_REGEX.test(inner)) return match;
    const parts = inner
      .split(/[\/／|,，、]+/)
      .map((p) => p.trim())
      .filter((p) => p.length > 0 && !CJK_REGEX.test(p));
    if (parts.length === 0) return "";
    return `(${parts.join(" / ")})`;
  });

  out = out
    .replace(/[\u4e00-\u9fff\u3000-\u303f\uff00-\uffef]+/g, " ")
    .replace(/\(\s*\)/g, "")
    .replace(/\s+([,;:.!?—–])/g, "$1")
    .replace(/\s{2,}/g, " ")
    .trim();

  return out;
}

const DISPLAY_ZH_OVERRIDES: Record<string, string> = {
  ent_openai: "OpenAI",
  ent_anthropic: "Anthropic",
  ent_google_deepmind: "Google DeepMind",
  ent_google_ai: "Google AI",
  ent_meta_ai: "Meta AI",
  ent_xai: "xAI",
  ent_nvidia: "英伟达（NVIDIA）",
  ent_microsoft_ai: "微软 AI",
  ent_thinking_machines: "Thinking Machines Lab",
  ent_mistral: "Mistral AI",
  ent_deepseek: "DeepSeek（深度求索）",
  ent_qwen: "阿里通义千问（Qwen）",
  ent_bytedance_seed: "字节跳动 Seed",
  ent_moonshot_kimi: "月之暗面（Kimi）",
  ent_zhipu: "智谱 AI",
  ent_minimax: "MiniMax（稀宇极智）",
  ent_tencent_hunyuan: "腾讯混元",
  // Wave 3 — 8 Tier-2 Official AI Labs
  ent_aws_ml: "亚马逊云科技（AWS）",
  ent_apple_ml: "苹果机器学习（Apple ML）",
  ent_cursor: "Cursor",
  ent_huggingface: "Hugging Face",
  ent_vercel: "Vercel",
  ent_stepfun: "阶跃星辰（StepFun）",
  ent_xiaomi_mimo: "小米 MiMo",
  ent_baidu_ernie: "百度文心（ERNIE）",
};

const ROLE_ZH_BY_ID: Record<string, string> = {
  ent_jensen_huang: "英伟达（NVIDIA）创始人、总裁兼 CEO",
  ent_sam_altman: "OpenAI 联合创始人兼 CEO",
  ent_dario_amodei: "Anthropic 联合创始人兼 CEO",
  ent_elon_musk: "xAI 与特斯拉创始人兼 CEO",
  ent_satya_nadella: "微软董事长兼 CEO",
  ent_sundar_pichai: "Alphabet 与 Google CEO",
  ent_mark_zuckerberg: "Meta 创始人、董事长兼 CEO",
  ent_alexandr_wang: "Meta 首席 AI 官、超级智能实验室负责人",
  ent_lisa_su: "AMD 董事长兼 CEO",
  ent_wu_yongming: "阿里巴巴集团 CEO、阿里通义与算力业务负责人",
  ent_ma_huateng: "腾讯董事会主席兼 CEO",
  ent_liang_rubo: "字节跳动联合创始人兼 CEO",
  ent_robin_li: "百度联合创始人、董事长兼 CEO",
  ent_ren_zhengfei: "华为创始人兼 CEO",
  ent_lei_jun: "小米创始人、董事长兼 CEO",
  ent_demis_hassabis: "Alphabet 首席科学家、Google DeepMind 主席、Isomorphic Labs CEO",
  ent_jeff_dean: "Discovery Loop 联合创始人（原 Google 首席科学家）",
  ent_ilya_sutskever: "Safe Superintelligence（SSI）联合创始人兼首席科学家",
  ent_andrej_karpathy: "Anthropic 预训练研究负责人（前 OpenAI 联创、特斯拉 AI 总监）",
  ent_fei_fei_li: "AMD 执行副总裁兼首席科学家、斯坦福大学教授（World Labs 联创）",
  ent_geoffrey_hinton: "多伦多大学荣誉教授（2024 诺贝尔物理学奖、2018 图灵奖得主）",
  ent_yoshua_bengio: "LawZero 与 Mila 创始人兼科学总监、蒙特利尔大学教授",
  ent_yann_lecun: "AMI Labs 联合创始人兼执行主席、纽约大学教授",
  ent_liang_wenfeng: "DeepSeek（深度求索）创始人兼 CEO",
  ent_yang_zhilin: "月之暗面（Moonshot AI / Kimi）创始人兼 CEO",
  ent_yan_junjie: "MiniMax（00100.HK）创始人兼 CEO",
  ent_zhang_peng: "智谱 AI（02513.HK）联合创始人兼 CEO",
  ent_wang_xingxing: "宇树科技（Unitree Robotics）创始人、董事长兼 CTO",
  ent_kai_fu_lee: "零一万物（01.AI）创始人兼 CEO、创新工场董事长",
  ent_wang_xiaochuan: "百川智能（Baichuan AI）创始人兼 CEO",
  ent_marc_andreessen: "Andreessen Horowitz（a16z）联合创始人兼普通合伙人",
  ent_masayoshi_son: "软银集团（SoftBank）董事长兼 CEO",
  ent_zhu_xiaohu: "金沙江创投主管合伙人",
  ent_donald_trump: "美国总统",
  // Wave 3 — 18 US / Global Tier-2 Individuals
  ent_andy_jassy: "亚马逊（Amazon）总裁兼 CEO",
  ent_tim_cook: "苹果（Apple）CEO",
  ent_mustafa_suleyman: "微软 AI（Microsoft AI）CEO",
  ent_noam_shazeer: "OpenAI 前沿研究员（Transformer 联合作者，前 Google Gemini 联合负责人）",
  ent_andrew_ng: "DeepLearning.AI 创始人、AI Fund 管理合伙人、斯坦福兼职教授",
  ent_mira_murati: "Thinking Machines Lab 创始人兼 CEO（前 OpenAI CTO）",
  ent_michael_truell: "Cursor（Anysphere）联合创始人兼 CEO",
  ent_aravind_srinivas: "Perplexity AI 联合创始人兼 CEO",
  ent_scott_wu: "Cognition（Devin）联合创始人兼 CEO",
  ent_amjad_masad: "Replit 创始人兼 CEO",
  ent_arthur_mensch: "Mistral AI 联合创始人兼 CEO",
  ent_guillermo_rauch: "Vercel 创始人兼 CEO",
  ent_vinod_khosla: "Khosla Ventures 创始人",
  ent_garry_tan: "Y Combinator 总裁兼 CEO",
  ent_david_sacks: "PCAST 联合主席、Craft Ventures 合伙人（前白宫 AI 与加密沙皇）",
  ent_gary_marcus: "认知科学家、作家、知名大模型批判学者",
  ent_ben_thompson: "Stratechery 创始人兼科技战略分析师",
  ent_leopold_aschenbrenner: "Situational Awareness 基金创始人（前 OpenAI 超级对齐研究员）",
  ent_ethan_mollick: "宾夕法尼亚大学沃顿商学院教授，《One Useful Thing》作者",
  ent_simon_willison: "独立 AI 开发者，Datasette 与 LLM CLI 作者",
  // Wave 3 — 16 China Tier-2 Individuals
  ent_he_xiaopeng: "小鹏汽车（XPeng）董事长兼 CEO",
  ent_xu_zhijun: "华为副董事长、轮值董事长",
  ent_tang_jie: "智谱 AI 创始人兼首席科学家、清华大学 KEG 实验室教授",
  ent_zhou_bowen: "上海人工智能实验室主任兼首席科学家、清华大学惠妍讲席教授",
  ent_lin_junyang: "语用科技（Pragmatik Labs）创始人（原阿里通义千问技术负责人）",
  ent_yao_shunyu: "腾讯首席 AI 科学家（负责混元基础模型、AI 基础设施与数据）",
  ent_wu_yonghui: "字节跳动 Seed 基础研究负责人（前 Google DeepMind 副总裁）",
  ent_zhu_wenjia: "字节跳动 Seed 模型应用与后训练负责人",
  ent_jiang_daxin: "阶跃星辰（StepFun）创始人兼 CEO",
  ent_xiao_hong: "Manus（蝴蝶效应）创始人兼 CEO",
  ent_li_dahai: "面壁智能（ModelBest / MiniCPM）联合创始人兼 CEO",
  ent_peng_zhihui: "智元机器人（AgiBot）联合创始人兼 CTO",
  ent_neil_shen: "红杉中国（HongShan）创始及执行合伙人",
  ent_zhang_ying: "经纬创投（Matrix Partners China）创始管理合伙人",
  ent_lu_qi: "奇绩创坛（MiraclePlus）创始人兼 CEO",
  ent_zhou_hongyi: "三六零集团（360）创始人兼董事长",
};

const ORG_ZH_BY_ID: Record<string, string> = {
  ent_jensen_huang: "英伟达 NVIDIA",
  ent_sam_altman: "OpenAI",
  ent_dario_amodei: "Anthropic",
  ent_elon_musk: "xAI / 特斯拉",
  ent_satya_nadella: "微软",
  ent_sundar_pichai: "Alphabet / Google",
  ent_mark_zuckerberg: "Meta",
  ent_alexandr_wang: "Meta",
  ent_lisa_su: "AMD",
  ent_wu_yongming: "阿里巴巴集团",
  ent_ma_huateng: "腾讯",
  ent_liang_rubo: "字节跳动",
  ent_robin_li: "百度",
  ent_ren_zhengfei: "华为",
  ent_lei_jun: "小米",
  ent_demis_hassabis: "Google DeepMind / Alphabet",
  ent_jeff_dean: "Discovery Loop",
  ent_ilya_sutskever: "SSI",
  ent_andrej_karpathy: "Anthropic",
  ent_fei_fei_li: "AMD / 斯坦福大学",
  ent_geoffrey_hinton: "多伦多大学",
  ent_yoshua_bengio: "LawZero / Mila",
  ent_yann_lecun: "AMI Labs",
  ent_liang_wenfeng: "DeepSeek 深度求索",
  ent_yang_zhilin: "月之暗面 Kimi",
  ent_yan_junjie: "MiniMax",
  ent_zhang_peng: "智谱 AI",
  ent_wang_xingxing: "宇树科技",
  ent_kai_fu_lee: "零一万物 / 创新工场",
  ent_wang_xiaochuan: "百川智能",
  ent_marc_andreessen: "a16z",
  ent_masayoshi_son: "软银集团",
  ent_zhu_xiaohu: "金沙江创投",
  ent_donald_trump: "美国白宫",
  ent_nvidia: "英伟达 NVIDIA",
  ent_microsoft_ai: "微软",
  ent_qwen: "阿里通义千问",
  ent_bytedance_seed: "字节跳动 Seed",
  ent_moonshot_kimi: "月之暗面 Kimi",
  ent_zhipu: "智谱 AI",
  ent_tencent_hunyuan: "腾讯混元",
  // Wave 3 orgs
  ent_andy_jassy: "亚马逊",
  ent_tim_cook: "苹果",
  ent_mustafa_suleyman: "微软 AI",
  ent_noam_shazeer: "OpenAI",
  ent_andrew_ng: "DeepLearning.AI / AI Fund",
  ent_mira_murati: "Thinking Machines Lab",
  ent_michael_truell: "Cursor",
  ent_aravind_srinivas: "Perplexity AI",
  ent_scott_wu: "Cognition",
  ent_amjad_masad: "Replit",
  ent_arthur_mensch: "Mistral AI",
  ent_guillermo_rauch: "Vercel",
  ent_vinod_khosla: "Khosla Ventures",
  ent_garry_tan: "Y Combinator",
  ent_david_sacks: "Craft Ventures / PCAST",
  ent_gary_marcus: "Marcus on AI",
  ent_ben_thompson: "Stratechery",
  ent_leopold_aschenbrenner: "Situational Awareness",
  ent_ethan_mollick: "沃顿商学院",
  ent_simon_willison: "独立开发者",
  ent_he_xiaopeng: "小鹏汽车",
  ent_xu_zhijun: "华为",
  ent_tang_jie: "智谱 AI / 清华大学",
  ent_zhou_bowen: "上海人工智能实验室",
  ent_lin_junyang: "语用科技",
  ent_yao_shunyu: "腾讯",
  ent_wu_yonghui: "字节跳动 Seed",
  ent_zhu_wenjia: "字节跳动 Seed",
  ent_jiang_daxin: "阶跃星辰",
  ent_xiao_hong: "Manus 蝴蝶效应",
  ent_li_dahai: "面壁智能",
  ent_peng_zhihui: "智元机器人",
  ent_neil_shen: "红杉中国",
  ent_zhang_ying: "经纬创投",
  ent_lu_qi: "奇绩创坛",
  ent_zhou_hongyi: "360 集团",
  ent_aws_ml: "亚马逊云科技 AWS",
  ent_apple_ml: "苹果 Apple",
  ent_cursor: "Cursor",
  ent_huggingface: "Hugging Face",
  ent_vercel: "Vercel",
  ent_stepfun: "阶跃星辰",
  ent_xiaomi_mimo: "小米 MiMo",
  ent_baidu_ernie: "百度文心",
};

export function formatEntityDisplayName(entity: Entity, lang: Lang = "en"): string {
  if (lang === "zh") {
    if (DISPLAY_ZH_OVERRIDES[entity.id]) return DISPLAY_ZH_OVERRIDES[entity.id];
    const zh = entity.name_zh?.trim();
    if (zh) return zh;
  }
  const customNames: Record<string, string> = {
    ent_robin_li: "Robin Li",
    ent_zhu_xiaohu: "Zhu Xiaohu (Allen Zhu)",
    ent_wu_yongming: "Wu Yongming (Eddie Wu)",
  };
  if (customNames[entity.id]) return customNames[entity.id];
  return cleanEnglishText(entity.name_en) || entity.id;
}

export function formatEntityRole(entity: Entity, lang: Lang = "en"): string {
  if (lang === "zh") {
    if (ROLE_ZH_BY_ID[entity.id]) return ROLE_ZH_BY_ID[entity.id];
    if (entity.type === "organization") {
      return "官方 AI 实验室与研究博客";
    }
    const raw = (entity.current_role_2026 || entity.current_role || "").trim();
    return raw || ARCHETYPE_LABELS[entity.archetype].zh;
  }
  return cleanEnglishText(entity.current_role_2026 || entity.current_role);
}

export function formatEntityOrg(entity: Entity, lang: Lang = "en"): string {
  if (lang === "zh") {
    if (ORG_ZH_BY_ID[entity.id]) return ORG_ZH_BY_ID[entity.id];
    const raw = (entity.primary_org || "").trim();
    if (raw) return raw;
    return formatEntityDisplayName(entity, "zh");
  }
  return cleanEnglishText(entity.primary_org || entity.id);
}

export function pickClaimSummary(claim: Claim, lang: Lang = "en"): string {
  if (lang === "zh" && claim.claim_summary_zh?.trim()) {
    return claim.claim_summary_zh.trim();
  }
  return cleanEnglishText(claim.claim_summary_en);
}

export function pickReasoningSummary(claim: Claim, lang: Lang = "en"): string {
  if (lang === "zh" && claim.reasoning_summary_zh?.trim()) {
    return claim.reasoning_summary_zh.trim();
  }
  return cleanEnglishText(claim.reasoning_summary_en);
}

export function pickCurrentFact(
  verification: Verification | null | undefined,
  lang: Lang = "en"
): string {
  if (!verification) return "";
  if (lang === "zh" && verification.current_fact_zh?.trim()) {
    return verification.current_fact_zh.trim();
  }
  return cleanEnglishText(verification.current_fact_en);
}

export function pickGapAnalysis(
  verification: Verification | null | undefined,
  lang: Lang = "en"
): string {
  if (!verification) return "";
  if (lang === "zh" && verification.gap_analysis_zh?.trim()) {
    return verification.gap_analysis_zh.trim();
  }
  return cleanEnglishText(verification.gap_analysis_en);
}

export function formatPlatformLabel(
  platform: string | null | undefined,
  lang: Lang = "en"
): string {
  if (!platform) return lang === "zh" ? "一手公开来源" : "Primary Publication";
  if (lang === "zh") return platform.trim();
  const cleaned = cleanEnglishText(platform);
  return cleaned || "Primary Publication";
}

export function formatSourceRefTitle(ref: SourceRef, lang: Lang = "en"): string {
  const raw = ref.title;
  if (lang === "zh") {
    if (raw && raw.trim()) return raw.trim();
    const plat = formatPlatformLabel(ref.platform, "zh");
    const dateSuffix = ref.published_at ? ` · ${ref.published_at}` : "";
    return `一手原文归档（${plat}${dateSuffix}）`;
  }
  if (raw && !hasCjk(raw)) {
    return cleanEnglishText(raw);
  }
  const plat = formatPlatformLabel(ref.platform, "en");
  const dateSuffix = ref.published_at ? ` · ${ref.published_at}` : "";
  return `Primary Source Archive (${plat}${dateSuffix})`;
}

export function formatSourceRefLocator(
  ref: SourceRef,
  lang: Lang = "en"
): string | null {
  if (!ref.locator) return null;
  if (lang === "zh") return ref.locator.trim() || null;
  if (hasCjk(ref.locator)) return null;
  const cleaned = cleanEnglishText(ref.locator);
  return cleaned || null;
}

export function formatChannelHandle(
  channel: Channel,
  lang: Lang = "en"
): {
  label: string;
  isUrl: boolean;
} {
  const raw = channel.handle_or_url || "";
  if (/^https?:\/\//i.test(raw)) {
    return { label: raw, isUrl: true };
  }
  if (lang === "zh") {
    return { label: raw.trim() || "已核验公开信源渠道", isUrl: false };
  }
  if (!hasCjk(raw)) {
    return { label: cleanEnglishText(raw), isUrl: false };
  }

  const fallbackByPlatform: Record<string, string> = {
    media_interview: "Verified CN Keynotes, Earnings Calls & Tech Press",
    latepost: "LatePost / Waves Long-Form Interviews",
    waves: "Waves (AnYong) Deep-Dive Interviews",
    "36kr": "36Kr Tech Press & Founder Interviews",
    podcast: "Verified CN Tech Podcast Transcripts",
    weibo: "Verified Weibo Official Account",
    zhihu: "Verified Zhihu Column & Essays",
    wechat: "Verified WeChat Official Account",
    official_blog: "Official Lab Pressroom & Releases",
    policy_archive: "Official Policy & Summit Remarks",
  };
  return {
    label:
      fallbackByPlatform[channel.platform] ??
      "Verified Primary Discourse Channel",
    isUrl: false,
  };
}

export function formatEntityRationale(entity: Entity, lang: Lang = "en"): string {
  if (lang === "zh") {
    const rawZh =
      entity.selection_signals?.rationale_zh ??
      entity.selection_metrics?.rationale_zh;
    if (rawZh && rawZh.trim()) return rawZh.trim();
    const arch = ARCHETYPE_LABELS[entity.archetype]?.zh ?? "入选 AI 主体";
    const tier = (entity.priority_tier ?? "tier2").toUpperCase();
    const s = entity.selection_signals;
    const comp = s?.compute_control_tier ?? "—";
    const cap = s?.capital_allocation_tier ?? "—";
    const mind = s?.search_mindshare_tier ?? "—";
    const org = formatEntityOrg(entity, "zh");
    return `依据客观 ${tier} 遴选标准入选（${arch}${
      org ? ` · ${org}` : ""
    }），综合算力掌控（${comp}）、资本影响力（${cap}）与搜索心智（${mind}）信号，并在 2022–2026 具备可溯源公开观点。`;
  }

  const rawEn =
    entity.selection_signals?.rationale_en ??
    entity.selection_metrics?.rationale_en ??
    entity.notes;
  if (rawEn && !hasCjk(rawEn)) {
    return cleanEnglishText(rawEn);
  }

  const arch = ARCHETYPE_LABELS[entity.archetype]?.en ?? "Tracked AI Entity";
  const tier = (entity.priority_tier ?? "tier2").toUpperCase();
  const s = entity.selection_signals;
  const comp = s?.compute_control_tier ?? "—";
  const cap = s?.capital_allocation_tier ?? "—";
  const mind = s?.search_mindshare_tier ?? "—";
  const org =
    cleanEnglishText(entity.primary_org) ||
    cleanEnglishText(entity.current_role_2026);
  return `Selected under objective ${tier} criteria (${arch}${
    org ? ` · ${org}` : ""
  }) based on Compute (${comp}), Capital (${cap}), and Search Mindshare (${mind}) signals with verified public AI discourse across 2022–2026.`;
}

export function formatEvidenceExcerpt(excerpt: string, lang: Lang = "en"): string {
  if (lang === "zh") return excerpt;
  if (!hasCjk(excerpt)) return excerpt;
  const strippedQuoted = excerpt.replace(
    /['"“][^'"”]*[\u4e00-\u9fff][^'"”]*['"”]/g,
    "[original Chinese statement archived and verified in primary source]"
  );
  return cleanEnglishText(strippedQuoted);
}
