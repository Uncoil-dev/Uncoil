"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { MAX_PROJECT_NAME_LENGTH } from "@/lib/project-errors";

/** A ready name lets people press Enter straight away. It is selected on focus, so typing replaces it. */
export const STARTER_PROJECT_NAME = "my-first-agent";

export const SETUP_FIELD = "w-full border-2 border-[#ECEAE3]/40 bg-[#090909] px-4 font-mono text-[#ECEAE3] outline-none transition-colors placeholder:text-[#ECEAE3]/55 focus:border-[#f4d44d]";

/** The project name input with its label and error, for every page that makes a first project. */
export function ProjectNameField({ value, onChange, disabled, error }: { value: string; onChange: (value: string) => void; disabled: boolean; error: ReactNode }) {
  // On a computer people can type or press Enter at once. On a phone the keyboard would cover the button.
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (window.matchMedia("(min-width: 1024px)").matches && document.activeElement === document.body) input.current?.focus();
  }, []);

  return (
    <>
      <label htmlFor="project-name" className="block font-mono text-[11px] font-medium uppercase leading-none tracking-[0.14em] text-[#ECEAE3]/70">Project name</label>
      <input
        ref={input}
        id="project-name"
        value={value}
        maxLength={MAX_PROJECT_NAME_LENGTH}
        disabled={disabled}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby="project-error"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => onChange(event.target.value)}
        className={`mt-3 h-[60px] text-[20px] disabled:opacity-70 ${SETUP_FIELD}`}
      />
      <div id="project-error" role="alert">{error ? <p className="mt-3 text-[14px] leading-5 text-[#FF8A8A]">{error}</p> : null}</div>
    </>
  );
}
