import type {
    ItemPage,
    ItemQuery,
    PulseItem,
    PulseSource,
    SnapshotDiff,
} from '../domain/types.js';
import type {
    ItemInsertInput,
    ItemRepository,
    ItemUpdateInput,
    SnapshotDiffInput,
    SourceRepository,
} from '../domain/ports.js';
import { createDefaultSources } from './default-sources.js';

function clone<T>(value: T): T {
    return structuredClone(value);
}

/**
 * 有界内存仓储：用于单元测试、离线演示以及 PostgreSQL 不可用时的优雅降级。
 */
export class MemoryRepository implements SourceRepository, ItemRepository {
    private readonly sources: PulseSource[];
    private readonly items: PulseItem[] = [];
    private readonly diffs: SnapshotDiff[] = [];
    private nextItemId = 1;
    private nextDiffId = 1;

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
}