import type { ItemQuery } from './types.js';

export const CACHE_KEY_PREFIX = 'huaweipulse:';
export const COLLECT_RATE_LIMIT_PREFIX = `${CACHE_KEY_PREFIX}collect:ratelimit`;
export const COLLECT_LOCK_PREFIX = `${CACHE_KEY_PREFIX}collect:lock`;
export const ITEM_CACHE_PREFIX = `${CACHE_KEY_PREFIX}items:`;
export const ITEM_LATEST_CACHE_PREFIX = `${ITEM_CACHE_PREFIX}latest:`;
export const DEDUP_CACHE_PREFIX = `${CACHE_KEY_PREFIX}dedup:`;

export function buildItemPageCacheKey(query: ItemQuery): string {
    return [
        `${ITEM_LATEST_CACHE_PREFIX}p${query.page}`,
        `s${query.pageSize}`,
        `i${query.impactLevel ?? 'ALL'}`,
        `t${encodeURIComponent(query.techStack ?? 'ALL')}`,
        `k${encodeURIComponent(query.keyword ?? '')}`,
    ].join(':');
}

export function buildDedupKey(contentSha256: string): string {
    return `${DEDUP_CACHE_PREFIX}${contentSha256}`;
}

export function buildRateLimitKey(scope: string): string {
    return `${COLLECT_RATE_LIMIT_PREFIX}:${scope}`;
}

export function buildLockKey(scope: string): string {
    return `${COLLECT_LOCK_PREFIX}:${scope}`;
}