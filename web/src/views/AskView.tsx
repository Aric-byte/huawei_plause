import { useState } from 'react';
import type { FormEvent } from 'react';

import { api } from '../api/client';
import type { AskAnswer } from '../api/types';
import { errorMessage, impactLabel, isSafeHttpUrl } from '../utils/format';

const SUGGESTIONS = [
    '最近 RDS 和 openGauss 有什么高影响变更？',
    '最近有哪些 DCS Redis 的规格或性能优化？',
    'ModelArts 与 MaaS 有哪些新特性值得关注？',
    '近期 CodeArts 是否有废弃或不兼容变更？',
];

export function AskView() {
    const [question, setQuestion] = useState('');
    const [answer, setAnswer] = useState<AskAnswer | null>(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const trimmed = question.trim();
        if (trimmed.length < 2) {
            setError('请输入至少 2 个字符的问题。');
            return;
        }
        setLoading(true);
        setError(null);
        try {
            setAnswer(await api.ask(trimmed));
        } catch (cause) {
            setError(errorMessage(cause));
        } finally {
            setLoading(false);
        }
    };

    return (
        <section className="view">
            <header className="view-head">
                <div>
                    <p className="eyebrow">ECOSYSTEM COPILOT</p>
                    <h1>生态智能问答</h1>
                    <p className="view-desc">
                        基于已采集的华为云动态进行问答，回答明确标注生成模式，并附可追溯的引用条目。
                    </p>
                </div>
                {answer ? (
                    <span className={`mode-pill ${answer.generationMode === 'MAAS' ? 'good' : 'muted'}`}>
                        {answer.generationMode}
                    </span>
                ) : null}
            </header>

            {error ? <div className="notice error">{error}</div> : null}

            <div className="ask-layout">
                <section className="panel ask-panel">
                    <form onSubmit={(event) => void submit(event)}>
                        <label className="field">
                            <span>你想了解什么？</span>
                            <textarea
                                className="text-control textarea-control"
                                rows={5}
                                value={question}
                                placeholder="例如：最近 RDS 和 ModelArts 有哪些需要开发者重点关注的高影响变更？"
                                onChange={(event) => setQuestion(event.target.value)}
                            />
                        </label>
                        <button type="submit" className="primary-button full-width" disabled={loading}>
                            {loading ? '分析中…' : '提问并检索已采集动态'}
                        </button>
                    </form>
                    <div className="suggestion-row">
                        {SUGGESTIONS.map((suggestion) => (
                            <button
                                type="button"
                                className="filter-chip"
                                key={suggestion}
                                onClick={() => setQuestion(suggestion)}
                            >
                                {suggestion}
                            </button>
                        ))}
                    </div>
                </section>

                <section className="panel answer-panel">
                    <div className="panel-head">
                        <h2>回答与引用</h2>
                        {answer ? <span className="micro-text">{answer.citations.length} 条引用</span> : null}
                    </div>
                    {loading ? (
                        <div className="loading-panel">正在检索已采集动态并生成回答…</div>
                    ) : answer ? (
                        <div className="answer-stack">
                            <p className="answer-text">{answer.answer}</p>
                            {answer.citations.length > 0 ? (
                                <div className="citation-grid">
                                    {answer.citations.map((citation) => {
                                        const linkable = isSafeHttpUrl(citation.url);
                                        return (
                                            <article className="citation-card" key={citation.id}>
                                                <div className="pulse-card-head">
                                                    <span className={`impact-badge impact-${citation.impactLevel.toLowerCase()}`}>
                                                        {impactLabel(citation.impactLevel)}
                                                    </span>
                                                    <span className="micro-text">#{citation.id}</span>
                                                </div>
                                                <h3>
                                                    {linkable ? (
                                                        <a
                                                            href={citation.url}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                        >
                                                            {citation.title}
                                                        </a>
                                                    ) : (
                                                        citation.title
                                                    )}
                                                </h3>
                                                <div className="tag-row">
                                                    {citation.techStacks.map((stack) => (
                                                        <span className="tag" key={stack}>
                                                            {stack}
                                                        </span>
                                                    ))}
                                                </div>
                                            </article>
                                        );
                                    })}
                                </div>
                            ) : (
                                <p className="muted-text">当前没有匹配到可引用的已采集动态。</p>
                            )}
                        </div>
                    ) : (
                        <div className="empty-state compact">
                            <strong>等待你的问题</strong>
                            <p>问题会基于近期已采集动态检索，并返回带官方链接的引用卡片。</p>
                        </div>
                    )}
                </section>
            </div>
        </section>
    );
}