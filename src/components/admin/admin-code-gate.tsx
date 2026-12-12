"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { useAction, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { BrandLogo } from "@/components/brand-logo";
import { qrPath } from "./setup-qr";

type Reason = "locked" | "not_set_up" | "wrong_code";
const reasons: Record<Reason, string> = {
  wrong_code: "That code is wrong. Codes change every 30 seconds, so try the newest one.",
  locked: "Too many wrong codes. Code entry is locked for 15 minutes.",
  not_set_up: "The code is not set up for this account yet.",
};

/** Admin pages open only after the authenticator code is passed in this sign-in (the backend enforces the same rule). */
export function AdminCodeGate({ children }: { children: ReactNode }) {
  const access = useQuery(api.admin.access, {});
  const status = useQuery(api.adminTwoStep.status, access?.allowed && !access.passed ? {} : "skip");
  const startSetup = useAction(api.adminTwoStep.startSetup);
  const verify = useAction(api.adminTwoStep.verify);
  const [setupKey, setSetupKey] = useState<{ secret: string; url: string } | null>(null);
  if (access === undefined) return <Shell><p className="text-sm text-[#eceae3]/60">Checking access…</p></Shell>;
  if (!access.allowed) return <Shell><p className="text-sm">This account has no admin access.</p></Shell>;
  if (access.passed) return <>{children}</>;
  if (status === undefined) return <Shell><p className="text-sm text-[#eceae3]/60">Checking access…</p></Shell>;
  return (
    <AdminCodeView
      enrolled={status.enrolled}
      setupKey={setupKey}
      onShowKey={async () => setSetupKey(await startSetup({}))}
      onSubmit={async (code) => (await verify({ code })).reason ?? null}
    />
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-screen items-start justify-center bg-[#090909] px-4 pt-[12vh] font-sans text-[#eceae3]">
      <div className="w-full max-w-[420px] border border-[#eceae3]/15 bg-[#111111]">
        <div className="flex items-center justify-between border-b border-[#eceae3]/15 px-5 py-3">
          <BrandLogo className="h-[22px] w-[118px]" />
          <span className="whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.2em] text-[#eceae3]/55">Admin</span>
        </div>
        <div className="px-5 py-5">
          {children}
          <a href="https://www.uncoil.dev" className="mt-5 inline-block font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/60 hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">
            ← Back
          </a>
        </div>
      </div>
    </main>
  );
}

export function AdminCodeView({ enrolled, setupKey, onShowKey, onSubmit, initialError = null }: {
  enrolled: boolean;
  setupKey: { secret: string; url: string } | null;
  onShowKey: () => Promise<void>;
  onSubmit: (code: string) => Promise<Reason | null>;
  initialError?: Reason | null;
}) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Reason | null>(initialError);
  const [copied, setCopied] = useState(false);
  const ready = /^\d{6}$/.test(code);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(await onSubmit(code).catch(() => "wrong_code" as const));
    setBusy(false);
    setCode("");
  }

  const form = (
    <form onSubmit={submit} className="mt-4">
      <label htmlFor="admin-code" className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#eceae3]/60">6-digit code</label>
      <div className="mt-1.5 flex gap-2">
        <input id="admin-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          inputMode="numeric" autoComplete="one-time-code" autoFocus={enrolled} placeholder="000000" aria-invalid={!!error} aria-describedby={error ? "admin-code-error" : undefined}
          className="min-w-0 flex-1 border border-[#eceae3]/25 bg-[#090909] px-3 py-2 font-mono text-lg tracking-[0.3em] outline-none placeholder:text-[#eceae3]/25 focus-visible:border-[#f4d44d] focus-visible:ring-1 focus-visible:ring-[#f4d44d]" />
        <button type="submit" disabled={!ready || busy}
          className="bg-[#f4d44d] px-4 font-mono text-[11px] uppercase tracking-wider text-[#090909] hover:bg-[#fff4b5] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] disabled:opacity-40">
          {busy ? "Checking…" : "Open admin"}
        </button>
      </div>
      {error ? <p id="admin-code-error" role="alert" className="mt-2 border-l-2 border-[#f4d44d] bg-[#f4d44d]/10 px-2 py-1.5 text-[13px]">{reasons[error]}</p> : null}
    </form>
  );

  if (enrolled) {
    return (
      <Shell>
        <h1 className="text-lg font-semibold">Enter your admin code</h1>
        <p className="mt-1 text-[13px] leading-5 text-[#eceae3]/65">Open your authenticator app and type the code shown for Uncoil admin. You stay in for 12 hours on this sign-in.</p>
        {form}
        <p className="mt-4 border-t border-[#eceae3]/10 pt-3 text-[12px] text-[#eceae3]/55">Lost your phone? Reset the code from the backend dashboard, then set it up again.</p>
      </Shell>
    );
  }

  const grouped = setupKey?.secret.match(/.{1,4}/g)?.join(" ");
  return (
    <Shell>
      <h1 className="text-lg font-semibold">Set up your admin code</h1>
      <p className="mt-1 text-[13px] leading-5 text-[#eceae3]/65">Admin needs a code from an authenticator app on top of sign-in. This takes a minute, once.</p>
      <ol className="mt-4 space-y-4 text-[13px] leading-5">
        <li className="flex gap-3">
          <span className="font-mono text-[11px] text-[#eceae3]/50">1</span>
          <span>Open an authenticator app on your phone, like Google Authenticator, Microsoft Authenticator or 1Password.</span>
        </li>
        <li className="flex gap-3">
          <span className="font-mono text-[11px] text-[#eceae3]/50">2</span>
          <div className="min-w-0 flex-1">
            <span>Scan this code with the app, or add the setup key by hand.</span>
            {setupKey ? (
              <div className="mt-2 border border-[#eceae3]/15 bg-[#090909] p-3">
                <SetupQr url={setupKey.url} />
                <p className="mt-3 text-[12px] text-[#eceae3]/60">Can&apos;t scan? Type this key into the app:</p>
                <code className="mt-1 block break-words font-mono text-[12px] tracking-wider text-[#eceae3]/80">{grouped}</code>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={() => navigator.clipboard.writeText(setupKey.secret).then(() => setCopied(true))}
                    className="border border-[#eceae3]/30 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider hover:bg-[#eceae3]/10 focus-visible:outline-2 focus-visible:outline-[#f4d44d]">
                    {copied ? "Copied" : "Copy key"}
                  </button>
                  <a href={setupKey.url} className="border border-[#eceae3]/30 px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider hover:bg-[#eceae3]/10 focus-visible:outline-2 focus-visible:outline-[#f4d44d]">
                    Open in app (phone)
                  </a>
                </div>
                <p className="mt-2 text-[12px] text-[#eceae3]/60">Shown once. Keep it only in your app.</p>
              </div>
            ) : (
              <button type="button" onClick={() => void onShowKey()}
                className="mt-2 block border border-[#eceae3]/60 px-3 py-1.5 font-mono text-[11px] uppercase tracking-wider hover:bg-[#eceae3] hover:text-[#090909] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d]">
                Show setup key
              </button>
            )}
          </div>
        </li>
        <li className="flex gap-3">
          <span className="font-mono text-[11px] text-[#eceae3]/50">3</span>
          <div className="min-w-0 flex-1">
            <span>Type the code your app shows.</span>
            {setupKey ? form : null}
          </div>
        </li>
      </ol>
    </Shell>
  );
}

function SetupQr({ url }: { url: string }) {
  const { path, size } = qrPath(url);
  return (
    <svg viewBox={`-2 -2 ${size + 4} ${size + 4}`} role="img" aria-label="QR code for your authenticator app"
      shapeRendering="crispEdges" className="mx-auto block h-44 w-44 max-w-full bg-[#eceae3]">
      <path d={path} fill="#090909" />
    </svg>
  );
}
