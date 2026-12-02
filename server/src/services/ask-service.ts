import type { ItemRepository, IntelligencePort } from '../domain/ports.js';
import type { AskAnswer } from '../domain/types.js';

/**
 * 生态问答用例：读取近期已采集动态，通过 intelligence 端口生成带引用的回答。
 */
export class AskService {
    constructor(
        private readonly items: ItemRepository,
        private readonly intelligence: IntelligencePort,
    ) { }

    async ask(question: string): Promise<AskAnswer> {
        const page = await this.items.listItems({ page: 1, pageSize: 50 });
        return this.intelligence.answer({ question, items: page.items });
    }
}