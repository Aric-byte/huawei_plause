import { useCallback, useEffect, useState } from 'react';

import { api } from './api/client';
import type { CapabilityReport } from './api/types';
import { StatusBar } from './components/StatusBar';
import { errorMessage } from './utils/format';
import { AskView } from './views/AskView';
import { DeliveriesView } from './views/DeliveriesView';
import { RadarView } from './views/RadarView';
import { SubscriptionsView } from './views/SubscriptionsView';

type ViewKey = 'radar' | 'subscriptions' | 'deliveries' | 'ask';

const TABS: Array<{ key: ViewKey; index: string; label: string; hint: string }> = [
    { key: 'radar', index: '01', label: '动态雷达', hint: '筛选与 Diff' },
    { key: 'subscriptions', index: '02', label: '精准订阅', hint: '画像与测试' },
    { key: 'deliveries', index: '03', label: '推送审计', hint: '邮件预览' },
    { key: 'ask', index: '04', label: '智能问答', hint: '引用溯源' },
];

export function App() {
    const [activeView, setActiveView] = useState<ViewKey>('radar');
    const [capabilities, setCapabilities] = useState<CapabilityReport | null>(null);
    const [capabilityLoading, setCapabilityLoading] = useState(true);
    const [capabilityError, setCapabilityError] = useState<string | null>(null);

    const refreshCapabilities = useCallback(async () => {
        setCapabilityLoading(true);
        setCapabilityError(null);
        try {
            setCapabilities(await api.capabilities());
        } catch (cause) {
            setCapabilityError(errorMessage(cause));
        } finally {
            setCapabilityLoading(false);
        }
    }, []);

    useEffect(() => {
        void refreshCapabilities();
        const timer = window.setInterval(() => {
            void refreshCapabilities();
        }, 30_000);
        return () => window.clearInterval(timer);
    }, [refreshCapabilities]);

    return (
        <div className="app-shell">
            <div className="ambient-grid" aria-hidden="true" />

            <header className="app-header">
                <div className="brand">
                    <div className="brand-mark" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                    </div>
                    <div>
                        <p className="brand-kicker">HUAWEI CLOUD ECOSYSTEM</p>
                        <h1>HuaweiPulse Agent</h1>
                        <p className="brand-sub">动态感知 · 变更分级 · 精准推送</p>
                    </div>
                </div>
                <div className="header-meta">
                    <span className="live-dot" aria-hidden="true" />
                    <span>单端口工作台</span>
                    <span className="version">v{capabilities?.version ?? '0.1.0'}</span>
                </div>
            </header>

            <StatusBar
                capabilities={capabilities}
                loading={capabilityLoading}
                error={capabilityError}
                onRefresh={() => void refreshCapabilities()}
            />

            <nav className="view-tabs" aria-label="功能视图">
                {TABS.map((tab) => (
                    <button
                        type="button"
                        key={tab.key}
                        className={`view-tab ${activeView === tab.key ? 'active' : ''}`}
                        onClick={() => setActiveView(tab.key)}
                    >
                        <span className="tab-index">{tab.index}</span>
                        <span>
                            <strong>{tab.label}</strong>
                            <small>{tab.hint}</small>
                        </span>
                    </button>
                ))}
            </nav>

            <main className="view-stage">
                {activeView === 'radar' ? <RadarView /> : null}
                {activeView === 'subscriptions' ? (
                    <SubscriptionsView onOpenDeliveries={() => setActiveView('deliveries')} />
                ) : null}
                {activeView === 'deliveries' ? <DeliveriesView /> : null}
                {activeView === 'ask' ? <AskView /> : null}
            </main>

            <footer className="app-footer">
                <span>HuaweiPulse Agent · 华为云生态动态智能感知与精准推送</span>
                <span>外部内容已做 XSS 安全清洗 · 邮件预览使用 sandbox iframe</span>
            </footer>
        </div>
    );
}