import { isBrowserProbe } from "@/lib/browser-lead";
import { NextRequest, NextResponse } from "next/server";
import { api } from "convex/_generated/api";
import { getConvexClient } from "@/lib/convex";
import { ConvexError } from "convex/values";
import { consumeRateLimit } from "@/lib/redis-cache";
import { createHash } from "node:crypto";
import { leadInputError } from "@/lib/lead-input";
import { getClientIp } from "@/lib/client-ip";

const clean = (value: unknown) => typeof value === "string" ? value.trim() : "";
// 303 sends the browser back with GET; the default 307 would replay the form POST against the page.
const backToContact = (request: NextRequest, result: "success" | "error") => NextResponse.redirect(new URL(`/contact?submitted=${result}`, request.url), 303);
export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  let browserForm = false;
  try {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) { body = Object.fromEntries((await request.formData()).entries()); browserForm = true; }
    else {
      const parsed = await request.json();
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Invalid body");
      body = parsed as Record<string, unknown>;
    }
  } catch { return NextResponse.json({ error: "Invalid request" }, { status: 422 }); }
  if (JSON.stringify(body).length > 16_000) return browserForm ? backToContact(request, "error") : NextResponse.json({ error: "Invalid request" }, { status: 422 });
  if (clean(body.website)) return browserForm ? backToContact(request, "success") : NextResponse.json({ ok: true });
  const inputError = leadInputError(body);
  if (inputError) return browserForm ? backToContact(request, "error") : NextResponse.json({ error: inputError }, { status: 422 });
  const name = clean(body.name) || (clean(body.intent) === "newsletter" ? "Newsletter subscriber" : "Website visitor"), email = clean(body.email).toLowerCase(), message = clean(body.message) || (clean(body.intent) === "newsletter" ? "Newsletter subscription" : "Contact request");
  if (isBrowserProbe({ name, email })) return browserForm ? backToContact(request, "success") : NextResponse.json({ ok: true });
  const sourcePath = clean(body.sourcePath) || "/contact";
  const dedupeKey = createHash("sha256").update(`${email}|${sourcePath}|${message}`).digest("hex").slice(0, 32);
  try {
    const ip = getClientIp(request.headers);
    let rate = { allowed: true };
    try { rate = await consumeRateLimit(`uncoil:lead:${ip}`, 1, 5, 600); } catch { /* Redis is optional for local development. */ }
    if (!rate.allowed) return NextResponse.json({ error: "Please try again later" }, { status: 429 });
    const intent = clean(body.intent) || "contact";
    const marketingConsent = body.marketingConsent === true || clean(body.marketingConsent).toLowerCase() === "true" || intent === "newsletter";
    // Convex stores the lead, throttles repeat senders and emails it to the team.
    // Without a known IP every visitor would share one key, so the per-sender limit is skipped.
    const sourceKey = ip === "unknown" ? undefined : createHash("sha256").update(`lead-source|${ip}`).digest("hex").slice(0, 32);
    await getConvexClient().mutation(api.leads.submit, { name, email, company: clean(body.company) || undefined, intent, role: clean(body.role) || undefined, useCase: clean(body.useCase) || undefined, stack: clean(body.stack) || undefined, message, preferredTime: clean(body.preferredTime) || undefined, marketingConsent, sourcePath, campaign: clean(body.campaign) || undefined, dedupeKey, sourceKey });
    return browserForm ? backToContact(request, "success") : NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof ConvexError) return browserForm ? backToContact(request, "error") : NextResponse.json({ error: "Please try again later" }, { status: 429 });
    return NextResponse.json({ error: "Unable to submit" }, { status: 503 });
  }
}
