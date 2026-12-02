import { Router } from 'express';

import type { CapabilityReport } from '../domain/types.js';
import { asyncHandler } from './async-handler.js';
import { sendOk } from './response.js';

export function createCapabilitiesRouter(
    provider: () => Promise<CapabilityReport>,
): Router {
    const router = Router();

    router.get(
        '/',
        asyncHandler(async (_req, res) => {
            const report = await provider();
            sendOk(res, report);
        }),
    );

    return router;
}