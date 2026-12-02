export type MaasProviderType = 'MAAS' | 'NONE';

export interface AppConfig {
    port: number;
    nodeEnv: string;
    databaseUrl: string | null;
    redisEnabled: boolean;
    redisHost: string;
    redisPort: number;
    redisPassword: string | null;
    redisConnectTimeoutMs: number;
    redisItemTtlSeconds: number;
    redisDedupTtlSeconds: number;
    collectRateLimitSeconds: number;
    collectLockTtlMs: number;
    maasProviderType: MaasProviderType;
    maasEndpointUrl: string;
    maasApiKey: string | null;
    maasModel: string;
    maasTimeoutMs: number;
    mailEnabled: boolean;
    mailHost: string | null;
    mailPort: number;
    mailSecure: boolean;
    mailUser: string | null;
    mailPass: string | null;
    mailFrom: string | null;
    fetchTimeoutMs: number;
    fetchMaxItemsPerSource: number;
    cronEnabled: boolean;
    cronSchedule: string;
}

function parseInteger(value: string | undefined, fallback: number): number {
    const parsed = Number.parseInt(value ?? '', 10);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function nonEmpty(value: string | undefined): string | null {
    const trimmed = value?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
    const databaseUrl = nonEmpty(env.DATABASE_URL);
    const maasProviderType: MaasProviderType = env.MAAS_PROVIDER_TYPE === 'MAAS' ? 'MAAS' : 'NONE';
    const maasApiKey = nonEmpty(env.MAAS_API_KEY);
    const mailCredentialsReady =
        nonEmpty(env.MAIL_HOST) !== null &&
        nonEmpty(env.MAIL_USER) !== null &&
        nonEmpty(env.MAIL_PASS) !== null;
    const mailEnabled = env.MAIL_ENABLED === 'true' && mailCredentialsReady;

    return {
        port: clamp(parseInteger(env.PORT, 3000), 1, 65535),
        nodeEnv: env.NODE_ENV ?? 'development',
        databaseUrl,
        redisEnabled: env.REDIS_ENABLED === 'true',
        redisHost: nonEmpty(env.REDIS_HOST) ?? 'localhost',
        redisPort: clamp(parseInteger(env.REDIS_PORT, 6379), 1, 65535),
        redisPassword: nonEmpty(env.REDIS_PASSWORD),
        redisConnectTimeoutMs: clamp(
            parseInteger(env.REDIS_CONNECT_TIMEOUT_MS, 2000),
            500,
            10000,
        ),
        redisItemTtlSeconds: clamp(parseInteger(env.REDIS_ITEM_TTL_SECONDS, 300), 30, 86400),
        redisDedupTtlSeconds: clamp(parseInteger(env.REDIS_DEDUP_TTL_SECONDS, 300), 30, 86400),
        collectRateLimitSeconds: clamp(
            parseInteger(env.COLLECT_RATE_LIMIT_SECONDS, 10),
            0,
            3600,
        ),
        collectLockTtlMs: clamp(parseInteger(env.COLLECT_LOCK_TTL_MS, 30000), 1000, 300000),
        maasProviderType: maasProviderType === 'MAAS' && maasApiKey ? 'MAAS' : 'NONE',
        maasEndpointUrl:
            nonEmpty(env.MAAS_ENDPOINT_URL) ??
            'https://infer-modelarts-cn-southwest-2.myhuaweicloud.com/v1/chat/completions',
        maasApiKey,
        maasModel: nonEmpty(env.MAAS_MODEL) ?? 'default',
        maasTimeoutMs: clamp(parseInteger(env.MAAS_TIMEOUT_MS, 8000), 1000, 60000),
        mailEnabled,
        mailHost: nonEmpty(env.MAIL_HOST),
        mailPort: clamp(parseInteger(env.MAIL_PORT, 465), 1, 65535),
        mailSecure: env.MAIL_SECURE === 'true',
        mailUser: nonEmpty(env.MAIL_USER),
        mailPass: nonEmpty(env.MAIL_PASS),
        mailFrom: nonEmpty(env.MAIL_FROM),
        fetchTimeoutMs: clamp(parseInteger(env.FETCH_TIMEOUT_MS, 10000), 1000, 60000),
        fetchMaxItemsPerSource: clamp(parseInteger(env.FETCH_MAX_ITEMS_PER_SOURCE, 20), 1, 200),
        cronEnabled: env.CRON_ENABLED === 'true',
        cronSchedule: nonEmpty(env.CRON_SCHEDULE) ?? '0 */6 * * *',
    };
}