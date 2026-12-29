/** The parts of Cloudflare Turnstile that the sign-up form uses. */
export type TurnstileOptions = {
  sitekey: string;
  action: string;
  appearance: "interaction-only";
  theme: "light";
  size: "flexible" | "compact";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": () => boolean;
  "before-interactive-callback": () => void;
};
export type Turnstile = {
  render: (box: HTMLElement, options: TurnstileOptions) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

// Cloudflare asks for this exact address: a copy or a proxy breaks when it updates the script.
const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const ANSWER_WITHIN_MS = 10_000;

let script: Promise<Turnstile> | null = null;

function loadTurnstile(): Promise<Turnstile> {
  script ??= new Promise<Turnstile>((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = SCRIPT;
    tag.async = true;
    tag.onload = () => {
      const { turnstile } = window as { turnstile?: Turnstile };
      if (turnstile) resolve(turnstile);
      else reject(new Error("Turnstile did not start"));
    };
    tag.onerror = () => reject(new Error("Turnstile did not load"));
    document.head.append(tag);
  });
  // A later visit to the form in the same tab tries again.
  script.catch(() => { script = null; });
  return script;
}

/**
 * Starts the check as soon as the form is on screen, so the token is usually there before the
 * person is done typing. `onShown` runs when Cloudflare wants a click and shows its box.
 */
export function startSignUpCheck(siteKey: string, box: HTMLElement, onShown: () => void, load = loadTurnstile) {
  let turnstile: Turnstile | null = null;
  let id: string | null = null;
  let ready: string | null = null;
  let failed = false;
  let asking = false;
  let stopped = false;
  let waiting: ((token: string | null) => void) | null = null;

  function fail() {
    failed = true;
    waiting?.(null);
    waiting = null;
  }

  load().then((loaded) => {
    if (stopped) return;
    turnstile = loaded;
    id = loaded.render(box, {
      sitekey: siteKey,
      action: "sign-up",
      appearance: "interaction-only",
      theme: "light",
      // The wide box needs 300 pixels.
      size: box.clientWidth < 300 ? "compact" : "flexible",
      callback: (token) => {
        failed = asking = false;
        ready = token;
        waiting?.(token);
        waiting = null;
      },
      "expired-callback": () => { ready = null; },
      // Cloudflare tries again by itself, and a later success clears this.
      "error-callback": () => { fail(); return true; },
      "before-interactive-callback": () => { asking = true; onShown(); },
    });
  }).catch(fail);

  return {
    /**
     * The token for one sign-up, or null when the check could not run. The form sends the sign-up
     * either way: only the server knows whether it asks for the check, and it refuses a sign-up without one then.
     */
    token(): Promise<string | null> {
      if (ready) return Promise.resolve(ready);
      if (failed) return Promise.resolve(null);
      return new Promise((resolve) => {
        waiting = resolve;
        setTimeout(() => { if (!asking) resolve(null); }, ANSWER_WITHIN_MS);
      });
    },
    /** Tokens work once: call this after a sign-up that did not go through. */
    reset() {
      ready = null;
      if (id !== null) turnstile?.reset(id);
    },
    stop() {
      stopped = true;
      if (id !== null) turnstile?.remove(id);
    },
  };
}
