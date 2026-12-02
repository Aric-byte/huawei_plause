import { useCallback, useEffect, useState } from 'react';

import { api } from '../api/client';
import type { DeliveryLog, DeliveryPage } from '../api/types';
import { errorMessage, formatDate, statusLabel } from '../utils/format';

const PAGE_SIZE = 12;

export function DeliveriesView() {
    const [pageData, setPageData] = useState<DeliveryPage | null>(null);
    const [page, setPage] = useState(1);
    const [refreshToken, setRefreshToken] = useState(0);
    const [selected, setSelected] = useState<DeliveryLog | null>(null);
    const [loading, setLoading] = useState(true);
    const [detailLoading, setDetailLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);
        api
            .listDeliveries(page, PAGE_SIZE)
            .then((data) => {
                if (!cancelled) {
                    setPageData(data);
                }
            })
            .catch((cause: unknown) => {
                if (!cancelled) {
                    setError(errorMessage(cause));
                }
            })
            .finally(() => {
                if (!cancelled) {
                    setLoading(false);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [page, refreshToken]);

    const openDelivery = useCallback(async (deliveryId: string) => {
        setDetailLoading(true);
        setError(null);
        try {
            const detail = await api.getDelivery(deliveryId);
            setSelected(detail);
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setDetailLoading(false);
        }
    }, []);

    const records = pageData?.items ?? [];

    return (
        <section className="view">
            <header className="view-head">
                <div>
                    <p className="eyebrow">DELIVERY AUDIT</p>
                    <h1>推送审计与邮件预览</h1>
                    <p className="view-desc">
                        查看 SENT / DRY_RUN / FAILED 投递记录，选中记录后在沙箱 iframe 中实时渲染安全 HTML 邮件。
                    </p>
                </div>
                <button
                    type="button"
                    className="ghost-button"
                    onClick={() => setRefreshToken((token) => token + 1)}
                    disabled={loading}
                >
                    刷新审计
                </button>
            </header>

            {error ? <div className="notice error">{error}</div> : null}

            <div className="delivery-layout">
                <section className="panel audit-panel">
                    <div className="panel-head">
                        <h2>投递历史</h2>
                        <span className="micro-text">共 {pageData?.total ?? 0} 条</span>
                    </div>
                    {loading ? (
                        <div className="loading-panel">正在加载投递记录…</div>
                    ) : records.length === 0 ? (
                        <div className="empty-state compact">
                            <strong>暂无投递记录</strong>
                            <p>在「邮箱精准订阅」中发送测试简报或触发精准推送后，此处会出现审计记录。</p>
                        </div>
                    ) : (
                        <div className="audit-table" role="table" aria-label="投递记录">
                            <div className="audit-row audit-header" role="row">
                                <span>状态</span>
                                <span>主题</span>
                                <span>动态数</span>
                                <span>时间</span>
                            </div>
                            {records.map((record) => (
                                <button
                                    type="button"
                                    role="row"
                                    className={`audit-row ${selected?.id === record.id ? 'selected' : ''}`}
                                    key={record.id}
                                    onClick={() => void openDelivery(record.id)}
                                >
                                    <span>
                                        <span className={`status-pill ${record.status.toLowerCase()}`}>
                                            {statusLabel(record.status)}
                                        </span>
                                    </span>
                                    <span className="audit-subject">
                                        {record.subject}
                                        <span className="micro-text">
                                            {record.deliveryMode} · 订阅 {record.subscriptionId ?? '—'}
                                        </span>
                                    </span>
                                    <span>{record.itemIds.length}</span>
                                    <span>{formatDate(record.sentAt)}</span>
                                </button>
                            ))}
                        </div>
                    )}

                    {pageData && pageData.pageCount > 1 ? (
                        <div className="pagination compact">
                            <button
                                type="button"
                                className="ghost-button small"
                                disabled={page <= 1}
                                onClick={() => setPage((current) => Math.max(1, current - 1))}
                            >
                                上一页
                            </button>
                            <span>
                                {page} / {pageData.pageCount}
                            </span>
                            <button
                                type="button"
                                className="ghost-button small"
                                disabled={page >= pageData.pageCount}
                                onClick={() => setPage((current) => current + 1)}
                            >
                                下一页
                            </button>
                        </div>
                    ) : null}
                </section>

                <section className="panel preview-panel">
                    <div className="panel-head">
                        <h2>邮件沙箱预览</h2>
                        {selected ? <span className="status-pill good">DRY_RUN / SMTP 安全渲染</span> : null}
                    </div>
                    {detailLoading ? (
                        <div className="loading-panel">正在加载完整 HTML 简报…</div>
                    ) : selected ? (
                        <div className="preview-stack">
                            <div className="preview-meta">
                                <p>
                                    <strong>{selected.subject}</strong>
                                </p>
                                <p className="micro-text">
                                    {formatDate(selected.sentAt)} · {selected.deliveryMode} ·{' '}
                                    {statusLabel(selected.status)} · {selected.itemIds.length} 条动态
                                </p>
                                {selected.errorMessage ? (
                                    <p className="notice error inline">{selected.errorMessage}</p>
                                ) : null}
                            </div>
                            <iframe
                                className="mail-frame"
                                title={`邮件预览 ${selected.id}`}
                                sandbox=""
                                referrerPolicy="no-referrer"
                                srcDoc={selected.htmlPreview}
                            />
                        </div>
                    ) : (
                        <div className="empty-state compact">
                            <strong>尚未选择投递记录</strong>
                            <p>在左侧选择任意记录，右侧将以 sandbox iframe 渲染完整邮件 HTML。</p>
                        </div>
                    )}
                </section>
            </div>
        </section>
    );
}