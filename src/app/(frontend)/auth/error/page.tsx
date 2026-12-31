"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { AuthFrame } from "@/components/auth/auth-frame";

/** The usual reasons a sign-in ends here, each with what to do about it. */
const SIGN_IN_FAILURES = [
  { cause: "The sign-in took too long", fix: "Start again from the sign-in page; each attempt only lasts a few minutes." },
  { cause: "You said no at Google or GitHub", fix: "Try again and allow Uncoil to read your name and email." },
  { cause: "It finished in another browser", fix: "Sign in from the browser you started in, or start fresh here." },
] as const;

/** Google or GitHub gave an email that already has an account here, and the two could not be joined safely. */
const ALREADY_HERE = {
  title: "You already have an account",
  line: "There is an Uncoil account with this email. Sign in the way you did the first time. If that was a password, confirm your email too: after that, Google and GitHub open the same account.",
};

export default function AuthErrorPage() {
  const known = useSearchParams().get("error") === "account_not_linked";
  return (
    <AuthFrame
      next="sign-in"
      marks="fault"
      title={known ? ALREADY_HERE.title : "That sign-in didn't go through"}
      line={known ? ALREADY_HERE.line : "No account changes were made. Start again and it usually works."}
      form={
        <Link
          href="/sign-in"
          className="active-press flex h-12 w-full items-center justify-between border-2 border-[#090909] bg-[#f4d44d] px-4 font-mono text-[11px] font-medium uppercase tracking-[0.14em] text-[#090909] shadow-[5px_5px_0_0_#090909] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[7px_7px_0_0_#090909]"
        >
          {known ? "Go to sign in" : "Try again"} <ArrowRight className="size-4" aria-hidden="true" />
        </Link>
      }
      aside={
        <div className="max-w-[560px] lg:pr-14">
          <h2 className="max-w-[14ch] text-balance font-pixel normal-case text-[clamp(2.4rem,4.2vw,4.5rem)] leading-[0.9] tracking-[-0.07em]">Your account is untouched.</h2>
          <p className="mt-5 max-w-md text-base leading-7 text-[#eceae3]/80">A sign-in that stops here never gets as far as your workspace.{known ? "" : " These are the usual reasons:"}</p>
          {known ? null : <ol className="mt-8 border-t-2 border-[#eceae3]/25">
            {SIGN_IN_FAILURES.map((row, i) => (
              <li key={row.cause} className="grid grid-cols-[2.5rem_1fr] gap-x-4 border-b-2 border-[#eceae3]/25 py-5">
                <span aria-hidden="true" className="flex size-8 items-center justify-center bg-[#eceae3] font-mono text-xs text-[#090909]">{i + 1}</span>
                <span>
                  <span className="block font-mono text-[12px] uppercase tracking-[0.14em] text-[#eceae3]">{row.cause}</span>
                  <span className="mt-2 block text-[15px] leading-6 text-[#eceae3]/70">{row.fix}</span>
                </span>
              </li>
            ))}
          </ol>}
        </div>
      }
      asideLabel="Why a sign-in can fail"
    />
  );
}
