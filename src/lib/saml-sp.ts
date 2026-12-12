import { InMemoryCacheProvider, SAML, ValidateInResponseTo, type Profile } from "@node-saml/node-saml";

export type SamlConnection = { entryPoint: string; idpIssuer: string; certificate: string };

// One cache for the whole server, so a request ID or an assertion ID seen by one call is known to the next.
const cache = new InMemoryCacheProvider({ keyExpirationPeriodMs: 10 * 60 * 1000 });

/** The public origin of a request. Behind the proxy the app sees itself as localhost, so the forwarded host wins. */
export function publicOrigin(request: Request) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host");
  const url = new URL(request.url);
  if (host && !/^(localhost|127\.0\.0\.1)(:|$)/.test(host)) return `https://${host}`;
  return url.origin;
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
    // Sign-ins started from the company's app dashboard carry no request ID, so it is checked only when present.
    validateInResponseTo: ValidateInResponseTo.ifPresent,
    rejectReplayedAssertions: true,
    cacheProvider: cache,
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
