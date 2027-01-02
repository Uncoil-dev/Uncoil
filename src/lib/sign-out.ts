type SignOutClient = { signOut: (args: { fetchOptions: { onSuccess: () => void; onError: () => void } }) => Promise<unknown> };

/** Signs out from a dashboard menu. When that fails the person is still signed in, so they go to the sign-out page to try again. */
export async function signOutFromMenu(client: SignOutClient, go: (path: string) => void) {
  await client.signOut({ fetchOptions: { onSuccess: () => go("/"), onError: () => go("/sign-out") } }).catch(() => go("/sign-out"));
}
