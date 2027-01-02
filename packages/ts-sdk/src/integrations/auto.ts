import { builtin } from "../builtin";
import { traced, tracedForProcessor, isInsideWrapped, providerFromBaseURL, withGuardSignal } from "./providers";
import { calledByAgentModel, openAgentTraces } from "./agents-context";
import { calledByChainModel } from "./langchain-context";
import { clientFor, type IntegrationOptions } from "./observation";
import { noteStart } from "../recent-runs";
import { saysOff, setContentOffForApp } from "../privacy";

const nodeModule = builtin("node:module", () => require("node:module") as typeof import("node:module"));
const { createRequire } = nodeModule;
const { existsSync, readFileSync } = builtin("node:fs", () => require("node:fs") as typeof import("node:fs"));

type Target = { provider: string; endpoint: string; module: string; exportName: string };

const TARGETS: Target[] = [
  { provider: "openai", endpoint: "chat.completions.create", module: "openai/resources/chat/completions", exportName: "Completions" },
  { provider: "openai", endpoint: "responses.create", module: "openai/resources/responses/responses", exportName: "Responses" },
  { provider: "anthropic", endpoint: "messages.create", module: "@anthropic-ai/sdk/resources/messages", exportName: "Messages" },
  { provider: "anthropic", endpoint: "beta.messages.create", module: "@anthropic-ai/sdk/resources/beta/messages/messages", exportName: "Messages" },
];

const restore: Array<() => void> = [];
// A real dynamic import (tsc would turn `import()` into `require` in this CommonJS build). Async, because Node.js can be told to refuse code from text.
const esmImport = async (name: string): Promise<any> => new Function("name", "return import(name)")(name);

/**
 * Load the package's ES-module build synchronously, so it is patched before `init()` returns. Node 20.19+ and 22.12+
 * can `require` an ES module (and hand back the copy the app imported); older versions throw, and the asynchronous
 * import in `initTargets` patches it a moment later instead.
 */
function requireEsmBuild(module: string, exportName: string): unknown {
  try {
    const path = require.resolve(module).replace(/\.js$/, ".mjs");
    if (!existsSync(path)) return undefined;
    return loadBesideLoader(path)?.[exportName] ?? createRequire(__filename)(path)?.[exportName];
  } catch {
    return undefined;
  }
}

/**
 * tsx and loaders like it take over `require` of an ES module and return a converted copy, which is not the one the app
 * imported. Node itself has no handler for `.mjs`, so one tells that such a loader is active. Compiling the file as an ES
 * module then goes to Node's own loader, which gives the app's copy. Where Node cannot do that, the asynchronous import
 * in `initTargets` still follows.
 */
function loadBesideLoader(path: string): Record<string, unknown> | undefined {
  const Module = nodeModule as any;
  if (!Module?._extensions?.[".mjs"]) return undefined;
  try {
    const loaded = new Module(path);
    loaded.filename = path;
    loaded.paths = Module._nodeModulePaths(path);
    loaded._compile(readFileSync(path, "utf8"), path, "module");
    return loaded.exports;
  } catch {
    return undefined;
  }
}

function patch(cls: any, target: Target, options: IntegrationOptions): boolean {
  const original = cls?.prototype?.create;
  if (typeof original !== "function") return false;
  if (original.__uncoil) return true;
  const patched = function (this: unknown, ...args: any[]) {
    if (isInsideWrapped()) return original.apply(this, args);
    const call = (params: any) => original.apply(this, [params, ...withGuardSignal(args.slice(1))]);
    const report = openAgentTraces.size ? calledByAgentModel(clientFor(options)) : undefined;
    if (report) return tracedForProcessor(target.provider, target.endpoint, call, args[0], options, report, args[1], (this as any)?._client);
    if (calledByChainModel(patched, args[0])) return original.apply(this, args);
    return traced(target.provider, target.endpoint, call, args[0], options, false, target.provider === "openai" ? providerFromBaseURL((this as any)?._client?.baseURL) : target.provider, args[1], (this as any)?._client);
  };
  (patched as any).__uncoil = true;
  cls.prototype.create = patched;
  restore.push(() => { cls.prototype.create = original; });
  return true;
}

/**
 * One-line setup: call `init()` once at startup and every OpenAI and Anthropic call your app makes is traced.
 * It patches the installed `openai` and `@anthropic-ai/sdk` packages (skipping any that are missing), so no
 * client has to be wrapped by hand. Both the CommonJS and the ES-module build are patched; the ES-module one
 * is patched at once on Node 20.19+ and 22.12+. On older versions it is patched a moment later, so use
 * `await init().ready` there or a call made right away is missed.
 *
 * It cannot reach packages that a bundler put inside the app. For Next.js list them, and this SDK, under
 * `serverExternalPackages` in next.config, or wrap the client.
 *
 * Call the returned function to switch it off again.
 *
 * For LangChain / LangGraph add `new UncoilLangGraphHandler()` to `callbacks`; for the Vercel AI SDK use
 * `uncoilMiddleware()`. With the LangChain handler, a LangChain model is recorded once even when `init()` is on too.
 */
export function init(options: IntegrationOptions = {}): (() => void) & { ready: Promise<void> } {
  if (options.captureContent !== undefined && options.captureContent !== null) setContentOffForApp(saysOff(options.captureContent));
  const unused = Object.keys(options).filter((key) => !OPTIONS.has(key)).sort();
  if (unused.length) {
    const stillOn = (options as { enabled?: unknown }).enabled === false ? "Runs are still recorded: to stop that, set UNCOIL_DISABLED=true in the environment. " : "";
    console.warn(`Uncoil Warning: init() does not use ${unused.join(", ")}. ${stillOn}Settings of UncoilClient go on a client for init(), init({ client }), and in the options of traceAgent.`);
  }
  return initTargets(TARGETS, options);
}

/** What the integrations read from the options of init(). TypeScript refuses others, but plain JavaScript does not. */
const OPTIONS = new Set(["client", "name", "calculateCost", "captureContent", "captureInput", "captureOutput"]);

/**
 * True when a bundler put this file inside the app's own files. The app's model library is then bundled as well, and
 * that copy cannot be reached from here, only the one in node_modules that the app does not use.
 */
function isBundled(): boolean {
  if (typeof __filename !== "string" || !/[\\/]integrations[\\/]auto\.[cm]?[jt]s$/.test(__filename)) return true;
  // Next.js keeps the original file name, but only a file loaded by Node itself is in Node's module cache.
  const { _cache: loaded } = (process.getBuiltinModule?.("node:module") ?? {}) as { _cache?: Record<string, unknown> };
  return Boolean(process.env.NEXT_RUNTIME && loaded && !loaded[__filename]);
}

/** Patches the given targets and warns once, after both builds were tried, if none of them was found. */
export function initTargets(targets: Target[], options: IntegrationOptions = {}): (() => void) & { ready: Promise<void> } {
  uninit();
  if (!options.client) noteStart(); // a client passed in has noted it, unless its app turned notes on disk off
  const bundled = isBundled();
  if (bundled) console.warn('Uncoil Warning: init() was bundled into your app. If openai or @anthropic-ai/sdk was bundled too, init() cannot see their calls and does not record them. In Next.js, add serverExternalPackages: ["@uncoil.dev/sdk", "openai", "@anthropic-ai/sdk"] to next.config. With another bundler, mark these packages as external. Or wrap your client with wrapOpenAI or wrapAnthropic: https://uncoil.dev/docs/typescript');
  let found = false;
  const pending: Promise<void>[] = [];
  for (const target of targets) {
    try { if (patch(require(target.module)[target.exportName], target, options)) found = true; } catch { /* package not installed */ }
    if (patch(requireEsmBuild(target.module, target.exportName), target, options)) found = true;
    pending.push(
      esmImport(target.module).then((mod) => { if (patch(mod[target.exportName], target, options)) found = true; }).catch(() => { /* not installed or no ES build */ }),
    );
  }
  const ready = Promise.all(pending).then(() => {
    if (!found && !bundled) console.warn("Uncoil Warning: init() found no supported model library (openai, @anthropic-ai/sdk), so nothing is traced. Install one, or record calls yourself with wrapOpenAI/wrapAnthropic, or traceAgent + span: https://uncoil.dev/docs/typescript");
  });
  return Object.assign(() => uninit(), { ready });
}

/** Switch off everything `init()` switched on. */
export function uninit() {
  while (restore.length) restore.pop()!();
}
