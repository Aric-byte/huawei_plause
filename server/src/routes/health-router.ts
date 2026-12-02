import { Router } from 'express';

import type { HealthReport } from '../domain/types.js';
import { asyncHandler } from './async-handler.js';
import { sendOk } from './response.js';

export function createHealthRouter(probe: () => Promise<HealthReport>): Router {
    const router = Router();

    router.get(
        '/',
        asyncHandler(async (_req, res) => {
            const report = await probe();
            sendOk(res, report);
        }),
    );

    return router;
}