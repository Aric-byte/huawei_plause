import { describe, expect, it } from 'vitest';

import {
    buildDeliveryDedupKey,
    buildTestDedupKey,
    filterDeliverableItems,
    matchesSubscription,
    matchesSubscriptionProfile,
} from '../src/domain/subscription.js';
import type { PulseItem, Subscription } from '../src/domain/types.js';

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
        aiSummary: '本地规则摘要',
        actionAdvice: [],
        generationMode: 'LOCAL_RULE',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...overrides,
    };
}

function makeSubscription(overrides: Partial<Subscription> = {}): Subscription {
    return {
        id: '10',
        subscriberName: '测试订阅者',
        email: 'dev@example.com',
        techStacks: ['RDS'],
        minImpactLevel: 'MEDIUM',
        digestFrequency: 'DAILY',
        active: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        ...overrides,
    };
}

describe('订阅画像精准匹配', () => {
    it('按技术栈交集与最低影响等级过滤', () => {
        const item = makeItem();
        expect(matchesSubscriptionProfile(item, makeSubscription())).toBe(true);
        expect(
            matchesSubscriptionProfile(item, makeSubscription({ techStacks: ['DCS'] })),
        ).toBe(false);
        expect(
            matchesSubscriptionProfile(item, makeSubscription({ minImpactLevel: 'HIGH' })),
        ).toBe(true);
        expect(
            matchesSubscriptionProfile(
                makeItem({ impactLevel: 'MEDIUM' }),
                makeSubscription({ minImpactLevel: 'HIGH' }),
            ),
        ).toBe(false);
        expect(
            matchesSubscriptionProfile(
                makeItem({ impactLevel: 'INFO' }),
                makeSubscription({ minImpactLevel: 'INFO' }),
            ),
        ).toBe(true);
    });

    it('空技术栈表示关注全部技术栈', () => {
        expect(
            matchesSubscriptionProfile(makeItem(), makeSubscription({ techStacks: [] })),
        ).toBe(true);
    });

    it('停用订阅不参与匹配', () => {
        expect(
            matchesSubscription(makeItem(), makeSubscription({ active: false })),
        ).toBe(false);
    });

    it('已投递动态会被过滤，避免重复推送', () => {
        const itemA = makeItem({ id: 'a' });
        const itemB = makeItem({ id: 'b', title: 'ModelArts 新特性', techStacks: ['ModelArts'] });
        const matched = filterDeliverableItems(
            [itemA, itemB],
            makeSubscription({ techStacks: ['RDS', 'ModelArts'] }),
            new Set(['a']),
        );
        expect(matched.map((item) => item.id)).toEqual(['b']);
    });
});

describe('投递去重 Key', () => {
    it('同一订阅同一组动态稳定且与顺序无关', () => {
        expect(buildDeliveryDedupKey('10', ['a', 'b'])).toBe(
            buildDeliveryDedupKey('10', ['b', 'a']),
        );
    });

    it('不同订阅或不同动态生成不同 Key', () => {
        expect(buildDeliveryDedupKey('10', ['a'])).not.toBe(
            buildDeliveryDedupKey('11', ['a']),
        );
        expect(buildDeliveryDedupKey('10', ['a'])).not.toBe(
            buildDeliveryDedupKey('10', ['b']),
        );
        expect(buildTestDedupKey('10', 'seed-1')).not.toBe(
            buildTestDedupKey('10', 'seed-2'),
        );
    });
});