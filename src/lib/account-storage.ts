import { removeLocalStorage } from "@/lib/safe-storage";

/** The storage key for something that belongs to one account, so the next person who signs in to this browser does not get it. */
export const accountKey = (key: string, account: string) => `${key}.${account}`;

/** Lists once saved without an account. Nobody can tell whose they are, so they are removed instead of shown. */
export function dropUnownedLists() {
  removeLocalStorage("uncoil.assistant.chats");
  removeLocalStorage("uncoil.alerts.savedViews");
}
