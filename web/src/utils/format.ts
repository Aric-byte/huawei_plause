export function formatDate(value: string | null | undefined): string {
    if (!value) {
        return '—';
    }
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '—';
    }
    return new Intl.DateTimeFormat('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
    }).format(date);
}

export function isSafeHttpUrl(value: string | null | undefined): boolean {
    if (!value) {
        return false;
    }
    try {
        const parsed = new URL(value);
        return parsed.protocol === 'https:' || parsed.protocol === 'http:';
    } catch {
        return false;
    }
}

export function errorMessage(error: unknown): string {
    if (error instanceof Error && error.message.trim().length > 0) {
        return error.message;
    }
    return '操作失败，请稍后重试。';
}

export function impactLabel(level: string): string {
    if (level === 'HIGH') {
        return '高影响';
    }
    if (level === 'MEDIUM') {
        return '中影响';
    }
    return '资讯';
}

export function statusLabel(status: string): string {
    if (status === 'SENT') {
        return '已发送';
    }
    if (status === 'DRY_RUN') {
        return '预览模式';
    }
    if (status === 'FAILED') {
        return '发送失败';
    }
    if (status === 'SKIPPED') {
        return '已跳过';
    }
    return status;
}