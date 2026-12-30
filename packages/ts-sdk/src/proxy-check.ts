/** True when NO_PROXY keeps this host away from the proxy. */
function bypasses(url: URL) {
  const port = url.port || "443";
  return (process.env.no_proxy ?? process.env.NO_PROXY ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean).some((entry) => {
    if (entry === "*") return true;
    const [, name, only] = /^(.*?)(?::(\d+))?$/.exec(entry)!;
    const suffix = name.replace(/^\*?\./, "");
    return (!only || only === port) && (url.hostname === suffix || url.hostname.endsWith(`.${suffix}`));
  });
}

/** The proxy that HTTPS_PROXY names for this https address, or undefined when there is none or it is not an HTTP proxy. */
export function proxyFor(target: string): URL | undefined {
  const url = new URL(target);
  const value = process.env.https_proxy || process.env.HTTPS_PROXY;
  if (!value || url.protocol !== "https:" || bypasses(url)) return undefined;
  try {
    const proxy = new URL(value.includes("://") ? value : `http://${value}`);
    return /^https?:$/.test(proxy.protocol) ? proxy : undefined;
  } catch {
    return undefined;
  }
}

/** Asks the proxy to open a tunnel to the host and gives its HTTP status, or the error when the proxy itself does not answer. */
export async function proxyAnswer(proxy: URL, target: string, timeoutMs: number): Promise<{ status?: number; error?: string }> {
  const url = new URL(target);
  const address = `${url.hostname}:${url.port || 443}`;
  const secure = proxy.protocol === "https:";
  try {
    const secret = proxy.username && Buffer.from(`${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`).toString("base64");
    // Loaded here because the SDK's main entry reaches this file, and only the check needs it.
    const { request: open } = secure ? await import("node:https") : await import("node:http");
    return await new Promise((resolve, reject) => {
      const request = open({
        host: proxy.hostname.replace(/^\[|\]$/g, ""), port: proxy.port || (secure ? 443 : 80), method: "CONNECT", path: address, agent: false,
        headers: { Host: address, ...(secret && { "Proxy-Authorization": `Basic ${secret}` }) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      request.on("connect", (response, socket) => { socket.destroy(); resolve({ status: response.statusCode }); });
      request.on("error", reject);
      request.end();
    });
  } catch (error) {
    const { name, code, message } = error as NodeJS.ErrnoException;
    return { error: name === "AbortError" ? "the request timed out" : code || message };
  }
}
