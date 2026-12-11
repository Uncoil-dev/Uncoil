export const revalidate = 3600;

const SOURCE = "https://raw.githubusercontent.com/Uncoil-dev/skill/main/skills/connect-uncoil/SKILL.md";

const FALLBACK = `# Connect this coding agent to Uncoil

Follow the steps at ${SOURCE}. The user only clicks once in the browser; never ask them to paste a key.
`;

/**
 * The steps a coding agent follows when someone asks it to "connect to Uncoil". Served from the skill repository so
 * the site and the installable skill never drift apart.
 */
export async function GET() {
  let body = FALLBACK;
  try {
    const response = await fetch(SOURCE, { next: { revalidate: 3600 }, signal: AbortSignal.timeout(5000) });
    if (response.ok) body = (await response.text()).replace(/^---\n[\s\S]*?\n---\n+/, "");
  } catch {
    // GitHub unreachable: the fallback still points the agent at the steps.
  }
  return new Response(body, { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
