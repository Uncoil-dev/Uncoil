/**
 * Every settings page in one list. The settings menu, the addresses and Ctrl K all read it, so a page has one name and
 * one address. Names from before the pages were merged keep working: `settingsPageFor` understands them.
 */
export type SettingsGroup = "project" | "workspace" | "you";

export type SettingsPageId =
  | "general" | "api-keys" | "integrations" | "ai" | "model-prices" | "spend-guard" | "data" | "audit-log"
  | "members" | "account" | "billing";

type SettingsPage = {
  id: SettingsPageId;
  title: string;
  group: SettingsGroup;
  /** `?tab=` names this page had before. */
  was?: readonly string[];
  /** Other words people type in Ctrl K to find it. */
  words: string;
};

export const SETTINGS_PAGES: readonly SettingsPage[] = [
  { id: "general", title: "General", group: "project", words: "settings project name rename id delete" },
  { id: "api-keys", title: "API keys", group: "project", words: "token secret" },
  { id: "integrations", title: "Integrations", group: "project", was: ["mcp-cli", "notifications"], words: "mcp cli slack teams discord notifications webhook terminal" },
  { id: "ai", title: "AI and model keys", group: "project", was: ["llm-connections"], words: "llm connections openrouter openai anthropic" },
  { id: "model-prices", title: "Model prices", group: "project", was: ["model-definitions"], words: "model definitions cost" },
  { id: "spend-guard", title: "Spend guard", group: "project", words: "kill switch stop cap" },
  { id: "data", title: "Data and privacy", group: "project", was: ["privacy"], words: "privacy retention redaction export download erase delete share links" },
  { id: "audit-log", title: "Audit log", group: "project", words: "history changes" },
  { id: "members", title: "Members", group: "workspace", words: "team workspace invite roles saml sso people" },
  { id: "account", title: "Account", group: "you", words: "profile picture name password email devices sign in" },
  { id: "billing", title: "Billing and usage", group: "you", was: ["usage"], words: "plan invoice upgrade spans limit card ai checks" },
];

/** Tabs that are now pages of their own, outside settings. */
const MOVED: Readonly<Record<string, string>> = {
  "spend-alerts": "alerts?section=budgets",
  scores: "scores/types",
  "batch-actions": "batch-actions",
};

const shortName = (tab: string) => tab.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** The page a `?tab=` value opens, by its short name or an old one. Anything unknown opens General. */
export function settingsPageFor(tab: string | null | undefined): SettingsPageId {
  const wanted = shortName(tab ?? "");
  return SETTINGS_PAGES.find((page) => page.id === wanted || page.was?.includes(wanted))?.id ?? "general";
}

/** Where a tab that left settings lives now, or null when it is still a settings page. */
export function movedSettingsHref(projectId: string, tab: string | null | undefined): string | null {
  const wanted = shortName(tab ?? "");
  return Object.hasOwn(MOVED, wanted) ? `/dashboard/${projectId}/${MOVED[wanted]}` : null;
}

export const settingsPage = (id: SettingsPageId) => SETTINGS_PAGES.find((page) => page.id === id)!;

type Query = Record<string, string | string[] | undefined>;

/** Address of one settings page. The old stand-alone pages pass their query along, such as Stripe's checkout=success. */
export function settingsHref(projectId: string | null | undefined, id: SettingsPageId, query: Query = {}): string {
  // Without a project, Account and Members open on addresses of their own.
  if (!projectId && id === "account") return "/dashboard/account";
  if (!projectId) return id === "members" ? "/dashboard/organization-settings" : "/dashboard/projects";
  const params = new URLSearchParams({ tab: id });
  for (const [key, value] of Object.entries(query)) {
    if (key === "tab" || value === undefined) continue;
    for (const one of Array.isArray(value) ? value : [value]) params.append(key, one);
  }
  return `/dashboard/${projectId}/settings?${params.toString()}`;
}

/** Whether an address shows the settings menu in place of the dashboard menu. */
export function isSettingsPath(pathname: string): boolean {
  return pathname === "/dashboard/account" || pathname === "/dashboard/organization-settings" || /^\/dashboard\/[^/]+\/settings$/.test(pathname);
}

/** Old addresses that only send people on into settings, so they are nowhere to go back to. */
export function forwardsToSettings(pathname: string): boolean {
  return /^\/dashboard\/(settings|manage|billing|api-keys|members)$/.test(pathname) || /^\/dashboard\/[^/]+\/(billing|api-keys|manage|settings\/.+)$/.test(pathname);
}

/** The settings page an address shows, or null outside settings. */
export function settingsPageAt(pathname: string, tab: string | null): SettingsPageId | null {
  if (!isSettingsPath(pathname)) return null;
  if (pathname === "/dashboard/account") return "account";
  return pathname === "/dashboard/organization-settings" ? "members" : settingsPageFor(tab);
}

export const SETTINGS_BACK_KEY = "uncoil.settings.back";

/**
 * Where "Back to app" goes: the page the person came from, unless they picked another project in settings meanwhile.
 * `saved` comes from the browser's storage, so only a dashboard page counts.
 */
export function backToAppHref(saved: string | null, projectId: string | null | undefined, projectIds: readonly string[]): string {
  const home = projectId ? `/dashboard/${projectId}` : "/dashboard";
  const path = saved?.split(/[?#]/)[0] ?? "";
  if (!saved || !/^\/dashboard(\/|$)/.test(path) || isSettingsPath(path) || forwardsToSettings(path)) return home;
  const savedProject = path.split("/")[2];
  return savedProject && savedProject !== projectId && projectIds.includes(savedProject) ? home : saved;
}
