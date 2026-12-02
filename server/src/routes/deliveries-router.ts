import { Router } from 'express';

import { AppError } from '../domain/errors.js';
import type { DeliveryQuery } from '../domain/types.js';
import type { DeliveryService } from '../services/delivery-service.js';
import { asyncHandler } from './async-handler.js';
import { sendOk } from './response.js';

const MAX_PAGE_SIZE = 100;

function integerParam(
    value: unknown,
    fallback: number,
    name: string,
    min: number,
    max: number,
): number {
    if (value === undefined) {
        return fallback;
    }
    if (typeof value !== 'string' || !/^\d+$/.test(value)) {
        throw AppError.validation(`${name} 必须为正整数`);
    }
    const parsed = Number.parseInt(value, 10);
    if (parsed < min || parsed > max) {
        throw AppError.validation(`${name} 取值范围为 ${min}~${max}`);
    }
    return parsed;
}

function numericId(value: unknown, name: string): string {
    const raw = typeof value === 'number' ? String(value) : value;
    if (typeof raw !== 'string' || !/^\d{1,19}$/.test(raw)) {
        throw AppError.validation(`${name} 必须为数字`);
    }
    return raw;
}

export function parseDeliveryQuery(query: Record<string, unknown>): DeliveryQuery {
    const page = integerParam(query.page, 1, 'page', 1, 100_000);
    const pageSize = integerParam(query.pageSize, 20, 'pageSize', 1, MAX_PAGE_SIZE);
    const subscriptionId =
        query.subscriptionId === undefined
            ? undefined
            : numericId(query.subscriptionId, 'subscriptionId');

    return {
        page,
        pageSize,
        ...(subscriptionId === undefined ? {} : { subscriptionId }),
    };
}

export function createDeliveriesRouter(deliveryService: DeliveryService): Router {
    const router = Router();

    router.post(
        '/dispatch',
        asyncHandler(async (_req, res) => {
            const result = await deliveryService.dispatch();
            sendOk(res, result, '精准投递完成');
        }),
    );

    router.post(
        '/test',
        asyncHandler(async (req, res) => {
            const body: unknown = req.body;
            if (typeof body !== 'object' || body === null || Array.isArray(body)) {
                throw AppError.validation('请求体必须为 JSON 对象');
            }
            const subscriptionId = numericId(
                (body as Record<string, unknown>).subscriptionId,
                'subscriptionId',
            );
            const log = await deliveryService.sendTest(subscriptionId);
            sendOk(res, log, '测试简报已生成');
        }),
    );

    router.get(
        '/',
        asyncHandler(async (req, res) => {
            const page = await deliveryService.list(
                parseDeliveryQuery(req.query as Record<string, unknown>),
            );
            sendOk(res, page);
        }),
    );

    router.get(
        '/:id',
        asyncHandler(async (req, res) => {
            const deliveryId = numericId(req.params.id, '投递 ID');
            const log = await deliveryService.getById(deliveryId);
            sendOk(res, log);
        }),
    );

    return router;
}