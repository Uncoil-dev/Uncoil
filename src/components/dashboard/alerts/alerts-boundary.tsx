"use client";

import { PageTitle } from "@/components/dashboard/page-title";
import { reportBrowserCrash } from "@/lib/report-browser-crash";
import { Component, type ReactNode } from "react";

/** Shows a retryable error message when the Alerts page throws, and reports the crash. */
export class AlertsBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error) { reportBrowserCrash(error); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="min-h-svh bg-[#0B0D10] p-6 text-[13px] text-[#E6E9EE]" role="alert">
        <PageTitle>Alerts</PageTitle>
        <p className="mt-2 max-w-md text-[#8B93A1]">Alerts could not load. Try again, and contact support if it keeps happening.</p>
        <button type="button" onClick={() => this.setState({ failed: false })} className="mt-4 h-8 border border-[#262C35] px-3 text-[#8B93A1] hover:text-[#E6E9EE]">Try again</button>
      </div>
    );
  }
}
