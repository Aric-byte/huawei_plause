import type { Pool } from 'pg';

import type {
    DeliveryLog,
    DeliveryLogSummary,
    DeliveryMode,
    DeliveryPage,
    DeliveryQuery,
    DeliveryStatus,
    DigestFrequency,
    GenerationMode,
    ImpactLevel,
    ItemPage,
    ItemQuery,
    PulseItem,
    PulseSource,
    SnapshotDiff,
    SourceType,
    Subscription,
} from '../domain/types.js';
import { TEST_DEDUP_PREFIX } from '../domain/subscription.js';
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

interface SourceRow {
    id: string;
    code: string;
    name: string;
    source_type: SourceType;
    url: string;
    default_stacks: string[] | null;
    enabled: boolean;
    last_fetched_at: Date | string | null;
    last_status: string | null;
    created_at: Date | string;
}

interface ItemRow {
    id: string;
    source_id: string;
    external_id: string | null;
    title: string;
    url: string;
    published_at: Date | string | null;
    raw_excerpt: string;
    content_text: string;
    content_sha256: string;
    impact_level: ImpactLevel;
    tech_stacks: string[] | null;
    ai_summary: string;
    action_advice: string[] | string | null;
    generation_mode: GenerationMode;
    created_at: Date | string;
    updated_at: Date | string;
}

interface DiffRow {
    id: string;
    item_id: string;
    source_url: string;
    prev_sha256: string;
    curr_sha256: string;
    diff_summary: string;
    added_lines: string[] | string | null;
    removed_lines: string[] | string | null;
    detected_at: Date | string;
}

interface SubscriptionRow {
    id: string;
    subscriber_name: string;
    email: string;
    tech_stacks: string[] | null;
    min_impact_level: ImpactLevel;
    digest_frequency: DigestFrequency;
    active: boolean;
    created_at: Date | string;
    updated_at: Date | string;
}

interface DeliveryRow {
    id: string;
    subscription_id: string | null;
    item_ids: string[] | string | null;
    dedup_key: string;
    delivery_mode: DeliveryMode;
    status: DeliveryStatus;
    subject: string;
    html_preview: string;
    error_message: string | null;
    sent_at: Date | string;
}

interface DeliverySummaryRow {
    id: string;
    subscription_id: string | null;
    item_ids: string[] | string | null;
    dedup_key: string;
    delivery_mode: DeliveryMode;
    status: DeliveryStatus;
    subject: string;
    error_message: string | null;
    sent_at: Date | string;
    has_html_preview: boolean;
}

function toIso(value: Date | string | null | undefined): string | null {
    if (value === null || value === undefined) {
        return null;
    }
    return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toStringArray(value: string[] | string | null | undefined): string[] {
    if (Array.isArray(value)) {
        return value.filter((entry): entry is string => typeof entry === 'string');
    }
    if (typeof value === 'string' && value.length > 0) {
        try {
            const parsed: unknown = JSON.parse(value);
            return Array.isArray(parsed)
                ? parsed.filter((entry): entry is string => typeof entry === 'string')
                : [];
        } catch {
            return [];
        }
    }
    return [];
}

function mapSource(row: SourceRow): PulseSource {
    return {
        id: String(row.id),
        code: row.code,
        name: row.name,
        sourceType: row.source_type,
        url: row.url,
        defaultStacks: row.default_stacks ?? [],
        enabled: row.enabled,
        lastFetchedAt: toIso(row.last_fetched_at),
        lastStatus: row.last_status,
        createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
    };
}

function mapItem(row: ItemRow): PulseItem {
    return {
        id: String(row.id),
        sourceId: String(row.source_id),
        externalId: row.external_id,
        title: row.title,
        url: row.url,
        publishedAt: toIso(row.published_at),
        rawExcerpt: row.raw_excerpt,
        contentText: row.content_text,
        contentSha256: row.content_sha256,
        impactLevel: row.impact_level,
        techStacks: row.tech_stacks ?? [],
        aiSummary: row.ai_summary,
        actionAdvice: toStringArray(row.action_advice),
        generationMode: row.generation_mode,
        createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
        updatedAt: toIso(row.updated_at) ?? new Date(0).toISOString(),
    };
}

function mapDiff(row: DiffRow): SnapshotDiff {
    return {
        id: String(row.id),
        itemId: String(row.item_id),
        sourceUrl: row.source_url,
        prevSha256: row.prev_sha256,
        currSha256: row.curr_sha256,
        diffSummary: row.diff_summary,
        addedLines: toStringArray(row.added_lines),
        removedLines: toStringArray(row.removed_lines),
        detectedAt: toIso(row.detected_at) ?? new Date(0).toISOString(),
    };
}

function mapSubscription(row: SubscriptionRow): Subscription {
    return {
        id: String(row.id),
        subscriberName: row.subscriber_name,
        email: row.email,
        techStacks: row.tech_stacks ?? [],
        minImpactLevel: row.min_impact_level,
        digestFrequency: row.digest_frequency,
        active: row.active,
        createdAt: toIso(row.created_at) ?? new Date(0).toISOString(),
        updatedAt: toIso(row.updated_at) ?? new Date(0).toISOString(),
    };
}

function mapDelivery(row: DeliveryRow): DeliveryLog {
    return {
        id: String(row.id),
        subscriptionId: row.subscription_id === null ? null : String(row.subscription_id),
        itemIds: toStringArray(row.item_ids),
        dedupKey: row.dedup_key,
        deliveryMode: row.delivery_mode,
        status: row.status,
        subject: row.subject,
        htmlPreview: row.html_preview,
        errorMessage: row.error_message,
        sentAt: toIso(row.sent_at) ?? new Date(0).toISOString(),
    };
}

function mapDeliverySummary(row: DeliverySummaryRow): DeliveryLogSummary {
    return {
        id: String(row.id),
        subscriptionId: row.subscription_id === null ? null : String(row.subscription_id),
        itemIds: toStringArray(row.item_ids),
        dedupKey: row.dedup_key,
        deliveryMode: row.delivery_mode,
        status: row.status,
        subject: row.subject,
        errorMessage: row.error_message,
        sentAt: toIso(row.sent_at) ?? new Date(0).toISOString(),
        hasHtmlPreview: row.has_html_preview,
    };
}

/**
 * PostgreSQL 16 仓储实现（兼容华为云 RDS PostgreSQL，独立库 huaweipulse）。
 */
export class PgRepository
    implements SourceRepository, ItemRepository, SubscriptionRepository, DeliveryRepository {
    constructor(private readonly pool: Pool) { }

    async listSources(): Promise<PulseSource[]> {
        const result = await this.pool.query<SourceRow>(
            'SELECT * FROM pulse_source ORDER BY id ASC',
        );
        return result.rows.map(mapSource);
    }

    async getSourceByCode(code: string): Promise<PulseSource | null> {
        const result = await this.pool.query<SourceRow>(
            'SELECT * FROM pulse_source WHERE code = $1 LIMIT 1',
            [code],
        );
        const row = result.rows[0];
        return row ? mapSource(row) : null;
    }

    async updateSourceStatus(sourceId: string, status: string, fetchedAt: Date): Promise<void> {
        await this.pool.query(
            'UPDATE pulse_source SET last_status = $2, last_fetched_at = $3 WHERE id = $1',
            [sourceId, status, fetchedAt.toISOString()],
        );
    }

    async findBySha256(contentSha256: string): Promise<PulseItem | null> {
        const result = await this.pool.query<ItemRow>(
            'SELECT * FROM pulse_item WHERE content_sha256 = $1 LIMIT 1',
            [contentSha256],
        );
        const row = result.rows[0];
        return row ? mapItem(row) : null;
    }

    async findLatestBySourceUrl(sourceId: string, url: string): Promise<PulseItem | null> {
        const result = await this.pool.query<ItemRow>(
            `SELECT * FROM pulse_item
       WHERE source_id = $1 AND url = $2
       ORDER BY updated_at DESC, id DESC
       LIMIT 1`,
            [sourceId, url],
        );
        const row = result.rows[0];
        return row ? mapItem(row) : null;
    }

    async insertItem(input: ItemInsertInput): Promise<PulseItem> {
        const result = await this.pool.query<ItemRow>(
            `INSERT INTO pulse_item (
         source_id, external_id, title, url, published_at, raw_excerpt,
         content_text, content_sha256, impact_level, tech_stacks,
         ai_summary, action_advice, generation_mode
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       RETURNING *`,
            [
                input.sourceId,
                input.externalId,
                input.title,
                input.url,
                input.publishedAt,
                input.rawExcerpt,
                input.contentText,
                input.contentSha256,
                input.impactLevel,
                input.techStacks,
                input.aiSummary,
                JSON.stringify(input.actionAdvice),
                input.generationMode,
            ],
        );
        const row = result.rows[0];
        if (!row) {
            throw new Error('插入动态失败：未返回记录');
        }
        return mapItem(row);
    }

    async updateItemContent(itemId: string, input: ItemUpdateInput): Promise<PulseItem> {
        const result = await this.pool.query<ItemRow>(
            `UPDATE pulse_item SET
         external_id = $2,
         title = $3,
         published_at = $4,
         raw_excerpt = $5,
         content_text = $6,
         content_sha256 = $7,
         impact_level = $8,
         tech_stacks = $9,
         ai_summary = $10,
         action_advice = $11,
         generation_mode = $12,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
            [
                itemId,
                input.externalId,
                input.title,
                input.publishedAt,
                input.rawExcerpt,
                input.contentText,
                input.contentSha256,
                input.impactLevel,
                input.techStacks,
                input.aiSummary,
                JSON.stringify(input.actionAdvice),
                input.generationMode,
            ],
        );
        const row = result.rows[0];
        if (!row) {
            throw new Error(`更新动态失败：记录不存在 ${itemId}`);
        }
        return mapItem(row);
    }

    async insertSnapshotDiff(input: SnapshotDiffInput): Promise<SnapshotDiff> {
        const result = await this.pool.query<DiffRow>(
            `INSERT INTO pulse_snapshot_diff (
         item_id, source_url, prev_sha256, curr_sha256,
         diff_summary, added_lines, removed_lines, detected_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       RETURNING *`,
            [
                input.itemId,
                input.sourceUrl,
                input.prevSha256,
                input.currSha256,
                input.diffSummary,
                JSON.stringify(input.addedLines),
                JSON.stringify(input.removedLines),
                input.detectedAt.toISOString(),
            ],
        );
        const row = result.rows[0];
        if (!row) {
            throw new Error('写入 Snapshot Diff 失败：未返回记录');
        }
        return mapDiff(row);
    }

    async listItems(query: ItemQuery): Promise<ItemPage> {
        const conditions: string[] = [];
        const values: Array<string | number> = [];

        if (query.impactLevel) {
            values.push(query.impactLevel);
            conditions.push(`impact_level = $${values.length}`);
        }
        if (query.techStack) {
            values.push(query.techStack);
            conditions.push(`$${values.length} = ANY(tech_stacks)`);
        }
        if (query.keyword) {
            values.push(`%${query.keyword}%`);
            const placeholder = `$${values.length}`;
            conditions.push(
                `(title ILIKE ${placeholder} OR ai_summary ILIKE ${placeholder} OR content_text ILIKE ${placeholder})`,
            );
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const countResult = await this.pool.query<{ total: string }>(
            `SELECT COUNT(*)::text AS total FROM pulse_item ${whereClause}`,
            values,
        );
        const total = Number.parseInt(countResult.rows[0]?.total ?? '0', 10);

        const pageValues = [...values, query.pageSize, (query.page - 1) * query.pageSize];
        const pageResult = await this.pool.query<ItemRow>(
            `SELECT * FROM pulse_item
       ${whereClause}
       ORDER BY created_at DESC, id DESC
       LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
            pageValues,
        );

        return {
            items: pageResult.rows.map(mapItem),
            total,
            page: query.page,
            pageSize: query.pageSize,
            pageCount: total === 0 ? 0 : Math.ceil(total / query.pageSize),
        };
    }

    async getItemById(itemId: string): Promise<PulseItem | null> {
        if (!/^\d+$/.test(itemId)) {
            return null;
        }
        const result = await this.pool.query<ItemRow>(
            'SELECT * FROM pulse_item WHERE id = $1 LIMIT 1',
            [itemId],
        );
        const row = result.rows[0];
        return row ? mapItem(row) : null;
    }

    async listSnapshotDiffs(itemId: string): Promise<SnapshotDiff[]> {
        if (!/^\d+$/.test(itemId)) {
            return [];
        }
        const result = await this.pool.query<DiffRow>(
            `SELECT * FROM pulse_snapshot_diff
       WHERE item_id = $1
       ORDER BY detected_at DESC, id DESC`,
            [itemId],
        );
        return result.rows.map(mapDiff);
    }

    async listSubscriptions(): Promise<Subscription[]> {
        const result = await this.pool.query<SubscriptionRow>(
            'SELECT * FROM pulse_subscription ORDER BY id ASC',
        );
        return result.rows.map(mapSubscription);
    }

    async getSubscriptionById(subscriptionId: string): Promise<Subscription | null> {
        if (!/^\d+$/.test(subscriptionId)) {
            return null;
        }
        const result = await this.pool.query<SubscriptionRow>(
            'SELECT * FROM pulse_subscription WHERE id = $1 LIMIT 1',
            [subscriptionId],
        );
        const row = result.rows[0];
        return row ? mapSubscription(row) : null;
    }

    async findSubscriptionByEmail(email: string): Promise<Subscription | null> {
        const result = await this.pool.query<SubscriptionRow>(
            'SELECT * FROM pulse_subscription WHERE LOWER(email) = LOWER($1) LIMIT 1',
            [email],
        );
        const row = result.rows[0];
        return row ? mapSubscription(row) : null;
    }

    async createSubscription(input: SubscriptionCreateInput): Promise<Subscription> {
        const result = await this.pool.query<SubscriptionRow>(
            `INSERT INTO pulse_subscription (
               subscriber_name, email, tech_stacks, min_impact_level, digest_frequency, active
             ) VALUES ($1,$2,$3,$4,$5,$6)
             RETURNING *`,
            [
                input.subscriberName,
                input.email,
                input.techStacks,
                input.minImpactLevel,
                input.digestFrequency,
                input.active,
            ],
        );
        const row = result.rows[0];
        if (!row) {
            throw new Error('创建订阅失败：未返回记录');
        }
        return mapSubscription(row);
    }

    async updateSubscription(
        subscriptionId: string,
        patch: SubscriptionUpdateInput,
    ): Promise<Subscription | null> {
        if (!/^\d+$/.test(subscriptionId)) {
            return null;
        }

        const fields: string[] = [];
        const values: Array<string | number | boolean | string[]> = [];
        if (patch.subscriberName !== undefined) {
            values.push(patch.subscriberName);
            fields.push(`subscriber_name = $${values.length}`);
        }
        if (patch.email !== undefined) {
            values.push(patch.email);
            fields.push(`email = $${values.length}`);
        }
        if (patch.techStacks !== undefined) {
            values.push(patch.techStacks);
            fields.push(`tech_stacks = $${values.length}`);
        }
        if (patch.minImpactLevel !== undefined) {
            values.push(patch.minImpactLevel);
            fields.push(`min_impact_level = $${values.length}`);
        }
        if (patch.digestFrequency !== undefined) {
            values.push(patch.digestFrequency);
            fields.push(`digest_frequency = $${values.length}`);
        }
        if (patch.active !== undefined) {
            values.push(patch.active);
            fields.push(`active = $${values.length}`);
        }

        if (fields.length === 0) {
            return this.getSubscriptionById(subscriptionId);
        }

        values.push(subscriptionId);
        const result = await this.pool.query<SubscriptionRow>(
            `UPDATE pulse_subscription SET
               ${fields.join(', ')},
               updated_at = NOW()
             WHERE id = $${values.length}
             RETURNING *`,
            values,
        );
        const row = result.rows[0];
        return row ? mapSubscription(row) : null;
    }

    async findDeliveryByDedupKey(dedupKey: string): Promise<DeliveryLog | null> {
        const result = await this.pool.query<DeliveryRow>(
            'SELECT * FROM pulse_delivery_log WHERE dedup_key = $1 LIMIT 1',
            [dedupKey],
        );
        const row = result.rows[0];
        return row ? mapDelivery(row) : null;
    }

    async saveDelivery(input: DeliveryInsertInput): Promise<DeliveryLog> {
        const result = await this.pool.query<DeliveryRow>(
            `INSERT INTO pulse_delivery_log (
               subscription_id, item_ids, dedup_key, delivery_mode, status,
               subject, html_preview, error_message, sent_at
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (dedup_key) DO UPDATE SET
               subscription_id = EXCLUDED.subscription_id,
               item_ids = EXCLUDED.item_ids,
               delivery_mode = EXCLUDED.delivery_mode,
               status = EXCLUDED.status,
               subject = EXCLUDED.subject,
               html_preview = EXCLUDED.html_preview,
               error_message = EXCLUDED.error_message,
               sent_at = EXCLUDED.sent_at
             RETURNING *`,
            [
                input.subscriptionId,
                JSON.stringify(input.itemIds),
                input.dedupKey,
                input.deliveryMode,
                input.status,
                input.subject,
                input.htmlPreview,
                input.errorMessage,
                input.sentAt.toISOString(),
            ],
        );
        const row = result.rows[0];
        if (!row) {
            throw new Error('写入投递日志失败：未返回记录');
        }
        return mapDelivery(row);
    }

    async listDeliveries(query: DeliveryQuery): Promise<DeliveryPage> {
        const conditions: string[] = [];
        const values: Array<string | number> = [];
        if (query.subscriptionId !== undefined) {
            values.push(query.subscriptionId);
            conditions.push(`subscription_id = $${values.length}`);
        }
        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

        const countResult = await this.pool.query<{ total: string }>(
            `SELECT COUNT(*)::text AS total FROM pulse_delivery_log ${whereClause}`,
            values,
        );
        const total = Number.parseInt(countResult.rows[0]?.total ?? '0', 10);

        const pageValues = [...values, query.pageSize, (query.page - 1) * query.pageSize];
        const result = await this.pool.query<DeliverySummaryRow>(
            `SELECT
               id, subscription_id, item_ids, dedup_key, delivery_mode, status,
               subject, error_message, sent_at,
               (html_preview <> '') AS has_html_preview
             FROM pulse_delivery_log
             ${whereClause}
             ORDER BY sent_at DESC, id DESC
             LIMIT $${pageValues.length - 1} OFFSET $${pageValues.length}`,
            pageValues,
        );

        return {
            items: result.rows.map(mapDeliverySummary),
            total,
            page: query.page,
            pageSize: query.pageSize,
            pageCount: total === 0 ? 0 : Math.ceil(total / query.pageSize),
        };
    }

    async getDeliveryById(deliveryId: string): Promise<DeliveryLog | null> {
        if (!/^\d+$/.test(deliveryId)) {
            return null;
        }
        const result = await this.pool.query<DeliveryRow>(
            'SELECT * FROM pulse_delivery_log WHERE id = $1 LIMIT 1',
            [deliveryId],
        );
        const row = result.rows[0];
        return row ? mapDelivery(row) : null;
    }

    async listDeliveredItemIds(subscriptionId: string): Promise<string[]> {
        if (!/^\d+$/.test(subscriptionId)) {
            return [];
        }
        const result = await this.pool.query<{ item_ids: string[] | string | null }>(
            `SELECT item_ids FROM pulse_delivery_log
             WHERE subscription_id = $1
               AND status <> 'FAILED'
               AND dedup_key NOT LIKE $2`,
            [subscriptionId, `${TEST_DEDUP_PREFIX}%`],
        );
        const delivered = new Set<string>();
        for (const row of result.rows) {
            for (const itemId of toStringArray(row.item_ids)) {
                delivered.add(itemId);
            }
        }
        return [...delivered];
    }
}