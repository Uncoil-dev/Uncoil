import type { IntegrationOptions } from "./observation";
type Target = {
    provider: string;
    endpoint: string;
    module: string;
    exportName: string;
};
/**
 * One-line setup: call `init()` once at startup and every OpenAI and Anthropic call your app makes is traced.
 * It patches the installed `openai` and `@anthropic-ai/sdk` packages (skipping any that are missing), so no
 * client has to be wrapped by hand. Both the CommonJS and the ES-module build are patched; the ES-module one
 * lands a moment later, so `await init().ready` if your very first call happens at once.
 * Call the returned function to switch it off again.
 *
 * For LangChain / LangGraph add `new UncoilLangGraphHandler()` to `callbacks`; for the Vercel AI SDK use
 * `uncoilMiddleware()`. Use these OR `init()` for the same model calls, not both, or they are recorded twice.
 */
export declare function init(options?: IntegrationOptions): (() => void) & {
    ready: Promise<void>;
};
/** Patches the given targets and warns once, after both builds were tried, if none of them was found. */
export declare function initTargets(targets: Target[], options?: IntegrationOptions): (() => void) & {
    ready: Promise<void>;
};
/** Switch off everything `init()` switched on. */
export declare function uninit(): void;
export {};
