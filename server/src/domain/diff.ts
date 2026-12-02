import {
    normalizeContent,
    splitContentLines,
    splitContentParagraphs,
} from './text.js';

export interface SequenceDiff {
    added: string[];
    removed: string[];
}

export interface SnapshotDiffResult {
    changed: boolean;
    addedLines: string[];
    removedLines: string[];
    addedParagraphs: string[];
    removedParagraphs: string[];
    diffSummary: string;
}

const MAX_LCS_CELLS = 250_000;

function diffWithMultiset(prev: readonly string[], next: readonly string[]): SequenceDiff {
    const counts = new Map<string, number>();
    for (const line of prev) {
        counts.set(line, (counts.get(line) ?? 0) + 1);
    }

    const added: string[] = [];
    for (const line of next) {
        const remaining = counts.get(line) ?? 0;
        if (remaining > 0) {
            counts.set(line, remaining - 1);
        } else {
            added.push(line);
        }
    }

    const removed: string[] = [];
    for (const [line, remaining] of counts) {
        for (let i = 0; i < remaining; i += 1) {
            removed.push(line);
        }
    }

    return { added, removed };
}

/**
 * 行级 LCS Diff。超大文本自动降级为多重集合差异比较，避免 O(n*m) 内存爆炸。
 */
export function diffSequences(prev: readonly string[], next: readonly string[]): SequenceDiff {
    const n = prev.length;
    const m = next.length;
    if (n === 0) {
        return { added: [...next], removed: [] };
    }
    if (m === 0) {
        return { added: [], removed: [...prev] };
    }
    if (n * m > MAX_LCS_CELLS) {
        return diffWithMultiset(prev, next);
    }

    const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
    for (let i = 1; i <= n; i += 1) {
        for (let j = 1; j <= m; j += 1) {
            if (prev[i - 1] === next[j - 1]) {
                dp[i][j] = (dp[i - 1][j - 1] ?? 0) + 1;
            } else {
                dp[i][j] = Math.max(dp[i - 1][j] ?? 0, dp[i][j - 1] ?? 0);
            }
        }
    }

    const added: string[] = [];
    const removed: string[] = [];
    let i = n;
    let j = m;
    while (i > 0 && j > 0) {
        if (prev[i - 1] === next[j - 1]) {
            i -= 1;
            j -= 1;
            continue;
        }
        if ((dp[i - 1][j] ?? 0) >= (dp[i][j - 1] ?? 0)) {
            removed.push(prev[i - 1] as string);
            i -= 1;
        } else {
            added.push(next[j - 1] as string);
            j -= 1;
        }
    }
    while (i > 0) {
        removed.push(prev[i - 1] as string);
        i -= 1;
    }
    while (j > 0) {
        added.push(next[j - 1] as string);
        j -= 1;
    }

    return { added: added.reverse(), removed: removed.reverse() };
}

/**
 * 对同一 URL 的两次正文快照做行级 + 段落级差异计算。
 */
export function computeSnapshotDiff(prevContent: string, nextContent: string): SnapshotDiffResult {
    const prevNormalized = normalizeContent(prevContent);
    const nextNormalized = normalizeContent(nextContent);
    const changed = prevNormalized !== nextNormalized;

    const lineDiff = diffSequences(
        splitContentLines(prevContent),
        splitContentLines(nextContent),
    );
    const paragraphDiff = diffSequences(
        splitContentParagraphs(prevContent),
        splitContentParagraphs(nextContent),
    );

    const diffSummary = changed
        ? `新增 ${lineDiff.added.length} 行 / 删除 ${lineDiff.removed.length} 行；新增 ${paragraphDiff.added.length} 段 / 删除 ${paragraphDiff.removed.length} 段。`
        : '正文无变化。';

    return {
        changed,
        addedLines: lineDiff.added,
        removedLines: lineDiff.removed,
        addedParagraphs: paragraphDiff.added,
        removedParagraphs: paragraphDiff.removed,
        diffSummary,
    };
}