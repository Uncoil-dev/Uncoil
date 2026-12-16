"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";
import { SURVEY_QUESTIONS, shouldAskSurvey, type SurveyAnswers } from "@/lib/signup-survey";

// Once answered (or skipped for good) on this browser, the card never asks the server again.
const DONE_KEY = "uncoil.feedback.survey";
const noSubscribe = () => () => {};

/** The skippable three-tap "Help us out?" card, shown once per account after the project's first trace. */
export function HelpUsCard({ hasTrace }: { hasTrace: boolean }) {
  const done = useSyncExternalStore(noSubscribe, () => readLocalStorage(DONE_KEY) === "1", () => true);
  const state = useQuery(api.userFeedback.mine, done || !hasTrace ? "skip" : {});
  const answer = useMutation(api.userFeedback.answerSurvey);
  const skip = useMutation(api.userFeedback.skipSurvey);
  const [picked, setPicked] = useState<Partial<SurveyAnswers>>({});
  const [closed, setClosed] = useState<"thanks" | "gone" | null>(null);
  const [busy, setBusy] = useState(false);
  const finished = state?.surveyStatus === "answered" || (state?.surveySkips ?? 0) >= 2;
  useEffect(() => { if (finished) writeLocalStorage(DONE_KEY, "1"); }, [finished]);

  if (closed === "gone" || done || state === undefined) return null;
  if (closed === null && !shouldAskSurvey(state, hasTrace)) return null;

  const count = SURVEY_QUESTIONS.filter((q) => picked[q.id]).length;
  const send = async () => {
    if (count < SURVEY_QUESTIONS.length || busy) return;
    setBusy(true);
    try {
      await answer(picked as SurveyAnswers);
      writeLocalStorage(DONE_KEY, "1");
      setClosed("thanks");
      setTimeout(() => setClosed("gone"), 2500);
    } finally {
      setBusy(false);
    }
  };
  const later = async () => {
    setClosed("gone");
    // The second skip is final, so this browser can stop asking.
    if ((state?.surveySkips ?? 0) >= 1) writeLocalStorage(DONE_KEY, "1");
    await skip();
  };

  if (closed === "thanks") {
    return (
      <section role="status" className="border border-[#F4D44D] bg-[#15140E] px-4 py-3 text-[13px] text-[#E8E6DF]">
        Thanks. That tells us where to find more people like you.
      </section>
    );
  }

  return (
    <section aria-labelledby="help-us-title" className="border border-[#F4D44D] bg-[#15140E]">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#3A3420] px-4 py-2.5">
        <h2 id="help-us-title" className="font-pixel text-lg tracking-[-0.03em] text-[#E8E6DF]">Help us out?</h2>
        <p className="mr-auto text-[12.5px] text-[#AEB5C0]">Your first trace is in. Three taps, then this card is gone for good.</p>
        <span className="flex gap-1" aria-label={`${count} of 3 answered`}>
          {SURVEY_QUESTIONS.map((q) => <span key={q.id} className={`size-2.5 ${picked[q.id] ? "bg-[#F4D44D]" : "border border-[#5A5238]"}`} />)}
        </span>
      </div>
      <div className="grid gap-3 px-4 py-3">
        {SURVEY_QUESTIONS.map((q) => (
          <fieldset key={q.id} className="grid gap-1.5 sm:grid-cols-[230px_minmax(0,1fr)] sm:items-start">
            <legend className="sr-only">{q.question}</legend>
            <p aria-hidden className="pt-1 font-mono text-[11px] uppercase tracking-[0.12em] text-[#C9CED6]">{q.question}</p>
            <div className="flex flex-wrap gap-1.5">
              {q.options.map((option) => {
                const on = picked[q.id] === option;
                return (
                  <button key={option} type="button" aria-pressed={on} onClick={() => setPicked((p) => ({ ...p, [q.id]: option }))}
                    className={`h-7 border px-2.5 text-[12.5px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D] ${on ? "border-[#F4D44D] bg-[#F4D44D] font-medium text-[#090909]" : "border-[#3A3420] text-[#E8E6DF] hover:border-[#F4D44D]"}`}>
                    {option}
                  </button>
                );
              })}
            </div>
          </fieldset>
        ))}
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-[#3A3420] px-4 py-2.5">
        <button type="button" onClick={() => void later()} className="h-8 px-3 font-mono text-[11px] uppercase tracking-[0.12em] text-[#AEB5C0] hover:text-[#E8E6DF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]">
          Skip
        </button>
        <button type="button" onClick={() => void send()} disabled={count < SURVEY_QUESTIONS.length || busy}
          className="h-8 bg-[#F4D44D] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#090909] shadow-[3px_3px_0_0_#eceae3] hover:bg-[#fff4b5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#eceae3] disabled:opacity-40 disabled:shadow-none">
          Send
        </button>
      </div>
    </section>
  );
}
