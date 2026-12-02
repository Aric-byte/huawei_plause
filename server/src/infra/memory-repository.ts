import type {
    DeliveryLog,
    DeliveryLogSummary,
    DeliveryPage,
    DeliveryQuery,
    ItemPage,
    ItemQuery,
    PulseItem,
    PulseSource,
    SnapshotDiff,
    Subscription,
} from '../domain/types.js';
import type {
    DeliveryInsertInput,
    DeliveryRepository,
    ItemInsertInput,
    ItemRepository,
    ItemUpdateInput,
    SnapshotDiffInput,
    SourceRepository,
    SubscriptionCreateInput,
    SubscriptionRepository,
    SubscriptionUpdateInput,
} from '../domain/ports.js';
import { isTestDeliveryDedupKey } from '../domain/subscription.js';
import { createDefaultSources } from './default-sources.js';

function clone<T>(value: T): T {
    return structuredClone(value);
}

function toDeliverySummary(log: DeliveryLog): DeliveryLogSummary {
    return {
        id: log.id,
        subscriptionId: log.subscriptionId,
        itemIds: [...log.itemIds],
        dedupKey: log.dedupKey,
        deliveryMode: log.deliveryMode,
        status: log.status,
        subject: log.subject,
        errorMessage: log.errorMessage,
        sentAt: log.sentAt,
        hasHtmlPreview: log.htmlPreview.length > 0,
    };
}

/**
 * 有界内存仓储：用于单元测试、离线演示以及 PostgreSQL 不可用时的优雅降级。
 */
export class MemoryRepository
    implements SourceRepository, ItemRepository, SubscriptionRepository, DeliveryRepository {
    private readonly sources: PulseSource[];
    private readonly items: PulseItem[] = [];
    private readonly diffs: SnapshotDiff[] = [];
    private readonly subscriptions: Subscription[] = [];
    private readonly deliveries: DeliveryLog[] = [];
    private nextItemId = 1;
    private nextDiffId = 1;
    private nextSubscriptionId = 1;
    private nextDeliveryId = 1;

    constructor(options: { now?: Date } = {}) {
        this.sources = createDefaultSources(options.now ?? new Date());
    }

    async listSources(): Promise<PulseSource[]> {
        return clone(this.sources);
    }

    async getSourceByCode(code: string): Promise<PulseSource | null> {
        const source = this.sources.find((candidate) => candidate.code === code);
        return source ? clone(source) : null;
    }

    async updateSourceStatus(sourceId: string, status: string, fetchedAt: Date): Promise<void> {
        const source = this.sources.find((candidate) => candidate.id === sourceId);
        if (!source) {
            return;
        }
        source.lastStatus = status;
        source.lastFetchedAt = fetchedAt.toISOString();
    }

    async findBySha256(contentSha256: string): Promise<PulseItem | null> {
        const item = this.items.find((candidate) => candidate.contentSha256 === contentSha256);
        return item ? clone(item) : null;
    }

    async findLatestBySourceUrl(sourceId: string, url: string): Promise<PulseItem | null> {
        const matched = this.items
            .filter((candidate) => candidate.sourceId === sourceId && candidate.url === url)
            .sort((a, b) => {
                const byUpdated = b.updatedAt.localeCompare(a.updatedAt);
                return byUpdated !== 0 ? byUpdated : Number(b.id) - Number(a.id);
            });
        const latest = matched[0];
        return latest ? clone(latest) : null;
    }

    async insertItem(input: ItemInsertInput): Promise<PulseItem> {
        const timestamp = new Date().toISOString();
        const item: PulseItem = {
            ...clone(input),
            id: String(this.nextItemId),
            createdAt: timestamp,
            updatedAt: timestamp,
        };
        this.nextItemId += 1;
        this.items.push(item);
        return clone(item);
    }

    async updateItemContent(itemId: string, input: ItemUpdateInput): Promise<PulseItem> {
        const index = this.items.findIndex((candidate) => candidate.id === itemId);
        if (index < 0) {
            throw new Error(`动态不存在：${itemId}`);
        }
        const existing = this.items[index] as PulseItem;
        const updated: PulseItem = {
            ...existing,
            ...clone(input),
            updatedAt: new Date().toISOString(),
        };
        this.items[index] = updated;
        return clone(updated);
    }

    async insertSnapshotDiff(input: SnapshotDiffInput): Promise<SnapshotDiff> {
        const diff: SnapshotDiff = {
            id: String(this.nextDiffId),
            itemId: input.itemId,
            sourceUrl: input.sourceUrl,
            prevSha256: input.prevSha256,
            currSha256: input.currSha256,
            diffSummary: input.diffSummary,
            addedLines: [...input.addedLines],
            removedLines: [...input.removedLines],
            detectedAt: input.detectedAt.toISOString(),
        };
        this.nextDiffId += 1;
        this.diffs.push(diff);
        return clone(diff);
    }

    async listItems(query: ItemQuery): Promise<ItemPage> {
        const keyword = query.keyword?.toLowerCase();
        const matched = this.items.filter((item) => {
            if (query.impactLevel && item.impactLevel !== query.impactLevel) {
                return false;
            }
            if (query.techStack && !item.techStacks.includes(query.techStack)) {
                return false;
            }
            if (keyword) {
                const haystack = `${item.title}\n${item.aiSummary}\n${item.contentText}`.toLowerCase();
                if (!haystack.includes(keyword)) {
                    return false;
                }
            }
            return true;
        });

        matched.sort((a, b) => {
            const byCreated = b.createdAt.localeCompare(a.createdAt);
            return byCreated !== 0 ? byCreated : Number(b.id) - Number(a.id);
        });

        const total = matched.length;
        const start = (query.page - 1) * query.pageSize;
        const paged = matched.slice(start, start + query.pageSize).map((item) => clone(item));

        return {
            items: paged,
            total,
            page: query.page,
            pageSize: query.pageSize,
            pageCount: total === 0 ? 0 : Math.ceil(total / query.pageSize),
        };
    }

    async getItemById(itemId: string): Promise<PulseItem | null> {
        const item = this.items.find((candidate) => candidate.id === itemId);
        return item ? clone(item) : null;
    }

    async listSnapshotDiffs(itemId: string): Promise<SnapshotDiff[]> {
        return this.diffs
            .filter((diff) => diff.itemId === itemId)
            .sort((a, b) => b.detectedAt.localeCompare(a.detectedAt))
            .map((diff) => clone(diff));
    }

    async listSubscriptions(): Promise<Subscription[]> {
        return this.subscriptions
            .slice()
            .sort((a, b) => Number(a.id) - Number(b.id))
            .map((subscription) => clone(subscription));
    }

    async getSubscriptionById(subscriptionId: string): Promise<Subscription | null> {
        const subscription = this.subscriptions.find(
            (candidate) => candidate.id === subscriptionId,
        );
        return subscription ? clone(subscription) : null;
    }

    async findSubscriptionByEmail(email: string): Promise<Subscription | null> {
        const normalized = email.trim().toLowerCase();
        const subscription = this.subscriptions.find(
            (candidate) => candidate.email.toLowerCase() === normalized,
        );
        return subscription ? clone(subscription) : null;
    }

    async createSubscription(input: SubscriptionCreateInput): Promise<Subscription> {
        const timestamp = new Date().toISOString();
        const subscription: Subscription = {
            ...clone(input),
            id: String(this.nextSubscriptionId),
            createdAt: timestamp,
            updatedAt: timestamp,
        };
        this.nextSubscriptionId += 1;
        this.subscriptions.push(subscription);
        return clone(subscription);
    }

    async updateSubscription(
        subscriptionId: string,
        patch: SubscriptionUpdateInput,
    ): Promise<Subscription | null> {
        const index = this.subscriptions.findIndex(
            (candidate) => candidate.id === subscriptionId,
        );
        if (index < 0) {
            return null;
        }
        const existing = this.subscriptions[index] as Subscription;
        const updated: Subscription = {
            ...existing,
            ...clone(patch),
            updatedAt: new Date().toISOString(),
        };
        this.subscriptions[index] = updated;
        return clone(updated);
    }

    async findDeliveryByDedupKey(dedupKey: string): Promise<DeliveryLog | null> {
        const log = this.deliveries.find((candidate) => candidate.dedupKey === dedupKey);
        return log ? clone(log) : null;
    }

    async saveDelivery(input: DeliveryInsertInput): Promise<DeliveryLog> {
        const index = this.deliveries.findIndex(
            (candidate) => candidate.dedupKey === input.dedupKey,
        );
        const existingId = index >= 0 ? this.deliveries[index]?.id : undefined;
        const log: DeliveryLog = {
            id: existingId ?? String(this.nextDeliveryId),
            subscriptionId: input.subscriptionId,
            itemIds: [...input.itemIds],
            dedupKey: input.dedupKey,
            deliveryMode: input.deliveryMode,
            status: input.status,
            subject: input.subject,
            htmlPreview: input.htmlPreview,
            errorMessage: input.errorMessage,
            sentAt: input.sentAt.toISOString(),
        };
        if (index >= 0) {
            this.deliveries[index] = log;
        } else {
            this.nextDeliveryId += 1;
            this.deliveries.push(log);
        }
        return clone(log);
    }

    async listDeliveries(query: DeliveryQuery): Promise<DeliveryPage> {
        const matched = this.deliveries
            .filter(
                (log) =>
                    query.subscriptionId === undefined ||
                    log.subscriptionId === query.subscriptionId,
            )
            .sort((a, b) => {
                const bySent = b.sentAt.localeCompare(a.sentAt);
                return bySent !== 0 ? bySent : Number(b.id) - Number(a.id);
            });

        const total = matched.length;
        const start = (query.page - 1) * query.pageSize;
        const items = matched
            .slice(start, start + query.pageSize)
            .map((log) => toDeliverySummary(clone(log)));

        return {
            items,
            total,
            page: query.page,
            pageSize: query.pageSize,
            pageCount: total === 0 ? 0 : Math.ceil(total / query.pageSize),
        };
    }

    async getDeliveryById(deliveryId: string): Promise<DeliveryLog | null> {
        const log = this.deliveries.find((candidate) => candidate.id === deliveryId);
        return log ? clone(log) : null;
    }

    async listDeliveredItemIds(subscriptionId: string): Promise<string[]> {
        const delivered = new Set<string>();
        for (const log of this.deliveries) {
            if (
                log.subscriptionId === subscriptionId &&
                log.status !== 'FAILED' &&
                !isTestDeliveryDedupKey(log.dedupKey)
            ) {
                for (const itemId of log.itemIds) {
                    delivered.add(itemId);
                }
            }
        }
        return [...delivered];
    }
}