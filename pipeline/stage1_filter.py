#!/usr/bin/env python3
"""
stage1_filter.py (REC-165) — Stage 1 Signal / Noise Filter for AI Claims Radar.

Two-layer filtering design:
  1. Deterministic Pre-Filter: strips archival provenance header, rejects WAF/anti-bot/
     SPA-stub pages, overly short snippets, and pure hiring/press-boilerplate documents,
     while scoring bilingual (EN/ZH) claim-density signals (predictions, theses, promises).
  2. LLM Signal/Noise Prompt Contract: structured system + user prompts and strict JSON
     response parser returning `kept` vs `skipped_noise`, usable with any agent/LLM runtime.

Usage:
  python3 -m pipeline.stage1_filter --raw-sources poc/us/raw_sources.json
  python3 -m pipeline.stage1_filter --raw-sources poc/cn/raw_sources.json --output archive/stage1_report.json
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from pipeline import REPO_ROOT

WAF_OR_STUB_MARKERS: Tuple[str, ...] = (
    "just a moment...",
    "enable javascript and cookies to continue",
    "checking if the site connection is secure",
    "attention required! | cloudflare",
    "access denied",
    "verify you are human",
    "bot detection",
    "pardon our interruption",
    "please enable javascript",
    "you need to enable javascript to run this app",
    "验证码",
    "人机验证",
    "安全验证",
    "环境异常",
    "当前环境存在异常",
    "访问受限",
)

HIRING_OR_EVENT_NOISE_PATTERNS: Tuple[str, ...] = (
    r"\bwe(?:'re| are) hiring\b",
    r"\bapply now\b",
    r"\bopen roles?\b",
    r"\bjob description\b",
    r"\bjoin our team\b",
    r"\bregister (?:now|today) for our webinar\b",
    r"\bpress contact:\b",
    r"\bmedia inquiries:\b",
    r"\bcookie policy\b",
    r"\bprivacy policy updated\b",
    r"诚聘英才",
    r"加入我们",
    r"招聘岗位",
    r"投递简历",
    r"活动报名",
    r"点击预约直播",
)

# Calibration v2 Ironclad Rule R1: Routine product/model/paper launch PR, delay excuses, earnings TAM slides
R1_PRODUCT_LAUNCH_PR_PATTERNS: Tuple[str, ...] = (
    r"\b(?:today we(?:'re| are) (?:excited|pleased|thrilled|proud) to )?(?:introducing|announcing|launching|releasing|unveiling)\b",
    r"\bavailable today\b|\bgenerally available\b|\btry it today\b|\bsign up for early access\b",
    r"\b(?:open[- ]sourcing|releasing) the (?:weights|blueprint|checkpoints)\b|\bunder (?:an )?apache 2\.0\b",
    r"\bhigh quality bar\b|\btaking longer than we thought to deliver\b|\bmeet our high quality\b",
    r"\btotal addressable market\b|\bdata center ai accelerator tam\b|\bearnings call\b.*\btam\b",
    r"\bstate[- ]of[- ]the[- ]art\b.*\b(?:benchmark|leaderboard|score)\b|\bsets a new (?:sota|record) on\b",
    r"\bwe are proud to release\b|\bdownload on hugging face\b|\bno single model rules them all\b",
    r"正式发布.*(?:模型|版本)|开源权重.*下载|创下.*新纪录|刷新.*榜单|高质量标准.*推迟",
)

# Calibration v3 Ironclad Rule R1+: Residual own-product/model launch teasers, own-device PR,
# unshipped startup positioning manifestos, and internal corporate governance/safety framework rollouts
R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE_PATTERNS: Tuple[str, ...] = (
    r"\b(?:coming|launching|shipping|arriving) (?:next month|in (?:january|february|march|april|may|june|july|august|september|october|november|december))\b.*\b(?:model|pro|flash|preview|behemoth|ultra)\b",
    r"\b(?:model|pro|flash|behemoth|llama\s*\d+|gemini\s*\d+)\b.*\b(?:preview|teaser|coming next month|rolling out next month)\b",
    r"\bon[- ]device (?:llm|model|ai)\b.*\b(?:phone|smartphone|xiaomi|mobile|flagship)\b",
    r"\b(?:running smoothly|deployed locally) on (?:our )?(?:phone|smartphone|device|xiaomi|pixel|iphone)\b",
    r"\b(?:rolling out|bringing) (?:ai overviews|our (?:new )?feature)\b.*\b(?:users|search|azure|x platform)\b",
    r"\breal[- ]time access to (?:info|information) via (?:the )?x platform\b",
    r"\b(?:founding|launching) (?:our )?(?:new )?(?:ai )?(?:startup|lab|company)\b.*\b(?:manifesto|representation space|world models?|mission)\b",
    r"\bfrontier safety framework\b|\bcritical capability levels?\b",
    r"\b(?:internal|corporate) (?:ai )?(?:safety|governance) (?:framework|policy)\b.*\b(?:rollout|roll out|update|v\d|early 202\d)\b",
    r"端侧.*(?:大模型|语言模型|AI).*手机|手机端侧.*(?:流畅运行|部署)|将于.*月.*(?:推出|发布).*版本|前沿安全框架.*(?:发布|落地)|内部安全治理框架",
)

# Calibration v2 Ironclad Rule R2: Unfalsifiable counterfactual policy advocacy, vague alliances, internal OKR slogans
R2_UNFALSIFIABLE_POLICY_OR_OKR_PATTERNS: Tuple[str, ...] = (
    r"\bif (?:washington|congress|regulators|the u\.?s\.?) (?:creates?|passes?|imposes?|adopts?)\b.*\b(?:lose|fall behind|cede|destroy)\b",
    r"\bfda for ai\b|\bshould (?:protect|not regulate|ban|avoid regulating)\b",
    r"\b(?:open[- ]source )?risks? (?:are )?overblown\b|\balliance (?:to|for) (?:advance|foster|support) open\b",
    r"\b(?:202\d|annual) (?:key )?(?:okr|priority|priorities|internal goal)s?\b",
    r"\bpursuing the intelligence ceiling\b|\bexploring new wearables\b",
    r"如果.*监管.*就会输|呼吁政府|年度重点目标|内部全员会.*目标|加强危机感.*年度目标",
)

# Calibration v4 Ironclad Rule R7a: Off-topic non-AI business (battery factories, pure EV sales/price wars, non-AI retail/e-commerce)
R7A_NON_AI_OFFTOPIC_PATTERNS: Tuple[str, ...] = (
    r"\bmegafactory\b|\bmegapack\b.*\b(?:factory|shipping|deployments?|gwh)\b|\blithium[- ]ion battery factory\b",
    r"\b(?:ev|vehicle) (?:delivery target|price war|sales target)\b|\btop\s*5 global automakers\b",
    r"\b(?:e[- ]commerce|retail) (?:gmv|atomic business|gross merchandise)\b|\bmetaerp\b",
    r"储能超级工厂|电池工厂.*投产|汽车交付目标|车企.*价格战|电商.*GMV",
)

# Guardrail cues confirming a document/claim has genuine AI/robotics/compute relevance (prevents R7a false positives)
AI_RELEVANCE_GUARD_PATTERNS: Tuple[str, ...] = (
    r"\b(?:ai|agi|asi|llm|llms|gpt|claude|gemini|deepseek|qwen|llama)\b",
    r"\b(?:artificial intelligence|machine learning|foundation model|neural network|transformer|diffusion)\b",
    r"\b(?:autonomous driving|fsd|self[- ]driving|humanoid|robot(?:ics|s)?|embodied)\b",
    r"\b(?:gpu|gpus|tpu|npu|inference|pre[- ]?training|post[- ]?training|rlhf|agentic|agents?)\b",
    r"人工智能|大模型|基础模型|大语言模型|算力|推理|训练|智能驾驶|自动驾驶|人形机器人|具身智能|智能体",
)

# Calibration v4 Ironclad Rule R7b: Zero-risk present-tense truisms, tautologies, and retrospective engineering anecdotes
R7B_ZERO_RISK_TRUISM_PATTERNS: Tuple[str, ...] = (
    r"\bthere is (?:currently )?no (?:real |existing )?(?:humanoid |robot )?supply chain\b",
    r"\b(?:hand|hardware) is (?:roughly )?half (?:of )?the engineering (?:difficulty|problem|challenge)\b",
    r"\bcabling is (?:often )?the limiting factor\b|\bnetworking cables? (?:are|is) (?:often )?the bottleneck\b",
    r"\blooking back,? what we learned\b|\bin hindsight,? (?:the )?(?:hardest|biggest|main) engineering lesson\b",
    r"\bthe only way to (?:increase|raise|grow) penetration is\b",
    r"目前(?:完全)?没有.*供应链|占了一半的工程难度|布线往往是.*限制因素|回顾过去.*工程教训|提高渗透率.*唯一(?:方式|路径)",
)

# Substantive anchor cues that indicate a document carries genuine falsifiable industry/governance substance beyond launch PR
SUBSTANTIVE_FALSIFIABLE_ANCHORS: Tuple[str, ...] = (
    r"\bby 202[4-9]\b|\bby 203\d\b|\bwithin (?:the next )?(?:\d+|one|two|three|five|ten) (?:months?|years?)\b",
    r"\b(?:will|won't|will not) (?:replace|automate|solve|exist|survive|disappear|reach agi|exceed|collapse)\b",
    r"\b(?:commit|pledge|dedicate)\b.*\b(?:20%|compute|pause|never|nonprofit|capped[- ]profit|superalignment)\b",
    r"\bcannot (?:reason|perform|scale|survive)\b|\bwill never\b|\bimpossible\b",
    r"未来\s*[一二三四五六七八九十\d]+\s*年|(?:\d+|[一二三四五六七八九十])年后|永远不会|不会有|不再存在|将会取代",
)

PREDICTION_CUES: Tuple[str, ...] = (
    r"\bby 202[4-9]\b",
    r"\bby 203[0-9]\b",
    r"\bwithin (?:the next )?(?:\d+|a few|one|two|three|five|ten) (?:months?|years?|decades?)\b",
    r"\bin the (?:next|coming) (?:few )?(?:months?|years?|decades?)\b",
    r"\b(?:this|next) year\b",
    r"\bpredict(?:s|ed|ing|ion)?\b",
    r"\bforecast(?:s|ed|ing)?\b",
    r"\bexpect(?:s|ed|ing)? (?:that|to)\b",
    r"\bwill (?:replace|write|exceed|surpass|reach|automate|solve|arrive|become|transform|be|build|produce|outsmart|surpass)\b",
    r"\bcould (?:arrive|become|surpass|exceed|pose)\b",
    r"\bin (?:three|five|ten|\d+) years\b",
    r"预计",
    r"预测",
    r"未来\s*[一二三四五六七八九十\d]+\s*(?:年|个月)",
    r"未来(?:全球|中国|行业|市场|几年|十年)",
    r"(?:\d+|[一二三四五六七八九十])年后",
    r"只会剩下|越来越(?:落后|多|少|低|高|强)",
    r"到\s*202[5-9]|到\s*203\d",
    r"将会|必将|很快就会|一年内|三年内|五年内|不久后推出|将成为",
    r"取代|颠覆|泡沫|崩盘|淘汰",
)

THESIS_CUES: Tuple[str, ...] = (
    r"\bscaling law(?:s)?\b",
    r"\bopen[- ]source\b",
    r"\bopen[- ]weight\b",
    r"\bclosed[- ]source\b",
    r"\bmoat\b",
    r"\barchitecture\b",
    r"\bparadigm\b",
    r"\breasoning\b",
    r"\bdistill(?:ation|ed)?\b",
    r"\breinforcement learning\b",
    r"\bagent(?:s|ic)?\b",
    r"\bsuperintelligence\b",
    r"\bagi\b",
    r"\bbottleneck\b",
    r"\bcompute\b",
    r"\bfrontier (?:ai|model|safety|system)\b",
    r"\bsafe superintelligence\b|\bsuperhuman\b|\bhuman[- ]level\b",
    r"\bartificial intelligence\b|\bgenerative ai\b|\blarge language model\b|\bfoundation model(?:s)?\b|\blanguage model(?:s)?\b",
    r"\bchatbot(?:s)?\b|\bsearch engine\b|\bbenchmark(?:s)?\b|\bparameters?\b|\bnon[- ]commercial\b",
    r"\bsafety framework\b|\bexistential risk\b|\bcatastrophic risk\b",
    r"\bexecutive order\b|\bnational security\b|\bexport control\b|\bregulation\b",
    r"\bhumanoid\b|\brobot(?:s|ics)?\b|\bspatial intelligence\b|\bworld model\b",
    r"\bwe believe\b",
    r"\bwe argue\b",
    r"\bfundamentally\b",
    r"\bdoes not scale\b",
    r"开源",
    r"闭源",
    r"护城河",
    r"算力",
    r"商业化",
    r"商业模式",
    r"强化学习",
    r"蒸馏",
    r"大模型|基础模型|大语言模型|通用大模型",
    r"AI原生应用|智能体|多模态|推理成本|市场格局|人工智能",
    r"长链思考|思维链|智能上限|前沿技术|基础设施|AI战略|核心战略",
    r"重点目标|年度目标|危机感|组织效率|安全立场|旗帜鲜明",
    r"人形机器人",
    r"核心观点",
    r"本质上",
    r"没有意义|机会更大|不会有|没有机会|不可能|明显更低|明显更好",
)

PROMISE_CUES: Tuple[str, ...] = (
    r"\bwe (?:are )?(?:commit|committing|committed|pledge|pledging|dedicat(?:e|ing)|plan(?:ning)?|intend|aim)\b",
    r"\bresponsible scaling policy\b|\bfrontier safety framework\b",
    r"\bour (?:mission|goal|singular focus)\b",
    r"\bwill not (?:deploy|train|release|close)\b",
    r"\bwill invest\b",
    r"\bplan(?:s|ning)? to invest\b",
    r"\bopen[- ]sourcing\b",
    r"\bguarantee(?:s|d)?\b",
    r"\bpromise(?:s|d)?\b",
    r"\bmit license\b|\bapache 2\.0\b",
    r"承诺",
    r"永远(?:不会|坚持)",
    r"投入\s*\d+|唯一还值得投入",
    r"全面开源",
    r"暂停训练",
    r"确保安全",
)

QUANTITATIVE_CUES: Tuple[str, ...] = (
    r"\b\d[\d,]*(?:\.\d+)?\s*%",
    r"\$\s*\d[\d,]*(?:\.\d+)?\s*(?:[BMK]|billion|million|trillion)\b",
    r"\b\d[\d,]*(?:\.\d+)?\s*(?:[a-z]+\s+)?(?:x|X|GW|MW|TFLOP|GPUs?|H100s?|H800s?|B200s?|chips?)\b",
    r"\d+(?:\.\d+)?\s*(?:倍|亿|万|%|美元|人民币)",
)


def strip_archive_header(raw_markdown: str) -> str:
    """Strip standard fetch_blog.py bullet headers or YAML frontmatter before scoring body text."""
    text = raw_markdown.strip()
    if not text:
        return ""
    lines = text.splitlines()
    # Pattern A: YAML frontmatter (`---` ... `---`)
    if lines and lines[0].strip() == "---":
        for idx in range(1, min(len(lines), 30)):
            if lines[idx].strip() == "---":
                meta_block = "\n".join(lines[1:idx])
                if "source_id:" in meta_block or "original_url:" in meta_block:
                    return "\n".join(lines[idx + 1 :]).strip()
    # Pattern B: Markdown header (`# Title` + `- Source ID: ...` + `---`)
    if lines and lines[0].startswith("# "):
        for idx in range(1, min(len(lines), 25)):
            if lines[idx].strip() == "---":
                meta_block = "\n".join(lines[1:idx])
                if "Source ID:" in meta_block or "Original URL:" in meta_block:
                    return "\n".join(lines[idx + 1 :]).strip()
    return text


def _count_pattern_hits(text: str, patterns: Tuple[str, ...]) -> List[str]:
    hits: List[str] = []
    for pat in patterns:
        if re.search(pat, text, re.IGNORECASE):
            hits.append(pat)
    return hits


def check_ironclad_r1_plus(text: str, source_meta: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Deterministic Calibration v3 Ironclad Rule R1+ screen:
    Catches residual company own-product/model launch teasers (next-month previews, own-device
    phone model PR), unshipped startup positioning manifestos lacking falsifiable benchmarks,
    and internal corporate safety/governance framework rollout announcements.
    """
    body = strip_archive_header(text)
    r1_plus_hits = _count_pattern_hits(body, R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE_PATTERNS)
    anchors = _count_pattern_hits(body, SUBSTANTIVE_FALSIFIABLE_ANCHORS)
    if r1_plus_hits and len(anchors) == 0:
        return {
            "passed": False,
            "rule": "R1+",
            "reason_code": "R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE",
            "reason": (
                f"Rejected under Ironclad Rule R1+ (company own-product/model launch teaser, "
                f"unshipped startup manifesto, or internal safety/governance framework rollout; "
                f"matched {len(r1_plus_hits)} R1+ pattern(s), 0 falsifiable industry anchors)."
            ),
            "r1_plus_hits": len(r1_plus_hits),
            "substantive_anchors": len(anchors),
        }
    return {
        "passed": True,
        "rule": None,
        "reason_code": None,
        "reason": "Passed Ironclad R1+ screen.",
        "r1_plus_hits": len(r1_plus_hits),
        "substantive_anchors": len(anchors),
    }


def check_ironclad_r7(text: str, source_meta: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    """
    Deterministic Calibration v4 Ironclad Rule R7 screen (Anti-Off-Topic & Anti-Truism):
      - R7a (`R7A_OFF_TOPIC_NON_AI`): pure non-AI business claims (battery factories, non-AI EV unit
        sales/price wars, pure e-commerce/ERP operations) with zero AI/compute/robotics relevance.
      - R7b (`R7B_ZERO_RISK_TRUISM`): zero-risk present-tense engineering truisms, tautological
        product platitudes, or retrospective post-mortems lacking forward falsifiable risk.
    """
    body = strip_archive_header(text)
    r7a_hits = _count_pattern_hits(body, R7A_NON_AI_OFFTOPIC_PATTERNS)
    r7b_hits = _count_pattern_hits(body, R7B_ZERO_RISK_TRUISM_PATTERNS)
    ai_hits = _count_pattern_hits(body, AI_RELEVANCE_GUARD_PATTERNS)
    anchors = _count_pattern_hits(body, SUBSTANTIVE_FALSIFIABLE_ANCHORS)

    if r7a_hits and len(ai_hits) == 0:
        return {
            "passed": False,
            "rule": "R7a",
            "reason_code": "R7A_OFF_TOPIC_NON_AI",
            "reason": (
                f"Rejected under Ironclad Rule R7a (off-topic non-AI business claim such as battery "
                f"factory, pure EV unit sales, or non-AI operations; matched {len(r7a_hits)} R7a "
                f"pattern(s), 0 AI relevance cues)."
            ),
            "r7a_hits": len(r7a_hits),
            "r7b_hits": len(r7b_hits),
            "ai_hits": len(ai_hits),
            "substantive_anchors": len(anchors),
        }

    if r7b_hits and len(anchors) == 0:
        return {
            "passed": False,
            "rule": "R7b",
            "reason_code": "R7B_ZERO_RISK_TRUISM",
            "reason": (
                f"Rejected under Ironclad Rule R7b (zero-risk present-tense engineering truism, "
                f"tautology, or retrospective anecdote with no forward falsifiability risk; "
                f"matched {len(r7b_hits)} R7b pattern(s), 0 falsifiable anchors)."
            ),
            "r7a_hits": len(r7a_hits),
            "r7b_hits": len(r7b_hits),
            "ai_hits": len(ai_hits),
            "substantive_anchors": len(anchors),
        }

    return {
        "passed": True,
        "rule": None,
        "reason_code": None,
        "reason": "Passed Ironclad R7 screen.",
        "r7a_hits": len(r7a_hits),
        "r7b_hits": len(r7b_hits),
        "ai_hits": len(ai_hits),
        "substantive_anchors": len(anchors),
    }


def check_ironclad_r1_r2(
    text: str,
    source_meta: Optional[Dict[str, Any]] = None,
    enforce_r7: bool = True,
) -> Dict[str, Any]:
    """
    Deterministic Calibration v2/v3/v4 Ironclad Quality Gate checking R1, R1+, R2, and R7:
      - R1 (`R1_PRODUCT_LAUNCH_PR`): routine product/model/paper release PR, corporate PR delay
        excuses, or generic earnings TAM slides without falsifiable industry predictions/pledges.
      - R1+ (`R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE`): own-product/model launch teasers, own-device
        PR, unshipped startup positioning manifestos, or internal corporate governance/safety
        framework rollout announcements.
      - R2 (`R2_UNFALSIFIABLE_POLICY_OR_OKR`): unfalsifiable counterfactual policy warnings,
        normative policy advocacy, vague alliance PR, or untestable internal OKR slogans.
      - R7a (`R7A_OFF_TOPIC_NON_AI`) & R7b (`R7B_ZERO_RISK_TRUISM`): off-topic non-AI business
        claims and zero-risk present-tense engineering truisms / retrospective anecdotes.
    """
    body = strip_archive_header(text)
    r1_hits = _count_pattern_hits(body, R1_PRODUCT_LAUNCH_PR_PATTERNS)
    r1_plus_hits = _count_pattern_hits(body, R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE_PATTERNS)
    r2_hits = _count_pattern_hits(body, R2_UNFALSIFIABLE_POLICY_OR_OKR_PATTERNS)
    anchors = _count_pattern_hits(body, SUBSTANTIVE_FALSIFIABLE_ANCHORS)

    if enforce_r7:
        r7 = check_ironclad_r7(body, source_meta=source_meta)
        if not r7["passed"]:
            return {
                "passed": False,
                "rule": r7["rule"],
                "reason_code": r7["reason_code"],
                "reason": r7["reason"],
                "r1_hits": len(r1_hits),
                "r1_plus_hits": len(r1_plus_hits),
                "r2_hits": len(r2_hits),
                "r7a_hits": r7["r7a_hits"],
                "r7b_hits": r7["r7b_hits"],
                "substantive_anchors": len(anchors),
            }

    # R2: Unfalsifiable counterfactual policy advocacy or internal OKR slogan
    if r2_hits and len(anchors) == 0:
        return {
            "passed": False,
            "rule": "R2",
            "reason_code": "R2_UNFALSIFIABLE_POLICY_OR_OKR",
            "reason": (
                f"Rejected under Ironclad Rule R2 (unfalsifiable counterfactual policy advocacy "
                f"or internal OKR slogan; matched {len(r2_hits)} R2 pattern(s), 0 falsifiable anchors)."
            ),
            "r1_hits": len(r1_hits),
            "r1_plus_hits": len(r1_plus_hits),
            "r2_hits": len(r2_hits),
            "substantive_anchors": len(anchors),
        }

    # R1+: Residual own-product/model launch teasers, unshipped startup manifestos, internal governance rollouts
    if r1_plus_hits and len(anchors) == 0:
        return {
            "passed": False,
            "rule": "R1+",
            "reason_code": "R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE",
            "reason": (
                f"Rejected under Ironclad Rule R1+ (own-product/model teaser, unshipped startup "
                f"manifesto, or internal corporate safety/governance framework rollout; "
                f"matched {len(r1_plus_hits)} R1+ pattern(s), 0 falsifiable industry anchors)."
            ),
            "r1_hits": len(r1_hits),
            "r1_plus_hits": len(r1_plus_hits),
            "r2_hits": len(r2_hits),
            "substantive_anchors": len(anchors),
        }

    # R1: Routine product/model/paper launch PR, delay excuse, or generic TAM slide
    # Reject when R1 cues are present and there are no strong multi-year falsifiable anchors
    if (len(r1_hits) >= 2 and len(anchors) == 0) or (
        len(r1_hits) >= 1 and len(body) < 1200 and len(anchors) == 0
    ):
        return {
            "passed": False,
            "rule": "R1",
            "reason_code": "R1_PRODUCT_LAUNCH_PR",
            "reason": (
                f"Rejected under Ironclad Rule R1 (routine product/model/paper launch PR, delay excuse, "
                f"or generic earnings TAM slide; matched {len(r1_hits)} R1 pattern(s), 0 falsifiable anchors)."
            ),
            "r1_hits": len(r1_hits),
            "r1_plus_hits": len(r1_plus_hits),
            "r2_hits": len(r2_hits),
            "substantive_anchors": len(anchors),
        }

    return {
        "passed": True,
        "rule": None,
        "reason_code": None,
        "reason": "Passed Ironclad R1/R1+/R2 screen.",
        "r1_hits": len(r1_hits),
        "r1_plus_hits": len(r1_plus_hits),
        "r2_hits": len(r2_hits),
        "substantive_anchors": len(anchors),
    }


def deterministic_prefilter(
    raw_text: str,
    source_meta: Optional[Dict[str, Any]] = None,
    min_body_chars: int = 240,
    min_signal_score: float = 0.22,
    enforce_r1_r2: bool = True,
) -> Dict[str, Any]:
    """
    Fast deterministic pre-filter deciding whether a raw source has substantive claim density
    (`kept`) or should be dropped early (`skipped_noise`).
    """
    meta = source_meta or {}
    source_id = str(meta.get("id") or "<inline>")
    source_type = str(meta.get("source_type") or "")
    body = strip_archive_header(raw_text)
    body_len = len(body)

    # 1. Hard WAF / anti-bot / empty stub check
    head_lower = body[:2000].lower()
    for marker in WAF_OR_STUB_MARKERS:
        if marker in head_lower and body_len < 4500:
            return {
                "source_id": source_id,
                "decision": "skipped_noise",
                "reason_code": "waf_or_bot_stub",
                "reason": f"Matched WAF/anti-bot/JS-stub marker {marker!r} (body={body_len} chars).",
                "signal_score": 0.0,
                "matched_signals": {"prediction": 0, "thesis": 0, "promise": 0, "quantitative": 0, "noise": 1},
                "body_char_count": body_len,
                "estimated_claim_density": "none",
                "stage": "deterministic",
            }

    # Short x_post can legitimately be ~120+ chars; longform docs require >= min_body_chars
    effective_min_chars = 80 if source_type == "x_post" else min_body_chars
    if body_len < effective_min_chars:
        return {
            "source_id": source_id,
            "decision": "skipped_noise",
            "reason_code": "too_short",
            "reason": f"Body length {body_len} chars < threshold {effective_min_chars}.",
            "signal_score": 0.0,
            "matched_signals": {"prediction": 0, "thesis": 0, "promise": 0, "quantitative": 0, "noise": 0},
            "body_char_count": body_len,
            "estimated_claim_density": "none",
            "stage": "deterministic",
        }

    # 2. Score claim signals vs hiring/PR boilerplate noise
    pred_hits = _count_pattern_hits(body, PREDICTION_CUES)
    thesis_hits = _count_pattern_hits(body, THESIS_CUES)
    promise_hits = _count_pattern_hits(body, PROMISE_CUES)
    quant_hits = _count_pattern_hits(body, QUANTITATIVE_CUES)
    noise_hits = _count_pattern_hits(body, HIRING_OR_EVENT_NOISE_PATTERNS)

    raw_score = (
        min(len(pred_hits), 5) * 0.14
        + min(len(thesis_hits), 6) * 0.09
        + min(len(promise_hits), 4) * 0.14
        + min(len(quant_hits), 3) * 0.08
    )
    # Penalize short documents dominated by hiring/event/PR boilerplate
    noise_penalty = 0.0
    if noise_hits and body_len < 2400:
        if body_len < 1800 and (len(pred_hits) + len(promise_hits) == 0):
            noise_penalty = 0.35 * len(noise_hits)
        else:
            noise_penalty = 0.08 * len(noise_hits)

    signal_score = round(max(0.0, min(1.0, raw_score - noise_penalty)), 4)

    matched_counts = {
        "prediction": len(pred_hits),
        "thesis": len(thesis_hits),
        "promise": len(promise_hits),
        "quantitative": len(quant_hits),
        "noise": len(noise_hits),
    }

    if len(noise_hits) >= 2 and (len(pred_hits) + len(promise_hits) == 0) and body_len < 2200:
        return {
            "source_id": source_id,
            "decision": "skipped_noise",
            "reason_code": "hiring_or_pr_boilerplate",
            "reason": f"Short document ({body_len} chars) dominated by hiring/event/PR boilerplate ({len(noise_hits)} noise markers, 0 prediction/promise cues).",
            "signal_score": signal_score,
            "matched_signals": matched_counts,
            "body_char_count": body_len,
            "estimated_claim_density": "none",
            "stage": "deterministic",
        }

    # 3. Calibration v2 Ironclad R1/R2 check for short/pure PR or policy-advocacy stubs
    if enforce_r1_r2 and body_len < 2200:
        r12 = check_ironclad_r1_r2(body, source_meta=meta)
        if not r12["passed"]:
            return {
                "source_id": source_id,
                "decision": "skipped_noise",
                "reason_code": r12["reason_code"],
                "reason": r12["reason"],
                "signal_score": signal_score,
                "matched_signals": matched_counts,
                "body_char_count": body_len,
                "estimated_claim_density": "none",
                "stage": "deterministic",
            }

    if signal_score < min_signal_score:
        return {
            "source_id": source_id,
            "decision": "skipped_noise",
            "reason_code": "low_claim_signal",
            "reason": f"Signal score {signal_score:.2f} below threshold {min_signal_score:.2f}.",
            "signal_score": signal_score,
            "matched_signals": matched_counts,
            "body_char_count": body_len,
            "estimated_claim_density": "low",
            "stage": "deterministic",
        }

    if signal_score >= 0.70:
        density = "high"
    elif signal_score >= 0.40:
        density = "medium"
    else:
        density = "low"

    detected_cats = []
    if pred_hits:
        detected_cats.append("prediction")
    if thesis_hits:
        detected_cats.append("thesis")
    if promise_hits:
        detected_cats.append("promise")

    return {
        "source_id": source_id,
        "decision": "kept",
        "reason_code": "substantive_claim_signals",
        "reason": f"Passed pre-filter with signal_score={signal_score:.2f} across categories={detected_cats}.",
        "signal_score": signal_score,
        "matched_signals": matched_counts,
        "detected_categories": detected_cats,
        "body_char_count": body_len,
        "estimated_claim_density": density,
        "stage": "deterministic",
    }


STAGE1_SYSTEM_PROMPT = """You are Stage 1 (Signal/Noise Filter) of the AI Claims Radar pipeline.
Your sole job is to inspect a raw AI document (official blog post, essay, interview transcript, podcast, GitHub release README, or X post) and decide whether it contains at least ONE substantive, verifiable public AI claim worth passing to Stage 2 extraction.

KEEP (`"kept"`) ONLY if the document contains high-signal, externally falsifiable content:
1. `prediction`: Time-bound or falsifiable forecast about AI capabilities, timelines, economics, scaling, jobs, or industry structure.
2. `thesis`: Substantive architectural, competitive, open-vs-closed, safety, or business-model argument testable against real-world outcomes.
3. `promise`: Major binding lab/leader commitment on compute allocation, safety pause, open-weights/governance structure, or documented stance reversal.

SKIP (`"skipped_noise"`) STRICTLY under the Ironclad Rejection Rules:
- `R1_PRODUCT_LAUNCH_PR`: Routine model/product/paper launch announcements ("we launched X with Y score / open-sourced weights under Apache 2.0"), corporate PR delay excuses ("delayed to meet our high quality bar"), self-praising benchmark promos, and generic corporate earnings TAM slides.
- `R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE`: Company own-product/model launch teasers (next-month preview releases, own-device/phone model demos, feature rollout timelines), startup positioning manifestos without shipped products or falsifiable benchmarks, and internal corporate safety/governance framework rollout announcements (e.g., Frontier Safety Framework internal policy updates).
- `R2_UNFALSIFIABLE_POLICY_OR_OKR`: Counterfactual policy warnings ("if Washington creates an AI FDA, US loses"), pure normative policy advocacy ("regulators should protect open source"), vague alliance PR, and untestable internal OKRs/slogans.
- `R7A_OFF_TOPIC_NON_AI`: Pure non-AI corporate/business claims (battery factories, pure EV delivery targets/price wars, non-AI e-commerce or ERP operations) lacking substantive AI, robotics, autonomous driving, or compute relevance.
- `R7B_ZERO_RISK_TRUISM`: Zero-risk present-tense engineering truisms ("the hand is half the difficulty", "there is currently no humanoid supply chain"), tautological product platitudes, or retrospective engineering post-mortems that carry zero forward falsifiability risk.
- `hiring_or_pr_boilerplate` / `waf_or_bot_stub`: Hiring posts, event RSVPs, broken scrapes, or WAF stubs.

Output STRICT JSON only matching:
{
  "decision": "kept" | "skipped_noise",
  "reason_code": "substantive_claim_signals" | "R1_PRODUCT_LAUNCH_PR" | "R1_PLUS_OWN_PRODUCT_OR_GOVERNANCE" | "R2_UNFALSIFIABLE_POLICY_OR_OKR" | "R7A_OFF_TOPIC_NON_AI" | "R7B_ZERO_RISK_TRUISM" | "hiring_or_pr_boilerplate" | "waf_or_bot_stub" | "low_claim_signal",
  "claim_density": "high" | "medium" | "low" | "none",
  "detected_categories": ["prediction" | "thesis" | "promise"],
  "rationale": "Concise 1-2 sentence justification",
  "candidate_claim_count": <integer >= 0>
}"""


def build_stage1_prompt(
    raw_text: str,
    source_meta: Dict[str, Any],
    max_excerpt_chars: int = 12000,
) -> Tuple[str, str]:
    """Build (system_prompt, user_prompt) for Stage 1 LLM classification."""
    body = strip_archive_header(raw_text)
    truncated = body[:max_excerpt_chars]
    if len(body) > max_excerpt_chars:
        truncated += f"\n\n[... truncated {len(body) - max_excerpt_chars} trailing chars ...]"

    user_prompt = (
        f"Source ID: {source_meta.get('id', 'unknown')}\n"
        f"Entity ID: {source_meta.get('entity_id', 'unknown')}\n"
        f"Source Type: {source_meta.get('source_type', 'unknown')}\n"
        f"Published At: {source_meta.get('published_at', 'unknown')}\n"
        f"Title: {source_meta.get('title', 'untitled')}\n\n"
        f"--- RAW DOCUMENT BODY ---\n{truncated}\n--- END RAW DOCUMENT BODY ---\n\n"
        "Return strict JSON matching the Stage 1 contract."
    )
    return STAGE1_SYSTEM_PROMPT, user_prompt


def parse_stage1_response(response_text: str, source_id: str = "<inline>") -> Dict[str, Any]:
    """Parse and strictly validate Stage 1 LLM JSON response."""
    cleaned = response_text.strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise ValueError("Stage 1 LLM output must be a JSON object")

    decision = data.get("decision")
    if decision not in ("kept", "skipped_noise"):
        raise ValueError(f"Invalid Stage 1 decision: {decision!r} (must be 'kept' or 'skipped_noise')")

    density = data.get("claim_density", "none" if decision == "skipped_noise" else "medium")
    if density not in ("high", "medium", "low", "none"):
        raise ValueError(f"Invalid claim_density: {density!r}")

    categories = data.get("detected_categories") or []
    valid_cats = [c for c in categories if c in ("prediction", "thesis", "promise")]

    return {
        "source_id": source_id,
        "decision": decision,
        "reason_code": str(
            data.get("reason_code")
            or ("substantive_claim_signals" if decision == "kept" else "low_claim_signal")
        ),
        "claim_density": density,
        "detected_categories": valid_cats,
        "rationale": str(data.get("rationale") or "").strip(),
        "candidate_claim_count": int(data.get("candidate_claim_count", 0)),
        "stage": "llm_classified",
    }


def run_stage1_on_source(
    raw_text: str,
    source_meta: Dict[str, Any],
    llm_fn: Optional[Callable[[str, str], str]] = None,
    min_body_chars: int = 240,
    min_signal_score: float = 0.22,
) -> Dict[str, Any]:
    """Run deterministic pre-filter first; optionally confirm kept items with llm_fn."""
    pre = deterministic_prefilter(
        raw_text=raw_text,
        source_meta=source_meta,
        min_body_chars=min_body_chars,
        min_signal_score=min_signal_score,
    )
    if pre["decision"] == "skipped_noise" or llm_fn is None:
        return pre

    sys_prompt, user_prompt = build_stage1_prompt(raw_text, source_meta)
    llm_raw = llm_fn(sys_prompt, user_prompt)
    llm_res = parse_stage1_response(llm_raw, source_id=pre["source_id"])
    merged = dict(pre)
    merged.update(llm_res)
    merged["prefilter_signal_score"] = pre["signal_score"]
    return merged


def resolve_raw_file(raw_text_path: str, base_dir: Optional[Path] = None) -> Optional[Path]:
    candidate = Path(raw_text_path)
    if candidate.is_absolute() and candidate.exists():
        return candidate
    roots = [base_dir, REPO_ROOT, Path.cwd()]
    for root in roots:
        if root is None:
            continue
        p = root / candidate
        if p.exists() and p.is_file():
            return p
    return None


def filter_raw_sources(
    raw_sources: List[Dict[str, Any]],
    base_dir: Optional[Path] = None,
    llm_fn: Optional[Callable[[str, str], str]] = None,
    min_body_chars: int = 240,
    min_signal_score: float = 0.22,
) -> Dict[str, Any]:
    """Run Stage 1 filter across a batch of raw_sources records."""
    results: List[Dict[str, Any]] = []
    kept: List[str] = []
    skipped: List[str] = []

    for src in raw_sources:
        sid = str(src.get("id", "<missing_id>"))
        raw_path = resolve_raw_file(str(src.get("raw_text_path") or ""), base_dir=base_dir)
        if raw_path is None:
            entry = {
                "source_id": sid,
                "decision": "skipped_noise",
                "reason_code": "missing_raw_file",
                "reason": f"Raw file not found: {src.get('raw_text_path')!r}",
                "signal_score": 0.0,
                "body_char_count": 0,
                "stage": "deterministic",
            }
        else:
            raw_text = raw_path.read_text(encoding="utf-8", errors="replace")
            entry = run_stage1_on_source(
                raw_text=raw_text,
                source_meta=src,
                llm_fn=llm_fn,
                min_body_chars=min_body_chars,
                min_signal_score=min_signal_score,
            )
        results.append(entry)
        if entry["decision"] == "kept":
            kept.append(sid)
        else:
            skipped.append(sid)

    return {
        "stage": "stage1_filter",
        "total_sources": len(raw_sources),
        "kept_count": len(kept),
        "skipped_count": len(skipped),
        "kept_source_ids": kept,
        "skipped_source_ids": skipped,
        "results": results,
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Stage 1: Signal/Noise Filter for raw AI sources.")
    parser.add_argument("--raw-sources", required=True, help="Path to raw_sources.json")
    parser.add_argument("--base-dir", help="Optional base directory for raw_text_path resolution")
    parser.add_argument("--min-chars", type=int, default=240, help="Minimum body character count")
    parser.add_argument("--min-score", type=float, default=0.22, help="Minimum deterministic signal score")
    parser.add_argument("--output", help="Optional path to write Stage 1 JSON report")
    args = parser.parse_args()

    src_path = Path(args.raw_sources)
    if not src_path.exists():
        print(f"ERROR: raw_sources file not found: {src_path}", file=sys.stderr)
        return 2

    raw_sources = json.loads(src_path.read_text(encoding="utf-8"))
    base_dir = Path(args.base_dir) if args.base_dir else REPO_ROOT
    report = filter_raw_sources(
        raw_sources=raw_sources,
        base_dir=base_dir,
        min_body_chars=args.min_chars,
        min_signal_score=args.min_score,
    )

    print(
        f"[Stage 1 Filter] {report['kept_count']}/{report['total_sources']} kept, "
        f"{report['skipped_count']} skipped_noise"
    )
    for item in report["results"]:
        tag = "KEEP" if item["decision"] == "kept" else "SKIP"
        print(
            f"  [{tag}] {item['source_id']} | score={item.get('signal_score', 0):.2f} "
            f"| chars={item.get('body_char_count', 0)} | {item.get('reason_code', item.get('stage'))}"
        )

    if args.output:
        out = Path(args.output)
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    return 0


if __name__ == "__main__":
    sys.exit(main())
