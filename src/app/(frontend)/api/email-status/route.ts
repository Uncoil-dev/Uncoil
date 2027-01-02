import { after } from "next/server";
import { readEmailsLeft, warnWhenLow } from "@/lib/email-room";

export const dynamic = "force-dynamic";

/** Tells the sign-up pages whether a confirmation email can go out now. An unknown count answers no problem. */
export async function GET() {
  const left = await readEmailsLeft();
  after(() => warnWhenLow(left));
  return Response.json({ full: left === 0 }, { headers: { "Cache-Control": "no-store" } });
}
