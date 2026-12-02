import { analyzeContent } from '../domain/analysis.js';
import { computeSnapshotDiff } from '../domain/diff.js';
import { AppError } from '../domain/errors.js';
import { contentFingerprint } from '../domain/fingerprint.js';
import { normalizeContent, normalizeTitle, toExcerpt } from '../domain/text.js';
import type { ItemRepository, SourceFetcher, SourceRepository } from '../domain/ports.js';
import type {
    CollectResult,
    CollectSourceResult,
    PulseSource,
    RawContentItem,
} from '../domain/types.js';
import { isSafeHttpUrl } from '../domain/url.js';

export interface CollectServiceDeps {
    sources: SourceRepository;
    items: ItemRepository;
    fetchers: SourceFetcher[];
    fetchTimeoutMs: number;
    fetchMaxItemsPerSource: number;
    now?: () => Date;
}

export interface CollectOptions {
    sourceCode?: string;
}

type IngestOutcome = 'inserted' | 'duplicate' | 'changed' | 'invalid';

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

    constructor(private readonly deps: CollectServiceDeps) {
        this.now = deps.now ?? (() => new Date());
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

        const results: CollectSourceResult[] = [];
        for (const source of sources) {
            results.push(await this.collectSingleSource(source));
        }

        const finishedAt = this.now();
        const sum = (key: 'inserted' | 'duplicates' | 'changed' | 'diffs'): number =>
            results.reduce((total, result) => total + result[key], 0);

        return {
            startedAt: startedAt.toISOString(),
            finishedAt: finishedAt.toISOString(),
            durationMs: Math.max(0, finishedAt.getTime() - startedAt.getTime()),
            generationMode: 'LOCAL_RULE',
            sourcesProcessed: results.length,
            inserted: sum('inserted'),
            duplicates: sum('duplicates'),
            changed: sum('changed'),
            diffs: sum('diffs'),
            results,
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

            for (const rawItem of rawItems) {
                const outcome = await this.ingestItem(source, rawItem);
                if (outcome === 'inserted') {
                    result.inserted += 1;
                } else if (outcome === 'duplicate') {
                    result.duplicates += 1;
                } else if (outcome === 'changed') {
                    result.changed += 1;
                    result.diffs += 1;
                }
            }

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

    private async ingestItem(source: PulseSource, rawItem: RawContentItem): Promise<IngestOutcome> {
        const title = normalizeTitle(rawItem.title);
        const normalized = normalizeContent(rawItem.content);
        if (title.length === 0 || normalized.length === 0 || !isSafeHttpUrl(rawItem.url)) {
            return 'invalid';
        }

        const fingerprint = contentFingerprint(normalized);
        const duplicated = await this.deps.items.findBySha256(fingerprint);
        if (duplicated) {
            return 'duplicate';
        }

        const analysis = analyzeContent({
            title,
            content: normalized,
            defaultStacks: source.defaultStacks,
        });
        const existing = await this.deps.items.findLatestBySourceUrl(source.id, rawItem.url);

        if (existing && existing.contentSha256 !== fingerprint) {
            const diff = computeSnapshotDiff(existing.contentText, normalized);
            if (!diff.changed) {
                return 'duplicate';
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
            return 'changed';
        }

        if (existing) {
            return 'duplicate';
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
            return 'inserted';
        } catch (error) {
            if (isUniqueViolation(error)) {
                return 'duplicate';
            }
            throw error;
        }
    }

    private async safeUpdateSourceStatus(sourceId: string, status: string): Promise<void> {
        try {
            await this.deps.sources.updateSourceStatus(sourceId, status, this.now());
        } catch {
            // 采集状态写入失败不应中断整轮采集。
        }
    }
}