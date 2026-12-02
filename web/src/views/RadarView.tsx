import { useEffect, useState } from 'react';

import { api } from '../api/client';
import { IMPACT_LEVELS, TECH_STACKS } from '../api/types';
import type { ImpactLevel, ItemDetail, ItemPage, PulseItem } from '../api/types';
import { Modal } from '../components/Modal';
import { errorMessage, formatDate, impactLabel, isSafeHttpUrl } from '../utils/format';

const PAGE_SIZE = 9;

function impactClass(level: string): string {
    return `impact-badge impact-${level.toLowerCase()}`;
}

export function RadarView() {
    const [pageData, setPageData] = useState<ItemPage | null>(null);
    const [impact, setImpact] = useState<ImpactLevel | 'ALL'>('ALL');
    const [techStack, setTechStack] = useState('');
    const [keyword, setKeyword] = useState('');
    const [debouncedKeyword, setDebouncedKeyword] = useState('');
    const [page, setPage] = useState(1);
    const [refreshToken, setRefreshToken] = useState(0);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [collecting, setCollecting] = useState(false);
    const [detail, setDetail] = useState<ItemDetail | null>(null);
    const [detailLoading, setDetailLoading] = useState(false);

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setDebouncedKeyword(keyword.trim());
            setPage(1);
        }, 320);
        return () => window.clearTimeout(timer);
    }, [keyword]);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        setError(null);
        api
            .listItems({
                page,
                pageSize: PAGE_SIZE,
                impactLevel: impact === 'ALL' ? undefined : impact,
                techStack: techStack || undefined,
                keyword: debouncedKeyword || undefined,
            })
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
    }, [impact, techStack, debouncedKeyword, page, refreshToken]);

    const handleCollect = async () => {
        setCollecting(true);
        setNotice(null);
        setError(null);
        try {
            const result = await api.collect();
            if (result.skippedReason === 'RATE_LIMITED') {
                setNotice(`采集被防抖限流，请 ${result.retryAfterSeconds ?? 10} 秒后再试。`);
            } else if (result.skippedReason === 'LOCKED') {
                setNotice('已有采集任务正在执行，请稍后再试。');
            } else {
                setNotice(
                    `采集完成：新增 ${result.inserted} 条，去重 ${result.duplicates} 条，` +
                    `变更 ${result.changed} 条，共处理 ${result.sourcesProcessed} 个源。`,
                );
            }
            setPage(1);
            setRefreshToken((token) => token + 1);
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setCollecting(false);
        }
    };

    const openDetail = async (item: PulseItem) => {
        setDetailLoading(true);
        setDetail(null);
        setError(null);
        try {
            const data = await api.getItem(item.id);
            setDetail(data);
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setDetailLoading(false);
        }
    };

    const items = pageData?.items ?? [];

    return (
        <section className="view">
            <header className="view-head">
                <div>
                    <p className="eyebrow">DYNAMIC RADAR</p>
                    <h1>动态雷达看板</h1>
                    <p className="view-desc">
                        聚合华为云公开动态，按影响等级、技术栈与关键词筛选，并查看结构化 Snapshot Diff。
                    </p>
                </div>
                <button
                    type="button"
                    className="primary-button"
                    onClick={handleCollect}
                    disabled={collecting}
                >
                    {collecting ? '采集中…' : '一键立即采集'}
                </button>
            </header>

            {notice ? <div className="notice success">{notice}</div> : null}
            {error ? <div className="notice error">{error}</div> : null}

            <div className="filter-row">
                <div className="filter-group" role="group" aria-label="影响等级筛选">
                    <button
                        type="button"
                        className={`filter-chip ${impact === 'ALL' ? 'active' : ''}`}
                        onClick={() => {
                            setImpact('ALL');
                            setPage(1);
                        }}
                    >
                        全部
                    </button>
                    {IMPACT_LEVELS.map((level) => (
                        <button
                            type="button"
                            key={level}
                            className={`filter-chip ${impact === level ? 'active' : ''}`}
                            onClick={() => {
                                setImpact(level);
                                setPage(1);
                            }}
                        >
                            {impactLabel(level)}
                        </button>
                    ))}
                </div>
                <select
                    className="select-control"
                    value={techStack}
                    aria-label="技术栈筛选"
                    onChange={(event) => {
                        setTechStack(event.target.value);
                        setPage(1);
                    }}
                >
                    <option value="">全部技术栈</option>
                    {TECH_STACKS.map((stack) => (
                        <option value={stack} key={stack}>
                            {stack}
                        </option>
                    ))}
                </select>
                <input
                    className="text-control search-control"
                    value={keyword}
                    placeholder="搜索标题、摘要或正文关键词"
                    aria-label="关键词搜索"
                    onChange={(event) => setKeyword(event.target.value)}
                />
                <button
                    type="button"
                    className="ghost-button"
                    onClick={() => setRefreshToken((token) => token + 1)}
                    disabled={loading}
                >
                    刷新
                </button>
            </div>

            {loading ? (
                <div className="card-grid">
                    {Array.from({ length: 6 }).map((_, index) => (
                        <div className="skeleton-card" key={index} />
                    ))}
                </div>
            ) : items.length === 0 ? (
                <div className="empty-state">
                    <strong>当前筛选条件下暂无动态</strong>
                    <p>可以调整筛选条件，或点击「一键立即采集」拉取最新华为云动态。</p>
                </div>
            ) : (
                <div className="card-grid">
                    {items.map((item) => {
                        const linkable = isSafeHttpUrl(item.url);
                        return (
                            <article className="pulse-card" key={item.id}>
                                <div className="pulse-card-head">
                                    <span className={impactClass(item.impactLevel)}>
                                        {impactLabel(item.impactLevel)}
                                    </span>
                                    <span className="micro-text">{formatDate(item.publishedAt ?? item.createdAt)}</span>
                                </div>
                                <h2>
                                    {linkable ? (
                                        <a href={item.url} target="_blank" rel="noopener noreferrer">
                                            {item.title}
                                        </a>
                                    ) : (
                                        item.title
                                    )}
                                </h2>
                                <div className="tag-row">
                                    {item.techStacks.length > 0 ? (
                                        item.techStacks.map((stack) => (
                                            <span className="tag" key={stack}>
                                                {stack}
                                            </span>
                                        ))
                                    ) : (
                                        <span className="tag muted">通用</span>
                                    )}
                                    <span className="tag mode-tag">{item.generationMode}</span>
                                </div>
                                <p className="pulse-summary">{item.aiSummary}</p>
                                {item.actionAdvice.length > 0 ? (
                                    <ul className="advice-list">
                                        {item.actionAdvice.slice(0, 3).map((advice) => (
                                            <li key={advice}>{advice}</li>
                                        ))}
                                    </ul>
                                ) : null}
                                <button
                                    type="button"
                                    className="text-button"
                                    onClick={() => void openDetail(item)}
                                >
                                    查看 Snapshot Diff
                                </button>
                            </article>
                        );
                    })}
                </div>
            )}

            {pageData && pageData.pageCount > 1 ? (
                <div className="pagination">
                    <button
                        type="button"
                        className="ghost-button"
                        disabled={page <= 1}
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                    >
                        上一页
                    </button>
                    <span>
                        第 {pageData.page} / {pageData.pageCount} 页，共 {pageData.total} 条
                    </span>
                    <button
                        type="button"
                        className="ghost-button"
                        disabled={page >= pageData.pageCount}
                        onClick={() => setPage((current) => current + 1)}
                    >
                        下一页
                    </button>
                </div>
            ) : null}

            {detail || detailLoading ? (
                <Modal
                    title={detail?.item.title ?? '正在加载动态详情'}
                    subtitle={
                        detail
                            ? `${impactLabel(detail.item.impactLevel)} · ${formatDate(
                                detail.item.createdAt,
                            )}`
                            : undefined
                    }
                    onClose={() => {
                        setDetail(null);
                        setDetailLoading(false);
                    }}
                >
                    {detailLoading ? (
                        <div className="loading-panel">正在加载 Snapshot Diff…</div>
                    ) : detail ? (
                        <div className="detail-body">
                            <div className="tag-row">
                                {detail.item.techStacks.map((stack) => (
                                    <span className="tag" key={stack}>
                                        {stack}
                                    </span>
                                ))}
                                <span className="tag mode-tag">{detail.item.generationMode}</span>
                            </div>
                            <p className="detail-summary">{detail.item.aiSummary}</p>
                            {detail.item.actionAdvice.length > 0 ? (
                                <div className="detail-section">
                                    <h3>开发者行动建议</h3>
                                    <ul className="advice-list">
                                        {detail.item.actionAdvice.map((advice) => (
                                            <li key={advice}>{advice}</li>
                                        ))}
                                    </ul>
                                </div>
                            ) : null}
                            <div className="detail-section">
                                <h3>Snapshot Diff</h3>
                                {detail.snapshotDiffs.length === 0 ? (
                                    <p className="muted-text">该动态暂无同 URL 正文变更记录。</p>
                                ) : (
                                    detail.snapshotDiffs.map((diff) => (
                                        <article className="diff-card" key={diff.id}>
                                            <p className="micro-text">{formatDate(diff.detectedAt)}</p>
                                            <p>{diff.diffSummary}</p>
                                            {diff.addedLines.length > 0 ? (
                                                <div className="diff-lines">
                                                    <span>新增</span>
                                                    <ul>
                                                        {diff.addedLines.slice(0, 12).map((line, index) => (
                                                            <li className="diff-add" key={`${diff.id}-add-${index}`}>
                                                                + {line}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            ) : null}
                                            {diff.removedLines.length > 0 ? (
                                                <div className="diff-lines">
                                                    <span>删除</span>
                                                    <ul>
                                                        {diff.removedLines.slice(0, 12).map((line, index) => (
                                                            <li className="diff-remove" key={`${diff.id}-remove-${index}`}>
                                                                - {line}
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </div>
                                            ) : null}
                                        </article>
                                    ))
                                )}
                            </div>
                            {isSafeHttpUrl(detail.item.url) ? (
                                <a
                                    className="primary-link"
                                    href={detail.item.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                >
                                    打开华为云官方原文
                                </a>
                            ) : null}
                        </div>
                    ) : null}
                </Modal>
            ) : null}
        </section>
    );
}