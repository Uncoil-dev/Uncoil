import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Checks every enabled alert rule and emails when one goes over its limit.
crons.interval("check alert rules", { minutes: 5 }, internal.alertRules.checkAll, {});

// Warns once when spending passes the warning level of a budget, and once when it passes the limit.
crons.interval("check cost budgets", { minutes: 15 }, internal.budgets.checkAll, {});

// Weekly email of runs, failures and spend. Monday 08:00 UTC.
crons.weekly("weekly summary", { dayOfWeek: "monday", hourUTC: 8, minuteUTC: 0 }, internal.weeklySummary.sendAll, {});

// Emails Free project owners once a month when they pass 80% of the monthly spans.
crons.interval("usage notices", { hours: 6 }, internal.usageNotices.checkAll, {});

// Removes finished or expired terminal sign-in requests.
crons.interval("clean device logins", { minutes: 10 }, internal.deviceLogins.cleanup, {});

// Deletes cost counters nobody has written to for 30 days. Daily 03:30 UTC.
crons.daily("prune cost counters", { hourUTC: 3, minuteUTC: 30 }, internal.costCounters.pruneOld, {});

export default crons;
