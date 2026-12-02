import { sanitizeExternalText } from './sanitize.js';
import { toExcerpt } from './text.js';
import type { ImpactLevel, PulseAnalysis } from './types.js';

const STACK_ORDER = [
    'RDS',
    'DCS',
    'ECS',
    'ModelArts',
    'openGauss',
    'CodeArts',
    'ICT_CONTEST',
] as const;

type TechStack = (typeof STACK_ORDER)[number];

export const TECH_STACKS: readonly string[] = STACK_ORDER;

const STACK_KEYWORDS: Record<TechStack, string[]> = {
    RDS: ['rds', '云数据库', 'mysql', 'postgresql', 'postgres', '数据库'],
    DCS: ['dcs', 'redis', '分布式缓存'],
    ECS: ['ecs', '弹性云服务器', '云服务器', '虚拟机'],
    ModelArts: ['modelarts', 'maas', '模型训练', '模型推理', '大模型', 'ai开发'],
    openGauss: ['opengauss'],
    CodeArts: ['codearts', '代码托管', '流水线', '编译构建', '持续集成'],
    ICT_CONTEST: ['ict', '大赛', '竞赛', '创新赛'],
};

const HIGH_KEYWORDS = [
    '下线',
    '停止服务',
    '停售',
    '废弃',
    '不兼容',
    '安全漏洞',
    '安全公告',
    '漏洞',
    '高危',
    '紧急',
    '迁移',
    'end of life',
    'eol',
    'deprecated',
    'breaking change',
    'security advisory',
];

const MEDIUM_KEYWORDS = [
    '新特性',
    '新功能',
    '发布',
    '上线',
    '公测',
    '规格',
    '优化',
    '增强',
    '升级',
    '支持',
    '降价',
    'feature',
    'release',
    'beta',
];

const STACK_SET = new Set<string>(STACK_ORDER);

export function classifyImpactLevel(text: string): ImpactLevel {
    const lower = text.toLowerCase();
    if (HIGH_KEYWORDS.some((keyword) => lower.includes(keyword))) {
        return 'HIGH';
    }
    if (MEDIUM_KEYWORDS.some((keyword) => lower.includes(keyword))) {
        return 'MEDIUM';
    }
    return 'INFO';
}

export function extractTechStacks(text: string, defaultStacks: readonly string[] = []): string[] {
    const lower = text.toLowerCase();
    const found = new Set<string>();

    for (const stack of STACK_ORDER) {
        if (STACK_KEYWORDS[stack].some((keyword) => lower.includes(keyword))) {
            found.add(stack);
        }
    }
    for (const stack of defaultStacks) {
        if (STACK_SET.has(stack)) {
            found.add(stack);
        }
    }

    return STACK_ORDER.filter((stack) => found.has(stack));
}

function buildActionAdvice(impactLevel: ImpactLevel, techStacks: readonly string[]): string[] {
    const stackHint = techStacks.length > 0 ? techStacks.join(' / ') : '相关云服务';
    if (impactLevel === 'HIGH') {
        return [
            `评估 ${stackHint} 受影响实例与依赖版本，提前制定回滚预案。`,
            '在测试环境验证兼容性，确认通过后再滚动升级或迁移。',
            '关注官方公告时间窗口，及时通知业务负责人。',
        ];
    }
    if (impactLevel === 'MEDIUM') {
        return [
            `评估 ${stackHint} 新特性与现有架构的匹配度，安排灰度验证。`,
            '同步更新内部技术文档、容量规划与成本预估。',
        ];
    }
    return [
        '纳入技术动态跟踪清单，按需阅读华为云官方原文。',
        '如与当前项目技术栈相关，记录到迭代备忘中。',
    ];
}

export interface AnalyzeInput {
    title: string;
    content: string;
    defaultStacks?: readonly string[];
}

/**
 * 本地确定性规则分析器，作为华为云 MaaS 不可用时的离线兜底。
 */
export function analyzeContent(input: AnalyzeInput): PulseAnalysis {
    const normalized = sanitizeExternalText(input.content);
    const safeTitle = sanitizeExternalText(input.title);
    const text = `${safeTitle}\n${normalized}`;
    const impactLevel = classifyImpactLevel(text);
    const techStacks = extractTechStacks(text, input.defaultStacks ?? []);
    const excerpt = toExcerpt(normalized, 200);

    return {
        impactLevel,
        techStacks,
        aiSummary:
            excerpt.length > 0
                ? `本地规则摘要：${excerpt}`
                : `本地规则摘要：${safeTitle}`,
        actionAdvice: buildActionAdvice(impactLevel, techStacks),
        generationMode: 'LOCAL_RULE',
    };
}