import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const required = ['index.html', path.join('src', 'main.ts')];
const missing = required.filter((file) => !existsSync(path.join(webRoot, file)));

if (missing.length > 0) {
    console.error(`[web] 占位工程缺少文件：${missing.join(', ')}`);
    process.exit(1);
}

const html = readFileSync(path.join(webRoot, 'index.html'), 'utf8');
if (!html.includes('<div id="app"></div>')) {
    console.error('[web] index.html 缺少 #app 挂载点');
    process.exit(1);
}

console.log('[web] 占位工程基础校验通过（P-04 接入 React 18 + Vite 5 构建与 ESLint）');