import { randomUUID } from 'node:crypto';

import {
    buildDedupKey,
    buildLockKey,
    buildRateLimitKey,
    ITEM_CACHE_PREFIX,
} from '../domain/cache-keys.js';
import type {
    CacheHealth,
    LockHandle,
    PulseCache,
    RateLimitResult,
} from '../domain/ports.js';
import type { ItemPage } from '../domain/types.js';

interface CacheEntry {
    value: string;
    expiresAt: number;
}

export interface MemoryCacheOptions {
    enabled?: boolean;
    mode?: 'DISABLED' | 'DEGRADED_MEMORY';
    bound?: number;
    now?: () => number;
}

/**
 * 有界内存缓存：REDIS_ENABLED=false 时的默认实现，也是 Redis 异常时的降级后备。
 * 上限默认 5000 条，写入与读取前都会清理过期键并驱逐最旧条目。
 */
export class MemoryPulseCache implements PulseCache {
    private readonly entries = new Map<string, CacheEntry>();
    private readonly enabled: boolean;
    private readonly mode: 'DISABLED' | 'DEGRADED_MEMORY';
    private readonly bound: number;
    private readonly now: () => number;

    constructor(options: MemoryCacheOptions = {}) {
        this.enabled = options.enabled ?? false;
        this.mode = options.mode ?? (this.enabled ? 'DEGRADED_MEMORY' : 'DISABLED');
        this.bound = Math.max(1, options.bound ?? 5000);
        this.now = options.now ?? Date.now;
    }

    get size(): number {
        this.prune();
        return this.entries.size;
    }

    private prune(): void {
        const current = this.now();
        for (const [key, entry] of this.entries) {
            if (entry.expiresAt <= current) {
                this.entries.delete(key);
            }
        }
        while (this.entries.size > this.bound) {
            const oldest = this.entries.keys().next().value as string | undefined;
            if (oldest === undefined) {
                break;
            }
            this.entries.delete(oldest);
        }
    }

    private read(key: string): string | null {
        this.prune();
        const entry = this.entries.get(key);
        if (!entry || entry.expiresAt <= this.now()) {
            if (entry) {
                this.entries.delete(key);
            }
            return null;
        }
        return entry.value;
    }

    private write(key: string, value: string, ttlMs: number): void {
        this.prune();
        this.entries.delete(key);
        this.entries.set(key, {
            value,
            expiresAt: this.now() + Math.max(1, ttlMs),
        });
        this.prune();
    }

    async getItemPage(cacheKey: string): Promise<ItemPage | null> {
        const raw = this.read(cacheKey);
        if (raw === null) {
            return null;
        }
        try {
            const parsed: unknown = JSON.parse(raw);
            if (
                typeof parsed === 'object' &&
                parsed !== null &&
                Array.isArray((parsed as { items?: unknown }).items)
            ) {
                return parsed as ItemPage;
            }
        } catch {
            return null;
        }
        return null;
    }

    async setItemPage(cacheKey: string, page: ItemPage, ttlSeconds: number): Promise<void> {
        this.write(cacheKey, JSON.stringify(page), ttlSeconds * 1000);
    }

    async invalidateItemCaches(): Promise<number> {
        this.prune();
        let deleted = 0;
        for (const key of [...this.entries.keys()]) {
            if (key.startsWith(ITEM_CACHE_PREFIX)) {
                this.entries.delete(key);
                deleted += 1;
            }
        }
        return deleted;
    }

    async isDuplicate(contentSha256: string): Promise<boolean> {
        return this.read(buildDedupKey(contentSha256)) !== null;
    }

    async rememberFingerprint(contentSha256: string, ttlSeconds: number): Promise<void> {
        this.write(buildDedupKey(contentSha256), '1', ttlSeconds * 1000);
    }

    async acquireRateLimit(scope: string, ttlSeconds: number): Promise<RateLimitResult> {
        if (ttlSeconds <= 0) {
            return { allowed: true, retryAfterSeconds: 0 };
        }
        const key = buildRateLimitKey(scope);
        const existing = this.read(key);
        if (existing !== null) {
            return {
                allowed: false,
                retryAfterSeconds: Math.max(1, ttlSeconds),
            };
        }
        this.write(key, '1', ttlSeconds * 1000);
        return { allowed: true, retryAfterSeconds: 0 };
    }

    async acquireLock(scope: string, ttlMs: number): Promise<LockHandle | null> {
        const key = buildLockKey(scope);
        if (this.read(key) !== null) {
            return null;
        }
        const token = randomUUID();
        this.write(key, token, ttlMs);
        return { key, token, ttlMs };
    }

    async releaseLock(handle: LockHandle): Promise<boolean> {
        if (this.read(handle.key) !== handle.token) {
            return false;
        }
        this.entries.delete(handle.key);
        return true;
    }

    async health(): Promise<CacheHealth> {
        return {
            enabled: this.enabled,
            mode: this.mode,
            connected: false,
            bound: this.bound,
        };
    }

    async close(): Promise<void> {
        this.entries.clear();
    }
}