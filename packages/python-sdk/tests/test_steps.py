import asyncio
import contextvars
import sys
import threading
import pytest
import uncoil
from uncoil import UncoilClient


class Recorder(UncoilClient):
    def __init__(self, **options):
        super().__init__(api_key="uncoil_sk_live_eu_test", **options)
        self.sent = []

    def _send_span(self, span):
        self.sent.append(span)


@pytest.fixture
def client():
    return Recorder()


def by_name(spans):
    return {span.get("toolName") or span.get("modelId"): span for span in spans}


def test_nested_steps_link_to_their_parent_and_root(client):
    @uncoil.trace_agent(client=client, name="answer")
    def answer(question):
        with uncoil.span("plan", type="agent", client=client):
            with uncoil.span("search", type="tool", input=question, client=client) as step:
                step.set_output(["doc"])
            uncoil.llm_call("prompt", "reply", "claude", 0.01, 5, client=client, input_tokens=10, output_tokens=3, name="chat")
        return "done"

    assert answer("why?") == "done"
    spans = by_name(client.sent)
    root = spans["answer"]
    assert root["spanType"] == "run_end" and "parentSpanId" not in root
    assert spans["plan"]["parentSpanId"] == root["spanId"]
    assert spans["search"]["parentSpanId"] == spans["plan"]["spanId"]
    assert spans["chat"]["parentSpanId"] == spans["plan"]["spanId"]
    assert spans["chat"]["inputTokens"] == 10 and spans["chat"]["outputTokens"] == 3
    assert {span["runId"] for span in client.sent} == {root["runId"]}
    assert spans["search"]["output"] == '["doc"]'


def test_model_and_tool_calls_keep_client_defaults():
    client = Recorder(session_id="s1", end_user_id="u1", environment="staging", release="v2", tags=["beta"])

    @uncoil.trace_agent(client=client, name="answer")
    def answer():
        uncoil.llm_call("prompt", "reply", "claude", 0.01, 5, client=client, name="chat")
        uncoil.tool_call("search", "q", "hits", 3, client=client)

    answer()
    spans = by_name(client.sent)
    for step in (spans["chat"], spans["search"]):
        assert step["sessionId"] == "s1"
        assert step["endUserId"] == "u1"
        assert step["environment"] == "staging"
        assert step["release"] == "v2"
        assert step["tags"] == ["beta"]
        assert step["traceName"] == "answer"


def test_failure_marks_step_and_root(client):
    @uncoil.trace_agent(client=client)
    def run():
        with uncoil.span("lookup", type="tool", client=client):
            raise ValueError("boom")

    with pytest.raises(ValueError):
        run()
    spans = by_name(client.sent)
    assert spans["lookup"]["errorType"] == "ValueError"
    assert spans["run"]["spanType"] == "error" and spans["run"]["errorMessage"] == "boom"


def test_concurrent_runs_stay_apart(client):
    @uncoil.trace_agent(client=client)
    def run(tag):
        with uncoil.span(f"step-{tag}", client=client):
            threading.Event().wait(0.02)

    threads = [threading.Thread(target=run, args=(i,)) for i in range(4)]
    for thread in threads: thread.start()
    for thread in threads: thread.join()
    roots = {span["spanId"]: span["runId"] for span in client.sent if span["spanType"] == "run_end"}
    for span in client.sent:
        if span["spanType"] != "run_end":
            assert roots[span["parentSpanId"]] == span["runId"]
    assert len(set(roots.values())) == 4


def test_async_observe_nests(client):
    @uncoil.observe(type="tool", client=client)
    async def fetch(url):
        return {"url": url}

    @uncoil.trace_agent(client=client)
    async def run():
        return await asyncio.gather(fetch("a"), fetch("b"))

    asyncio.run(run())
    root = next(span for span in client.sent if span["spanType"] == "run_end")
    fetches = [span for span in client.sent if span.get("toolName") == "fetch"]
    assert len(fetches) == 2 and all(span["parentSpanId"] == root["spanId"] for span in fetches)


def test_payloads_are_redacted_and_capped(client):
    secret = "sk-ant-" + "a" * 30
    with uncoil.span("call", input={"api_key": "hunter2hunter2", "auth": f"Bearer {'x' * 40}", "k": secret}, client=client) as step:
        step.set_output("y" * 20_000)
    sent = client.sent[-1]
    assert "hunter2" not in sent["input"] and secret not in sent["input"] and "x" * 40 not in sent["input"]
    assert len(sent["output"]) < 10_100 and "truncated" in sent["output"]


def test_run_id_falls_back_to_environment_outside_a_step(monkeypatch):
    monkeypatch.setenv("UNCOIL_CURRENT_RUN_ID", "parent-run")
    assert uncoil.current_run_id() == "parent-run"
    assert uncoil.current_span_id() is None

    monkeypatch.delenv("UNCOIL_CURRENT_RUN_ID")
    assert uncoil.current_run_id() == "unknown"
    assert uncoil.current_span_id() is None


def test_last_run_id_names_the_run_a_traced_call_just_sent(client):
    @uncoil.trace_agent(client=client)
    def answer():
        return "ok"

    @uncoil.trace_agent(client=client)
    async def answer_async():
        return "ok"

    answer()
    assert uncoil.last_run_id() == client.sent[-1]["runId"]
    async def check():
        await answer_async()
        return uncoil.last_run_id()
    assert asyncio.run(check()) == client.sent[-1]["runId"] != client.sent[0]["runId"]


def test_last_run_id_names_the_outer_run_when_an_agent_calls_another(client):
    @uncoil.trace_agent(client=client, name="helper")
    def helper():
        return "ok"

    @uncoil.trace_agent(client=client, name="lead")
    def lead():
        return helper()

    lead()
    outer = next(span for span in client.sent if span["toolName"] == "lead")
    assert uncoil.last_run_id() == outer["runId"]


def _failure_lines(capsys, fail=True, **options):
    client = Recorder()
    client.project_id = "proj_1"
    client.failure_links = options.pop("failure_links", client.failure_links)

    @uncoil.trace_agent(client=client, name="answer")
    def run():
        with uncoil.span("search_docs", type="tool", client=client):
            if fail:
                raise ValueError("404")

    try:
        run()
    except ValueError:
        pass
    return client, [line for line in capsys.readouterr().err.splitlines() if line.startswith("Uncoil:")]


def test_failed_run_prints_one_line_with_a_link(capsys):
    client, lines = _failure_lines(capsys)
    run_id = by_name(client.sent)["answer"]["runId"]
    assert lines == [f'Uncoil: run failed at step "search_docs" -> https://eu.cloud.uncoil.dev/dashboard/proj_1/tracing/{run_id}']


def test_failure_line_is_silent_for_passing_runs_production_and_opt_out(capsys, monkeypatch):
    assert _failure_lines(capsys, fail=False)[1] == []
    assert _failure_lines(capsys, failure_links=False)[1] == []
    monkeypatch.setenv("UNCOIL_ENVIRONMENT", "production")
    assert _failure_lines(capsys)[1] == []
    assert UncoilClient(api_key="uncoil_sk_live_eu_test", environment="production").failure_links is False
    assert UncoilClient(api_key="uncoil_sk_live_eu_test", environment="production", failure_links=True).failure_links is True


def test_passing_run_prints_its_link_only_in_an_interactive_terminal(capsys, monkeypatch):
    def run_lines():
        client, lines = _failure_lines(capsys, fail=False)
        return client, lines

    assert run_lines()[1] == []
    monkeypatch.setattr(sys.stderr, "isatty", lambda: True, raising=False)
    client, lines = run_lines()
    run_id = by_name(client.sent)["answer"]["runId"]
    assert lines == [f"Uncoil: run done -> https://eu.cloud.uncoil.dev/dashboard/proj_1/tracing/{run_id}"]
    assert _failure_lines(capsys, fail=False, failure_links=False)[1] == []
    monkeypatch.setenv("UNCOIL_RUN_LINKS", "off")
    assert run_lines()[1] == []


def test_step_set_sends_time_to_first_token_as_a_span_field(client):
    with uncoil.span("chat", type="llm", client=client) as step:
        step.set(model="claude-test", ttft_ms=284)
    assert step.fields["ttftMs"] == 284
    assert "ttft_ms" not in step.metadata


def test_bad_token_and_cost_values_are_omitted_without_raising(client):
    errors = []
    client.on_error = errors.append
    uncoil.llm_call("p", "r", "claude", 0.01, 5, client=client, input_tokens=float("nan"), output_tokens="12")
    llm = client.sent[-1]
    assert "inputTokens" not in llm and llm["outputTokens"] == 12
    with uncoil.span("step", client=client) as step:
        step.set(output_tokens="n/a", input_tokens="7", cost_usd=float("inf"))
    assert "outputTokens" not in step.fields and "costUsd" not in step.fields
    assert step.fields["inputTokens"] == 7
    assert [e.code for e in errors] == ["bad_number"]


def test_trace_agent_identity_applies_to_every_step_with_a_shared_client(client):
    @uncoil.trace_agent(client=client, name="answer", session_id="s9", end_user_id="u9", tags=["t"])
    def answer():
        with uncoil.span("search", type="tool", client=client):
            pass
        uncoil.tool_call("lookup", "q", "a", 1, client=client)

    answer()
    assert {span["toolName"] for span in client.sent} == {"answer", "search", "lookup"}
    for recorded in client.sent:
        assert recorded["sessionId"] == "s9" and recorded["endUserId"] == "u9" and recorded["tags"] == ["t"]

    uncoil.tool_call("after", "q", "a", 1, client=client)
    assert "sessionId" not in client.sent[-1]


def test_public_entry_points_are_fully_annotated():
    import inspect
    names = ["span", "llm_call", "tool_call", "langgraph_callback", "init", "uninit", "wrap_openai", "wrap_anthropic"]
    for name in names:
        func = getattr(uncoil, name)
        signature = inspect.signature(func)
        assert signature.return_annotation is not inspect.Signature.empty, f"{name} has no return annotation"
        for param in signature.parameters.values():
            assert param.annotation is not inspect.Parameter.empty, f"{name}({param.name}) has no annotation"


@pytest.mark.parametrize("exit_signal", [KeyboardInterrupt, GeneratorExit])
def test_interrupted_root_step_is_not_recorded_as_a_failed_run(client, capsys, exit_signal):
    with pytest.raises(exit_signal):
        with uncoil.span("agent-run", client=client, root=True):
            raise exit_signal()
    sent = client.sent[0]
    assert sent["spanType"] == "run_end"
    assert "errorType" not in sent and sent["output"] == ""
    assert "run failed" not in capsys.readouterr().err


def test_async_generator_agent_keeps_its_trace_open_while_streaming(client):
    @uncoil.trace_agent(client=client, name="stream")
    async def stream():
        for i in range(2):
            with uncoil.span("chunk", client=client):
                yield i

    async def consume():
        return [item async for item in stream()]

    assert asyncio.run(consume()) == [0, 1]
    spans = [span for span in client.sent if span.get("toolName") == "stream"]
    assert len(spans) == 1 and spans[0]["spanType"] == "run_end"
    chunks = [span for span in client.sent if span.get("toolName") == "chunk"]
    assert len(chunks) == 2
    assert {c["parentSpanId"] for c in chunks} == {spans[0]["spanId"]}
    assert {c["runId"] for c in chunks} == {spans[0]["runId"]}


def test_max_steps_records_loop_aborted_and_fails_the_run(client):
    ran = []

    @uncoil.trace_agent(client=client, name="looper", max_steps=3)
    def looper():
        for i in range(10):
            with uncoil.span("tick", type="tool", client=client):
                ran.append(i)

    with pytest.raises(uncoil.StepLimitError) as caught:
        looper()

    assert len(ran) == 3 and caught.value.max_steps == 3
    spans = by_name(client.sent)
    aborted, root = spans["loop_aborted"], spans["looper"]
    assert aborted["spanType"] == "error" and aborted["parentSpanId"] == root["spanId"]
    assert aborted["metadata"] == {"reason": "loop_aborted", "maxSteps": 3, "attemptedStep": "tick"}
    assert root["spanType"] == "error" and root["errorType"] == "StepLimitError"


def test_runs_under_the_limit_or_without_one_are_untouched(client):
    @uncoil.trace_agent(client=client, name="few", max_steps=2)
    def few():
        for _ in range(2):
            with uncoil.span("a", client=client):
                pass

    @uncoil.trace_agent(client=client, name="many")
    def many():
        for _ in range(20):
            with uncoil.span("b", client=client):
                pass

    few()
    many()
    assert "loop_aborted" not in by_name(client.sent)


# A traced agent called inside another one.

def closing(spans):
    return [s for s in spans if s["spanType"] in ("run_end", "error")]


def named(spans, name):
    return [s for s in spans if s.get("toolName") == name]


@pytest.fixture
def sent(monkeypatch):
    """Everything any client sends, since each agent can have its own."""
    spans = []
    monkeypatch.setattr(UncoilClient, "_send_span", lambda self, span: spans.append(span))
    return spans


def new_client(key="uncoil_sk_live_eu_test", **options):
    return UncoilClient(api_key=key, failure_links=False, **options)


def make_child(name="child", client=None, **options):
    @uncoil.trace_agent(client=client or new_client(), name=name, **options)
    def child(label):
        uncoil.llm_call("q", "a", label, 0.02, 5)
        return label
    return child


def test_a_nested_agent_is_a_step_of_the_outer_run_with_its_name_session_and_user(sent):
    child = make_child(end_user_id="u1")

    @uncoil.trace_agent(client=new_client(), name="middle", tags=["mid"])
    async def middle(label):
        await asyncio.sleep(0)
        return child(label)

    @uncoil.trace_agent(client=new_client(session_id="s1"), name="outer", end_user_id="u1", environment="prod")
    async def outer():
        return await asyncio.gather(middle("a"), middle("b"))

    assert asyncio.run(outer()) == ["a", "b"]
    root, = named(sent, "outer")
    assert len(sent) == 7 and closing(sent) == [root] and "parentSpanId" not in root
    for s in sent:
        assert (s["runId"], s["traceName"], s["sessionId"], s["endUserId"], s["environment"]) == (root["runId"], "outer", "s1", "u1", "prod")
    for label in "ab":
        inner = next(s for s in named(sent, "child") if s["output"] == label)
        above = next(s for s in named(sent, "middle") if s["output"] == label)
        assert next(s for s in sent if s.get("modelId") == label)["parentSpanId"] == inner["spanId"]
        assert (inner["spanType"], inner["parentSpanId"], inner["costUsd"]) == ("agent", above["spanId"], 0)
        assert (above["spanType"], above["parentSpanId"], above["tags"]) == ("agent", root["spanId"], ["mid"])
    assert sum(s["costUsd"] for s in sent) == pytest.approx(0.04)
    assert uncoil.current_run_id() == "unknown"


def test_a_nested_agent_stays_a_run_of_its_own_when_asked_with_another_key_or_after_the_outer_ended(sent):
    contexts = []

    @uncoil.trace_agent(client=new_client(session_id="s1"), name="outer")
    def outer():
        make_child(separate_run=True)("batch")
        make_child(client=new_client("uncoil_sk_live_eu_other"))("other key")
        contexts.append(contextvars.copy_context())
        thread = threading.Thread(target=make_child(), args=("plain thread",))
        thread.start(); thread.join()

    outer()
    contexts[0].run(make_child(), "later")
    assert len({s["runId"] for s in sent}) == 5
    assert len(named(sent, "child")) == 4
    for root in named(sent, "child"):
        assert root["spanType"] == "run_end" and "parentSpanId" not in root and "sessionId" not in root


def test_a_nested_agent_that_names_another_session_or_user_is_a_run_of_its_own(sent):
    def jobs():
        for user in ("u1", "u2"): make_child(end_user_id=user, session_id="s1")(user)

    uncoil.trace_agent(client=new_client(), name="outer")(jobs)()
    assert [(s["spanType"], s["endUserId"]) for s in named(sent, "child")] == [("run_end", "u1"), ("run_end", "u2")]
    assert len({s["runId"] for s in sent}) == 3
    sent.clear()
    uncoil.trace_agent(client=new_client(), name="outer", end_user_id="u1", session_id="s1")(jobs)()
    assert [(s["spanType"], s["endUserId"]) for s in named(sent, "child")] == [("agent", "u1"), ("run_end", "u2")]
    assert len({s["runId"] for s in sent}) == 2


def test_a_shared_clients_default_session_does_not_split_the_run(sent):
    shared = new_client(session_id="default")
    uncoil.trace_agent(client=shared, name="outer", session_id="s2")(lambda: make_child(client=shared)("a"))()
    assert {(s["runId"], s["sessionId"]) for s in sent} == {(sent[0]["runId"], "s2")}


@pytest.mark.parametrize("limits", [{"max_steps": 2}, {"guard": uncoil.GuardPolicy(max_cost_usd=0.01)}, {"guard": uncoil.GuardPolicy(max_duration_ms=30)}], ids=["steps", "cost", "time"])
def test_the_limits_of_an_outer_agent_that_has_ended_let_go(sent, limits):
    def work(i):
        with uncoil.span("work", type="llm", input=i) as step: step.set(cost_usd=0.01)

    @uncoil.trace_agent(client=new_client(), name="job")
    async def job(ended):
        work(0)
        await ended.wait()
        for i in range(1, 4): work(i)
        return "done"

    async def main():
        ended, running = asyncio.Event(), []

        @uncoil.trace_agent(client=new_client(), name="outer", **limits)
        async def outer():
            running.append(asyncio.ensure_future(job(ended)))
            await asyncio.sleep(0.005)

        await outer()
        await asyncio.sleep(0.04)
        ended.set()
        return await running[0]

    assert asyncio.run(main()) == "done"
    assert len(named(sent, "work")) == 4
    assert closing(sent) == named(sent, "outer") and named(sent, "outer")[0]["spanType"] == "run_end"


def test_a_nested_agent_that_fails_or_reaches_its_own_limit_does_not_end_the_run(sent):
    @uncoil.trace_agent(client=new_client(), name="limited", max_steps=1)
    def limited():
        with uncoil.span("a"): pass
        with uncoil.span("b"): pass

    @uncoil.trace_agent(client=new_client(), name="broken")
    def broken():
        raise TypeError("no answer")

    @uncoil.trace_agent(client=new_client(), name="outer", max_steps=5)
    def outer():
        with pytest.raises(uncoil.StepLimitError): limited()
        with pytest.raises(TypeError): broken()
        with uncoil.span("c"): pass

    outer()
    assert closing(sent) == named(sent, "outer") and named(sent, "outer")[0]["spanType"] == "run_end"
    assert (named(sent, "limited")[0]["spanType"], named(sent, "limited")[0]["errorType"]) == ("agent", "StepLimitError")
    assert (named(sent, "loop_aborted")[0]["spanType"], named(sent, "loop_aborted")[0]["metadata"]["maxSteps"]) == ("tool", 1)
    assert (named(sent, "broken")[0]["spanType"], named(sent, "broken")[0]["errorMessage"]) == ("agent", "no answer")


def test_nested_steps_count_toward_the_outer_step_limit_which_ends_the_run(sent):
    @uncoil.trace_agent(client=new_client(), name="inner", max_steps=8)
    def inner():
        for _ in range(9):
            with uncoil.span("tick"): pass

    @uncoil.trace_agent(client=new_client(), name="outer", max_steps=3)
    def outer(): inner()

    with pytest.raises(uncoil.StepLimitError) as stop: outer()
    assert stop.value.max_steps == 3 and len(named(sent, "tick")) == 2
    assert [s["toolName"] for s in closing(sent)] == ["loop_aborted", "outer"]


def test_a_nested_agent_keeps_its_privacy_setting_and_the_outer_one_decides_about_sampling(sent):
    child = make_child(client=new_client(capture_content=False, sample_rate=0))
    for rate in (0, 1):
        uncoil.trace_agent(client=new_client(sample_rate=rate), name="outer")(lambda: child("private"))()
        assert len(sent) == 3 * rate
    assert not named(sent, "child")[0].get("output") and named(sent, "outer")[0]["output"] == "private"


def test_a_nested_agent_streams_inside_the_outer_run(sent):
    @uncoil.trace_agent(client=new_client(), name="stream")
    def stream():
        for name in ("one", "two"):
            with uncoil.span(name): pass
            yield name

    @uncoil.trace_agent(client=new_client(), name="outer")
    def outer():
        for _ in stream():
            with uncoil.span("read"): pass

    outer()
    root, step = named(sent, "outer")[0], named(sent, "stream")[0]
    assert {s["runId"] for s in sent} == {root["runId"]}
    assert (step["spanType"], step["parentSpanId"], step["output"]) == ("agent", root["spanId"], '["one", "two"]')
    assert [s["parentSpanId"] for s in named(sent, "one") + named(sent, "two")] == [step["spanId"]] * 2
    assert [s["parentSpanId"] for s in named(sent, "read")] == [root["spanId"]] * 2


def test_a_worker_that_calls_the_same_agent_is_not_taken_for_a_loop(sent):
    calls = []

    @uncoil.trace_agent(client=new_client(), name="job")
    def job():
        calls.append(1)
        with uncoil.span("chat", type="llm", input=len(calls)) as step: step.set_output(f"answer {len(calls)}")

    @uncoil.trace_agent(client=new_client(), name="worker", guard=uncoil.GuardPolicy(max_cost_usd=5))
    def worker():
        for _ in range(8): job()
        return uncoil.current_guard()

    guard = worker()
    assert len(calls) == 8
    assert guard.kill("look").receipt["spent"]["steps"] == 16


def test_spread_out_failures_of_different_jobs_are_not_taken_for_a_loop(sent):
    letters, done = list("abcdefghijklmnopqrst"), []

    @uncoil.trace_agent(client=new_client(), name="job")
    def job(letter):
        with uncoil.span("chat", type="llm", input=letter) as step: step.set_output(f"answer {letter}")
        done.append(letter)
        if letter in "ciq": raise RuntimeError("429 rate limited")
        return letter

    @uncoil.trace_agent(client=new_client(), name="batch", guard=uncoil.GuardPolicy(max_cost_usd=5))
    def batch():
        for letter in letters:
            try: job(letter)
            except RuntimeError: pass

    batch()
    assert done == letters
