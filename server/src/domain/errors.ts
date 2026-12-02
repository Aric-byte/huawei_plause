export type AppErrorCode =
    | 'VALIDATION_FAILED'
    | 'NOT_FOUND'
    | 'SOURCE_NOT_FOUND'
    | 'CONFLICT'
    | 'INTERNAL_ERROR'
    | 'DB_UNAVAILABLE';

export class AppError extends Error {
    readonly code: AppErrorCode;
    readonly status: number;
    readonly details: unknown;

    constructor(code: AppErrorCode, message: string, status: number, details?: unknown) {
        super(message);
        this.name = 'AppError';
        this.code = code;
        this.status = status;
        this.details = details;
    }

    static validation(message: string, details?: unknown): AppError {
        return new AppError('VALIDATION_FAILED', message, 400, details);
    }

    static notFound(message: string): AppError {
        return new AppError('NOT_FOUND', message, 404);
    }

    static sourceNotFound(code: string): AppError {
        return new AppError('SOURCE_NOT_FOUND', `未找到可用的采集源：${code}`, 404);
    }

    static conflict(message: string): AppError {
        return new AppError('CONFLICT', message, 409);
    }
}