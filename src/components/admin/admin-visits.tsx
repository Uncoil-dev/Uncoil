"use client";

import { useEffect, useState } from "react";
import { NO_SOURCE, VISIT_PAGES, type VisitDay } from "@/lib/visits";
import { Panel, PixelBars, Table, Tile, dim, mono } from "./admin-ui";

export function useVisits(active: boolean, preset?: VisitDay[]) {
  const [days, setDays] = useState<VisitDay[] | null>(preset ?? null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!active || days) return;
    let live = true;
    fetch("/api/admin/visits", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { if (live) setDays(j.days); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [active, days]);
  return { days, failed };
}

const LABELS = { homepage: "Homepage", pricing: "Pricing", docs: "Docs", blog: "Blog", other: "Other pages", demo: "Demo", "sign-up": "Sign-up", checkout: "Checkout" } as const;
const arrivals = (day: VisitDay) => Object.values(day.sources).reduce((a, n) => a + n, 0);

export function VisitsTab({ days, failed }: { days: VisitDay[] | null; failed: boolean }) {
  if (failed) return <p className="text-[13px] text-[#eceae3]/75">Could not read the visits. Try again in a minute.</p>;
  if (!days) return <p className="text-[13px] text-[#eceae3]/75">Loading…</p>;
  const week = days.slice(-7);
  const opened = (page: (typeof VISIT_PAGES)[number]) => week.reduce((a, d) => a + (d.pages[page] ?? 0), 0);
  const sources = new Map<string, number>();
  for (const day of week) for (const [site, n] of Object.entries(day.sources)) sources.set(site, (sources.get(site) ?? 0) + n);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Arrivals · 7 days" value={week.reduce((a, d) => a + arrivals(d), 0)} sub="came from outside our site" />
        <Tile label="Homepage" value={opened("homepage")} sub="opened in 7 days" delay={60} />
        <Tile label="Sign-up" value={opened("sign-up")} sub="opened in 7 days" delay={120} />
        <Tile label="Checkout" value={opened("checkout")} sub="opened in 7 days" delay={180} />
      </div>
      <Panel title="Arrivals · 30 days">
        <PixelBars values={days.map(arrivals)} labels={days.map((d) => d.day.slice(5))} />
      </Panel>
      <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#eceae3]/80">Where they came from · 7 days</h2>
      <Table head={["Site", "Arrivals"]} empty="No arrivals yet."
        rows={[...sources].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([site, n]) => [site === NO_SOURCE ? dim("not known (typed, bookmarked or from an app)") : site, mono(n)])} />
      <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#eceae3]/80">Pages opened per day</h2>
      <Table head={["Day (UTC)", ...VISIT_PAGES.map((p) => LABELS[p])]} empty="No visits yet."
        rows={[...days].reverse().slice(0, 14).map((d) => [mono(d.day), ...VISIT_PAGES.map((p) => (d.pages[p] ? mono(d.pages[p]) : dim("0")))])} />
      <p className="text-[13px] text-[#eceae3]/60">These are page opens, not people. Known bots and browsers that opened this admin page are left out. People who chose “Only necessary” are not counted after that choice, and some ad blockers stop the count.</p>
    </>
  );
}
