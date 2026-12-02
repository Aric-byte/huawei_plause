import type { CapabilityReport } from '../api/types';

interface StatusBarProps {
    capabilities: CapabilityReport | null;
    loading: boolean;
    error: string | null;
    onRefresh: () => void;
}

interface StatusCard {
    label: string;
    value: string;
    hint: string;
    tone: 'good' | 'warn' | 'muted' | 'bad';
}

function buildStatusCards(capabilities: CapabilityReport | null): StatusCard[] {
    if (!capabilities) {
        return [
            { label: 'PostgreSQL', value: '探测中', hint: '等待能力探测', tone: 'muted' },
            { label: 'Redis', value: '探测中', hint: '等待能力探测', tone: 'muted' },
            { label: '华为云 MaaS', value: '探测中', hint: '等待能力探测', tone: 'muted' },
            { label: '邮箱推送', value: '探测中', hint: '等待能力探测', tone: 'muted' },
        ];
    }

    const databaseTone =
        capabilities.database.driver === 'POSTGRES' && capabilities.database.connected
            ? 'good'
            : capabilities.database.driver === 'MEMORY'
                ? 'warn'
                : 'bad';
    const redisTone =
        capabilities.redis.mode === 'REDIS'
            ? 'good'
            : capabilities.redis.mode === 'DEGRADED_MEMORY'
                ? 'warn'
                : 'muted';
    const maasTone = capabilities.maas.mode === 'MAAS' ? 'good' : 'muted';
    const mailTone = capabilities.mail.enabled ? 'good' : 'muted';

    return [
        {
            label: 'PostgreSQL',
            value: capabilities.database.driver === 'POSTGRES' ? 'RDS 已连接' : '内存降级',
            hint: capabilities.database.driver === 'POSTGRES' ? '持久化仓储可用' : '离线演示仓储',
            tone: databaseTone,
        },
        {
            label: 'Redis',
            value:
                capabilities.redis.mode === 'REDIS'
                    ? 'DCS 已连接'
                    : capabilities.redis.mode === 'DEGRADED_MEMORY'
                        ? '有界内存'
                        : '未启用',
            hint:
                capabilities.redis.mode === 'DISABLED'
                    ? 'REDIS_ENABLED=false'
                    : `缓存上限 ${capabilities.redis.bound}`,
            tone: redisTone,
        },
        {
            label: '华为云 MaaS',
            value: capabilities.maas.mode === 'MAAS' ? 'MaaS 在线' : '本地规则',
            hint: capabilities.maas.providerType === 'MAAS' ? 'OpenAI 兼容接口' : 'LOCAL_RULE 兜底',
            tone: maasTone,
        },
        {
            label: '邮箱推送',
            value: capabilities.mail.mode === 'SMTP' ? 'SMTP 在线' : 'DRY_RUN 预览',
            hint: capabilities.mail.enabled ? '真实发信已启用' : '安全落库预览',
            tone: mailTone,
        },
    ];
}

export function StatusBar({ capabilities, loading, error, onRefresh }: StatusBarProps) {
    const cards = buildStatusCards(capabilities);

    return (
        <section className="status-bar" aria-label="系统能力状态">
            <div className="status-grid">
                {cards.map((card) => (
                    <article className={`status-card tone-${card.tone}`} key={card.label}>
                        <span className="status-dot" aria-hidden="true" />
                        <div>
                            <p className="status-label">{card.label}</p>
                            <strong>{card.value}</strong>
                            <p className="status-hint">{card.hint}</p>
                        </div>
                    </article>
                ))}
            </div>
            <div className="status-actions">
                <span className={`status-caption ${error ? 'is-error' : ''}`}>
                    {error ?? (loading ? '正在同步能力状态…' : '能力状态已同步')}
                </span>
                <button type="button" className="ghost-button" onClick={onRefresh} disabled={loading}>
                    刷新状态
                </button>
            </div>
        </section>
    );
}