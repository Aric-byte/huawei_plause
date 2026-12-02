import { createHash } from 'node:crypto';

import { normalizeContent } from './text.js';

export const EMPTY_CONTENT_SHA256 = createHash('sha256').update('', 'utf8').digest('hex');

/**
 * 计算稳定 SHA-256 十六进制指纹。
 * node:crypto 仅执行纯计算，不涉及任何网络、文件或数据库 I/O。
 */
export function sha256Hex(input: string): string {
    return createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * 先规范化正文再计算指纹，保证仅空白差异不会触发重复入库。
 */
export function contentFingerprint(content: string): string {
    return sha256Hex(normalizeContent(content));
}