import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const FORBIDDEN_DOMAIN_IMPORTS = [
    'express',
    'pg',
    'ioredis',
    'nodemailer',
    'node-cron',
    'fs',
    'node:fs',
    'fs/promises',
    'node:fs/promises',
    'http',
    'node:http',
    'https',
    'node:https',
    'net',
    'node:net',
    'child_process',
    'node:child_process',
    'undici',
];

export default tseslint.config(
    {
        ignores: ['dist/**', 'dist-test/**', 'coverage/**', 'node_modules/**'],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            globals: {
                ...globals.node,
            },
        },
        rules: {
            '@typescript-eslint/no-unused-vars': [
                'error',
                { argsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
            ],
            '@typescript-eslint/no-explicit-any': 'error',
            eqeqeq: ['error', 'always'],
            'no-console': 'off',
        },
    },
    {
        files: ['src/domain/**/*.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    paths: FORBIDDEN_DOMAIN_IMPORTS.map((name) => ({
                        name,
                        message: 'domain/ 为纯函数层，禁止依赖任何外部 I/O 库。',
                    })),
                    patterns: [
                        {
                            group: ['express/*', 'pg/*', 'ioredis/*', 'nodemailer/*', 'node-cron/*'],
                            message: 'domain/ 为纯函数层，禁止依赖任何外部 I/O 库。',
                        },
                    ],
                },
            ],
        },
    },
);