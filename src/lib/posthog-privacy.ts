import type { CaptureResult, PostHogConfig } from "posthog-js";
import { analyticsScope } from "./analytics-scope.ts";

type Page = Pick<Location, "pathname" | "hostname" | "origin">;

/** PostHog's own events that say nothing about what is on the page once their addresses are shortened. */
const BUILT_IN_EVENTS = new Set(["$pageview", "$pageleave", "$identify", "$set", "$opt_in", "$exception"]);

/** Cuts ids, searches and names out of addresses inside the app. Public addresses stay as they are. */
function shortenAddress(value: string, page: Page): string {
  const isPath = value.startsWith("/");
  if (!isPath && !/^https?:\/\//.test(value)) return value;
  let url: URL;
  try { url = new URL(value, page.origin); } catch { return value; }
  if (!isPath && url.hostname !== page.hostname && !/(^|\.)uncoil\.dev$/.test(url.hostname)) return value;
  const scope = analyticsScope(url.pathname);
  if (scope === "full") return value;
  const path = scope === "none" ? `/${url.pathname.split("/")[1]}` : url.pathname;
  return isPath ? path : `${url.origin}${path}`;
}

function shortenAddresses(value: unknown, page: Page): unknown {
  if (typeof value === "string") return shortenAddress(value, page);
  if (Array.isArray(value)) return value.map((item) => shortenAddresses(item, page));
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, shortenAddresses(item, page)]));
  }
  return value;
}

/** Keeps the error type and stack, which group errors, and drops the message, which can quote page content. */
function withoutErrorText(properties: Record<string, unknown>) {
  const list = properties.$exception_list;
  const kept = Object.fromEntries(Object.entries(properties).filter(([key]) => !key.startsWith("$exception")));
  if (!Array.isArray(list)) return kept;
  return { ...kept, $exception_list: list.map(({ type, mechanism, stacktrace }) => ({ type, value: "", mechanism, stacktrace })) };
}

/**
 * PostHog settings that keep page content out of analytics. Screen recording and
 * console capture are off everywhere. Outside fully public pages only named
 * product events and the built-in ones above are sent, so clicked text is not.
 */
export function posthogPrivacyConfig(getPage: () => Page): Partial<PostHogConfig> {
  // Some events are sent a moment after the click that caused them, so one visit to an app page limits the rest of this page load.
  let limited = false;
  return {
    disable_session_recording: true,
    // Console capture is a project setting on PostHog's side, so its script is refused here.
    prepare_external_dependency_script: (script) => (/\/(logs|[\w-]*recorder)[^/]*\.js/.test(script.src) ? null : script),
    before_send: (event: CaptureResult | null) => {
      if (!event) return null;
      const page = getPage();
      limited ||= analyticsScope(page.pathname) !== "full";
      let properties = event.properties;
      if (limited) {
        if (event.event.startsWith("$") && !BUILT_IN_EVENTS.has(event.event)) return null;
        properties = { ...properties };
        delete properties.title;
        if (event.event === "$exception") properties = withoutErrorText(properties);
      }
      return {
        ...event,
        properties: shortenAddresses(properties, page) as CaptureResult["properties"],
        ...(event.$set ? { $set: shortenAddresses(event.$set, page) as CaptureResult["$set"] } : {}),
        ...(event.$set_once ? { $set_once: shortenAddresses(event.$set_once, page) as CaptureResult["$set_once"] } : {}),
      };
    },
  };
}
