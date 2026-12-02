export const IMPACT_LEVELS = ['HIGH', 'MEDIUM', 'INFO'] as const;
export type ImpactLevel = (typeof IMPACT_LEVELS)[number];

export const SOURCE_TYPES = ['RSS', 'HTML', 'FIXTURE'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const GENERATION_MODES = ['MAAS', 'LOCAL_RULE'] as const;
export type GenerationMode = (typeof GENERATION_MODES)[number];

export interface PulseSource {
    id: string;
    code: string;
    name: string;
    sourceType: SourceType;
    url: string;
    defaultStacks: string[];
    enabled: boolean;
    lastFetchedAt: string | null;
    lastStatus: string | null;
    createdAt: string;
}

export interface RawContentItem {
    externalId: string | null;
    title: string;
    url: string;
    publishedAt: string | null;
    content: string;
}

export interface PulseAnalysis {
    impactLevel: ImpactLevel;
    techStacks: string[];
    aiSummary: string;
    actionAdvice: string[];
    generationMode: GenerationMode;
}

export interface PulseItem {
    id: string;
    sourceId: string;
    externalId: string | null;
    title: string;
    url: string;
    publishedAt: string | null;
    rawExcerpt: string;
    contentText: string;
    contentSha256: string;
    impactLevel: ImpactLevel;
    techStacks: string[];
    aiSummary: string;
    actionAdvice: string[];
    generationMode: GenerationMode;
    createdAt: string;
    updatedAt: string;
}

export interface SnapshotDiff {
    id: string;
    itemId: string;
    sourceUrl: string;
    prevSha256: string;
    currSha256: string;
    diffSummary: string;
    addedLines: string[];
    removedLines: string[];
    detectedAt: string;
}

export interface ItemQuery {
    page: number;
    pageSize: number;
    impactLevel?: ImpactLevel;
    techStack?: string;
    keyword?: string;
}

export interface ItemPage {
    items: PulseItem[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
}

export interface CollectSourceResult {
    sourceCode: string;
    sourceName: string;
    fetched: number;
    inserted: number;
    duplicates: number;
    changed: number;
    diffs: number;
    status: string;
    generationMode?: GenerationMode;
    error?: string;
}

export interface CollectResult {
    startedAt: string;
    finishedAt: string;
    durationMs: number;
    generationMode: GenerationMode;
    sourcesProcessed: number;
    inserted: number;
    duplicates: number;
    changed: number;
    diffs: number;
    skippedReason?: 'LOCKED' | 'RATE_LIMITED';
    retryAfterSeconds?: number;
    results: CollectSourceResult[];
}

export interface AskCitation {
    id: string;
    title: string;
    url: string;
    impactLevel: ImpactLevel;
    techStacks: string[];
}

export interface AskAnswer {
    answer: string;
    citations: AskCitation[];
    generationMode: GenerationMode;
}

export const DIGEST_FREQUENCIES = ['IMMEDIATE', 'DAILY'] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];

export const DELIVERY_MODES = ['SMTP', 'DRY_RUN'] as const;
export type DeliveryMode = (typeof DELIVERY_MODES)[number];

export const DELIVERY_STATUSES = ['SENT', 'DRY_RUN', 'FAILED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export interface Subscription {
    id: string;
    subscriberName: string;
    email: string;
    techStacks: string[];
    minImpactLevel: ImpactLevel;
    digestFrequency: DigestFrequency;
    active: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface DeliveryLog {
    id: string;
    subscriptionId: string | null;
    itemIds: string[];
    dedupKey: string;
    deliveryMode: DeliveryMode;
    status: DeliveryStatus;
    subject: string;
    htmlPreview: string;
    errorMessage: string | null;
    sentAt: string;
}

export interface DeliveryLogSummary {
    id: string;
    subscriptionId: string | null;
    itemIds: string[];
    dedupKey: string;
    deliveryMode: DeliveryMode;
    status: DeliveryStatus;
    subject: string;
    errorMessage: string | null;
    sentAt: string;
    hasHtmlPreview: boolean;
}

export interface DeliveryPage {
    items: DeliveryLogSummary[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
}

export interface DeliveryQuery {
    page: number;
    pageSize: number;
    subscriptionId?: string;
}

export interface DispatchItemResult {
    subscriptionId: string;
    email: string;
    subscriberName: string;
    itemIds: string[];
    status: 'SENT' | 'DRY_RUN' | 'FAILED' | 'SKIPPED';
    deliveryMode: DeliveryMode | null;
    dedupKey: string | null;
    subject: string | null;
    error?: string;
}

export interface DispatchResult {
    startedAt: string;
    finishedAt: string;
    subscriptionsProcessed: number;
    delivered: number;
    skipped: number;
    failed: number;
    dryRun: number;
    results: DispatchItemResult[];
}

export interface CapabilityReport {
    service: string;
    version: string;
    timestamp: string;
    database: {
        driver: 'POSTGRES' | 'MEMORY';
        connected: boolean;
        mode: 'POSTGRES' | 'MEMORY';
    };
    redis: {
        enabled: boolean;
        mode: 'REDIS' | 'DEGRADED_MEMORY' | 'DISABLED';
        connected: boolean;
        bound: number;
    };
    maas: {
        providerType: 'NONE' | 'MAAS';
        mode: 'LOCAL_RULE' | 'MAAS';
        configured: boolean;
    };
    mail: {
        enabled: boolean;
        mode: 'DRY_RUN' | 'SMTP';
    };
    features: {
        collect: boolean;
        ask: boolean;
        snapshotDiff: boolean;
        localFallback: boolean;
        xssSafeText: boolean;
        delivery: boolean;
    };
}

export interface HealthReport {
    status: 'ok' | 'degraded';
    service: string;
    version: string;
    timestamp: string;
    uptimeSeconds: number;
    database: {
        driver: 'POSTGRES' | 'MEMORY';
        connected: boolean;
        note: string;
    };
    redis: {
        enabled: boolean;
        mode: 'REDIS' | 'DEGRADED_MEMORY' | 'DISABLED';
        connected: boolean;
        bound: number;
    };
    maas: {
        providerType: 'NONE' | 'MAAS';
        mode: 'LOCAL_RULE' | 'MAAS';
    };
    mail: {
        enabled: boolean;
        mode: 'DRY_RUN' | 'SMTP';
    };
}