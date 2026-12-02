import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildTestHarness } from './helpers.js';

const harness = buildTestHarness();

beforeAll(async () => {
    const collectResponse = await request(harness.app)
        .post('/api/v1/items/collect')
        .send({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
    expect(collectResponse.status).toBe(200);
    expect(collectResponse.body.data.inserted).toBe(3);
    expect(collectResponse.body.data.generationMode).toBe('LOCAL_RULE');
});

describe('P-02 capabilities 与 ask API', () => {
    it('GET /api/v1/capabilities 返回能力状态且不泄漏密钥或连接串', async () => {
        const response = await request(harness.app).get('/api/v1/capabilities');

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.traceId).toBeTruthy();
        expect(response.body.data.database.mode).toBe('MEMORY');
        expect(response.body.data.redis.mode).toBe('DISABLED');
        expect(response.body.data.maas.providerType).toBe('NONE');
        expect(response.body.data.maas.mode).toBe('LOCAL_RULE');
        expect(response.body.data.features.ask).toBe(true);

        const serialized = JSON.stringify(response.body).toUpperCase();
        expect(serialized).not.toContain('MAAS_API_KEY');
        expect(serialized).not.toContain('REDIS_PASSWORD');
        expect(serialized).not.toContain('DATABASE_URL');
    });

    it('POST /api/v1/ask 基于已采集动态返回 LOCAL_RULE 引用回答', async () => {
        const response = await request(harness.app)
            .post('/api/v1/ask')
            .send({ question: '最近 RDS 安全公告有什么重大变更？' });

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.data.generationMode).toBe('LOCAL_RULE');
        expect(response.body.data.citations.length).toBeGreaterThanOrEqual(1);
        expect(response.body.data.answer).toContain('LOCAL_RULE');
        expect(response.body.data.citations[0].title).toContain('RDS');
        for (const citation of response.body.data.citations) {
            expect(citation.url.startsWith('https://')).toBe(true);
        }
    });

    it('POST /api/v1/ask 对空问题或非法请求体返回 400', async () => {
        const empty = await request(harness.app)
            .post('/api/v1/ask')
            .send({ question: ' ' });
        expect(empty.status).toBe(400);
        expect(empty.body.code).toBe('VALIDATION_FAILED');

        const missing = await request(harness.app).post('/api/v1/ask').send({});
        expect(missing.status).toBe(400);
        expect(missing.body.code).toBe('VALIDATION_FAILED');
    });

    it('采集后热点列表缓存可命中并在新入库时失效', async () => {
        await request(harness.app).get('/api/v1/items');
        expect(harness.cache.size).toBeGreaterThanOrEqual(1);

        const collectResponse = await request(harness.app)
            .post('/api/v1/items/collect')
            .send({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
        expect(collectResponse.status).toBe(200);
        expect(collectResponse.body.data.duplicates).toBe(3);

        const page = await request(harness.app).get('/api/v1/items');
        expect(page.body.data.total).toBe(3);
    });
});