import { execFileSync } from "node:child_process";
import { inflateRawSync } from "node:zlib";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { getFunctionName } from "convex/server";
import { SignedXml } from "xml-crypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { hashLoginCode } from "@/lib/login-code-hash";

const query = vi.fn();
const mutation = vi.fn();
vi.mock("@/lib/convex", () => ({ getConvexClient: () => ({ query, mutation }) }));
const { POST } = await import("./route");
const { GET: start } = await import("../start/route");

// Test-only identity provider keys, made fresh for each run so no private key lives in the repository.
function makeKeys(name: string) {
  const dir = mkdtempSync(join(tmpdir(), "saml-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem"), "-days", "2", "-subj", `/CN=${name}`], { stdio: "ignore" });
  return { key: readFileSync(join(dir, "key.pem"), "utf8"), cert: readFileSync(join(dir, "cert.pem"), "utf8") };
}
let idp: ReturnType<typeof makeKeys>;
let stranger: ReturnType<typeof makeKeys>;
beforeAll(() => { idp = makeKeys("acme-idp"); stranger = makeKeys("someone-else"); });

const ORIGIN = "http://localhost";
let n = 0;
function signedResponse(keys: { key: string; cert: string }, issuer = "https://idp.acme.com", inResponseTo?: string) {
  const now = new Date();
  const at = (ms: number) => new Date(now.getTime() + ms).toISOString();
  const id = `_a${n++}${Date.now()}`;
  const xml = `<samlp:Response xmlns:samlp="urn:oasis:names:tc:SAML:2.0:protocol" xmlns:saml="urn:oasis:names:tc:SAML:2.0:assertion" ID="_r${id}" Version="2.0" IssueInstant="${at(0)}" Destination="${ORIGIN}/api/sso/saml/acs"${inResponseTo ? ` InResponseTo="${inResponseTo}"` : ""}><saml:Issuer>${issuer}</saml:Issuer><samlp:Status><samlp:StatusCode Value="urn:oasis:names:tc:SAML:2.0:status:Success"/></samlp:Status><saml:Assertion ID="${id}" Version="2.0" IssueInstant="${at(0)}"><saml:Issuer>${issuer}</saml:Issuer><saml:Subject><saml:NameID>00u1</saml:NameID><saml:SubjectConfirmation Method="urn:oasis:names:tc:SAML:2.0:cm:bearer"><saml:SubjectConfirmationData${inResponseTo ? ` InResponseTo="${inResponseTo}"` : ""} NotOnOrAfter="${at(300000)}" Recipient="${ORIGIN}/api/sso/saml/acs"/></saml:SubjectConfirmation></saml:Subject><saml:Conditions NotBefore="${at(-60000)}" NotOnOrAfter="${at(300000)}"><saml:AudienceRestriction><saml:Audience>${ORIGIN}/api/sso/saml/metadata</saml:Audience></saml:AudienceRestriction></saml:Conditions><saml:AuthnStatement AuthnInstant="${at(0)}"><saml:AuthnContext><saml:AuthnContextClassRef>urn:oasis:names:tc:SAML:2.0:ac:classes:PasswordProtectedTransport</saml:AuthnContextClassRef></saml:AuthnContext></saml:AuthnStatement><saml:AttributeStatement><saml:Attribute Name="email"><saml:AttributeValue>Dev@Acme.com</saml:AttributeValue></saml:Attribute><saml:Attribute Name="firstName"><saml:AttributeValue>Dev</saml:AttributeValue></saml:Attribute><saml:Attribute Name="lastName"><saml:AttributeValue>Lee</saml:AttributeValue></saml:Attribute></saml:AttributeStatement></saml:Assertion></samlp:Response>`;
  const sig = new SignedXml({ privateKey: keys.key, publicCert: keys.cert, canonicalizationAlgorithm: "http://www.w3.org/2001/10/xml-exc-c14n#", signatureAlgorithm: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256" });
  sig.addReference({ xpath: "//*[local-name(.)='Assertion']", transforms: ["http://www.w3.org/2000/09/xmldsig#enveloped-signature", "http://www.w3.org/2001/10/xml-exc-c14n#"], digestAlgorithm: "http://www.w3.org/2001/04/xmlenc#sha256" });
  sig.computeSignature(xml, { location: { reference: "//*[local-name(.)='Assertion']/*[local-name(.)='Issuer']", action: "after" } });
  return Buffer.from(sig.getSignedXml()).toString("base64");
}

const post = (samlResponse: string) => {
  const body = new URLSearchParams({ SAMLResponse: samlResponse, RelayState: "conn1" });
  return POST(new NextRequest(`${ORIGIN}/api/sso/saml/acs`, { method: "POST", body, headers: { "content-type": "application/x-www-form-urlencoded" } }));
};

// The shared SAML cache, kept in memory here the way Convex keeps it between web servers.
const cache = new Map<string, string>();
const issued = () => mutation.mock.calls.filter(([ref]) => getFunctionName(ref as never) === "samlSso:issueLoginCode");
beforeEach(() => {
  vi.stubEnv("EVALUATION_INTERNAL_SECRET", "secret");
  cache.clear();
  query.mockReset();
  mutation.mockReset();
  const connection = { domain: "acme.com", entryPoint: "https://idp.acme.com/sso", idpIssuer: "https://idp.acme.com", certificate: idp.cert };
  query.mockImplementation(async (ref: unknown) => {
    const name = getFunctionName(ref as never);
    if (name === "samlSso:startForEmail") return { connectionId: "conn1", ...connection };
    expect(name).toBe("samlSso:connectionForCheck");
    return connection;
  });
  mutation.mockImplementation(async (ref: unknown, args: { key: string; value: string; onlyIfAbsent: boolean; remove: boolean }) => {
    const name = getFunctionName(ref as never);
    if (name === "samlSso:cacheSave") {
      if (args.onlyIfAbsent && cache.has(args.key)) return false;
      cache.set(args.key, args.value);
      return true;
    }
    if (name === "samlSso:cacheTake") {
      const value = cache.get(args.key) ?? null;
      if (args.remove) cache.delete(args.key);
      return value;
    }
    return null;
  });
});

describe("POST SAML answer", () => {
  it("accepts an answer signed with the workspace's certificate and hands a one-time code to the sign-in service", async () => {
    const response = await post(signedResponse(idp));
    const location = new URL(response.headers.get("location")!);
    expect(location.pathname).toBe("/api/auth/saml/finish");
    const code = location.searchParams.get("code")!;
    expect(issued()).toHaveLength(1);
    const browser = /uncoil_saml_browser=([^;]+); Path=\/api\/auth\/saml;.*HttpOnly/i.exec(response.headers.get("set-cookie") ?? "")![1];
    expect(issued()[0][1]).toEqual({ serverSecret: "secret", connectionId: "conn1", codeHash: await hashLoginCode(code), browserHash: await hashLoginCode(browser), nameId: "00u1", email: "dev@acme.com", name: "Dev Lee" });
  });

  it("refuses an answer signed with another key, from another issuer, or sent a second time", async () => {
    for (const samlResponse of [signedResponse(stranger), signedResponse(idp, "https://evil.example")]) {
      expect((await post(samlResponse)).headers.get("location")).toBe(`${ORIGIN}/sign-in?sso=failed`);
    }
    const once = signedResponse(idp);
    await post(once);
    expect((await post(once)).headers.get("location")).toBe(`${ORIGIN}/sign-in?sso=failed`);
    expect(issued()).toHaveLength(1);
  });

  it("finishes a sign-in started from our sign-in page, on any server, and keeps a link request in an httpOnly cookie", async () => {
    const response = await start(new NextRequest(`${ORIGIN}/api/sso/saml/start?email=dev@acme.com&link=${"t".repeat(40)}`));
    const redirect = new URL(response.headers.get("location")!);
    expect(redirect.origin + redirect.pathname).toBe("https://idp.acme.com/sso");
    expect(response.headers.get("set-cookie")).toMatch(/uncoil_saml_link=t{40}; Path=\/api\/auth\/saml;.*Max-Age=600; HttpOnly/i);
    const request = inflateRawSync(Buffer.from(redirect.searchParams.get("SAMLRequest")!, "base64")).toString();
    // No required login method, so people who signed in to their provider with MFA or a passkey are not turned away.
    expect(request).not.toContain("RequestedAuthnContext");
    const requestId = /ID="([^"]+)"/.exec(request)![1];
    expect((await post(signedResponse(idp, undefined, requestId))).headers.get("location")).toMatch(/\/api\/auth\/saml\/finish\?code=/);
    // The request ID is used up, so the same answer cannot start a second session.
    expect((await post(signedResponse(idp, undefined, requestId))).headers.get("location")).toBe(`${ORIGIN}/sign-in?sso=failed`);
  });
});
