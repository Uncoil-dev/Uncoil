"use client";

import { useState } from "react";
import { useAction, useMutation, useQuery } from "convex/react";
import { hashLoginCode } from "@/lib/login-code-hash";
import { ownOrigin } from "@/lib/regions";
import { api } from "../../../convex/_generated/api";
import { Button, Notice, card, cleanError, eyebrow, field, label } from "./settings-kit";

type Connection = { id: string; domain: string; entryPoint: string; idpIssuer: string; enabled: boolean; domainVerified: boolean; updatedAt: number } | null;

function CopyRow({ name, value }: { name: string; value: string }) {
  return <div className={label}>{name}
    <div className="flex gap-2"><input readOnly value={value} className={field} onFocus={(event) => event.currentTarget.select()} />
      <Button onClick={() => void navigator.clipboard?.writeText(value)}>Copy</Button></div>
  </div>;
}

/** The provider's three values. Keyed by the saved row, so it starts from what is saved each time that changes. */
function ProviderForm({ organizationId, connection }: { organizationId: string; connection: Connection }) {
  const save = useMutation(api.samlSso.setSaml);
  const remove = useMutation(api.samlSso.removeSaml);
  const [entryPoint, setEntryPoint] = useState(connection?.entryPoint ?? "");
  const [idpIssuer, setIdpIssuer] = useState(connection?.idpIssuer ?? "");
  const [certificate, setCertificate] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setProblem("");
    try { await action(); }
    catch (error) { setProblem(cleanError(error, "Could not save. Try again.")); }
    finally { setBusy(false); }
  }
  // Before the domain is proven, saving keeps it off; the DNS step below comes next.
  const submit = (enabled: boolean) => run(() => save({ organizationId, entryPoint, idpIssuer, certificate, enabled: enabled && (connection?.domainVerified ?? false) }));

  return <div className="grid content-start gap-3">
    <p className="font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">2. Paste what it gives back</p>
    <label className={label}>Sign-in URL<input className={field} value={entryPoint} onChange={(event) => setEntryPoint(event.target.value)} placeholder="https://acme.okta.com/app/…/sso/saml" /></label>
    <label className={label}>Issuer (entity ID)<input className={field} value={idpIssuer} onChange={(event) => setIdpIssuer(event.target.value)} placeholder="http://www.okta.com/exk…" /></label>
    <label className={label}>Signing certificate<textarea className={`${field} h-24 resize-y`} value={certificate} onChange={(event) => setCertificate(event.target.value)} placeholder={connection ? "Saved. Paste a new one to replace it." : "-----BEGIN CERTIFICATE-----"} /></label>
    <div className="flex flex-wrap gap-2">
      <Button tone="primary" disabled={busy} onClick={() => void submit(true)}>{connection?.enabled ? "Save" : connection?.domainVerified ? "Save and turn on" : "Save"}</Button>
      {connection?.enabled ? <Button disabled={busy} onClick={() => void submit(false)}>Turn off</Button> : null}
      {connection ? <Button tone="danger" disabled={busy} onClick={() => void run(() => remove({ organizationId }))}>Remove</Button> : null}
    </div>
    {problem ? <Notice text={problem} bad /> : null}
  </div>;
}

/** Step 3: prove the domain with a DNS TXT record, so nobody else can claim it. */
function DomainCheck({ organizationId, dns, verified }: { organizationId: string; dns: { host: string; value: string }; verified: boolean }) {
  const check = useAction(api.samlSso.checkDomain);
  const [state, setState] = useState<"idle" | "busy" | "missing">("idle");
  return <div className="mt-5 grid gap-3 border-t border-[#262C35] pt-5">
    <p className="font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">3. Prove you own the domain {verified ? <span className="ml-2 text-[#F4D44D]">Done</span> : null}</p>
    {verified ? null : <>
      <p className="text-[12px] leading-5 text-[#8B93A1]">Add this TXT record where your domain&apos;s DNS lives, then check it. Company sign-in can only be turned on after this.</p>
      <div className="grid gap-3 lg:grid-cols-2"><CopyRow name="TXT record name" value={dns.host} /><CopyRow name="TXT record value" value={dns.value} /></div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={state === "busy"} onClick={() => { setState("busy"); void check({ organizationId }).then((r) => setState(r.verified ? "idle" : "missing"), () => setState("missing")); }}>{state === "busy" ? "Checking…" : "Check DNS"}</Button>
        {state === "missing" ? <span className="text-[12px] text-[#8B93A1]">Not found yet. DNS changes can take a few minutes.</span> : null}
      </div>
    </>}
  </div>;
}

/** For anyone in the workspace whose email is on the company domain: link the account they already have. */
export function SamlLink({ organizationId }: { organizationId: string }) {
  const mine = useQuery(api.samlSso.myLink, { organizationId });
  const ask = useMutation(api.samlSso.createLinkIntent);
  const [busy, setBusy] = useState(false);
  if (!mine) return null;

  async function link() {
    if (!mine) return;
    setBusy(true);
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    const token = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    await ask({ organizationId, tokenHash: await hashLoginCode(token) });
    const start = new URL("/api/sso/saml/start", window.location.origin);
    start.searchParams.set("email", mine.email);
    start.searchParams.set("link", token);
    window.location.assign(start);
  }

  return <section className={`${card} flex flex-wrap items-center justify-between gap-4 p-5`} aria-label="Your company sign-in">
    <p className="text-[13px] text-[#8B93A1]">{mine.linked ? "Your account signs in with company sign-in." : "Your workspace uses company sign-in. Link your account once to use it."}</p>
    {mine.linked ? <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4D44D]">Linked</span> : <Button tone="primary" disabled={busy} onClick={() => void link()}>{busy ? "Opening…" : "Link company sign-in"}</Button>}
  </section>;
}

/** Owner setup for company sign-in (SAML): our two addresses for the identity provider, its three values back, and the DNS proof. */
export function SamlSetting({ organizationId }: { organizationId: string }) {
  const current = useQuery(api.samlSso.getSaml, { organizationId });
  // Nothing renders before the query answers, which only happens in the browser.
  if (!current) return null;
  const origin = window.location.origin;
  const connection = current.connection;

  return <section className={`${card} p-6`} aria-label="Company sign-in">
    <p className={eyebrow}>Company sign-in (SAML)</p>
    <p className="mt-3 max-w-2xl text-[13px] leading-6 text-[#8B93A1]">
      {current.domain ? <>People with an <strong className="font-mono text-[#E6E9EE]">@{current.domain}</strong> email sign in through your identity provider (Okta, Microsoft Entra, Google Workspace and others). New people get a member seat on first sign-in, while you have free seats.</> : current.reason}
    </p>
    {current.domain && !current.planAllows && !connection?.enabled ? <p className="mt-3 border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[11px] text-[#E6E9EE]">{ownOrigin() ? "Not included on a self-hosted copy." : "Comes with the Team plan. You can fill it in now and turn it on after upgrading."}</p> : null}
    {current.domain ? <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <div className="grid content-start gap-3">
        <p className="font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">1. Give your provider these</p>
        <CopyRow name="Single sign-on URL (ACS)" value={`${origin}/api/sso/saml/acs`} />
        <CopyRow name="Audience / entity ID" value={`${origin}/api/sso/saml/metadata`} />
        <p className="text-[12px] leading-5 text-[#8B93A1]">Send the email as an attribute named <code className="font-mono text-[#E6E9EE]">email</code>, or as the name ID.</p>
        {connection ? <>
          <CopyRow name="Default relay state" value={connection.id} />
          <p className="text-[12px] leading-5 text-[#8B93A1]">Set this as the default relay state so people can also start from your provider&apos;s app dashboard (Okta dashboard, Microsoft My Apps).</p>
        </> : null}
      </div>
      <ProviderForm key={connection?.updatedAt ?? "new"} organizationId={organizationId} connection={connection} />
    </div> : null}
    {connection && current.dns ? <DomainCheck organizationId={organizationId} dns={current.dns} verified={connection.domainVerified} /> : null}
    {connection?.enabled ? <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4D44D]">On for @{connection.domain}</p> : null}
  </section>;
}
