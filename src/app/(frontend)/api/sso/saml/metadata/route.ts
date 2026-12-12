import { generateServiceProviderMetadata } from "@node-saml/node-saml";
import { publicOrigin, serviceProviderUrls } from "@/lib/saml-sp";

export const runtime = "nodejs";

/** Our service provider metadata, for identity providers that can import it instead of typing the two URLs. */
export function GET(request: Request) {
  const { entityId, acsUrl } = serviceProviderUrls(publicOrigin(request));
  const xml = generateServiceProviderMetadata({ issuer: entityId, callbackUrl: acsUrl, identifierFormat: null, wantAssertionsSigned: true });
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
