import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildTestHarness } from './helpers.js';

const harness = buildTestHarness();
let collectedItemId = '';

beforeAll(async () => {
    const collectResponse = await request(harness.app)
        .post('/api/v1/items/collect')
        .send({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
    expect(collectResponse.status).toBe(200);
    expect(collectResponse.body.data.inserted).toBe(3);

    const pageResponse = await request(harness.app).get('/api/v1/items');
    const items = pageResponse.body.data.items as Array<{ id: string }>;
    collectedItemId = items[0]?.id ?? '';
    expect(collectedItemId).not.toBe('');
});

describe('HTTP API 路由校验', () => {
    it('GET /health 返回统一响应且不泄漏连接信息', async () => {
        const response = await request(harness.app).get('/health');

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.traceId).toMatch(/^[A-Za-z0-9-]{8,64}$/);
        expect(response.body.data.service).toBe('huaweipulse-agent');
        expect(response.body.data.database.driver).toBe('MEMORY');
        expect(JSON.stringify(response.body)).not.toContain('DATABASE_URL');
    });

    it('GET /api/v1/sources 返回 3 个内置合规默认源', async () => {
        const response = await request(harness.app).get('/api/v1/sources');

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.data.sources).toHaveLength(3);
        for (const source of response.body.data.sources) {
            expect(['RSS', 'HTML', 'FIXTURE']).toContain(source.sourceType);
        }
    });

    it('GET /api/v1/items 支持影响等级与技术栈筛选', async () => {
        const high = await request(harness.app).get('/api/v1/items?impactLevel=HIGH');
        expect(high.status).toBe(200);
        expect(high.body.data.total).toBeGreaterThanOrEqual(1);
        for (const item of high.body.data.items) {
            expect(item.impactLevel).toBe('HIGH');
        }

        const rds = await request(harness.app).get('/api/v1/items?techStack=RDS');
        expect(rds.status).toBe(200);
        expect(rds.body.data.total).toBeGreaterThanOrEqual(1);
        for (const item of rds.body.data.items) {
            expect(item.techStacks).toContain('RDS');
        }

        const keyword = await request(harness.app).get('/api/v1/items?keyword=安全公告');
        expect(keyword.status).toBe(200);
        expect(keyword.body.data.total).toBeGreaterThanOrEqual(1);
    });

    it('GET /api/v1/items/:id 返回详情与 snapshotDiffs', async () => {
        const response = await request(harness.app).get(`/api/v1/items/${collectedItemId}`);

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.data.item.id).toBe(collectedItemId);
        expect(Array.isArray(response.body.data.snapshotDiffs)).toBe(true);
        expect(response.body.data.snapshotDiffs).toHaveLength(0);
    });

    it('GET /api/v1/items/:id 对不存在记录返回 404', async () => {
        const response = await request(harness.app).get('/api/v1/items/999999');

        expect(response.status).toBe(404);
        expect(response.body.code).toBe('NOT_FOUND');
    });

    it('GET /api/v1/items 对非法分页参数返回 400', async () => {
        const response = await request(harness.app).get('/api/v1/items?page=abc');

        expect(response.status).toBe(400);
        expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('GET /api/v1/items 对非法影响等级返回 400', async () => {
        const response = await request(harness.app).get('/api/v1/items?impactLevel=URGENT');

        expect(response.status).toBe(400);
        expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('POST /api/v1/items/collect 对非法 sourceCode 返回 400', async () => {
        const response = await request(harness.app)
            .post('/api/v1/items/collect')
            .send({ sourceCode: 'bad code!' });

        expect(response.status).toBe(400);
        expect(response.body.code).toBe('VALIDATION_FAILED');
    });

    it('POST /api/v1/items/collect 对未知 sourceCode 返回 404', async () => {
        const response = await request(harness.app)
            .post('/api/v1/items/collect')
            .send({ sourceCode: 'NOT_EXISTS_SOURCE' });

        expect(response.status).toBe(404);
        expect(response.body.code).toBe('SOURCE_NOT_FOUND');
    });

    it('再次采集 Fixture 返回去重计数而非重复入库', async () => {
        const response = await request(harness.app)
            .post('/api/v1/items/collect')
            .send({ sourceCode: 'LOCAL_FIXTURE_DEMO' });

        expect(response.status).toBe(200);
        expect(response.body.data.inserted).toBe(0);
        expect(response.body.data.duplicates).toBe(3);

        const page = await request(harness.app).get('/api/v1/items');
        expect(page.body.data.total).toBe(3);
    });

    it('未知 API 路径返回统一 404 包装', async () => {
        const response = await request(harness.app).get('/api/v1/not-exists');

        expect(response.status).toBe(404);
        expect(response.body.code).toBe('NOT_FOUND');
        expect(response.body.traceId).toBeTruthy();
    });
});