import { renderDigestEmail } from '../domain/email.js';
import { AppError } from '../domain/errors.js';
import { redactSecrets } from '../domain/redact.js';
import {
    buildDeliveryDedupKey,
    buildTestDedupKey,
    filterDeliverableItems,
    matchesSubscriptionProfile,
} from '../domain/subscription.js';
import type {
    DeliveryLog,
    DeliveryPage,
    DeliveryQuery,
    DispatchItemResult,
    DispatchResult,
    PulseItem,
    SnapshotDiff,
    Subscription,
} from '../domain/types.js';
import type {
    DeliveryRepository,
    ItemRepository,
    MailPort,
    MailSendResult,
    SubscriptionRepository,
} from '../domain/ports.js';

export interface DeliveryServiceDeps {
    subscriptions: SubscriptionRepository;
    items: ItemRepository;
    deliveries: DeliveryRepository;
    mailer: MailPort;
    now?: () => Date;
    logger?: (message: string) => void;
}

const RECENT_ITEM_LIMIT = 200;

export class DeliveryService {
    private readonly now: () => Date;

    constructor(private readonly deps: DeliveryServiceDeps) {
        this.now = deps.now ?? (() => new Date());
    }

    private async recentItems(): Promise<PulseItem[]> {
        const page = await this.deps.items.listItems({
            page: 1,
            pageSize: RECENT_ITEM_LIMIT,
        });
        return page.items;
    }

    private async snapshotDiffs(items: readonly PulseItem[]): Promise<SnapshotDiff[]> {
        const groups = await Promise.all(
            items.map(async (item) => {
                const diffs = await this.deps.items.listSnapshotDiffs(item.id);
                return diffs.slice(0, 1);
            }),
        );
        return groups.flat();
    }

    private async sendAndLog(input: {
        subscription: Subscription;
        items: PulseItem[];
        diffs: SnapshotDiff[];
        dedupKey: string;
        isTest: boolean;
    }): Promise<DeliveryLog> {
        const rendered = renderDigestEmail({
            subscription: input.subscription,
            items: input.items,
            diffs: input.diffs,
            deliveryMode: this.deps.mailer.mode,
            generatedAt: this.now(),
            isTest: input.isTest,
        });

        let sendResult: MailSendResult;
        try {
            sendResult = await this.deps.mailer.send({
                to: input.subscription.email,
                subject: rendered.subject,
                html: rendered.html,
                text: rendered.text,
            });
        } catch (error) {
            const message = error instanceof Error ? error.message : '未知邮件发送错误';
            sendResult = {
                mode: this.deps.mailer.mode,
                status: 'FAILED',
                errorMessage: redactSecrets(message).slice(0, 300),
            };
        }

        return this.deps.deliveries.saveDelivery({
            subscriptionId: input.subscription.id,
            itemIds: input.items.map((item) => item.id),
            dedupKey: input.dedupKey,
            deliveryMode: sendResult.mode,
            status: sendResult.status,
            subject: rendered.subject,
            htmlPreview: rendered.html,
            errorMessage: sendResult.errorMessage ?? null,
            sentAt: this.now(),
        });
    }

    async dispatch(): Promise<DispatchResult> {
        const startedAt = this.now();
        const subscriptions = (await this.deps.subscriptions.listSubscriptions()).filter(
            (subscription) => subscription.active,
        );
        const recent = await this.recentItems();
        const results: DispatchItemResult[] = [];
        let delivered = 0;
        let skipped = 0;
        let failed = 0;
        let dryRun = 0;

        for (const subscription of subscriptions) {
            try {
                const deliveredIds = new Set(
                    await this.deps.deliveries.listDeliveredItemIds(subscription.id),
                );
                const matched = filterDeliverableItems(
                    recent,
                    subscription,
                    deliveredIds,
                );

                if (matched.length === 0) {
                    skipped += 1;
                    results.push(this.skippedResult(subscription));
                    continue;
                }

                const itemIds = matched.map((item) => item.id);
                const dedupKey = buildDeliveryDedupKey(subscription.id, itemIds);
                const existing = await this.deps.deliveries.findDeliveryByDedupKey(
                    dedupKey,
                );
                if (existing && existing.status !== 'FAILED') {
                    skipped += 1;
                    results.push(this.skippedResult(subscription, itemIds, dedupKey));
                    continue;
                }

                const log = await this.sendAndLog({
                    subscription,
                    items: matched,
                    diffs: await this.snapshotDiffs(matched),
                    dedupKey,
                    isTest: false,
                });

                if (log.status === 'FAILED') {
                    failed += 1;
                } else {
                    delivered += 1;
                    if (log.status === 'DRY_RUN') {
                        dryRun += 1;
                    }
                }

                results.push({
                    subscriptionId: subscription.id,
                    email: subscription.email,
                    subscriberName: subscription.subscriberName,
                    itemIds,
                    status: log.status,
                    deliveryMode: log.deliveryMode,
                    dedupKey,
                    subject: log.subject,
                    ...(log.errorMessage ? { error: log.errorMessage } : {}),
                });
            } catch (error) {
                failed += 1;
                const message = error instanceof Error ? error.message : '未知投递错误';
                results.push({
                    subscriptionId: subscription.id,
                    email: subscription.email,
                    subscriberName: subscription.subscriberName,
                    itemIds: [],
                    status: 'FAILED',
                    deliveryMode: null,
                    dedupKey: null,
                    subject: null,
                    error: redactSecrets(message).slice(0, 300),
                });
            }
        }

        const finishedAt = this.now();
        this.deps.logger?.(
            `[delivery] dispatch subscriptions=${subscriptions.length} delivered=${delivered} ` +
            `skipped=${skipped} failed=${failed} dryRun=${dryRun}`,
        );

        return {
            startedAt: startedAt.toISOString(),
            finishedAt: finishedAt.toISOString(),
            subscriptionsProcessed: subscriptions.length,
            delivered,
            skipped,
            failed,
            dryRun,
            results,
        };
    }

    async sendTest(subscriptionId: string): Promise<DeliveryLog> {
        const subscription = await this.deps.subscriptions.getSubscriptionById(
            subscriptionId,
        );
        if (!subscription) {
            throw AppError.notFound(`订阅不存在：${subscriptionId}`);
        }

        const recent = await this.recentItems();
        const matched = recent.filter((item) =>
            matchesSubscriptionProfile(item, subscription),
        );
        const selected = (matched.length > 0 ? matched : recent).slice(0, 3);
        const dedupKey = buildTestDedupKey(
            subscription.id,
            `${this.now().getTime()}`,
        );

        return this.sendAndLog({
            subscription,
            items: selected,
            diffs: await this.snapshotDiffs(selected),
            dedupKey,
            isTest: true,
        });
    }

    async list(query: DeliveryQuery): Promise<DeliveryPage> {
        return this.deps.deliveries.listDeliveries(query);
    }

    async getById(deliveryId: string): Promise<DeliveryLog> {
        const log = await this.deps.deliveries.getDeliveryById(deliveryId);
        if (!log) {
            throw AppError.notFound(`投递记录不存在：${deliveryId}`);
        }
        return log;
    }

    private skippedResult(
        subscription: Subscription,
        itemIds: string[] = [],
        dedupKey: string | null = null,
    ): DispatchItemResult {
        return {
            subscriptionId: subscription.id,
            email: subscription.email,
            subscriberName: subscription.subscriberName,
            itemIds,
            status: 'SKIPPED',
            deliveryMode: null,
            dedupKey,
            subject: null,
        };
    }
}