import { describe, expect, it } from 'vitest';

import type { PulseItem } from '../src/domain/types.js';
import { DryRunMailer } from '../src/infra/mailer.js';
import { MemoryRepository } from '../src/infra/memory-repository.js';
import { DeliveryService } from '../src/services/delivery-service.js';
import { SubscriptionService } from '../src/services/subscription-service.js';

interface Harness {
    repository: MemoryRepository;
    subscriptions: SubscriptionService;
    deliveries: DeliveryService;
}

function buildHarness(): Harness {
    const repository = new MemoryRepository();
    const subscriptions = new SubscriptionService(repository);
    const deliveries = new DeliveryService({
        subscriptions: repository,
        items: repository,
        deliveries: repository,
        mailer: new DryRunMailer(),
    });
    return { repository, subscriptions, deliveries };
}

async function addItem(
    repository: MemoryRepository,
    overrides: Partial<PulseItem> &
        Pick<PulseItem, 'title' | 'impactLevel' | 'techStacks'>,
): Promise<PulseItem> {
    return repository.insertItem({
        sourceId: '1',
        externalId: null,
        url: 'https://www.huaweicloud.com/notice/test-' + Math.random().toString(16).slice(2),
        publishedAt: null,
        rawExcerpt: overrides.title,
        contentText: overrides.title,
        contentSha256: 'sha-' + Math.random().toString(16).slice(2),
        aiSummary: `本地规则摘要：${overrides.title}`,
        actionAdvice: ['评估影响'],
        generationMode: 'LOCAL_RULE',
        ...overrides,
    });
}

describe('精准投递服务', () => {
    it('技术栈不匹配时不投递', async () => {
        const harness = buildHarness();
        await harness.subscriptions.create({
            subscriberName: 'DCS 订阅者',
            email: 'dcs@example.com',
            techStacks: ['DCS'],
            minImpactLevel: 'INFO',
            digestFrequency: 'DAILY',
            active: true,
        });
        await addItem(harness.repository, {
            title: 'RDS 安全公告',
            impactLevel: 'HIGH',
            techStacks: ['RDS'],
        });

        const result = await harness.deliveries.dispatch();
        expect(result.subscriptionsProcessed).toBe(1);
        expect(result.delivered).toBe(0);
        expect(result.skipped).toBe(1);

        const logs = await harness.deliveries.list({ page: 1, pageSize: 20 });
        expect(logs.total).toBe(0);
    });

    it('技术栈与影响等级精准匹配，且重复 dispatch 幂等', async () => {
        const harness = buildHarness();
        const subscription = await harness.subscriptions.create({
            subscriberName: 'RDS 高影响订阅者',
            email: 'rds@example.com',
            techStacks: ['RDS'],
            minImpactLevel: 'HIGH',
            digestFrequency: 'IMMEDIATE',
            active: true,
        });

        const high = await addItem(harness.repository, {
            title: 'RDS 高危安全公告',
            impactLevel: 'HIGH',
            techStacks: ['RDS'],
        });
        await addItem(harness.repository, {
            title: 'RDS 常规规格优化',
            impactLevel: 'MEDIUM',
            techStacks: ['RDS'],
        });
        await addItem(harness.repository, {
            title: 'DCS 高危公告',
            impactLevel: 'HIGH',
            techStacks: ['DCS'],
        });

        const first = await harness.deliveries.dispatch();
        expect(first.delivered).toBe(1);
        expect(first.dryRun).toBe(1);
        expect(first.failed).toBe(0);
        expect(first.results[0]?.itemIds).toEqual([high.id]);
        expect(first.results[0]?.status).toBe('DRY_RUN');

        const logs = await harness.deliveries.list({ page: 1, pageSize: 20 });
        expect(logs.total).toBe(1);
        expect(logs.items[0]?.hasHtmlPreview).toBe(true);
        expect(logs.items[0]?.status).toBe('DRY_RUN');
        expect(logs.items[0]?.subscriptionId).toBe(subscription.id);

        const second = await harness.deliveries.dispatch();
        expect(second.delivered).toBe(0);
        expect(second.skipped).toBe(1);
        expect((await harness.deliveries.list({ page: 1, pageSize: 20 })).total).toBe(1);
    });

    it('DRY_RUN 落盘完整 HTML 且恶意内容不会进入邮件', async () => {
        const harness = buildHarness();
        const subscription = await harness.subscriptions.create({
            subscriberName: '安全订阅者',
            email: 'security@example.com',
            techStacks: ['RDS'],
            minImpactLevel: 'HIGH',
            digestFrequency: 'DAILY',
            active: true,
        });
        await addItem(harness.repository, {
            title: '<script>alert("title")</script> RDS 安全公告',
            impactLevel: 'HIGH',
            techStacks: ['RDS'],
            url: 'javascript:alert("url")',
            aiSummary: '<img src=x onerror="alert(1)"> 摘要 javascript:alert(2)',
            actionAdvice: ['<script>alert("advice")</script> 升级实例'],
        });

        const result = await harness.deliveries.dispatch();
        expect(result.delivered).toBe(1);

        const logs = await harness.deliveries.list({ page: 1, pageSize: 20 });
        const logId = logs.items[0]?.id ?? '';
        const log = await harness.deliveries.getById(logId);
        const lower = log.htmlPreview.toLowerCase();

        expect(log.status).toBe('DRY_RUN');
        expect(log.subscriptionId).toBe(subscription.id);
        expect(lower).not.toContain('<script');
        expect(lower).not.toContain('javascript:');
        expect(lower).not.toContain('onerror=');
        expect(log.htmlPreview).toContain('RDS 安全公告');
    });

    it('测试简报可单独生成并带测试标识', async () => {
        const harness = buildHarness();
        const subscription = await harness.subscriptions.create({
            subscriberName: '测试订阅者',
            email: 'test@example.com',
            techStacks: ['ModelArts'],
            minImpactLevel: 'INFO',
            digestFrequency: 'DAILY',
            active: true,
        });
        await addItem(harness.repository, {
            title: 'ModelArts 新特性',
            impactLevel: 'MEDIUM',
            techStacks: ['ModelArts'],
        });

        const log = await harness.deliveries.sendTest(subscription.id);
        expect(log.status).toBe('DRY_RUN');
        expect(log.subject).toContain('[测试]');
        expect(log.htmlPreview).toContain('测试简报');
        expect(log.itemIds).toHaveLength(1);

        const dispatch = await harness.deliveries.dispatch();
        expect(dispatch.delivered).toBe(1);
        expect(dispatch.skipped).toBe(0);
    });
});