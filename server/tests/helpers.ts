import { fileURLToPath } from 'node:url';

import type { Express } from 'express';

import { createApp } from '../src/app.js';
import type { HealthReport } from '../src/domain/types.js';
import { FixtureFetcher } from '../src/infra/fixture-fetcher.js';
import { MemoryRepository } from '../src/infra/memory-repository.js';
import { ItemService, SourceService } from '../src/services/catalog-service.js';
import { CollectService } from '../src/services/collect-service.js';

export const FIXTURES_DIR = fileURLToPath(new URL('../fixtures', import.meta.url));

export interface TestHarness {
    app: Express;
    repository: MemoryRepository;
    collectService: CollectService;
}

function buildHealthReport(): HealthReport {
    return {
        status: 'ok',
        service: 'huaweipulse-agent',
        version: '0.1.0',
        timestamp: new Date().toISOString(),
        uptimeSeconds: 0,
        database: {
            driver: 'MEMORY',
            connected: false,
            note: 'test in-memory repository',
        },
        redis: { enabled: false, mode: 'DISABLED' },
        maas: { providerType: 'NONE', mode: 'LOCAL_RULE' },
        mail: { enabled: false, mode: 'DRY_RUN' },
    };
}

export function buildTestHarness(options: { fixturesDir?: string } = {}): TestHarness {
    const repository = new MemoryRepository();
    const collectService = new CollectService({
        sources: repository,
        items: repository,
        fetchers: [new FixtureFetcher(options.fixturesDir ?? FIXTURES_DIR)],
        fetchTimeoutMs: 10000,
        fetchMaxItemsPerSource: 20,
    });

    const app = createApp({
        collectService,
        itemService: new ItemService(repository),
        sourceService: new SourceService(repository),
        healthProvider: async () => buildHealthReport(),
        staticDir: null,
    });

    return { app, repository, collectService };
}