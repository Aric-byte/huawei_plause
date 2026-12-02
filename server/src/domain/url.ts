/**
 * 仅允许 http/https 协议，用于抓取来源与后续邮件/前端展示的 URL 白名单校验。
 */
export function isSafeHttpUrl(value: string): boolean {
    try {
        const parsed = new URL(value.trim());
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

/**
 * 规范化抓取到的链接；非法或非 http/https 链接返回 null。
 */
export function normalizeHttpUrl(value: string, base?: string): string | null {
    try {
        const parsed = base ? new URL(value.trim(), base) : new URL(value.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
            return null;
        }
        parsed.hash = '';
        return parsed.toString();
    } catch {
        return null;
    }
}