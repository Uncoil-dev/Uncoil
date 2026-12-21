"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthIdentity } from "@/components/auth/auth-identity-context";
import { dashboardCache, isAbortError, type LoadOptions } from "@/lib/client-cache";

type State<T> = { url: string | null; data: T | undefined; error: unknown; loading: boolean };

/**
 * Reads `url` through the dashboard cache. A kept answer shows on the first render (no empty flash
 * when coming back to a page); an answer older than `maxAgeMs` is shown while a fresh one loads.
 * The request is cancelled when the URL changes or the component unmounts. `null` reads nothing.
 */
export function useCachedJson<T>(url: string | null, { maxAgeMs = 30_000, validate }: Pick<LoadOptions, "maxAgeMs" | "validate"> = {}) {
  const scope = useAuthIdentity();
  const initial = (): State<T> => {
    const kept = url ? dashboardCache.peek<T>(scope, url) : undefined;
    return { url, data: kept?.value, error: null, loading: Boolean(url) && !(kept && kept.ageMs < maxAgeMs) };
  };
  const [state, setState] = useState<State<T>>(initial);
  const [round, setRound] = useState(0);
  const force = useRef(false);
  const validateRef = useRef(validate);
  useEffect(() => { validateRef.current = validate; }, [validate]);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const age = force.current ? 0 : maxAgeMs;
    force.current = false;
    dashboardCache
      .load<T>(scope, url, { maxAgeMs: age, signal: controller.signal, validate: validateRef.current })
      .then((data) => setState({ url, data, error: null, loading: false }))
      .catch((reason: unknown) => {
        if (isAbortError(reason)) return;
        setState((current) => ({ url, data: current.url === url ? current.data : undefined, error: reason, loading: false }));
      });
    return () => controller.abort();
  }, [url, scope, maxAgeMs, round]);

  /** Asks again even when the kept answer is still fresh. */
  const revalidate = useCallback(() => { force.current = true; setRound((value) => value + 1); }, []);
  const current = state.url === url ? state : initial();
  return { data: current.data, error: current.error, loading: current.loading, revalidate };
}
