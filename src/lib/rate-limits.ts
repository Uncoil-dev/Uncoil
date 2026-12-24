import { plans } from "./pricing-plans.ts";
import { ABUSE_STRIKE_LIMIT, ABUSE_STRIKE_WINDOW_SECONDS, REFUSALS_BEFORE_STRIKES, FREE_AI_CHECKS_PER_DAY, FREE_DAILY_SPAN_LIMIT, INCLUDED_AI_CHECKS_PER_MONTH, MAX_SPANS_PER_REQUEST, PAID_GRACE, ingestLimitPerMinute } from "./plan-limits.ts";

// Every number on the public rate limits page. Plan numbers come from the plan constants; numbers
// that live in a route are repeated here and checked against that route's source by a test.

/** Default per-minute ingest limit for paid projects (UNCOIL_INGEST_LIMIT_PER_MINUTE overrides it in the ingest routes). */
export const PAID_INGEST_PER_MINUTE = 6_000;
export const INGEST_BODY_MB = 1;
export const OTLP_BODY_MB = 4;
export const FREE_TRIM_KB = 256;
export const V1_API_PER_MINUTE = 120;
export const FIX_READS_PER_MINUTE = 300;
export const FIX_WRITES_PER_MINUTE = 60;
export const FIX_CHECKS_PER_MINUTE = 30;
export const ASK_AI_PER_MINUTE = 12;
export const ASSISTANT_PER_MINUTE = 15;
export const ASK_AI_PER_DAY = 300;
export const MEANING_SEARCHES_PER_DAY = { free: 20, paid: 200 } as const;

export type PlanKey = "free" | "pro" | "team";
export type RateLimit = { what: string; per: string; free: string; pro: string; team: string };
export type RateLimitGroup = { name: string; limits: RateLimit[] };

const n = (value: number) => value.toLocaleString("en-US");
const all = (value: string) => ({ free: value, pro: value, team: value });
const [free, pro, team] = plans;
const paidCeiling = (spans: number) => `${n(spans)}, refused from ${n(Math.floor(spans * (1 + PAID_GRACE)))}`;

export const RATE_LIMIT_GROUPS: readonly RateLimitGroup[] = [
  {
    name: "Sending traces",
    limits: [
      { what: "Spans a month", per: "account (all your projects), UTC month", free: n(free.spanLimit), pro: paidCeiling(pro.spanLimit), team: paidCeiling(team.spanLimit) },
      { what: "Spans a day", per: "account (all your projects), UTC day", free: n(FREE_DAILY_SPAN_LIMIT), pro: "No daily cap", team: "No daily cap" },
      { what: "Ingest calls a minute", per: "project; OpenTelemetry counts each span", free: n(ingestLimitPerMinute("free", PAID_INGEST_PER_MINUTE)), pro: n(PAID_INGEST_PER_MINUTE), team: n(PAID_INGEST_PER_MINUTE) },
      { what: "Size of one span call", per: "request", free: `${INGEST_BODY_MB} MB, long text trimmed past ${FREE_TRIM_KB} KB`, pro: `${INGEST_BODY_MB} MB`, team: `${INGEST_BODY_MB} MB` },
      { what: "One OpenTelemetry batch", per: "request", ...all(`${n(MAX_SPANS_PER_REQUEST)} spans, ${OTLP_BODY_MB} MB`) },
      { what: "Key paused after refusals", per: "key", free: `${ABUSE_STRIKE_LIMIT} in ${ABUSE_STRIKE_WINDOW_SECONDS / 60} minutes, not counting the first ${REFUSALS_BEFORE_STRIKES} each minute`, pro: "Never", team: "Never" },
    ],
  },
  {
    name: "Reading by API",
    limits: [
      { what: "Read API calls", per: "project, minute", ...all(n(V1_API_PER_MINUTE)) },
      { what: "Fix ledger reads / writes", per: "project, minute", ...all(`${n(FIX_READS_PER_MINUTE)} / ${n(FIX_WRITES_PER_MINUTE)}`) },
      { what: "Did-my-fix-work checks", per: "project, minute", ...all(n(FIX_CHECKS_PER_MINUTE)) },
    ],
  },
  {
    name: "AI features",
    limits: [
      { what: "Ask AI on a run", per: "project, UTC day; Free asks the 4 ready-made ones", ...all(`${ASK_AI_PER_MINUTE} a minute, ${n(ASK_AI_PER_DAY)} a day`) },
      { what: "Assistant messages", per: "network address, UTC day", ...all(`${ASSISTANT_PER_MINUTE} a minute, ${n(ASK_AI_PER_DAY)} a day`) },
      { what: "Searches by meaning", per: "project, UTC day", free: n(MEANING_SEARCHES_PER_DAY.free), pro: n(MEANING_SEARCHES_PER_DAY.paid), team: n(MEANING_SEARCHES_PER_DAY.paid) },
      { what: "AI checks on our model", per: "project; your own key is unlimited", free: `${n(FREE_AI_CHECKS_PER_DAY)} a day`, pro: `${n(INCLUDED_AI_CHECKS_PER_MONTH.pro)} a month`, team: `${n(INCLUDED_AI_CHECKS_PER_MONTH.team)} a month` },
    ],
  },
];
