import request from 'supertest';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildTestHarness } from './helpers.js';

const harness = buildTestHarness();
let subscriptionId = '';
let deliveryId = '';

beforeAll(async () => {
    const collect = await request(harness.app)
        .post('/api/v1/items/collect')
        .send({ sourceCode: 'LOCAL_FIXTURE_DEMO' });
    expect(collect.status).toBe(200);
    expect(collect.body.data.inserted).toBe(3);
});

describe('P-03 订阅与投递 API', () => {
    it('GET /api/v1/subscriptions 初始为空', async () => {
        const response = await request(harness.app).get('/api/v1/subscriptions');
        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.data.subscriptions).toEqual([]);
    });

    it('POST /api/v1/subscriptions 校验邮箱与字段', async () => {
        const invalidEmail = await request(harness.app)
            .post('/api/v1/subscriptions')
            .send({ email: 'not-an-email' });
        expect(invalidEmail.status).toBe(400);
        expect(invalidEmail.body.code).toBe('VALIDATION_FAILED');

        const invalidStack = await request(harness.app)
            .post('/api/v1/subscriptions')
            .send({ email: 'stack@example.com', techStacks: ['UNKNOWN'] });
        expect(invalidStack.status).toBe(400);
        expect(invalidStack.body.code).toBe('VALIDATION_FAILED');
    });

    it('POST /api/v1/subscriptions 创建订阅并规范化邮箱', async () => {
        const response = await request(harness.app)
            .post('/api/v1/subscriptions')
            .send({
                subscriberName: '测试订阅者',
                email: 'Dev@Example.com',
                techStacks: ['rds'],
                minImpactLevel: 'HIGH',
                digestFrequency: 'DAILY',
                active: true,
            });

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.data.email).toBe('dev@example.com');
        expect(response.body.data.techStacks).toEqual(['RDS']);
        expect(response.body.data.minImpactLevel).toBe('HIGH');
        subscriptionId = response.body.data.id;

        const duplicate = await request(harness.app)
            .post('/api/v1/subscriptions')
            .send({ email: 'DEV@example.com' });
        expect(duplicate.status).toBe(409);
        expect(duplicate.body.code).toBe('CONFLICT');
    });

    it('PATCH /api/v1/subscriptions/:id 更新画像与启停状态', async () => {
        const response = await request(harness.app)
            .patch(`/api/v1/subscriptions/${subscriptionId}`)
            .send({
                subscriberName: '更新后的订阅者',
                techStacks: ['ModelArts', 'RDS'],
                minImpactLevel: 'MEDIUM',
                digestFrequency: 'IMMEDIATE',
                active: true,
            });

        expect(response.status).toBe(200);
        expect(response.body.data.subscriberName).toBe('更新后的订阅者');
        expect(response.body.data.techStacks).toEqual(['RDS', 'ModelArts']);
        expect(response.body.data.digestFrequency).toBe('IMMEDIATE');

        const invalid = await request(harness.app)
            .patch(`/api/v1/subscriptions/${subscriptionId}`)
            .send({ email: 'bad-email' });
        expect(invalid.status).toBe(400);
        expect(invalid.body.code).toBe('VALIDATION_FAILED');

        const missing = await request(harness.app)
            .patch('/api/v1/subscriptions/999999')
            .send({ active: false });
        expect(missing.status).toBe(404);
        expect(missing.body.code).toBe('NOT_FOUND');
    });

    it('POST /api/v1/deliveries/dispatch 精准投递并写入 DRY_RUN 日志', async () => {
        const response = await request(harness.app).post('/api/v1/deliveries/dispatch');

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.data.delivered).toBe(1);
        expect(response.body.data.dryRun).toBe(1);
        expect(response.body.data.results[0].status).toBe('DRY_RUN');

        const list = await request(harness.app).get('/api/v1/deliveries');
        expect(list.status).toBe(200);
        expect(list.body.data.total).toBe(1);
        const summary = list.body.data.items[0];
        expect(summary.hasHtmlPreview).toBe(true);
        expect(summary.htmlPreview).toBeUndefined();
        deliveryId = summary.id;

        const preview = await request(harness.app).get(
            `/api/v1/deliveries/${deliveryId}`,
        );
        expect(preview.status).toBe(200);
        expect(preview.body.data.htmlPreview).toContain('<!doctype html>');
        expect(preview.body.data.htmlPreview).toContain('DRY_RUN');
        expect(preview.body.data.htmlPreview).not.toContain('MAIL_PASS');
    });

    it('重复 dispatch 幂等，不重复发送相同动态', async () => {
        const response = await request(harness.app).post('/api/v1/deliveries/dispatch');
        expect(response.status).toBe(200);
        expect(response.body.data.delivered).toBe(0);
        expect(response.body.data.skipped).toBe(1);
        expect((await request(harness.app).get('/api/v1/deliveries')).body.data.total).toBe(1);
    });

    it('POST /api/v1/deliveries/test 生成测试简报并落盘', async () => {
        const response = await request(harness.app)
            .post('/api/v1/deliveries/test')
            .send({ subscriptionId });

        expect(response.status).toBe(200);
        expect(response.body.code).toBe(0);
        expect(response.body.data.status).toBe('DRY_RUN');
        expect(response.body.data.subject).toContain('[测试]');
        expect(response.body.data.htmlPreview).toContain('测试简报');

        const list = await request(harness.app).get('/api/v1/deliveries');
        expect(list.body.data.total).toBe(2);
    });

    it('GET/POST 参数校验', async () => {
        const invalidPage = await request(harness.app).get('/api/v1/deliveries?page=abc');
        expect(invalidPage.status).toBe(400);
        expect(invalidPage.body.code).toBe('VALIDATION_FAILED');

        const invalidTest = await request(harness.app)
            .post('/api/v1/deliveries/test')
            .send({ subscriptionId: 'abc' });
        expect(invalidTest.status).toBe(400);
        expect(invalidTest.body.code).toBe('VALIDATION_FAILED');

        const invalidPatch = await request(harness.app)
            .patch(`/api/v1/subscriptions/${subscriptionId}`)
            .send({ techStacks: ['UNKNOWN'], minImpactLevel: 'HIGH' });
        expect(invalidPatch.status).toBe(400);
        expect(invalidPatch.body.code).toBe('VALIDATION_FAILED');
    });

    it('已停用订阅不再参与 dispatch', async () => {
        await request(harness.app)
            .patch(`/api/v1/subscriptions/${subscriptionId}`)
            .send({ active: false });
        const response = await request(harness.app).post('/api/v1/deliveries/dispatch');
        expect(response.body.data.subscriptionsProcessed).toBe(0);
    });
});