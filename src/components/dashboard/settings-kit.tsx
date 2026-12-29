"use client";

import type { ComponentProps, ReactNode } from "react";
import { ConvexError } from "convex/values";

/** Small building blocks shared by the project settings panels, so they match the rest of the dark dashboard. */
export const card = "border border-[#262C35] bg-[#0E1115]";
export const eyebrow = "text-[12px] text-[#8B93A1]";
export const field = "w-full border border-[#262C35] bg-[#0B0D10] px-3 py-2 font-mono text-[12px] text-[#E6E9EE] outline-none placeholder:text-[#566070] focus:border-[#F4D44D]";
export const label = "grid gap-1.5 text-[12px] text-[#8B93A1]";

export function PanelHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mb-4">
      <h2 className="text-[13px] font-semibold text-[#E6E9EE]">{title}</h2>
      {children ? <p className="mt-1 max-w-2xl text-[13px] leading-5 text-[#8B93A1]">{children}</p> : null}
    </header>
  );
}

export function Button({ tone = "plain", className = "", ...props }: ComponentProps<"button"> & { tone?: "plain" | "primary" | "danger" }) {
  const tones = {
    plain: "border-[#262C35] !bg-transparent !text-[#E6E9EE] hover:border-[#F4D44D]",
    primary: "border-[#F4D44D] !bg-[#F4D44D] !text-[#0B0D10] hover:!bg-[#fff4b5]",
    danger: "border-[#5a2a2a] !bg-transparent !text-[#ff9d9d] hover:border-[#ff9d9d]",
  };
  return <button type="button" {...props} className={`inline-flex h-8 items-center gap-2 border px-3 text-[12.5px] transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${tones[tone]} ${className}`} />;
}

export function Notice({ text, bad }: { text: string; bad?: boolean }) {
  if (!text) return null;
  return <p role="status" className={`border px-3 py-2 font-mono text-[11px] ${bad ? "border-[#5a2a2a] text-[#ff9d9d]" : "border-[#F4D44D]/40 text-[#F4D44D]"}`}>{text}</p>;
}

export function cleanError(error: unknown, fallback: string) {
  // Server refusals carry their plain message in the error data, not in the error text.
  if (error instanceof ConvexError) {
    const data = error.data as { message?: unknown } | string;
    const text = typeof data === "string" ? data : data?.message;
    return typeof text === "string" && text ? text : fallback;
  }
  const message = error instanceof Error ? error.message : "";
  const match = message.match(/Uncaught Error: ([^\n]+)/);
  return match?.[1] ?? (message && !message.includes("[CONVEX") ? message : fallback);
}

export function usd(value: number) {
  if (value === 0) return "$0";
  return value < 0.01 ? `$${value.toFixed(6).replace(/0+$/, "")}` : `$${value.toFixed(value < 1 ? 4 : 2)}`;
}
