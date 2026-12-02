# HuaweiPulse Agent — 完整架构与开发方案

> **项目名称**：HuaweiPulse Agent（华为云生态动态智能感知、变更分级与邮箱精准推送平台）
> **所属赛题**：第十一届华为 ICT 大赛中国创新赛 · 赛题一（基于华为云产品打造 AI 创新应用）
> **初赛截止**：2026-12-15 18:00（创新性 60% + 应用价值 40%）
> **核心理念**：不止于“爬虫+发邮件”，而是融合 **官方多源合规采集 + 语义变更 Diff + 华为云 MaaS 影响分级 + 按技术栈画像精准邮箱推送 + 可安装 Agent Skill + `auto-deploy` 一键上云** 的全链路 AI 创新应用。

---

## 一、为什么这样设计才能拿高分（痛点与创新点）

| 传统爬虫 / 邮件脚本的痛点（评委易质疑） | HuaweiPulse Agent 的差异化解法 |
| --- | --- |
| 1. **“官方控制台已有消息中心，为何还要做？”** | 官方消息中心面向运维全量泛推、缺少开发视角整合；本平台聚合**多类华为云公开动态源**（产品更新日志、安全/公告动态、Developer 博客、ICT 大赛公告），把“官方散落信息”收拢为统一知识流。 |
| 2. **“每次都抓全量网页、反复发垃圾邮件”** | 设计**双层指纹去重与语义 Diff**：先对规范化正文算 **SHA-256**，配合 **DCS Redis `huaweipulse:dedup:{sha256}` + DB 唯一约束**去重；若同 URL 内容发生变化，自动计算结构化**行级/段落级变更摘要（Snapshot Diff）**，只推送真正变化的部分。 |
| 3. **“只是转原文链接，看不出对我有什么影响”** | 接入**华为云 MaaS**（带本地规则兜底）做三件事：① **影响度分级**（`HIGH` 破坏性变更/下线/安全修复、`MEDIUM` 新特性/规格优化、`INFO` 常规资讯）；② 自动打上**技术栈标签**（`RDS` / `DCS` / `ECS` / `ModelArts` / `openGauss` / `CodeArts` / `ICT_CONTEST`）；③ 生成**2~3 条开发者行动建议**。 |
| 4. **“千人一面，无关通知没人看”** | **按技术栈画像精准投递**：用户订阅邮箱时勾选关注的技术栈与最低接收等级（例如“仅接收 `RDS` + `ModelArts` 的 `HIGH/MEDIUM` 变更”）；未配置真实 SMTP 时进入 **`DRY_RUN` 可视化模式**，HTML 简报直接落库并在 Web 页 `sandbox iframe` 中即时预览。 |
| 5. **“既是 Web 应用，又能当成 Skill 被智能体调用”** | 项目内置标准 Agent Skill `skills/huawei-pulse-watcher/`（可安装到华为云码道/任意 Agent），同时整个 Web 应用支持通过华为云官方 **`auto-deploy` Skill** 一键上云部署。 |

---

## 二、系统整体架构

```text
+-------------------------------------------------------------------------+
|                    客户端 & 智能体双形态入口                              |
|  [Web 控制台: React 18 + Vite]     [Agent Skill: huawei-pulse-watcher]  |
|  · 动态看板 & Snapshot Diff         · 自然语言触发采集/查询/发简报        |
|  · 邮箱订阅 & 沙箱 HTML 预览        · 通过 CLI 脚本直连后端 API           |
|  · AI 智能问答 (/api/v1/ask)                                            |
+------------------------------------+------------------------------------+
                                     | HTTP REST (Single Port :3000)
                                     v
+-------------------------------------------------------------------------+
|                 HuaweiPulse Server (Node.js 22 + TypeScript)            |
|  [routes/]  /health  /api/v1/capabilities  /sources  /items             |
|             /subscriptions  /deliveries  /ask                           |
|     |                                                                   |
|     v                                                                   |
|  [services/] CollectService · DigestService · DeliveryService · AskSvc  |
|     |                                                                   |
|     +---> [domain/] (零外部依赖)                                          |
|     |       · SHA-256 指纹 & Snapshot Diff 算法                           |
|     |       · 本地规则分类器 & 安全 HTML 邮件模板引擎（全量转义）          |
|     |       · Ports 接口定义                                              |
|     |                                                                   |
|     +---> [infra/] (外部适配器 + 优雅降级)                                 |
|             |-- 公开源抓取器 (fetch + RSS/HTML 解析 + 离线 Fixture 源)    |
|             |-- 华为云 MaaS 客户端 (MAAS 在线 / NONE 规则兜底)            |
|             |-- 华为云 DCS Redis 适配器 (ioredis / 内存降级)              |
|             |-- 邮箱推送器 (Nodemailer SMTP / DRY_RUN HTML 落盘)          |
|             |-- PostgreSQL 16 (RDS 兼容, huaweipulse 库)                  |
+-------------------------------------------------------------------------+
```

---

## 三、目标工程目录结构

```text
huawei-pulse/
├── AGENTS.md                           # 最高研发规范（已创建）
├── README.md                           # 项目总览与本地/云端复现指南（已创建）
├── .env.example                        # 环境变量模板（已创建）
├── .gitignore                          # 安全忽略规则（已创建）
├── Dockerfile                          # 阶段 P-04：单容器多阶段构建
├── docker-compose.yml                  # 阶段 P-04：本地 pg + redis + app 编排
├── package.json                        # Root workspace 脚本汇总
├── docs/
│   ├── architecture-and-dev-plan.md    # 本文档
│   ├── codearts-handoff-guide.md       # 阶段 P-01 ~ P-06 码道交付指令
│   ├── codearts-evidence.md            # 码道研发过程与缺陷收敛证据索引
│   ├── evaluation-baseline-offline.md  # P-02：NONE 模式离线基准评测报告
│   ├── evaluation-report.md            # P-05：华为云 MaaS 实测 A/B 对照报告
│   ├── huaweicloud-rds-redis-setup.md  # P-05：RDS/DCS 开通与联调记录（脱敏）
│   └── huaweicloud-deploy-evidence.md  # P-06：auto-deploy 部署与公网冒烟记录
├── scripts/
│   ├── presubmit.ps1                   # 全仓自动化门禁（Secrets + Lint/TSC + Tests + Build）
│   ├── presubmit.sh                    # Linux/ECS 兼容门禁脚本
│   └── test-api.ps1                    # 端到端 API 冒烟脚本
├── tests/
│   ├── datasets/pulse_eval_cases.json  # 离线/MaaS 评测集（影响分级、技术栈打标、XSS 防护）
│   └── evaluate_pulse.ps1              # 自动化量化评测脚本
├── skills/
│   └── huawei-pulse-watcher/           # 内置可安装 Skill（供码道/AI Agent 调用本系统）
│       ├── SKILL.md
│       └── scripts/pulse_cli.mjs
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   ├── db/migrations/
│   │   └── 001_init.sql                # 幂等初始化表结构
│   ├── fixtures/                       # 离线官方动态样本（保障无外网评审/单测可复现）
│   ├── src/
│   │   ├── domain/
│   │   ├── services/
│   │   ├── infra/
│   │   ├── routes/
│   │   └── index.ts
│   └── tests/
└── web/
    ├── package.json
    ├── vite.config.ts
    ├── src/
    └── tests/
```

---

## 四、核心数据模型设计（`001_init.sql` 蓝图）

1. **`pulse_source`（采集数据源配置）**
   - `id`, `code`（唯一编码）, `name`, `source_type`（`RSS` / `HTML` / `FIXTURE`）, `url`, `default_stacks`（`TEXT[]`）, `enabled`, `last_fetched_at`, `last_status`, `created_at`。
2. **`pulse_item`（华为云动态主表）**
   - `id`, `source_id`, `external_id`, `title`, `url`, `published_at`, `raw_excerpt`, `content_sha256`（唯一指纹索引，防止同内容重复入库）, `impact_level`（`HIGH` / `MEDIUM` / `INFO`）, `tech_stacks`（`TEXT[]`）, `ai_summary`, `action_advice`（`JSONB`）, `generation_mode`（`MAAS` / `LOCAL_RULE`）, `created_at`, `updated_at`。
3. **`pulse_snapshot_diff`（同源内容变更 Diff 记录）**
   - `id`, `item_id`, `source_url`, `prev_sha256`, `curr_sha256`, `diff_summary`, `added_lines`（`JSONB`）, `removed_lines`（`JSONB`）, `detected_at`。
4. **`pulse_subscription`（邮箱精准订阅）**
   - `id`, `subscriber_name`, `email`（唯一）, `tech_stacks`（`TEXT[]`）, `min_impact_level`（`HIGH` / `MEDIUM` / `INFO`）, `digest_frequency`（`IMMEDIATE` / `DAILY`）, `active`, `created_at`, `updated_at`。
5. **`pulse_delivery_log`（邮件推送与去重审计日志）**
   - `id`, `subscription_id`, `item_ids`（`JSONB`）, `dedup_key`（`UNIQUE`，防止同一周期同一订阅者收到重复邮件）, `delivery_mode`（`SMTP` / `DRY_RUN`）, `status`（`SENT` / `DRY_RUN` / `FAILED`）, `subject`, `html_preview`（脱敏且转义后的完整 HTML 简报）, `error_message`, `sent_at`。

---

## 五、核心 REST API 契约

- `GET /health`：返回服务、PostgreSQL、Redis（enabled/fallback）、MaaS（MAAS/NONE）、Mail（SMTP/DRY_RUN）状态（严禁返回密钥或连接串）。
- `GET /api/v1/capabilities`：供前端状态栏与 Skill 探测当前各引擎能力状态。
- `GET /api/v1/sources` / `POST /api/v1/sources` / `PATCH /api/v1/sources/:id`：管理公开动态源。
- `GET /api/v1/items`：支持按 `impactLevel`、`techStack`、`keyword`、`page`、`pageSize` 查询动态列表；`GET /api/v1/items/:id` 返回详情与 `snapshotDiffs`。
- `POST /api/v1/items/collect`：触发一轮采集（支持可选 `sourceCode`，内置 Redis/内存限流），返回新增数、去重跳过数、变更 Diff 数、AI 分析耗时。
- `GET /api/v1/subscriptions` / `POST /api/v1/subscriptions` / `PATCH /api/v1/subscriptions/:id`：管理用户邮箱与关注技术栈画像。
- `POST /api/v1/deliveries/dispatch`：按订阅者画像筛选未推送新动态，生成并投递 HTML 简报（`SMTP` 或 `DRY_RUN`）；`POST /api/v1/deliveries/test` 支持对指定订阅发送一封测试简报。
- `GET /api/v1/deliveries`：查看投递审计记录，点击某条即可直接预览其 `html_preview`。
- `POST /api/v1/ask`：基于近期采集到的华为云动态进行自然语言智能问答（如“最近 RDS 和 ModelArts 有什么重大变更？”），输出带引用出处的回答（`MAAS` / `LOCAL_RULE`）。

---

## 六、如何借助官方 `auto-deploy` Skill 一键上云

根据华为云官方案例 `https://gitcode.com/weixin_43883336/auto-deploy/blob/main/auto-deploy-case-study.md`：
1. 本项目采用 **Node.js 22 单进程单端口**（API + `web/dist` 静态托管合一），天然匹配 `auto-deploy` “单台 ECS 快速部署 Web 应用”的定位。
2. 拿到华为云代金券后：
   - 本机安装 Python 3.10+、Git Bash、Terraform 1.8.0+，设置环境变量 `$env:HW_ACCESS_KEY` / `$env:HW_SECRET_KEY`；
   - 在同一个 Region（如 `cn-north-4`）准备好华为云 RDS PostgreSQL 与 DCS Redis，写入服务器用 `.env.prod`（不入 Git）；
   - 在华为云码道安装 `auto-deploy` Skill 并指定 **`small` 规格（2C4G）** + `--env-file` 一键创建 ECS/EIP/安全组并启动应用，验证完公网访问和邮件推送后留存截图；演示结束可用 `auto-deploy` 一键销毁资源停止计费。

---

## 七、距离初赛截止（2026-12-15）的排期建议

| 日期 | 阶段任务 | 核心交付 | 云资源依赖 |
| --- | --- | --- | --- |
| **12-02 ~ 12-03** | **P-01**：骨架、DB 迁移、合规采集与 Diff 去重 | `001_init.sql`、公开源/Fixture 采集、Diff、门禁全绿 | 零费用（本地 PG） |
| **12-04 ~ 12-05** | **P-02**：DCS Redis 接入 + 华为云 MaaS 分级摘要 & `/ask` | `huaweipulse:` 缓存限流+降级、离线评测基线报告 | 零费用（NONE/内存降级） |
| **12-06 ~ 12-07** | **P-03**：精准邮箱订阅 + `SMTP`/`DRY_RUN` HTML 简报与定时调度 | 精准匹配、XSS 安全 HTML 邮件、投递日志与单测 | 零费用（可用个人邮箱测 SMTP） |
| **12-08 ~ 12-09** | **P-04**：React 看板 + 单端口托管 + 内置 Skill + 容器化 | 4 页看板（含沙箱邮件预览）、`skills/huawei-pulse-watcher/`、`Dockerfile` | 零费用 |
| **12-10 ~ 12-12** | **P-05 & P-06**（或先初赛提交后再上云）：云 RDS/Redis/MaaS + `auto-deploy` 上云 | 真实 MaaS 对照报告、公网 Demo 冒烟截图、源码与证据归档 | 待代金券到位后执行 |
| **12-13 ~ 12-14** | 初赛材料封板：模板 1 Word、8~12 页 PPT、2~3 分钟实操视频 | 12 月 15 日 18:00 前提交初赛作品 | — |
