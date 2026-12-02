import * as cheerio from 'cheerio';
import { XMLParser } from 'fast-xml-parser';

import type { FetchOptions, SourceFetcher } from '../domain/ports.js';
import type { PulseSource, RawContentItem } from '../domain/types.js';
import { isSafeHttpUrl, normalizeHttpUrl } from '../domain/url.js';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function firstString(value: unknown): string | null {
    if (typeof value === 'string') {
        return value.trim().length > 0 ? value.trim() : null;
    }
    if (typeof value === 'number') {
        return String(value);
    }
    if (Array.isArray(value)) {
        for (const entry of value) {
            const found = firstString(entry);
            if (found !== null) {
                return found;
            }
        }
        return null;
    }
    if (isRecord(value)) {
        for (const key of ['#text', '_', 'text', '@_href', 'href']) {
            if (key in value) {
                const found = firstString(value[key]);
                if (found !== null) {
                    return found;
                }
            }
        }
    }
    return null;
}

function getPath(record: UnknownRecord, keys: readonly string[]): unknown {
    let current: unknown = record;
    for (const key of keys) {
        if (!isRecord(current)) {
            return undefined;
        }
        current = current[key];
    }
    return current;
}

function asRecordList(value: unknown): UnknownRecord[] {
    if (Array.isArray(value)) {
        return value.filter(isRecord);
    }
    return isRecord(value) ? [value] : [];
}

function parseDateValue(value: unknown): string | null {
    const raw = firstString(value);
    if (!raw) {
        return null;
    }
    const parsed = new Date(raw);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseRss(xml: string, source: PulseSource, options: FetchOptions): RawContentItem[] {
    const parser = new XMLParser({
        ignoreAttributes: false,
        attributeNamePrefix: '@_',
        trimValues: true,
        parseTagValue: false,
    });

    let parsed: unknown;
    try {
        parsed = parser.parse(xml);
    } catch {
        throw new Error(`RSS 解析失败：${source.code}`);
    }
    if (!isRecord(parsed)) {
        throw new Error(`RSS 结构非法：${source.code}`);
    }

    const rssItems = asRecordList(getPath(parsed, ['rss', 'channel', 'item']));
    const atomItems = asRecordList(getPath(parsed, ['feed', 'entry']));
    const entries = rssItems.length > 0 ? rssItems : atomItems;

    const items: RawContentItem[] = [];
    for (const entry of entries) {
        if (items.length >= options.maxItems) {
            break;
        }
        const title = firstString(entry.title);
        const link = firstString(entry.link) ?? firstString(entry.guid) ?? firstString(entry.id);
        if (!title || !link) {
            continue;
        }
        const url = normalizeHttpUrl(link, source.url);
        if (!url) {
            continue;
        }
        const content =
            firstString(entry['content:encoded']) ??
            firstString(entry.description) ??
            firstString(entry.summary) ??
            firstString(entry.content) ??
            title;

        items.push({
            externalId: firstString(entry.guid) ?? firstString(entry.id) ?? url,
            title,
            url,
            publishedAt: parseDateValue(entry.pubDate) ?? parseDateValue(entry.updated) ?? parseDateValue(entry.published),
            content,
        });
    }

    if (items.length === 0) {
        throw new Error(`RSS 未解析到有效条目：${source.code}`);
    }
    return items;
}

const HTML_LINK_SELECTORS = [
    'main a',
    'article a',
    '.news-list a',
    '.notice-list a',
    '.list a',
    '.list-item a',
    'ul li a',
];

function parseHtml(html: string, source: PulseSource, options: FetchOptions): RawContentItem[] {
    const $ = cheerio.load(html);
    let nodes = $(HTML_LINK_SELECTORS.join(', '));
    if (nodes.length === 0) {
        nodes = $('a');
    }

    const items: RawContentItem[] = [];
    const seen = new Set<string>();

    for (const element of nodes.toArray()) {
        if (items.length >= options.maxItems) {
            break;
        }
        const anchor = $(element);
        const href = anchor.attr('href');
        if (!href || href.startsWith('#') || href.toLowerCase().startsWith('javascript:')) {
            continue;
        }
        const title = (anchor.attr('title') ?? anchor.text()).replace(/\s+/g, ' ').trim();
        if (title.length < 6 || title.length > 240) {
            continue;
        }
        const url = normalizeHttpUrl(href, source.url);
        if (!url || !isSafeHttpUrl(url) || seen.has(url)) {
            continue;
        }
        const container = anchor.closest('li, article, .item, .news-item, .list-item');
        const contextText = container.length > 0 ? container.text().replace(/\s+/g, ' ').trim() : '';
        seen.add(url);
        items.push({
            externalId: null,
            title,
            url,
            publishedAt: null,
            content: contextText.length > title.length ? contextText : title,
        });
    }

    if (items.length === 0) {
        throw new Error(`HTML 页面未解析到有效条目：${source.code}`);
    }
    return items;
}

/**
 * 华为云官方公开源抓取器：支持 RSS/HTML，内置超时、条目上限与失败容错。
 * 仅抓取配置中的公开页面，不进行任何登录绕过或反爬绕过。
 */
export class PublicSourceFetcher implements SourceFetcher {
    readonly kind = 'PUBLIC_HTTP' as const;

    supports(source: PulseSource): boolean {
        return source.sourceType === 'RSS' || source.sourceType === 'HTML';
    }

    async fetch(source: PulseSource, options: FetchOptions): Promise<RawContentItem[]> {
        if (!isSafeHttpUrl(source.url)) {
            throw new Error(`采集源 URL 不是合法的 http/https 地址：${source.code}`);
        }

        const accept =
            source.sourceType === 'RSS'
                ? 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.8, */*;q=0.1'
                : 'text/html, application/xhtml+xml;q=0.9, */*;q=0.5';

        let response: Response;
        try {
            response = await fetch(source.url, {
                method: 'GET',
                redirect: 'follow',
                signal: AbortSignal.timeout(options.timeoutMs),
                headers: {
                    accept,
                    'user-agent': 'HuaweiPulseAgent/0.1 (official public sources only)',
                },
            });
        } catch (error) {
            const reason = error instanceof Error ? error.message : '未知网络错误';
            throw new Error(`抓取请求失败：${source.code}：${reason}`);
        }

        if (!response.ok) {
            throw new Error(`抓取响应异常：${source.code}：HTTP ${response.status}`);
        }

        const text = await response.text();
        if (text.length > 5_000_000) {
            throw new Error(`抓取内容超出大小上限：${source.code}`);
        }

        return source.sourceType === 'RSS'
            ? parseRss(text, source, options)
            : parseHtml(text, source, options);
    }
}