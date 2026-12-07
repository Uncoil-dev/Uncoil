import type { ReactNode } from "react";
import { Eyebrow } from "../eyebrow";
import { AFTER_EYEBROW, BODY, H2 } from "../ui";

/** The opening every alerts take shares: eyebrow, one headline, one short line. */
export function AlertsHead({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <>
      <Eyebrow n="05" on="cream">Alerts</Eyebrow>
      <div className={`${AFTER_EYEBROW} flex flex-col justify-between gap-6 md:flex-row md:items-end`}>
        <h2 id={id} className={`max-w-[14ch] ${H2}`}>{title}</h2>
        <p className={`max-w-sm text-black/75 ${BODY}`}>{children}</p>
      </div>
    </>
  );
}
