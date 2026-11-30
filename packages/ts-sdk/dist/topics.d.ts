import { type UncoilRegion } from "./index";
export interface TopicsOptions {
    apiKey?: string;
    region?: UncoilRegion;
    host?: string;
    /** Time budget for the request in milliseconds. Defaults to 15 seconds. */
    timeoutMs?: number;
}
export interface TopicsResult {
    total: number;
    /** True when older matching traces were left out of the grouping. */
    sampled: boolean;
    topics: Array<{
        id: string;
        name: string;
        count: number;
        errorRate: number;
        sampleRunIds: string[];
    }>;
}
/** Reads the project's current topics with its API key. Throws an Error with a plain message on failure. */
export declare function fetchTopics(options?: TopicsOptions): Promise<TopicsResult>;
export declare function formatTopics(result: TopicsResult): string;
