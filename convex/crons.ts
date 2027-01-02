import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Checks every enabled alert rule and emails when one goes over its limit.
crons.interval("check alert rules", { minutes: 5 }, internal.alertRules.checkAll, {});

// Emails the operator when the public site or the app goes down, and when it is back.
crons.interval("check our sites", { minutes: 5 }, internal.siteWatch.check, {});

// Emails the operator when last night's backup is missing, almost empty or much smaller than the others. Daily 05:00 UTC.
crons.cron("check backups", "0 5 * * *", internal.backupWatch.check, {});

// Warns once when spending passes the warning level of a budget, and once when it passes the limit.
crons.interval("check cost budgets", { minutes: 15 }, internal.budgets.checkAll, {});

// Weekly email of runs, failures and spend. Runs every hour and sends to projects whose chosen day and hour (UTC, default Monday 08:00) it is.
crons.hourly("weekly summary", { minuteUTC: 0 }, internal.weeklySummary.sendAll, {});

// Emails Free project owners once a month when they pass 80% of the monthly spans.
crons.interval("usage notices", { hours: 6 }, internal.usageNotices.checkAll, {});

// Emails people whose plan payment failed, once per failure.
crons.interval("late payment emails", { minutes: 15 }, internal.latePayment.emailAll, {});

// One setup reminder to owners whose project got no trace in its first day. Daily, 10:00 UTC.
crons.daily("setup nudges", { hourUTC: 10, minuteUTC: 0 }, internal.setupNudge.sendAll, {});

// Opens and closes "your setup broke" notices, and emails the project's alert addresses once per new one.
crons.interval("check setup health", { hours: 1 }, internal.setupHealth.checkAll, {});

// Removes finished or expired terminal sign-in requests. Reads already treat expired rows as gone, so this is housekeeping.
crons.interval("clean device logins", { hours: 1 }, internal.deviceLogins.cleanup, {});

// Deletes cost counters nobody has written to for 30 days. Daily 03:30 UTC.
crons.daily("prune cost counters", { hourUTC: 3, minuteUTC: 30 }, internal.costCounters.pruneOld, {});

// Deletes alert counters older than the 9 days rules and previews look back. Daily 03:45 UTC.
crons.daily("prune alert counters", { hourUTC: 3, minuteUTC: 45 }, internal.alertStats.pruneOld, {});

// Adds up alert events of projects whose rules are paused or deleted. Daily 04:00 UTC.
crons.daily("fold alert events", { hourUTC: 4, minuteUTC: 0 }, internal.alertStats.foldAll, {});

// Puts each paying workspace owner's plan on the workspace's projects, and takes it off where it no longer applies. Daily 02:30 UTC.
crons.daily("refresh workspace plans", { hourUTC: 2, minuteUTC: 30 }, internal.workspacePlans.refreshAll, { from: "accounts", cursor: null });

export default crons;
