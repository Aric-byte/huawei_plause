import type { PulseSource } from '../domain/types.js';

/**
 * 与 server/db/migrations/001_init.sql 中的种子数据保持一致。
 * 仅包含华为云官方公开页面与内置离线 Fixture 源，不含任何凭据。
 */
export function createDefaultSources(now: Date = new Date()): PulseSource[] {
    const createdAt = now.toISOString();
    return [
        {
            id: '1',
            code: 'HUAWEI_CLOUD_PRODUCT_NEWS',
            name: '华为云产品动态公告',
            sourceType: 'HTML',
            url: 'https://www.huaweicloud.com/notice/',
            defaultStacks: ['ECS', 'RDS'],
            enabled: true,
            lastFetchedAt: null,
            lastStatus: null,
            createdAt,
        },
        {
            id: '2',
            code: 'HUAWEI_DEVELOPER_BLOG_RSS',
            name: '华为云开发者博客/RSS',
            sourceType: 'RSS',
            url: 'https://developer.huaweicloud.com/',
            defaultStacks: ['CodeArts', 'ModelArts'],
            enabled: true,
            lastFetchedAt: null,
            lastStatus: null,
            createdAt,
        },
        {
            id: '3',
            code: 'LOCAL_FIXTURE_DEMO',
            name: '线下/测试内置 Fixture 源',
            sourceType: 'FIXTURE',
            url: 'fixture://huawei-cloud-demo',
            defaultStacks: ['RDS', 'ModelArts'],
            enabled: true,
            lastFetchedAt: null,
            lastStatus: null,
            createdAt,
        },
    ];
}