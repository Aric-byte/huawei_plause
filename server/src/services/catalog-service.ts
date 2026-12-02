import { AppError } from '../domain/errors.js';
import type { ItemRepository, SourceRepository } from '../domain/ports.js';
import type { ItemPage, ItemQuery, PulseItem, SnapshotDiff } from '../domain/types.js';

export interface ItemDetail {
    item: PulseItem;
    snapshotDiffs: SnapshotDiff[];
}

export class ItemService {
    constructor(private readonly items: ItemRepository) { }

    async list(query: ItemQuery): Promise<ItemPage> {
        return this.items.listItems(query);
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