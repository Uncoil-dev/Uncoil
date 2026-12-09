import { Reveal } from "@/components/marketing/landing/reveal";
import { BACKUP_DAYS, dataLocations, retentionRows } from "@/lib/data-locations";

const badge = {
  yes: { label: "EU", cls: "bg-[#090909] text-[#eceae3]" },
  own: { label: "Our server", cls: "border-2 border-[#090909]" },
  no: { label: "Outside EU", cls: "bg-[#f4d44d] text-[#090909] shadow-[3px_3px_0_0_#090909]" },
} as const;

/** Every kind of stored data, where it sits, and whether that place is in the EU. */
export function DataLedger() {
  return (
    <div className="border-y-2 border-[#090909]">
      <div className="hidden grid-cols-[1.1fr_1fr_1fr_auto] gap-6 border-b-2 border-[#090909] py-3 font-mono text-[10px] uppercase tracking-[0.16em] opacity-60 md:grid">
        <span>Data</span><span>Held by</span><span>Place</span><span className="w-28 text-right">Status</span>
      </div>
      <ul>
        {dataLocations.map((row, i) => (
          <Reveal as="li" key={row.what} delay={i * 0.05} className="grid gap-2 transition-colors px-3 hover:bg-[#090909] hover:text-[#eceae3] border-b border-[#090909]/30 py-5 last:border-b-0 md:grid-cols-[1.1fr_1fr_1fr_auto] md:items-start md:gap-6">
              <div>
                <p className="font-pixel text-2xl leading-none tracking-[-0.05em]">{row.what}</p>
                <p className="mt-2 max-w-sm text-sm leading-6 opacity-70">{row.note}</p>
              </div>
              <p className="font-mono text-sm ">{row.where}</p>
              <p className="font-mono text-sm opacity-75">{row.place}</p>
              <span className={`w-fit justify-self-start px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.14em] md:w-28 md:justify-self-end md:text-center ${badge[row.eu].cls}`}>{badge[row.eu].label}</span>
            </Reveal>
        ))}
      </ul>
    </div>
  );
}

const steps = [
  ["Download", "Settings, then Data. One JSON file with every trace, step, score, alert, comment, prompt and dataset. API keys, billing details and webhook addresses are left out."],
  ["Delete", "Type the project name and the word DELETE. Trace storage is cleared first. If that fails, nothing is deleted and you can retry. Then every project record is removed and the API key stops working."],
  ["One person", "When one of your users asks to be erased, find their runs by end user id or session id in project settings, check the count, and confirm. Every run they appear in goes, kept runs too, and the audit log notes it without storing the id. Copies you saved to datasets stay until you remove them."],
  ["Backups roll off", `Backups are not kept past ${BACKUP_DAYS} days, so deleted data is fully gone from them within ${BACKUP_DAYS} days.`],
  ["Whole account", "Email privacy@uncoil.dev and we delete your account data. Stripe keeps billing records under its own rules."],
] as const;

export function DeletionPromise() {
  return (
    <>
      <ol className="grid gap-4 md:grid-cols-4">
        {steps.map(([title, body], i) => (
          <Reveal as="li" key={title} delay={i * 0.08} className={`flex h-full gap-10 md:min-h-[260px] flex-col justify-between border-2 p-6 transition-colors duration-200 ${i === 1 ? "border-[#f4d44d] bg-[#f4d44d] text-[#090909] shadow-[6px_6px_0_0_#eceae3]" : "border-[#eceae3] hover:bg-[#eceae3] hover:text-[#090909]"}`}>
              <span className="font-pixel text-6xl leading-none">0{i + 1}</span>
              <div>
                <h3 className="font-pixel text-3xl leading-none tracking-[-0.05em]">{title}</h3>
                <p className="mt-3 text-sm leading-6 opacity-80">{body}</p>
              </div>
            </Reveal>
        ))}
      </ol>
      <div className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-3 font-mono text-[11px] uppercase tracking-[0.14em] opacity-80">
        <span>Automatic clean-up, every day:</span>
        {retentionRows.map(([plan, days]) => (
          <span key={plan} className="border-2 border-[#eceae3]/60 px-2.5 py-1">{plan} {days} days</span>
        ))}
      </div>
    </>
  );
}
