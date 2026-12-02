import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';

import express from 'express';
import type { Express, NextFunction, Request, Response } from 'express';

import { AppError } from './domain/errors.js';
import { redactSecrets } from './domain/redact.js';
import type { CapabilityReport, HealthReport } from './domain/types.js';
import { createAskRouter } from './routes/ask-router.js';
import { createCapabilitiesRouter } from './routes/capabilities-router.js';
import { createDeliveriesRouter } from './routes/deliveries-router.js';
import { createHealthRouter } from './routes/health-router.js';
import { createItemsRouter } from './routes/items-router.js';
import { sendError } from './routes/response.js';
import { createSourcesRouter } from './routes/sources-router.js';
import { createSubscriptionsRouter } from './routes/subscriptions-router.js';
import type { AskService } from './services/ask-service.js';
import type { ItemService, SourceService } from './services/catalog-service.js';
import type { CollectService } from './services/collect-service.js';
import type { DeliveryService } from './services/delivery-service.js';
import type { SubscriptionService } from './services/subscription-service.js';

export interface AppDependencies {
    collectService: CollectService;
    itemService: ItemService;
    sourceService: SourceService;
    askService: AskService;
    subscriptionService: SubscriptionService;
    deliveryService: DeliveryService;
    healthProvider: () => Promise<HealthReport>;
    capabilitiesProvider: () => Promise<CapabilityReport>;
    staticDir?: string | null;
}

const TRACE_ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

function traceMiddleware(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.header('x-trace-id');
    const traceId = incoming && TRACE_ID_PATTERN.test(incoming) ? incoming : randomUUID();
    res.locals.traceId = traceId;
    res.setHeader('x-trace-id', traceId);
    next();
}

export function createApp(deps: AppDependencies): Express {
    const app = express();
    app.disable('x-powered-by');
    app.use(traceMiddleware);
    app.use(express.json({ limit: '256kb' }));

    app.use('/health', createHealthRouter(deps.healthProvider));
    app.use(
        '/api/v1/items',
        createItemsRouter({
            collectService: deps.collectService,
            itemService: deps.itemService,
        }),
    );
    app.use('/api/v1/sources', createSourcesRouter(deps.sourceService));
    app.use('/api/v1/capabilities', createCapabilitiesRouter(deps.capabilitiesProvider));
    app.use('/api/v1/ask', createAskRouter(deps.askService));
    app.use(
        '/api/v1/subscriptions',
        createSubscriptionsRouter(deps.subscriptionService),
    );
    app.use('/api/v1/deliveries', createDeliveriesRouter(deps.deliveryService));

    app.use('/api', (_req, res) => {
        sendError(res, 404, 'NOT_FOUND', '接口不存在');
    });

    const staticDir = deps.staticDir;
    if (staticDir && existsSync(path.join(staticDir, 'index.html'))) {
        app.use(express.static(staticDir));
        app.get('*', (req, res, next) => {
            if (req.path.startsWith('/api/') || req.path === '/health') {
                next();
                return;
            }
            res.sendFile(path.join(staticDir, 'index.html'));
        });
    }

    app.use(errorHandler);
    return app;
}

export function errorHandler(
    error: unknown,
    _req: Request,
    res: Response,
    _next: NextFunction,
): void {
    if (res.headersSent) {
        return;
    }

    if (error instanceof AppError) {
        sendError(res, error.status, error.code, error.message, error.details);
        return;
    }

    if (
        typeof error === 'object' &&
        error !== null &&
        (error as { type?: unknown }).type === 'entity.parse.failed'
    ) {
        sendError(res, 400, 'VALIDATION_FAILED', '请求体 JSON 格式非法');
        return;
    }

    const message = error instanceof Error ? error.message : '未知错误';
    console.error(`[error] ${redactSecrets(message)}`);
    sendError(res, 500, 'INTERNAL_ERROR', '服务器内部错误');
}