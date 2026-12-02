import { existsSync } from 'node:fs';
import type { Server } from 'node:http';
import path from 'node:path';

import pg from 'pg';
import type { Pool as PgPool } from 'pg';

import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { redactSecrets } from './domain/redact.js';
import type { HealthReport } from './domain/types.js';
import type { ItemRepository, SourceRepository } from './domain/ports.js';
import { FixtureFetcher } from './infra/fixture-fetcher.js';
import { PublicSourceFetcher } from './infra/http-fetcher.js';
import { MemoryRepository } from './infra/memory-repository.js';
import { PgRepository } from './infra/pg-repository.js';
import { locateServerRoot } from './infra/paths.js';
import { runMigrations } from './infra/migration-runner.js';
import { ItemService, SourceService } from './services/catalog-service.js';
import { CollectService } from './services/collect-service.js';

const { Pool } = pg;

type Repository = SourceRepository & ItemRepository;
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

function registerShutdown(server: Server, pool: PgPool | null): void {
    const shutdown = async (signal: string): Promise<void> => {
        console.log(`[server] 收到 ${signal}，正在优雅退出...`);
        server.close();
        if (pool) {
            try {
                await pool.end();
            } catch {
                // 退出阶段忽略连接关闭异常。
            }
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

        const healthy = driver === 'POSTGRES' ? connected : !degraded;
        return {
            status: healthy ? 'ok' : 'degraded',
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
                enabled: config.redisEnabled,
                mode: config.redisEnabled ? 'DEGRADED_MEMORY' : 'DISABLED',
            },
            maas: {
                providerType: config.maasProviderType,
                mode: config.maasProviderType === 'MAAS' ? 'MAAS' : 'LOCAL_RULE',
            },
            mail: {
                enabled: config.mailEnabled,
                mode: config.mailEnabled ? 'SMTP' : 'DRY_RUN',
            },
        };
    };

    const app = createApp({
        collectService: new CollectService({
            sources: repository,
            items: repository,
            fetchers: [new PublicSourceFetcher(), new FixtureFetcher()],
            fetchTimeoutMs: config.fetchTimeoutMs,
            fetchMaxItemsPerSource: config.fetchMaxItemsPerSource,
        }),
        itemService: new ItemService(repository),
        sourceService: new SourceService(repository),
        healthProvider,
        staticDir,
    });

    const server = app.listen(config.port, () => {
        console.log(
            `[server] HuaweiPulse Agent 已启动：http://0.0.0.0:${config.port} ` +
            `(db=${driver}, redis=${config.redisEnabled ? 'DEGRADED_MEMORY' : 'DISABLED'}, ` +
            `maas=${config.maasProviderType}, mail=${config.mailEnabled ? 'SMTP' : 'DRY_RUN'})`,
        );
    });

    registerShutdown(server, pool);
}

void main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : '未知错误';
    console.error(`[fatal] ${redactSecrets(message)}`);
    process.exit(1);
});