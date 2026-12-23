import { asText, type VoiceCall, type VoiceStep, type VoiceTool } from "./call.ts";

type RetellItem = {
  role: string; content?: unknown; words?: { start?: number; end?: number }[];
  tool_call_id?: string; name?: string; type?: string; arguments?: unknown; successful?: boolean;
};
type RetellCall = {
  call_id?: string; call_type?: string; call_status?: string; agent_id?: string; agent_name?: string; agent_version?: number; direction?: string;
  start_timestamp?: number; end_timestamp?: number; disconnection_reason?: string;
  transcript_with_tool_calls?: RetellItem[]; scrubbed_transcript_with_tool_calls?: RetellItem[]; data_storage_setting?: string | null;
  call_cost?: { combined_cost?: number }; latency?: { e2e?: { p50?: number; p90?: number } };
  call_analysis?: { call_summary?: string; call_successful?: boolean; user_sentiment?: string; in_voicemail?: boolean };
};

/** Endings where the call broke or could not be placed. A busy line, voicemail or hang-up is a normal ending. */
const BROKEN = /^(?:error_(?!user_not_joined)|dial_failed|invalid_destination|telephony_provider_|sip_routing_error|network_blocked|concurrency_limit_reached|no_concurrency_fallback|no_valid_payment|credit_exhausted|budget_reached)/;
/** Built-in Retell tools that change nothing outside the call. */
const READ_ONLY = new Set(["end_call", "press_digit", "extract_dynamic_variable", "adjust_voice_speed", "check_availability_cal", "agent_swap", "cancel_transfer"]);

function retellSteps(items: RetellItem[], startMs: number): VoiceStep[] {
  const steps: VoiceStep[] = [];
  const open = new Map<string, VoiceTool>();
  // Retell gives no time for tools, so a tool is placed where the last words before it ended.
  let nowMs = startMs;
  for (const item of items) {
    if (item.role === "tool_call_invocation") {
      const tool: VoiceTool = { kind: "tool", name: asText(item.name || item.type) || "tool", input: asText(item.arguments), startMs: nowMs, endMs: nowMs, readOnly: READ_ONLY.has(item.type ?? "") || undefined };
      steps.push(tool);
      if (item.tool_call_id) open.set(item.tool_call_id, tool);
    } else if (item.role === "tool_call_result") {
      const tool = open.get(item.tool_call_id ?? "");
      if (tool) Object.assign(tool, { output: asText(item.content), succeeded: item.successful });
    } else if ((item.role === "agent" || item.role === "user") && asText(item.content).trim()) {
      const begin = item.words?.find((word) => word.start !== undefined)?.start;
      const end = item.words?.findLast((word) => word.end !== undefined)?.end;
      const from = begin === undefined ? nowMs : startMs + begin * 1000;
      nowMs = Math.max(from, end === undefined ? from : startMs + end * 1000);
      steps.push({ kind: "turn", speaker: item.role === "agent" ? "agent" : "caller", text: asText(item.content).trim(), startMs: from, endMs: nowMs });
    }
  }
  return steps;
}

/** Reads the `call` of a Retell webhook. Null when it has no call id. */
export function retellCall(call: RetellCall): VoiceCall | null {
  if (!call.call_id) return null;
  const endMs = call.end_timestamp ?? call.start_timestamp ?? Date.now();
  const startMs = call.start_timestamp ?? endMs;
  const reason = call.disconnection_reason ?? "";
  // Webhooks carry the full text whatever the agent is set to store, so that setting is applied here.
  const storesNoText = call.data_storage_setting === "basic_attributes_only";
  // Only the transcript has a cleaned version. The summary can hold names and health details, so it stays out unless all text is stored.
  const storesEverything = !call.data_storage_setting || call.data_storage_setting === "everything";
  const transcript = storesNoText ? [] : storesEverything ? call.transcript_with_tool_calls : call.scrubbed_transcript_with_tool_calls;
  const cents = call.call_cost?.combined_cost;
  return {
    platform: "retell", id: asText(call.call_id), agentName: asText(call.agent_name || call.agent_id) || "Retell agent", startMs, endMs, untimed: call.start_timestamp === undefined && call.end_timestamp === undefined, endedReason: reason,
    platformError: BROKEN.test(reason) || call.call_status === "error" ? `Retell ended the call: ${reason || "error"}` : undefined,
    costUsd: cents === undefined ? undefined : cents / 100,
    summary: storesEverything ? asText(call.call_analysis?.call_summary) : undefined,
    steps: retellSteps(transcript ?? [], startMs),
    details: {
      type: call.call_type, direction: call.direction, agent_id: call.agent_id, agent_version: call.agent_version,
      response_ms_p50: call.latency?.e2e?.p50, response_ms_p90: call.latency?.e2e?.p90,
      platform_says_successful: call.call_analysis?.call_successful, caller_sentiment: call.call_analysis?.user_sentiment, voicemail: call.call_analysis?.in_voicemail,
    },
  };
}
