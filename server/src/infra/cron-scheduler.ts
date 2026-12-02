import cron from 'node-cron';

import { redactSecrets } from '../domain/redact.js';

export interface CronSchedulerOptions {
    enabled: boolean;
    expression: string;
    onTick: () => Promise<void>;
    logger?: (message: string) => void;
}

export interface CronScheduler {
    start(): void;
    stop(): void;
    isActive(): boolean;
}

class NoopCronScheduler implements CronScheduler {
    start(): void {
        return;
    }

    stop(): void {
        return;
    }

    isActive(): boolean {
        return false;
    }
}

class NodeCronScheduler implements CronScheduler {
    private task: cron.ScheduledTask | null = null;
    private busy = false;
    private active = false;

    constructor(private readonly options: CronSchedulerOptions) { }

    start(): void {
        if (this.active) {
            return;
        }
        if (!cron.validate(this.options.expression)) {
            this.log(`[cron] 非法 CRON_SCHEDULE，已跳过：${this.options.expression}`);
            return;
        }
        this.task = cron.schedule(this.options.expression, () => {
            void this.tick();
        });
        this.active = true;
        this.log(`[cron] 已启用自动采集与推送：${this.options.expression}`);
    }

    private async tick(): Promise<void> {
        if (this.busy) {
            this.log('[cron] 上一轮任务尚未结束，跳过本次触发。');
            return;
        }
        this.busy = true;
        try {
            await this.options.onTick();
        } catch (error) {
            const message = error instanceof Error ? error.message : '未知定时任务错误';
            this.log(`[cron] 任务执行失败：${redactSecrets(message)}`);
        } finally {
            this.busy = false;
        }
    }

    stop(): void {
        this.task?.stop();
        this.task = null;
        this.active = false;
    }

    isActive(): boolean {
        return this.active;
    }

    private log(message: string): void {
        this.options.logger?.(message);
    }
}

/**
 * CRON_ENABLED=true 时才创建真实调度器；默认 false 返回空实现，测试期间不会意外触发。
 */
export function createCronScheduler(options: CronSchedulerOptions): CronScheduler {
    if (!options.enabled) {
        return new NoopCronScheduler();
    }
    return new NodeCronScheduler(options);
}