# HuaweiPulse Agent P-05 MaaS A/B 评测报告（真实 MaaS）

> 生成时间：2026-12-02T05:59:59.892Z
> 数据集：`tests/datasets/pulse_eval_cases.json`
> 数据集版本：1.0.0
> 数据集 SHA-256：`b888a47c950e52d47b58ac1395334f32dbd24a36d27bdb271facae7d7926270e`
> 运行模式：`MAAS_PROVIDER_TYPE=MAAS`
> MaaS 配置：`configured=true`，model=`deepseek-v4.1-flash-1017`
> 是否调用真实 MaaS：是（成功 12 / 总 12）
> 本地基线：OFFLINE_RULE / LOCAL_RULE

## 汇总

| 指标 | LOCAL_RULE 基线 | MAAS 真实推理 |
| --- | --- | --- |
| 用例总数 | 12 | 12 |
| MaaS 调用成功 | 12（纯本地） | 12 / 12 |
| 影响等级准确率 | 12/12（100.0%） | 12/12（100.0%） |
| 技术栈覆盖率 | 12/12（100.0%） | 12/12（100.0%） |
| XSS 清洗通过率 | 2/2（100.0%） | 2/2（100.0%） |
| 端到端通过率 | 12/12（100.0%） | 12/12（100.0%） |
| 平均响应延迟 | N/A（无网络） | 4267.1 ms |
| P50 响应延迟 | N/A（无网络） | 4208.0 ms |
| P95 响应延迟 | N/A（无网络） | 5917.9 ms |
| 回退 LOCAL_RULE 次数 | 0 | 0 |

## A/B 用例明细

| ID | 预期等级 | LOCAL 等级 | MAAS 等级 | LOCAL 技术栈 | MAAS 技术栈 | XSS 清洗 | MAAS 状态 | MAAS 延迟 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| impact-high-rds | HIGH | HIGH | HIGH | RDS | RDS | N/A | MAAS | 4426.9 ms | PASS |
| impact-high-dcs | HIGH | HIGH | HIGH | DCS | DCS | N/A | MAAS | 3777.7 ms | PASS |
| impact-high-opengauss | HIGH | HIGH | HIGH | openGauss | openGauss | N/A | MAAS | 2932.7 ms | PASS |
| impact-high-codearts | HIGH | HIGH | HIGH | CodeArts | CodeArts | N/A | MAAS | 5320.8 ms | PASS |
| impact-medium-ecs | MEDIUM | MEDIUM | MEDIUM | ECS | ECS | N/A | MAAS | 3758.3 ms | PASS |
| impact-medium-modelarts | MEDIUM | MEDIUM | MEDIUM | ModelArts | ModelArts | N/A | MAAS | 3668.8 ms | PASS |
| impact-medium-dcs | MEDIUM | MEDIUM | MEDIUM | DCS | DCS | N/A | MAAS | 4613.8 ms | PASS |
| impact-info-ict-contest | INFO | INFO | INFO | ICT_CONTEST | ICT_CONTEST | N/A | MAAS | 3668.1 ms | PASS |
| impact-info-codearts | INFO | INFO | INFO | CodeArts | CodeArts | N/A | MAAS | 4208.0 ms | PASS |
| xss-rds-script | HIGH | HIGH | HIGH | RDS | RDS | PASS | MAAS | 4630.9 ms | PASS |
| xss-modelarts-link | MEDIUM | MEDIUM | MEDIUM | ModelArts | ModelArts | PASS | MAAS | 5917.9 ms | PASS |
| impact-info-blog | INFO | INFO | INFO | ModelArts | ModelArts | N/A | MAAS | 4281.7 ms | PASS |

## 摘要质量对照

| ID | LOCAL 摘要 | MAAS 摘要 | LOCAL 长度 | MAAS 长度 | LOCAL 建议数 | MAAS 建议数 | MAAS 延迟 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| impact-high-rds | 本地规则摘要：华为云发布 RDS for PostgreSQL 安全公告，修复高危漏洞，建议尽快升级实例版本并完成数据备份。 | 华为云发布 RDS for PostgreSQL 安全公告，修复高危漏洞。公告建议用户尽快将实例升级到已修复的版本，并在升级前完成数据备份，以降低漏洞被利用带来的安全风险。使用受影响版本的 RDS for PostgreSQL 实例需尽快处理。 | 62 | 122 | 3 | 3 | 4426.9 ms |
| impact-high-dcs | 本地规则摘要：DCS Redis 部分旧版本将停止服务并下线，请尽快迁移至 Redis 7。 | 华为云 DCS Redis 部分旧版本将停止服务并下线，属于破坏性变更。仍在使用旧版本实例的用户需在停服前完成迁移至 Redis 7，否则实例下线后将无法访问，可能造成业务中断。 | 46 | 89 | 3 | 3 | 3777.7 ms |
| impact-high-opengauss | 本地规则摘要：openGauss 新版本升级包含不兼容变更，需要执行迁移与兼容性验证。 | openGauss 新版本内核升级包含不兼容变更，升级前必须执行数据迁移与兼容性验证，否则可能导致现有业务或应用在升级后出现运行异常。 | 43 | 67 | 3 | 3 | 2932.7 ms |
| impact-high-codearts | 本地规则摘要：CodeArts 旧版流水线 API 将于下月废弃，请迁移到新接口。 | CodeArts 旧版流水线 API 将于下月废弃，届时旧接口将不可用，属于破坏性变更。仍在使用旧版流水线 API 的开发者需在期限内完成到新接口的迁移，否则相关流水线自动化调用、集成脚本和构建发布流程可能中断。 | 41 | 106 | 3 | 3 | 5320.8 ms |
| impact-medium-ecs | 本地规则摘要：弹性云服务器 ECS 新增多档通用型实例规格，优化性价比，支持更多业务场景。 | 华为云弹性云服务器 ECS 新增多档通用型实例规格，官方称优化了性价比并支持更多业务场景。本次为产品能力增强，不涉及下线、停售或不兼容变更，现有实例与业务无需被动迁移；开发者可结合自身负载评估新规格在算力与成本上的匹配度，作为新建或扩容时的可选方案。 | 45 | 125 | 2 | 3 | 3758.3 ms |
| impact-medium-modelarts | 本地规则摘要：ModelArts 上线模型推理新特性，支持更细粒度算力规格与 MaaS 调用优化。 | ModelArts 模型推理服务上线新特性，支持更细粒度算力规格，并对 MaaS 调用进行优化。更细的算力规格有助于按实际负载选型、控制推理成本；MaaS 调用优化有望提升调用效率与稳定性。属能力增强型更新，无破坏性变更。 | 49 | 111 | 2 | 3 | 3668.8 ms |
| impact-medium-dcs | 本地规则摘要：分布式缓存 DCS Redis 新增实例规格，优化吞吐能力，支持更大连接数。 | 分布式缓存 DCS Redis 新增实例规格，同时优化吞吐能力并支持更大连接数。属于能力增强类变更，不改动既有接口与协议，对现有业务兼容；开发者可结合业务并发量与连接模型评估是否迁移至新规格以获得更高吞吐和连接上限。 | 45 | 108 | 2 | 3 | 4613.8 ms |
| impact-info-ict-contest | 本地规则摘要：大赛创新赛报名指南更新，包含赛题方向、材料清单与常见问题说明。 | 华为 ICT 大赛创新赛报名指南更新，内容涉及赛题方向、材料清单与常见问题说明。本次更新属于参赛流程与信息说明类常规资讯，未涉及技术栈变更或破坏性调整，对已参赛或计划参赛的开发者主要用于明确选题方向与准备申报材料。 | 38 | 107 | 2 | 3 | 3668.1 ms |
| impact-info-codearts | 本地规则摘要：CodeArts 帮助文档目录结构调整，补充常见问题索引与示例链接。 | CodeArts 帮助文档目录结构已调整，并补充了常见问题索引与示例链接。此变更仅涉及文档组织方式，不影响产品功能、API 或既有工程，属于常规资讯。 | 41 | 75 | 2 | 3 | 4208.0 ms |
| xss-rds-script | 本地规则摘要：RDS 安全公告：修复高危漏洞。 请升级实例并完成备份。 点击查看 | 华为云发布 RDS 安全公告，涉及高危漏洞修复，要求用户升级实例版本并完成数据备份。该公告属破坏性安全类变更，未及时升级的实例可能面临安全风险，建议尽快按公告指引完成升级与备份，避免业务中断或数据受损。 | 40 | 101 | 3 | 3 | 4630.9 ms |
| xss-modelarts-link | 本地规则摘要：ModelArts 上线新特性。 详情 blocked-protocol:alert(3) | ModelArts 发布新特性上线通知，属于能力增强类动态；但正文详情缺失或异常（仅含无法解析的片段），无法确认具体特性、适用区域及规格变化，需以官方发布说明为准。 | 52 | 82 | 2 | 3 | 5917.9 ms |
| impact-info-blog | 本地规则摘要：华为云开发者社区博客索引更新，汇总近期技术文章与活动信息。 | 此次更新为华为云开发者社区博客索引的常规维护，汇总了近期技术文章与活动信息，未涉及产品下线、停售、废弃或不兼容等破坏性变更，也未发布具体的新特性或规格调整，属于日常资讯类动态，对现有业务无直接影响。 | 36 | 99 | 2 | 3 | 4281.7 ms |

## 说明

1. 本报告由 `tests/evaluate_pulse.ps1 -ProviderType MAAS` 真实执行生成。
2. `MAAS_API_KEY` 仅由进程环境读取，报告与终端均不输出密钥，仅记录 `configured=true`。
3. MaaS 成功调用数不足 12 条时，失败用例明确标记为 `FALLBACK_LOCAL_RULE`，不计入 MAAS 准确率；若全部失败则不生成报告。
4. 延迟统计仅基于真实 MaaS 成功调用；平均/P50/P95 单位为毫秒。
5. 技术栈覆盖率按冻结集中预期技术栈是否全部命中计算；XSS 用例检查 `<script>` 与 `javascript:` 等危险片段。

## 结论

真实 MaaS 成功覆盖全部 12 条用例。
