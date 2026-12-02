import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';

import pg from 'pg';
import type { Pool as PgPool } from 'pg';

import { createApp } from './app.js';
import { loadConfig } from './config.js';
import type {
    DeliveryRepository,
    ItemRepository,
    PulseCache,
    SourceRepository,
    SubscriptionRepository,
} from './domain/ports.js';
import { redactSecrets } from './domain/redact.js';
import type { CapabilityReport, HealthReport } from './domain/types.js';
import { createCronScheduler, type CronScheduler } from './infra/cron-scheduler.js';
import { FixtureFetcher } from './infra/fixture-fetcher.js';
import { PublicSourceFetcher } from './infra/http-fetcher.js';
import { createIntelligence } from './infra/maas-client.js';
import { createMailer } from './infra/mailer.js';
import { MemoryPulseCache } from './infra/memory-cache.js';
import { MemoryRepository } from './infra/memory-repository.js';
import { PgRepository } from './infra/pg-repository.js';
import { locateServerRoot } from './infra/paths.js';
import { runMigrations } from './infra/migration-runner.js';
import { createRedisClient, RedisPulseCache } from './infra/redis-cache.js';
import { AskService } from './services/ask-service.js';
import { ItemService, SourceService } from './services/catalog-service.js';
import { CollectService } from './services/collect-service.js';
import { DeliveryService } from './services/delivery-service.js';
import { SubscriptionService } from './services/subscription-service.js';

const { Pool } = pg;

type Repository =
    & SourceRepository
    & ItemRepository
    & SubscriptionRepository
    & DeliveryRepository;
type DatabaseDriver = 'POSTGRES' | 'MEMORY';

function loadEnvironment(): void {
    const serverRoot = locateServerRoot();
    const candidates = [
        path.join(path.dirname(serverRoot), '.env'),
        path.join(serverRoot, '.env'),
    ];
    for (const candidate of candidates) {
        if (!existsSync(candidate)) {
            continue;
        }
        try {
            process.loadEnvFile(candidate);
        } catch (error) {
            const message = error instanceof Error ? error.message : '未知错误';
            console.warn(`[env] .env 加载失败：${redactSecrets(message)}`);
        }
        return;
    }
}

async function selectRepository(config: ReturnType<typeof loadConfig>): Promise<{
    repository: Repository;
    pool: PgPool | null;
    driver: DatabaseDriver;
    degraded: boolean;
    migrationsApplied: number;
}> {
    if (!config.databaseUrl) {
        return {
            repository: new MemoryRepository(),
            pool: null,
            driver: 'MEMORY',
            degraded: false,
            migrationsApplied: 0,
        };
    }

    const pool = new Pool({
        connectionString: config.databaseUrl,
        max: 5,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 10000,
    });

    try {
        await pool.query('SELECT 1');
        const migration = await runMigrations(pool, (message) => console.log(message));
        return {
            repository: new PgRepository(pool),
            pool,
            driver: 'POSTGRES',
            degraded: false,
            migrationsApplied: migration.applied.length,
        };
    } catch (error) {
        const message = error instanceof Error ? error.message : '未知错误';
        console.warn(`[db] PostgreSQL 不可用，自动降级为有界内存仓储：${redactSecrets(message)}`);
        try {
            await pool.end();
        } catch {
            // 忽略关闭异常，继续以内存模式启动。
        }
        return {
            repository: new MemoryRepository(),
            pool: null,
            driver: 'MEMORY',
            degraded: true,
            migrationsApplied: 0,
        };
    }
}

async function selectCache(config: ReturnType<typeof loadConfig>): Promise<PulseCache> {
    if (!config.redisEnabled) {
        return new MemoryPulseCache({ enabled: false, mode: 'DISABLED' });
    }

    const client = createRedisClient({
        host: config.redisHost,
        port: config.redisPort,
        password: config.redisPassword,
        connectTimeoutMs: config.redisConnectTimeoutMs,
    });
    const cache = new RedisPulseCache(
        client,
        new MemoryPulseCache({ enabled: true, mode: 'DEGRADED_MEMORY' }),
        {
            itemTtlSeconds: config.redisItemTtlSeconds,
            dedupTtlSeconds: config.redisDedupTtlSeconds,
        },
    );
    const health = await cache.init();
    console.log(
        `[redis] DCS Redis 状态：${health.mode}` +
        (health.mode === 'REDIS' ? '（huaweipulse: 前缀，TTL 生效）' : '（有界内存降级）'),
    );
    return cache;
}

function registerShutdown(
    server: Server,
    pool: PgPool | null,
    cache: PulseCache,
    scheduler: CronScheduler,
): void {
    const shutdown = async (signal: string): Promise<void> => {
        console.log(`[server] 收到 ${signal}，正在优雅退出...`);
        scheduler.stop();
        server.close();
        if (pool) {
            try {
                await pool.end();
            } catch {
                // 退出阶段忽略连接关闭异常。
            }
        }
        try {
            await cache.close();
        } catch {
            // 退出阶段忽略缓存关闭异常。
        }
        process.exit(0);
    };

    process.on('SIGINT', () => {
        void shutdown('SIGINT');
    });
    process.on('SIGTERM', () => {
        void shutdown('SIGTERM');
    });
}

async function main(): Promise<void> {
    loadEnvironment();
    const config = loadConfig();
    const { repository, pool, driver, degraded, migrationsApplied } =
        await selectRepository(config);
    const cache = await selectCache(config);
    const intelligence = createIntelligence({
        providerType: config.maasProviderType,
        endpointUrl: config.maasEndpointUrl,
        apiKey: config.maasApiKey,
        model: config.maasModel,
        timeoutMs: config.maasTimeoutMs,
    });
    const mailer = createMailer({
        enabled: config.mailEnabled,
        host: config.mailHost,
        port: config.mailPort,
        secure: config.mailSecure,
        user: config.mailUser,
        pass: config.mailPass,
        from: config.mailFrom,
        connectionTimeoutMs: config.fetchTimeoutMs,
    });

    const staticDir = path.resolve(path.dirname(locateServerRoot()), 'web', 'dist');
    const startedAt = Date.now();

    const healthProvider = async (): Promise<HealthReport> => {
        let connected = false;
        if (pool) {
            try {
                await pool.query('SELECT 1');
                connected = true;
            } catch {
                connected = false;
            }
        }

        const cacheHealth = await cache.health();
        const databaseHealthy = driver === 'POSTGRES' ? connected : !degraded;
        const redisHealthy = !config.redisEnabled || cacheHealth.connected;

        return {
            status: databaseHealthy && redisHealthy ? 'ok' : 'degraded',
            service: 'huaweipulse-agent',
            version: '0.1.0',
            timestamp: new Date().toISOString(),
            uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
            database: {
                driver,
                connected: driver === 'POSTGRES' ? connected : false,
                note:
                    driver === 'POSTGRES'
                        ? connected
                            ? `PostgreSQL 已连接（本轮同步迁移 ${migrationsApplied} 个）`
                            : 'PostgreSQL 连接中断'
                        : degraded
                            ? 'PostgreSQL 不可用，已降级为有界内存仓储'
                            : '未配置 DATABASE_URL，使用有界内存仓储（离线演示模式）',
            },
            redis: {
                enabled: cacheHealth.enabled,
                mode: cacheHealth.mode,
                connected: cacheHealth.connected,
                bound: cacheHealth.bound,
            },
            maas: {
                providerType: config.maasProviderType,
                mode: intelligence.mode,
            },
            mail: {
                enabled: config.mailEnabled,
                mode: mailer.mode,
            },
        };
    };

    const capabilitiesProvider = async (): Promise<CapabilityReport> => {
        const health = await healthProvider();
        return {
            service: health.service,
            version: health.version,
            timestamp: new Date().toISOString(),
            database: {
                driver: health.database.driver,
                connected: health.database.connected,
                mode: health.database.driver,
            },
            redis: {
                enabled: health.redis.enabled,
                mode: health.redis.mode,
                connected: health.redis.connected,
                bound: health.redis.bound,
            },
            maas: {
                providerType: config.maasProviderType,
                mode: intelligence.mode,
                configured: config.maasProviderType === 'MAAS',
            },
            mail: {
                enabled: health.mail.enabled,
                mode: health.mail.mode,
            },
            features: {
                collect: true,
                ask: true,
                snapshotDiff: true,
                localFallback: true,
                xssSafeText: true,
                delivery: true,
            },
        };
    };

    const collectService = new CollectService({
        sources: repository,
        items: repository,
        fetchers: [new PublicSourceFetcher(), new FixtureFetcher()],
        intelligence,
        cache,
        fetchTimeoutMs: config.fetchTimeoutMs,
        fetchMaxItemsPerSource: config.fetchMaxItemsPerSource,
        collectRateLimitSeconds: config.collectRateLimitSeconds,
        collectLockTtlMs: config.collectLockTtlMs,
        itemCacheTtlSeconds: config.redisItemTtlSeconds,
        dedupCacheTtlSeconds: config.redisDedupTtlSeconds,
    });
    const subscriptionService = new SubscriptionService(repository);
    const deliveryService = new DeliveryService({
        subscriptions: repository,
        items: repository,
        deliveries: repository,
        mailer,
        logger: (message) => console.log(message),
    });
    const scheduler = createCronScheduler({
        enabled: config.cronEnabled,
        expression: config.cronSchedule,
        logger: (message) => console.log(message),
        onTick: async () => {
            const collectResult = await collectService.collect();
            const dispatchResult = await deliveryService.dispatch();
            console.log(
                `[cron] 采集入库 ${collectResult.inserted} 条，` +
                `推送 ${dispatchResult.delivered} 条，跳过 ${dispatchResult.skipped} 条。`,
            );
        },
    });

    const app = createApp({
        collectService,
        itemService: new ItemService(repository, {
            cache,
            itemCacheTtlSeconds: config.redisItemTtlSeconds,
        }),
        sourceService: new SourceService(repository),
        askService: new AskService(repository, intelligence),
        subscriptionService,
        deliveryService,
        healthProvider,
        capabilitiesProvider,
        staticDir,
    });

    const server = app.listen(config.port, () => {
        console.log(
            `[server] HuaweiPulse Agent 已启动：http://0.0.0.0:${config.port} ` +
            `(db=${driver}, redis=${config.redisEnabled ? 'CONFIGURED' : 'DISABLED'}, ` +
            `maas=${intelligence.mode}, mail=${mailer.mode}, ` +
            `cron=${config.cronEnabled ? config.cronSchedule : 'DISABLED'})`,
        );
    });
    scheduler.start();

    registerShutdown(server, pool, cache, scheduler);
}

void main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : '未知错误';
    console.error(`[fatal] ${redactSecrets(message)}`);
    process.exit(1);
});