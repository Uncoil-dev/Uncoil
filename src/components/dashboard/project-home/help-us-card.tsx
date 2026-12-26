"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "convex/_generated/api";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { readLocalStorage, writeLocalStorage } from "@/lib/safe-storage";
import { SURVEY_QUESTIONS, shouldAskSurvey, type SurveyAnswers } from "@/lib/signup-survey";

// Once answered (or skipped for good) on this browser, the prompt never asks the server again.
const DONE_KEY = "uncoil.feedback.survey";
const noSubscribe = () => () => {};
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F4D44D]";

/**
 * A small "Help us out?" prompt in the corner, shown once per account after the project's first trace.
 * "Sure" opens a three-step popup, one question per step.
 */
export function HelpUsCard({ hasTrace }: { hasTrace: boolean }) {
  const done = useSyncExternalStore(noSubscribe, () => readLocalStorage(DONE_KEY) === "1", () => true);
  const state = useQuery(api.userFeedback.mine, done || !hasTrace ? "skip" : {});
  const answer = useMutation(api.userFeedback.answerSurvey);
  const skip = useMutation(api.userFeedback.skipSurvey);
  const [picked, setPicked] = useState<Partial<SurveyAnswers>>({});
  const [step, setStep] = useState(0);
  const [stage, setStage] = useState<"ask" | "open" | "thanks" | "gone">("ask");
  const [busy, setBusy] = useState(false);
  const finished = state?.surveyStatus === "answered" || (state?.surveySkips ?? 0) >= 2;
  useEffect(() => { if (finished) writeLocalStorage(DONE_KEY, "1"); }, [finished]);

  if (stage === "gone" || done || state === undefined) return null;
  if (stage === "ask" && !shouldAskSurvey(state, hasTrace)) return null;

  const question = SURVEY_QUESTIONS[step];
  const last = step === SURVEY_QUESTIONS.length - 1;
  const complete = SURVEY_QUESTIONS.every((q) => picked[q.id]);

  const later = async () => {
    setStage("gone");
    // The second skip is final, so this browser can stop asking.
    if ((state?.surveySkips ?? 0) >= 1) writeLocalStorage(DONE_KEY, "1");
    await skip();
  };
  const send = async () => {
    if (!complete || busy) return;
    setBusy(true);
    try {
      await answer(picked as SurveyAnswers);
      writeLocalStorage(DONE_KEY, "1");
      setStage("thanks");
      setTimeout(() => setStage("gone"), 2500);
    } finally {
      setBusy(false);
    }
  };
  const pick = (option: string) => {
    setPicked((p) => ({ ...p, [question.id]: option }));
    if (!last) setTimeout(() => setStep((s) => Math.min(s + 1, SURVEY_QUESTIONS.length - 1)), 180);
  };

  if (stage === "thanks") {
    return (
      <div role="status" className="fixed right-4 bottom-20 z-40 max-sm:static max-sm:order-last border border-[#F4D44D] bg-[#15140E] px-4 py-3 text-[13px] text-[#E8E6DF] shadow-[4px_4px_0_0_#090909]">
        Thanks. That tells us where to find more people like you.
      </div>
    );
  }

  return (
    <>
      {stage === "ask" && (
        <section aria-labelledby="help-us-title"
          className="fixed right-4 bottom-20 z-40 w-[min(320px,calc(100vw-2rem))] max-sm:static max-sm:order-last max-sm:mb-16 max-sm:w-full border border-[#F4D44D] bg-[#15140E] p-3.5 shadow-[4px_4px_0_0_#090909] motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-4 motion-safe:duration-300">
          <h2 id="help-us-title" className="font-pixel text-base tracking-[-0.03em] text-[#E8E6DF]">Help us out?</h2>
          <p className="mt-1 text-[12.5px] leading-5 text-[#AEB5C0]">Three quick taps about you and what you build. Takes 10 seconds.</p>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button type="button" onClick={() => void later()} className={`h-8 px-3 font-mono text-[11px] uppercase tracking-[0.12em] text-[#AEB5C0] hover:text-[#E8E6DF] ${focusRing}`}>
              Not now
            </button>
            <button type="button" onClick={() => setStage("open")}
              className={`h-8 bg-[#F4D44D] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#090909] shadow-[3px_3px_0_0_#eceae3] hover:bg-[#fff4b5] ${focusRing}`}>
              Sure
            </button>
          </div>
        </section>
      )}
      <Dialog open={stage === "open"} onOpenChange={(open) => { if (!open) void later(); }}>
        <DialogContent className="gap-0 border-[#262C35] bg-[#0B0D10] p-0 text-[#E6E9EE] sm:max-w-md [&_[data-slot=dialog-close]]:text-[#8B93A1]">
          <div className="border-b border-[#1F242C] px-5 py-4">
            <p className="font-mono text-[10px] uppercase tracking-widest text-[#8B93A1]">Step {step + 1} of {SURVEY_QUESTIONS.length}</p>
            <DialogTitle className="mt-1.5 text-[15px] font-medium text-[#E6E9EE]">{question.question}</DialogTitle>
            <DialogDescription className="sr-only">Pick one answer.</DialogDescription>
            <div className="mt-3 grid grid-cols-3 gap-1" aria-hidden>
              {SURVEY_QUESTIONS.map((q, i) => <span key={q.id} className={`h-1 ${i <= step || picked[q.id] ? "bg-[#F4D44D]" : "bg-[#262C35]"}`} />)}
            </div>
          </div>
          <div role="radiogroup" aria-label={question.question} className="grid max-h-[50svh] gap-1.5 overflow-y-auto p-4 sm:grid-cols-2">
            {question.options.map((option) => {
              const on = picked[question.id] === option;
              return (
                <button key={option} type="button" role="radio" aria-checked={on} onClick={() => pick(option)}
                  className={`flex items-center gap-3 border px-3 py-2 text-left text-[13px] transition-colors ${focusRing} ${on ? "border-[#F4D44D] bg-[#111418]" : "border-[#262C35] hover:border-[#8B93A1]"}`}>
                  <span aria-hidden className={`size-2.5 shrink-0 border ${on ? "border-[#F4D44D] bg-[#F4D44D]" : "border-[#8B93A1]"}`} />
                  {option}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 border-t border-[#1F242C] px-4 py-3">
            <button type="button" onClick={() => setStep((s) => s - 1)} disabled={step === 0}
              className={`h-8 px-3 font-mono text-[11px] uppercase tracking-[0.12em] text-[#8B93A1] hover:text-[#E6E9EE] disabled:invisible ${focusRing}`}>
              Back
            </button>
            <span className="mr-auto" />
            {last ? (
              <button type="button" onClick={() => void send()} disabled={!complete || busy}
                className={`h-8 bg-[#F4D44D] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.12em] text-[#090909] shadow-[3px_3px_0_0_#eceae3] hover:bg-[#fff4b5] disabled:opacity-40 disabled:shadow-none ${focusRing}`}>
                Send
              </button>
            ) : (
              <button type="button" onClick={() => setStep((s) => s + 1)} disabled={!picked[question.id]}
                className={`h-8 border border-[#262C35] px-4 font-mono text-[11px] uppercase tracking-[0.12em] text-[#E6E9EE] hover:border-[#F4D44D] disabled:opacity-40 ${focusRing}`}>
                Next
              </button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
