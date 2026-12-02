---
name: huawei-pulse-watcher
description: 感知华为云生态公开动态、执行合规采集、查看影响分级与 Snapshot Diff、基于已采集动态问答，并按技术栈画像触发精准邮件简报时使用。适用于本地或云端 HuaweiPulse Agent 单端口 API。
---

# HuaweiPulse Watcher

HuaweiPulse Agent 的仓库内置 Skill，用于把“华为云生态动态采集 → 影响分级 → 精准邮件推送”整条链路暴露给智能体调用。

## 何时使用

- 用户想了解最近华为云 RDS / DCS / ECS / ModelArts / openGauss / CodeArts / ICT 大赛动态。
- 用户要求执行一次合规公开源采集，或查看当前动态雷达列表与 Snapshot Diff。
- 用户想基于已采集动态提问，并获得带引用出处的答案。
- 用户要求向精准订阅画像触发测试简报或按当前动态立即推送。

## 前置条件

1. HuaweiPulse Agent 已启动，默认单端口地址 `http://127.0.0.1:3000`；云端部署时替换为实际地址。
2. 通过环境变量 `HUAWEIPULSE_BASE_URL` 或命令行 `--base-url` 指定 API 基地址。
3. 本 Skill 的 CLI 仅使用 Node.js 22 内置 `fetch`，零第三方依赖。
4. 默认离线模式 `MAAS_PROVIDER_TYPE=NONE`、`MAIL_ENABLED=false`；邮件以 `DRY_RUN` 安全落库预览。

## CLI 命令

```bash
# 健康检查
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs health

# 触发一轮采集（可选 --source 指定源编码）
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs collect
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs collect --source LOCAL_FIXTURE_DEMO

# 查询动态
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs list --impact HIGH
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs list --stack RDS --keyword 安全公告
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs list --page 1 --page-size 10

# 基于已采集动态问答
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs ask --question "最近 RDS 和 ModelArts 有什么重大变更？"

# 精准推送
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs dispatch
node skills/huawei-pulse-watcher/scripts/pulse_cli.mjs dispatch --test 1
```

所有命令支持 `--base-url http://host:port`，输出统一为格式化 JSON。

## API SOP

1. `health` → `GET /health`：确认服务、PostgreSQL、Redis、MaaS、Mail 能力状态。
2. `collect` → `POST /api/v1/items/collect`：合规采集公开源并执行指纹去重、Snapshot Diff 与影响分级。
3. `list` → `GET /api/v1/items`：按 `impactLevel` / `techStack` / `keyword` 分页查询动态。
4. `ask` → `POST /api/v1/ask`：基于近期已采集动态回答，返回 `citations` 引用卡片。
5. `dispatch` → `POST /api/v1/deliveries/dispatch`：按活跃订阅画像精准投递未推送动态。
6. `dispatch --test <subscriptionId>` → `POST /api/v1/deliveries/test`：生成指定订阅的测试简报。

## 安全与约束

- 只抓取华为云官方公开页面、公告、公开 RSS / 博客与内置 Fixture 源，不做登录绕过、验证码或反爬绕过。
- CLI 不读取、不打印任何数据库密码、Redis 密码、MaaS API Key、SMTP 授权码。
- 邮件内容与 API 返回值由 HuaweiPulse Agent 服务端统一做 XSS 清洗与 URL 协议白名单校验。
- 默认不调用真实付费 MaaS；需要在线模式时必须由用户显式配置环境变量并承担费用。