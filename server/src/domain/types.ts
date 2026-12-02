export const IMPACT_LEVELS = ['HIGH', 'MEDIUM', 'INFO'] as const;
export type ImpactLevel = (typeof IMPACT_LEVELS)[number];

export const SOURCE_TYPES = ['RSS', 'HTML', 'FIXTURE'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export const GENERATION_MODES = ['MAAS', 'LOCAL_RULE'] as const;
export type GenerationMode = (typeof GENERATION_MODES)[number];

export interface PulseSource {
    id: string;
    code: string;
    name: string;
    sourceType: SourceType;
    url: string;
    defaultStacks: string[];
    enabled: boolean;
    lastFetchedAt: string | null;
    lastStatus: string | null;
    createdAt: string;
}

export interface RawContentItem {
    externalId: string | null;
    title: string;
    url: string;
    publishedAt: string | null;
    content: string;
}

export interface PulseAnalysis {
    impactLevel: ImpactLevel;
    techStacks: string[];
    aiSummary: string;
    actionAdvice: string[];
    generationMode: GenerationMode;
}

export interface PulseItem {
    id: string;
    sourceId: string;
    externalId: string | null;
    title: string;
    url: string;
    publishedAt: string | null;
    rawExcerpt: string;
    contentText: string;
    contentSha256: string;
    impactLevel: ImpactLevel;
    techStacks: string[];
    aiSummary: string;
    actionAdvice: string[];
    generationMode: GenerationMode;
    createdAt: string;
    updatedAt: string;
}

export interface SnapshotDiff {
    id: string;
    itemId: string;
    sourceUrl: string;
    prevSha256: string;
    currSha256: string;
    diffSummary: string;
    addedLines: string[];
    removedLines: string[];
    detectedAt: string;
}

export interface ItemQuery {
    page: number;
    pageSize: number;
    impactLevel?: ImpactLevel;
    techStack?: string;
    keyword?: string;
}

export interface ItemPage {
    items: PulseItem[];
    total: number;
    page: number;
    pageSize: number;
    pageCount: number;
}

export interface CollectSourceResult {
    sourceCode: string;
    sourceName: string;
    fetched: number;
    inserted: number;
    duplicates: number;
    changed: number;
    diffs: number;
    status: string;
    error?: string;
}

export interface CollectResult {
    startedAt: string;
    finishedAt: string;
    durationMs: number;
    generationMode: GenerationMode;
    sourcesProcessed: number;
    inserted: number;
    duplicates: number;
    changed: number;
    diffs: number;
    results: CollectSourceResult[];
}

export interface HealthReport {
    status: 'ok' | 'degraded';
    service: string;
    version: string;
    timestamp: string;
    uptimeSeconds: number;
    database: {
        driver: 'POSTGRES' | 'MEMORY';
        connected: boolean;
        note: string;
    };
    redis: {
        enabled: boolean;
        mode: 'DISABLED' | 'DEGRADED_MEMORY';
    };
    maas: {
        providerType: 'NONE' | 'MAAS';
        mode: 'LOCAL_RULE' | 'MAAS';
    };
    mail: {
        enabled: boolean;
        mode: 'DRY_RUN' | 'SMTP';
    };
}