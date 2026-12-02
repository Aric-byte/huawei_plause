import { describe, expect, it } from 'vitest';

import { analyzeContent } from '../src/domain/analysis.js';
import { buildLocalAnswer } from '../src/domain/ask.js';
import { sanitizeExternalText } from '../src/domain/sanitize.js';
import type { PulseItem } from '../src/domain/types.js';

function makeItem(overrides: Partial<PulseItem> & Pick<PulseItem, 'id' | 'title' | 'url'>): PulseItem {
    return {
        sourceId: '1',
        externalId: null,
        publishedAt: null,
        rawExcerpt: '',
        contentText: '',
        contentSha256: 'sha',
        impactLevel: 'INFO',
        techStacks: [],
        aiSummary: '',
        actionAdvice: [],
        generationMode: 'LOCAL_RULE',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...overrides,
    };
}

describe('XSS 安全清洗', () => {
    it('移除 script/style、标签、javascript: 与遗留事件处理器', () => {
        const input =
            '<p>正文内容</p><script>alert("xss")</script>' +
            '<style>body{}</style><img src="x" onerror="alert(1)">' +
            '<a href="javascript:alert(2)">链接</a>' +
            ' 另见 javascript:alert(3) 与 data:text/html,<script>alert(4)</script>';

        const output = sanitizeExternalText(input).toLowerCase();
        expect(output).not.toContain('<script');
        expect(output).not.toContain('<style');
        expect(output).not.toContain('javascript:');
        expect(output).not.toContain('onerror=');
        expect(output).not.toContain('data:text/html');
    });

    it('解码后的实体脚本标签同样被清洗', () => {
        const output = sanitizeExternalText(
            '&lt;script&gt;alert(1)&lt;/script&gt; RDS 安全公告',
        ).toLowerCase();

        expect(output).not.toContain('<script');
        expect(output).not.toContain('</script');
        expect(output).toContain('rds 安全公告');
    });

    it('本地分析摘要与行动建议不含可执行标记', () => {
        const analysis = analyzeContent({
            title: 'RDS 安全公告 <script>alert(1)</script>',
            content:
                '<p>修复高危漏洞。</p><script>alert(2)</script>' +
                '<a href="javascript:alert(3)">查看</a>',
            defaultStacks: ['RDS'],
        });

        const output = `${analysis.aiSummary} ${analysis.actionAdvice.join(' ')}`.toLowerCase();
        expect(output).not.toContain('<script');
        expect(output).not.toContain('javascript:');
        expect(analysis.impactLevel).toBe('HIGH');
        expect(analysis.techStacks).toContain('RDS');
    });

    it('本地问答过滤不安全 URL 并清洗标题', () => {
        const items = [
            makeItem({
                id: 'safe',
                title: 'RDS 安全公告 <script>alert(1)</script>',
                url: 'https://www.huaweicloud.com/notice/safe',
                impactLevel: 'HIGH',
                techStacks: ['RDS'],
                aiSummary: '本地规则摘要：RDS 高危漏洞 javascript:alert(2)',
            }),
            makeItem({
                id: 'unsafe',
                title: '恶意链接',
                url: 'javascript:alert(3)',
                impactLevel: 'HIGH',
                techStacks: ['RDS'],
            }),
        ];

        const answer = buildLocalAnswer('最近 RDS 安全公告有什么变更？', items);
        expect(answer.citations).toHaveLength(1);
        expect(answer.citations[0]?.id).toBe('safe');
        expect(answer.citations[0]?.url.startsWith('https://')).toBe(true);
        expect(answer.answer.toLowerCase()).not.toContain('<script');
        expect(answer.answer.toLowerCase()).not.toContain('javascript:');
    });
});