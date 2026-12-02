import { sanitizeExternalText } from './sanitize.js';
import type { AskAnswer, AskCitation, PulseItem } from './types.js';
import { isSafeHttpUrl } from './url.js';

const MAX_CITATIONS = 3;
const QUESTION_SPLIT = /[\s,，。.!！?？:：;；、"'“”‘’()（）[\]【】]+/;

function tokenize(question: string): string[] {
    return question
        .toLowerCase()
        .split(QUESTION_SPLIT)
        .map((token) => token.trim())
        .filter((token) => token.length >= 2);
}

function scoreItem(item: PulseItem, tokens: readonly string[]): number {
    const title = item.title.toLowerCase();
    const summary = item.aiSummary.toLowerCase();
    const content = item.contentText.toLowerCase();
    const stacks = item.techStacks.join(' ').toLowerCase();

    let score = 0;
    for (const token of tokens) {
        if (title.includes(token)) {
            score += 3;
        }
        if (summary.includes(token)) {
            score += 2;
        }
        if (content.includes(token)) {
            score += 1;
        }
        if (stacks.includes(token)) {
            score += 1;
        }
    }
    return score;
}

/**
 * 本地确定性生态问答：仅基于已采集动态做关键词匹配，不调用任何外部模型。
 */
export function buildLocalAnswer(question: string, items: readonly PulseItem[]): AskAnswer {
    const safeQuestion = sanitizeExternalText(question).replace(/\s+/g, ' ').trim();
    const tokens = tokenize(safeQuestion);
    const safeItems = items.filter((item) => isSafeHttpUrl(item.url));

    if (safeItems.length === 0) {
        return {
            answer: '当前没有已采集的华为云动态可供引用，请先触发采集后再提问。',
            citations: [],
            generationMode: 'LOCAL_RULE',
        };
    }

    const ranked = safeItems
        .map((item) => ({ item, score: scoreItem(item, tokens) }))
        .filter((entry) => entry.score > 0)
        .sort((left, right) => {
            if (right.score !== left.score) {
                return right.score - left.score;
            }
            return right.item.createdAt.localeCompare(left.item.createdAt);
        });

    const selected = (ranked.length > 0 ? ranked : safeItems.map((item) => ({ item, score: 0 })))
        .slice(0, MAX_CITATIONS)
        .map((entry) => entry.item);

    const citations: AskCitation[] = selected.map((item) => ({
        id: item.id,
        title: sanitizeExternalText(item.title),
        url: item.url,
        impactLevel: item.impactLevel,
        techStacks: [...item.techStacks],
    }));

    const lines = citations.map(
        (citation, index) =>
            `${index + 1}. [${citation.impactLevel}] ${citation.title}` +
            `（${citation.techStacks.length > 0 ? citation.techStacks.join(' / ') : '通用'}）`,
    );
    const summaries = selected
        .map((item) => sanitizeExternalText(item.aiSummary))
        .filter((summary) => summary.length > 0);

    const answer =
        `围绕「${safeQuestion}」，从已采集的 ${safeItems.length} 条华为云动态中匹配到 ` +
        `${citations.length} 条引用：\n${lines.join('\n')}` +
        (summaries.length > 0 ? `\n摘要：${summaries.join('；')}` : '') +
        '\n以上结果由本地确定性规则生成（LOCAL_RULE），未调用华为云 MaaS。';

    return { answer, citations, generationMode: 'LOCAL_RULE' };
}