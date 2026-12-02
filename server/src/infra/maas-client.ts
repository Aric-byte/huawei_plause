import { analyzeContent, TECH_STACKS } from '../domain/analysis.js';
import { buildLocalAnswer } from '../domain/ask.js';
import { redactSecrets } from '../domain/redact.js';
import { sanitizeExternalText } from '../domain/sanitize.js';
import { toExcerpt } from '../domain/text.js';
import type {
    AskAnswer,
    AskCitation,
    ImpactLevel,
    PulseAnalysis,
    PulseItem,
} from '../domain/types.js';
import { IMPACT_LEVELS } from '../domain/types.js';
import { isSafeHttpUrl } from '../domain/url.js';
import type {
    AskRequest,
    IntelligenceAnalyzeInput,
    IntelligencePort,
} from '../domain/ports.js';
import { LocalIntelligence } from './local-intelligence.js';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function extractJsonObject(text: string): unknown {
    const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = fenced?.[1] ?? text;
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start < 0 || end <= start) {
        return null;
    }
    try {
        return JSON.parse(candidate.slice(start, end + 1));
    } catch {
        return null;
    }
}

function extractMessageContent(payload: unknown): string | null {
    if (!isRecord(payload) || !Array.isArray(payload.choices) || payload.choices.length === 0) {
        return null;
    }
    const first = payload.choices[0];
    if (!isRecord(first) || !isRecord(first.message)) {
        return null;
    }
    const content = first.message.content;
    if (typeof content === 'string' && content.trim().length > 0) {
        return content.trim();
    }
    if (Array.isArray(content)) {
        const parts = content
            .filter(isRecord)
            .map((part) => (typeof part.text === 'string' ? part.text : null))
            .filter((text): text is string => text !== null && text.trim().length > 0);
        return parts.length > 0 ? parts.join('\n') : null;
    }
    return null;
}

function toImpactLevel(value: unknown): ImpactLevel | null {
    if (typeof value !== 'string') {
        return null;
    }
    const upper = value.trim().toUpperCase();
    return IMPACT_LEVELS.includes(upper as ImpactLevel) ? (upper as ImpactLevel) : null;
}

const ANALYSIS_SYSTEM_PROMPT = [
    '你是华为云生态动态分析助手。',
    '只输出一个合法 JSON 对象，不要输出 Markdown、解释或代码围栏。',
    'JSON 结构：{"impactLevel":"HIGH|MEDIUM|INFO","techStacks":["RDS|DCS|ECS|ModelArts|openGauss|CodeArts|ICT_CONTEST"],"aiSummary":"不超过 200 字的中文摘要","actionAdvice":["建议1","建议2"]}。',
    'HIGH 代表下线、停售、废弃、不兼容、安全漏洞等破坏性变更；',
    'MEDIUM 代表新特性、规格优化、能力增强；INFO 代表常规资讯。',
    'actionAdvice 必须给出 2~3 条面向开发者的可执行建议。',
    '只能依据用户提供的动态内容分析，不得编造事实。',
].join('\n');

const ASK_SYSTEM_PROMPT = [
    '你是华为云生态问答助手。',
    '只输出一个合法 JSON 对象，不要输出 Markdown、解释或代码围栏。',
    'JSON 结构：{"answer":"基于给定动态的中文回答","citationIds":["引用的动态 id"]}。',
    '只能引用用户提供的动态 id，不得编造 id、链接或事实。',
    '若没有相关动态，answer 明确说明没有匹配到已采集动态，citationIds 返回空数组。',
].join('\n');

export interface MaasOptions {
    endpointUrl: string;
    apiKey: string;
    model: string;
    timeoutMs: number;
}

export interface IntelligenceFactoryOptions {
    providerType: 'MAAS' | 'NONE';
    endpointUrl: string;
    apiKey: string | null;
    model: string;
    timeoutMs: number;
}

/**
 * 华为云 MaaS OpenAI 兼容客户端（未在 P-02 调用真实付费接口）。
 * 任一请求失败、超时或响应格式非法时平滑降级为 LocalIntelligence，并标记 LOCAL_RULE。
 */
export class MaasIntelligence implements IntelligencePort {
    readonly mode = 'MAAS' as const;
    private warned = false;

    constructor(
        private readonly options: MaasOptions,
        private readonly fallback: IntelligencePort,
        private readonly fetchImpl: typeof fetch = fetch,
    ) { }

    private warnOnce(error: unknown): void {
        if (this.warned) {
            return;
        }
        this.warned = true;
        const message = error instanceof Error ? error.message : '未知 MaaS 错误';
        console.warn(`[maas] 调用失败，已降级 LOCAL_RULE：${redactSecrets(message)}`);
    }

    private async chat(messages: Array<{ role: 'system' | 'user'; content: string }>): Promise<string> {
        const response = await this.fetchImpl(this.options.endpointUrl, {
            method: 'POST',
            headers: {
                'content-type': 'application/json',
                authorization: `Bearer ${this.options.apiKey}`,
            },
            body: JSON.stringify({
                model: this.options.model,
                temperature: 0.1,
                messages,
            }),
            signal: AbortSignal.timeout(this.options.timeoutMs),
        });

        if (!response.ok) {
            throw new Error(`MaaS HTTP ${response.status}`);
        }

        const raw = await response.text();
        if (raw.length > 2_000_000) {
            throw new Error('MaaS 响应超出大小上限');
        }

        let payload: unknown;
        try {
            payload = JSON.parse(raw);
        } catch {
            throw new Error('MaaS 响应不是合法 JSON');
        }

        const content = extractMessageContent(payload);
        if (content === null) {
            throw new Error('MaaS 响应缺少 message.content');
        }
        return content;
    }

    private parseAnalysis(raw: string, input: IntelligenceAnalyzeInput): PulseAnalysis | null {
        const value = extractJsonObject(raw);
        if (!isRecord(value)) {
            return null;
        }

        const impactLevel = toImpactLevel(value.impactLevel);
        if (impactLevel === null) {
            return null;
        }

        const local = analyzeContent(input);
        const stackCandidates = Array.isArray(value.techStacks)
            ? value.techStacks.filter((stack): stack is string => typeof stack === 'string')
            : [];
        const techStacks = stackCandidates
            .map((stack) => stack.trim())
            .filter((stack) => TECH_STACKS.includes(stack));

        const summarySource = typeof value.aiSummary === 'string' ? value.aiSummary : '';
        const aiSummary = sanitizeExternalText(summarySource).slice(0, 500);
        if (aiSummary.length === 0) {
            return null;
        }

        const adviceCandidates = Array.isArray(value.actionAdvice)
            ? value.actionAdvice.filter(
                (advice): advice is string => typeof advice === 'string',
            )
            : [];
        const actionAdvice = [...adviceCandidates, ...local.actionAdvice]
            .map((advice) => sanitizeExternalText(advice).slice(0, 240))
            .filter((advice) => advice.length > 0)
            .filter((advice, index, all) => all.indexOf(advice) === index)
            .slice(0, 3);

        return {
            impactLevel,
            techStacks: techStacks.length > 0 ? [...new Set(techStacks)] : local.techStacks,
            aiSummary,
            actionAdvice,
            generationMode: 'MAAS',
        };
    }

    private parseAnswer(raw: string, items: readonly PulseItem[]): AskAnswer | null {
        const value = extractJsonObject(raw);
        if (!isRecord(value)) {
            return null;
        }

        const answer = sanitizeExternalText(
            typeof value.answer === 'string' ? value.answer : '',
        ).slice(0, 2000);
        if (answer.length === 0 || !Array.isArray(value.citationIds)) {
            return null;
        }

        const requestedIds = new Set(
            value.citationIds.filter((id): id is string => typeof id === 'string'),
        );
        const citations: AskCitation[] = [];
        for (const item of items) {
            if (!requestedIds.has(item.id) || !isSafeHttpUrl(item.url)) {
                continue;
            }
            citations.push({
                id: item.id,
                title: sanitizeExternalText(item.title),
                url: item.url,
                impactLevel: item.impactLevel,
                techStacks: [...item.techStacks],
            });
        }

        if (citations.length === 0) {
            return null;
        }

        return { answer, citations, generationMode: 'MAAS' };
    }

    async analyze(input: IntelligenceAnalyzeInput): Promise<PulseAnalysis> {
        const local = analyzeContent(input);
        try {
            const requestBody = JSON.stringify({
                title: sanitizeExternalText(input.title).slice(0, 300),
                content: toExcerpt(sanitizeExternalText(input.content), 4000),
                defaultStacks: input.defaultStacks ?? [],
            });
            const raw = await this.chat([
                { role: 'system', content: ANALYSIS_SYSTEM_PROMPT },
                { role: 'user', content: requestBody },
            ]);
            const parsed = this.parseAnalysis(raw, input);
            if (parsed === null) {
                this.warnOnce(new Error('MaaS 分析响应格式非法'));
            }
            return parsed ?? local;
        } catch (error) {
            this.warnOnce(error);
            return local;
        }
    }

    async answer(request: AskRequest): Promise<AskAnswer> {
        const local = buildLocalAnswer(request.question, request.items);
        const usableItems = request.items.filter((item) => isSafeHttpUrl(item.url)).slice(0, 8);
        if (usableItems.length === 0) {
            return local;
        }

        try {
            const digest = usableItems.map((item) => ({
                id: item.id,
                title: sanitizeExternalText(item.title).slice(0, 200),
                impactLevel: item.impactLevel,
                techStacks: item.techStacks,
                summary: sanitizeExternalText(item.aiSummary).slice(0, 300),
            }));
            const raw = await this.chat([
                { role: 'system', content: ASK_SYSTEM_PROMPT },
                {
                    role: 'user',
                    content: JSON.stringify({
                        question: sanitizeExternalText(request.question).slice(0, 500),
                        items: digest,
                    }),
                },
            ]);
            const parsed = this.parseAnswer(raw, usableItems);
            if (parsed === null) {
                this.warnOnce(new Error('MaaS 问答响应格式非法'));
            }
            return parsed ?? local;
        } catch (error) {
            this.warnOnce(error);
            return local;
        }
    }
}

export interface IntelligenceFactoryDependencies {
    fetchImpl?: typeof fetch;
    fallback?: IntelligencePort;
}

export function createIntelligence(
    options: IntelligenceFactoryOptions,
    deps: IntelligenceFactoryDependencies = {},
): IntelligencePort {
    const fallback = deps.fallback ?? new LocalIntelligence();
    if (options.providerType !== 'MAAS' || !options.apiKey) {
        return fallback;
    }
    return new MaasIntelligence(
        {
            endpointUrl: options.endpointUrl,
            apiKey: options.apiKey,
            model: options.model,
            timeoutMs: options.timeoutMs,
        },
        fallback,
        deps.fetchImpl ?? fetch,
    );
}