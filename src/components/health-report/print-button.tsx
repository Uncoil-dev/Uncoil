"use client";

import { primary } from "@/components/marketing/home/ui";

export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={`${primary("cream")} print:hidden`}>
      Save as PDF
    </button>
  );
}
