import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { FetchOptions, SourceFetcher } from '../domain/ports.js';
import type { PulseSource, RawContentItem } from '../domain/types.js';
import { normalizeHttpUrl } from '../domain/url.js';
import { fixturesDirectory } from './paths.js';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function parsePublishedAt(value: unknown): string | null {
    const raw = asString(value);
    if (!raw) {
        return null;
    }
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

/**
 * 读取 server/fixtures/*.json 的离线 Fixture 抓取器，
 * 保障无外网环境下演示、单测与答辩 100% 可复现。
 */
export class FixtureFetcher implements SourceFetcher {
    readonly kind = 'FIXTURE' as const;

    constructor(private readonly directory: string = fixturesDirectory()) { }

    supports(source: PulseSource): boolean {
        return source.sourceType === 'FIXTURE';
    }

    async fetch(source: PulseSource, options: FetchOptions): Promise<RawContentItem[]> {
        const fixtureName = source.url.startsWith('fixture://')
            ? source.url.slice('fixture://'.length)
            : source.code.toLowerCase();
        const safeName = fixtureName.replace(/[^a-zA-Z0-9._-]/g, '');
        const candidates = [safeName, source.code.toLowerCase()].filter(
            (name, index, all) => name.length > 0 && all.indexOf(name) === index,
        );

        let raw: string | null = null;
        let resolved = '';
        for (const candidate of candidates) {
            const filePath = path.join(this.directory, `${candidate}.json`);
            try {
                raw = await readFile(filePath, 'utf8');
                resolved = filePath;
                break;
            } catch {
                continue;
            }
        }

        if (raw === null) {
            throw new Error(`未找到离线 Fixture 样本：${source.code}`);
        }

        let parsed: unknown;
        try {
            parsed = JSON.parse(raw);
        } catch {
            throw new Error(`Fixture 样本不是合法 JSON：${path.basename(resolved)}`);
        }
        if (!isRecord(parsed) || !Array.isArray(parsed.items)) {
            throw new Error(`Fixture 样本格式非法（缺少 items 数组）：${path.basename(resolved)}`);
        }

        const items: RawContentItem[] = [];
        for (const candidate of parsed.items) {
            if (items.length >= options.maxItems) {
                break;
            }
            if (!isRecord(candidate)) {
                continue;
            }
            const title = asString(candidate.title);
            const rawUrl = asString(candidate.url);
            if (!title || !rawUrl) {
                continue;
            }
            const url = normalizeHttpUrl(rawUrl, source.url);
            if (!url) {
                continue;
            }
            items.push({
                externalId: asString(candidate.externalId),
                title,
                url,
                publishedAt: parsePublishedAt(candidate.publishedAt),
                content: asString(candidate.content) ?? title,
            });
        }

        if (items.length === 0) {
            throw new Error(`Fixture 样本没有可用的合规条目：${path.basename(resolved)}`);
        }
        return items;
    }
}