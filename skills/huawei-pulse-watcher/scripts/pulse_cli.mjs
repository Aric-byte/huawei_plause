#!/usr/bin/env node

const args = process.argv.slice(2);

function parseArgs(tokens) {
    const positionals = [];
    const flags = {};
    for (let index = 0; index < tokens.length; index += 1) {
        const token = tokens[index];
        if (token.startsWith('--')) {
            const name = token.slice(2);
            const next = tokens[index + 1];
            if (next !== undefined && !next.startsWith('--')) {
                flags[name] = next;
                index += 1;
            } else {
                flags[name] = true;
            }
        } else {
            positionals.push(token);
        }
    }
    return { positionals, flags };
}

const parsed = parseArgs(args);
const command = parsed.positionals[0] ?? 'help';
const flags = parsed.flags;
const baseUrl = String(
    flags['base-url'] ?? process.env.HUAWEIPULSE_BASE_URL ?? 'http://127.0.0.1:3000',
).replace(/\/+$/, '');

function usage() {
    process.stdout.write(
        [
            'HuaweiPulse Watcher CLI (zero third-party dependencies)',
            '',
            'Usage:',
            '  node pulse_cli.mjs health [--base-url URL]',
            '  node pulse_cli.mjs collect [--source SOURCE_CODE] [--base-url URL]',
            '  node pulse_cli.mjs list [--impact HIGH|MEDIUM|INFO] [--stack STACK] [--keyword TEXT]',
            '                            [--page N] [--page-size N] [--base-url URL]',
            '  node pulse_cli.mjs ask --question "..." [--base-url URL]',
            '  node pulse_cli.mjs dispatch [--test SUBSCRIPTION_ID] [--base-url URL]',
            '',
            'Environment:',
            '  HUAWEIPULSE_BASE_URL  Default API base URL (default: http://127.0.0.1:3000)',
            '',
        ].join('\n'),
    );
}

async function call(method, path, body) {
    const headers = { accept: 'application/json' };
    const init = { method, headers };
    if (body !== undefined) {
        headers['content-type'] = 'application/json; charset=utf-8';
        init.body = JSON.stringify(body);
    }

    let response;
    try {
        response = await fetch(`${baseUrl}${path}`, init);
    } catch {
        throw new Error(`无法连接 HuaweiPulse API：${baseUrl}`);
    }

    let payload;
    try {
        payload = await response.json();
    } catch {
        throw new Error(`API 返回非 JSON 响应（HTTP ${response.status}）`);
    }

    if (!response.ok || payload.code !== 0) {
        throw new Error(payload.message ?? `请求失败（HTTP ${response.status}）`);
    }
    process.stdout.write(`${JSON.stringify(payload.data, null, 2)}\n`);
}

function requiredText(name) {
    const value = flags[name];
    if (typeof value !== 'string' || value.trim().length === 0) {
        throw new Error(`缺少参数 --${name}`);
    }
    return value.trim();
}

async function run() {
    if (command === 'help' || flags.help === true) {
        usage();
        return;
    }

    if (command === 'health') {
        await call('GET', '/health');
        return;
    }

    if (command === 'collect') {
        const source = typeof flags.source === 'string' ? flags.source : undefined;
        await call('POST', '/api/v1/items/collect', source ? { sourceCode: source } : {});
        return;
    }

    if (command === 'list') {
        const params = new URLSearchParams();
        if (typeof flags.impact === 'string') params.set('impactLevel', flags.impact);
        if (typeof flags.stack === 'string') params.set('techStack', flags.stack);
        if (typeof flags.keyword === 'string') params.set('keyword', flags.keyword);
        if (typeof flags.page === 'string') params.set('page', flags.page);
        if (typeof flags['page-size'] === 'string') params.set('pageSize', flags['page-size']);
        const query = params.toString();
        await call('GET', `/api/v1/items${query.length > 0 ? `?${query}` : ''}`);
        return;
    }

    if (command === 'ask') {
        const question =
            typeof flags.question === 'string'
                ? flags.question.trim()
                : parsed.positionals.slice(1).join(' ').trim();
        if (question.length < 2) {
            throw new Error('缺少问题内容：使用 --question "..."');
        }
        await call('POST', '/api/v1/ask', { question });
        return;
    }

    if (command === 'dispatch') {
        if (flags.test !== undefined) {
            const subscriptionId = String(flags.test);
            if (!/^\d+$/.test(subscriptionId)) {
                throw new Error('--test 需要合法的数字订阅 ID');
            }
            await call('POST', '/api/v1/deliveries/test', { subscriptionId });
            return;
        }
        await call('POST', '/api/v1/deliveries/dispatch', {});
        return;
    }

    throw new Error(`未知命令：${command}。使用 --help 查看用法。`);
}

run().catch((error) => {
    const message = error instanceof Error ? error.message : '未知错误';
    process.stderr.write(`[pulse-cli] ${message}\n`);
    process.exitCode = 1;
});