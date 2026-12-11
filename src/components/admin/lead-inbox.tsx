"use client";
import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import { abs, ago, pill } from "./admin-ui";

type LeadStatus = "new" | "contacted" | "qualified" | "converted" | "closed" | "spam";
const views = [
  { id: "new", label: "New", has: (s: LeadStatus) => s === "new" },
  { id: "waiting", label: "Waiting on them", has: (s: LeadStatus) => s === "contacted" || s === "qualified" },
  { id: "spam", label: "Spam", has: (s: LeadStatus) => s === "spam" },
  { id: "all", label: "All", has: (s: LeadStatus) => s !== "spam" },
] as const;
const actions: { status: LeadStatus; label: string }[] = [
  { status: "contacted", label: "Mark replied" },
  { status: "qualified", label: "Good fit" },
  { status: "converted", label: "Became customer" },
  { status: "closed", label: "Close" },
  { status: "spam", label: "Spam" },
];
const statusTone = (s: LeadStatus) => (s === "new" ? "warn" : s === "converted" ? "ok" : "mute");
const btn = "h-9 border border-[#eceae3]/30 px-3 font-mono text-[11px] uppercase tracking-wider focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f4d44d] disabled:opacity-40";

/** Lead inbox: a list on the left, one person on the right. Every change goes through the admin audit log. */
export function LeadInbox() {
  const leads = useQuery(api.leads.list, {});
  const update = useMutation(api.leads.updateStatus);
  const addNote = useMutation(api.leads.addNote);
  const [view, setView] = useState<(typeof views)[number]["id"]>("new");
  const [openId, setOpenId] = useState<Id<"leadSubmissions"> | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const notes = useQuery(api.leads.listNotes, openId ? { leadId: openId } : "skip");

  if (leads === undefined) return <p className="text-[13px] text-[#eceae3]/60">Loading leads…</p>;
  const current = views.find((v) => v.id === view)!;
  const shown = leads.filter((l) => current.has(l.status as LeadStatus));
  const open = leads.find((l) => l._id === openId) ?? shown[0];

  async function run(work: () => Promise<unknown>, failure: string) {
    setBusy(true); setError("");
    try { await work(); } catch { setError(failure); } finally { setBusy(false); }
  }

  return (
    <div className="border border-[#eceae3]/15 bg-[#111111] text-[#eceae3]">
      <div role="tablist" aria-label="Lead views" className="flex flex-wrap border-b border-[#eceae3]/15">
        {views.map((v) => {
          const count = leads.filter((l) => v.has(l.status as LeadStatus)).length;
          return (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} onClick={() => { setView(v.id); setOpenId(null); }}
              className={`px-4 py-2.5 font-mono text-[11px] uppercase tracking-wider ${view === v.id ? "bg-[#eceae3] text-[#090909]" : "text-[#eceae3]/70 hover:bg-[#eceae3]/10 hover:text-[#eceae3]"}`}>
              {v.label} <span className="opacity-60">{count}</span>
            </button>
          );
        })}
      </div>
      {error ? <p role="alert" className="border-b border-[#eceae3]/15 bg-[#f4d44d] px-4 py-2 text-[13px] text-[#090909]">{error}</p> : null}
      <div className="grid min-h-[480px] md:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        <ul className="max-h-[70vh] overflow-y-auto border-b border-[#eceae3]/15 md:border-b-0 md:border-r" aria-label={`${current.label} leads`}>
          {shown.map((l) => (
            <li key={l._id}>
              <button type="button" onClick={() => setOpenId(l._id)} aria-current={open?._id === l._id ? "true" : undefined}
                className={`block w-full border-b border-[#eceae3]/10 px-4 py-3 text-left ${open?._id === l._id ? "bg-[#eceae3]/10 shadow-[inset_2px_0_0_#f4d44d]" : "hover:bg-[#eceae3]/5"}`}>
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-[14px] font-medium">{l.name}{l.company ? <span className="font-normal text-[#eceae3]/55"> · {l.company}</span> : null}</span>
                  <span className="shrink-0 font-mono text-[11px] text-[#eceae3]/55" title={abs(l.createdAt)}>{ago(l.createdAt)}</span>
                </span>
                <span className="mt-1 line-clamp-2 block text-[13px] text-[#eceae3]/70">{l.message || l.intent}</span>
                <span className="mt-1.5 flex flex-wrap gap-1.5">{pill(l.status, statusTone(l.status as LeadStatus))}{l.spamLikely && l.status !== "spam" ? pill("looks like spam", "mute") : null}<span className="font-mono text-[11px] text-[#eceae3]/50">{l.sourcePath}</span></span>
              </button>
            </li>
          ))}
          {shown.length === 0 ? <li className="px-4 py-10 text-center text-[13px] text-[#eceae3]/55">Nothing here.</li> : null}
        </ul>
        {open ? (
          <article className="min-w-0 p-5 lg:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-[20px] font-semibold">{open.name}</h2>
                <p className="mt-1 break-all font-mono text-[13px]">{open.email}</p>
              </div>
              {pill(open.status, statusTone(open.status as LeadStatus))}
            </div>
            <dl className="mt-4 grid grid-cols-[110px_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
              {([["Company", open.company], ["Wants", open.intent], ["Role", open.role], ["Use case", open.useCase], ["Stack", open.stack], ["Best time", open.preferredTime], ["From page", `${open.sourcePath}${open.campaign ? ` · ${open.campaign}` : ""}`], ["Received", abs(open.createdAt)], ["Email to us", open.internalEmailStatus ?? "not tracked"]] as const)
                .filter(([, value]) => value).map(([label, value]) => (
                  <div key={label} className="contents"><dt className="font-mono text-[11px] uppercase tracking-wider text-[#eceae3]/55">{label}</dt><dd className="break-words">{value}</dd></div>
                ))}
            </dl>
            <p className="mt-4 whitespace-pre-wrap border-l-2 border-[#f4d44d] bg-[#090909] px-4 py-3 text-[14px] leading-6">{open.message || "No message."}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <a className={`${btn} inline-flex items-center border-[#f4d44d] bg-[#f4d44d] text-[#090909] hover:bg-[#fff4b5]`}
                href={`mailto:${open.email}?subject=${encodeURIComponent("Re: your note to Uncoil")}`}>Reply by email</a>
              {actions.filter((a) => a.status !== open.status).map((a) => (
                <button key={a.status} type="button" disabled={busy} className={`${btn} hover:bg-[#eceae3]/10`}
                  onClick={() => void run(() => update({ leadId: open._id, status: a.status, assignedTo: open.assignedTo }), "That change was not saved. Try again.")}>{a.label}</button>
              ))}
            </div>
            <section className="mt-6" aria-label="Notes">
              <h3 className="font-mono text-[11px] uppercase tracking-wider text-[#eceae3]/55">Notes (only admins see these)</h3>
              <form className="mt-2 flex gap-2" onSubmit={(e) => { e.preventDefault(); const body = note.trim(); if (!body) return; void run(async () => { await addNote({ leadId: open._id, body }); setNote(""); }, "That note was not saved. Try again."); }}>
                <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What happened, what's next" aria-label="New note"
                  className="h-9 min-w-0 flex-1 border border-[#eceae3]/25 bg-[#090909] px-3 text-[14px] placeholder:text-[#eceae3]/35 focus:border-[#f4d44d] focus:outline-none" />
                <button type="submit" disabled={busy || !note.trim()} className={`${btn} hover:bg-[#eceae3]/10`}>Add</button>
              </form>
              <ul className="mt-3 space-y-2">
                {notes?.map((n) => <li key={n._id} className="text-[13px]"><span className="font-mono text-[11px] text-[#eceae3]/55">{n.author} · {ago(n.createdAt)}</span><p className="whitespace-pre-wrap">{n.body}</p></li>)}
                {notes && notes.length === 0 ? <li className="text-[13px] text-[#eceae3]/55">No notes yet.</li> : null}
              </ul>
            </section>
          </article>
        ) : <p className="p-10 text-center text-[13px] text-[#eceae3]/55">Pick a lead on the left.</p>}
      </div>
    </div>
  );
}
