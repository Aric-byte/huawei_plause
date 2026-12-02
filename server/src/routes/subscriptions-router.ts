import { Router } from 'express';

import { AppError } from '../domain/errors.js';
import { DIGEST_FREQUENCIES, IMPACT_LEVELS } from '../domain/types.js';
import type { DigestFrequency, ImpactLevel } from '../domain/types.js';
import type {
    SubscriptionCreateInput,
    SubscriptionUpdateInput,
} from '../domain/ports.js';
import type { SubscriptionService } from '../services/subscription-service.js';
import { asyncHandler } from './async-handler.js';
import { sendOk } from './response.js';

type BodyRecord = Record<string, unknown>;

function asRecord(value: unknown): BodyRecord {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw AppError.validation('请求体必须为 JSON 对象');
    }
    return value as BodyRecord;
}

function readString(value: unknown, name: string): string {
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw AppError.validation(`${name} 必须为非空字符串`);
    }
    return value.trim();
}

function optionalString(value: unknown, name: string): string | undefined {
    if (value === undefined) {
        return undefined;
    }
    if (typeof value !== 'string') {
        throw AppError.validation(`${name} 必须为字符串`);
    }
    return value.trim();
}

function readTechStacks(value: unknown): string[] | undefined {
    if (value === undefined) {
        return undefined;
    }
    if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
        throw AppError.validation('techStacks 必须为字符串数组');
    }
    return value;
}

function readImpactLevel(value: unknown, fallback: ImpactLevel): ImpactLevel {
    if (value === undefined) {
        return fallback;
    }
    if (typeof value !== 'string') {
        throw AppError.validation('minImpactLevel 必须为字符串');
    }
    const upper = value.trim().toUpperCase();
    if (!IMPACT_LEVELS.includes(upper as ImpactLevel)) {
        throw AppError.validation(`minImpactLevel 仅支持 ${IMPACT_LEVELS.join(' / ')}`);
    }
    return upper as ImpactLevel;
}

function readDigestFrequency(value: unknown, fallback: DigestFrequency): DigestFrequency {
    if (value === undefined) {
        return fallback;
    }
    if (typeof value !== 'string') {
        throw AppError.validation('digestFrequency 必须为字符串');
    }
    const upper = value.trim().toUpperCase();
    if (!DIGEST_FREQUENCIES.includes(upper as DigestFrequency)) {
        throw AppError.validation(
            `digestFrequency 仅支持 ${DIGEST_FREQUENCIES.join(' / ')}`,
        );
    }
    return upper as DigestFrequency;
}

function readActive(value: unknown, fallback: boolean): boolean {
    if (value === undefined) {
        return fallback;
    }
    if (typeof value !== 'boolean') {
        throw AppError.validation('active 必须为布尔值');
    }
    return value;
}

export function parseSubscriptionCreate(body: unknown): SubscriptionCreateInput {
    const record = asRecord(body);
    return {
        subscriberName: optionalString(record.subscriberName, 'subscriberName') ?? '',
        email: readString(record.email, 'email'),
        techStacks: readTechStacks(record.techStacks) ?? [],
        minImpactLevel: readImpactLevel(record.minImpactLevel, 'INFO'),
        digestFrequency: readDigestFrequency(record.digestFrequency, 'DAILY'),
        active: readActive(record.active, true),
    };
}

export function parseSubscriptionUpdate(body: unknown): SubscriptionUpdateInput {
    const record = asRecord(body);
    const patch: SubscriptionUpdateInput = {};

    if ('subscriberName' in record) {
        patch.subscriberName = optionalString(record.subscriberName, 'subscriberName') ?? '';
    }
    if ('email' in record) {
        patch.email = readString(record.email, 'email');
    }
    if ('techStacks' in record) {
        patch.techStacks = readTechStacks(record.techStacks) ?? [];
    }
    if ('minImpactLevel' in record) {
        patch.minImpactLevel = readImpactLevel(record.minImpactLevel, 'INFO');
    }
    if ('digestFrequency' in record) {
        patch.digestFrequency = readDigestFrequency(record.digestFrequency, 'DAILY');
    }
    if ('active' in record) {
        patch.active = readActive(record.active, true);
    }

    if (Object.keys(patch).length === 0) {
        throw AppError.validation('至少需要提供一个待更新字段');
    }
    return patch;
}

export function createSubscriptionsRouter(subscriptionService: SubscriptionService): Router {
    const router = Router();

    router.get(
        '/',
        asyncHandler(async (_req, res) => {
            sendOk(res, await subscriptionService.list());
        }),
    );

    router.post(
        '/',
        asyncHandler(async (req, res) => {
            const subscription = await subscriptionService.create(
                parseSubscriptionCreate(req.body),
            );
            sendOk(res, subscription, '订阅创建成功');
        }),
    );

    router.patch(
        '/:id',
        asyncHandler(async (req, res) => {
            const subscriptionId = req.params.id;
            if (typeof subscriptionId !== 'string' || !/^\d{1,19}$/.test(subscriptionId)) {
                throw AppError.validation('订阅 ID 必须为数字');
            }
            const subscription = await subscriptionService.update(
                subscriptionId,
                parseSubscriptionUpdate(req.body),
            );
            sendOk(res, subscription, '订阅更新成功');
        }),
    );

    return router;
}