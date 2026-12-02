import { describe, expect, it } from 'vitest';

import { contentFingerprint, sha256Hex } from '../src/domain/fingerprint.js';
import { FixtureFetcher } from '../src/infra/fixture-fetcher.js';
import { LocalIntelligence } from '../src/infra/local-intelligence.js';
import { MemoryRepository } from '../src/infra/memory-repository.js';
import { CollectService } from '../src/services/collect-service.js';
import { FIXTURES_DIR } from './helpers.js';

describe('SHA-256 指纹与去重幂等', () => {
    it('输出标准 64 位十六进制 SHA-256', () => {
        expect(sha256Hex('abc')).toBe(
            'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
        );
    });

    it('HTML 标签与空白差异不影响规范化正文指纹', () => {
        const html = '<p>华为云  RDS</p><p>安全公告</p>';
        const plain = '华为云 RDS\n\n安全公告';
        expect(contentFingerprint(html)).toBe(contentFingerprint(plain));
    });

    it('重复采集同一 Fixture 只入库一次且幂等', async () => {
        const repository = new MemoryRepository();
        const service = new CollectService({
            sources: repository,
            items: repository,
            fetchers: [new FixtureFetcher(FIXTURES_DIR)],
            intelligence: new LocalIntelligence(),
            fetchTimeoutMs: 10000,
            fetchMaxItemsPerSource: 20,
            collectRateLimitSeconds: 0,
            collectLockTtlMs: 1000,
        });

        const first = await service.collect({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
        expect(first.inserted).toBe(3);
        expect(first.duplicates).toBe(0);
        expect(first.changed).toBe(0);

        const second = await service.collect({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
        expect(second.inserted).toBe(0);
        expect(second.duplicates).toBe(3);
        expect(second.changed).toBe(0);

        const page = await repository.listItems({ page: 1, pageSize: 20 });
        expect(page.total).toBe(3);
    });
});