import { Router } from 'express';

import { AppError } from '../domain/errors.js';
import { IMPACT_LEVELS } from '../domain/types.js';
import type { ImpactLevel, ItemQuery } from '../domain/types.js';
import type { ItemService } from '../services/catalog-service.js';
import type { CollectService } from '../services/collect-service.js';
import { asyncHandler } from './async-handler.js';
import { sendOk } from './response.js';

const MAX_PAGE_SIZE = 100;
const SOURCE_CODE_PATTERN = /^[A-Za-z0-9_]{3,64}$/;

function textParam(value: unknown): string | null {
    return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

function integerParam(
    value: unknown,
    fallback: number,
    name: string,
    min: number,
    max: number,
): number {
    if (value === undefined || value === null) {
        return fallback;
    }
    const raw = Array.isArray(value) ? value[0] : value;
    if (typeof raw !== 'string' || !/^\d+$/.test(raw)) {
        throw AppError.validation(`${name} 必须为正整数`);
    }
    const parsed = Number.parseInt(raw, 10);
    if (parsed < min || parsed > max) {
        throw AppError.validation(`${name} 取值范围为 ${min}~${max}`);
    }
    return parsed;
}

export function parseItemQuery(query: Record<string, unknown>): ItemQuery {
    const page = integerParam(query.page, 1, 'page', 1, 100_000);
    const pageSize = integerParam(query.pageSize, 20, 'pageSize', 1, MAX_PAGE_SIZE);

    const impactRaw = textParam(query.impactLevel);
    let impactLevel: ImpactLevel | undefined;
    if (impactRaw !== null) {
        const upper = impactRaw.toUpperCase();
        if (!IMPACT_LEVELS.includes(upper as ImpactLevel)) {
            throw AppError.validation(`impactLevel 仅支持 ${IMPACT_LEVELS.join(' / ')}`);
        }
        impactLevel = upper as ImpactLevel;
    }

    const techStack = textParam(query.techStack)?.toUpperCase();
    const keyword = textParam(query.keyword);
    if (keyword !== null && keyword.length > 100) {
        throw AppError.validation('keyword 长度不能超过 100 个字符');
    }

    return {
        page,
        pageSize,
        ...(impactLevel ? { impactLevel } : {}),
        ...(techStack ? { techStack } : {}),
        ...(keyword ? { keyword } : {}),
    };
}

export interface ItemsRouterDeps {
    collectService: CollectService;
    itemService: ItemService;
}

export function createItemsRouter(deps: ItemsRouterDeps): Router {
    const router = Router();

    router.post(
        '/collect',
        asyncHandler(async (req, res) => {
            const body: unknown = req.body;
            let sourceCode: string | undefined;

            if (typeof body === 'object' && body !== null) {
                const raw = (body as Record<string, unknown>).sourceCode;
                if (raw !== undefined && raw !== null) {
                    if (typeof raw !== 'string' || !SOURCE_CODE_PATTERN.test(raw)) {
                        throw AppError.validation('sourceCode 必须为 3~64 位字母、数字或下划线');
                    }
                    sourceCode = raw;
                }
            }

            const result = await deps.collectService.collect(sourceCode ? { sourceCode } : {});
            sendOk(res, result, '采集完成');
        }),
    );

    router.get(
        '/',
        asyncHandler(async (req, res) => {
            const page = await deps.itemService.list(
                parseItemQuery(req.query as Record<string, unknown>),
            );
            sendOk(res, page);
        }),
    );

    router.get(
        '/:id',
        asyncHandler(async (req, res) => {
            const itemId = req.params.id;
            if (typeof itemId !== 'string' || !/^\d{1,19}$/.test(itemId)) {
                throw AppError.validation('动态 ID 必须为数字');
            }
            const detail = await deps.itemService.getDetail(itemId);
            sendOk(res, detail);
        }),
    );

    return router;
}