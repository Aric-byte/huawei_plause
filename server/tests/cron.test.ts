import { describe, expect, it } from 'vitest';

import { createCronScheduler } from '../src/infra/cron-scheduler.js';

describe('node-cron 调度护栏', () => {
    it('CRON_ENABLED=false 时不启用任何调度器', () => {
        let called = 0;
        const scheduler = createCronScheduler({
            enabled: false,
            expression: '0 */6 * * *',
            onTick: async () => {
                called += 1;
            },
        });

        scheduler.start();
        expect(scheduler.isActive()).toBe(false);
        expect(called).toBe(0);
        scheduler.stop();
    });
});