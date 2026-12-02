import { describe, expect, it } from 'vitest';

import { escapeHtml, renderDigestEmail } from '../src/domain/email.js';
import type { PulseItem, SnapshotDiff, Subscription } from '../src/domain/types.js';

function makeSubscription(overrides: Partial<Subscription> = {}): Subscription {
    return {
        id: '10',
        subscriberName: '安全测试订阅者',
        email: 'dev@example.com',
        techStacks: ['RDS'],
        minImpactLevel: 'HIGH',
        digestFrequency: 'DAILY',
        active: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...overrides,
    };
}

function makeItem(overrides: Partial<PulseItem> = {}): PulseItem {
    return {
        id: '1',
        sourceId: '1',
        externalId: null,
        title: '华为云 RDS 安全公告',
        url: 'https://www.huaweicloud.com/notice/rds',
        publishedAt: null,
        rawExcerpt: '',
        contentText: '',
        contentSha256: 'sha-1',
        impactLevel: 'HIGH',
        techStacks: ['RDS'],
        aiSummary: '本地规则摘要：RDS 高危漏洞。',
        actionAdvice: ['升级实例版本'],
        generationMode: 'LOCAL_RULE',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...overrides,
    };
}

describe('HTML 邮件简报安全渲染', () => {
    it('escapeHtml 转义所有 HTML 危险字符', () => {
        const escaped = escapeHtml('<img src=x onerror="alert(1)">&\'');
        expect(escaped).toContain('&lt;img');
        expect(escaped).toContain('&quot;');
        expect(escaped).toContain('&#39;');
        expect(escaped).toContain('&amp;');
        expect(escaped).not.toContain('<img');
    });

    it('恶意标题、摘要、建议、Diff 与 javascript: 链接全部被清洗', () => {
        const maliciousItem = makeItem({
            title: '<script>alert("title")</script> RDS 安全公告',
            url: 'javascript:alert("url")',
            aiSummary:
                '<img src=x onerror="alert(1)"> RDS 摘要 javascript:alert(2)',
            actionAdvice: [
                '<script>alert("advice")</script> 升级实例',
                '清理 onerror="alert(4)" 配置',
            ],
        });
        const diff: SnapshotDiff = {
            id: 'd1',
            itemId: '1',
            sourceUrl: 'https://www.huaweicloud.com/notice/rds',
            prevSha256: 'prev',
            currSha256: 'curr',
            diffSummary: '<script>alert("diff")</script> 变更',
            addedLines: ['<script>alert("added")</script>'],
            removedLines: ['javascript:alert("removed")'],
            detectedAt: '2026-12-02T00:00:00.000Z',
        };

        const rendered = renderDigestEmail({
            subscription: makeSubscription(),
            items: [maliciousItem],
            diffs: [diff],
            deliveryMode: 'DRY_RUN',
            generatedAt: new Date('2026-12-02T00:00:00.000Z'),
        });
        const html = rendered.html.toLowerCase();
        const text = rendered.text.toLowerCase();

        expect(html).not.toContain('<script');
        expect(html).not.toContain('javascript:');
        expect(html).not.toContain('onerror=');
        expect(html).not.toContain('href="javascript');
        expect(text).not.toContain('<script');
        expect(text).not.toContain('javascript:');
        expect(rendered.subject).not.toMatch(/[\r\n]/);
    });

    it('合法 https 链接保留且危险链接被丢弃', () => {
        const safeItem = makeItem({
            id: 'safe',
            title: 'RDS 安全公告',
            url: 'https://www.huaweicloud.com/notice/safe',
        });
        const unsafeItem = makeItem({
            id: 'unsafe',
            title: '恶意链接 <script>alert(1)</script>',
            url: 'javascript:alert(1)',
        });

        const rendered = renderDigestEmail({
            subscription: makeSubscription(),
            items: [safeItem, unsafeItem],
            diffs: [],
            deliveryMode: 'DRY_RUN',
            generatedAt: new Date('2026-12-02T00:00:00.000Z'),
        });

        expect(rendered.html).toContain('https://www.huaweicloud.com/notice/safe');
        expect(rendered.html).toContain('href="https://www.huaweicloud.com/notice/safe"');
        expect(rendered.html.toLowerCase()).not.toContain('javascript:');
        expect(rendered.html.toLowerCase()).not.toContain('<script');
    });

    it('测试简报带明确标识且保持 DRY_RUN 预览', () => {
        const rendered = renderDigestEmail({
            subscription: makeSubscription(),
            items: [makeItem()],
            diffs: [],
            deliveryMode: 'DRY_RUN',
            generatedAt: new Date('2026-12-02T00:00:00.000Z'),
            isTest: true,
        });

        expect(rendered.subject).toContain('[测试]');
        expect(rendered.html).toContain('测试简报');
        expect(rendered.html).toContain('DRY_RUN');
    });
});