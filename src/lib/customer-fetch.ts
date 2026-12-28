import { lookup } from "node:dns";
import { Agent, request } from "node:https";
import { isIP, type LookupFunction } from "node:net";
import { Readable } from "node:stream";
import { isBlockedIp } from "../../convex/webhookGuard.ts";

export class PrivateAddressError extends Error {
  constructor() { super("That address points inside a private network, so nothing was sent."); }
}

/** Looks a name up and refuses it when any of its addresses is private. The connection is made to the address checked here. */
export function publicLookup(resolve: typeof lookup = lookup): LookupFunction {
  return (hostname, options, done) => {
    resolve(hostname, { ...options, all: true }, (error, addresses) => {
      if (error) return done(error, "", 0);
      if (addresses.length === 0 || addresses.some(({ address }) => isBlockedIp(address))) return done(new PrivateAddressError(), "", 0);
      if (options.all) return done(null, addresses);
      done(null, addresses[0].address, addresses[0].family);
    });
  };
}

/** How long an address may stay silent. The same limit plain fetch has, so a server that never answers is let go. */
const SILENCE_MS = 5 * 60_000;

const agent = new Agent({ keepAlive: true, lookup: publicLookup() });

type CustomerRequest = { method?: "GET" | "POST"; headers: Record<string, string>; body?: string; signal?: AbortSignal; /** Redirects are always an error here. */ redirect?: "error" };

/**
 * Like fetch, for an address a customer typed. Plain fetch looks the name up again when it connects, so a check
 * before it can be answered with one address and the call go to another. A redirect is an error: it could lead anywhere.
 */
export function customerFetch(url: string, init: CustomerRequest, via: Agent = agent): Promise<Response> {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const host = target.hostname.replace(/^\[|\]$/g, "");
    // A numeric address is connected to without a lookup.
    if (isIP(host) && isBlockedIp(host)) return reject(new PrivateAddressError());
    const fail = (error: Error) => reject(init.signal?.aborted ? init.signal.reason : error);
    const call = request(target, { method: init.method ?? "POST", headers: { accept: "*/*", "user-agent": "uncoil", ...init.headers }, agent: via, signal: init.signal, timeout: SILENCE_MS }, (answer) => {
      const status = answer.statusCode ?? 0;
      // Response refuses such a status by throwing, and nothing would catch it here.
      if (status < 200 || status > 599) {
        answer.destroy();
        return reject(new Error("The address gave an answer that could not be read."));
      }
      if (status >= 300 && status < 400) {
        answer.destroy();
        return reject(new Error("The address redirected, and redirects are not followed."));
      }
      const headers = new Headers();
      for (const name of ["content-type", "retry-after"]) {
        const value = answer.headers[name];
        if (typeof value === "string") headers.set(name, value.replace(/[^\x20-\x7e]/g, ""));
      }
      const empty = status === 204 || status === 205;
      if (empty) answer.resume();
      resolve(new Response(empty ? null : (Readable.toWeb(answer) as ReadableStream<Uint8Array>), { status, headers }));
    });
    call.on("timeout", () => call.destroy(new Error("The address did not answer in time.")));
    call.on("error", fail);
    call.end(init.body);
  });
}
