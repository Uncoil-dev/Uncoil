import { SAML, ValidateInResponseTo, type CacheProvider, type Profile } from "@node-saml/node-saml";
import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";

export type SamlConnection = { entryPoint: string; idpIssuer: string; certificate: string };

const CACHE_MS = 10 * 60 * 1000;

/**
 * Request IDs we sent and assertion IDs we have seen, kept in Convex so every web server and every restart shares
 * them: a sign-in started on one server finishes on another, and a captured answer cannot be replayed anywhere.
 */
export function convexSamlCache(): CacheProvider {
  const serverSecret = process.env.EVALUATION_INTERNAL_SECRET ?? "";
  const convex = getConvexClient();
  const take = (key: string | null, remove: boolean) => (key ? convex.mutation(api.samlSso.cacheTake, { serverSecret, key, remove }) : Promise.resolve(null));
  return {
    async saveAsync(key, value) {
      await convex.mutation(api.samlSso.cacheSave, { serverSecret, key, value, expiresAt: Date.now() + CACHE_MS, onlyIfAbsent: false });
      return { value, createdAt: Date.now() };
    },
    getAsync: (key) => take(key, false),
    removeAsync: (key) => take(key, true),
    consumeAsync: (key) => take(key, true),
    saveIfAbsentAsync: (key, value, expiresAtMs) => convex.mutation(api.samlSso.cacheSave, { serverSecret, key, value, expiresAt: expiresAtMs, onlyIfAbsent: true }),
  };
}

/** Hosts this app answers on. Anything else in a forwarded header is ignored, so a request cannot pick the audience we check. */
function trustedHost(host: string) {
  const own = process.env.SITE_URL ? new URL(process.env.SITE_URL).host : null;
  return host === own || host === "uncoil.dev" || host.endsWith(".uncoil.dev");
}

/** The public origin of a request. Behind the proxy the app sees itself as localhost, so a trusted forwarded host wins. */
export function publicOrigin(request: Request) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  if (host && trustedHost(host)) return `https://${host}`;
  return new URL(request.url).origin;
}

/** The addresses a company's identity provider needs: our entity ID and where it posts the signed answer. */
export function serviceProviderUrls(origin: string) {
  return { entityId: `${origin}/api/sso/saml/metadata`, acsUrl: `${origin}/api/sso/saml/acs` };
}

/**
 * A SAML service provider for one workspace's connection. The assertion must be signed with the workspace's
 * certificate, be for us, come from the saved issuer, and not be seen before.
 */
export function samlFor(origin: string, connection: SamlConnection) {
  const { entityId, acsUrl } = serviceProviderUrls(origin);
  return new SAML({
    entryPoint: connection.entryPoint,
    issuer: entityId,
    audience: entityId,
    callbackUrl: acsUrl,
    idpCert: connection.certificate,
    idpIssuer: connection.idpIssuer,
    wantAssertionsSigned: true,
    wantAuthnResponseSigned: false,
    identifierFormat: null,
    // Ask for no particular login method. Entra refuses a request for "password" when the person signed in with
    // MFA or a passkey (AADSTS75011); the company's own provider decides how its people log in.
    disableRequestedAuthnContext: true,
    // Sign-ins started from the company's app dashboard carry no request ID, so it is checked only when present.
    validateInResponseTo: ValidateInResponseTo.ifPresent,
    rejectReplayedAssertions: true,
    cacheProvider: convexSamlCache(),
    acceptedClockSkewMs: 60 * 1000,
  });
}

const EMAIL_CLAIMS = ["email", "mail", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress", "urn:oid:0.9.2342.19200300.100.1.3"];
const NAME_CLAIMS = ["displayName", "name", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/name", "http://schemas.microsoft.com/identity/claims/displayname"];
const FIRST = ["firstName", "givenName", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname"];
const LAST = ["lastName", "surname", "sn", "http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname"];

/** The person's stable ID, email and name from a checked assertion, whatever attribute names the provider uses. */
export function personFromProfile(profile: Profile) {
  const read = (keys: string[]) => {
    for (const key of keys) {
      const value = profile[key];
      const first = Array.isArray(value) ? value[0] : value;
      if (typeof first === "string" && first.trim()) return first.trim();
    }
    return "";
  };
  const email = read(EMAIL_CLAIMS) || (/^[^@\s]+@[^@\s]+$/.test(profile.nameID) ? profile.nameID : "");
  const name = read(NAME_CLAIMS) || [read(FIRST), read(LAST)].filter(Boolean).join(" ");
  return { nameId: profile.nameID, email: email.toLowerCase(), name };
}
