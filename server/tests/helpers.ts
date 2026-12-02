import { fileURLToPath } from 'node:url';

import type { Express } from 'express';

import { createApp } from '../src/app.js';
import type { CapabilityReport, HealthReport } from '../src/domain/types.js';
import { FixtureFetcher } from '../src/infra/fixture-fetcher.js';
import { LocalIntelligence } from '../src/infra/local-intelligence.js';
import { DryRunMailer } from '../src/infra/mailer.js';
import { MemoryPulseCache } from '../src/infra/memory-cache.js';
import { MemoryRepository } from '../src/infra/memory-repository.js';
import { AskService } from '../src/services/ask-service.js';
import { ItemService, SourceService } from '../src/services/catalog-service.js';
import { CollectService } from '../src/services/collect-service.js';
import { DeliveryService } from '../src/services/delivery-service.js';
import { SubscriptionService } from '../src/services/subscription-service.js';

export const FIXTURES_DIR = fileURLToPath(new URL('../fixtures', import.meta.url));

export interface TestHarness {
    app: Express;
    repository: MemoryRepository;
    collectService: CollectService;
    cache: MemoryPulseCache;
    intelligence: LocalIntelligence;
    mailer: DryRunMailer;
    subscriptionService: SubscriptionService;
    deliveryService: DeliveryService;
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
        redis: {
            enabled: false,
            mode: 'DISABLED',
            connected: false,
            bound: 5000,
        },
        maas: { providerType: 'NONE', mode: 'LOCAL_RULE' },
        mail: { enabled: false, mode: 'DRY_RUN' },
    };
}

function buildCapabilityReport(): CapabilityReport {
    return {
        service: 'huaweipulse-agent',
        version: '0.1.0',
        timestamp: new Date().toISOString(),
        database: { driver: 'MEMORY', connected: false, mode: 'MEMORY' },
        redis: { enabled: false, mode: 'DISABLED', connected: false, bound: 5000 },
        maas: { providerType: 'NONE', mode: 'LOCAL_RULE', configured: false },
        mail: { enabled: false, mode: 'DRY_RUN' },
        features: {
            collect: true,
            ask: true,
            snapshotDiff: true,
            localFallback: true,
            xssSafeText: true,
            delivery: true,
        },
    };
}

export function buildTestHarness(options: { fixturesDir?: string } = {}): TestHarness {
    const repository = new MemoryRepository();
    const cache = new MemoryPulseCache({ enabled: false, mode: 'DISABLED' });
    const intelligence = new LocalIntelligence();
    const collectService = new CollectService({
        sources: repository,
        items: repository,
        fetchers: [new FixtureFetcher(options.fixturesDir ?? FIXTURES_DIR)],
        intelligence,
        cache,
        fetchTimeoutMs: 10000,
        fetchMaxItemsPerSource: 20,
        collectRateLimitSeconds: 0,
        collectLockTtlMs: 1000,
    });
    const mailer = new DryRunMailer();
    const subscriptionService = new SubscriptionService(repository);
    const deliveryService = new DeliveryService({
        subscriptions: repository,
        items: repository,
        deliveries: repository,
        mailer,
    });

    const app = createApp({
        collectService,
        itemService: new ItemService(repository, { cache }),
        sourceService: new SourceService(repository),
        askService: new AskService(repository, intelligence),
        subscriptionService,
        deliveryService,
        healthProvider: async () => buildHealthReport(),
        capabilitiesProvider: async () => buildCapabilityReport(),
        staticDir: null,
    });

    return {
        app,
        repository,
        collectService,
        cache,
        intelligence,
        mailer,
        subscriptionService,
        deliveryService,
    };
}