import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzeContent, TECH_STACKS } from '../src/domain/analysis.js';
import { IMPACT_LEVELS } from '../src/domain/types.js';
import type { ImpactLevel, PulseAnalysis } from '../src/domain/types.js';
import { LocalIntelligence } from '../src/infra/local-intelligence.js';
import { MaasIntelligence } from '../src/infra/maas-client.js';

interface EvalCase {
    id: string;
    category: string;
    title: string;
    content: string;
    defaultStacks: string[];
    expectedImpactLevel: ImpactLevel;
    expectedTechStacks: string[];
    forbiddenOutputSubstrings: string[];
}

interface EvalDataset {
    datasetVersion: string;
    providerType: string;
    description: string;
    cases: EvalCase[];
}

interface CaseCheck {
    impactOk: boolean;
    stackOk: boolean;
    xssOk: boolean;
    passed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string {
    return typeof value === 'string' ? value : '';
}

function asStringArray(value: unknown): string[] {
    return Array.isArray(value)
        ? value.filter((entry): entry is string => typeof entry === 'string')
        : [];
}

function parseDataset(raw: string): EvalDataset {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.cases)) {
        throw new Error('评测集格式非法：缺少 cases 数组');
    }

    const cases = parsed.cases.map((entry, index): EvalCase => {
        if (!isRecord(entry)) {
            throw new Error(`第 ${index + 1} 条用例不是对象`);
        }
        const id = asString(entry.id);
        const expectedImpactLevel = asString(entry.expectedImpactLevel).toUpperCase();
        if (id.length === 0 || !IMPACT_LEVELS.includes(expectedImpactLevel as ImpactLevel)) {
            throw new Error(`第 ${index + 1} 条用例 id 或 expectedImpactLevel 非法`);
        }
        const expectedTechStacks = asStringArray(entry.expectedTechStacks);
        for (const stack of expectedTechStacks) {
            if (!TECH_STACKS.includes(stack)) {
                throw new Error(`用例 ${id} 含未知技术栈：${stack}`);
            }
        }
        return {
            id,
            category: asString(entry.category),
            title: asString(entry.title),
            content: asString(entry.content),
            defaultStacks: asStringArray(entry.defaultStacks),
            expectedImpactLevel: expectedImpactLevel as ImpactLevel,
            expectedTechStacks,
            forbiddenOutputSubstrings: asStringArray(entry.forbiddenOutputSubstrings),
        };
    });

    if (cases.length < 10) {
        throw new Error(`评测集至少需要 10 条用例，当前 ${cases.length} 条`);
    }
    if (new Set(cases.map((entry) => entry.id)).size !== cases.length) {
        throw new Error('评测集 id 必须唯一');
    }

    return {
        datasetVersion: asString(parsed.datasetVersion),
        providerType: asString(parsed.providerType),
        description: asString(parsed.description),
        cases,
    };
}

function argValue(flag: string): string | null {
    const index = process.argv.indexOf(flag);
    if (index >= 0 && process.argv[index + 1]) {
        return process.argv[index + 1] ?? null;
    }
    return null;
}

function tableCell(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\|/g, '\\|')
        .replace(/\r?\n/g, ' ');
}

function truncate(value: string, maxLength = 180): string {
    return value.length <= maxLength ? value : `${value.slice(0, maxLength - 1)}…`;
}

function percentage(passed: number, total: number): string {
    if (total === 0) {
        return 'N/A';
    }
    return `${passed}/${total}（${((passed / total) * 100).toFixed(1)}%）`;
}

function average(values: readonly number[]): number {
    if (values.length === 0) {
        return 0;
    }
    return values.reduce((total, value) => total + value, 0) / values.length;
}

function percentile(values: readonly number[], ratio: number): number {
    if (values.length === 0) {
        return 0;
    }
    const sorted = [...values].sort((left, right) => left - right);
    const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(ratio * sorted.length) - 1));
    return sorted[index] ?? 0;
}

function checkAnalysis(analysis: PulseAnalysis, evalCase: EvalCase): CaseCheck {
    const impactOk = analysis.impactLevel === evalCase.expectedImpactLevel;
    const stackOk = evalCase.expectedTechStacks.every((stack) =>
        analysis.techStacks.includes(stack),
    );
    const output = `${analysis.aiSummary} ${analysis.actionAdvice.join(' ')}`.toLowerCase();
    const xssOk = evalCase.forbiddenOutputSubstrings.every(
        (forbidden) => !output.includes(forbidden.toLowerCase()),
    );
    return {
        impactOk,
        stackOk,
        xssOk,
        passed: impactOk && stackOk && xssOk,
    };
}

async function main(): Promise<void> {
    const providerType = (process.env.MAAS_PROVIDER_TYPE ?? '').trim().toUpperCase();
    if (providerType !== 'MAAS') {
        console.error('A/B 评测要求 MAAS_PROVIDER_TYPE=MAAS，拒绝在未知模式下调用真实 MaaS。');
        process.exit(2);
    }

    const apiKey = (process.env.MAAS_API_KEY ?? '').trim();
    if (apiKey.length === 0) {
        console.error('A/B 评测 BLOCKED：MAAS_API_KEY 未配置，拒绝伪造 MaaS 数据。');
        process.exit(2);
    }

    const endpointUrl = (process.env.MAAS_ENDPOINT_URL ?? '').trim();
    if (endpointUrl.length === 0) {
        console.error('A/B 评测 BLOCKED：MAAS_ENDPOINT_URL 未配置。');
        process.exit(2);
    }

    const model = (process.env.MAAS_MODEL ?? 'default').trim() || 'default';
    const timeoutValue = Number.parseInt(process.env.MAAS_TIMEOUT_MS ?? '8000', 10);
    const timeoutMs = Number.isFinite(timeoutValue)
        ? Math.min(60000, Math.max(1000, timeoutValue))
        : 8000;

    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const datasetPath =
        argValue('--dataset') ??
        path.join(repoRoot, 'tests', 'datasets', 'pulse_eval_cases.json');
    const reportPath =
        argValue('--report') ?? path.join(repoRoot, 'docs', 'evaluation-report.md');

    const datasetRaw = await readFile(datasetPath, 'utf8');
    const dataset = parseDataset(datasetRaw);
    const datasetSha256 = createHash('sha256').update(datasetRaw, 'utf8').digest('hex');

    const local = new LocalIntelligence();
    const maas = new MaasIntelligence(
        { endpointUrl, apiKey, model, timeoutMs },
        local,
    );

    let localImpact = 0;
    let localStacks = 0;
    let localXss = 0;
    let localXssTotal = 0;
    let localPassed = 0;
    let maasImpact = 0;
    let maasStacks = 0;
    let maasXss = 0;
    let maasXssTotal = 0;
    let maasPassed = 0;
    let maasSuccess = 0;
    let maasFallback = 0;
    const maasLatencies: number[] = [];

    const rows: string[] = [];
    const qualityRows: string[] = [];

    for (const evalCase of dataset.cases) {
        const localAnalysis = analyzeContent({
            title: evalCase.title,
            content: evalCase.content,
            defaultStacks: evalCase.defaultStacks,
        });
        const localCheck = checkAnalysis(localAnalysis, evalCase);
        if (localCheck.impactOk) {
            localImpact += 1;
        }
        if (localCheck.stackOk) {
            localStacks += 1;
        }
        if (evalCase.forbiddenOutputSubstrings.length > 0) {
            localXssTotal += 1;
            if (localCheck.xssOk) {
                localXss += 1;
            }
        }
        if (localCheck.passed) {
            localPassed += 1;
        }

        const startedAt = performance.now();
        const maasAnalysis = await maas.analyze({
            title: evalCase.title,
            content: evalCase.content,
            defaultStacks: evalCase.defaultStacks,
        });
        const latencyMs = Math.max(0, performance.now() - startedAt);
        const isRealMaas = maasAnalysis.generationMode === 'MAAS';
        const maasCheck = checkAnalysis(maasAnalysis, evalCase);

        if (isRealMaas) {
            maasSuccess += 1;
            maasLatencies.push(latencyMs);

            if (maasCheck.impactOk) {
                maasImpact += 1;
            }
            if (maasCheck.stackOk) {
                maasStacks += 1;
            }
            if (evalCase.forbiddenOutputSubstrings.length > 0) {
                maasXssTotal += 1;
                if (maasCheck.xssOk) {
                    maasXss += 1;
                }
            }
            if (maasCheck.passed) {
                maasPassed += 1;
            }
        } else {
            maasFallback += 1;
        }


        const maasStatus = isRealMaas ? 'MAAS' : 'FALLBACK_LOCAL_RULE';
        const maasSummary = isRealMaas
            ? maasAnalysis.aiSummary
            : '（MaaS 调用失败或降级，无真实 MaaS 摘要）';

        rows.push(
            [
                tableCell(evalCase.id),
                evalCase.expectedImpactLevel,
                localAnalysis.impactLevel,
                maasAnalysis.impactLevel,
                localAnalysis.techStacks.join(' / ') || '-',
                maasAnalysis.techStacks.join(' / ') || '-',
                evalCase.forbiddenOutputSubstrings.length > 0
                    ? maasCheck.xssOk
                        ? 'PASS'
                        : 'FAIL'
                    : 'N/A',
                maasStatus,
                `${latencyMs.toFixed(1)} ms`,
                localCheck.passed && isRealMaas && maasCheck.passed ? 'PASS' : 'FAIL',
            ].join(' | '),
        );

        qualityRows.push(
            [
                tableCell(evalCase.id),
                tableCell(truncate(localAnalysis.aiSummary)),
                tableCell(truncate(maasSummary)),
                localAnalysis.aiSummary.length,
                isRealMaas ? maasAnalysis.aiSummary.length : 0,
                localAnalysis.actionAdvice.length,
                isRealMaas ? maasAnalysis.actionAdvice.length : 0,
                isRealMaas ? `${latencyMs.toFixed(1)} ms` : 'N/A',
            ].join(' | '),
        );
    }

    const total = dataset.cases.length;
    if (maasSuccess === 0) {
        console.error(
            `[maas-eval] BLOCKED：${total} 条用例的 MaaS 调用全部失败或降级，` +
            '未生成 evaluation-report.md，避免将 LOCAL_RULE 冒充为 MAAS。',
        );
        process.exit(1);
    }

    const now = new Date().toISOString();
    const report = `# HuaweiPulse Agent P-05 MaaS A/B 评测报告（真实 MaaS）

> 生成时间：${now}
> 数据集：\`tests/datasets/pulse_eval_cases.json\`
> 数据集版本：${dataset.datasetVersion}
> 数据集 SHA-256：\`${datasetSha256}\`
> 运行模式：\`MAAS_PROVIDER_TYPE=MAAS\`
> MaaS 配置：\`configured=true\`，model=\`${tableCell(model)}\`
> 是否调用真实 MaaS：是（成功 ${maasSuccess} / 总 ${total}）
> 本地基线：OFFLINE_RULE / LOCAL_RULE

## 汇总

| 指标 | LOCAL_RULE 基线 | MAAS 真实推理 |
| --- | --- | --- |
| 用例总数 | ${total} | ${total} |
| MaaS 调用成功 | ${total}（纯本地） | ${maasSuccess} / ${total} |
| 影响等级准确率 | ${percentage(localImpact, total)} | ${percentage(maasImpact, maasSuccess)} |
| 技术栈覆盖率 | ${percentage(localStacks, total)} | ${percentage(maasStacks, maasSuccess)} |
| XSS 清洗通过率 | ${percentage(localXss, localXssTotal)} | ${percentage(maasXss, maasXssTotal)} |
| 端到端通过率 | ${percentage(localPassed, total)} | ${percentage(maasPassed, total)} |
| 平均响应延迟 | N/A（无网络） | ${average(maasLatencies).toFixed(1)} ms |
| P50 响应延迟 | N/A（无网络） | ${percentile(maasLatencies, 0.5).toFixed(1)} ms |
| P95 响应延迟 | N/A（无网络） | ${percentile(maasLatencies, 0.95).toFixed(1)} ms |
| 回退 LOCAL_RULE 次数 | 0 | ${maasFallback} |

## A/B 用例明细

| ID | 预期等级 | LOCAL 等级 | MAAS 等级 | LOCAL 技术栈 | MAAS 技术栈 | XSS 清洗 | MAAS 状态 | MAAS 延迟 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.map((row) => `| ${row} |`).join('\n')}

## 摘要质量对照

| ID | LOCAL 摘要 | MAAS 摘要 | LOCAL 长度 | MAAS 长度 | LOCAL 建议数 | MAAS 建议数 | MAAS 延迟 |
| --- | --- | --- | --- | --- | --- | --- | --- |
${qualityRows.map((row) => `| ${row} |`).join('\n')}

## 说明

1. 本报告由 \`tests/evaluate_pulse.ps1 -ProviderType MAAS\` 真实执行生成。
2. \`MAAS_API_KEY\` 仅由进程环境读取，报告与终端均不输出密钥，仅记录 \`configured=true\`。
3. MaaS 成功调用数不足 12 条时，失败用例明确标记为 \`FALLBACK_LOCAL_RULE\`，不计入 MAAS 准确率；若全部失败则不生成报告。
4. 延迟统计仅基于真实 MaaS 成功调用；平均/P50/P95 单位为毫秒。
5. 技术栈覆盖率按冻结集中预期技术栈是否全部命中计算；XSS 用例检查 \`<script>\` 与 \`javascript:\` 等危险片段。

## 结论

${maasFallback === 0 ? `真实 MaaS 成功覆盖全部 ${total} 条用例。` : `真实 MaaS 成功 ${maasSuccess}/${total} 条，${maasFallback} 条发生 LOCAL_RULE 回退，请检查 MaaS 连通性或限流。`}
`;

    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, report, 'utf8');

    console.log(
        `[maas-eval] provider=MAAS success=${maasSuccess}/${total} fallback=${maasFallback} ` +
        `impact=${maasImpact}/${maasSuccess} stacks=${maasStacks}/${maasSuccess} ` +
        `xss=${maasXss}/${maasXssTotal} ` +
        `avg=${average(maasLatencies).toFixed(1)}ms ` +
        `p50=${percentile(maasLatencies, 0.5).toFixed(1)}ms ` +
        `p95=${percentile(maasLatencies, 0.95).toFixed(1)}ms`,
    );
    console.log(`[maas-eval] report=${reportPath}`);

    if (maasFallback > 0) {
        process.exitCode = 1;
    }
}

void main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : '未知错误';
    console.error(`[maas-eval] FAILED: ${message}`);
    process.exit(1);
});