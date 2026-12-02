import { TECH_STACKS } from './analysis.js';
import { sha256Hex } from './fingerprint.js';
import type { ImpactLevel, PulseItem, Subscription } from './types.js';

const IMPACT_WEIGHT: Record<ImpactLevel, number> = {
    INFO: 1,
    MEDIUM: 2,
    HIGH: 3,
};

export function normalizeEmail(email: string): string {
    return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
    const normalized = normalizeEmail(email);
    return (
        normalized.length >= 3 &&
        normalized.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
    );
}

export function isTechStack(value: string): boolean {
    return TECH_STACKS.includes(value);
}

export function normalizeTechStacks(values: readonly string[]): string[] {
    const selected = new Set(
        values
            .map((value) => value.trim())
            .filter((value) => TECH_STACKS.includes(value)),
    );
    return TECH_STACKS.filter((stack) => selected.has(stack));
}

export function impactWeight(level: ImpactLevel): number {
    return IMPACT_WEIGHT[level];
}

export interface SubscriptionProfile {
    techStacks: readonly string[];
    minImpactLevel: ImpactLevel;
}

/**
 * 技术栈交集 + 最低影响等级过滤的纯函数画像匹配。
 * techStacks 为空表示不限制技术栈。
 */
export function matchesSubscriptionProfile(
    item: PulseItem,
    profile: SubscriptionProfile,
): boolean {
    if (impactWeight(item.impactLevel) < impactWeight(profile.minImpactLevel)) {
        return false;
    }
    if (profile.techStacks.length === 0) {
        return true;
    }
    return profile.techStacks.some((stack) => item.techStacks.includes(stack));
}

export function matchesSubscription(item: PulseItem, subscription: Subscription): boolean {
    return subscription.active && matchesSubscriptionProfile(item, subscription);
}

export function filterDeliverableItems(
    items: readonly PulseItem[],
    subscription: Subscription,
    deliveredItemIds: ReadonlySet<string>,
): PulseItem[] {
    return items.filter(
        (item) =>
            !deliveredItemIds.has(item.id) && matchesSubscription(item, subscription),
    );
}

/**
 * 同一订阅者 + 同一组动态生成稳定去重 Key；动态顺序不影响结果。
 */
export function buildDeliveryDedupKey(
    subscriptionId: string,
    itemIds: readonly string[],
): string {
    const normalizedIds = [...new Set(itemIds)].sort((left, right) =>
        left.localeCompare(right),
    );
    return sha256Hex(`huaweipulse:delivery:${subscriptionId}:${normalizedIds.join(',')}`);
}

export const TEST_DEDUP_PREFIX = 'huaweipulse:delivery:test:';

export function buildTestDedupKey(subscriptionId: string, seed: string): string {
    return `${TEST_DEDUP_PREFIX}${sha256Hex(
        `huaweipulse:delivery:test:${subscriptionId}:${seed}`,
    )}`;
}

export function isTestDeliveryDedupKey(dedupKey: string): boolean {
    return dedupKey.startsWith(TEST_DEDUP_PREFIX);
}