import type { ReactNode } from "react";
import { Eyebrow } from "../eyebrow";
import { AFTER_EYEBROW, BODY, H2, SECTION, WRAP } from "../ui";

/** One alerts take: a transparent section, so the shared paper ground shows through. */
export function Ground({ id, children }: { id: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className={`relative text-[#090909] ${SECTION} md:pb-24`}>
      <div className={WRAP}>{children}</div>
    </section>
  );
}

/** Eyebrow, one headline and one short line. */
export function AlertsHead({ id, title, children }: { id: string; title: ReactNode; children: ReactNode }) {
  return (
    <>
      <Eyebrow n="05" on="cream">Alerts</Eyebrow>
      <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
        <h2 id={id} className={`max-w-[15ch] ${H2}`}>{title}</h2>
        <p className={`max-w-sm text-black/75 ${BODY}`}>{children}</p>
      </div>
    </>
  );
}
