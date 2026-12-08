/**
 * Sign-in cookies belong to the cloud app's own host, so on the public site the session
 * check always answers "signed out". Every page view still sent it to the backend, which
 * cost several backend calls each. On the public site that check is answered here instead.
 */
const PUBLIC_SITE_HOSTS = new Set(["www.uncoil.dev", "uncoil.dev"]);

const SIGNED_OUT = () => new Response("null", { status: 200, headers: { "content-type": "application/json" } });

function requestPath(input: RequestInfo | URL) {
  const url = input instanceof Request ? input.url : String(input);
  return new URL(url, "http://localhost").pathname;
}

/**
 * The demo dashboard embedded in public pages is read-only sample data and never needs a
 * signed-in user, so its session check is answered locally too.
 */
export function sessionFetch(hostname: string | undefined, embeddedDemo = false): typeof fetch {
  const publicSite = (hostname !== undefined && PUBLIC_SITE_HOSTS.has(hostname)) || embeddedDemo;
  return (input, init) => {
    if (publicSite && requestPath(input).endsWith("/get-session")) return Promise.resolve(SIGNED_OUT());
    return fetch(input, init);
  };
}
