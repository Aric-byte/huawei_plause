import type {
    AskAnswer,
    CapabilityReport,
    CollectResult,
    DeliveryLog,
    DeliveryPage,
    DispatchResult,
    ImpactLevel,
    ItemDetail,
    ItemPage,
    Subscription,
    SubscriptionCreateInput,
    SubscriptionUpdateInput,
} from './types';

const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

interface ApiEnvelope<T> {
    code: string | number;
    message: string;
    data: T | null;
    traceId: string;
}

export class ApiError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(message: string, status: number, code: string) {
        super(message);
        this.name = 'ApiError';
        this.status = status;
        this.code = code;
    }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('accept', 'application/json');
    if (init.body !== undefined) {
        headers.set('content-type', 'application/json; charset=utf-8');
    }

    let response: Response;
    try {
        response = await fetch(`${API_BASE}${path}`, { ...init, headers });
    } catch {
        throw new ApiError('无法连接 HuaweiPulse 服务，请确认单端口后端已启动。', 0, 'NETWORK_ERROR');
    }

    let payload: unknown;
    try {
        payload = await response.json();
    } catch {
        throw new ApiError('服务返回了非法 JSON 响应。', response.status, 'INVALID_RESPONSE');
    }

    const envelope = payload as ApiEnvelope<T>;
    if (!response.ok || envelope.code !== 0 || envelope.data === null) {
        throw new ApiError(
            envelope.message || `请求失败（HTTP ${response.status}）`,
            response.status,
            String(envelope.code ?? 'UNKNOWN'),
        );
    }
    return envelope.data;
}

function queryString(values: Record<string, string | number | undefined>): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
        if (value !== undefined && value !== '') {
            params.set(key, String(value));
        }
    }
    const encoded = params.toString();
    return encoded.length > 0 ? `?${encoded}` : '';
}

export interface ItemListFilters {
    page: number;
    pageSize: number;
    impactLevel?: ImpactLevel;
    techStack?: string;
    keyword?: string;
}

export const api = {
    capabilities: () => request<CapabilityReport>('/api/v1/capabilities'),

    collect: (sourceCode?: string) =>
        request<CollectResult>('/api/v1/items/collect', {
            method: 'POST',
            body: JSON.stringify(sourceCode ? { sourceCode } : {}),
        }),

    listItems: (filters: ItemListFilters) =>
        request<ItemPage>(
            `/api/v1/items${queryString({
                page: filters.page,
                pageSize: filters.pageSize,
                impactLevel: filters.impactLevel,
                techStack: filters.techStack,
                keyword: filters.keyword,
            })}`,
        ),

    getItem: (itemId: string) => request<ItemDetail>(`/api/v1/items/${itemId}`),

    listSubscriptions: () =>
        request<{ subscriptions: Subscription[] }>('/api/v1/subscriptions'),

    createSubscription: (input: SubscriptionCreateInput) =>
        request<Subscription>('/api/v1/subscriptions', {
            method: 'POST',
            body: JSON.stringify(input),
        }),

    updateSubscription: (subscriptionId: string, input: SubscriptionUpdateInput) =>
        request<Subscription>(`/api/v1/subscriptions/${subscriptionId}`, {
            method: 'PATCH',
            body: JSON.stringify(input),
        }),

    dispatch: () =>
        request<DispatchResult>('/api/v1/deliveries/dispatch', {
            method: 'POST',
            body: JSON.stringify({}),
        }),

    sendTest: (subscriptionId: string) =>
        request<DeliveryLog>('/api/v1/deliveries/test', {
            method: 'POST',
            body: JSON.stringify({ subscriptionId }),
        }),

    listDeliveries: (page: number, pageSize: number, subscriptionId?: string) =>
        request<DeliveryPage>(
            `/api/v1/deliveries${queryString({ page, pageSize, subscriptionId })}`,
        ),

    getDelivery: (deliveryId: string) =>
        request<DeliveryLog>(`/api/v1/deliveries/${deliveryId}`),

    ask: (question: string) =>
        request<AskAnswer>('/api/v1/ask', {
            method: 'POST',
            body: JSON.stringify({ question }),
        }),
};