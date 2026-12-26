import { initialIdentity } from "@/lib/project-gate-state";

type SessionState = { data?: { session?: { id: string; activeOrganizationId?: string | null } | null } | null };
type SessionClient = { useSession: () => SessionState };

/**
 * The auth client as the Convex provider sees it. The provider keeps one token per session id, but a token also names
 * the active workspace, and switching workspace keeps the session. Here the id changes with the workspace, so a switch
 * fetches a new token at once. The workspace of the page's first token keeps the plain id, so that token is still used.
 */
export function workspaceSession<Client extends SessionClient>(client: Client, initialToken?: string | null): Client {
  const first = workspaceOf(initialIdentity(initialToken));
  const useSession = () => {
    const state = client.useSession();
    const session = state.data?.session;
    const workspace = session?.activeOrganizationId ?? "";
    if (!session || workspace === first) return state;
    return { ...state, data: { ...state.data, session: { ...session, id: `${session.id}:${workspace}` } } };
  };
  return new Proxy(client, { get: (target, key) => (key === "useSession" ? useSession : Reflect.get(target, key)) });
}

const workspaceOf = (identity: string | null) => identity?.slice(identity.indexOf(":") + 1) ?? "";
