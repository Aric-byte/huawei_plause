import { normalizeContent } from './text.js';

const ANY_TAG = /<[^>]*>/g;
const DANGEROUS_PROTOCOL = /\b(?:javascript|vbscript)\s*:/gi;
const DATA_HTML_URI = /\bdata\s*:\s*text\/html/gi;
const EVENT_HANDLER = /\bon[a-z]{3,}\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+)/gi;

/**
 * 外部抓取内容的纯文本安全清洗：
 * 去除脚本/样式块与 HTML 标签，阻断 javascript:/vbscript:/data:text/html
 * 以及遗留事件处理器写法，确保进入摘要、问答与后续邮件前不含可执行标记。
 */
export function sanitizeExternalText(input: string): string {
    return normalizeContent(input)
        .replace(ANY_TAG, ' ')
        .replace(DANGEROUS_PROTOCOL, 'blocked-protocol:')
        .replace(DATA_HTML_URI, 'blocked-data-uri:')
        .replace(EVENT_HANDLER, 'blocked-event-handler')
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}