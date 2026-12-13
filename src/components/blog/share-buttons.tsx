"use client";

import { useEffect, useState } from "react";

export function ShareButtons({ title }: { title: string }) {
  const [url, setUrl] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial client-side sync after mount
    setUrl(window.location.href);
  }, []);

  if (!url) return null;
  return <ShareLinks title={title} url={url} />;
}

export function ShareLinks({ title, url }: { title: string; url: string }) {
  const twitterUrl = `https://twitter.com/intent/tweet?text=${encodeURIComponent(title)}&url=${encodeURIComponent(url)}`;
  const linkedinUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`;

  const link = "inline-flex min-h-9 items-center border-2 border-[#090909] px-3 font-mono text-[10px] uppercase tracking-[0.16em] transition-colors duration-300 hover:bg-[#090909] hover:text-[#eceae3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]";
  return (
    <div className="flex flex-wrap items-center gap-3">
      <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#090909]/60">Share</span>
      <a href={twitterUrl} target="_blank" aria-label="Share on X (opens in a new tab)" rel="noopener noreferrer" className={link}>
        X
      </a>
      <a href={linkedinUrl} target="_blank" aria-label="Share on LinkedIn (opens in a new tab)" rel="noopener noreferrer" className={link}>
        LinkedIn
      </a>
      <CopyLink url={url} className={link} />
    </div>
  );
}

/** Copies the article's address; the label says so for a moment, and a live region tells screen readers. */
function CopyLink({ url, className }: { url: string; className: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className={className}
      onClick={() => navigator.clipboard?.writeText(url).then(() => setCopied(true), () => {})}
    >
      <span aria-live="polite">{copied ? "Copied" : "Copy link"}</span>
    </button>
  );
}
