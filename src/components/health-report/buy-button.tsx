"use client";

import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { primary, secondary } from "@/components/marketing/home/ui";

/** Starts the one-off Stripe checkout. No account needed. */
/** `on` is the colour of the ground the button sits on. */
export function BuyButton({ label, kind = "primary", on = "ink" }: { label: string; kind?: "primary" | "secondary"; on?: "ink" | "cream" }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function buy() {
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/health-report/checkout", { method: "POST" });
      const data = await response.json().catch(() => ({})) as { url?: string; error?: string };
      if (!response.ok || !data.url) throw new Error(data.error ?? "Checkout is unavailable right now.");
      window.location.assign(data.url);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Checkout is unavailable right now.");
      setPending(false);
    }
  }

  const style = kind === "primary" ? primary(on) : secondary(on);
  return (
    <div>
      <button type="button" onClick={() => void buy()} disabled={pending} className={`w-full sm:w-auto disabled:opacity-60 ${style}`}>
        {pending ? "Opening checkout…" : label}
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-1" aria-hidden="true" />
      </button>
      {error ? <p role="alert" className="mt-4 max-w-sm border-2 border-black bg-[#fff4b5] p-3 text-sm text-black">{error}</p> : null}
    </div>
  );
}
