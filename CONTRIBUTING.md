# Contributing to AI Claims Radar · 参与贡献指南

Thank you for helping make public AI predictions and commitments more accountable and empirically grounded!
感谢你参与建设 **AI Claims Radar（AI 预言雷达）**，让 AI 行业的公开预言、技术论断与承诺有据可查、可复核、可证伪！

---

## What You Can Contribute · 欢迎贡献的方向

1. **New Verbatim Claims · 提交新的原话预测/论断/承诺**: Dated 2022–2026 public statements from tracked US, China, or Global AI leaders & official labs.
2. **Counter-Evidence & Verdict Updates · 补充第三方证据或复核改判**: Independent benchmarks, SEC/HKEX filings, peer-reviewed papers, or real-world market outcomes that resolve a `pending` claim or challenge an existing verdict.
3. **New Tracked Entities · 建议新增追踪人物或实验室**: High-impact AI scientists, founders, executives, or frontier labs with clear public primary channels.
4. **Pipeline & Web Improvements · 管线与前端优化**: Improvements to Stage 1–4 filters, scorecard analytics, accessibility, or visualizations.

---

## Ironclad Quality Gates (`R1`–`R7`) · 七条不可妥协的质量铁律

Every submitted claim or verification update **MUST** pass all seven rules:

| Rule | English Requirement | 中文标准 |
| :--- | :--- | :--- |
| **R1 / R1+** | **No Launch PR or Own-Roadmap Announcements**: Reject routine model/product launch posts, delay excuses, earnings TAM slides, unshipped startup manifestos, and internal corporate governance policy rollouts. | **拒收常规发布公关与内部治理公告**：不收录常规发模型/发产品通稿、延期话术、财报 TAM 幻灯片、无实测的新公司愿景稿或内部安全制度发布。 |
| **R2** | **No Unfalsifiable Slogans or Internal OKRs**: Reject counterfactual policy advocacy ("if regulators do X, country loses") and internal motivational slogans. | **拒收不可证伪口号与内部动员**：不收录反事实政策呼吁或无法检验的内部 OKR / 动员讲话。 |
| **R3** | **Independent 3rd-Party Evidence Mandatory**: Never confirm a claim solely via the speaker's or company's own blog/announcement. Provide dated, live HTTP-200 independent benchmarks, filings, papers, or reputable reporting. | **必须提供独立第三方证据**：严禁仅凭发言人/自家博客自证 `confirmed`，必须附带可访问的独立第三方评测、财报、论文或权威媒体报道。 |
| **R4** | **Judge Contextual Intent**: Evaluate the core proposition in historical context rather than literal gotchas on obvious rhetorical flourish. | **评判真实语境意图**：聚焦核心命题与历史语境，不对明显修辞夸张搞文字狱式吹毛求疵。 |
| **R5** | **Adversarial Rigor (No Authority Worship / No Softball)**: Apply the same skeptical bar to every leader; call clearly broken promises `refuted (0.0)`. | **反权威崇拜与反放水**：对所有大佬一视同仁，跳票承诺直接判 `refuted (0.0)`，不手软也不盲从。 |
| **R6** | **Anti-0.5 Hedging (Core-Thesis First)**: Core thesis held → `confirmed (1.0)`; core thesis failed → `refuted (0.0)`. Reserve `partially_confirmed (0.5)` strictly for genuinely split dual-assertions (A true AND B false). Use `pending` for open future deadlines. | **反 0.5 骑墙（核心命题优先）**：核心命题成立判 `1.0`，核心失败判 `0.0`；仅真正对半分裂的双重命题才给 `0.5`；未到期请用 `pending`。 |
| **R7 (`R7a`/`R7b`)** | **On-Topic AI & Non-Truism**: Reject pure non-AI business operations (R7a) and zero-risk present-tense engineering truisms or retrospectives that were already trivially true when spoken (R7b). | **聚焦 AI 且拒绝零风险常识**：不收录纯非 AI 业务（R7a），不收录发言当下即已成立的零风险工程常识或事后复盘（R7b）。 |

---

## Two-Zone Storage Firewall & Fair-Use Rules · 双区存储防火墙与合理使用规范

To respect publisher copyrights and keep the public repository clean:

- **NEVER** commit full scraped third-party articles, full podcast transcripts, `raw_sources.json` local file paths, `.sqlite3` databases, `.env` secrets, or private `archive/` directories in a PR.
- **DO** include a concise Fair-Use verbatim `exact_quote` (`≤ 280` chars recommended, hard cap `≤ 1,500` chars) copied character-for-character from the primary source in its original language, paired with its canonical public URL (and Wayback Machine URL if available).
- Keep all English fields (`*_en`, `reasoning_premises`) strictly free of stray CJK characters, and provide natural Chinese translations in `*_zh` fields.

---

## Submitting a Pull Request · 提交 PR 流程

1. **Fork & Branch**: Fork `BENZEMA216/ai-claims-radar` and create a clean feature branch.
2. **Edit Structured Data / Code**:
   - Follow the exact Draft 2020-12 JSON Schemas in `schemas/*.schema.json`.
   - Use canonical `gap_taxonomy` codes defined in `pipeline/__init__.py`.
3. **Run Validation Locally**:
   ```bash
   python3 -m pip install jsonschema pytest
   python3 scripts/compute_insights.py
   python3 -m pytest -v tests/test_public_dataset.py
   ```
   If you modified `web/`, also verify:
   ```bash
   cd web && npm run build && npm run typecheck
   ```
4. **Open a Pull Request or Issue**: Include the primary source URL, publication date, verbatim quote, and independent third-party evidence URLs in your PR description.

Thank you for contributing!
