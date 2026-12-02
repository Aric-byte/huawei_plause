import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

import type { Pool } from 'pg';

import { migrationsDirectory } from './paths.js';

export interface MigrationResult {
    applied: string[];
    skipped: string[];
    directory: string;
}

/**
 * 轻量幂等 SQL 迁移 Runner：
 * - 自动创建 schema_migrations 记录已执行文件；
 * - 按文件名顺序执行未执行迁移；
 * - 每个迁移在独立事务中执行，失败自动回滚。
 */
export async function runMigrations(
    pool: Pool,
    logger: (message: string) => void = () => undefined,
): Promise<MigrationResult> {
    const directory = migrationsDirectory();
    const files = existsSync(directory)
        ? readdirSync(directory)
            .filter((file) => file.endsWith('.sql'))
            .sort((a, b) => a.localeCompare(b))
        : [];

    const client = await pool.connect();
    try {
        await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        filename TEXT PRIMARY KEY,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);

        const existing = await client.query<{ filename: string }>('SELECT filename FROM schema_migrations');
        const appliedSet = new Set(existing.rows.map((row) => row.filename));
        const applied: string[] = [];
        const skipped: string[] = [];

        for (const file of files) {
            if (appliedSet.has(file)) {
                skipped.push(file);
                continue;
            }

            const sql = readFileSync(path.join(directory, file), 'utf8');
            await client.query('BEGIN');
            try {
                await client.query(sql);
                await client.query(
                    'INSERT INTO schema_migrations (filename) VALUES ($1) ON CONFLICT (filename) DO NOTHING',
                    [file],
                );
                await client.query('COMMIT');
                applied.push(file);
                logger(`[migration] applied ${file}`);
            } catch (error) {
                await client.query('ROLLBACK');
                throw error;
            }
        }

        return { applied, skipped, directory };
    } finally {
        client.release();
    }
}