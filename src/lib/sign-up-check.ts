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
/** The same code the server gives a sign-up without a token, so both read the same to the person. */
const COULD_NOT_RUN = { code: "MISSING_RESPONSE" };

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
  let waiting: { resolve: (token: string) => void; reject: (reason: unknown) => void } | null = null;

  function fail() {
    failed = true;
    waiting?.reject(COULD_NOT_RUN);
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
        waiting?.resolve(token);
        waiting = null;
      },
      "expired-callback": () => { ready = null; },
      // Cloudflare tries again by itself, and a later success clears this.
      "error-callback": () => { fail(); return true; },
      "before-interactive-callback": () => { asking = true; onShown(); },
    });
  }).catch(fail);

  return {
    /** The token for one sign-up. Rejects with an error that `friendlyAuthError` can explain. */
    token(): Promise<string> {
      if (ready) return Promise.resolve(ready);
      if (failed) return Promise.reject(COULD_NOT_RUN);
      return new Promise((resolve, reject) => {
        waiting = { resolve, reject };
        setTimeout(() => { if (!asking) reject(COULD_NOT_RUN); }, ANSWER_WITHIN_MS);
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
