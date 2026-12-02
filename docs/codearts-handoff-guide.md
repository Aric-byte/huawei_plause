# HuaweiPulse Agent — 华为云码道（CodeArts）分阶段交付指南

> **使用约定**：
> 1. 在华为云码道桌面端中，**先将打开的工作区切换到 `d:\VScode Project\ICT\huawei-pulse`**（切勿打开 `cloudlab-copilot`）。
> 2. **每次只复制 1 个阶段（P-01 → P-06）指令发给码道**；码道完成后先在本地核验测试与门禁全绿、截图留证（含码道任务规划 + 关键 Diff + 门禁全绿终端），再人工确认执行 `git commit`。
> 3. `P-01` ~ `P-04` **零华为云付费资源依赖**，可立刻连续推进；`P-05`、`P-06` 待华为云代金券/云账号到位后再执行。

---

## 阶段 P-01：工程骨架、PostgreSQL 迁移、合规采集与语义 Diff（零云费用）

**可直接复制给码道的指令**：

```text
请先只读阅读项目根目录 AGENTS.md、.env.example 和 docs/architecture-and-dev-plan.md，不要跳过只读分析。
目标：从零搭建 HuaweiPulse Agent 阶段 P-01 的后端核心骨架、数据库迁移与门禁验证（严禁触碰 ../cloudlab-copilot 目录，严禁编写任何明文密码或密钥）：
1. 初始化工程结构与脚本：
   - 创建 root package.json、server/（Node.js 22 + TypeScript 5 + Express 4 + pg + fast-xml-parser + cheerio + vitest + supertest）与 web/ 占位工程；
   - 严格按 AGENTS.md 在 server/src/ 下划分 routes/ -> services/ -> domain/ <- infra/ 四层，domain/ 严禁依赖任何 I/O 库。
   - 编写 scripts/presubmit.ps1（必须包含：Secrets Guard 扫描、server Typecheck & Lint、server Vitest 单元测试；先兼容 web 尚未开发或基础校验）及 scripts/presubmit.sh。
2. 数据库与幂等迁移：
   - 编写 server/db/migrations/001_init.sql（全部使用 IF NOT EXISTS 幂等语法），创建 pulse_source、pulse_item（content_sha256 唯一索引）、pulse_snapshot_diff、pulse_subscription、pulse_delivery_log 五张表，并内置 3 个合规公开默认源（华为云产品动态公告、华为云开发者博客/RSS、线下/测试内置 Fixture 源）。
   - 实现启动自动执行 SQL 迁移的轻量 Runner（记录 schema_migrations）。
3. 合规采集、指纹去重与语义 Diff：
   - domain/ 实现正文规范化、SHA-256 指纹生成与行级/段落级 Snapshot Diff 计算（pure functions）；
   - infra/ 实现官方公开源抓取器（支持超时控制与失败容错）+ 读取 server/fixtures/ 离线样本的 Fixture 抓取器（保障无外网也可运行演示与测试）；
   - 实现 POST /api/v1/items/collect、GET /api/v1/items、GET /api/v1/items/:id、GET /api/v1/sources、GET /health。
4. 单元测试与门禁：
   - 编写 Vitest 测试覆盖：SHA-256 去重幂等、同 URL 正文变更生成 Snapshot Diff、domain/ 纯洁性（无外部 I/O 依赖静态检查）、HTTP API 路由校验；
   - 安装依赖并真实执行 scripts/presubmit.ps1，原样输出门禁与测试结果后暂停，不要执行 git commit。
```

**P-01 验收与留证清单**：
- [ ] `server/` 四层结构清晰，`domain/` 无任何 `express`/`pg` 等外部库引用
- [ ] `scripts/presubmit.ps1` 全绿（含 Secrets Guard、Typecheck、Vitest 全过）
- [ ] 截图留存：码道任务规划 + `001_init.sql` / Diff 单测通过终端图

---

## 阶段 P-02：华为云 DCS Redis 接入 + 华为云 MaaS 分级摘要与离线评测（零云费用）

**可直接复制给码道的指令**：

```text
请先阅读 AGENTS.md 与阶段 P-01 代码，现在执行阶段 P-02（兼容华为云 DCS Redis 7 与华为云 MaaS，保持零云成本本地可降级）：
1. 接入华为云 DCS Redis 7（infra/redis + domain/ports）：
   - 引入 ioredis；通过 REDIS_ENABLED、REDIS_HOST、REDIS_PORT、REDIS_PASSWORD 配置；
   - 实现两个真实业务场景：
     a) 采集防抖限流器与分布式锁（Key 前缀 huaweipulse:collect:ratelimit / lock，TTL 控制，锁释放使用 Lua 原子脚本）；
     b) 热点动态列表与正文去重缓存（Key 前缀 huaweipulse:items: / huaweipulse:dedup:，TTL 300s；新采集入库时采用 SCAN 分批失效缓存，严禁使用 KEYS *）。
   - 强制降级：REDIS_ENABLED=false 或 Redis 超时异常时自动回落有界内存窗口（上限 5000 条并清理过期键），接口不得返回 500。
2. 接入华为云 MaaS（infra/maas + 本地确定性规则兜底）：
   - 通过 MAAS_PROVIDER_TYPE（MAAS / NONE）、MAAS_ENDPOINT_URL、MAAS_API_KEY、MAAS_MODEL 配置；
   - 实现动态分析能力：输出 impactLevel（HIGH / MEDIUM / INFO）、techStacks（如 RDS/DCS/ECS/ModelArts/openGauss/CodeArts/ICT_CONTEST）、aiSummary 与 2~3 条开发者行动建议；
   - 实现 POST /api/v1/ask：基于近期采集动态回答用户提问并附引用条目；
   - 当 MAAS_PROVIDER_TYPE=NONE 或 MaaS 请求失败时，平滑降级本地规则引擎并标注 generationMode=LOCAL_RULE。
3. 评测集与离线评测基线：
   - 创建冻结评测集 tests/datasets/pulse_eval_cases.json（覆盖 HIGH/MEDIUM/INFO 分级、技术栈识别、恶意脚本/XSS 文本清洗验证至少 10 条用例）；
   - 创建 tests/evaluate_pulse.ps1，在 MAAS_PROVIDER_TYPE=NONE 下真实跑一轮评测并输出 docs/evaluation-baseline-offline.md（明确标注 OFFLINE_RULE / LOCAL_RULE，严禁虚构 MaaS 数据）。
4. 补充单元测试（Redis 命中/限流/Lua/异常降级、MaaS 解析与本地规则兜底、/ask 接口），运行 scripts/presubmit.ps1 并原样贴出终端输出后暂停，不执行 git commit。
```

**P-02 验收与留证清单**：
- [ ] `huaweipulse:` 前缀、Lua 解锁、`SCAN` 失效、有界降级全部有单测验证
- [ ] 产出真实执行后的 `docs/evaluation-baseline-offline.md`
- [ ] 截图留存：码道 Redis/MaaS 适配器 Diff + 离线评测与门禁终端输出

---

## 阶段 P-03：精准邮箱订阅、XSS 安全 HTML 简报与定时推送闭环（零云费用）

**可直接复制给码道的指令**：

```text
请先阅读 AGENTS.md 与当前 server/ 代码，现在执行阶段 P-03（精准邮箱推送引擎与安全防线）：
1. 订阅管理与画像匹配：
   - 完善 GET /api/v1/subscriptions、POST /api/v1/subscriptions、PATCH /api/v1/subscriptions/:id（支持邮箱格式校验、关注 techStacks、最低影响等级 minImpactLevel、启停状态）；
   - 在 domain/ 实现订阅者画像精准匹配逻辑与邮件去重 Key 生成（仅投递关注技术栈匹配且未投递过的动态）。
2. 安全 HTML 邮件模板与推送双模式（nodemailer + DRY_RUN）：
   - 在 domain/ 实现响应式 HTML 邮件简报生成器：所有外部采集标题、摘要、URL 必须经过严格 HTML 实体转义与 URL 协议白名单校验（仅允许 http/https，严禁 XSS 注入）；
   - 在 infra/ 接入 nodemailer 读取 MAIL_HOST/MAIL_PORT/MAIL_SECURE/MAIL_USER/MAIL_PASS/MAIL_FROM；当 MAIL_ENABLED=false 或未配置凭据时自动走 DRY_RUN 模式，写入 status=DRY_RUN 与完整 html_preview 至 pulse_delivery_log；
   - 实现 POST /api/v1/deliveries/dispatch、POST /api/v1/deliveries/test（测试发信）、GET /api/v1/deliveries（列表与单条 HTML 预览查询）；
   - 通过 node-cron 在 CRON_ENABLED=true 时按 CRON_SCHEDULE 自动执行“采集 -> AI 分析 -> 精准推送”。
3. 安全与单元测试：
   - 新增测试覆盖：技术栈精准过滤（不匹配不发）、重复推送幂等去重、恶意 <script>/javascript: 链接注入完全转义、DRY_RUN 完整落库与脱敏；
   - 运行 scripts/presubmit.ps1 并输出真实终端摘要，不执行 git commit。
```

**P-03 验收与留证清单**：
- [ ] HTML 邮件防 XSS 与协议校验单测通过；`DRY_RUN` 可生成可视化 HTML 简报
- [ ] 若本机配了个人测试邮箱授权码（只写 `.env`，禁入代码），可真实测通一封收件箱展示图
- [ ] 截图留存：码道 P-03 产出 + 收件箱或 `DRY_RUN` 渲染预览图

---

## 阶段 P-04：React 看板、单端口托管、内置 Skill 与容器化就绪（零云费用）

**可直接复制给码道的指令**：

```text
请先阅读 AGENTS.md 与 server/ 路由契约，现在执行阶段 P-04（Web 控制台 + 内置可安装 Skill + auto-deploy 部署预置）：
1. 构建 web/ React 18 + Vite 5 工作台（严格复用统一请求封装，禁止页面裸写未经转义的 dangerouslySetInnerHTML）：
   - 顶部全局状态栏：调用 GET /api/v1/capabilities 动态展示 PostgreSQL / Redis / 华为云 MaaS / 邮箱推送实时状态；
   - 视图 A「动态雷达看板」：支持按影响等级（HIGH/MEDIUM/INFO）、技术栈、关键词筛选动态，展示 AI 摘要与行动建议；点击查看 Snapshot Diff 对比弹窗；提供「一键立即采集」按钮；
   - 视图 B「邮箱精准订阅」：新增/启停订阅邮箱、勾选关注技术栈与影响等级阈值，支持一键点击「发送测试简报」与「按当前动态立即触发推送」；
   - 视图 C「推送审计与邮件预览」：查看 SENT/DRY_RUN/FAILED 记录，右侧使用 <iframe sandbox="" srcDoc={htmlPreview} /> 安全实时预览推送出去的 HTML 邮件长相；
   - 视图 D「生态智能问答」：调用 POST /api/v1/ask 对已采集动态提问并展示引用来源卡片。
2. 单端口一体化托管（兼容 auto-deploy）：
   - 更新 server/ 生产构建与启动逻辑：当存在 web/dist 时自动静态托管前端并做 SPA 回退（排除 /api/* 与 /health），实现单端口（默认 3000）同时服务前后端；
   - 编写根目录 Dockerfile（多阶段构建 web + server）与 docker-compose.yml（postgres + redis + app，无明文密码）。
3. 制作内置可安装 Agent Skill（skills/huawei-pulse-watcher/）：
   - 编写规范的 SKILL.md（含 YAML frontmatter：name、description、触发场景、API/脚本用法SOP）；
   - 编写无外部重依赖的 scripts/pulse_cli.mjs（仅用 Node 22 内置 fetch 调用本地或云端 HuaweiPulse API，支持 collect / list / ask / dispatch 子命令）。
4. 更新 scripts/presubmit.ps1 把 web ESLint / TypeScript / Vite Build 与单测纳入全仓门禁，执行 scripts/presubmit.ps1 并真实运行一次 scripts/test-api.ps1 冒烟验证，不执行 git commit。
```

**P-04 验收与留证清单**：
- [ ] 前后端 `presubmit.ps1` 全绿，单端口生产模式启动后浏览器可完整走通 4 个核心视图 + 邮件沙箱预览
- [ ] `skills/huawei-pulse-watcher/SKILL.md` 结构完整，可直接导入任意兼容 Skill 的智能体调用
- [ ] 完成 **2~3 分钟初赛核心功能演示视频** 录制预演

---

## 阶段 P-05：华为云 RDS + DCS Redis + 真实 MaaS 联调（待代金券到位后执行）

**可直接复制给码道的指令**：

```text
请协助完成 HuaweiPulse Agent 与华为云云端服务的真实联调（严禁在源码、文档或日志中输出任何明文密码、AK/SK 或 MAAS_API_KEY）：
1. 核对本地或云端环境变量：
   - DATABASE_URL 指向华为云 RDS PostgreSQL 16（库名 huaweipulse）；
   - REDIS_ENABLED=true 指向华为云 DCS Redis 7（开启密码认证）；
   - MAAS_PROVIDER_TYPE=MAAS、MAAS_ENDPOINT_URL、MAAS_API_KEY、MAAS_MODEL 指向华为云 MaaS。
2. 启动服务后验证 /health 返回数据库、Redis 与 MaaS 均为健康/在线，执行一轮真实采集 + AI 分析 +（可选）真实邮箱推送测试。
3. 运行 .\tests\evaluate_pulse.ps1 -ProviderType MAAS -ReportPath docs/evaluation-report.md，对比 OFFLINE_RULE 与真实 MaaS 指标，产出真实评测报告与脱敏记录 docs/huaweicloud-rds-redis-setup.md。
```

---

## 阶段 P-06：使用官方 `auto-deploy` Skill 一键部署上华为云 ECS（待代金券到位后执行）

**官方参考**：`https://gitcode.com/weixin_43883336/auto-deploy/blob/main/auto-deploy-case-study.md`

**前置准备（本机终端执行，不入仓库）**：
1. 确认本机已安装 Python 3.10+、Git Bash（`ssh`/`scp`）、Terraform 1.8.0+；
2. 设置环境变量 `$env:HW_ACCESS_KEY="<你的AK>"` 与 `$env:HW_SECRET_KEY="<你的SK>"`；
3. 在码道输入：`帮我安装 auto-deploy skill，Skill 地址是：https://gitcode.com/weixin_43883336/auto-deploy`；
4. 准备好包含 RDS/Redis/MaaS/SMTP 配置的本地生产环境变量文件（例如放在仓库外路径）。

**可直接复制给码道的部署指令**：

```text
请先确认当前项目根目录的 package.json、web 构建脚本与 .gitignore 已忽略 .auto-deploy/，然后使用已安装的 auto-deploy skill 将 HuaweiPulse Agent 部署到华为云 ECS：
1. 应用名：huawei-pulse，区域：cn-north-4，使用 small 规格（2核4G）以平衡 Java/Node 构建资源与代金券消耗。
2. 通过 --env-file 安全注入外部环境配置文件（包含 PORT=3000、RDS DATABASE_URL、DCS REDIS_*、MAAS_*、MAIL_*），严禁将环境变量值写入部署报告或文档。
3. 部署完成后验证健康检查 GET http://<公网IP>:3000/health、GET http://<公网IP>:3000/api/v1/capabilities 与浏览器访问看板、触发采集、预览邮件及发起 /ask 问答。
4. 将脱敏后的部署步骤、验证报告摘要记录到 docs/huaweicloud-deploy-evidence.md，并提醒我核对控制台截图与录屏，演示结束后用 auto-deploy skill 清理临时资源。
```
