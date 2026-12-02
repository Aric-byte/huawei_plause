import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * 向上回溯定位 server/ 根目录，兼容 src 直接运行、dist 构建产物运行与 Vitest。
 */
export function locateServerRoot(): string {
    let current = path.dirname(fileURLToPath(import.meta.url));
    for (let depth = 0; depth < 8; depth += 1) {
        const hasPackage = existsSync(path.join(current, 'package.json'));
        const hasDb = existsSync(path.join(current, 'db', 'migrations'));
        const hasFixtures = existsSync(path.join(current, 'fixtures'));
        if (hasPackage && (hasDb || hasFixtures)) {
            return current;
        }
        const parent = path.dirname(current);
        if (parent === current) {
            break;
        }
        current = parent;
    }
    return process.cwd();
}

export function migrationsDirectory(): string {
    return path.join(locateServerRoot(), 'db', 'migrations');
}

export function fixturesDirectory(): string {
    return path.join(locateServerRoot(), 'fixtures');
}