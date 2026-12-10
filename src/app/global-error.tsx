"use client";

import { useEffect } from "react";

import { reportBrowserCrash } from "@/lib/report-browser-crash";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    reportBrowserCrash(error);
  }, [error]);

  // The root layout is gone when this renders, so no site fonts, CSS or menu: inline styles only,
  // set to match the site's night error page (ink ground, yellow period, hard-shadowed button).
  const button = { display: "inline-block", background: "#f4d44d", color: "#090909", border: 0, padding: "1rem 1.75rem", font: "500 12px ui-monospace, monospace", letterSpacing: "0.14em", textTransform: "uppercase", boxShadow: "5px 5px 0 0 #eceae3", cursor: "pointer" } as const;
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: "100vh", background: "#090909", color: "#eceae3", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>
        <main style={{ maxWidth: 1280, margin: "0 auto", padding: "6rem 1.5rem" }}>
          <h1 style={{ fontSize: "clamp(2.5rem, 7vw, 6rem)", lineHeight: 0.9, letterSpacing: "-0.06em", margin: 0, maxWidth: "14ch" }}>
            Something broke on our side<span style={{ color: "#f4d44d", textShadow: "3px 3px 0 #eceae3" }}>.</span>
          </h1>
          <p style={{ maxWidth: "34rem", marginTop: "1.5rem", fontFamily: "system-ui, sans-serif", fontSize: 18, lineHeight: 1.75, color: "rgba(236,234,227,0.7)" }}>
            That one&apos;s on us. It has been logged, so there is nothing you need to send. Trying again often does it.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "1rem", marginTop: "2rem", alignItems: "center" }}>
            <button type="button" onClick={() => reset()} style={button}>Try again</button>
            <a href="/status" style={{ ...button, background: "#090909", color: "#eceae3", border: "2px solid #eceae3", boxShadow: "none", textDecoration: "none" }}>Check status</a>
          </div>
          {error.digest ? <p style={{ marginTop: "2.5rem", fontSize: 10, letterSpacing: "0.16em", textTransform: "uppercase", color: "rgba(236,234,227,0.5)" }}>render → 500 · logged · ref {error.digest}</p> : null}
        </main>
      </body>
    </html>
  );
}
