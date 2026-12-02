const SCRIPT_STYLE_BLOCK = /<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi;
const LINE_BREAK = /<br\s*\/?>/gi;
const BLOCK_TAG_END = /<\/(p|div|li|tr|h[1-6]|section|article|blockquote|pre|table)\s*>/gi;
const ANY_TAG = /<[^>]*>/g;
const ZERO_WIDTH = /[\u200b-\u200d\ufeff]/g;
const HORIZONTAL_SPACE = /[ \t\f\v\u00a0]+/g;

const NAMED_ENTITIES: Record<string, string> = {
    '&nbsp;': ' ',
    '&amp;': '&',
    '&lt;': '<',
    '&gt;': '>',
    '&quot;': '"',
    '&#39;': "'",
    '&apos;': "'",
};

function decodeEntities(input: string): string {
    const named = input.replace(/&[a-z]+;|&#\d+;|&#x[0-9a-f]+;/gi, (entity) => {
        const lower = entity.toLowerCase();
        if (NAMED_ENTITIES[lower] !== undefined) {
            return NAMED_ENTITIES[lower] as string;
        }
        if (lower.startsWith('&#x')) {
            const code = Number.parseInt(lower.slice(3, -1), 16);
            return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
        }
        if (lower.startsWith('&#')) {
            const code = Number.parseInt(lower.slice(2, -1), 10);
            return Number.isFinite(code) ? String.fromCodePoint(code) : entity;
        }
        return entity;
    });
    return named;
}

/**
 * 将抓取到的 HTML/纯文本正文规范化为稳定文本：
 * 去除脚本样式与标签、解码常见实体、统一换行、压缩横向空白与空行。
 * 纯函数，不进行任何 I/O。
 */
export function normalizeContent(input: string): string {
    if (!input) {
        return '';
    }

    const withoutBlocks = input.replace(SCRIPT_STYLE_BLOCK, ' ');
    const withBreaks = withoutBlocks
        .replace(LINE_BREAK, '\n')
        .replace(BLOCK_TAG_END, '\n\n');
    const withoutTags = withBreaks.replace(ANY_TAG, ' ');
    const decoded = decodeEntities(withoutTags).replace(ZERO_WIDTH, '');

    const normalizedLines = decoded
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(HORIZONTAL_SPACE, ' ').trim());

    const collapsed: string[] = [];
    let previousBlank = true;
    for (const line of normalizedLines) {
        const isBlank = line.length === 0;
        if (isBlank) {
            if (!previousBlank && collapsed.length > 0) {
                collapsed.push('');
            }
            previousBlank = true;
            continue;
        }
        collapsed.push(line);
        previousBlank = false;
    }

    while (collapsed.length > 0 && collapsed[collapsed.length - 1] === '') {
        collapsed.pop();
    }

    return collapsed.join('\n');
}

export function normalizeTitle(input: string): string {
    return normalizeContent(input).replace(/\n+/g, ' ').trim();
}

export function splitContentLines(content: string): string[] {
    return normalizeContent(content)
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
}

export function splitContentParagraphs(content: string): string[] {
    return normalizeContent(content)
        .split(/\n{2,}/)
        .map((paragraph) => paragraph.replace(/\n+/g, ' ').trim())
        .filter((paragraph) => paragraph.length > 0);
}

export function toExcerpt(content: string, maxLength = 280): string {
    const flat = normalizeContent(content).replace(/\n+/g, ' ').trim();
    if (flat.length <= maxLength) {
        return flat;
    }
    return `${flat.slice(0, maxLength - 1).trimEnd()}…`;
}