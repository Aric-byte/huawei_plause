import { Router } from 'express';

import type { SourceService } from '../services/catalog-service.js';
import { asyncHandler } from './async-handler.js';
import { sendOk } from './response.js';

export function createSourcesRouter(sourceService: SourceService): Router {
    const router = Router();

    router.get(
        '/',
        asyncHandler(async (_req, res) => {
            const result = await sourceService.list();
            sendOk(res, result);
        }),
    );

    return router;
}