import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { analyzeContent, TECH_STACKS } from '../src/domain/analysis.js';
import { IMPACT_LEVELS } from '../src/domain/types.js';
import type { ImpactLevel } from '../src/domain/types.js';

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
    if (asString(parsed.providerType) !== 'NONE') {
        throw new Error('评测集必须标注 providerType=NONE');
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
        providerType: 'NONE',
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
    return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function percentage(passed: number, total: number): string {
    if (total === 0) {
        return 'N/A';
    }
    return `${passed}/${total}（${((passed / total) * 100).toFixed(1)}%）`;
}

async function main(): Promise<void> {
    const providerType = process.env.MAAS_PROVIDER_TYPE ?? 'NONE';
    if (providerType !== 'NONE') {
        console.error('P-02 离线基线仅允许 MAAS_PROVIDER_TYPE=NONE，拒绝调用真实 MaaS。');
        process.exit(2);
    }

    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
    const datasetPath =
        argValue('--dataset') ??
        path.join(repoRoot, 'tests', 'datasets', 'pulse_eval_cases.json');
    const reportPath =
        argValue('--report') ??
        path.join(repoRoot, 'docs', 'evaluation-baseline-offline.md');

    const datasetRaw = await readFile(datasetPath, 'utf8');
    const dataset = parseDataset(datasetRaw);
    const datasetSha256 = createHash('sha256').update(datasetRaw, 'utf8').digest('hex');

    let impactPassed = 0;
    let stackPassed = 0;
    let xssPassed = 0;
    let xssTotal = 0;
    let modePassed = 0;
    let overallPassed = 0;
    const rows: string[] = [];

    for (const evalCase of dataset.cases) {
        const analysis = analyzeContent({
            title: evalCase.title,
            content: evalCase.content,
            defaultStacks: evalCase.defaultStacks,
        });

        const impactOk = analysis.impactLevel === evalCase.expectedImpactLevel;
        const stackOk = evalCase.expectedTechStacks.every((stack) =>
            analysis.techStacks.includes(stack),
        );
        const output = `${analysis.aiSummary} ${analysis.actionAdvice.join(' ')}`.toLowerCase();
        const xssOk = evalCase.forbiddenOutputSubstrings.every(
            (forbidden) => !output.includes(forbidden.toLowerCase()),
        );
        const modeOk = analysis.generationMode === 'LOCAL_RULE';
        const passed = impactOk && stackOk && xssOk && modeOk;

        if (impactOk) {
            impactPassed += 1;
        }
        if (stackOk) {
            stackPassed += 1;
        }
        if (evalCase.forbiddenOutputSubstrings.length > 0) {
            xssTotal += 1;
            if (xssOk) {
                xssPassed += 1;
            }
        }
        if (modeOk) {
            modePassed += 1;
        }
        if (passed) {
            overallPassed += 1;
        }

        rows.push(
            [
                tableCell(evalCase.id),
                tableCell(evalCase.category),
                evalCase.expectedImpactLevel,
                analysis.impactLevel,
                evalCase.expectedTechStacks.join(' / ') || '-',
                analysis.techStacks.join(' / ') || '-',
                evalCase.forbiddenOutputSubstrings.length > 0
                    ? xssOk
                        ? 'PASS'
                        : 'FAIL'
                    : 'N/A',
                analysis.generationMode,
                passed ? 'PASS' : 'FAIL',
            ].join(' | '),
        );
    }

    const total = dataset.cases.length;
    const report = `# HuaweiPulse Agent P-02 离线评测基线（NONE / LOCAL_RULE）

> 生成时间：${new Date().toISOString()}
> 数据集：\`tests/datasets/pulse_eval_cases.json\`
> 数据集版本：${dataset.datasetVersion}
> 数据集 SHA-256：\`${datasetSha256}\`
> 运行模式：\`MAAS_PROVIDER_TYPE=NONE\`
> 是否调用华为云 MaaS：否（0 次网络请求）
> 生成模式：\`OFFLINE_RULE / LOCAL_RULE\`

## 汇总

| 指标 | 结果 |
| --- | --- |
| 用例总数 | ${total} |
| 影响等级准确率 | ${percentage(impactPassed, total)} |
| 技术栈识别覆盖率 | ${percentage(stackPassed, total)} |
| XSS 清洗通过率 | ${percentage(xssPassed, xssTotal)} |
| generationMode=LOCAL_RULE | ${percentage(modePassed, total)} |
| 总体通过率 | ${percentage(overallPassed, total)} |

## 用例明细

| ID | 类别 | 预期等级 | 实际等级 | 预期技术栈 | 实际技术栈 | XSS 清洗 | 生成模式 | 结果 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
${rows.map((row) => `| ${row} |`).join('\n')}

## 说明

1. 本报告由 \`tests/evaluate_pulse.ps1\` 在 \`MAAS_PROVIDER_TYPE=NONE\` 下真实执行生成。
2. 所有分析结果均来自本地确定性规则引擎，明确标记为 \`LOCAL_RULE\`，未调用华为云 MaaS，未虚构云端数据。
3. XSS 用例验证 \`<script>\` 与 \`javascript:\` 等危险片段不会进入摘要或行动建议。
4. 本基线用于 P-05 真实 MaaS A/B 对照评测的离线参照。

## 结论

${overallPassed === total ? `全部 ${total} 条用例通过离线基线评测。` : `存在 ${total - overallPassed} 条未通过用例，请检查规则或评测集。`}
`;

    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, report, 'utf8');

    console.log(
        `[offline-eval] provider=NONE generationMode=LOCAL_RULE cases=${total} ` +
        `impact=${impactPassed}/${total} stacks=${stackPassed}/${total} ` +
        `xss=${xssPassed}/${xssTotal} overall=${overallPassed}/${total}`,
    );
    console.log(`[offline-eval] report=${reportPath}`);

    if (overallPassed !== total) {
        process.exitCode = 1;
    }
}

void main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : '未知错误';
    console.error(`[offline-eval] FAILED: ${message}`);
    process.exit(1);
});