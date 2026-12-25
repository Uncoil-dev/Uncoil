import type { NextRequest } from "next/server";
import { withRequestId } from "@/lib/request-id";
import { retellCall } from "@/lib/voice-calls/retell";
import { checkAddress, receiveCall } from "../voice.ts";

// Retell sends `call_analyzed` last, once per call, also for calls that never connected. It holds everything
// `call_ended` has plus the summary, so it is the only event stored.
export const POST = withRequestId((request: NextRequest) =>
  receiveCall(request, (body) => (body.event === "call_analyzed" && body.call && typeof body.call === "object" ? retellCall(body.call) : null)));

export const GET = withRequestId(checkAddress);
