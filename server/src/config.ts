export type MaasProviderType = 'MAAS' | 'NONE';

export interface AppConfig {
    port: number;
    nodeEnv: string;
    databaseUrl: string | null;
    redisEnabled: boolean;
    maasProviderType: MaasProviderType;
    maasEndpointUrl: string;
    mailEnabled: boolean;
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
        maasProviderType: maasProviderType === 'MAAS' && maasApiKey ? 'MAAS' : 'NONE',
        maasEndpointUrl:
            nonEmpty(env.MAAS_ENDPOINT_URL) ??
            'https://infer-modelarts-cn-southwest-2.myhuaweicloud.com/v1/chat/completions',
        mailEnabled,
        fetchTimeoutMs: clamp(parseInteger(env.FETCH_TIMEOUT_MS, 10000), 1000, 60000),
        fetchMaxItemsPerSource: clamp(parseInteger(env.FETCH_MAX_ITEMS_PER_SOURCE, 20), 1, 200),
        cronEnabled: env.CRON_ENABLED === 'true',
        cronSchedule: nonEmpty(env.CRON_SCHEDULE) ?? '0 */6 * * *',
    };
}