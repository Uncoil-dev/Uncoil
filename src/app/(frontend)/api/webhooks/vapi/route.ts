import type { NextRequest } from "next/server";
import { withRequestId } from "@/lib/request-id";
import { vapiCall } from "@/lib/voice-calls/vapi";
import { checkAddress, receiveCall } from "../voice.ts";

export const POST = withRequestId((request: NextRequest) =>
  receiveCall(request, (body) => (body.message && typeof body.message === "object" ? vapiCall(body.message) : null)));

export const GET = withRequestId(checkAddress);
