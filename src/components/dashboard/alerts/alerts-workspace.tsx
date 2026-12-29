"use client";

import { PageTitle } from "@/components/dashboard/page-title";
import { useMemo, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../../../convex/_generated/api";
import type { Id } from "../../../../convex/_generated/dataModel";
import { useRefreshedQuery } from "@/hooks/use-refreshed-query";
import { authClient } from "@/lib/auth-client";
import { useAuthIdentity } from "@/components/auth/auth-identity-context";
import { accountKey } from "@/lib/account-storage";
import { relativeTime } from "@/components/dashboard/tracing/format";
import { AlertChart } from "./alert-chart";
import { RoleNote, useProjectAccess } from "../project-access";
import { UpgradePrompt } from "../upgrade-prompt";
import { useMonthlyUsage } from "@/hooks/use-monthly-usage";
import { AlertRuleForm } from "./alert-rule-form";
import { METRICS, sendsErrors } from "./alert-metrics";
import { DeliveryLine, SendTest } from "./delivery-status";
import { lastFiredLabel } from "./alert-history-view";
import { QuietHoursBar } from "./quiet-hours-bar";
import { EmptyState } from "../empty/empty-state";
import { SampleAlertRules } from "../empty/samples";

type Status = "all" | "firing" | "ok" | "paused";
type View = "cards" | "list";
const VIEW_KEY = "uncoil.alerts.view";

type SavedView = { name: string; status: Status; tag: string | null; query: string };
const SAVED_KEY = "uncoil.alerts.savedViews";
let savedCache: { raw: string | null; value: SavedView[] } = { raw: null, value: [] };
/** The filters this account saved under a name. */
export function readSaved(account: string | undefined): SavedView[] {
  if (!account) return EMPTY_SAVED;
  try {
    const raw = window.localStorage.getItem(accountKey(SAVED_KEY, account));
    if (raw === savedCache.raw) return savedCache.value;
    const parsed = raw ? (JSON.parse(raw) as SavedView[]) : [];
    savedCache = { raw, value: Array.isArray(parsed) ? parsed.filter((v) => v && typeof v.name === "string") : [] };
    return savedCache.value;
  } catch { return savedCache.value; }
}
const EMPTY_SAVED: SavedView[] = [];

export type RuleFilters = { status: Status; tag: string | null; query: string };
export const NO_FILTERS: RuleFilters = { status: "all", tag: null, query: "" };

type Filterable = { status: Exclude<Status, "all">; tags?: string[]; name: string; environment?: string | null };
export function filterRules<T extends Filterable>(rules: T[], { status, tag, query }: RuleFilters): T[] {
  const needle = query.trim().toLowerCase();
  return rules.filter((rule) => (status === "all" || rule.status === status) && (!tag || (rule.tags ?? []).includes(tag)) && (!needle || `${rule.name} ${rule.environment ?? ""}`.toLowerCase().includes(needle)));
}

export function NoRulesMatch({ onClear }: { onClear: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3 p-6 text-[#8B93A1]">
      <p>No rules match these filters.</p>
      <button type="button" onClick={onClear} className="h-7 border border-[#262C35] px-2.5 text-[12px] text-[#E6E9EE] hover:border-[#4A5260]">Clear filters</button>
    </div>
  );
}

const COLORS = { firing: "#FF6B6B", ok: "#5BE3A0", paused: "#6B7380" } as const;

const viewListeners = new Set<() => void>();
function readView(): View {
  try { return window.localStorage.getItem(VIEW_KEY) === "list" ? "list" : "cards"; } catch { return "cards"; }
}
function subscribeView(listener: () => void) {
  viewListeners.add(listener);
  return () => { viewListeners.delete(listener); };
}

export function AlertsWorkspace({ projectId, startCreating = false }: { projectId: string; startCreating?: boolean }) {
  // The history is small, so it stays live and reloads the rest at once when a rule fires or recovers.
  const fired = useQuery(api.alertRules.history, { projectId: projectId as Id<"projects"> });
  const { data, refresh } = useRefreshedQuery(api.alertRules.overview, { projectId: projectId as Id<"projects"> }, [projectId], fired?.items.filter((item) => item.ruleId).map((item) => [item._id, item.state]));
  const setEnabled = useMutation(api.alertRules.setEnabled);
  const setTags = useMutation(api.alertRules.setTags);
  const setIncludeError = useMutation(api.alertRules.setIncludeError);
  const remove = useMutation(api.alertRules.remove);
  const snooze = useMutation(api.alertRules.snooze);
  const { data: session } = authClient.useSession();
  const account = useAuthIdentity()?.split(":")[0];
  const [status, setStatus] = useState<Status>("all");
  const stored = useSyncExternalStore(subscribeView, readView, () => "cards" as View);
  const [chosen, setChosen] = useState<View | null>(null);
  const view = chosen ?? stored;
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState<string | null>(null);
  const saved = useSyncExternalStore(subscribeView, () => readSaved(account), () => EMPTY_SAVED);
  const [naming, setNaming] = useState(false);
  const [viewName, setViewName] = useState("");

  function writeSaved(next: SavedView[]) {
    if (!account) return;
    try { window.localStorage.setItem(accountKey(SAVED_KEY, account), JSON.stringify(next)); } catch { /* storage unavailable */ }
    viewListeners.forEach((listener) => listener());
  }
  function saveView() {
    const name = viewName.trim().slice(0, 40);
    if (!name) return;
    writeSaved([...saved.filter((v) => v.name !== name), { name, status, tag, query }].slice(-12));
    setNaming(false);
    setViewName("");
  }
  function applyView(view: SavedView) { setStatus(view.status); setTag(view.tag); setQuery(view.query); }
  const isFiltered = status !== "all" || tag !== null || query.trim() !== "";
  const [creating, setCreating] = useState(startCreating);
  // A link such as view=create opens the form only for people whose rule the server would save.
  const { canChange, known } = useProjectAccess(projectId);
  const needsPlan = creating && canChange && data?.planTier === "free";
  const trialAvailable = useMonthlyUsage(projectId, needsPlan)?.trialAvailable ?? false;
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);

  function chooseView(next: View) {
    setChosen(next);
    try { window.localStorage.setItem(VIEW_KEY, next); } catch { /* storage unavailable */ }
    viewListeners.forEach((listener) => listener());
  }

  const rules = useMemo(() => (data?.rules ?? []).map((rule) => ({ ...rule, status: (!rule.enabled ? "paused" : rule.state === "firing" ? "firing" : "ok") as Exclude<Status, "all"> })), [data]);
  const allTags = [...new Set(rules.flatMap((rule) => rule.tags ?? []))].sort();
  const counts = { all: rules.length, firing: rules.filter((r) => r.status === "firing").length, ok: rules.filter((r) => r.status === "ok").length, paused: rules.filter((r) => r.status === "paused").length };
  const visible = filterRules(rules, { status, tag, query });
  function clearFilters() { setStatus(NO_FILTERS.status); setTag(NO_FILTERS.tag); setQuery(NO_FILTERS.query); }
  const firing = rules.filter((r) => r.status === "firing");

  const chip = (value: Status, label: string) => (
    <button key={value} type="button" aria-pressed={status === value} onClick={() => setStatus(value)} className={`h-7 border px-2.5 text-[12px] ${status === value ? "border-[#F4D44D] text-[#F4D44D]" : "border-[#262C35] text-[#8B93A1] hover:text-[#E6E9EE]"}`}>{label} {counts[value]}</button>
  );

  return (
    <div className="flex min-h-svh flex-col bg-[#0B0D10] font-[family-name:var(--font-geist-sans)] text-[13px] text-[#E6E9EE]">
      <header className="flex flex-wrap items-center gap-2 border-b border-[#1F242C] px-4 py-2">
        <PageTitle>Alerts</PageTitle>
        <label className="flex h-7 min-w-[200px] flex-1 items-center gap-2 border border-[#262C35] bg-[#111418] px-2.5 focus-within:border-[#4A5260] sm:max-w-[300px]">
          <span aria-hidden="true" className="text-[#8B93A1]">⌕</span>
          <input aria-label="Search rules" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search rules" className="w-full bg-transparent outline-none placeholder:text-[#6B7380]" />
        </label>
        <div className="flex flex-wrap gap-1.5">{chip("all", "All")}{chip("firing", "Firing")}{chip("ok", "OK")}{chip("paused", "Paused")}</div>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex" role="group" aria-label="View">
            {(["cards", "list"] as const).map((value) => (
              <button key={value} type="button" aria-pressed={view === value} onClick={() => chooseView(value)} className={`h-7 border px-2.5 text-[12px] capitalize ${view === value ? "border-[#F4D44D] text-[#F4D44D]" : "border-[#262C35] text-[#8B93A1]"}`}>{value}</button>
            ))}
          </div>
          <span className="hidden items-center gap-1.5 text-[11px] text-[#5BE3A0] sm:flex"><i className="block size-1.5 animate-pulse bg-[#5BE3A0]" />Live</span>
          {canChange ? <button type="button" onClick={() => setCreating(true)} className="h-7 bg-[#F4D44D] px-3 font-bold text-[#090909]">+ New rule</button> : null}
        </div>
      </header>

      {data && known && !canChange ? <RoleNote need="change" className="border-b border-[#1F242C] px-4 py-2" /> : null}
      {data ? <QuietHoursBar canChange={canChange} key={`${data.quietHours?.startMinute}-${data.quietHours?.endMinute}-${data.quietHours?.timezone}-${data.quietHours?.enabled}`} projectId={projectId} quiet={data.quietHours} onSaved={refresh} /> : null}

      {data && rules.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[#1F242C] px-4 py-2 text-[12px]" aria-label="Tags and saved views">
          <span className="mr-1 text-[11px] tracking-[0.08em] text-[#6B7380]">TAGS</span>
          {allTags.length === 0 ? <span className="text-[#6B7380]">{canChange ? "None yet. Add one on any rule." : "None yet."}</span> : allTags.map((name) => (
            <button key={name} type="button" aria-pressed={tag === name} onClick={() => setTag(tag === name ? null : name)} className={`h-6 border px-2 font-mono text-[11px] ${tag === name ? "border-[#F4D44D] text-[#F4D44D]" : "border-[#262C35] text-[#8B93A1] hover:text-[#E6E9EE]"}`}>#{name}</button>
          ))}
          <span className="ml-auto flex flex-wrap items-center gap-1.5">
            {saved.map((view) => (
              <span key={view.name} className="flex">
                <button type="button" onClick={() => applyView(view)} className="h-6 border border-[#262C35] px-2 text-[#E6E9EE] hover:border-[#4A5260]">{view.name}</button>
                <button type="button" aria-label={`Forget view ${view.name}`} onClick={() => writeSaved(saved.filter((v) => v.name !== view.name))} className="h-6 border border-l-0 border-[#262C35] px-1.5 text-[#6B7380] hover:text-[#FF8A8A]">×</button>
              </span>
            ))}
            {naming ? (
              <form onSubmit={(event) => { event.preventDefault(); saveView(); }} className="flex gap-1">
                <input autoFocus aria-label="View name" value={viewName} onChange={(event) => setViewName(event.target.value)} placeholder="Name this view" maxLength={40} className="h-6 w-36 border border-[#262C35] bg-[#111418] px-2 outline-none focus:border-[#4A5260]" />
                <button className="h-6 border border-[#F4D44D] px-2 text-[#F4D44D]">Save</button>
                <button type="button" onClick={() => setNaming(false)} className="h-6 border border-[#262C35] px-2 text-[#8B93A1]">Cancel</button>
              </form>
            ) : (
              <>
                {isFiltered ? <button type="button" onClick={() => { setStatus("all"); setTag(null); setQuery(""); }} className="h-6 px-2 text-[#8B93A1] hover:text-[#E6E9EE]">Clear filters</button> : null}
                <button type="button" disabled={!isFiltered} onClick={() => setNaming(true)} className="h-6 border border-[#262C35] px-2 text-[#8B93A1] enabled:hover:text-[#E6E9EE] disabled:opacity-40">Save this view</button>
              </>
            )}
          </span>
        </div>
      ) : null}

      {data === undefined ? (
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3" aria-label="Loading alerts">{Array.from({ length: 3 }).map((_, i) => <div key={i} className="h-44 animate-pulse border border-[#1F242C] bg-[#0E1115]" />)}</div>
      ) : data === null ? (
        <p className="p-6 text-[#8B93A1]">You don’t have access to this project’s alerts.</p>
      ) : rules.length === 0 ? (
        <div className="p-4"><EmptyState eyebrow="Alert rules" title="Hear about a problem before your users do" why="Get an email, Slack message or webhook when failed runs, spend or speed pass a limit. Rules are checked every 5 minutes." sample={<SampleAlertRules />} action={canChange ? { label: "Create your first rule", onClick: () => setCreating(true) } : undefined} /></div>
      ) : (
        <>
          <div className={`border-b border-[#1F242C] px-4 py-4 ${firing.length ? "bg-gradient-to-r from-[#2a1214] to-[#0B0D10]" : ""}`} role="status">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
              <span className={`font-mono text-4xl font-bold leading-none ${firing.length ? "text-[#FF6B6B]" : "text-[#5BE3A0]"}`}>{firing.length || "✓"}</span>
              <div className="min-w-0 flex-1">
                <b className="text-base">{firing.length ? (firing.length === 1 ? "rule needs you" : "rules need you") : "All clear"}</b>
                <div className="text-[12px] text-[#8B93A1]">{firing.length ? `${firing.map((r) => r.name).join(" and ")} ${firing.length === 1 ? "is" : "are"} over the limit.` : "Every active rule is under its limit."} Checked every 5 minutes.</div>
              </div>
              <div className="w-full sm:w-56" aria-hidden="true">
                <div className="flex h-1.5 w-full gap-px bg-[#1F242C]">
                  {(["firing", "ok", "paused"] as const).map((key) => counts[key] ? <i key={key} className="block h-full" style={{ flex: counts[key], background: COLORS[key] }} /> : null)}
                </div>
                <div className="mt-1.5 flex justify-between font-mono text-[10px] uppercase tracking-[0.1em] text-[#6B7380]"><span>{counts.firing} firing</span><span>{counts.ok} ok</span><span>{counts.paused} paused</span></div>
              </div>
            </div>
          </div>
          <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_280px]">
            <div className="min-w-0">
              {visible.length === 0 ? <NoRulesMatch onClear={clearFilters} /> : view === "cards" ? (
                <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3">
                  {visible.map((rule) => {
                    const config = METRICS[rule.metric];
                    const color = COLORS[rule.status];
                    return (
                      <article key={rule._id} className={`border border-[#1F242C] bg-[#0E1115] p-3 ${rule.status === "firing" ? "border-t-2 border-t-[#FF6B6B]" : ""} ${rule.status === "paused" ? "opacity-60" : ""}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0"><b className="block truncate">{rule.name}</b><span className="text-[11px] text-[#8B93A1]">{rule.environment ?? "all environments"}</span></div>
                          <span className="flex items-center gap-1.5 font-mono text-[10px] font-semibold tracking-[0.12em]" style={{ color }}><i className="block size-1.5" style={{ background: color }} />{rule.status.toUpperCase()}</span>
                        </div>
                        <div className="mb-2 mt-3 flex items-baseline gap-2.5"><span className="font-mono text-3xl font-bold leading-none" style={{ color: rule.status === "paused" ? "#6B7380" : color }}>{config.format(rule.value)}</span><span className="font-mono text-[11px] text-[#6B7380]">limit {config.condition(rule.threshold, rule.windowMinutes).replace("> ", "")}</span></div>
                        <AlertChart series={rule.series} threshold={rule.threshold} color={rule.status === "paused" ? "#3A4250" : color} label={`${rule.name}, last 24 hours`} />
                        <TagEditor canChange={canChange} name={rule.name} tags={rule.tags ?? []} onChange={(next) => setTags({ ruleId: rule._id, tags: next }).finally(refresh)} />
                        {sendsErrors(rule.metric) ? <ErrorTextToggle canChange={canChange} name={rule.name} on={Boolean(rule.includeError)} onChange={(includeError) => setIncludeError({ ruleId: rule._id, includeError }).finally(refresh)} /> : null}
                        {rule.hasSlack || rule.webhookHost ? (
                          <div className="mt-2 space-y-0.5 text-[11px]">
                            {rule.hasSlack ? <div><DeliveryLine label="Slack" delivery={rule.slackDelivery} now={data.now} /></div> : null}
                            {rule.webhookHost ? <div><DeliveryLine label={`Webhook (${rule.webhookHost})`} delivery={rule.webhookDelivery} now={data.now} /></div> : null}
                            {canChange ? <SendTest ruleId={rule._id} name={rule.name} onSent={refresh} /> : null}
                          </div>
                        ) : null}
                        <div className="mt-2 flex items-center justify-between text-[11px] text-[#6B7380]">
                          <span className="font-mono">{destinations(rule)}</span>
                          <span>{lastFiredLabel(rule.lastFiredAt, data.now)}</span>
                          {canChange ? <RuleActions rule={rule} now={data.now} onSnooze={(minutes) => void snooze({ ruleId: rule._id, minutes }).finally(refresh)} confirming={confirmingDelete === rule._id} onToggle={() => void setEnabled({ ruleId: rule._id, enabled: !rule.enabled }).finally(refresh)} onAskDelete={() => setConfirmingDelete(rule._id)} onCancelDelete={() => setConfirmingDelete(null)} onDelete={() => { void remove({ ruleId: rule._id }).finally(refresh); setConfirmingDelete(null); }} /> : null}
                        </div>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div className="overflow-x-auto"><table className="w-full min-w-[720px] border-collapse text-left">
                  <thead><tr className="text-[11px] tracking-[0.06em] text-[#6B7380]">{["STATUS", "RULE", "CONDITION", "SCOPE", "LAST 24 H", "NOW", ""].map((h) => <th key={h} className="h-7 px-3 font-normal">{h}</th>)}</tr></thead>
                  <tbody>{visible.map((rule) => {
                    const config = METRICS[rule.metric];
                    const color = COLORS[rule.status];
                    return (
                      <tr key={rule._id} className="h-9 border-t border-[#1F242C] hover:bg-[#111418]">
                        <td className="px-3 font-mono text-[10px] font-semibold tracking-[0.1em]" style={{ color }}><i className="mr-1.5 inline-block size-1.5" style={{ background: color }} />{rule.status.toUpperCase()}</td>
                        <td className="px-3"><b>{rule.name}</b><TagEditor canChange={canChange} name={rule.name} tags={rule.tags ?? []} onChange={(next) => setTags({ ruleId: rule._id, tags: next }).finally(refresh)} />{sendsErrors(rule.metric) ? <ErrorTextToggle canChange={canChange} name={rule.name} on={Boolean(rule.includeError)} onChange={(includeError) => setIncludeError({ ruleId: rule._id, includeError }).finally(refresh)} /> : null}</td>
                        <td className="px-3 font-mono text-[12px] text-[#8B93A1]">{config.condition(rule.threshold, rule.windowMinutes)}</td>
                        <td className="px-3 text-[#8B93A1]">{rule.environment ?? "all"}</td>
                        <td className="w-[130px] px-3"><AlertChart series={rule.series} threshold={rule.threshold} color={color} height={22} label={`${rule.name}, last 24 hours`} /></td>
                        <td className="px-3 font-mono text-[12px]" style={{ color: rule.status === "firing" ? color : "#E6E9EE" }}>{config.format(rule.value)}</td>
                        <td className="px-3 text-right">{canChange ? <RuleActions rule={rule} now={data.now} onSnooze={(minutes) => void snooze({ ruleId: rule._id, minutes }).finally(refresh)} confirming={confirmingDelete === rule._id} onToggle={() => void setEnabled({ ruleId: rule._id, enabled: !rule.enabled }).finally(refresh)} onAskDelete={() => setConfirmingDelete(rule._id)} onCancelDelete={() => setConfirmingDelete(null)} onDelete={() => { void remove({ ruleId: rule._id }).finally(refresh); setConfirmingDelete(null); }} /> : null}</td>
                      </tr>
                    );
                  })}</tbody>
                </table></div>
              )}
            </div>
            <aside className="border-t border-[#1F242C] bg-[#0D1014] p-4 lg:border-l lg:border-t-0" aria-label="Alert history">
              <div className="mb-2 font-mono text-[10px] tracking-[0.14em] text-[#6B7380]">RECENT · SEE HISTORY TAB FOR ALL</div>
              {data.history.length === 0 ? <p className="text-[12px] text-[#6B7380]">Nothing has fired yet.</p> : data.history.slice(0, 12).map((item) => (
                <div key={item._id} className="grid grid-cols-[8px_1fr_auto] items-start gap-2.5 border-t border-[#1F242C] py-2 text-[12px]">
                  <i className="mt-1.5 block size-1.5" style={{ background: item.state === "resolved" ? "#5BE3A0" : item.state === "muted" ? "#6B7380" : "#FF6B6B" }} />
                  <span>{item.message}{item.silencedBy ? <span className="ml-1.5 text-[11px] text-[#6B7380]">(held back)</span> : null}</span>
                  <span className="font-mono text-[11px] text-[#6B7380]" title={new Date(item.triggeredAt).toLocaleString()}>{relativeTime(item.triggeredAt, data.now)}</span>
                </div>
              ))}
              <div className="mt-5 font-mono text-[10px] tracking-[0.14em] text-[#6B7380]">COMING SOON</div>
              <p className="mt-1 text-[12px] text-[#8B93A1]">Quality-score rules.</p>
            </aside>
          </div>
        </>
      )}
      {needsPlan ? <UpgradePrompt feature="Alerts" plan="pro" trial={trialAvailable} projectId={projectId} onClose={() => setCreating(false)}>Get told by email or Slack the moment your agent fails, slows down or costs too much.</UpgradePrompt> : null}
      {creating && canChange && data && data.planTier !== "free" ? <AlertRuleForm projectId={projectId} defaultEmail={session?.user?.email ?? ""} onClose={() => { setCreating(false); refresh(); }} /> : null}
    </div>
  );
}

function TagEditor({ canChange, name, tags, onChange }: { canChange: boolean; name: string; tags: string[]; onChange: (next: string[]) => Promise<unknown> }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [failed, setFailed] = useState(false);
  async function commit(next: string[]) {
    setFailed(false);
    try { await onChange(next); } catch { setFailed(true); }
  }
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1">
      {tags.map((item) => (
        <span key={item} className="flex items-center border border-[#262C35] font-mono text-[10px] text-[#8B93A1]">
          <span className="px-1.5">#{item}</span>
          {canChange ? <button type="button" aria-label={`Remove tag ${item} from ${name}`} onClick={() => void commit(tags.filter((t) => t !== item))} className="px-1 hover:text-[#FF8A8A]">×</button> : null}
        </span>
      ))}
      {adding ? (
        <form onSubmit={(event) => { event.preventDefault(); if (draft.trim()) void commit([...tags, draft]); setDraft(""); setAdding(false); }}>
          <input autoFocus aria-label={`New tag for ${name}`} value={draft} maxLength={24} onChange={(event) => setDraft(event.target.value)} onBlur={() => { setAdding(false); setDraft(""); }} placeholder="tag" className="h-5 w-20 border border-[#4A5260] bg-[#111418] px-1.5 font-mono text-[10px] outline-none" />
        </form>
      ) : canChange && tags.length < 8 ? <button type="button" onClick={() => setAdding(true)} aria-label={`Add a tag to ${name}`} className="h-5 border border-dashed border-[#262C35] px-1.5 font-mono text-[10px] text-[#6B7380] hover:text-[#E6E9EE]">+ tag</button> : null}
      {failed ? <span role="alert" className="text-[10px] text-[#FF8A8A]">Couldn’t save</span> : null}
    </div>
  );
}

/** Whether a saved rule's messages carry the error text. */
function ErrorTextToggle({ canChange, name, on, onChange }: { canChange: boolean; name: string; on: boolean; onChange: (next: boolean) => Promise<unknown> }) {
  const [saving, setSaving] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  async function save(next: boolean) {
    setSaving(next);
    setFailed(false);
    try { await onChange(next); } catch { setFailed(true); }
    setSaving(null);
  }
  return (
    <label className="mt-2 flex w-fit items-center gap-2 text-[11px] text-[#8B93A1]" title="Also goes to automations that run when an alert fires. Passwords and keys are hidden. Names and other words in the error are not.">
      <input type="checkbox" aria-label={`Include error text in messages from ${name}`} checked={saving ?? on} disabled={!canChange} onChange={(event) => void save(event.target.checked)} className="size-3.5 accent-[#F4D44D]" />
      Include error text in messages
      {failed ? <span role="alert" className="text-[#FF8A8A]">Couldn’t save</span> : null}
    </label>
  );
}

function destinations(rule: { emailTo: string[]; hasSlack: boolean; webhookHost?: string }) {
  const parts: string[] = [];
  if (rule.emailTo.length) parts.push(`✉ ${rule.emailTo.length}`);
  if (rule.hasSlack) parts.push("Slack");
  if (rule.webhookHost) parts.push("Webhook");
  return parts.join(" · ") || "No destination";
}

const SNOOZE_CHOICES = [{ label: "1 hour", minutes: 60 }, { label: "4 hours", minutes: 240 }, { label: "24 hours", minutes: 1440 }, { label: "7 days", minutes: 10080 }];

/** Mutes a rule for a while. While snoozed the rule still records alerts but sends nothing. */
function SnoozeControl({ name, until, onSnooze }: { name: string; until: number | undefined; onSnooze: (minutes: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const button = "h-6 border border-[#262C35] px-2 text-[11px] text-[#8B93A1] hover:border-[#4A5260] hover:text-[#E6E9EE]";
  if (until !== undefined) {
    const when = new Date(until);
    const label = when.toDateString() === new Date().toDateString() ? when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : when.toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
    return <button type="button" onClick={() => onSnooze(null)} aria-label={`Wake ${name} now`} title="Wake it now" className="h-6 border border-[#F4D44D] px-2 text-[11px] text-[#F4D44D]">Snoozed until {label} · Wake</button>;
  }
  if (!open) return <button type="button" onClick={() => setOpen(true)} aria-label={`Snooze ${name}`} className={button}>Snooze</button>;
  return (
    <span className="flex flex-wrap gap-1" role="group" aria-label={`Snooze ${name} for`}>
      {SNOOZE_CHOICES.map((choice) => <button key={choice.minutes} type="button" onClick={() => { onSnooze(choice.minutes); setOpen(false); }} className={button}>{choice.label}</button>)}
      <button type="button" onClick={() => setOpen(false)} aria-label="Cancel snooze" className={button}>×</button>
    </span>
  );
}

function RuleActions({ rule, now, onSnooze, confirming, onToggle, onAskDelete, onCancelDelete, onDelete }: { rule: { name: string; enabled: boolean; snoozedUntil?: number }; now: number; onSnooze: (minutes: number | null) => void; confirming: boolean; onToggle: () => void; onAskDelete: () => void; onCancelDelete: () => void; onDelete: () => void }) {
  const button = "h-6 border border-[#262C35] px-2 text-[11px] text-[#8B93A1] hover:border-[#4A5260] hover:text-[#E6E9EE]";
  if (confirming) {
    return <span className="flex gap-1.5"><button type="button" onClick={onDelete} className="h-6 border border-[#FF6B6B] px-2 text-[11px] text-[#FF8A8A]">Delete {rule.name}?</button><button type="button" onClick={onCancelDelete} className={button}>Keep</button></span>;
  }
  const snoozed = rule.snoozedUntil !== undefined && rule.snoozedUntil > now;
  return <span className="flex flex-wrap justify-end gap-1.5">{rule.enabled ? <SnoozeControl name={rule.name} until={snoozed ? rule.snoozedUntil : undefined} onSnooze={onSnooze} /> : null}<button type="button" onClick={onToggle} aria-label={`${rule.enabled ? "Pause" : "Resume"} ${rule.name}`} className={button}>{rule.enabled ? "Pause" : "Resume"}</button><button type="button" onClick={onAskDelete} aria-label={`Delete ${rule.name}`} className={button}>Delete</button></span>;
}
