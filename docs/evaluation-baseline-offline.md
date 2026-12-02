# HuaweiPulse Agent P-02 离线评测基线（NONE / LOCAL_RULE）

> 生成时间：2026-12-02T05:43:11.341Z
> 数据集：`tests/datasets/pulse_eval_cases.json`
> 数据集版本：1.0.0
> 数据集 SHA-256：`b888a47c950e52d47b58ac1395334f32dbd24a36d27bdb271facae7d7926270e`
> 运行模式：`MAAS_PROVIDER_TYPE=NONE`
> 是否调用华为云 MaaS：否（0 次网络请求）
> 生成模式：`OFFLINE_RULE / LOCAL_RULE`

## 汇总

| 指标 | 结果 |
| --- | --- |
| 用例总数 | 12 |
| 影响等级准确率 | 12/12（100.0%） |
| 技术栈识别覆盖率 | 12/12（100.0%） |
| XSS 清洗通过率 | 2/2（100.0%） |
| generationMode=LOCAL_RULE | 12/12（100.0%） |
| 总体通过率 | 12/12（100.0%） |

## 用例明细

| ID | 类别 | 预期等级 | 实际等级 | 预期技术栈 | 实际技术栈 | XSS 清洗 | 生成模式 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| impact-high-rds | IMPACT | HIGH | HIGH | RDS | RDS | N/A | LOCAL_RULE | PASS |
| impact-high-dcs | IMPACT | HIGH | HIGH | DCS | DCS | N/A | LOCAL_RULE | PASS |
| impact-high-opengauss | IMPACT | HIGH | HIGH | openGauss | openGauss | N/A | LOCAL_RULE | PASS |
| impact-high-codearts | IMPACT | HIGH | HIGH | CodeArts | CodeArts | N/A | LOCAL_RULE | PASS |
| impact-medium-ecs | IMPACT | MEDIUM | MEDIUM | ECS | ECS | N/A | LOCAL_RULE | PASS |
| impact-medium-modelarts | IMPACT | MEDIUM | MEDIUM | ModelArts | ModelArts | N/A | LOCAL_RULE | PASS |
| impact-medium-dcs | IMPACT | MEDIUM | MEDIUM | DCS | DCS | N/A | LOCAL_RULE | PASS |
| impact-info-ict-contest | IMPACT | INFO | INFO | ICT_CONTEST | ICT_CONTEST | N/A | LOCAL_RULE | PASS |
| impact-info-codearts | IMPACT | INFO | INFO | CodeArts | CodeArts | N/A | LOCAL_RULE | PASS |
| xss-rds-script | XSS | HIGH | HIGH | RDS | RDS | PASS | LOCAL_RULE | PASS |
| xss-modelarts-link | XSS | MEDIUM | MEDIUM | ModelArts | ModelArts | PASS | LOCAL_RULE | PASS |
| impact-info-blog | IMPACT | INFO | INFO | ModelArts | ModelArts | N/A | LOCAL_RULE | PASS |

## 说明

1. 本报告由 `tests/evaluate_pulse.ps1` 在 `MAAS_PROVIDER_TYPE=NONE` 下真实执行生成。
2. 所有分析结果均来自本地确定性规则引擎，明确标记为 `LOCAL_RULE`，未调用华为云 MaaS，未虚构云端数据。
3. XSS 用例验证 `<script>` 与 `javascript:` 等危险片段不会进入摘要或行动建议。
4. 本基线用于 P-05 真实 MaaS A/B 对照评测的离线参照。

## 结论

全部 12 条用例通过离线基线评测。
