import type { Response } from 'express';

export interface ApiEnvelope<T> {
    code: string | number;
    message: string;
    data: T | null;
    traceId: string;
}

function traceIdOf(res: Response): string {
    const value: unknown = res.locals.traceId;
    return typeof value === 'string' ? value : '';
}

export function sendOk<T>(res: Response, data: T, message = 'ok'): void {
    const body: ApiEnvelope<T> = {
        code: 0,
        message,
        data,
        traceId: traceIdOf(res),
    };
    res.status(200).json(body);
}

export function sendError(
    res: Response,
    status: number,
    code: string,
    message: string,
    details?: unknown,
): void {
    const body: ApiEnvelope<unknown> = {
        code,
        message,
        data: details === undefined ? null : details,
        traceId: traceIdOf(res),
    };
    res.status(status).json(body);
}