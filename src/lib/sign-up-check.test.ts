import { afterEach, expect, it, vi } from "vitest";
import { friendlyAuthError } from "./auth-errors";
import { startSignUpCheck, type Turnstile, type TurnstileOptions } from "./sign-up-check";

const box = { clientWidth: 400 } as HTMLElement;

function fakeTurnstile() {
  let options!: TurnstileOptions;
  const widget: Turnstile = {
    render: vi.fn((_box: HTMLElement, given: TurnstileOptions) => { options = given; return "w1"; }),
    reset: vi.fn(),
    remove: vi.fn(),
  };
  return { widget, on: () => options };
}

afterEach(() => vi.useRealTimers());

it("waits for the check to finish, and asks for a new token after each try", async () => {
  const { widget, on } = fakeTurnstile();
  const check = startSignUpCheck("site-key", box, () => {}, async () => widget);
  const first = check.token();
  await vi.waitFor(() => expect(widget.render).toHaveBeenCalled());
  expect(on()).toMatchObject({ sitekey: "site-key", action: "sign-up", appearance: "interaction-only" });
  on().callback("one");
  expect(await first).toBe("one");

  check.reset();
  expect(widget.reset).toHaveBeenCalledWith("w1");
  const second = check.token();
  on().callback("two");
  expect(await second).toBe("two");
});

it("never hands out a token that has expired", async () => {
  const { widget, on } = fakeTurnstile();
  const check = startSignUpCheck("site-key", box, () => {}, async () => widget);
  await vi.waitFor(() => expect(widget.render).toHaveBeenCalled());
  on().callback("old");
  on()["expired-callback"]();
  const next = check.token();
  on().callback("fresh");
  expect(await next).toBe("fresh");
});

it("lets the sign-up go on without a token when an ad blocker stops the check, or it never answers", async () => {
  const blocked = startSignUpCheck("site-key", box, () => {}, () => Promise.reject(new Error("blocked")));
  expect(await blocked.token()).toBeNull();
  // Asked again after the failure, as on a second press of the button.
  expect(await blocked.token()).toBeNull();

  vi.useFakeTimers();
  const silent = startSignUpCheck("site-key", box, () => {}, () => new Promise(() => {}));
  const waiting = silent.token();
  await vi.advanceTimersByTimeAsync(10_000);
  expect(await waiting).toBeNull();
});

it("names another way in when the server asks for the check that could not run", () => {
  expect(friendlyAuthError({ code: "MISSING_RESPONSE", status: 400 })).toMatch(/ad blocker.*GitHub or Google/);
});

it("gives someone all the time they need once Cloudflare asks them to tick the box", async () => {
  vi.useFakeTimers();
  const { widget, on } = fakeTurnstile();
  const shown = vi.fn();
  const check = startSignUpCheck("site-key", box, shown, async () => widget);
  const token = check.token();
  await vi.advanceTimersByTimeAsync(1_000);
  on()["before-interactive-callback"]();
  expect(shown).toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(60_000);
  on().callback("ticked");
  expect(await token).toBe("ticked");
});

it("removes the widget when the form goes away, also while the script is still loading", async () => {
  const { widget } = fakeTurnstile();
  let loaded!: (widget: Turnstile) => void;
  const early = startSignUpCheck("site-key", box, () => {}, () => new Promise((resolve) => { loaded = resolve; }));
  early.stop();
  loaded(widget);
  await Promise.resolve();
  expect(widget.render).not.toHaveBeenCalled();

  const late = startSignUpCheck("site-key", box, () => {}, async () => widget);
  await vi.waitFor(() => expect(widget.render).toHaveBeenCalled());
  late.stop();
  expect(widget.remove).toHaveBeenCalledWith("w1");
});
