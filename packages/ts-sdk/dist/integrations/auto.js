"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.init = init;
exports.initTargets = initTargets;
exports.uninit = uninit;
const providers_1 = require("./providers");
const TARGETS = [
    { provider: "openai", endpoint: "chat.completions.create", module: "openai/resources/chat/completions", exportName: "Completions" },
    { provider: "openai", endpoint: "responses.create", module: "openai/resources/responses/responses", exportName: "Responses" },
    { provider: "anthropic", endpoint: "messages.create", module: "@anthropic-ai/sdk/resources/messages", exportName: "Messages" },
    { provider: "anthropic", endpoint: "beta.messages.create", module: "@anthropic-ai/sdk/resources/beta/messages/messages", exportName: "Messages" },
];
const restore = [];
// A real dynamic import (tsc would turn `import()` into `require` in this CommonJS build).
const esmImport = new Function("name", "return import(name)");
function patch(cls, target, options) {
    const original = cls?.prototype?.create;
    if (typeof original !== "function")
        return false;
    if (original.__uncoil)
        return true;
    const patched = function (...args) {
        if ((0, providers_1.isInsideWrapped)())
            return original.apply(this, args);
        return (0, providers_1.traced)(target.provider, target.endpoint, (params) => original.apply(this, [params, ...args.slice(1)]), args[0], options, false, target.provider === "openai" ? (0, providers_1.providerFromBaseURL)(this?._client?.baseURL) : target.provider);
    };
    patched.__uncoil = true;
    cls.prototype.create = patched;
    restore.push(() => { cls.prototype.create = original; });
    return true;
}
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
function init(options = {}) {
    return initTargets(TARGETS, options);
}
/** Patches the given targets and warns once, after both builds were tried, if none of them was found. */
function initTargets(targets, options = {}) {
    uninit();
    let found = false;
    const pending = [];
    for (const target of targets) {
        try {
            if (patch(require(target.module)[target.exportName], target, options))
                found = true;
        }
        catch { /* package not installed */ }
        pending.push(esmImport(target.module).then((mod) => { if (patch(mod[target.exportName], target, options))
            found = true; }).catch(() => { }));
    }
    const ready = Promise.all(pending).then(() => {
        if (!found)
            console.warn("Uncoil Warning: init() found no supported model library (openai, @anthropic-ai/sdk), so nothing is traced. Install one, or use the manual API (wrapOpenAI, wrapAnthropic, or trace).");
    });
    return Object.assign(() => uninit(), { ready });
}
/** Switch off everything `init()` switched on. */
function uninit() {
    while (restore.length)
        restore.pop()();
}
