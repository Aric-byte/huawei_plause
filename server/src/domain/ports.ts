import type {
    AskAnswer,
    DeliveryLog,
    DeliveryMode,
    DeliveryPage,
    DeliveryQuery,
    DeliveryStatus,
    DigestFrequency,
    GenerationMode,
    ImpactLevel,
    ItemPage,
    ItemQuery,
    PulseAnalysis,
    PulseItem,
    PulseSource,
    RawContentItem,
    SnapshotDiff,
    Subscription,
} from './types.js';

export interface FetchOptions {
    timeoutMs: number;
    maxItems: number;
}

export interface SourceFetcher {
    readonly kind: 'PUBLIC_HTTP' | 'FIXTURE';
    supports(source: PulseSource): boolean;
    fetch(source: PulseSource, options: FetchOptions): Promise<RawContentItem[]>;
}

export interface SourceRepository {
    listSources(): Promise<PulseSource[]>;
    getSourceByCode(code: string): Promise<PulseSource | null>;
    updateSourceStatus(sourceId: string, status: string, fetchedAt: Date): Promise<void>;
}

export interface ItemInsertInput {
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
}

export interface ItemUpdateInput {
    title: string;
    externalId: string | null;
    publishedAt: string | null;
    rawExcerpt: string;
    contentText: string;
    contentSha256: string;
    impactLevel: ImpactLevel;
    techStacks: string[];
    aiSummary: string;
    actionAdvice: string[];
    generationMode: GenerationMode;
}

export interface SnapshotDiffInput {
    itemId: string;
    sourceUrl: string;
    prevSha256: string;
    currSha256: string;
    diffSummary: string;
    addedLines: string[];
    removedLines: string[];
    detectedAt: Date;
}

export interface ItemRepository {
    findBySha256(contentSha256: string): Promise<PulseItem | null>;
    findLatestBySourceUrl(sourceId: string, url: string): Promise<PulseItem | null>;
    insertItem(input: ItemInsertInput): Promise<PulseItem>;
    updateItemContent(itemId: string, input: ItemUpdateInput): Promise<PulseItem>;
    insertSnapshotDiff(input: SnapshotDiffInput): Promise<SnapshotDiff>;
    listItems(query: ItemQuery): Promise<ItemPage>;
    getItemById(itemId: string): Promise<PulseItem | null>;
    listSnapshotDiffs(itemId: string): Promise<SnapshotDiff[]>;
}
export interface RateLimitResult {
    allowed: boolean;
    retryAfterSeconds: number;
}

export interface LockHandle {
    key: string;
    token: string;
    ttlMs: number;
}

export interface CacheHealth {
    enabled: boolean;
    mode: 'REDIS' | 'DEGRADED_MEMORY' | 'DISABLED';
    connected: boolean;
    bound: number;
}

export interface PulseCache {
    getItemPage(cacheKey: string): Promise<ItemPage | null>;
    setItemPage(cacheKey: string, page: ItemPage, ttlSeconds: number): Promise<void>;
    invalidateItemCaches(): Promise<number>;
    isDuplicate(contentSha256: string): Promise<boolean>;
    rememberFingerprint(contentSha256: string, ttlSeconds: number): Promise<void>;
    acquireRateLimit(scope: string, ttlSeconds: number): Promise<RateLimitResult>;
    acquireLock(scope: string, ttlMs: number): Promise<LockHandle | null>;
    releaseLock(handle: LockHandle): Promise<boolean>;
    health(): Promise<CacheHealth>;
    close(): Promise<void>;
}

export interface IntelligenceAnalyzeInput {
    title: string;
    content: string;
    defaultStacks?: readonly string[];
}

export interface AskRequest {
    question: string;
    items: PulseItem[];
}

export interface IntelligencePort {
    readonly mode: 'MAAS' | 'LOCAL_RULE';
    analyze(input: IntelligenceAnalyzeInput): Promise<PulseAnalysis>;
    answer(request: AskRequest): Promise<AskAnswer>;
}
export interface SubscriptionCreateInput {
    subscriberName: string;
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

export interface SubscriptionRepository {
    listSubscriptions(): Promise<Subscription[]>;
    getSubscriptionById(subscriptionId: string): Promise<Subscription | null>;
    findSubscriptionByEmail(email: string): Promise<Subscription | null>;
    createSubscription(input: SubscriptionCreateInput): Promise<Subscription>;
    updateSubscription(
        subscriptionId: string,
        patch: SubscriptionUpdateInput,
    ): Promise<Subscription | null>;
}

export interface DeliveryInsertInput {
    subscriptionId: string | null;
    itemIds: string[];
    dedupKey: string;
    deliveryMode: DeliveryMode;
    status: DeliveryStatus;
    subject: string;
    htmlPreview: string;
    errorMessage: string | null;
    sentAt: Date;
}

export interface DeliveryRepository {
    findDeliveryByDedupKey(dedupKey: string): Promise<DeliveryLog | null>;
    saveDelivery(input: DeliveryInsertInput): Promise<DeliveryLog>;
    listDeliveries(query: DeliveryQuery): Promise<DeliveryPage>;
    getDeliveryById(deliveryId: string): Promise<DeliveryLog | null>;
    listDeliveredItemIds(subscriptionId: string): Promise<string[]>;
}

export interface MailMessage {
    to: string;
    subject: string;
    html: string;
    text: string;
}

export interface MailSendResult {
    mode: DeliveryMode;
    status: DeliveryStatus;
    errorMessage?: string;
}

export interface MailPort {
    readonly mode: DeliveryMode;
    send(message: MailMessage): Promise<MailSendResult>;
}