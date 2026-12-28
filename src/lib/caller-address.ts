import { getClientIp } from "./client-ip";

/**
 * The web server tells the sign-in service which address a request came from, signed with the secret the two
 * share. The service also answers on its own public host, where anyone can write any forwarded-for header, so an
 * unsigned address is never believed there.
 */
export const CALLER_HEADER = "x-uncoil-caller";
/** The checked address, written by the sign-in service itself before anything reads it. */
export const VISITOR_HEADER = "x-uncoil-visitor";
const LIFETIME_MS = 2 * 60 * 1000;

const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
const message = (expires: number, address: string) => new TextEncoder().encode(`caller:${expires}:${address}`);

export async function signCaller(address: string, secret: string, now = Date.now()) {
  const expires = now + LIFETIME_MS;
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), message(expires, address)));
  return `${expires}|${Array.from(signature, (byte) => byte.toString(16).padStart(2, "0")).join("")}|${address}`;
}

/**
 * The part of an address that belongs to one visitor: an IPv4 address, or the first half of an IPv6 one, since a
 * single connection owns the rest. Null for a private address, which is one of our own proxies and not the visitor.
 */
export function visitorAddress(address: string): string | null {
  const value = address.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) return /^(0|10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01])|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7]))\./.test(value) ? null : value;
  if (!/^[0-9a-f:]+$/.test(value) || !value.includes(":")) return null;
  const [head, tail] = value.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return groups.length !== 8 || /^(0|fe[89ab].|f[cd]..)$/.test(groups[0]) ? null : `${groups.slice(0, 4).map((group) => group.padStart(4, "0")).join(":")}::`;
}

/** The address in a signed header, or null when it is missing, too old or not signed by our web server. */
export async function readCaller(value: string | null | undefined, secret: string | undefined, now = Date.now()) {
  const [, expires, hex, address] = /^(\d+)\|([0-9a-f]{64})\|(.+)$/.exec(value ?? "") ?? [];
  if (!secret || !address || Number(expires) < now) return null;
  const signature = Uint8Array.from(hex.match(/../g)!, (byte) => Number.parseInt(byte, 16));
  return (await crypto.subtle.verify("HMAC", await hmacKey(secret), signature, message(Number(expires), address))) ? address : null;
}

/** The request with our signed address on it, when we can see one. Whatever the visitor sent under that name is dropped. */
export async function withCaller(request: Request): Promise<Request> {
  const headers = new Headers(request.headers);
  headers.delete(CALLER_HEADER);
  const secret = process.env.EVALUATION_INTERNAL_SECRET;
  const address = visitorAddress(getClientIp(request.headers, ""));
  if (secret && address) headers.set(CALLER_HEADER, await signCaller(address, secret));
  return new Request(request, { headers });
}

/**
 * The request as the sign-in service should read it: one header with the address its limits count by. That is the
 * address our web server signed, and otherwise the one that reached this service, which its own network edge reports.
 */
export async function withVisitor(request: Request): Promise<Request> {
  const headers = new Headers(request.headers);
  const address = (await readCaller(headers.get(CALLER_HEADER), process.env.EVALUATION_INTERNAL_SECRET)) ?? headers.get("cf-connecting-ip");
  headers.delete(CALLER_HEADER);
  headers.delete(VISITOR_HEADER);
  if (address) headers.set(VISITOR_HEADER, address);
  return new Request(request, { headers });
}
