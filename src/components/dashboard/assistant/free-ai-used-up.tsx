import { KeyRound } from "lucide-react";

export type UsedUp = "account" | "budget" | "checks";
export const isUsedUp = (reason: unknown): reason is UsedUp => reason === "account" || reason === "budget" || reason === "checks";

const TEXT: Record<UsedUp, { title: string; back: string }> = {
  account: { title: "This month's free AI is used up", back: "It starts again on the 1st." },
  budget: { title: "Uncoil's free AI is used up for this month", back: "That is our limit, not yours. It starts again on the 1st." },
  checks: { title: "AI questions about runs are used up for now", back: "The general chat still works." },
};

const button = "asst-motion h-8 px-3 text-[10px] font-bold uppercase tracking-widest transition duration-150 active:scale-95";

/** Shown in the chat instead of an error when Uncoil's AI has reached a limit. `onAddKey` is left out for people who can't add a key. */
export function FreeAiUsedUp({ reason, onAddKey, onPlans }: { reason: UsedUp; onAddKey?: () => void; onPlans?: () => void }) {
  const { title, back } = TEXT[reason];
  return (
    <div role="group" aria-label={title} className="border border-[#f4d44d]/60 bg-[#1a1708] p-3">
      <p className="flex items-center gap-1.5 text-[12px] font-bold leading-5 text-white"><KeyRound aria-hidden className="size-3.5 shrink-0 text-[#f4d44d]" />{title}</p>
      <p className="mt-0.5 text-[12px] leading-5 text-white/75">{back} {onAddKey ? "Add your own AI key to keep asking now." : "An owner or admin can add an AI key to the project to keep asking now."}</p>
      {onAddKey || (onPlans && reason === "checks") ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {onAddKey ? <button type="button" onClick={onAddKey} className={`${button} bg-[#f4d44d] text-[#090909] hover:bg-[#fff4b5]`}>Add your own key</button> : null}
          {onPlans && reason === "checks" ? <button type="button" onClick={onPlans} className={`${button} border border-white/25 text-white/75 hover:border-white/60`}>See plans</button> : null}
        </div>
      ) : null}
    </div>
  );
}
