import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

const SQL = readFileSync(new URL('../db/migrations/001_init.sql', import.meta.url), 'utf8');

const REQUIRED_TABLES = [
    'pulse_source',
    'pulse_item',
    'pulse_snapshot_diff',
    'pulse_subscription',
    'pulse_delivery_log',
];

describe('001_init.sql 幂等迁移', () => {
    it('五张业务表全部使用 IF NOT EXISTS', () => {
        for (const table of REQUIRED_TABLES) {
            expect(SQL).toContain(`CREATE TABLE IF NOT EXISTS ${table}`);
        }
        expect(SQL).not.toMatch(/CREATE TABLE\s+(?!IF NOT EXISTS)/);
    });

    it('content_sha256 具备唯一索引保障内容级去重', () => {
        expect(SQL).toContain(
            'CREATE UNIQUE INDEX IF NOT EXISTS ux_pulse_item_content_sha256 ON pulse_item (content_sha256)',
        );
    });

    it('内置 3 个合规公开默认源且种子写入幂等', () => {
        expect(SQL).toContain("'HUAWEI_CLOUD_PRODUCT_NEWS'");
        expect(SQL).toContain("'HUAWEI_DEVELOPER_BLOG_RSS'");
        expect(SQL).toContain("'LOCAL_FIXTURE_DEMO'");
        expect(SQL).toContain('ON CONFLICT (code) DO NOTHING');
    });

    it('迁移文件不包含明文凭据赋值', () => {
        expect(SQL).not.toMatch(/MAAS_API_KEY\s*=\s*[^<\s]/i);
        expect(SQL).not.toMatch(/postgres(?:ql)?:\/\/[^:\s/]+:[^<@\s]/i);
        expect(SQL).not.toMatch(/MAIL_PASS\s*=\s*[^<\s]/i);
    });
});