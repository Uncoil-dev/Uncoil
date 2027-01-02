"use client";

import { useEffect, useState } from "react";

const EMAIL_FULL = {
  signUp: "We can't send more confirmation emails today. Continue with GitHub or Google to start now, or sign up by email tomorrow.",
  waiting: "We can't send more emails today, so your link may not arrive. Come back tomorrow, sign in and press Send the email again.",
  reset: "We can't send more emails today, so a reset link may not arrive. Try again tomorrow.",
} as const;

/** Shows only when no email can go out now, so nobody waits for a link that is not coming. */
export function EmailFullNote({ on }: { on: keyof typeof EMAIL_FULL }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const stop = new AbortController();
    fetch("/api/email-status", { signal: stop.signal })
      .then((response) => response.json())
      .then((status: { full?: boolean }) => setFull(status.full === true))
      // Without an answer the page works as usual.
      .catch(() => {});
    return () => stop.abort();
  }, []);
  return full ? <p role="status" className="my-4 border-2 border-[#090909] bg-white p-3 text-sm leading-6 text-black">{EMAIL_FULL[on]}</p> : null;
}
