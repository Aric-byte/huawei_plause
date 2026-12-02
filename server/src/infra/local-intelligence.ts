import { analyzeContent } from '../domain/analysis.js';
import { buildLocalAnswer } from '../domain/ask.js';
import type {
    IntelligenceAnalyzeInput,
    IntelligencePort,
} from '../domain/ports.js';
import type { AskAnswer, PulseAnalysis } from '../domain/types.js';

/**
 * 本地确定性规则智能分析器：MAAS_PROVIDER_TYPE=NONE 时的默认实现。
 */
export class LocalIntelligence implements IntelligencePort {
    readonly mode = 'LOCAL_RULE' as const;

    async analyze(input: IntelligenceAnalyzeInput): Promise<PulseAnalysis> {
        return analyzeContent(input);
    }

    async answer(input: {
        question: string;
        items: Parameters<typeof buildLocalAnswer>[1];
    }): Promise<AskAnswer> {
        return buildLocalAnswer(input.question, input.items);
    }
}