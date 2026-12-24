import type { CaptureResult, PostHogConfig } from "posthog-js";
import { analyticsScope, cleanAddress } from "./analytics-scope.ts";

type Page = Pick<Location, "pathname" | "hostname" | "origin">;

/** PostHog's own events that say nothing about what is on the page once their addresses are shortened. */
const BUILT_IN_EVENTS = new Set(["$pageview", "$pageleave", "$identify", "$set", "$opt_in", "$exception"]);

function cleanAddresses(value: unknown, page: Page): unknown {
  if (typeof value === "string") return cleanAddress(value, page);
  if (Array.isArray(value)) return value.map((item) => cleanAddresses(item, page));
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleanAddresses(item, page)]));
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
 * All PostHog settings. Screen recording and console capture are off everywhere.
 * Outside fully public pages only named product events and the built-in ones above
 * are sent, so clicked text is not.
 */
export function posthogOptions(host: string, getPage: () => Page): Partial<PostHogConfig> {
  // Some events are sent a moment after the click that caused them, so one visit to an app page limits the rest of this page load.
  let limited = false;
  return {
    api_host: host,
    defaults: "2026-01-30",
    capture_exceptions: true,
    debug: process.env.NODE_ENV === "development",
    disable_session_recording: true,
    // The site uses no feature flags, and flag requests carry the first page address without passing before_send.
    advanced_disable_flags: true,
    // Console capture is a project setting on PostHog's side, so its script is refused here.
    prepare_external_dependency_script: (script) => (/\/(logs|[\w-]*recorder)[^/]*\.js/.test(script.src) ? null : script),
    before_send: (event: CaptureResult | null) => {
      if (!event) return null;
      const page = getPage();
      limited ||= analyticsScope(page.pathname) !== "full" || (globalThis as { uncoilSawPrivatePage?: boolean }).uncoilSawPrivatePage === true;
      let properties = event.properties;
      if (limited) {
        if (event.event.startsWith("$") && !BUILT_IN_EVENTS.has(event.event)) return null;
        properties = { ...properties };
        delete properties.title;
        if (event.event === "$exception") properties = withoutErrorText(properties);
      }
      return {
        ...event,
        properties: cleanAddresses(properties, page) as CaptureResult["properties"],
        ...(event.$set ? { $set: cleanAddresses(event.$set, page) as CaptureResult["$set"] } : {}),
        ...(event.$set_once ? { $set_once: cleanAddresses(event.$set_once, page) as CaptureResult["$set_once"] } : {}),
      };
    },
  };
}
