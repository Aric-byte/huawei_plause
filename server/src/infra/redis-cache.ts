import { randomUUID } from 'node:crypto';

import { Redis } from 'ioredis';

import {
    buildDedupKey,
    buildLockKey,
    buildRateLimitKey,
    ITEM_CACHE_PREFIX,
} from '../domain/cache-keys.js';
import { redactSecrets } from '../domain/redact.js';
import type {
    CacheHealth,
    LockHandle,
    PulseCache,
    RateLimitResult,
} from '../domain/ports.js';
import type { ItemPage } from '../domain/types.js';

export interface RedisLike {
    connect?(): Promise<void>;
    get(key: string): Promise<string | null>;
    set(key: string, value: string, ...args: Array<string | number>): Promise<'OK' | null>;
    del(...keys: string[]): Promise<number>;
    scan(cursor: string, ...args: Array<string | number>): Promise<[string, string[]]>;
    ttl(key: string): Promise<number>;
    eval(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
    ping(): Promise<string>;
    quit(): Promise<'OK'>;
    disconnect(): void;
}

export interface RedisConnectionOptions {
    host: string;
    port: number;
    password: string | null;
    connectTimeoutMs: number;
}

export interface RedisCacheOptions {
    itemTtlSeconds: number;
    dedupTtlSeconds: number;
}

export const RELEASE_LOCK_SCRIPT = `
if redis.call('GET', KEYS[1]) == ARGV[1] then
  return redis.call('DEL', KEYS[1])
end
return 0
`;

function parseCachedPage(raw: string | null): ItemPage | null {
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

/**
 * 华为云 DCS Redis 7 缓存实现，兼容 ioredis。
 * 任一 Redis 命令超时或异常时自动切换到有界内存降级实现，接口永不向调用方抛 500。
 */
export class RedisPulseCache implements PulseCache {
    private degraded = false;
    private initialized = false;
    private warned = false;
    private closed = false;

    constructor(
        private readonly client: RedisLike,
        private readonly fallback: PulseCache,
        private readonly options: RedisCacheOptions,
    ) { }

    async init(): Promise<CacheHealth> {
        if (this.initialized) {
            return this.health();
        }
        this.initialized = true;
        try {
            if (this.client.connect) {
                await this.client.connect();
            }
            await this.client.ping();
            this.degraded = false;
        } catch (error) {
            this.markDegraded(error);
        }
        return this.health();
    }

    private markDegraded(error: unknown): void {
        if (!this.degraded && !this.closed) {
            const message = error instanceof Error ? error.message : '未知 Redis 错误';
            console.warn(`[redis] DCS Redis 不可用，自动降级为有界内存实现：${redactSecrets(message)}`);
        }
        this.degraded = true;
        try {
            this.client.disconnect();
        } catch {
            // 忽略断开连接异常。
        }
        this.warned = true;
    }

    private async execute<T>(
        redisOp: () => Promise<T>,
        fallbackOp: () => Promise<T>,
    ): Promise<T> {
        if (this.degraded) {
            return fallbackOp();
        }
        try {
            return await redisOp();
        } catch (error) {
            this.markDegraded(error);
            return fallbackOp();
        }
    }

    async getItemPage(cacheKey: string): Promise<ItemPage | null> {
        return this.execute(
            async () => parseCachedPage(await this.client.get(cacheKey)),
            () => this.fallback.getItemPage(cacheKey),
        );
    }

    async setItemPage(cacheKey: string, page: ItemPage, ttlSeconds: number): Promise<void> {
        const ttl = Math.max(1, Math.floor(ttlSeconds));
        await this.execute(
            async () => {
                await this.client.set(cacheKey, JSON.stringify(page), 'EX', ttl);
            },
            () => this.fallback.setItemPage(cacheKey, page, ttl),
        );
    }

    async invalidateItemCaches(): Promise<number> {
        const deleted = await this.execute(
            async () => {
                let cursor = '0';
                let total = 0;
                do {
                    const [nextCursor, keys] = await this.client.scan(
                        cursor,
                        'MATCH',
                        `${ITEM_CACHE_PREFIX}*`,
                        'COUNT',
                        100,
                    );
                    cursor = nextCursor;
                    if (keys.length > 0) {
                        total += await this.client.del(...keys);
                    }
                } while (cursor !== '0');
                return total;
            },
            () => this.fallback.invalidateItemCaches(),
        );

        await this.fallback.invalidateItemCaches();
        return deleted;
    }

    async isDuplicate(contentSha256: string): Promise<boolean> {
        return this.execute(
            async () => (await this.client.get(buildDedupKey(contentSha256))) !== null,
            () => this.fallback.isDuplicate(contentSha256),
        );
    }

    async rememberFingerprint(contentSha256: string, ttlSeconds: number): Promise<void> {
        const ttl = Math.max(1, Math.floor(ttlSeconds));
        await this.execute(
            async () => {
                await this.client.set(buildDedupKey(contentSha256), '1', 'EX', ttl);
            },
            () => this.fallback.rememberFingerprint(contentSha256, ttl),
        );
    }

    async acquireRateLimit(scope: string, ttlSeconds: number): Promise<RateLimitResult> {
        if (ttlSeconds <= 0) {
            return { allowed: true, retryAfterSeconds: 0 };
        }
        const ttl = Math.max(1, Math.floor(ttlSeconds));
        return this.execute(
            async () => {
                const key = buildRateLimitKey(scope);
                const result = await this.client.set(key, '1', 'EX', ttl, 'NX');
                if (result === 'OK') {
                    return { allowed: true, retryAfterSeconds: 0 };
                }
                const remaining = await this.client.ttl(key);
                return {
                    allowed: false,
                    retryAfterSeconds: remaining > 0 ? remaining : 1,
                };
            },
            () => this.fallback.acquireRateLimit(scope, ttl),
        );
    }

    async acquireLock(scope: string, ttlMs: number): Promise<LockHandle | null> {
        const ttl = Math.max(1, Math.floor(ttlMs));
        const token = randomUUID();
        const key = buildLockKey(scope);
        return this.execute(
            async () => {
                const result = await this.client.set(key, token, 'PX', ttl, 'NX');
                return result === 'OK' ? { key, token, ttlMs: ttl } : null;
            },
            () => this.fallback.acquireLock(scope, ttl),
        );
    }

    async releaseLock(handle: LockHandle): Promise<boolean> {
        return this.execute(
            async () => Number(await this.client.eval(RELEASE_LOCK_SCRIPT, 1, handle.key, handle.token)) === 1,
            () => this.fallback.releaseLock(handle),
        );
    }

    async health(): Promise<CacheHealth> {
        if (this.degraded) {
            return this.fallback.health();
        }
        try {
            await this.client.ping();
            const fallbackHealth = await this.fallback.health();
            return {
                enabled: true,
                mode: 'REDIS',
                connected: true,
                bound: fallbackHealth.bound,
            };
        } catch (error) {
            this.markDegraded(error);
            return this.fallback.health();
        }
    }

    async close(): Promise<void> {
        this.closed = true;
        try {
            await this.client.quit();
        } catch {
            try {
                this.client.disconnect();
            } catch {
                // 忽略退出阶段异常。
            }
        }
        await this.fallback.close();
    }
}

/**
 * 创建 ioredis 客户端。配置懒连接与有限重试，避免 Redis 不可用时阻塞接口。
 */
export function createRedisClient(options: RedisConnectionOptions): RedisLike {
    const client = new Redis({
        host: options.host,
        port: options.port,
        password: options.password ?? undefined,
        connectTimeout: options.connectTimeoutMs,
        lazyConnect: true,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        retryStrategy: (times: number) => (times > 2 ? null : Math.min(times * 200, 1000)),
    });
    client.on('error', () => {
        // 统一由 RedisPulseCache 记录一次降级日志，避免连接层刷屏。
    });
    return client as unknown as RedisLike;
}