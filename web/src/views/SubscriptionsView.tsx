import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';

import { api } from '../api/client';
import { DIGEST_FREQUENCIES, IMPACT_LEVELS, TECH_STACKS } from '../api/types';
import type {
    DigestFrequency,
    ImpactLevel,
    Subscription,
    SubscriptionCreateInput,
} from '../api/types';
import { errorMessage, formatDate, impactLabel, statusLabel } from '../utils/format';

interface SubscriptionsViewProps {
    onOpenDeliveries: () => void;
}

const DEFAULT_FORM: SubscriptionCreateInput = {
    subscriberName: '',
    email: '',
    techStacks: ['RDS'],
    minImpactLevel: 'MEDIUM',
    digestFrequency: 'DAILY',
    active: true,
};

export function SubscriptionsView({ onOpenDeliveries }: SubscriptionsViewProps) {
    const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
    const [form, setForm] = useState<SubscriptionCreateInput>(DEFAULT_FORM);
    const [editingId, setEditingId] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [dispatching, setDispatching] = useState(false);
    const [busyId, setBusyId] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    const load = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const data = await api.listSubscriptions();
            setSubscriptions(data.subscriptions);
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void load();
    }, [load]);

    const resetForm = () => {
        setForm(DEFAULT_FORM);
        setEditingId(null);
    };

    const toggleStack = (stack: string) => {
        setForm((current) => ({
            ...current,
            techStacks: current.techStacks.includes(stack)
                ? current.techStacks.filter((entry) => entry !== stack)
                : [...current.techStacks, stack],
        }));
    };

    const startEdit = (subscription: Subscription) => {
        setEditingId(subscription.id);
        setForm({
            subscriberName: subscription.subscriberName,
            email: subscription.email,
            techStacks: subscription.techStacks,
            minImpactLevel: subscription.minImpactLevel,
            digestFrequency: subscription.digestFrequency,
            active: subscription.active,
        });
        setNotice(null);
    };

    const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        setSaving(true);
        setError(null);
        setNotice(null);
        try {
            if (editingId) {
                await api.updateSubscription(editingId, form);
                setNotice('订阅画像已更新。');
            } else {
                await api.createSubscription(form);
                setNotice('订阅已创建，后续将按画像精准匹配。');
            }
            resetForm();
            await load();
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setSaving(false);
        }
    };

    const toggleActive = async (subscription: Subscription) => {
        setBusyId(subscription.id);
        setError(null);
        try {
            await api.updateSubscription(subscription.id, { active: !subscription.active });
            await load();
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setBusyId(null);
        }
    };

    const sendTest = async (subscription: Subscription) => {
        setBusyId(subscription.id);
        setError(null);
        setNotice(null);
        try {
            const log = await api.sendTest(subscription.id);
            setNotice(`测试简报已生成：${statusLabel(log.status)}（可在推送审计中预览）。`);
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setBusyId(null);
        }
    };

    const dispatchAll = async () => {
        setDispatching(true);
        setError(null);
        setNotice(null);
        try {
            const result = await api.dispatch();
            setNotice(
                `精准推送完成：投递 ${result.delivered} 条，跳过 ${result.skipped} 条，` +
                `失败 ${result.failed} 条，DRY_RUN ${result.dryRun} 条。`,
            );
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setDispatching(false);
        }
    };

    return (
        <section className="view">
            <header className="view-head">
                <div>
                    <p className="eyebrow">PRECISION MAIL</p>
                    <h1>邮箱精准订阅</h1>
                    <p className="view-desc">
                        按技术栈画像、最低影响等级与推送频率管理订阅，测试简报与正式推送均走安全 HTML 模板。
                    </p>
                </div>
                <div className="view-actions">
                    <button type="button" className="ghost-button" onClick={onOpenDeliveries}>
                        查看推送审计
                    </button>
                    <button
                        type="button"
                        className="primary-button"
                        onClick={() => void dispatchAll()}
                        disabled={dispatching}
                    >
                        {dispatching ? '推送中…' : '按当前动态立即推送'}
                    </button>
                </div>
            </header>

            {notice ? <div className="notice success">{notice}</div> : null}
            {error ? <div className="notice error">{error}</div> : null}

            <div className="split-layout">
                <form className="panel form-panel" onSubmit={(event) => void handleSubmit(event)}>
                    <div className="panel-head">
                        <h2>{editingId ? '编辑订阅画像' : '新增订阅'}</h2>
                        {editingId ? (
                            <button type="button" className="text-button" onClick={resetForm}>
                                取消编辑
                            </button>
                        ) : null}
                    </div>

                    <label className="field">
                        <span>订阅者名称</span>
                        <input
                            className="text-control"
                            value={form.subscriberName ?? ''}
                            placeholder="例如：云原生研发组"
                            onChange={(event) =>
                                setForm((current) => ({ ...current, subscriberName: event.target.value }))
                            }
                        />
                    </label>

                    <label className="field">
                        <span>邮箱地址</span>
                        <input
                            className="text-control"
                            type="email"
                            value={form.email}
                            placeholder="developer@example.com"
                            required
                            onChange={(event) =>
                                setForm((current) => ({ ...current, email: event.target.value }))
                            }
                        />
                    </label>

                    <fieldset className="field">
                        <legend>关注技术栈</legend>
                        <div className="checkbox-grid">
                            {TECH_STACKS.map((stack) => (
                                <label className="checkbox-item" key={stack}>
                                    <input
                                        type="checkbox"
                                        checked={form.techStacks.includes(stack)}
                                        onChange={() => toggleStack(stack)}
                                    />
                                    <span>{stack}</span>
                                </label>
                            ))}
                        </div>
                        <p className="field-hint">不勾选任何技术栈时，将接收全部技术栈动态。</p>
                    </fieldset>

                    <div className="field-row">
                        <label className="field">
                            <span>最低影响等级</span>
                            <select
                                className="select-control"
                                value={form.minImpactLevel}
                                onChange={(event) =>
                                    setForm((current) => ({
                                        ...current,
                                        minImpactLevel: event.target.value as ImpactLevel,
                                    }))
                                }
                            >
                                {IMPACT_LEVELS.map((level) => (
                                    <option value={level} key={level}>
                                        {impactLabel(level)}（{level}）
                                    </option>
                                ))}
                            </select>
                        </label>
                        <label className="field">
                            <span>推送频率</span>
                            <select
                                className="select-control"
                                value={form.digestFrequency}
                                onChange={(event) =>
                                    setForm((current) => ({
                                        ...current,
                                        digestFrequency: event.target.value as DigestFrequency,
                                    }))
                                }
                            >
                                {DIGEST_FREQUENCIES.map((frequency) => (
                                    <option value={frequency} key={frequency}>
                                        {frequency === 'IMMEDIATE' ? '即时' : '每日摘要'}
                                    </option>
                                ))}
                            </select>
                        </label>
                    </div>

                    <label className="switch-row">
                        <input
                            type="checkbox"
                            checked={form.active}
                            onChange={(event) =>
                                setForm((current) => ({ ...current, active: event.target.checked }))
                            }
                        />
                        <span>启用订阅</span>
                    </label>

                    <button type="submit" className="primary-button full-width" disabled={saving}>
                        {saving ? '保存中…' : editingId ? '保存画像变更' : '创建订阅'}
                    </button>
                </form>

                <section className="panel list-panel">
                    <div className="panel-head">
                        <h2>订阅列表</h2>
                        <span className="micro-text">共 {subscriptions.length} 个</span>
                    </div>
                    {loading ? (
                        <div className="loading-panel">正在加载订阅…</div>
                    ) : subscriptions.length === 0 ? (
                        <div className="empty-state compact">
                            <strong>暂无订阅</strong>
                            <p>在左侧创建第一个精准订阅画像。</p>
                        </div>
                    ) : (
                        <div className="subscription-list">
                            {subscriptions.map((subscription) => (
                                <article className="subscription-card" key={subscription.id}>
                                    <div className="subscription-head">
                                        <div>
                                            <h3>{subscription.subscriberName || subscription.email}</h3>
                                            <p className="micro-text">{subscription.email}</p>
                                        </div>
                                        <span
                                            className={`status-pill ${subscription.active ? 'good' : 'muted'}`}
                                        >
                                            {subscription.active ? '启用中' : '已停用'}
                                        </span>
                                    </div>
                                    <div className="tag-row">
                                        {subscription.techStacks.length > 0 ? (
                                            subscription.techStacks.map((stack) => (
                                                <span className="tag" key={stack}>
                                                    {stack}
                                                </span>
                                            ))
                                        ) : (
                                            <span className="tag muted">全部技术栈</span>
                                        )}
                                    </div>
                                    <p className="subscription-meta">
                                        最低影响：{impactLabel(subscription.minImpactLevel)} · 频率：
                                        {subscription.digestFrequency === 'IMMEDIATE' ? '即时' : '每日摘要'} ·
                                        更新于 {formatDate(subscription.updatedAt)}
                                    </p>
                                    <div className="button-row">
                                        <button
                                            type="button"
                                            className="ghost-button small"
                                            onClick={() => startEdit(subscription)}
                                        >
                                            编辑
                                        </button>
                                        <button
                                            type="button"
                                            className="ghost-button small"
                                            disabled={busyId === subscription.id}
                                            onClick={() => void toggleActive(subscription)}
                                        >
                                            {subscription.active ? '停用' : '启用'}
                                        </button>
                                        <button
                                            type="button"
                                            className="text-button"
                                            disabled={busyId === subscription.id}
                                            onClick={() => void sendTest(subscription)}
                                        >
                                            发送测试简报
                                        </button>
                                    </div>
                                </article>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </section>
    );
}