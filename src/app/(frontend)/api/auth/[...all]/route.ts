import { handler } from "@/lib/auth-server";
import { withCaller } from "@/lib/caller-address";

// Behind the Coolify/Caddy proxy the app sees itself as localhost:3000, which
// made Google's callback point at localhost. Rebuild the request on the public host.
function withPublicHost(request: Request): Request {
  const headers = request.headers;
  const host = headers.get("x-forwarded-host") || headers.get("host");
  if (!host || /^(localhost|127\.0\.0\.1)(:|$)/.test(host)) return request;
  const url = new URL(request.url);
  url.protocol = "https:";
  // Setting a host without a port keeps the old one, and the backend does not trust "our-site:3000".
  url.port = "";
  url.host = host;
  return new Request(url, request);
}

export const GET = async (request: Request) => handler.GET((await withCaller(withPublicHost(request))) as never);
export const POST = async (request: Request) => handler.POST((await withCaller(withPublicHost(request))) as never);
