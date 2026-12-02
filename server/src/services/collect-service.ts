import { computeSnapshotDiff } from '../domain/diff.js';
import { AppError } from '../domain/errors.js';
import { contentFingerprint } from '../domain/fingerprint.js';
import { normalizeContent, normalizeTitle, toExcerpt } from '../domain/text.js';
import type {
    IntelligencePort,
    ItemRepository,
    LockHandle,
    PulseCache,
    SourceFetcher,
    SourceRepository,
} from '../domain/ports.js';
import type {
    CollectResult,
    CollectSourceResult,
    GenerationMode,
    PulseSource,
    RawContentItem,
} from '../domain/types.js';
import { isSafeHttpUrl } from '../domain/url.js';

export interface CollectServiceDeps {
    sources: SourceRepository;
    items: ItemRepository;
    fetchers: SourceFetcher[];
    intelligence: IntelligencePort;
    cache?: PulseCache;
    fetchTimeoutMs: number;
    fetchMaxItemsPerSource: number;
    collectRateLimitSeconds: number;
    collectLockTtlMs: number;
    itemCacheTtlSeconds?: number;
    dedupCacheTtlSeconds?: number;
    now?: () => Date;
}

export interface CollectOptions {
    sourceCode?: string;
}

type IngestOutcome = 'inserted' | 'duplicate' | 'changed' | 'invalid';

interface IngestResult {
    outcome: IngestOutcome;
    generationMode?: GenerationMode;
}

function isUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
        return false;
    }
    const code = (error as { code?: unknown }).code;
    return code === '23505';
}

function truncate(value: string, maxLength: number): string {
    return value.length <= maxLength ? value : `${value.slice(0, maxLength - 1)}…`;
}

export class CollectService {
    private readonly now: () => Date;
    private readonly itemCacheTtlSeconds: number;
    private readonly dedupCacheTtlSeconds: number;

    constructor(private readonly deps: CollectServiceDeps) {
        this.now = deps.now ?? (() => new Date());
        this.itemCacheTtlSeconds = deps.itemCacheTtlSeconds ?? 300;
        this.dedupCacheTtlSeconds = deps.dedupCacheTtlSeconds ?? 300;
    }

    private async safeCache<T>(
        operation: (cache: PulseCache) => Promise<T>,
        fallbackValue: T,
    ): Promise<T> {
        if (!this.deps.cache) {
            return fallbackValue;
        }
        try {
            return await operation(this.deps.cache);
        } catch {
            return fallbackValue;
        }
    }

    async collect(options: CollectOptions = {}): Promise<CollectResult> {
        const startedAt = this.now();
        const allSources = await this.deps.sources.listSources();
        let sources = allSources.filter((source) => source.enabled);

        if (options.sourceCode) {
            const matched = sources.find((source) => source.code === options.sourceCode);
            if (!matched) {
                throw AppError.sourceNotFound(options.sourceCode);
            }
            sources = [matched];
        }

        const scope = options.sourceCode ?? 'ALL';
        let lock: LockHandle | null = null;
        if (this.deps.cache) {
            lock = await this.safeCache(
                (cache) => cache.acquireLock(scope, this.deps.collectLockTtlMs),
                null,
            );
            if (lock === null) {
                return this.buildSkippedResult(startedAt, 'LOCKED', 0);
            }
        }

        try {
            if (this.deps.cache) {
                const limit = await this.safeCache(
                    (cache) =>
                        cache.acquireRateLimit(scope, this.deps.collectRateLimitSeconds),
                    { allowed: true, retryAfterSeconds: 0 },
                );
                if (!limit.allowed) {
                    return this.buildSkippedResult(
                        startedAt,
                        'RATE_LIMITED',
                        limit.retryAfterSeconds,
                    );
                }
            }

            const results: CollectSourceResult[] = [];
            for (const source of sources) {
                results.push(await this.collectSingleSource(source));
            }

            const finishedAt = this.now();
            const sum = (key: 'inserted' | 'duplicates' | 'changed' | 'diffs'): number =>
                results.reduce((total, result) => total + result[key], 0);
            const generationMode: GenerationMode = results.some(
                (result) => result.generationMode === 'MAAS',
            )
                ? 'MAAS'
                : 'LOCAL_RULE';

            return {
                startedAt: startedAt.toISOString(),
                finishedAt: finishedAt.toISOString(),
                durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
                generationMode,
                sourcesProcessed: results.length,
                inserted: sum('inserted'),
                duplicates: sum('duplicates'),
                changed: sum('changed'),
                diffs: sum('diffs'),
                results,
            };
        } finally {
            if (lock && this.deps.cache) {
                await this.safeCache(
                    (cache) => cache.releaseLock(lock as LockHandle),
                    false,
                );
            }
        }
    }

    private buildSkippedResult(
        startedAt: Date,
        skippedReason: 'LOCKED' | 'RATE_LIMITED',
        retryAfterSeconds: number,
    ): CollectResult {
        const finishedAt = this.now();
        return {
            startedAt: startedAt.toISOString(),
            finishedAt: finishedAt.toISOString(),
            durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
            generationMode: this.deps.intelligence.mode,
            sourcesProcessed: 0,
            inserted: 0,
            duplicates: 0,
            changed: 0,
            diffs: 0,
            skippedReason,
            retryAfterSeconds,
            results: [],
        };
    }

    private async collectSingleSource(source: PulseSource): Promise<CollectSourceResult> {
        const result: CollectSourceResult = {
            sourceCode: source.code,
            sourceName: source.name,
            fetched: 0,
            inserted: 0,
            duplicates: 0,
            changed: 0,
            diffs: 0,
            status: 'PENDING',
        };

        const fetcher = this.deps.fetchers.find((candidate) => candidate.supports(source));
        if (!fetcher) {
            result.status = 'SKIPPED: NO_FETCHER';
            await this.safeUpdateSourceStatus(source.id, result.status);
            return result;
        }

        try {
            const rawItems = await fetcher.fetch(source, {
                timeoutMs: this.deps.fetchTimeoutMs,
                maxItems: this.deps.fetchMaxItemsPerSource,
            });
            result.fetched = rawItems.length;
            let maasUsed = false;

            for (const rawItem of rawItems) {
                const ingested = await this.ingestItem(source, rawItem);
                if (ingested.generationMode === 'MAAS') {
                    maasUsed = true;
                }
                if (ingested.outcome === 'inserted') {
                    result.inserted += 1;
                } else if (ingested.outcome === 'duplicate') {
                    result.duplicates += 1;
                } else if (ingested.outcome === 'changed') {
                    result.changed += 1;
                    result.diffs += 1;
                }
            }

            if (result.inserted + result.changed > 0) {
                await this.safeCache((cache) => cache.invalidateItemCaches(), 0);
            }

            result.generationMode = maasUsed ? 'MAAS' : 'LOCAL_RULE';
            result.status = `OK: fetched ${result.fetched}, inserted ${result.inserted}, duplicates ${result.duplicates}, changed ${result.changed}`;
            await this.safeUpdateSourceStatus(source.id, result.status);
            return result;
        } catch (error) {
            const message = error instanceof Error ? error.message : '未知采集错误';
            result.status = 'ERROR';
            result.error = truncate(message, 300);
            await this.safeUpdateSourceStatus(source.id, `ERROR: ${truncate(message, 180)}`);
            return result;
        }
    }

    private async ingestItem(source: PulseSource, rawItem: RawContentItem): Promise<IngestResult> {
        const title = normalizeTitle(rawItem.title);
        const normalized = normalizeContent(rawItem.content);
        if (title.length === 0 || normalized.length === 0 || !isSafeHttpUrl(rawItem.url)) {
            return { outcome: 'invalid' };
        }

        const fingerprint = contentFingerprint(normalized);
        const cachedDuplicate = await this.safeCache(
            (cache) => cache.isDuplicate(fingerprint),
            false,
        );
        if (cachedDuplicate) {
            return { outcome: 'duplicate' };
        }

        const duplicated = await this.deps.items.findBySha256(fingerprint);
        if (duplicated) {
            await this.rememberFingerprint(fingerprint);
            return { outcome: 'duplicate' };
        }

        const analysis = await this.deps.intelligence.analyze({
            title,
            content: normalized,
            defaultStacks: source.defaultStacks,
        });
        const existing = await this.deps.items.findLatestBySourceUrl(source.id, rawItem.url);

        if (existing && existing.contentSha256 !== fingerprint) {
            const diff = computeSnapshotDiff(existing.contentText, normalized);
            if (!diff.changed) {
                return { outcome: 'duplicate' };
            }
            const updated = await this.deps.items.updateItemContent(existing.id, {
                title,
                externalId: rawItem.externalId ?? existing.externalId,
                publishedAt: rawItem.publishedAt ?? existing.publishedAt,
                rawExcerpt: toExcerpt(normalized),
                contentText: normalized,
                contentSha256: fingerprint,
                impactLevel: analysis.impactLevel,
                techStacks: analysis.techStacks,
                aiSummary: analysis.aiSummary,
                actionAdvice: analysis.actionAdvice,
                generationMode: analysis.generationMode,
            });
            await this.deps.items.insertSnapshotDiff({
                itemId: updated.id,
                sourceUrl: existing.url,
                prevSha256: existing.contentSha256,
                currSha256: fingerprint,
                diffSummary: diff.diffSummary,
                addedLines: diff.addedLines,
                removedLines: diff.removedLines,
                detectedAt: this.now(),
            });
            await this.rememberFingerprint(fingerprint);
            return { outcome: 'changed', generationMode: analysis.generationMode };
        }

        if (existing) {
            return { outcome: 'duplicate' };
        }

        try {
            await this.deps.items.insertItem({
                sourceId: source.id,
                externalId: rawItem.externalId,
                title,
                url: rawItem.url,
                publishedAt: rawItem.publishedAt,
                rawExcerpt: toExcerpt(normalized),
                contentText: normalized,
                contentSha256: fingerprint,
                impactLevel: analysis.impactLevel,
                techStacks: analysis.techStacks,
                aiSummary: analysis.aiSummary,
                actionAdvice: analysis.actionAdvice,
                generationMode: analysis.generationMode,
            });
            await this.rememberFingerprint(fingerprint);
            return { outcome: 'inserted', generationMode: analysis.generationMode };
        } catch (error) {
            if (isUniqueViolation(error)) {
                await this.rememberFingerprint(fingerprint);
                return { outcome: 'duplicate' };
            }
            throw error;
        }
    }

    private async rememberFingerprint(fingerprint: string): Promise<void> {
        await this.safeCache(async (cache) => {
            await cache.rememberFingerprint(fingerprint, this.dedupCacheTtlSeconds);
            return true;
        }, true);
    }

    private async safeUpdateSourceStatus(sourceId: string, status: string): Promise<void> {
        try {
            await this.deps.sources.updateSourceStatus(sourceId, status, this.now());
        } catch {
            // 采集状态写入失败不应中断整轮采集。
        }
    }
}