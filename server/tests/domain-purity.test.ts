import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const DOMAIN_DIR = fileURLToPath(new URL('../src/domain', import.meta.url));

const FORBIDDEN_ROOTS = new Set([
    'express',
    'pg',
    'ioredis',
    'nodemailer',
    'node-cron',
    'fs',
    'http',
    'https',
    'net',
    'tls',
    'dns',
    'child_process',
    'undici',
    'axios',
]);

const IMPORT_PATTERN =
    /(?:import|export)\s+(?:type\s+)?[^'"]*?from\s+['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;

function collectImports(source: string): string[] {
    const specifiers: string[] = [];
    for (const match of source.matchAll(IMPORT_PATTERN)) {
        const specifier = match[1] ?? match[2];
        if (specifier) {
            specifiers.push(specifier);
        }
    }
    return specifiers;
}

function domainFiles(): string[] {
    return readdirSync(DOMAIN_DIR)
        .filter((file) => file.endsWith('.ts'))
        .sort((a, b) => a.localeCompare(b));
}

describe('domain/ 纯洁性静态检查', () => {
    it('domain 文件不得依赖任何外部 I/O 库', () => {
        const violations: string[] = [];

        for (const file of domainFiles()) {
            const source = readFileSync(path.join(DOMAIN_DIR, file), 'utf8');
            for (const specifier of collectImports(source)) {
                const normalized = specifier.replace(/^node:/, '');
                const root = normalized.split('/')[0] ?? normalized;
                if (FORBIDDEN_ROOTS.has(root)) {
                    violations.push(`${file} -> ${specifier}`);
                }
            }
        }

        expect(violations).toEqual([]);
    });

    it('domain 仅允许相对导入与 node:crypto 纯计算模块', () => {
        const violations: string[] = [];

        for (const file of domainFiles()) {
            const source = readFileSync(path.join(DOMAIN_DIR, file), 'utf8');
            for (const specifier of collectImports(source)) {
                const allowed = specifier.startsWith('.') || specifier === 'node:crypto';
                if (!allowed) {
                    violations.push(`${file} -> ${specifier}`);
                }
            }
        }

        expect(violations).toEqual([]);
    });
});