"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { ThumbsDown, ThumbsUp } from "lucide-react";
import { api } from "convex/_generated/api";
import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";

// Set once this browser has sent the first fix and the rating, so neither call repeats.
const FIRST_FIX_KEY = "uncoil.feedback.firstFix";
const RATED_KEY = "uncoil.feedback.fixRated";

/** Records the person's first fix hand-off; call it from every fix button. Returns true when the rating line may show. */
export function useFirstFix() {
  const markFirstFix = useMutation(api.userFeedback.markFirstFix);
  return () => {
    if (readLocalStorage(RATED_KEY) === "1") return false;
    if (readLocalStorage(FIRST_FIX_KEY) !== "1") {
      writeLocalStorage(FIRST_FIX_KEY, "1");
      void markFirstFix().catch(() => undefined);
    }
    return true;
  };
}

/** One line under the fix box after the first fix: did that help, with an optional comment. Asked once per account. */
export function FixFeedback() {
  const state = useQuery(api.userFeedback.mine, {});
  const rate = useMutation(api.userFeedback.rateFix);
  const [helped, setHelped] = useState<boolean | null>(null);
  const [comment, setComment] = useState("");
  const [step, setStep] = useState<"ask" | "comment" | "thanks">("ask");

  if (state === undefined || (state?.fixRatedAt && step === "ask")) return null;
  const pick = (value: boolean) => {
    setHelped(value);
    setStep("comment");
    writeLocalStorage(RATED_KEY, "1");
    void rate({ helped: value }).catch(() => undefined);
  };
  const send = () => {
    setStep("thanks");
    if (comment.trim() && helped !== null) void rate({ helped, comment }).catch(() => undefined);
  };
  const thumb = "flex size-7 items-center justify-center border border-[#3A3420] text-[#E8E6DF] hover:border-[#F4D44D] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]";

  if (step === "thanks") return <p role="status" className="mt-3 border-t border-[#3A3420] pt-2.5 text-[12.5px] text-[#AEB5C0]">Thanks. We read every answer.</p>;
  if (step === "comment") {
    return (
      <form onSubmit={(e) => { e.preventDefault(); send(); }} className="mt-3 flex flex-wrap items-center gap-2 border-t border-[#3A3420] pt-2.5">
        <label htmlFor="fix-comment" className="text-[12.5px] text-[#E8E6DF]">{helped ? "Glad it worked." : "Sorry about that."} Anything to add?</label>
        <input id="fix-comment" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder={helped ? "Optional" : "What went wrong? Optional"}
          className="h-7 min-w-0 flex-1 border border-[#3A3420] bg-[#0E1115] px-2 text-[12.5px] text-[#E8E6DF] placeholder:text-[#6B7380] focus-visible:border-[#F4D44D] focus-visible:outline-none" />
        <button type="submit" className="h-7 bg-[#F4D44D] px-2.5 font-mono text-[11px] uppercase tracking-[0.1em] text-[#090909] hover:bg-[#fff4b5]">{comment.trim() ? "Send" : "Done"}</button>
      </form>
    );
  }
  return (
    <div className="mt-3 flex items-center gap-2 border-t border-[#3A3420] pt-2.5">
      <p className="mr-1 text-[12.5px] text-[#E8E6DF]">Did that help?</p>
      <button type="button" onClick={() => pick(true)} aria-label="Yes, it helped" className={thumb}><ThumbsUp className="size-3.5" aria-hidden /></button>
      <button type="button" onClick={() => pick(false)} aria-label="No, it did not help" className={thumb}><ThumbsDown className="size-3.5" aria-hidden /></button>
    </div>
  );
}
