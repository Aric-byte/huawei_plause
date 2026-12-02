# 华为云 RDS / DCS Redis / MaaS 联调与实测记录

> 本文只记录环境变量名称、连通原则与脱敏状态，不记录任何真实密码、AK/SK、API Key、连接串或邮箱授权码。
> 当前实测日期：2026-12-02
> 当前结论：本地离线链路通过；云资源联调 `BLOCKED`，等待云凭据后按本文复跑并回填。

## 1. 资源与版本

| 资源 | 规格要求 | 用途 | 当前状态 |
| --- | --- | --- | --- |
| 华为云 RDS PostgreSQL | PostgreSQL 16，独立库 `huaweipulse` | 动态、订阅、投递审计持久化 | `BLOCKED`（未配置 `DATABASE_URL`） |
| 华为云 DCS Redis | Redis 7，开启 AUTH | 采集限流/分布式锁、热点缓存、指纹去重 | `BLOCKED`（`REDIS_ENABLED=false`） |
| 华为云 MaaS | OpenAI 兼容 Chat Completions | 影响分级、摘要、生态问答 | `BLOCKED`（未配置 `MAAS_API_KEY`） |
| SMTP 邮箱 | TLS SMTP | 精准订阅邮件投递 | `DRY_RUN` 已验证；真实 SMTP `BLOCKED` |

## 2. 环境变量规范

所有敏感配置只允许写入本地 `.env` 或云上环境变量，`.env` 不提交。

```dotenv
# PostgreSQL / RDS
DATABASE_URL=postgresql://<db-user>:<db-password>@<rds-private-host>:5432/huaweipulse

# DCS Redis 7
REDIS_ENABLED=true
REDIS_HOST=<dcs-private-host>
REDIS_PORT=6379
REDIS_PASSWORD=<set-in-local-env-only>
REDIS_CONNECT_TIMEOUT_MS=2000
REDIS_ITEM_TTL_SECONDS=300
REDIS_DEDUP_TTL_SECONDS=300
COLLECT_RATE_LIMIT_SECONDS=10
COLLECT_LOCK_TTL_MS=30000

# Huawei Cloud MaaS
MAAS_PROVIDER_TYPE=MAAS
MAAS_ENDPOINT_URL=<maas-openai-compatible-endpoint>
MAAS_API_KEY=<set-in-local-env-only>
MAAS_MODEL=<maas-model-name>
MAAS_TIMEOUT_MS=8000

# SMTP
MAIL_ENABLED=true
MAIL_HOST=<smtp-host>
MAIL_PORT=465
MAIL_SECURE=true
MAIL_USER=<smtp-user>
MAIL_PASS=<set-in-local-env-only>
MAIL_FROM=<sender-address>

# 定时任务默认关闭，云端确认后单独开启
CRON_ENABLED=false
CRON_SCHEDULE=0 */6 * * *
```

配置检查原则：

- `MAAS_PROVIDER_TYPE=MAAS` 且 `MAAS_API_KEY` 非空时，评测脚本才允许发起真实 MaaS 请求。
- `MAIL_ENABLED=true` 且 `MAIL_HOST` / `MAIL_USER` / `MAIL_PASS` 齐全时，服务才启用 SMTP；否则自动 `DRY_RUN`。
- `REDIS_ENABLED=false` 或 DCS 异常时，自动降级为上限 5000 条的有界内存实现。
- 日志、报告与终端只允许输出 `configured=true`、连接状态与模式，不得输出密钥或完整连接串。

## 3. 同 VPC 与安全组最小放行

1. 将应用 ECS、RDS、DCS 放在同一 VPC 与同一可用区优先。
2. RDS 与 DCS 不分配公网地址，仅使用私网域名或私网 IP。
3. RDS 安全组入方向仅允许应用 ECS 安全组访问 `5432/TCP`。
4. DCS 安全组入方向仅允许应用 ECS 安全组访问 `6379/TCP`。
5. MaaS 使用公网 HTTPS `443` 出方向；如企业网络有出口限制，仅放行对应 MaaS 域名。
6. 严禁将 `5432` / `6379` 放行到 `0.0.0.0/0`；不使用公网 Redis 直连。
7. RDS 开启强密码与备份策略；DCS 开启 AUTH，密码只放本地 `.env`。
8. `.env` 文件权限限制为当前部署用户可读，禁止打包进镜像或提交仓库。

## 4. 健康检查验证

单端口服务启动后依次执行：

```powershell
# 1. 查看接口状态（只返回模式与连接状态）
Invoke-RestMethod http://127.0.0.1:3000/health
Invoke-RestMethod http://127.0.0.1:3000/api/v1/capabilities

# 2. 启动服务（若未启动）并核验四类依赖
powershell -ExecutionPolicy Bypass -File scripts/verify-cloud-deps.ps1

# 3. 已部署远端服务时只探测，不启动本地进程
powershell -ExecutionPolicy Bypass -File scripts/verify-cloud-deps.ps1 -BaseUrl https://<your-domain> -NoStart
```

期望结果：

| 检查项 | PASS 条件 |
| --- | --- |
| PostgreSQL (RDS) | `database.driver=POSTGRES` 且 `connected=true` |
| Redis (DCS) | `redis.enabled=true`、`mode=REDIS`、`connected=true` |
| MaaS | `maas.providerType=MAAS`、`mode=MAAS`、`configured=true` |
| Mail | `mail.enabled=true`、`mode=SMTP` |
| Health API | `/health` 与 `/api/v1/capabilities` 均 HTTP 200 且 `code=0` |

`verify-cloud-deps.ps1` 的退出码：全部依赖 PASS 为 `0`；存在未配置/未连通项为 `2`；接口不可达为 `1`。

## 5. 评测与 A/B 对照

### 5.1 NONE 离线基线（已实测）

```powershell
powershell -ExecutionPolicy Bypass -File tests/evaluate_pulse.ps1
```

实测输出：

```text
Evaluation mode=NONE generationMode=LOCAL_RULE (no MaaS network request)
[offline-eval] provider=NONE generationMode=LOCAL_RULE cases=12 impact=12/12 stacks=12/12 xss=2/2 overall=12/12
[offline-eval] report=D:\VScode Project\ICT\huawei-pulse\docs\evaluation-baseline-offline.md
Evaluation report written: D:\VScode Project\ICT\huawei-pulse\docs\evaluation-baseline-offline.md
```

状态：`PASS`，报告为 `docs/evaluation-baseline-offline.md`，未调用 MaaS。

### 5.2 MAAS A/B 对照（当前 BLOCKED）

```powershell
powershell -ExecutionPolicy Bypass -File tests/evaluate_pulse.ps1 -ProviderType MAAS
```

当前实测：

```text
MaaS A/B evaluation BLOCKED: MAAS_API_KEY is not configured.
Set MAAS_API_KEY in the process environment or local .env, then re-run with -ProviderType MAAS.
EXIT_CODE=2
```

状态：`BLOCKED`。未生成 `docs/evaluation-report.md`，未发起任何真实 MaaS 请求，未将 `LOCAL_RULE` 冒充为 `MAAS`。

配置真实 `MAAS_API_KEY` 后复跑，报告将包含：

- LOCAL_RULE 基线 vs MAAS 的 12 条冻结用例对照。
- 影响等级准确率、技术栈覆盖率、XSS 清洗通过率。
- MaaS 平均 / P50 / P95 响应延迟。
- 本地摘要与 MaaS 摘要质量对照表。
- 回退 `LOCAL_RULE` 次数与失败用例状态。

## 6. 脱敏实测记录

| 项目 | 状态 | 证据 / 说明 |
| --- | --- | --- |
| PostgreSQL / RDS | `BLOCKED` | 未配置 `DATABASE_URL`；单端口服务以 MEMORY 仓储启动 |
| DCS Redis 7 | `BLOCKED` | `REDIS_ENABLED=false`；自动使用有界内存缓存 |
| MaaS 真实推理 | `BLOCKED` | 未配置 `MAAS_API_KEY`；`-ProviderType MAAS` 退出码 2，未生成报告 |
| Mail DRY_RUN | `PASS` | 测试简报 `DRY_RUN` 完整落库并通过 HTML 预览链路 |
| Mail SMTP | `BLOCKED` | 未配置 SMTP 凭据，自动 DRY_RUN |
| 单端口 /health | `PASS` | 本地 200，返回统一 `code=0` |
| 单端口 /api/v1/capabilities | `PASS` | 返回数据库、Redis、MaaS、Mail 四项脱敏能力状态 |
| NONE 离线评测 | `PASS` | 12/12，`docs/evaluation-baseline-offline.md` |
| `verify-cloud-deps.ps1` | `BLOCKED` | `PASS=2 BLOCKED=4 FAIL=0`，退出码 2 |

`verify-cloud-deps.ps1` 脱敏实测摘要：

```text
Health API: PASS  http://127.0.0.1:3112/health
Capabilities API: PASS  /api/v1/capabilities
BLOCKED  PostgreSQL (RDS): driver=MEMORY connected=False
BLOCKED  Redis (DCS): enabled=False mode=DISABLED connected=False
BLOCKED  MaaS: providerType=NONE mode=LOCAL_RULE configured=False
BLOCKED  Mail: enabled=False mode=DRY_RUN

VERIFY SUMMARY: PASS=2 BLOCKED=4 FAIL=0
```

## 7. 云凭据到位后的回填清单

1. 在本地 `.env` 填入 RDS / DCS / MaaS / SMTP 凭据，禁止提交。
2. 启动应用并执行 `scripts/verify-cloud-deps.ps1`，确认退出码为 0。
3. 执行 NONE 基线回归，确认 12/12 不退化。
4. 执行 `tests/evaluate_pulse.ps1 -ProviderType MAAS`，确认生成 `docs/evaluation-report.md` 且无 `FALLBACK_LOCAL_RULE`。
5. 将 RDS 迁移执行数、DCS 连接模式、MaaS 延迟与 A/B 指标回填到本文件第 6 节。
6. 只截图脱敏后的状态摘要，不截取 `.env`、连接串、Key 或完整邮件头。

> 未完成项继续标注 `BLOCKED`，禁止用本地规则结果替代真实云端结果。