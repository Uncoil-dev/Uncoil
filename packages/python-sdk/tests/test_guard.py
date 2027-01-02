import contextvars
import asyncio
import json
import os
import pathlib
import signal
import threading
import time
import pytest
import uncoil
from uncoil import GuardPolicy, GuardStep, GuardStopError, RemoteKillSwitch, SpendGuard, fingerprint
from uncoil import guard as guard_module
from test_steps import Recorder

LLM = GuardStep("chat", "llm", "plan the trip")


def tool(value):
    return GuardStep("search", "tool", value)


def run(guard, step, **result):
    reserved = guard.before_step(step)
    guard.after_step(step, result, reserved)


def stop_of(fn):
    with pytest.raises(GuardStopError) as caught:
        fn()
    return caught.value.receipt


@pytest.fixture(autouse=True)
def clean_registry():
    yield
    uncoil.resume_all()


def test_fingerprint_matches_the_typescript_sdk():
    # Value computed by the TypeScript fingerprint() for the same string.
    assert fingerprint("hello world") == "d58b3fa7"
    assert fingerprint({"b": 1.0, "a": [1, None]}) == fingerprint('{"a":[1,null],"b":1}')


class TestCostCap:
    def test_refuses_the_step_that_would_cross_the_cap_using_the_largest_step_as_reservation(self):
        guard = SpendGuard(GuardPolicy(max_cost_usd=1), run_id="run-1", agent="planner")
        run(guard, LLM, cost_usd=0.4, input_tokens=100, output_tokens=20, output="a")
        run(guard, GuardStep("chat", "llm", "next"), cost_usd=0.3, output="b")
        receipt = stop_of(lambda: guard.before_step(GuardStep("chat", "llm", "third")))
        assert receipt["primitive"] == "cost_cap" and receipt["reason"] == "max_cost_usd"
        assert receipt["threshold"] == 1 and receipt["failedClosed"] is False
        assert (receipt["runId"], receipt["agent"], receipt["attemptedStep"]) == ("run-1", "planner", {"name": "chat", "type": "llm"})
        assert receipt["spent"]["tokens"] == 120 and receipt["spent"]["steps"] == 2
        assert receipt["spent"]["costUsd"] == pytest.approx(0.7) and receipt["observed"] == pytest.approx(1.1)
        assert len(receipt["trail"]) == 2

    def test_counts_reservations_of_steps_still_in_flight(self):
        guard = SpendGuard(GuardPolicy(max_cost_usd=1, estimate_cost_usd=lambda step: 0.4))
        guard.before_step(tool(1))
        guard.before_step(tool(2))
        assert stop_of(lambda: guard.before_step(tool(3)))["reason"] == "max_cost_usd"

    def test_warns_once_when_a_dollar_cap_gets_model_calls_without_a_cost(self, monkeypatch, capsys):
        monkeypatch.setattr(guard_module, "_warned_no_cost", False)
        run(SpendGuard(GuardPolicy(max_cost_usd=1)), LLM, cost_usd=0.1)
        run(SpendGuard(GuardPolicy(max_steps=5)), LLM, input_tokens=10)
        assert capsys.readouterr().err == ""
        capped = SpendGuard(GuardPolicy(max_cost_usd=1, loop=False))
        run(capped, LLM, input_tokens=10)
        run(capped, LLM, input_tokens=10)
        assert capsys.readouterr().err.count("calculate_cost") == 1

    def test_stops_on_token_step_and_time_ceilings(self, monkeypatch):
        tokens = SpendGuard(GuardPolicy(max_tokens=50))
        run(tokens, LLM, input_tokens=40, output_tokens=10)
        receipt = stop_of(lambda: tokens.before_step(LLM))
        assert (receipt["reason"], receipt["threshold"], receipt["observed"]) == ("max_tokens", 50, 50)

        steps = SpendGuard(GuardPolicy(max_steps=1, loop=False))
        run(steps, LLM)
        receipt = stop_of(lambda: steps.before_step(LLM))
        assert (receipt["reason"], receipt["threshold"], receipt["observed"]) == ("max_steps", 1, 2)

        now = [1_000_000.0]
        monkeypatch.setattr(guard_module, "_now_ms", lambda: now[0])
        timed = SpendGuard(GuardPolicy(max_duration_ms=1000))
        now[0] += 1000
        assert stop_of(lambda: timed.before_step(LLM))["reason"] == "max_duration_ms"


class TestLoopStop:
    def test_trips_before_a_fourth_identical_call_with_the_same_result(self):
        guard = SpendGuard()
        for _ in range(3):
            run(guard, tool({"q": "weather oslo"}), output="no results")
        receipt = stop_of(lambda: guard.before_step(tool({"q": "weather oslo"})))
        assert (receipt["primitive"], receipt["reason"], receipt["threshold"]) == ("loop_stop", "repeated_action", 3)

    def test_allows_the_same_call_while_its_results_change(self):
        guard = SpendGuard()
        for page in range(6):
            run(guard, tool({"q": "docs"}), output=f"page {page}")
        guard.before_step(tool({"q": "docs"}))

    def test_treats_calls_that_differ_only_by_ids_or_timestamps_as_the_same(self):
        assert fingerprint({"at": "2026-12-06T01:00:00.000Z", "id": "5f0c3e9a-1b2c-4d5e-8f90-123456789abc"}) == \
            fingerprint({"id": "0a0b0c0d-1111-2222-3333-444455556666", "at": "2026-12-07T09:30:12Z"})
        assert fingerprint("page 1") != fingerprint("page 2")

    def test_trips_on_an_oscillating_cycle(self):
        guard = SpendGuard()
        for _ in range(3):
            run(guard, tool("open file"), output="draft")
            run(guard, LLM, output="rewrite it")
        receipt = stop_of(lambda: guard.before_step(tool("open file")))
        assert (receipt["primitive"], receipt["reason"]) == ("loop_stop", "action_cycle")

    def test_trips_when_different_calls_keep_failing_with_the_same_error(self):
        guard = SpendGuard()
        for q in "abc":
            run(guard, tool(q), error=RuntimeError("rate limited, retry after 30s"))
        receipt = stop_of(lambda: guard.before_step(tool("d")))
        assert (receipt["primitive"], receipt["reason"]) == ("loop_stop", "repeated_error")
        assert "rate limited" in receipt["trail"][-1]["error"]


class TestKillSwitch:
    def test_stops_mid_run_keeps_refusing_and_reports_once(self):
        stops = []
        guard = SpendGuard(GuardPolicy(on_stop=stops.append), run_id="run-9")
        in_flight = guard.before_step(LLM)
        guard.checkpoint({"done": ["step 1"]})
        guard.kill("Stopped from the dashboard.")
        assert guard.stopped_event.is_set()
        guard.after_step(LLM, {"cost_usd": 0.2}, in_flight)
        receipt = stop_of(lambda: guard.before_step(tool("next")))
        assert (receipt["primitive"], receipt["reason"], receipt["message"], receipt["checkpoint"]) == ("kill_switch", "killed", "Stopped from the dashboard.", {"done": ["step 1"]})
        assert stop_of(lambda: guard.before_step(tool("again"))) is receipt
        assert len(stops) == 1

    def test_kill_run_and_kill_agent_reach_runs_in_progress(self):
        a, b = SpendGuard(run_id="r1", agent="planner"), SpendGuard(run_id="r2", agent="writer")
        assert uncoil.kill_run("r1") and not uncoil.kill_run("missing")
        uncoil.kill_agent("writer")
        assert a.stopped and b.stopped["message"] == 'Agent "writer" stopped by kill switch.'
        assert SpendGuard(agent="writer").stopped  # a killed agent refuses new runs
        uncoil.resume_agent("writer")
        assert not SpendGuard(agent="writer").stopped


class TestFailClosed:
    def test_stops_the_run_with_a_receipt_when_a_check_raises(self):
        def estimate(step): raise RuntimeError("price table missing")
        guard = SpendGuard(GuardPolicy(max_cost_usd=5, estimate_cost_usd=estimate))
        receipt = stop_of(lambda: guard.before_step(LLM))
        assert (receipt["primitive"], receipt["reason"], receipt["failedClosed"]) == ("cost_cap", "check_failed", True)
        assert "price table missing" in receipt["message"]
        with pytest.raises(GuardStopError):
            guard.before_step(tool("x"))

    def test_treats_a_nonsense_estimate_as_a_failed_check(self):
        guard = SpendGuard(GuardPolicy(max_cost_usd=5, estimate_cost_usd=lambda step: float("nan")))
        receipt = stop_of(lambda: guard.before_step(LLM))
        assert (receipt["reason"], receipt["failedClosed"]) == ("check_failed", True)


class FakeOpenAI:
    """A provider client with the shape wrap_openai proxies; every call answers with fixed usage."""
    def __init__(self):
        self.calls = 0
        outer = self

        class Completions:
            def create(self, **params):
                outer.calls += 1
                return {"model": params["model"], "choices": [{"message": {"content": f"answer {outer.calls}"}}], "usage": {"prompt_tokens": 1000, "completion_tokens": 200}}
        self.chat = type("Chat", (), {"completions": Completions()})()


class TestInTracedRun:
    def setup_method(self):
        self.client = Recorder()

    def agent(self, guard, body, name="planner"):
        with uncoil.span(name, type="agent", client=self.client, run_id=f"run-{time.time_ns()}", root=True, guard=guard):
            return body()

    def stop_step(self):
        return next(s for s in self.client.sent if s.get("toolName") == "guard_stop")

    def test_refuses_the_model_call_that_would_cross_the_cost_cap_before_the_provider_is_called(self):
        provider = FakeOpenAI()
        openai = uncoil.wrap_openai(provider, client=self.client, calculate_cost=lambda usage: (usage["input_tokens"] + usage["output_tokens"]) / 1000 * 0.25)

        def body():
            for i in range(5):
                openai.chat.completions.create(model="m", messages=[{"role": "user", "content": f"turn {i}"}])
        with pytest.raises(GuardStopError):
            self.agent(GuardPolicy(max_cost_usd=0.8), body)
        assert provider.calls == 2
        receipt = self.stop_step()["metadata"]["guardReceipt"]
        assert (receipt["primitive"], receipt["reason"], receipt["threshold"]) == ("cost_cap", "max_cost_usd", 0.8)
        assert receipt["spent"]["costUsd"] == pytest.approx(0.6) and receipt["spent"]["steps"] == 2

    def test_safe_guard_stops_at_100_steps_3_repeats_and_5_dollars(self):
        def many():
            for i in range(101):
                with uncoil.span("step", type="tool", input=i, client=self.client):
                    pass
        with pytest.raises(GuardStopError) as steps:
            self.agent("safe", many)
        assert (steps.value.receipt["reason"], steps.value.receipt["threshold"]) == ("max_steps", 100)

        def same():
            for _ in range(4):
                with uncoil.span("lookup", type="tool", input="q", client=self.client) as step:
                    step.set_output("same")
        with pytest.raises(GuardStopError) as repeats:
            self.agent("safe", same)
        assert (repeats.value.receipt["reason"], repeats.value.receipt["threshold"]) == ("repeated_action", 3)

        def pricey():
            with uncoil.span("big", type="llm", input="a", client=self.client) as step:
                step.set(cost_usd=5)
            with uncoil.span("next", type="tool", input="b", client=self.client):
                pass
        with pytest.raises(GuardStopError) as cost:
            self.agent("safe", pricey)
        assert (cost.value.receipt["reason"], cost.value.receipt["threshold"]) == ("max_cost_usd", 5)

    def test_dry_run_records_the_would_have_stopped_span_once_and_lets_the_run_finish(self, capsys):
        seen = []

        def body():
            for i in range(5):
                with uncoil.span("step", type="tool", input=i, client=self.client):
                    pass
            return "done"
        assert self.agent(GuardPolicy(max_steps=2, dry_run=True, on_stop=seen.append), body) == "done"
        stops = [s for s in self.client.sent if s.get("toolName") == "guard_stop"]
        assert len(stops) == 1 and len(seen) == 1
        assert stops[0]["metadata"]["dry_run"] is True and stops[0]["metadata"]["guardReceipt"]["reason"] == "max_steps"
        assert "errorType" not in stops[0]
        assert capsys.readouterr().err.count("dry run") == 1

    def test_rejects_a_guard_value_that_is_neither_safe_nor_a_policy(self):
        with pytest.raises(TypeError):
            uncoil.guard.resolve_guard("strict")
        assert uncoil.guard.resolve_guard(None) is None

    def test_stops_a_tool_loop_that_keeps_getting_the_same_answer(self):
        calls = []

        def body():
            while True:
                with uncoil.span("lookup", type="tool", input={"q": "x"}, client=self.client) as step:
                    calls.append(1)
                    step.set_output("no results")
        with pytest.raises(GuardStopError):
            self.agent(GuardPolicy(), body)
        assert len(calls) == 3
        assert self.stop_step()["metadata"]["guardReceipt"]["reason"] == "repeated_action"

    def test_wrapped_tools_are_checked_before_they_run(self):
        search = uncoil.trace_tools({"search": lambda q: "none"}, client=self.client)["search"]
        calls = []
        tools = uncoil.trace_tools({"search": lambda q: calls.append(q) or "none"}, client=self.client)

        def body():
            for _ in range(5):
                tools["search"]("same")
        with pytest.raises(GuardStopError):
            self.agent(GuardPolicy(), body)
        assert len(calls) == 3 and search("x") == "none"

    def test_kill_switch_ends_the_run_and_blocks_new_runs_of_that_agent_until_resumed(self):
        def body():
            uncoil.kill_agent("planner", "Stopped from the terminal.")
            with uncoil.span("slow tool", type="tool", client=self.client):
                return "done"  # ignores the stop; the run still ends as stopped
        with pytest.raises(GuardStopError) as caught:
            self.agent(GuardPolicy(), body)
        assert caught.value.receipt["primitive"] == "kill_switch"
        assert self.stop_step()["errorMessage"] == "Stopped from the terminal."
        ran = []
        with pytest.raises(GuardStopError):
            self.agent(GuardPolicy(), lambda: ran.append(1))
        assert not ran
        uncoil.resume_agent("planner")
        assert self.agent(GuardPolicy(), lambda: "ran") == "ran"

    def test_keeps_error_text_out_of_the_receipt_metadata_when_content_capture_is_off(self):
        self.client.capture_content = False

        def fail():
            raise RuntimeError("secret customer text")

        def body():
            for q in "abcd":
                try:
                    with uncoil.span("lookup", type="tool", input=q, client=self.client):
                        fail()
                except RuntimeError:
                    pass
        with pytest.raises(GuardStopError):
            self.agent(GuardPolicy(), body)
        assert "secret customer text" not in repr(self.stop_step()["metadata"])

    def test_fails_closed_and_records_the_receipt_when_a_check_breaks(self):
        provider = FakeOpenAI()
        openai = uncoil.wrap_openai(provider, client=self.client)

        def estimate(step): raise RuntimeError("no price for model")
        with pytest.raises(GuardStopError, match="no price for model"):
            self.agent(GuardPolicy(max_cost_usd=1, estimate_cost_usd=estimate), lambda: openai.chat.completions.create(model="m", messages=[]))
        assert provider.calls == 0
        stop = self.stop_step()
        assert (stop["spanType"], stop["errorType"]) == ("error", "GuardStopError")
        assert stop["metadata"]["guardReceipt"]["failedClosed"] is True
        assert any(s["spanType"] == "error" and s["toolName"] == "planner" for s in self.client.sent)

    def test_async_runs_are_guarded_and_unguarded_runs_are_untouched(self):
        async def work():
            with uncoil.span("planner", type="agent", client=self.client, run_id="run-async", root=True, guard=GuardPolicy(max_steps=1, loop=False)):
                for _ in range(2):
                    with uncoil.span("think", client=self.client):
                        await asyncio.sleep(0)
        with pytest.raises(GuardStopError):
            asyncio.run(work())
        with uncoil.span("plain", client=self.client, root=True, run_id="run-plain"):
            for _ in range(10):
                with uncoil.span("same", client=self.client):
                    pass
        assert [s for s in self.client.sent if s["runId"] == "run-plain" and s["spanType"] == "error"] == []


class FakeHttp:
    """Stands in for the HTTP layer: records ingest posts and answers kill switch lookups."""
    def __init__(self, answer, post_fails=False):
        self.answer, self.urls, self.post_fails = answer, [], post_fails

    def get(self, url, headers=None, params=None, timeout=None):
        self.urls.append((url, params, headers["Authorization"]))
        return self.answer()

    def post(self, *args, **kwargs):
        raise ConnectionError("trace export down")


class Reply:
    def __init__(self, body, status=200): self.body, self.status_code = body, status
    def json(self): return self.body


class RemoteClient(Recorder):
    def __init__(self, answer):
        super().__init__()
        self._http = FakeHttp(answer)


def remote_run(client, run_id, body, kill_switch, loop=False):
    with uncoil.span("planner", type="agent", client=client, run_id=run_id, root=True, guard=GuardPolicy(remote_kill_switch=kill_switch, loop=loop)):
        return body()


class TestRemoteKillSwitch:
    def test_stops_a_run_when_an_agent_halt_is_flipped_mid_run_with_one_receipt(self):
        halted = []
        client = RemoteClient(lambda: Reply({"halted": True, "scope": "agent", "reason": "runaway planner"} if halted else {"halted": False}))

        def body():
            while True:
                time.sleep(0.002)
                with uncoil.span("think", type="llm", client=client):
                    halted.append(1)
        with pytest.raises(GuardStopError) as caught:
            remote_run(client, "run-remote", body, {"refresh_ms": 5})
        assert (caught.value.receipt["primitive"], caught.value.receipt["scope"], caught.value.receipt["message"]) == ("kill_switch", "agent", "runaway planner")
        url, params, auth = client._http.urls[0]
        assert url.endswith("/api/guard/halts") and params == {"runId": "run-remote", "agent": "planner"} and auth.startswith("Bearer ")
        time.sleep(0.02)
        assert len([s for s in client.sent if s.get("toolName") == "guard_stop"]) == 1

    def test_does_not_start_a_run_when_the_kill_switch_cannot_be_reached(self):
        client = RemoteClient(lambda: Reply({"error": "down"}, 503))
        ran = []
        with pytest.raises(GuardStopError) as caught:
            remote_run(client, "run-down", lambda: ran.append(1), True)
        assert (caught.value.receipt["reason"], caught.value.receipt["failedClosed"]) == ("check_failed", True)
        assert not ran

    def test_stops_once_the_switch_has_been_unreachable_longer_than_max_stale_ms(self):
        state = {"up": True}

        def answer():
            if state["up"]: return Reply({"halted": False})
            raise ConnectionError("fetch failed")
        client = RemoteClient(answer)

        def body():
            state["up"] = False
            while True:
                time.sleep(0.005)
                with uncoil.span("think", type="llm", client=client):
                    pass
        with pytest.raises(GuardStopError) as caught:
            remote_run(client, "run-stale", body, {"refresh_ms": 5, "max_stale_ms": 30})
        assert (caught.value.receipt["reason"], caught.value.receipt["failedClosed"]) == ("check_failed", True)

    def test_keeps_a_healthy_run_going_when_only_sending_traces_fails(self):
        client = uncoil.UncoilClient(api_key="uncoil_sk_live_eu_test", on_error=lambda error: None)
        client._http = FakeHttp(lambda: Reply({"halted": False}), post_fails=True)

        def body():
            for i in range(3):
                with uncoil.span(f"step {i}", type="tool", client=client):
                    pass
            return "done"
        assert remote_run(client, "run-ok", body, True) == "done"

    def test_applies_the_lower_of_the_project_cap_and_its_own_and_keeps_the_last_cap_when_a_check_fails(self):
        replies = [Reply({"halted": False, "maxCostUsd": 1.0}), Reply({"halted": False, "maxCostUsd": 1.0})]
        def answer():
            if replies: return replies.pop(0)
            raise ConnectionError("down")
        client = RemoteClient(answer)
        def body():
            with uncoil.span("llm", type="llm", client=client) as s:
                s.set(cost_usd=0.6)
            with uncoil.span("llm", type="llm", client=client) as s:
                s.set(cost_usd=0.6)
            with uncoil.span("never", type="tool", client=client):
                pass
        policy = GuardPolicy(max_cost_usd=5, remote_kill_switch={"refresh_ms": 5, "max_stale_ms": 60000})
        with pytest.raises(GuardStopError) as caught:
            with uncoil.span("planner", type="agent", client=client, run_id="run-cap", root=True, guard=policy):
                time.sleep(0.05)  # background checks run, then start failing
                body()
        assert (caught.value.receipt["reason"], caught.value.receipt["threshold"]) == ("max_cost_usd", 1.0)

    def test_a_remote_check_object_is_accepted_directly(self):
        guard = SpendGuard(GuardPolicy(remote=RemoteKillSwitch(check=lambda: {"halted": True, "scope": "project", "reason": "paused"})))
        guard.start()
        assert guard.stopped["scope"] == "project"
        guard.close()


def test_a_check_that_answers_after_the_run_ended_does_not_stop_it():
    calls = []
    guard = SpendGuard(GuardPolicy(remote=RemoteKillSwitch(check=lambda: calls.append(1) or (guard.close() if len(calls) > 1 else None) or {"halted": len(calls) > 1}, refresh_ms=5)))
    guard.start()
    time.sleep(0.1)
    assert guard.stopped is None
    assert len(calls) == 2


class TestStopErrorFields:
    def error_of(self, fn):
        with pytest.raises(GuardStopError) as caught:
            fn()
        return caught.value

    def test_names_the_cost_limit_the_value_reached_and_the_spend(self):
        guard = SpendGuard(GuardPolicy(max_cost_usd=1))
        run(guard, LLM, cost_usd=0.4, input_tokens=10, output_tokens=5, output="a")
        run(guard, GuardStep("chat", "llm", "b"), cost_usd=0.3, output="b")
        error = self.error_of(lambda: guard.before_step(GuardStep("chat", "llm", "c")))
        assert (error.primitive, error.reason, error.limit, error.failed_closed) == ("cost_cap", "max_cost_usd", 1, False)
        assert error.observed == pytest.approx(1.1)
        assert "limit $1; reached $1.1" in str(error)
        assert "spent $0.7, 15 tokens, 2 steps" in str(error)
        assert "https://uncoil.dev/docs/spend-guard" in str(error)

    def test_names_the_step_limit(self):
        guard = SpendGuard(GuardPolicy(max_steps=1))
        run(guard, tool("a"))
        error = self.error_of(lambda: guard.before_step(tool("b")))
        assert (error.reason, error.limit, error.observed) == ("max_steps", 1, 2)
        assert "limit 1 steps; reached 2 steps" in str(error)

    def test_names_a_loop_stop(self):
        guard = SpendGuard(GuardPolicy(loop={"max_repeats": 2}))
        def go():
            for _ in range(5):
                run(guard, tool("same"), output="same")
        error = self.error_of(go)
        assert (error.primitive, error.reason, error.limit, error.observed) == ("loop_stop", "repeated_action", 2, 2)

    def test_names_the_kill_switch_scope_and_reason(self):
        guard = SpendGuard(agent="planner")
        guard.kill("Paused from the dashboard.", "agent")
        error = self.error_of(lambda: guard.before_step(tool("x")))
        assert (error.primitive, error.reason, error.scope, error.limit) == ("kill_switch", "killed", "agent", None)
        assert "Paused from the dashboard. [reason killed; scope agent;" in str(error)

    def test_marks_a_check_that_could_not_run_as_failed_closed(self):
        def broken(_step):
            raise RuntimeError("no price")
        guard = SpendGuard(GuardPolicy(max_cost_usd=1, estimate_cost_usd=broken))
        error = self.error_of(lambda: guard.before_step(GuardStep("chat", "llm", "x")))
        assert (error.reason, error.failed_closed) == ("check_failed", True)


class TestPerUserAndSessionCaps:
    @pytest.fixture(autouse=True)
    def fresh_ledgers(self):
        uncoil.reset_guard_spend()
        yield
        uncoil.reset_guard_spend()

    def test_stops_a_user_across_runs_until_the_window_passes(self, monkeypatch):
        now = [1_000_000.0]
        monkeypatch.setattr(guard_module, "_now_ms", lambda: now[0])
        policy = GuardPolicy(max_cost_per_user_usd=1, user_window_ms=60_000)
        first = SpendGuard(policy, user_id="u1")
        run(first, LLM, cost_usd=0.6, output="a")
        run(first, tool(2), cost_usd=0.5, output="b")
        receipt = stop_of(lambda: SpendGuard(policy, user_id="u1").before_step(tool(3)))
        assert (receipt["primitive"], receipt["reason"], receipt["threshold"]) == ("cost_cap", "user_cap", 1)
        assert receipt["observed"] == pytest.approx(1.1)
        # Another user and a run with no user id are unaffected.
        SpendGuard(policy, user_id="u2").before_step(tool(4))
        SpendGuard(policy).before_step(tool(5))
        now[0] += 60_001
        SpendGuard(policy, user_id="u1").before_step(tool(6))

    def test_caps_a_session_without_a_window(self):
        policy = GuardPolicy(max_cost_per_session_usd=0.5)
        run(SpendGuard(policy, session_id="s1"), LLM, cost_usd=0.5, output="a")
        assert stop_of(lambda: SpendGuard(policy, session_id="s1").before_step(tool(2)))["reason"] == "session_cap"
        SpendGuard(policy, session_id="s2").before_step(tool(2))

    def test_tracks_at_most_1000_users_forgetting_the_least_recently_used(self):
        policy = GuardPolicy(max_cost_per_user_usd=1)
        for i in range(1001):
            run(SpendGuard(policy, user_id=f"user-{i}"), tool(i), cost_usd=2, output=i)
        SpendGuard(policy, user_id="user-0").before_step(tool(0))
        assert stop_of(lambda: SpendGuard(policy, user_id="user-1000").before_step(tool(0)))["reason"] == "user_cap"

    def test_trace_agent_keys_caps_by_the_clients_end_user_id(self):
        client = uncoil.UncoilClient(api_key="uncoil_sk_live_xxxxxxxxxxxx", end_user_id="user-9", enabled=False)
        policy = GuardPolicy(max_cost_per_user_usd=0.5)

        def chat():
            with uncoil.span("planner", type="agent", client=client, root=True, guard=policy):
                with uncoil.span("llm", type="llm") as step:
                    step.set(cost_usd=0.6)

        chat()
        with pytest.raises(GuardStopError) as caught:
            chat()
        assert caught.value.reason == "user_cap"


def test_the_end_of_a_long_input_counts_as_well_as_its_start():
    rules, guard = "Follow the house style. " * 500, SpendGuard()

    def write(email):
        step = GuardStep(name="chat", type="llm", input=rules + email)
        guard.before_step(step)
        guard.after_step(step, {"output": "spam"})
    for email in "abcdexxx": write(email)
    with pytest.raises(GuardStopError) as stop: write("x")
    assert stop.value.receipt["reason"] == "repeated_action"


def test_the_guard_reads_objects_that_point_at_each_other_quickly():
    people = [{"name": f"p{i}", "friends": []} for i in range(12)]
    for person in people: person["friends"].extend(other for other in people if other is not person)
    guard, started = SpendGuard(), time.perf_counter()
    for _ in range(3):
        step = GuardStep(name="count", type="tool", input=people)
        guard.before_step(step)
        guard.after_step(step, {"output": people})
    assert time.perf_counter() - started < 10


PARITY = json.loads((pathlib.Path(__file__).resolve().parents[2] / "guard-parity.json").read_text())


@pytest.mark.parametrize("case", PARITY["fingerprints"])
def test_fingerprints_match_the_shared_cases(case):
    if "hash" in case:
        assert fingerprint(case["value"]) == case["hash"]
    if "same_as" in case:
        assert fingerprint(case["value"]) == fingerprint(case["same_as"])


def _policy(spec):
    if spec == "safe":
        return uncoil.resolve_guard("safe")
    names = {"maxCostUsd": "max_cost_usd", "maxTokens": "max_tokens", "maxSteps": "max_steps", "maxDurationMs": "max_duration_ms", "maxRepeats": "max_repeats", "maxToolRepeats": "max_tool_repeats"}
    kwargs = {names[k]: v for k, v in spec.items() if k in names}
    if "loop" in spec:
        loop = spec["loop"]
        kwargs["loop"] = loop if loop is False else {names[k]: v for k, v in loop.items()}
    if "estimateCostUsd" in spec:
        kwargs["estimate_cost_usd"] = lambda step, value=spec["estimateCostUsd"]: value
    return GuardPolicy(**kwargs)


@pytest.mark.parametrize("case", PARITY["cases"], ids=lambda c: c["name"])
def test_stops_like_the_typescript_sdk(case):
    guard = SpendGuard(_policy(case["policy"]))
    if isinstance(case["policy"], dict) and case["policy"].get("killed"):
        guard.kill(case["policy"]["killed"])
    steps = [{"name": "s", "type": "tool", "input": i, "output": f"r{i}"} for i in range(101)] if case["steps"] == "repeat:101" else case["steps"]
    stopped_at, receipt = None, None
    for i, s in enumerate(steps):
        step = GuardStep(s["name"], s["type"], s.get("input"))
        try:
            reserved = guard.before_step(step)
            guard.after_step(step, {"cost_usd": s.get("costUsd"), "input_tokens": s.get("inputTokens"), "output_tokens": s.get("outputTokens"),
                                    "output": s.get("output"), "error": Exception(s["error"]) if "error" in s else None}, reserved)
        except GuardStopError as stop:
            stopped_at, receipt = i, stop.receipt
            break
    assert stopped_at == case["stopAt"]
    if case["stopAt"] is None:
        return
    assert receipt["primitive"] == case["primitive"] and receipt["reason"] == case["reason"]
    assert receipt["failedClosed"] == case.get("failedClosed", False)
    for key in ("threshold", "observed", "scope"):
        if key in case:
            assert receipt[key] == case[key]
    for key, value in case.get("spent", {}).items():
        assert receipt["spent"][key] == value


# An agent with a guard inside another agent with a guard.

@pytest.fixture
def nested(monkeypatch):
    sent = []
    monkeypatch.setattr(uncoil.UncoilClient, "_send_span", lambda self, span: sent.append(span))
    client = lambda: uncoil.UncoilClient(api_key="uncoil_sk_live_eu_test", failure_links=False)
    events = []

    def build(outer_guard, inner_guard, body, calls=5):
        @uncoil.trace_agent(client=client(), name="inner", guard=inner_guard)
        def inner():
            events.append(uncoil.current_guard().stopped_event)
            for i in range(calls):
                with uncoil.span("chat", type="llm", input=i) as step: step.set(cost_usd=0.3).set_output(i)

        return uncoil.trace_agent(client=client(), name="outer", guard=outer_guard, end_user_id="u1")(lambda: body(inner))
    uncoil.reset_guard_spend()
    yield build, sent, events
    uncoil.reset_guard_spend()


def count(sent): return len([s for s in sent if s["toolName"] == "chat"])


def test_a_nested_guard_stops_its_own_agent_and_the_outer_one_goes_on_having_counted_the_spend(nested):
    build, sent, _ = nested

    def body(inner):
        with pytest.raises(GuardStopError): inner()
        assert uncoil.current_guard().stopped is None
        return uncoil.current_guard().kill("look").receipt["spent"]["costUsd"]

    with pytest.raises(GuardStopError) as stop: build(GuardPolicy(max_cost_usd=5), GuardPolicy(max_cost_usd=0.7), body)()
    assert stop.value.primitive == "kill_switch" and stop.value.receipt["spent"]["costUsd"] == pytest.approx(0.6)
    assert count(sent) == 2
    own = next(s for s in sent if s["toolName"] == "guard_stop")
    assert (own["spanType"], own["endUserId"], own["metadata"]["guardReceipt"]["agent"]) == ("tool", "u1", "inner")
    assert "primitive" not in own["metadata"]  # the server reads it as "the whole run was stopped"


def test_the_outer_guard_stops_a_nested_agent(nested):
    build, sent, events = nested
    with pytest.raises(GuardStopError) as stop: build(GuardPolicy(max_cost_usd=0.7), GuardPolicy(max_cost_usd=5), lambda inner: inner())()
    assert (stop.value.reason, stop.value.limit, count(sent)) == ("max_cost_usd", 0.7, 2)
    assert events[0].is_set()


def test_loops_are_looked_for_within_one_agent_not_between_agents_side_by_side(nested):
    @uncoil.trace_agent(name="inner", client=uncoil.UncoilClient(api_key="uncoil_sk_live_eu_test", failure_links=False))
    async def inner(i, reads):
        await asyncio.sleep(i * 0.005)
        for _ in range(reads):
            with uncoil.span("get_schema", type="tool", input={"db": "main"}) as step: step.set_output({"tables": 3})
            await asyncio.sleep(0.001)
        await asyncio.sleep(0.04)
        return i

    @uncoil.trace_agent(name="outer", client=uncoil.UncoilClient(api_key="uncoil_sk_live_eu_test", failure_links=False), guard=GuardPolicy(loop={"max_repeats": 3, "max_tool_repeats": 3}))
    async def outer(agents, reads):
        return await asyncio.gather(*[inner(i, reads) for i in range(agents)])

    assert asyncio.run(outer(6, 2)) == list(range(6))
    with pytest.raises(GuardStopError) as stop: asyncio.run(outer(1, 9))
    assert stop.value.reason == "repeated_action"


def test_a_users_spend_is_added_once_when_both_agents_cap_it(nested):
    build, sent, _ = nested
    policy = GuardPolicy(max_cost_per_user_usd=1)
    build(policy, policy, lambda inner: inner(), calls=3)()
    assert count(sent) == 3
    guard = SpendGuard(policy, user_id="u1")
    step = GuardStep("chat", "llm")
    guard.after_step(step, {"cost_usd": 0.2}, guard.before_step(step))
    with pytest.raises(GuardStopError) as stop: guard.before_step(step)
    assert stop.value.observed == pytest.approx(1.1)


def test_a_step_reported_late_counts_once_in_the_outer_guard_too_and_a_finished_answer_stands_for_both():
    outer = SpendGuard(GuardPolicy(max_cost_usd=1, max_steps=4))
    inner = SpendGuard(GuardPolicy(max_cost_usd=5), outer=outer)
    llm = lambda text: GuardStep("openai", "llm", text)
    inner.record(llm("a"), {"cost_usd": 0.1, "output": "a"})
    inner.add_spend(0.2, 10, 0.3)
    again = llm("a")
    inner.forget(again, inner.before_step(again))  # checked and counted again by its own observer
    inner.record(llm("b"), {"cost_usd": 0.6, "output": "b"})
    inner.record(llm("c"), {"cost_usd": 0.2, "output": "c"})
    with pytest.raises(GuardStopError) as stop: inner.check(llm("d"))
    assert stop.value.receipt["reason"] == "max_cost_usd"
    spent = outer.stopped["spent"]
    assert (spent["steps"], spent["tokens"], round(spent["costUsd"], 6)) == (3, 10, 1.1)
    assert inner.stopped_event.is_set() and not inner.ran_past_stop and not outer.ran_past_stop
    inner.note_outran(None)
    assert inner.ran_past_stop and outer.ran_past_stop
    inner.note_obeyed()
    assert not inner.ran_past_stop and not outer.ran_past_stop


@pytest.mark.parametrize("dry_run", [False, True])
def test_on_stop_can_wait_for_a_step_that_is_still_running(dry_run):
    heard, ended = [], threading.Event()
    guard = SpendGuard(GuardPolicy(max_steps=1, dry_run=dry_run, on_stop=lambda receipt: heard.append(ended.wait(3))))
    step = tool("slow")
    guard.before_step(step)

    def finish():
        guard.after_step(step, {"output": "done"})
        ended.set()

    threading.Timer(0.1, finish).start()
    try:
        guard.before_step(tool("next"))
    except GuardStopError:
        assert not dry_run
    assert heard == [True]


@pytest.mark.skipif(not hasattr(os, "fork"), reason="needs fork")
@pytest.mark.filterwarnings("ignore::DeprecationWarning")
def test_a_forked_child_does_not_wait_for_locks_another_thread_held():
    guard = SpendGuard(GuardPolicy(max_steps=5), run_id="inherited")
    taken, done = threading.Event(), threading.Event()

    def hold():
        with guard_module._lock, guard._lock, uncoil.step_limit._limit.get().lock:
            taken.set()
            done.wait(10)

    token, limit = guard_module._current.set(guard), uncoil.step_limit.open_limit(5)
    holder = threading.Thread(target=contextvars.copy_context().run, args=(hold,))
    holder.start()
    taken.wait()
    child = os.fork()
    if child == 0:
        signal.alarm(3)
        try:
            uncoil.step_limit.count_step()
            guard.before_step(tool(1))
            SpendGuard(run_id="new").close()
            os._exit(0 if uncoil.kill_run("inherited") else 1)
        except BaseException:
            os._exit(2)
    status = os.waitpid(child, 0)[1]
    done.set()
    holder.join()
    guard_module._current.reset(token)
    uncoil.step_limit._limit.reset(limit)
    guard.close()
    assert status == 0
