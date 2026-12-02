import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { computeSnapshotDiff } from '../src/domain/diff.js';
import { FixtureFetcher } from '../src/infra/fixture-fetcher.js';
import { LocalIntelligence } from '../src/infra/local-intelligence.js';
import { MemoryRepository } from '../src/infra/memory-repository.js';
import { CollectService } from '../src/services/collect-service.js';

function fixtureDocument(content: string): string {
    return JSON.stringify({
        items: [
            {
                externalId: 'diff-case',
                title: '华为云 RDS 安全公告',
                url: 'https://www.huaweicloud.com/notice/diff-case',
                publishedAt: '2026-11-28T02:00:00.000Z',
                content,
            },
        ],
    });
}

describe('Snapshot Diff', () => {
    it('行级 Diff 能准确识别新增与删除行', () => {
        const diff = computeSnapshotDiff(
            '第一段旧内容\n第二段保持\n第三段将被删除',
            '第一段旧内容\n第二段保持\n第三段新增替代',
        );

        expect(diff.changed).toBe(true);
        expect(diff.addedLines).toEqual(['第三段新增替代']);
        expect(diff.removedLines).toEqual(['第三段将被删除']);
        expect(diff.diffSummary).toContain('新增 1 行');
        expect(diff.diffSummary).toContain('删除 1 行');
    });

    it('相同 URL 正文变更时生成 Snapshot Diff 且不重复入库', async () => {
        const directory = await mkdtemp(path.join(tmpdir(), 'huaweipulse-fixture-'));
        try {
            const fixturePath = path.join(directory, 'huawei-cloud-demo.json');
            await writeFile(
                fixturePath,
                fixtureDocument('<p>第一行内容</p><p>第二行内容</p>'),
                'utf8',
            );

            const repository = new MemoryRepository();
            const service = new CollectService({
                sources: repository,
                items: repository,
                fetchers: [new FixtureFetcher(directory)],
                intelligence: new LocalIntelligence(),
                fetchTimeoutMs: 10000,
                fetchMaxItemsPerSource: 20,
                collectRateLimitSeconds: 0,
                collectLockTtlMs: 1000,
            });

            const first = await service.collect({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
            expect(first.inserted).toBe(1);

            const before = await repository.listItems({ page: 1, pageSize: 20 });
            const originalItem = before.items[0];
            expect(originalItem).toBeDefined();
            expect(before.total).toBe(1);

            await writeFile(
                fixturePath,
                fixtureDocument('<p>第一行内容</p><p>第二行内容已更新</p>'),
                'utf8',
            );

            const second = await service.collect({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
            expect(second.inserted).toBe(0);
            expect(second.changed).toBe(1);
            expect(second.diffs).toBe(1);

            const after = await repository.listItems({ page: 1, pageSize: 20 });
            expect(after.total).toBe(1);

            const diffs = await repository.listSnapshotDiffs(originalItem.id);
            expect(diffs).toHaveLength(1);
            const diff = diffs[0];
            expect(diff).toBeDefined();
            expect(diff?.addedLines).toContain('第二行内容已更新');
            expect(diff?.removedLines).toContain('第二行内容');
            expect(diff?.prevSha256).toBe(originalItem.contentSha256);
            expect(diff?.currSha256).toBe(after.items[0]?.contentSha256);

            const third = await service.collect({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
            expect(third.changed).toBe(0);
            expect(third.duplicates).toBe(1);
            expect(third.diffs).toBe(0);
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    });
});