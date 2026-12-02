import { describe, expect, it } from 'vitest';

import type { PulseItem } from '../src/domain/types.js';
import { LocalIntelligence } from '../src/infra/local-intelligence.js';
import {
    createIntelligence,
    MaasIntelligence,
    type MaasOptions,
} from '../src/infra/maas-client.js';

const OPTIONS: MaasOptions = {
    endpointUrl: 'https://maas.invalid/v1/chat/completions',
    apiKey: 'unit-test-placeholder',
    model: 'test-model',
    timeoutMs: 1000,
};

function makeItem(
    overrides: Partial<PulseItem> & Pick<PulseItem, 'id' | 'title' | 'url'>,
): PulseItem {
    return {
        sourceId: '1',
        externalId: null,
        publishedAt: null,
        rawExcerpt: '',
        contentText: '华为云 RDS 安全公告',
        contentSha256: `sha-${overrides.id}`,
        impactLevel: 'HIGH',
        techStacks: ['RDS'],
        aiSummary: '本地规则摘要：RDS 安全公告',
        actionAdvice: ['升级实例'],
        generationMode: 'LOCAL_RULE',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...overrides,
    };
}

function chatResponse(content: string): typeof fetch {
    return async () =>
        new Response(
            JSON.stringify({ choices: [{ message: { content } }] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
        );
}

const FAILING_FETCH: typeof fetch = async () => {
    throw new Error('MaaS network timeout');
};

describe('华为云 MaaS 智能分析', () => {
    it('解析 MaaS JSON 响应并清洗输出中的 XSS 片段', async () => {
        const payload = JSON.stringify({
            impactLevel: 'HIGH',
            techStacks: ['RDS', 'UNKNOWN'],
            aiSummary: 'RDS 高危漏洞 <script>alert(1)</script> 需要尽快升级。',
            actionAdvice: ['升级实例版本', '完成数据备份', '关注修复窗口'],
        });
        const client = new MaasIntelligence(
            OPTIONS,
            new LocalIntelligence(),
            chatResponse(payload),
        );

        const result = await client.analyze({
            title: '华为云 RDS 安全公告',
            content: '修复高危漏洞，建议尽快升级实例。',
            defaultStacks: ['RDS'],
        });

        expect(result.generationMode).toBe('MAAS');
        expect(result.impactLevel).toBe('HIGH');
        expect(result.techStacks).toEqual(['RDS']);
        expect(result.actionAdvice).toHaveLength(3);
        expect(result.aiSummary.toLowerCase()).not.toContain('<script');
        expect(result.aiSummary.toLowerCase()).not.toContain('javascript:');
    });

    it('请求失败或超时时平滑降级为 LOCAL_RULE', async () => {
        const client = new MaasIntelligence(
            OPTIONS,
            new LocalIntelligence(),
            FAILING_FETCH,
        );

        const result = await client.analyze({
            title: '华为云 RDS 安全公告',
            content: '修复高危漏洞，建议尽快升级实例。',
            defaultStacks: ['RDS'],
        });

        expect(result.generationMode).toBe('LOCAL_RULE');
        expect(result.impactLevel).toBe('HIGH');
        expect(result.techStacks).toContain('RDS');
    });

    it('MaaS 返回非法 JSON 时降级 LOCAL_RULE', async () => {
        const client = new MaasIntelligence(
            OPTIONS,
            new LocalIntelligence(),
            chatResponse('这不是合法 JSON'),
        );

        const result = await client.analyze({
            title: 'ModelArts 上线新特性',
            content: 'ModelArts 上线模型推理新特性，支持新规格。',
            defaultStacks: ['ModelArts'],
        });

        expect(result.generationMode).toBe('LOCAL_RULE');
        expect(result.impactLevel).toBe('MEDIUM');
        expect(result.techStacks).toContain('ModelArts');
    });

    it('问答成功时解析引用并对非法引用做安全过滤', async () => {
        const item = makeItem({
            id: '1',
            title: '华为云 RDS 安全公告',
            url: 'https://www.huaweicloud.com/notice/rds',
        });
        const unsafeItem = makeItem({
            id: '2',
            title: '恶意链接',
            url: 'javascript:alert(1)',
        });
        const client = new MaasIntelligence(
            OPTIONS,
            new LocalIntelligence(),
            chatResponse(
                JSON.stringify({
                    answer: '建议优先查看 RDS 安全公告。',
                    citationIds: ['1', '2'],
                }),
            ),
        );

        const result = await client.answer({
            question: '最近 RDS 有什么重大变更？',
            items: [item, unsafeItem],
        });

        expect(result.generationMode).toBe('MAAS');
        expect(result.citations).toHaveLength(1);
        expect(result.citations[0]?.id).toBe('1');
        expect(result.citations[0]?.url.startsWith('https://')).toBe(true);
    });

    it('问答失败时回退本地规则并给出确定性引用', async () => {
        const item = makeItem({
            id: '1',
            title: '华为云 RDS 安全公告',
            url: 'https://www.huaweicloud.com/notice/rds',
        });
        const client = new MaasIntelligence(
            OPTIONS,
            new LocalIntelligence(),
            FAILING_FETCH,
        );

        const result = await client.answer({
            question: '最近 RDS 有什么重大变更？',
            items: [item],
        });

        expect(result.generationMode).toBe('LOCAL_RULE');
        expect(result.citations).toHaveLength(1);
        expect(result.answer).toContain('LOCAL_RULE');
    });
});

describe('智能分析工厂 NONE 模式', () => {
    it('NONE 模式不发起任何网络请求', async () => {
        let called = 0;
        const fetchImpl: typeof fetch = async () => {
            called += 1;
            return new Response('{}', { status: 200 });
        };
        const intelligence = createIntelligence(
            {
                providerType: 'NONE',
                endpointUrl: OPTIONS.endpointUrl,
                apiKey: null,
                model: OPTIONS.model,
                timeoutMs: OPTIONS.timeoutMs,
            },
            { fetchImpl },
        );

        const result = await intelligence.analyze({
            title: '华为云 RDS 安全公告',
            content: '修复高危漏洞。',
            defaultStacks: ['RDS'],
        });

        expect(intelligence.mode).toBe('LOCAL_RULE');
        expect(result.generationMode).toBe('LOCAL_RULE');
        expect(called).toBe(0);
    });

    it('MAAS 模式在具备 API Key 时启用远程客户端', () => {
        const intelligence = createIntelligence(
            {
                providerType: 'MAAS',
                endpointUrl: OPTIONS.endpointUrl,
                apiKey: OPTIONS.apiKey,
                model: OPTIONS.model,
                timeoutMs: OPTIONS.timeoutMs,
            },
            { fetchImpl: FAILING_FETCH },
        );

        expect(intelligence.mode).toBe('MAAS');
    });
});