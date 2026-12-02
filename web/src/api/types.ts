export const IMPACT_LEVELS = ['HIGH', 'MEDIUM', 'INFO'] as const;
export type ImpactLevel = (typeof IMPACT_LEVELS)[number];

export const TECH_STACKS = [
    'RDS',
    'DCS',
    'ECS',
    'ModelArts',
    'openGauss',
    'CodeArts',
    'ICT_CONTEST',
] as const;
export type TechStack = (typeof TECH_STACKS)[number];

export const DIGEST_FREQUENCIES = ['IMMEDIATE', 'DAILY'] as const;
export type DigestFrequency = (typeof DIGEST_FREQUENCIES)[number];

export type GenerationMode = 'MAAS' | 'LOCAL_RULE';
export type DeliveryMode = 'SMTP' | 'DRY_RUN';
export type DeliveryStatus = 'SENT' | 'DRY_RUN' | 'FAILED';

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
        mode: GenerationMode;
        configured: boolean;
    };
    mail: {
        enabled: boolean;
        mode: DeliveryMode;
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

export interface PulseItem {
    id: string;
    sourceId: string;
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

export interface ItemPage {
    items: PulseItem[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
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

export interface ItemDetail {
    item: PulseItem;
    snapshotDiffs: SnapshotDiff[];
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
    results: Array<{
        sourceCode: string;
        sourceName: string;
        fetched: number;
        inserted: number;
        duplicates: number;
        changed: number;
        diffs: number;
        status: string;
        error?: string;
    }>;
}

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

export interface SubscriptionCreateInput {
    subscriberName?: string;
    email: string;
    techStacks: string[];
    minImpactLevel: ImpactLevel;
    digestFrequency: DigestFrequency;
    active: boolean;
}

export interface SubscriptionUpdateInput {
    subscriberName?: string;
    email?: string;
    techStacks?: string[];
    minImpactLevel?: ImpactLevel;
    digestFrequency?: DigestFrequency;
    active?: boolean;
}

export interface DeliverySummary {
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

export interface DeliveryLog extends Omit<DeliverySummary, 'hasHtmlPreview'> {
    htmlPreview: string;
}

export interface DeliveryPage {
    items: DeliverySummary[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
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

export interface DispatchResult {
    startedAt: string;
    finishedAt: string;
    subscriptionsProcessed: number;
    delivered: number;
    skipped: number;
    failed: number;
    dryRun: number;
    results: Array<{
        subscriptionId: string;
        email: string;
        subscriberName: string;
        itemIds: string[];
        status: 'SENT' | 'DRY_RUN' | 'FAILED' | 'SKIPPED';
        deliveryMode: DeliveryMode | null;
        dedupKey: string | null;
        subject: string | null;
        error?: string;
    }>;
}