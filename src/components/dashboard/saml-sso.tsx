"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import { Button, Notice, card, cleanError, eyebrow, field, label } from "./settings-kit";

type Connection = { domain: string; entryPoint: string; idpIssuer: string; enabled: boolean; updatedAt: number } | null;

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
  const submit = (enabled: boolean) => run(() => save({ organizationId, entryPoint, idpIssuer, certificate, enabled }));

  return <div className="grid content-start gap-3">
    <p className="font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">2. Paste what it gives back</p>
    <label className={label}>Sign-in URL<input className={field} value={entryPoint} onChange={(event) => setEntryPoint(event.target.value)} placeholder="https://acme.okta.com/app/…/sso/saml" /></label>
    <label className={label}>Issuer (entity ID)<input className={field} value={idpIssuer} onChange={(event) => setIdpIssuer(event.target.value)} placeholder="http://www.okta.com/exk…" /></label>
    <label className={label}>Signing certificate<textarea className={`${field} h-24 resize-y`} value={certificate} onChange={(event) => setCertificate(event.target.value)} placeholder={connection ? "Saved. Paste a new one to replace it." : "-----BEGIN CERTIFICATE-----"} /></label>
    <div className="flex flex-wrap gap-2">
      <Button tone="primary" disabled={busy} onClick={() => void submit(true)}>{connection?.enabled ? "Save" : "Save and turn on"}</Button>
      {connection?.enabled ? <Button disabled={busy} onClick={() => void submit(false)}>Turn off</Button> : null}
      {connection ? <Button tone="danger" disabled={busy} onClick={() => void run(() => remove({ organizationId }))}>Remove</Button> : null}
    </div>
    {problem ? <Notice text={problem} bad /> : null}
  </div>;
}

/** Admin setup for company sign-in (SAML): our two addresses to give the identity provider, and its three values back. */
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
    {current.domain && !current.planAllows && !connection?.enabled ? <p className="mt-3 border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[11px] text-[#E6E9EE]">Comes with the Team plan. You can fill it in now and turn it on after upgrading.</p> : null}
    {current.domain ? <div className="mt-5 grid gap-5 lg:grid-cols-2">
      <div className="grid content-start gap-3">
        <p className="font-mono text-[11px] uppercase tracking-widest text-[#E6E9EE]">1. Give your provider these</p>
        <CopyRow name="Single sign-on URL (ACS)" value={`${origin}/api/sso/saml/acs`} />
        <CopyRow name="Audience / entity ID" value={`${origin}/api/sso/saml/metadata`} />
        <p className="text-[12px] leading-5 text-[#8B93A1]">Send the email as an attribute named <code className="font-mono text-[#E6E9EE]">email</code>, or as the name ID.</p>
      </div>
      <ProviderForm key={connection?.updatedAt ?? "new"} organizationId={organizationId} connection={connection} />
    </div> : null}
    {connection?.enabled ? <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-[#F4D44D]">On for @{connection.domain}</p> : null}
  </section>;
}
