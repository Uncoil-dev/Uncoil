type Context = Record<string, unknown> & { method?: string };
type ResponseContext = { response: Response; request: Context };
type AnyHook = (context: never) => unknown;
type LoadedSentinel = {
  fetchPlugins?: { hooks?: { onRequest?: AnyHook; onResponse?: AnyHook } }[];
};

async function runHooks<T>(plugin: LoadedSentinel, hook: "onRequest" | "onResponse", context: T): Promise<T> {
  let next = context;
  for (const fetchPlugin of plugin.fetchPlugins ?? []) {
    const run = fetchPlugin.hooks?.[hook] as ((context: T) => unknown) | undefined;
    if (!run) continue;
    const result = await run(next);
    if (typeof result === "object" && result !== null) next = { ...next, ...(result as Partial<T>) };
  }
  return next;
}

/**
 * Better Auth's bot check fingerprints the browser and calls its identify service before every
 * auth request, so every page's session check used to wait for that round trip. The server only
 * reads the identification on non-GET auth calls (sign-in, sign-up, password reset and other
 * writes), so the bot check loads and runs only when one of those is sent.
 */
export function sentinelOnDemand(load: () => Promise<LoadedSentinel>) {
  let loaded: Promise<LoadedSentinel> | null = null;
  const get = () => (loaded ??= load());

  return {
    id: "sentinel",
    fetchPlugins: [
      {
        id: "sentinel-on-demand",
        name: "sentinel-on-demand",
        hooks: {
          async onRequest<T extends Context>(context: T): Promise<T> {
            if ((context.method ?? "GET").toUpperCase() === "GET") return context;
            return runHooks(await get(), "onRequest", context);
          },
          async onResponse<T extends ResponseContext>(context: T): Promise<T> {
            if (!loaded) return context;
            return runHooks(await loaded, "onResponse", context);
          },
        },
      },
    ],
    /** Starts loading on pages that are about to send a sign-in, so the first submit does not wait. */
    preload() {
      void get();
    },
  };
}
