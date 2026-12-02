import nodemailer from 'nodemailer';

import { redactSecrets } from '../domain/redact.js';
import type { MailMessage, MailPort, MailSendResult } from '../domain/ports.js';

export interface MailerOptions {
    enabled: boolean;
    host: string | null;
    port: number;
    secure: boolean;
    user: string | null;
    pass: string | null;
    from: string | null;
    connectionTimeoutMs: number;
}

/**
 * DRY_RUN 模式：不发起任何网络请求，仅返回 DRY_RUN 状态供投递日志落盘与沙箱预览。
 */
export class DryRunMailer implements MailPort {
    readonly mode = 'DRY_RUN' as const;

    async send(_message: MailMessage): Promise<MailSendResult> {
        return { mode: 'DRY_RUN', status: 'DRY_RUN' };
    }
}

/**
 * Nodemailer SMTP 适配器。仅在 MAIL_ENABLED=true 且凭据齐全时启用。
 */
export class SmtpMailer implements MailPort {
    readonly mode = 'SMTP' as const;
    private readonly transporter;
    private readonly from: string;

    constructor(private readonly options: MailerOptions) {
        this.transporter = nodemailer.createTransport({
            host: options.host ?? 'localhost',
            port: options.port,
            secure: options.secure,
            auth: {
                user: options.user ?? '',
                pass: options.pass ?? '',
            },
            connectionTimeout: options.connectionTimeoutMs,
            greetingTimeout: options.connectionTimeoutMs,
            socketTimeout: options.connectionTimeoutMs,
        });
        this.from = options.from ?? options.user ?? '';
    }

    async send(message: MailMessage): Promise<MailSendResult> {
        try {
            await this.transporter.sendMail({
                from: this.from,
                to: message.to,
                subject: message.subject,
                html: message.html,
                text: message.text,
            });
            return { mode: 'SMTP', status: 'SENT' };
        } catch (error) {
            const messageText = error instanceof Error ? error.message : '未知 SMTP 错误';
            return {
                mode: 'SMTP',
                status: 'FAILED',
                errorMessage: redactSecrets(messageText).slice(0, 300),
            };
        }
    }
}

/**
 * 根据环境配置选择 SMTP 或 DRY_RUN。缺凭据时永不尝试真实发信。
 */
export function createMailer(options: MailerOptions): MailPort {
    if (
        !options.enabled ||
        options.host === null ||
        options.user === null ||
        options.pass === null
    ) {
        return new DryRunMailer();
    }
    return new SmtpMailer(options);
}