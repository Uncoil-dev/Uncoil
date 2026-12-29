"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { Monitor } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { MIN_PASSWORD_LENGTH } from "@/lib/password-rule";
import { EmailRows } from "@/components/dashboard/project-notifications";
import { SettingsBlock, SettingsLoading, SettingsPageFrame, SettingsRow, settingsButton, settingsField, settingsPrimary } from "@/components/dashboard/settings/settings-ui";
import { KeepAnchorRedirect } from "@/components/dashboard/settings/keep-anchor-redirect";
import { settingsHref } from "@/lib/settings-pages";
import { useSettingsProject } from "@/components/dashboard/settings/use-settings-project";
import { UserAvatar } from "@/components/dashboard/user-avatar";
import { cn } from "@/lib/utils";

type Note = { tone: "ok" | "error"; text: string } | null;

function Notice({ tone, children }: { tone: "ok" | "error"; children: ReactNode }) {
  return <p role={tone === "error" ? "alert" : "status"} className={cn("text-[13px]", tone === "ok" ? "text-[#5BE3A0]" : "text-[#FF8A8A]")}>{children}</p>;
}

/** Centre-crops a picked image to a small square and returns it as a data URL (a few KB, stored on the user). */
async function squareAvatar(file: File, size = 192): Promise<string> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot resize pictures.");
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close();
  const webp = canvas.toDataURL("image/webp", 0.82);
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
}

/** Name, picture and sign-in email. */
function Profile() {
  const { data: session, isPending } = authClient.useSession();
  const user = session?.user;
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [nameNote, setNameNote] = useState<Note>(null);
  const [pictureNote, setPictureNote] = useState<Note>(null);
  const shownName = name ?? user?.name ?? "";

  async function changePicture(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setPictureNote({ tone: "error", text: "Pick an image file (PNG, JPG or WebP)." });
      return;
    }
    setBusy(true);
    setPictureNote(null);
    try {
      const result = await authClient.updateUser({ image: await squareAvatar(file) });
      setPictureNote(result.error ? { tone: "error", text: result.error.message ?? "Could not save the picture." } : { tone: "ok", text: "Picture updated." });
    } catch {
      setPictureNote({ tone: "error", text: "That picture could not be read. Try another one." });
    }
    setBusy(false);
  }

  async function removePicture() {
    setBusy(true);
    setPictureNote(null);
    const result = await authClient.updateUser({ image: null });
    setBusy(false);
    setPictureNote(result.error ? { tone: "error", text: result.error.message ?? "Could not remove the picture." } : { tone: "ok", text: "Picture removed." });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNameNote(null);
    const result = await authClient.updateUser({ name: shownName.trim() });
    setBusy(false);
    setNameNote(result.error ? { tone: "error", text: result.error.message ?? "Could not save." } : { tone: "ok", text: "Saved." });
  }

  if (isPending) return <SettingsLoading />;

  return (
    <SettingsBlock id="profile" title="Profile">
      <SettingsRow name="Picture" text={pictureNote ? <Notice tone={pictureNote.tone}>{pictureNote.text}</Notice> : user?.image ? "Shown to people in your workspaces." : "Your pixel face, drawn from your account. Shown to people in your workspaces."}>
        <UserAvatar id={user?.id} image={user?.image} name={user?.name || user?.email || "You"} size={48} alt="Your profile picture" />
        <label className={cn(settingsButton, "cursor-pointer focus-within:border-[#F4D44D]", busy && "pointer-events-none opacity-50")}>
          {user?.image ? "Change photo" : "Upload photo"}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={busy} onChange={(e) => { void changePicture(e.target.files?.[0]); e.target.value = ""; }} />
        </label>
        {user?.image ? <button type="button" className={settingsButton} disabled={busy} onClick={() => void removePicture()}>Use pixel face</button> : null}
      </SettingsRow>
      <form onSubmit={save}>
        <SettingsRow name={<label htmlFor="account-name">Name</label>} text={nameNote ? <Notice tone={nameNote.tone}>{nameNote.text}</Notice> : undefined}>
          <input id="account-name" className={cn(settingsField, "w-60 max-[700px]:flex-1")} value={shownName} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Your name" />
          <button type="submit" className={settingsButton} disabled={busy || !shownName.trim() || shownName.trim() === (user?.name ?? "")}>{busy ? "Saving…" : "Save"}</button>
        </SettingsRow>
      </form>
      <SettingsRow name="Email" text={`${user?.emailVerified ? "Verified." : "Not verified yet."} To change it, contact support.`}>
        <span className="break-all font-mono text-[12.5px] text-[#C9CED6]">{user?.email}</span>
      </SettingsRow>
    </SettingsBlock>
  );
}

function Password() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (next.length < MIN_PASSWORD_LENGTH) return setNote({ tone: "error", text: `Use at least ${MIN_PASSWORD_LENGTH} characters.` });
    setBusy(true);
    setNote(null);
    const result = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
    setBusy(false);
    if (result.error) return setNote({ tone: "error", text: result.error.message ?? "Could not change password." });
    setCurrent("");
    setNext("");
    setOpen(false);
    setNote({ tone: "ok", text: "Password changed. Other devices were signed out." });
  }

  return (
    <div id="security" className="scroll-mt-4">
      <SettingsRow name="Password" text={note?.tone === "ok" ? <Notice tone="ok">{note.text}</Notice> : "Changing it signs you out everywhere else."}>
        {open ? null : <button type="button" className={settingsButton} onClick={() => { setOpen(true); setNote(null); }}>Change password</button>}
      </SettingsRow>
      {open ? (
        <form onSubmit={save} className="grid max-w-sm gap-4 px-4 pb-4 pt-1">
          <label className="grid gap-1.5 text-[12px] text-[#8B93A1]">
            Current password
            <input className={settingsField} type="password" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} />
          </label>
          <label className="grid gap-1.5 text-[12px] text-[#8B93A1]">
            New password
            <input className={settingsField} type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" className={settingsPrimary} disabled={busy || !current || !next}>{busy ? "Changing…" : "Change password"}</button>
            <button type="button" className={settingsButton} onClick={() => { setOpen(false); setCurrent(""); setNext(""); setNote(null); }}>Cancel</button>
          </div>
          {note ? <Notice tone={note.tone}>{note.text}</Notice> : null}
        </form>
      ) : null}
    </div>
  );
}

type SessionRow = { token: string; userAgent?: string | null; ipAddress?: string | null; createdAt: Date | string };

function describe(agent?: string | null) {
  if (!agent) return "Unknown device";
  const browser = /Edg\//.test(agent) ? "Edge" : /Chrome\//.test(agent) ? "Chrome" : /Firefox\//.test(agent) ? "Firefox" : /Safari\//.test(agent) ? "Safari" : "Browser";
  const os = /Windows/.test(agent) ? "Windows" : /Mac OS/.test(agent) ? "macOS" : /Android/.test(agent) ? "Android" : /iPhone|iPad/.test(agent) ? "iOS" : /Linux/.test(agent) ? "Linux" : "";
  return os ? `${browser} on ${os}` : browser;
}

/** Browsers and computers that are signed in now. */
function Devices() {
  const { data: session } = authClient.useSession();
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const result = await authClient.listSessions();
    if (result.error) return setError(result.error.message ?? "Could not load devices.");
    setRows(result.data as SessionRow[]);
  }, []);
  useEffect(() => {
    let cancelled = false;
    void authClient.listSessions().then((result) => {
      if (cancelled) return;
      if (result.error) setError(result.error.message ?? "Could not load devices.");
      else setRows(result.data as SessionRow[]);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const currentToken = session?.session?.token;

  async function revoke(token: string) {
    await authClient.revokeSession({ token });
    await load();
  }
  async function revokeOthers() {
    await authClient.revokeOtherSessions();
    await load();
  }

  return (
    <SettingsBlock
      id="sessions"
      title="Signed-in devices"
      action={rows && rows.length > 1 ? <button type="button" className={settingsButton} onClick={() => void revokeOthers()}>Sign out all other devices</button> : undefined}
    >
      {error ? <div className="p-4"><Notice tone="error">{error}</Notice></div> : null}
      {rows === null && !error ? <SettingsRow name="Loading…" /> : null}
      {(rows ?? []).map((row) => {
        const isCurrent = row.token === currentToken;
        return (
          <SettingsRow
            key={row.token}
            name={<span className="flex flex-wrap items-center gap-2"><Monitor className="size-4 text-[#8B93A1]" aria-hidden />{describe(row.userAgent)}{isCurrent ? <span className="border border-[#262C35] px-1.5 text-[11px] text-[#8B93A1]">This device</span> : null}</span>}
            text={`${row.ipAddress ? `${row.ipAddress}, ` : ""}signed in ${new Date(row.createdAt).toLocaleString()}`}
          >
            {isCurrent ? null : <button type="button" className={settingsButton} onClick={() => void revoke(row.token)}>Sign out</button>}
          </SettingsRow>
        );
      })}
    </SettingsBlock>
  );
}

/** Everything about the person: who they are, how they sign in and which emails they get. */
export function AccountBlocks() {
  return (
    <>
      <Profile />
      <SettingsBlock title="Sign-in"><Password /></SettingsBlock>
      <Devices />
      <SettingsBlock id="email" title="Emails and cookies">
        <EmailRows />
        <SettingsRow name="Cookies" text="Which cookies this browser may keep for Uncoil.">
          <button type="button" className={settingsButton} onClick={() => window.dispatchEvent(new Event("uncoil:open-consent"))}>Cookie and privacy choices</button>
        </SettingsRow>
      </SettingsBlock>
    </>
  );
}

/** Account at an address without a project: for people who have none yet, and for the tab addresses that emails link to. */
export function AccountSettings() {
  const tab = useSearchParams().get("tab");
  const { data: session } = authClient.useSession();
  const { projects, projectId } = useSettingsProject();

  // Emails link to one block, such as ?tab=email. The blocks above it grow while they load, so follow it for a moment.
  useEffect(() => {
    if (!tab || tab === "profile" || tab === "usage") return;
    const show = () => document.getElementById(tab)?.scrollIntoView({ block: "start" });
    show();
    const timers = [250, 1000].map((wait) => window.setTimeout(show, wait));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, [tab]);

  // Usage lives with billing now.
  if (tab === "usage") return projects ? <KeepAnchorRedirect to={settingsHref(projectId, "billing")} /> : <SettingsLoading />;

  return (
    <SettingsPageFrame title="Account" about={session?.user.name || session?.user.email} menuHref={projectId ? `/dashboard/${projectId}/settings` : "/dashboard"}>
      <AccountBlocks />
    </SettingsPageFrame>
  );
}
