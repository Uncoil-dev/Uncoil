export type VoicePlatform = "retell" | "vapi";

export const VOICE_PLATFORMS: readonly { id: VoicePlatform; label: string; guide: string; wait: string }[] = [
  { id: "retell", label: "Retell", guide: "https://www.uncoil.dev/docs/retell", wait: "Retell sends a call after it has analyzed it, usually within a few minutes." },
  { id: "vapi", label: "Vapi", guide: "https://www.uncoil.dev/docs/vapi", wait: "Vapi sends a call a few seconds after it ends." },
];

/**
 * The address a voice platform sends finished calls to. Retell can only be given an address, so the key goes in it.
 * Vapi sends the key as a Bearer token instead.
 */
export function voiceAddress(platform: VoicePlatform, origin: string, key: string, client: string) {
  const query = [...(platform === "retell" ? [`key=${key}`] : []), ...(client.trim() ? [`client=${encodeURIComponent(client.trim())}`] : [])];
  return `${origin}/api/webhooks/${platform}${query.length ? `?${query.join("&")}` : ""}`;
}
