import { asText, type VoiceCall, type VoiceStep, type VoiceTool } from "./call.ts";

type VapiMessage = {
  role?: string; message?: unknown; time?: number; endTime?: number;
  toolCalls?: { id?: string; type?: string; name?: string; function?: { name?: string; arguments?: unknown } }[];
  toolCallId?: string; name?: string; result?: unknown;
};
type VapiReport = {
  type?: string; endedReason?: string; cost?: number; startedAt?: string; endedAt?: string; timestamp?: number; assistantVersion?: string | null;
  artifact?: { messages?: VapiMessage[]; performanceMetrics?: { turnLatencyAverage?: number } };
  analysis?: { summary?: string; successEvaluation?: unknown };
  assistant?: { name?: string }; call?: { id?: string; type?: string; assistantId?: string; startedAt?: string; endedAt?: string; createdAt?: string; assistant?: { name?: string } };
};

/** Endings where Vapi, a provider or the phone line broke the call. A busy line, silence or voicemail is a normal ending. */
const BROKEN = /error|fault|failed|assistant-not-|assistant-request-returned-(?:un|in|no-)|worker-shutdown|closed-websocket|call\.start\./;

/** Vapi's own tools that only steer the call. */
const CALL_CONTROL = /^(?:end_?call|dtmf|voicemail)/i;

function vapiSteps(messages: VapiMessage[], startMs: number): VoiceStep[] {
  const steps: VoiceStep[] = [];
  const open = new Map<string, VoiceTool>();
  let nowMs = startMs;
  for (const message of messages) {
    const from = message.time ?? nowMs;
    if (message.role === "tool_calls") {
      for (const call of message.toolCalls ?? []) {
        const name = asText(call.function?.name || call.name || call.type) || "tool";
        const tool: VoiceTool = { kind: "tool", name, input: asText(call.function?.arguments), startMs: from, endMs: from, readOnly: CALL_CONTROL.test(name) || undefined };
        steps.push(tool);
        if (call.id) open.set(call.id, tool);
      }
    } else if (message.role === "tool_call_result") {
      const tool = open.get(message.toolCallId ?? "");
      if (tool) Object.assign(tool, { output: asText(message.result), endMs: Math.max(tool.startMs, from) });
    } else if ((message.role === "bot" || message.role === "assistant" || message.role === "user") && asText(message.message).trim()) {
      const endMs = Math.max(from, message.endTime ?? from);
      steps.push({ kind: "turn", speaker: message.role === "user" ? "caller" : "agent", text: asText(message.message).trim(), startMs: from, endMs });
    }
    nowMs = Math.max(nowMs, from);
  }
  return steps;
}

const ms = (value: string | undefined) => (value ? Date.parse(value) || undefined : undefined);

/** Reads the `message` of a Vapi end-of-call report. Null for other messages and for a report without a call id. */
export function vapiCall(report: VapiReport): VoiceCall | null {
  const call = report.call;
  if (report.type !== "end-of-call-report" || !call || !asText(call.id).trim()) return null;
  // The report's own timestamp stays the same when it is sent again, so a call without times is still stored once.
  const known = ms(report.endedAt) ?? ms(call.endedAt) ?? (report.timestamp || ms(call.createdAt));
  const endMs = known ?? Date.now();
  const startMs = ms(report.startedAt) ?? ms(call.startedAt) ?? endMs;
  const reason = report.endedReason ?? "";
  return {
    platform: "vapi", id: asText(call.id).trim(), agentName: asText(report.assistant?.name || call.assistant?.name || call.assistantId) || "Vapi assistant", startMs, endMs, untimed: known === undefined, endedReason: reason,
    platformError: BROKEN.test(reason) ? `Vapi ended the call: ${reason}` : undefined,
    costUsd: report.cost, summary: asText(report.analysis?.summary),
    steps: vapiSteps(report.artifact?.messages ?? [], startMs),
    details: {
      type: call.type, agent_id: call.assistantId, agent_version: report.assistantVersion ?? undefined, response_ms_average: report.artifact?.performanceMetrics?.turnLatencyAverage,
      platform_says_successful: report.analysis?.successEvaluation === undefined || report.analysis.successEvaluation === null ? undefined : asText(report.analysis.successEvaluation),
    },
  };
}
