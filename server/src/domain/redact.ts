const CONNECTION_URL = /postgres(?:ql)?:\/\/[^\s]+@/gi;
const ASSIGNMENT_SECRET = /(password|api[_-]?key|secret|token)\s*=\s*[^\s,;]+/gi;

/**
 * 日志脱敏：移除连接串中的凭据与常见密钥赋值，仅用于日志输出。
 */
export function redactSecrets(message: string): string {
    return message
        .replace(CONNECTION_URL, 'postgresql://***@')
        .replace(ASSIGNMENT_SECRET, '$1=***');
}