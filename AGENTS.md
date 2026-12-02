# HuaweiPulse Agent — 仓库最高执行规范（AGENTS.md）

> **适用对象**：华为云码道（CodeArts 代码智能体）及所有协作者
> **所属赛事**：第十一届华为 ICT 大赛中国创新赛 · 赛题一（基于华为云产品打造 AI 创新应用）
> **工程定位**：独立项目 **HuaweiPulse Agent（华为云生态动态智能感知、变更分级与精准邮箱推送平台 + 可安装 Skill）**
> **工作区边界**：本目录为完全独立的 Git 仓库，**严禁读取、修改或写入上层其他项目目录（如 `../cloudlab-copilot/`）的文件或数据库**。

---

## 一、锁定技术栈（禁止擅自切换）

| 层级 | 锁定选型 | 说明 |
| --- | --- | --- |
| 后端运行时 & 语言 | **Node.js 22 + TypeScript 5（ESM / strict）** | 目录：`server/` |
| Web 框架 | **Express 4** | 单端口兼顾 `/api/v1/*` + `/health` 与生产静态页托管 |
| 关系型数据库 | **PostgreSQL 16 + `pg`** | 兼容华为云 RDS，库名 `huaweipulse`；SQL 迁移位于 `server/db/migrations/` |
| 缓存与限流 | **Redis 7 + `ioredis`** | 兼容华为云 DCS Redis；Key 前缀严格为 `huaweipulse:` |
| AI 推理 | **华为云 MaaS（OpenAI 兼容接口）** | 通过 `MAAS_PROVIDER_TYPE` 控制，支持 `MAAS` 与 `NONE` 本地规则兜底 |
| 采集与调度 | **原生 `fetch` + `fast-xml-parser` / `cheerio` + `node-cron`** | 合规公开源抓取 + 本地确定性测试桩（Fixture） |
| 邮件推送 | **`nodemailer`** | 支持真实 SMTP 与 `DRY_RUN` HTML 预览双模式 |
| 前端工作台 | **React 18 + TypeScript 5 + Vite 5** | 目录：`web/`（单页工作台） |
| 智能体技能 | **标准 Agent Skill** | 目录：`skills/huawei-pulse-watcher/`（`SKILL.md` + `scripts/`） |
| 测试与门禁 | **Vitest + Supertest + ESLint + TypeScript `tsc --noEmit`** | 门禁脚本：`scripts/presubmit.ps1` |

---

## 二、分层架构铁律（严禁跨层越界）

`server/src/` 严格划分为四层，依赖方向必须为：**`routes → services → domain ← infra`**。

1. **`domain/`（纯领域层）**：
   - 包含实体类型、值对象、语义 Diff 算法、SHA-256 内容指纹、影响度规则分类器、HTML 转义/邮件正文渲染、以及端口接口（`ports.ts`）。
   - **铁律**：`domain/` 禁止 `import` 任何外部 I/O 库（`express`、`pg`、`ioredis`、`nodemailer`、`node-cron`、`fs`、`http` 等），保持 100% 纯函数与可单测性。
2. **`services/`（应用编排层）**：
   - 只通过 `domain/ports.ts` 接口编排采集、AI 摘要、精准订阅匹配、邮件推送、问答检索用例，不直接写 SQL 或拼接网络请求。
3. **`infra/`（基础设施适配器层）**：
   - 实现 `domain/ports.ts`：PostgreSQL Repository、DCS Redis 适配器与有界内存降级、华为云 MaaS HTTP 客户端与本地兜底、公开源 RSS/HTML 抓取器、Nodemailer SMTP & `DRY_RUN` 落盘适配器。
4. **`routes/`（HTTP API 层）**：
   - 参数校验、统一响应包装 `{ code, message, data, traceId }`、错误码映射，禁止在路由层写 SQL 或业务规则。

---

## 三、数据库迁移红线

1. 迁移文件存放于 `server/db/migrations/`，按 `001_<name>.sql`、`002_<name>.sql` 顺序编号，且必须全部幂等（`CREATE TABLE IF NOT EXISTS`、`CREATE INDEX IF NOT EXISTS`）。
2. **禁止修改已提交的历史迁移文件**：任何结构修改只能新增下一编号的迁移文件。
3. 所有字段和约束设计必须保持不碰撞同服务器下的其他库（独立库 `huaweipulse`）。

---

## 四、安全、合规与降级红线（不可突破）

1. **凭据零泄漏**：
   - 严禁在源码、`README`、`docs/`、测试、日志、HTML 邮件预览或截图中写入真实数据库密码、华为云 AK/SK、`MAAS_API_KEY`、个人邮箱账号或 SMTP 授权码。
   - 所有敏感配置一律通过环境变量（`.env` 或云上 `--env-file`）读取；`.env` 与 `.auto-deploy/` 禁止提交。
2. **采集来源合规**：
   - 仅允许抓取华为云官方**公开页面、公开公告、公开 RSS / 博客**与明确指定的本地/测试 Fixture 源。
   - **严禁**任何登录绕过、Cookie 窃取、或验证码/反爬绕过行为；单次采集必须设置请求超时（默认 `10000ms`）、条目上限（默认 `20`）与最小抓取间隔。
3. **XSS 与邮箱安全**：
   - 外部抓取内容在拼装 HTML 邮件及前端展示时，必须经过严格 HTML 实体转义与 URL 协议白名单校验（仅允许 `https://` 与 `http://`）；
   - 前端禁止使用未脱敏的 `dangerouslySetInnerHTML`，邮件预览统一采用 `<iframe sandbox>` + `srcDoc`。
4. **Redis 规范**：
   - Key 严格使用前缀 `huaweipulse:`（如 `huaweipulse:dedup:{sha256}`、`huaweipulse:collect:ratelimit`、`huaweipulse:items:latest`）并强制设置 TTL。
   - 严禁使用阻塞命令 `KEYS *`，批量清理必须使用 `SCAN`。
   - `REDIS_ENABLED=false` 或 Redis 超时/异常时，必须自动降级为有界内存实现（如上限 `5000` 条并清理过期键），接口不得返回 500。
5. **MaaS 与邮件离线降级**：
   - `MAAS_PROVIDER_TYPE=NONE` 或 MaaS 请求失败时，平滑降级为本地确定性规则分类器与摘要生成器，并显式标记 `generationMode=LOCAL_RULE`。
   - `MAIL_ENABLED=false` 或未配置 SMTP 时，自动切换为 `DRY_RUN` 模式，完整渲染 HTML 邮件并落盘到 `pulse_delivery_log.html_preview`，保证本地评审、CI 与答辩离线演示零阻断。

---

## 五、单端口部署与 `auto-deploy` 兼容要求

1. 后端生产模式监听 `process.env.PORT || 3000`，同时提供 API（`/api/v1/*`、`/health`）并静态托管 `web/dist/`（含 SPA History 路由回退，排除 `/api/` 与 `/health`），实现**单 ECS 单端口**直接上线，兼容华为云官方 `auto-deploy` Skill。
2. 提供根级 `Dockerfile`、`docker-compose.yml` 与健康检查端点 `GET /health`（返回数据库/Redis/MaaS/Mail 真实状态且不含凭据）。

---

## 六、每次交付的硬性门槛

1. **先读后写**：修改任何阶段任务前，先阅读本文件与 `docs/codearts-handoff-guide.md`。
2. **严禁伪造结果**：单元测试、集成测试、离线评测与门禁必须真实执行并粘贴真实终端输出；若某项因环境缺失（如本机无 Docker、未连外网/MaaS）无法执行，须如实标注 `BLOCKED`。
3. **必跑门禁**：完成编码后必须执行 `powershell -ExecutionPolicy Bypass -File scripts/presubmit.ps1`，确认 `Secrets Guard`、`Server Typecheck & Lint`、`Server Tests`、`Web Lint & Build` 全部 PASSED。
4. **等待确认再提交**：码道完成每个阶段任务后暂不擅自 `git commit`，先输出变更清单、真实测试输出与待确认风险，等人工确认后再提交并截图留证。
