import { TECH_STACKS } from '../domain/analysis.js';
import { AppError } from '../domain/errors.js';
import {
    DIGEST_FREQUENCIES,
    IMPACT_LEVELS,
} from '../domain/types.js';
import type {
    DigestFrequency,
    ImpactLevel,
    Subscription,
} from '../domain/types.js';
import {
    isTechStack,
    isValidEmail,
    normalizeEmail,
    normalizeTechStacks,
} from '../domain/subscription.js';
import type {
    SubscriptionCreateInput,
    SubscriptionRepository,
    SubscriptionUpdateInput,
} from '../domain/ports.js';

function isUniqueViolation(error: unknown): boolean {
    return (
        typeof error === 'object' &&
        error !== null &&
        (error as { code?: unknown }).code === '23505'
    );
}

function normalizeTechStackInput(values: readonly string[]): string[] {
    const canonical: string[] = [];
    for (const raw of values) {
        const trimmed = raw.trim();
        if (trimmed.length === 0) {
            continue;
        }
        const matched = TECH_STACKS.find(
            (stack) => stack.toLowerCase() === trimmed.toLowerCase(),
        );
        if (matched === undefined || !isTechStack(matched)) {
            throw AppError.validation(`不支持的技术栈：${raw}`);
        }
        canonical.push(matched);
    }
    return normalizeTechStacks(canonical);
}

function assertImpactLevel(value: string): ImpactLevel {
    const upper = value.trim().toUpperCase();
    if (!IMPACT_LEVELS.includes(upper as ImpactLevel)) {
        throw AppError.validation(`minImpactLevel 仅支持 ${IMPACT_LEVELS.join(' / ')}`);
    }
    return upper as ImpactLevel;
}

function assertDigestFrequency(value: string): DigestFrequency {
    const upper = value.trim().toUpperCase();
    if (!DIGEST_FREQUENCIES.includes(upper as DigestFrequency)) {
        throw AppError.validation(
            `digestFrequency 仅支持 ${DIGEST_FREQUENCIES.join(' / ')}`,
        );
    }
    return upper as DigestFrequency;
}

function assertEmail(value: string): string {
    const email = normalizeEmail(value);
    if (!isValidEmail(email)) {
        throw AppError.validation('邮箱格式非法');
    }
    return email;
}

function assertSubscriberName(value: string, email: string): string {
    const trimmed = value.trim();
    if (trimmed.length > 80) {
        throw AppError.validation('subscriberName 长度不能超过 80 个字符');
    }
    return trimmed.length > 0 ? trimmed : email.split('@')[0] ?? '华为云开发者';
}

export class SubscriptionService {
    constructor(private readonly subscriptions: SubscriptionRepository) { }

    async list(): Promise<{ subscriptions: Subscription[] }> {
        return { subscriptions: await this.subscriptions.listSubscriptions() };
    }

    async create(input: SubscriptionCreateInput): Promise<Subscription> {
        const email = assertEmail(input.email);
        const normalized: SubscriptionCreateInput = {
            subscriberName: assertSubscriberName(input.subscriberName, email),
            email,
            techStacks: normalizeTechStackInput(input.techStacks),
            minImpactLevel: assertImpactLevel(input.minImpactLevel),
            digestFrequency: assertDigestFrequency(input.digestFrequency),
            active: input.active,
        };

        const existing = await this.subscriptions.findSubscriptionByEmail(email);
        if (existing) {
            throw AppError.conflict('该邮箱已存在订阅');
        }

        try {
            return await this.subscriptions.createSubscription(normalized);
        } catch (error) {
            if (isUniqueViolation(error)) {
                throw AppError.conflict('该邮箱已存在订阅');
            }
            throw error;
        }
    }

    async update(
        subscriptionId: string,
        patch: SubscriptionUpdateInput,
    ): Promise<Subscription> {
        const normalized: SubscriptionUpdateInput = {};
        if (patch.subscriberName !== undefined) {
            normalized.subscriberName = patch.subscriberName.trim();
            if (normalized.subscriberName.length > 80) {
                throw AppError.validation('subscriberName 长度不能超过 80 个字符');
            }
        }
        if (patch.email !== undefined) {
            normalized.email = assertEmail(patch.email);
            const existing = await this.subscriptions.findSubscriptionByEmail(
                normalized.email,
            );
            if (existing && existing.id !== subscriptionId) {
                throw AppError.conflict('该邮箱已存在订阅');
            }
        }
        if (patch.techStacks !== undefined) {
            normalized.techStacks = normalizeTechStackInput(patch.techStacks);
        }
        if (patch.minImpactLevel !== undefined) {
            normalized.minImpactLevel = assertImpactLevel(patch.minImpactLevel);
        }
        if (patch.digestFrequency !== undefined) {
            normalized.digestFrequency = assertDigestFrequency(patch.digestFrequency);
        }
        if (patch.active !== undefined) {
            normalized.active = patch.active;
        }

        let updated: Subscription | null;
        try {
            updated = await this.subscriptions.updateSubscription(
                subscriptionId,
                normalized,
            );
        } catch (error) {
            if (isUniqueViolation(error)) {
                throw AppError.conflict('该邮箱已存在订阅');
            }
            throw error;
        }

        if (!updated) {
            throw AppError.notFound(`订阅不存在：${subscriptionId}`);
        }
        return updated;
    }
}