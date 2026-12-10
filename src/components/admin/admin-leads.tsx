import { Table, abs, ago, dim, pill } from "./admin-ui";

export type AdminLead = {
  id: string; name: string; email: string; company: string | null; intent: string; message: string | null;
  status: string; source: string; emailStatus: string | null; createdAt: number;
};

/** Every lead in full: who (with a reply link), what they wrote, where from, and whether its email reached the inbox. */
export function LeadsTable({ leads, q }: { leads: AdminLead[]; q: string }) {
  const rows = leads
    .filter((l) => !q || `${l.name} ${l.email} ${l.company ?? ""} ${l.intent} ${l.message ?? ""}`.toLowerCase().includes(q))
    .map((l) => [
      <span key="who" className="block min-w-[12rem]">
        <span className="block font-medium">{l.name}</span>
        <a href={`mailto:${l.email}`} className="underline underline-offset-2">{l.email}</a>
        {l.company ? <span className="block text-[#090909]/55">{l.company}</span> : null}
      </span>,
      <span key="msg" className="block max-w-xl whitespace-pre-wrap">{l.message ?? "—"}</span>,
      pill(l.status, l.status === "new" ? "warn" : "mute"),
      l.emailStatus === "failed" ? pill("not emailed", "bad") : dim(l.emailStatus === "sent" ? "emailed" : "—"),
      <span key="from">{dim(l.intent)}<span className="block">{dim(l.source)}</span></span>,
      <span key="t" title={abs(l.createdAt)}>{dim(ago(l.createdAt))}</span>,
    ]);
  return <Table head={["From", "Message", "Status", "Inbox", "Page", "Received"]} rows={rows} empty="No leads match." />;
}
