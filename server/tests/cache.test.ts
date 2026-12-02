import { describe, expect, it } from 'vitest';

import { buildItemPageCacheKey } from '../src/domain/cache-keys.js';
import type { ItemPage } from '../src/domain/types.js';
import { MemoryPulseCache } from '../src/infra/memory-cache.js';
import { RedisPulseCache, type RedisLike } from '../src/infra/redis-cache.js';

interface FakeEntry {
    value: string;
    expiresAt: number;
}

class FakeRedis implements RedisLike {
    readonly entries = new Map<string, FakeEntry>();
    fail = false;
    evalCalls = 0;
    scanCalls = 0;

    private ensureOk(): void {
        if (this.fail) {
            throw new Error('redis unavailable');
        }
    }

    private prune(): void {
        const now = Date.now();
        for (const [key, entry] of this.entries) {
            if (entry.expiresAt <= now) {
                this.entries.delete(key);
            }
        }
    }

    private read(key: string): FakeEntry | null {
        this.prune();
        return this.entries.get(key) ?? null;
    }

    async connect(): Promise<void> {
        this.ensureOk();
    }

    async get(key: string): Promise<string | null> {
        this.ensureOk();
        return this.read(key)?.value ?? null;
    }

    async set(
        key: string,
        value: string,
        ...args: Array<string | number>
    ): Promise<'OK' | null> {
        this.ensureOk();
        let ttlMs = 60_000;
        let onlyIfAbsent = false;
        for (let index = 0; index < args.length; index += 1) {
            const token = String(args[index]).toUpperCase();
            if (token === 'EX') {
                ttlMs = Number(args[index + 1]) * 1000;
                index += 1;
            } else if (token === 'PX') {
                ttlMs = Number(args[index + 1]);
                index += 1;
            } else if (token === 'NX') {
                onlyIfAbsent = true;
            }
        }
        if (onlyIfAbsent && this.read(key) !== null) {
            return null;
        }
        this.entries.set(key, { value, expiresAt: Date.now() + Math.max(1, ttlMs) });
        return 'OK';
    }

    async del(...keys: string[]): Promise<number> {
        this.ensureOk();
        let deleted = 0;
        for (const key of keys) {
            if (this.entries.delete(key)) {
                deleted += 1;
            }
        }
        return deleted;
    }

    async scan(cursor: string, ...args: Array<string | number>): Promise<[string, string[]]> {
        this.ensureOk();
        this.scanCalls += 1;
        const matchIndex = args.findIndex((arg) => String(arg).toUpperCase() === 'MATCH');
        const pattern = matchIndex >= 0 ? String(args[matchIndex + 1]) : '*';
        const prefix = pattern.endsWith('*') ? pattern.slice(0, -1) : pattern;
        const keys = [...this.entries.keys()].filter((key) => key.startsWith(prefix));
        return [cursor === '0' ? '0' : '0', keys];
    }

    async ttl(key: string): Promise<number> {
        this.ensureOk();
        const entry = this.read(key);
        if (!entry) {
            return -2;
        }
        return Math.max(1, Math.ceil((entry.expiresAt - Date.now()) / 1000));
    }

    async eval(
        _script: string,
        numKeys: number,
        ...args: Array<string | number>
    ): Promise<unknown> {
        this.ensureOk();
        this.evalCalls += 1;
        if (numKeys !== 1) {
            return 0;
        }
        const key = String(args[0]);
        const token = String(args[1]);
        if (this.read(key)?.value === token) {
            this.entries.delete(key);
            return 1;
        }
        return 0;
    }

    async ping(): Promise<string> {
        this.ensureOk();
        return 'PONG';
    }

    async quit(): Promise<'OK'> {
        return 'OK';
    }

    disconnect(): void {
        // no-op for fake
    }
}

function buildPage(): ItemPage {
    return { items: [], total: 0, page: 1, pageSize: 20, pageCount: 0 };
}

describe('有界内存缓存降级', () => {
    it('去重指纹命中与 TTL 过期', async () => {
        let now = 1_000_000;
        const cache = new MemoryPulseCache({
            enabled: true,
            mode: 'DEGRADED_MEMORY',
            now: () => now,
        });

        await cache.rememberFingerprint('sha-a', 300);
        expect(await cache.isDuplicate('sha-a')).toBe(true);
        now += 299_000;
        expect(await cache.isDuplicate('sha-a')).toBe(true);
        now += 2_000;
        expect(await cache.isDuplicate('sha-a')).toBe(false);
    });

    it('热点列表缓存支持写入、读取与失效', async () => {
        const cache = new MemoryPulseCache({ enabled: true, mode: 'DEGRADED_MEMORY' });
        const query = { page: 1, pageSize: 20 };
        const cacheKey = buildItemPageCacheKey(query);
        const page = buildPage();

        await cache.setItemPage(cacheKey, page, 300);
        expect(await cache.getItemPage(cacheKey)).toEqual(page);
        expect(await cache.invalidateItemCaches()).toBe(1);
        expect(await cache.getItemPage(cacheKey)).toBeNull();
    });

    it('限流与分布式锁具备 TTL 与幂等释放语义', async () => {
        const cache = new MemoryPulseCache({ enabled: true, mode: 'DEGRADED_MEMORY' });

        const first = await cache.acquireRateLimit('DEMO', 10);
        const second = await cache.acquireRateLimit('DEMO', 10);
        expect(first.allowed).toBe(true);
        expect(second.allowed).toBe(false);
        expect(second.retryAfterSeconds).toBeGreaterThan(0);

        const lock = await cache.acquireLock('DEMO', 30_000);
        expect(lock).not.toBeNull();
        expect(await cache.acquireLock('DEMO', 30_000)).toBeNull();
        if (!lock) {
            throw new Error('lock should be acquired');
        }
        expect(await cache.releaseLock({ ...lock, token: 'wrong-token' })).toBe(false);
        expect(await cache.releaseLock(lock)).toBe(true);
        expect(await cache.acquireLock('DEMO', 30_000)).not.toBeNull();
    });

    it('超过上限时驱逐最旧键并保持有界', async () => {
        let now = 0;
        const cache = new MemoryPulseCache({
            enabled: true,
            mode: 'DEGRADED_MEMORY',
            bound: 2,
            now: () => now,
        });

        await cache.rememberFingerprint('a', 300);
        now += 1;
        await cache.rememberFingerprint('b', 300);
        now += 1;
        await cache.rememberFingerprint('c', 300);

        expect(cache.size).toBe(2);
        expect(await cache.isDuplicate('a')).toBe(false);
        expect(await cache.isDuplicate('c')).toBe(true);
    });

    it('REDIS_ENABLED=false 时报告 DISABLED 且仍可安全使用', async () => {
        const cache = new MemoryPulseCache({ enabled: false, mode: 'DISABLED' });
        const health = await cache.health();

        expect(health.enabled).toBe(false);
        expect(health.mode).toBe('DISABLED');
        expect(health.bound).toBe(5000);
        expect((await cache.acquireRateLimit('DEMO', 10)).allowed).toBe(true);
    });
});

describe('Redis 缓存适配器', () => {
    it('命中 Redis 时使用 SET NX 限流、Lua 原子解锁与 SCAN 失效', async () => {
        const redis = new FakeRedis();
        const fallback = new MemoryPulseCache({ enabled: true, mode: 'DEGRADED_MEMORY' });
        const cache = new RedisPulseCache(redis, fallback, {
            itemTtlSeconds: 300,
            dedupTtlSeconds: 300,
        });

        expect((await cache.init()).mode).toBe('REDIS');

        expect((await cache.acquireRateLimit('DEMO', 10)).allowed).toBe(true);
        expect((await cache.acquireRateLimit('DEMO', 10)).allowed).toBe(false);

        const lock = await cache.acquireLock('DEMO', 30_000);
        expect(lock).not.toBeNull();
        if (!lock) {
            throw new Error('lock should be acquired');
        }
        expect(await cache.releaseLock({ ...lock, token: 'wrong-token' })).toBe(false);
        expect(await cache.releaseLock(lock)).toBe(true);
        expect(redis.evalCalls).toBe(2);

        await cache.rememberFingerprint('sha-redis', 300);
        expect(await cache.isDuplicate('sha-redis')).toBe(true);

        const cacheKey = buildItemPageCacheKey({ page: 1, pageSize: 20 });
        await cache.setItemPage(cacheKey, buildPage(), 300);
        expect(await cache.getItemPage(cacheKey)).toEqual(buildPage());
        expect(await cache.invalidateItemCaches()).toBe(1);
        expect(redis.scanCalls).toBeGreaterThan(0);
        expect(await cache.getItemPage(cacheKey)).toBeNull();
    });

    it('Redis 连接/命令异常时自动降级内存且不抛出', async () => {
        const redis = new FakeRedis();
        redis.fail = true;
        const fallback = new MemoryPulseCache({ enabled: true, mode: 'DEGRADED_MEMORY' });
        const cache = new RedisPulseCache(redis, fallback, {
            itemTtlSeconds: 300,
            dedupTtlSeconds: 300,
        });

        const health = await cache.init();
        expect(health.mode).toBe('DEGRADED_MEMORY');
        expect(health.connected).toBe(false);

        expect((await cache.acquireRateLimit('DEMO', 10)).allowed).toBe(true);
        const lock = await cache.acquireLock('DEMO', 30_000);
        expect(lock).not.toBeNull();
        if (lock) {
            expect(await cache.releaseLock(lock)).toBe(true);
        }

        await cache.rememberFingerprint('sha-fallback', 300);
        expect(await cache.isDuplicate('sha-fallback')).toBe(true);

        const cacheKey = buildItemPageCacheKey({ page: 1, pageSize: 20 });
        await cache.setItemPage(cacheKey, buildPage(), 300);
        expect(await cache.getItemPage(cacheKey)).toEqual(buildPage());
        expect(await cache.invalidateItemCaches()).toBe(1);
    });
});