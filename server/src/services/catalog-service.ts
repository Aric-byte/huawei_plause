import { buildItemPageCacheKey } from '../domain/cache-keys.js';
import { AppError } from '../domain/errors.js';
import type { ItemRepository, PulseCache, SourceRepository } from '../domain/ports.js';
import type { ItemPage, ItemQuery, PulseItem, SnapshotDiff } from '../domain/types.js';

export interface ItemDetail {
    item: PulseItem;
    snapshotDiffs: SnapshotDiff[];
}

export interface ItemServiceOptions {
    cache?: PulseCache;
    itemCacheTtlSeconds?: number;
}

export class ItemService {
    private readonly cache: PulseCache | null;
    private readonly itemCacheTtlSeconds: number;

    constructor(
        private readonly items: ItemRepository,
        options: ItemServiceOptions = {},
    ) {
        this.cache = options.cache ?? null;
        this.itemCacheTtlSeconds = options.itemCacheTtlSeconds ?? 300;
    }

    async list(query: ItemQuery): Promise<ItemPage> {
        if (!this.cache) {
            return this.items.listItems(query);
        }

        const cacheKey = buildItemPageCacheKey(query);
        const cached = await this.cache.getItemPage(cacheKey);
        if (cached !== null) {
            return cached;
        }

        const page = await this.items.listItems(query);
        await this.cache.setItemPage(cacheKey, page, this.itemCacheTtlSeconds);
        return page;
    }

    async getDetail(itemId: string): Promise<ItemDetail> {
        const item = await this.items.getItemById(itemId);
        if (!item) {
            throw AppError.notFound(`动态不存在：${itemId}`);
        }
        const snapshotDiffs = await this.items.listSnapshotDiffs(item.id);
        return { item, snapshotDiffs };
    }
}

export class SourceService {
    constructor(private readonly sources: SourceRepository) { }

    async list(): Promise<{ sources: Awaited<ReturnType<SourceRepository['listSources']>> }> {
        const sources = await this.sources.listSources();
        return { sources };
    }
}