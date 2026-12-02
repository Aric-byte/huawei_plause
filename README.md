# HuaweiPulse Agent — 华为云生态动态智能感知与邮箱精准推送平台

> 第十一届华为 ICT 大赛中国创新赛 · 赛题一（基于华为云产品打造 AI 创新应用）参赛作品（独立新建工程）

## 核心亮点

1. **官方多源合规采集 + 语义 Diff 双重去重**：定时或按需采集华为云官方公开产品动态、公告、开发者资讯及离线演示源；通过正文规范化 SHA-256 指纹 + DCS Redis 去重，同 URL 内容变更自动计算结构化行级 Diff。
2. **华为云 MaaS 影响度分级与生态问答**：基于华为云 MaaS（离线/异常自动平滑降级为本地确定性规则引擎）自动判定影响等级（`HIGH` / `MEDIUM` / `INFO`）、识别关联技术栈（`RDS` / `DCS` / `ECS` / `ModelArts` / `openGauss` / `CodeArts` / `ICT_CONTEST`）、生成行动建议并支持自然语言问答（`/api/v1/ask`）。
3. **技术栈画像精准邮箱推送 + 双模式预览**：支持用户订阅邮箱并指定关注技术栈与影响等级阈值；接入 Nodemailer SMTP 真实发信，同时提供 `DRY_RUN` 模式生成经过严格 XSS 转义的 HTML 简报并持久化预览，确保离线评审 100% 可复现。
4. **“Web 控制台 + 可安装 Skill + `auto-deploy` 一键上云”双形态**：
   - 前端提供动态看板、Diff 对比、订阅管理、沙箱邮件预览与智能问答；
   - 内置标准 Agent Skill `skills/huawei-pulse-watcher/` 供智能体直接调用；
   - 采用单端口前后端一体托管设计，可直接通过官方 `auto-deploy` Skill 一键部署至华为云 ECS。

## 文档索引

- 研发最高执行规范：[AGENTS.md](./AGENTS.md)
- 完整架构与开发方案：[docs/architecture-and-dev-plan.md](./docs/architecture-and-dev-plan.md)
- 华为云码道分阶段交付指南（P-01 ~ P-06）：[docs/codearts-handoff-guide.md](./docs/codearts-handoff-guide.md)
- 环境变量模板（无真实凭据）：[.env.example](./.env.example)

## 快速开始（待码道完成 P-01 ~ P-04 后生效）

```powershell
# 1. 复制环境变量模板并填写本地 PostgreSQL / 可选邮箱授权码
Copy-Item .env.example .env

# 2. 运行全仓门禁检查（Secrets Guard / Typecheck / Unit Tests / Build）
powershell -ExecutionPolicy Bypass -File .\scripts\presubmit.ps1
```
