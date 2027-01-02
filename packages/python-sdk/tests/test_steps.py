import asyncio
import os
import random
import contextvars
import dataclasses
import functools
import json
import re
import sys
import threading
import time
from concurrent.futures import ThreadPoolExecutor
import pytest
import uncoil
from uncoil import UncoilClient
from uncoil.cut import add_text, clean_and_cut, cut_text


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


def test_fields_of_a_metadata_dict_go_straight_into_metadata(client):
    with uncoil.span("lookup", metadata={"team": "search"}, client=client) as step:
        step.set(metadata={"index": "docs", "hits": 3}, hits=4)
        step.set(metadata=None).set(metadata={"page": 2})
    with uncoil.span("plain", client=client) as step:
        step.set(metadata="a note")
    steps = by_name(client.sent)
    assert steps["lookup"]["metadata"].items() >= {"team": "search", "index": "docs", "hits": 4, "page": 2}.items()
    assert "metadata" not in steps["lookup"]["metadata"]
    assert steps["plain"]["metadata"]["metadata"] == "a note"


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


SYSTEM = {"role": "system", "content": "RULES " + "r " * 15_000}


def messages_of(value):
    result = uncoil._payload(value)
    assert len(result) <= uncoil.MAX_PAYLOAD_CHARS
    return json.loads(result)


def test_a_long_text_keeps_its_start_and_its_end():
    text = "first words\n" + "a" * 20_000 + "\nlast words"
    result = uncoil._payload(text)
    head, dropped, tail = re.fullmatch(r"(first words\na+)… \[truncated (\d+) chars\] …(a+\nlast words)", result).groups()
    assert len(head) + int(dropped) + len(tail) == len(text) and len(result) <= uncoil.MAX_PAYLOAD_CHARS
    assert uncoil._payload(result) == result


@pytest.mark.parametrize("question", ["Why was order 7 refused?", "Hvorfor ble ordre 7 avslått? 😀"])
def test_the_newest_message_stays_whole_behind_long_instructions(question):
    messages = messages_of([SYSTEM, {"role": "user", "content": question}])
    assert messages[0]["role"] == "system" and re.match(r"RULES .*… \[truncated \d+ chars\] …", messages[0]["content"])
    assert messages[1:] == [{"role": "user", "content": question}]


def test_a_long_chat_keeps_the_newest_question_and_the_last_messages():
    work = [{"role": "tool" if i % 2 else "assistant", "content": f"step {i} " + "d " * 400} for i in range(60)]
    messages = messages_of([SYSTEM, {"role": "user", "content": "older"}, {"role": "assistant", "content": "ok"}, {"role": "user", "content": "THE QUESTION"}, *work])
    assert [m["content"] for m in messages if m["role"] == "user"][-1] == "THE QUESTION" and messages[-1] == work[-1]
    assert re.fullmatch(r"… \[truncated \d+ chars\] … \d+ messages left out", next(m["content"] for m in messages if m["role"] == "truncated"))


def test_a_long_result_keeps_its_first_and_last_rows_and_the_short_fields():
    result = messages_of({"ok": False, "error": "no stock", "rows": [{"id": i} for i in range(5_000)], "page": "p " * 20_000})
    assert (result["ok"], result["error"], result["rows"][1], result["rows"][-1]) == (False, "no stock", {"id": 1}, {"id": 4_999})


@pytest.mark.parametrize("before,after", [("\n", "\n"), ("\\n", "\\n"), (', "a": "', '", "b": "')])
def test_no_part_keeps_half_a_value_or_a_value_without_its_name(before, after):
    line = "deploy_note = abcdefghijklmnopqrstuvwxyz0123456789"
    for shift in range(len(line)):
        tail = uncoil._payload("x" * 20_000 + before + line + after + "y" * (5_930 + shift)).split("chars] …")[1]
        assert line in tail or not re.search(r"[a-z0-9]{4}", tail.rstrip("y"))
        head = uncoil._payload("x" * (3_930 + shift) + before + line + after + "y" * 20_000).split("… [")[0]
        assert line in head or not re.search(r"[a-z0-9]{4}", head.lstrip("x").rstrip("y"))


def test_a_private_key_is_masked_whole_so_a_cut_cannot_leave_its_last_lines():
    body = "\n".join(f"Line{i}" + "k" * 58 for i in range(25))
    text = "x" * 20_000 + f"\n{'-----BEGIN '}PRIVATE KEY-----\n{body}\n-----END PRIVATE KEY-----\n" + "y" * 5_000
    assert "kkkk" not in uncoil._payload(text) and "kkkk" not in uncoil._payload([{"role": "user", "content": text}])


def test_a_cut_text_can_always_be_sent():
    text = uncoil._payload('{"a": "\u00e9", "b": "\\ud83d' + "x" * 20_000 + '"}')
    assert len(text.encode("utf-8")) < 10_100 and json.loads(text)["a"] == "\u00e9"


def test_very_deep_json_is_cut_quickly():
    start = time.perf_counter()
    text = uncoil._payload("[" * 900 + json.dumps("x " * 100_000) + "]" * 900)
    assert len(text) <= 10_000 and "chars] …" in text
    assert time.perf_counter() - start < 1.5


def test_a_very_long_stream_ends_before_the_word_it_stopped_in():
    key = "-".join(["sk", "proj", "QzXwAbCdEfGhIjKlMnOpQrSt"])
    for before in ("word " * 39_998, "word\n" * 39_998, "x" * 199_980 + '"'):
        text = ""
        for part in (before, key[:12], key[12:], " and more text"):
            text = add_text(text, part)
        assert text.endswith("… [truncated after 200000 chars]") and len(text) < 200_100
        assert not re.search("sk-proj|QzXw|and more", uncoil._payload(text))


def test_the_redact_option_runs_before_the_cut():
    client, hidden = Recorder(redact={"pii": False, "patterns": ["CUSTOMER-abcdefghijklmnop"]}), "CUSTOMER-abcdefghijklmnop "
    for shift in range(len(hidden)):
        text = "x" * shift + hidden * 1_000
        client.ingest(spanType="tool", runId="r", input=text, output=[{"role": "user", "content": text}], errorMessage=text)
    assert len(client.sent) == len(hidden)
    assert not any(re.search("CUST|mnop", span["input"] + span["output"] + span["errorMessage"]) for span in client.sent)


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
    llm = client.sent[0]
    assert "inputTokens" not in llm and llm["outputTokens"] == 12
    with uncoil.span("step", client=client) as step:
        step.set(output_tokens="n/a", input_tokens="7", cost_usd=float("inf"))
    assert "outputTokens" not in step.fields and "costUsd" not in step.fields
    assert step.fields["inputTokens"] == 7
    assert [e.code for e in errors] == ["bad_number"]


@pytest.mark.parametrize("bad", [float("nan"), float("inf"), None])
def test_a_step_whose_cost_is_not_a_number_is_sent_with_its_cost_unknown(client, bad):
    calls = []
    policy = uncoil.RuntimePolicy(enforcement_mode="enforce")
    client.orchestrate(policy=policy, call=lambda model, token: calls.append(model) or "ok", model="m", calculate_cost=lambda result, model: bad)
    uncoil.llm_call("p", "r", "m", bad, 5, client=client)
    with uncoil.span("step", client=client) as step:
        step.set(cost_usd=float("nan"))
    orchestrated, ended, called, _, stepped = client.sent
    assert ended["spanType"] == "run_end" and not ended.get("errorMessage")  # the call is its own run and completed
    assert calls == ["m"]  # a bad cost never makes the model call run again
    for sent in (orchestrated, called, stepped):
        assert not sent.get("costUsd") and sent["metadata"]["costUnknown"] is True
    with uncoil.span("corrected", client=client) as step:
        step.set(cost_usd=float("nan"))
        step.set(cost_usd=0.2)
    assert client.sent[-2]["costUsd"] == 0.2 and "costUnknown" not in client.sent[-2]["metadata"]


def test_a_cost_function_that_raises_returns_the_answer_and_calls_the_model_once(client):
    errors = []
    client.on_error = errors.append
    calls = []
    policy = uncoil.RuntimePolicy(enforcement_mode="enforce", fallback_chain=["backup"])
    result = client.orchestrate(policy=policy, call=lambda model, token: calls.append(model) or "ok", model="unpriced", calculate_cost=lambda result, model: {}[model])
    assert result == "ok" and calls == ["unpriced"]
    assert [s["spanType"] for s in client.sent] == ["llm_call", "run_end"] and not client.sent[1].get("errorMessage")
    assert client.sent[0]["metadata"]["costUnknown"] is True and "costUsd" not in client.sent[0]
    assert [e.code for e in errors] == ["bad_number"] and "KeyError" in str(errors[0])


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


def _pool_agent(client, pool, name, queries, **options):
    """An agent that opens a step and hands its tool to the pool, once per query."""
    @uncoil.observe(type="tool", client=client)
    def search(query):
        uncoil.llm_call(query, "reply", "claude", 0.01, 5, client=client, name="chat")
        return query.upper()

    @uncoil.trace_agent(client=client, name=name, session_id=f"session-{name}", end_user_id=f"user-{name}", **options)
    def agent():
        with uncoil.span("plan", client=client):
            return list(pool.map(uncoil.in_current_run(search), queries))
    return agent


def test_pool_threads_stay_in_the_run_that_started_them(client):
    with ThreadPoolExecutor(3) as pool:
        assert _pool_agent(client, pool, "agent", ["a", "b", "c"])() == ["A", "B", "C"]
    root = client.sent[-1]
    plan = by_name(client.sent)["plan"]
    tools = [s for s in client.sent if s["toolName"] == "search"]
    chats = [s for s in client.sent if s["toolName"] == "chat"]
    assert len(client.sent) == 8 and {s["runId"] for s in client.sent} == {root["runId"]}
    assert {(s["sessionId"], s["endUserId"], s["traceName"]) for s in client.sent} == {("session-agent", "user-agent", "agent")}
    assert {s["parentSpanId"] for s in tools} == {plan["spanId"]}
    assert {s["parentSpanId"] for s in chats} == {s["spanId"] for s in tools}


def test_runs_that_share_a_pool_never_mix(client):
    names = [f"agent-{i}" for i in range(8)]
    with ThreadPoolExecutor(3) as pool:
        # The threads are started by the first run, and still hold nothing of it afterwards.
        _pool_agent(client, pool, "first", ["first"] * 3)()
        runs = [threading.Thread(target=_pool_agent(client, pool, name, [name] * 20)) for name in names]
        for run in runs: run.start()
        for run in runs: run.join()
        assert {pool.submit(lambda: (uncoil.current_run_id(), uncoil.current_span_id(), uncoil.last_run_id())).result() for _ in range(9)} == {("unknown", None, None)}
    run_of = {s["toolName"]: s["runId"] for s in client.sent if s["spanType"] == "run_end"}
    chats = [s for s in client.sent if s["toolName"] == "chat"]
    assert len(set(run_of.values())) == 9 and len(chats) == 163
    assert all((s["runId"], s["sessionId"], s["endUserId"]) == (run_of[s["input"]], f"session-{s['input']}", f"user-{s['input']}") for s in chats)


def test_failing_tool_in_a_pool_fails_the_run_and_frees_the_thread(client):
    @uncoil.observe(type="tool", client=client)
    def broken():
        raise ValueError("no stock")

    @uncoil.trace_agent(client=client, name="agent")
    def agent(pool):
        return pool.submit(uncoil.in_current_run(broken)).result()

    with ThreadPoolExecutor(1) as pool:
        with pytest.raises(ValueError, match="no stock"):
            agent(pool)
        assert pool.submit(uncoil.current_run_id).result() == "unknown"
    tool, root = client.sent
    assert tool["runId"] == root["runId"] and tool["parentSpanId"] == root["spanId"]
    assert root["spanType"] == "error" and root["errorMessage"] == "no stock"


def test_max_steps_counts_steps_in_pool_threads(client):
    with ThreadPoolExecutor(4) as pool:
        with pytest.raises(uncoil.StepLimitError):
            _pool_agent(client, pool, "agent", ["q"] * 10, max_steps=4)()
    # One step is "plan", so three searches fit.
    assert len([s for s in client.sent if s["toolName"] == "search"]) == 3


def test_coroutine_on_another_loop_stays_in_its_run(client):
    @uncoil.observe(type="tool", client=client)
    async def fetch(value):
        await asyncio.sleep(0)
        return value

    @uncoil.trace_agent(client=client, name="agent")
    def agent(loop):
        return asyncio.run_coroutine_threadsafe(uncoil.in_current_run(fetch)(7), loop).result(5)

    loop = asyncio.new_event_loop()
    thread = threading.Thread(target=loop.run_forever)
    thread.start()
    try:
        assert agent(loop) == 7
    finally:
        loop.call_soon_threadsafe(loop.stop)
        thread.join()
        loop.close()
    tool, root = client.sent
    assert tool["runId"] == root["runId"] and tool["parentSpanId"] == root["spanId"]


def test_in_current_run_leaves_a_function_alone_outside_a_run(client):
    def plain(): return uncoil.current_run_id()
    assert uncoil.in_current_run(plain) is plain

    # Wrapped at import time, it still belongs to whichever run calls it.
    @uncoil.in_current_run
    @uncoil.observe(type="tool", client=client)
    def search(): pass

    uncoil.trace_agent(client=client, name="agent")(search)()
    assert len({s["runId"] for s in client.sent}) == 1


def test_a_finished_call_recorded_outside_a_run_is_its_own_closed_run(client):
    uncoil.llm_call("q", "a", "claude", 0.01, 5, client=client, input_tokens=10)
    uncoil.tool_call("search", "q", "hits", 3, client=client)
    llm, llm_root, tool, tool_root = client.sent
    assert llm["runId"] == llm_root["runId"] != tool["runId"] == tool_root["runId"]
    assert llm["parentSpanId"] == llm_root["spanId"] and "parentSpanId" not in llm_root
    assert (llm["spanType"], llm_root["spanType"], tool_root["spanType"]) == ("llm_call", "run_end", "run_end")
    assert (llm["costUsd"], llm_root["costUsd"], llm_root["inputTokens"], llm_root["toolName"]) == (0.01, 0, 0, "claude")


def test_steps_sent_by_hand_outside_a_run_never_share_one(client):
    client.ingest(spanType="llm_call", modelId="m", promptVersionId="p1", spanId="s1", costUsd=0.5)
    client.ingest(spanType="run_end", toolName="job")
    client.ingest(spanType="llm_call", spanId="s2", isStreamChunk=True, streamSequence=0)
    client.ingest(spanType="llm_call", spanId="s2", isStreamChunk=True, streamSequence=1, streamFinal=True)
    llm, llm_root, job, *pieces = client.sent
    assert (llm["spanId"], llm["parentSpanId"], llm["promptVersionId"]) == ("s1", llm_root["spanId"], "p1")
    assert llm_root["costUsd"] == 0 and "promptVersionId" not in llm_root
    assert [(p["runId"], p["spanType"]) for p in pieces] == [("s2", "llm_call"), ("s2", "llm_call"), ("s2", "run_end")]
    assert pieces[0]["parentSpanId"] == pieces[1]["parentSpanId"] == pieces[2]["spanId"] and "isStreamChunk" not in pieces[2]
    assert len({llm["runId"], llm_root["runId"], job["runId"], "s2", "unknown"}) == 4


def test_a_span_outside_a_run_ends_its_own_run(client):
    @uncoil.observe(type="tool", client=client)
    def search(query): return "hits"

    with uncoil.span("converse", type="llm", input="q", client=client, model="gpt-4o-mini", input_tokens=5, output_tokens=2, metadata={"cacheReadInputTokens": 4}) as step:
        search("docs")
        step.set_output("hi")
    tool, llm, root = client.sent
    assert len({span["runId"] for span in client.sent}) == 1
    assert (tool["parentSpanId"], llm["parentSpanId"]) == (llm["spanId"], root["spanId"]) and "parentSpanId" not in root
    assert (llm["spanType"], root["spanType"], root["toolName"], root["input"], root["output"]) == ("llm", "run_end", "converse", "q", "hi")
    assert (root["inputTokens"], root["outputTokens"], root["costUsd"], root["metadata"]) == (0, 0, 0, {"implicitRoot": True})
    assert {span["traceName"] for span in client.sent} == {"converse"}

    client.sent.clear()
    search("docs")
    assert [span["spanType"] for span in client.sent] == ["tool", "run_end"]


def test_a_failed_span_outside_a_run_fails_its_run(client):
    with pytest.raises(ValueError):
        with uncoil.span("lookup", type="tool", client=client):
            raise ValueError("boom")
    step, root = client.sent
    assert (step["spanType"], step["errorMessage"]) == ("tool", "boom")
    assert (root["spanType"], root["errorType"], root["errorMessage"]) == ("error", "ValueError", "boom")


def test_an_agent_step_outside_a_run_is_the_run_itself(client):
    with uncoil.span("job", type="agent", client=client):
        with uncoil.span("inner", client=client): pass
    inner, job = client.sent
    assert (job["spanType"], job["metadata"]["stepType"]) == ("run_end", "agent") and "parentSpanId" not in job
    assert inner["parentSpanId"] == job["spanId"] and inner["runId"] == job["runId"]


def test_an_error_without_a_message_is_recorded_by_its_name(client):
    @uncoil.trace_agent(client=client)
    def run():
        with uncoil.span("lookup", type="tool", client=client):
            raise TimeoutError()

    with pytest.raises(TimeoutError):
        run()
    assert [(span["errorMessage"], span["output"]) for span in client.sent] == [("TimeoutError", "TimeoutError")] * 2


def test_a_call_with_a_run_id_from_the_environment_joins_that_run(client, monkeypatch):
    monkeypatch.setenv("UNCOIL_CURRENT_RUN_ID", "run-1")
    uncoil.tool_call("search", "q", "hits", 3, client=client)
    assert [span["runId"] for span in client.sent] == ["run-1"]


def test_a_failed_step_carries_the_frame_that_raised_first_and_no_source_or_values(client):
    client.capture_all_text = True
    def parse(reply):
        return int(reply)

    @uncoil.trace_agent(client=client, name="refund")
    def refund(reply):
        with uncoil.span("issue_refund", type="tool", client=client):
            try:
                parse(reply)
            except ValueError as error:
                raise RuntimeError("refund refused") from error

    with pytest.raises(RuntimeError):
        refund("not a number")
    step = by_name(client.sent)["issue_refund"]
    lines = step["stackTrace"].splitlines()
    assert lines[:2] == ["RuntimeError", "Most recent call first:"]
    assert __file__ in lines[2] and lines[2].endswith("in refund")
    cause = lines.index("Caused by ValueError")
    assert lines[cause + 2].endswith("in parse")
    # Neither the source line nor the text of the cause, which holds the reply.
    assert "return int(reply)" not in step["stackTrace"] and "not a number" not in step["stackTrace"]
    assert "uncoil/__init__.py" not in by_name(client.sent)["refund"]["stackTrace"].replace("\\", "/")


def test_a_stack_trace_goes_through_redact_is_capped_and_left_out_with_capture_off():
    def fail(client):
        with pytest.raises(RuntimeError):
            with uncoil.span("call", type="tool", client=client):
                raise RuntimeError("no")
        return client.sent[-1]

    sent = fail(Recorder(capture_all_text=True, redact={"fn": lambda text: text.replace("test_steps.py", "[file]") * 40}))
    assert "[file]" in sent["stackTrace"] and "test_steps.py" not in sent["stackTrace"]
    assert len(sent["stackTrace"]) == 4000
    assert "stackTrace" not in fail(Recorder(capture_all_text=True, capture_content=False))


def test_only_the_raising_frame_of_an_installed_package_is_kept(client):
    client.capture_all_text = True
    package = {}
    source = "def request(send):\n    return retry(send)\ndef retry(send, left=40):\n    if left:\n        return retry(send, left - 1)\n    raise ConnectionError('no route')\n"
    exec(compile(source, os.path.join(os.sep, "venv", "site-packages", "http_lib", "client.py"), "exec"), package)
    with pytest.raises(ConnectionError):
        with uncoil.span("call", type="tool", client=client):
            package["request"](None)
    lines = client.sent[-1]["stackTrace"].splitlines()
    assert len(lines) == 4 and lines[2].endswith("in retry") and __file__ in lines[3]


def test_a_traced_tool_carries_the_stack_trace_and_a_good_step_none(client):
    client.capture_all_text = True
    def lookup(order):
        raise KeyError(order)

    traced = uncoil.trace_tools({"lookup": lookup}, client=client)
    with pytest.raises(KeyError):
        traced["lookup"]("o1")
    assert "in lookup" in client.sent[0]["stackTrace"]
    client.ingest(spanType="tool_call", toolName="plain", runId="r", input="", output="")
    assert "stackTrace" not in client.sent[-1]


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


@pytest.mark.parametrize("limits", [{"max_steps": 2}, {"guard": uncoil.GuardPolicy(max_steps=2)}], ids=["steps", "guard"])
def test_unfinished_work_of_an_agent_stays_under_its_limits_after_it_has_ended(sent, limits):
    done = []

    async def work():
        for i in range(4):
            await asyncio.sleep(0.005)
            with uncoil.span("work", input=i): done.append(i)

    async def main():
        left = []

        @uncoil.trace_agent(client=new_client(), name="outer", **limits)
        async def outer(): left.append(asyncio.ensure_future(work()))

        await outer()
        with pytest.raises((uncoil.StepLimitError, uncoil.GuardStopError)): await left[0]

    asyncio.run(main())
    assert done == [0, 1]


def test_what_an_inner_agent_does_after_the_outer_one_ended_does_not_use_up_the_outer_guard(sent):
    done = []

    @uncoil.trace_agent(client=new_client(), name="inner")
    async def inner():
        await asyncio.sleep(0.005)
        for i in range(5):
            with uncoil.span("work", type="llm", input=i) as step: step.set(cost_usd=1)

    async def left_over(job):
        await job
        with uncoil.span("last"): done.append("last")

    async def main():
        left = []

        @uncoil.trace_agent(client=new_client(), name="outer", guard=uncoil.GuardPolicy(max_steps=3, max_cost_usd=2))
        async def outer(): left.append(asyncio.ensure_future(left_over(asyncio.ensure_future(inner()))))

        await outer()
        await left[0]

    asyncio.run(main())
    assert done == ["last"] and len(named(sent, "work")) == 5


def test_a_call_to_an_inner_agent_that_its_guard_stops_at_the_end_reaches_the_outer_guard_once(sent):
    @uncoil.trace_agent(client=new_client(), name="inner", guard=uncoil.GuardPolicy(max_steps=1))
    def inner():
        uncoil.current_guard().kill("enough")
        return "ignored the stop"

    @uncoil.trace_agent(client=new_client(), name="outer", guard=uncoil.GuardPolicy(max_steps=9))
    def outer():
        with pytest.raises(uncoil.GuardStopError): inner()
        return [entry["name"] for entry in uncoil.current_guard()._trail]

    assert outer() == ["inner"]


def test_an_agent_without_tags_gets_those_of_the_run_and_not_of_the_agent_that_called_it(sent):
    @uncoil.trace_agent(client=new_client(), name="last")
    def last(): return 1

    @uncoil.trace_agent(client=new_client(), name="middle", tags=["middle"])
    def middle(): return last()

    uncoil.trace_agent(client=new_client(), name="outer", tags=["run"])(lambda: middle())()
    assert [named(sent, name)[0]["tags"] for name in ("outer", "middle", "last")] == [["run"], ["middle"], ["run"]]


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
    assert (step["spanType"], step["parentSpanId"], step["output"]) == ("agent", root["spanId"], "[stream, 2 parts]")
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


@pytest.mark.parametrize("is_async", [False, True])
def test_failed_when_records_a_returned_failure_as_a_failed_run(client, is_async):
    options = {"client": client, "name": "refund", "failed_when": lambda r: r["status"] == "failed" and r["error"]}
    if is_async:
        @uncoil.trace_agent(**options)
        async def agent(result): return result
        call = lambda result: asyncio.run(agent(result))
    else:
        call = uncoil.trace_agent(**options)(lambda result: result)
    failed = {"status": "failed", "error": "Order 404 not found"}
    assert call(failed) is failed
    call({"status": "ok"})
    assert [s["spanType"] for s in client.sent] == ["error", "run_end"]
    assert client.sent[0]["errorType"] == "AgentFailed" and client.sent[0]["errorMessage"] == "Order 404 not found"
    assert "failed" in str(client.sent[0]["output"]) and not client.sent[1].get("errorMessage")


def test_failed_when_takes_true_or_an_exception_and_marks_only_the_inner_agent(client):
    @uncoil.trace_agent(client=client, name="inner", failed_when=lambda r: r)
    def inner(result): return result

    @uncoil.trace_agent(client=client, name="outer")
    def outer():
        inner(True)
        inner(TypeError("bad order"))
        return "done"

    assert outer() == "done"
    assert [(s["toolName"], s["spanType"], s.get("errorType")) for s in client.sent] == [
        ("inner", "agent", "AgentFailed"), ("inner", "agent", "TypeError"), ("outer", "run_end", None)]
    assert client.sent[0]["errorMessage"] == "The agent reported that it failed."


def test_failed_when_never_breaks_the_agent():
    codes = []
    client = Recorder(on_error=lambda error: codes.append(error.code))
    async def is_async(result): return True
    assert uncoil.trace_agent(client=client, failed_when=lambda r: r["missing"])(lambda: {})() == {}
    client._warned.clear()
    assert uncoil.trace_agent(client=client, failed_when=is_async)(lambda: 1)() == 1

    @uncoil.trace_agent(client=client, failed_when=lambda r: True)
    def stream():
        yield 1
    assert list(stream()) == [1]
    assert [s["spanType"] for s in client.sent] == ["run_end"] * 3
    assert codes == ["bad_failed_when", "bad_failed_when", "failed_when_stream"]


def _wrapping_agent(client, handler):
    """An agent whose tool fails; `handler` then raises the agent's own error over the tool's."""
    @uncoil.observe(type="tool", client=client)
    def charge_card(): raise ConnectionError("gateway unreachable")

    @uncoil.trace_agent(client=client)
    def book():
        try: charge_card()
        except ConnectionError as error: handler(error)
    with pytest.raises(Exception): book()
    tool, root = client.sent
    return tool["spanId"], (root.get("metadata") or {}).get("causeStepId")


def test_own_error_over_a_steps_error_records_that_step():
    def with_from(error): raise RuntimeError("no booking") from error
    def without_from(error): raise RuntimeError("no booking")
    def through_a_library(error):
        try: raise OSError("pool closed") from error
        except OSError as other: raise RuntimeError("no booking") from other
    for handler in (with_from, without_from, through_a_library):
        step_id, cause = _wrapping_agent(Recorder(), handler)
        assert cause == step_id


def test_no_cause_step_without_evidence():
    def bug_in_the_handler(error): return {}["price"]
    def cut_off(error): raise RuntimeError("no booking") from None
    def passes_through(error): raise error
    for handler in (bug_in_the_handler, cut_off, passes_through):
        assert _wrapping_agent(Recorder(), handler)[1] is None


def test_shared_error_object_names_the_step_that_raised_it_last():
    client, shared = Recorder(), LookupError("not found")

    @uncoil.observe(type="tool", client=client)
    def lookup(): raise shared

    @uncoil.observe(client=client)
    def around(): lookup()

    @uncoil.trace_agent(client=client)
    def agent():
        try: lookup()
        except LookupError: pass
        try: around()
        except LookupError as error: raise RuntimeError("gave up") from error
    for _ in range(2):  # the second run must not point into the first
        client.sent.clear()
        with pytest.raises(RuntimeError): agent()
        first, second, _around, root = client.sent
        assert root["metadata"]["causeStepId"] == second["spanId"]


def test_the_users_own_rules_run_on_the_start_of_a_long_text_alone_and_nothing_after_it_is_sent():
    lengths = []

    def rule(text):
        lengths.append(len(text))
        return re.sub(r"<private>[\s\S]*?</private>", ".", text)

    client, block = Recorder(redact={"pii": False, "fn": rule}), "<private>" + "hidden " * 200 + "</private>"
    text = "word " * 1_550 + block + " word" * 5_000 + block + "newest"
    client.ingest(spanType="tool", runId="r", input=[{"role": "system", "content": text}, {"role": "user", "content": text}], output="word " * 80_000)
    span = client.sent[0]
    assert max(lengths) == 10_000 and "newest" not in span["input"] and "hidden" not in span["input"]
    assert span["output"] == ("word " * 80_000)[:9_500] + "… [truncated 390500 chars]"


def test_no_half_of_a_short_hidden_value_is_left_at_the_end_of_that_start():
    client = Recorder(redact={"pii": False, "patterns": [re.compile("CUSTOMER-[a-p]{16}"), re.compile("z{9,}")]})
    for shift in range(85):
        text = "x" * shift + ("CUSTOMER-abcdefghijklmnop" + "z" * 60) * 400
        client.ingest(spanType="tool", runId="r", input=[{"role": "user", "content": text}], output=text, errorMessage=text)
    assert len(client.sent) == 85
    assert not any(re.search("CUST|mnop", span["input"] + span["output"] + span["errorMessage"]) for span in client.sent)


@dataclasses.dataclass
class Person:
    name: str
    friends: list
    pin: str = dataclasses.field(default="4711-hidden", repr=False)


@pytest.mark.parametrize("make", [lambda name: {"name": name, "friends": []}, lambda name: Person(name, [])])
def test_a_step_ends_quickly_for_objects_that_point_at_each_other(client, make):
    people = [make(f"person {i}") for i in range(12)]
    for person in people:
        friends = person["friends"] if isinstance(person, dict) else person.friends
        friends.extend(other for other in people if other is not person)
    started = time.perf_counter()
    client.ingest(spanType="tool", runId="r", input=people, output={"people": people}, metadata={"people": people})
    assert time.perf_counter() - started < 5
    span = client.sent[0]
    for text in (span["input"], span["output"], json.dumps(span["metadata"])):
        assert "person 0" in text and "truncated" in text and "hidden" not in text


def test_a_list_too_large_to_write_in_full_keeps_its_first_and_its_last_items():
    rows = json.loads(uncoil._payload([{"id": i} for i in range(300_000)]))
    assert rows[:2] == [{"id": 0}, {"id": 1}] and rows[-1] == {"id": 299_999}


def test_an_object_that_holds_itself_is_written_as_before():
    loop = {"name": "loop"}
    loop["self"] = loop
    assert uncoil._payload(loop) == str(loop)


class Column(list):
    """Compares like a column of numpy or pandas: item by item, without one yes or no."""

    def __eq__(self, other): return Column([item == other for item in self])
    def __bool__(self): raise ValueError("The truth value is ambiguous")
    __hash__ = None


def test_a_value_named_type_that_cannot_be_compared_does_not_cost_the_step_its_content(client):
    client.ingest(spanType="tool", runId="r", input={"type": Column(["image"]), "city": "Oslo"}, output={"type": Column(["image"]), "city": "Oslo"})
    assert "Oslo" in client.sent[0]["input"] and "Oslo" in client.sent[0]["output"]


def test_the_same_of_a_long_text_is_sent_as_when_the_whole_of_it_is_cleaned():
    def say(words, count): return f"{words} and then some more. " * count
    chat = [{"role": "user" if i == 150 else "tool" if i % 2 else "assistant", "content": say(f"message {i}", 5 if i % 7 else 900)} for i in range(400)]
    rows = [{"id": i, "state": f"shipped {i}", "note": say("fine", i % 9)} for i in range(4_000)]
    for value in (chat, rows, {"model": "m", "messages": chat, "rows": rows}, say("plain", 20_000), json.dumps({"args": json.dumps(rows)})):
        whole = value if isinstance(value, str) else json.dumps(value)
        assert uncoil._payload(value) == cut_text(whole, uncoil.MAX_PAYLOAD_CHARS)


def test_only_a_part_of_a_chat_with_long_messages_goes_through_the_rules():
    lengths = []

    def clean(text):
        lengths.append(len(text))
        return text
    def without_counts(text): return re.sub(r"truncated \d+ chars", "", text)
    for lines in (1_200, 2_500, 10_000):
        lengths.clear()
        chat = [item for _ in range(30) for item in ({"role": "user", "content": "a line about order 7\n" * lines}, {"role": "assistant", "content": "ok"})]
        sent = clean_and_cut(json.dumps(chat), uncoil.MAX_PAYLOAD_CHARS, clean)
        assert sum(lengths) < 200_000
        assert without_counts(sent) == without_counts(cut_text(json.dumps(chat), uncoil.MAX_PAYLOAD_CHARS))


def test_short_items_after_a_long_first_one_stay():
    for lines in (1_200, 2_500, 10_000):
        result = ["a line about order 7\n" * lines, "ok", "second"] + [f"row {i} " * 2_000 for i in range(60)]
        assert json.loads(uncoil._payload(result))[1:3] == ["ok", "second"]


def test_no_part_of_a_secret_from_any_place_in_a_long_text_is_sent(client):
    dice, parts = random.Random(1), []

    def token(length): return "".join(dice.choice("ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789") for _ in range(length))
    def words(length):
        text = ""
        while len(text) < length: text += dice.choice(["the", "order", "was", "sent", "back", "in", "May,", "7"]) + dice.choice([" "] * 11 + ["\n"])
        return text
    def note(secret):
        """Keep the start and the end of a secret, which is what a cut through it would leave."""
        parts.extend((secret[:16], secret[-16:]))
        return secret
    def long(): return token(40 + dice.randrange(200) if dice.randrange(8) else 5_000 + dice.randrange(20_000))
    secrets = [
        lambda: f"sk-proj-{note(long())}",
        lambda: f"password={note(long())}",
        lambda: f"Authorization: Bearer {note(long())}",
        lambda: f'"token": "{note(long())}"',
        lambda: f"eyJ{note(token(20))}.{note(long())}.{note(token(40))}",
        lambda: f"{note(token(20).lower())}@example.com",
        lambda: note("4111 1111 1111 1111"),
        lambda: "-----BEGIN RSA " + "PRIVATE KEY-----\n" + "\n".join(note(token(64)) for _ in range(10 + dice.randrange(90))) + "\n-----END RSA PRIVATE KEY-----",
    ]
    def text(length):
        written = ""
        while len(written) < length: written += f"{words(dice.randrange(200 if dice.randrange(3) else 5_000))} {dice.choice(secrets)()} "
        return written
    shapes = [
        text,
        lambda length: [{"role": "user" if i % 2 else "assistant", "content": text(dice.randrange(length // 8))} for i in range(2 + dice.randrange(30))],
        lambda length: {"args": json.dumps({"body": text(length)}), "list": [text(300) for _ in range(40)]},
        lambda length: {f"field {i}": text(dice.randrange(length // 10)) for i in range(2 + dice.randrange(60))},
    ]
    for turn in range(60):
        parts.clear()
        client.sent.clear()
        value = shapes[turn % len(shapes)](40_000 + dice.randrange(120_000))
        client.ingest(spanType="tool", runId="r", input=value, errorMessage=uncoil._clean_text(value))
        for sent in (client.sent[0]["input"], client.sent[0]["errorMessage"]):
            assert len(sent) <= uncoil.MAX_PAYLOAD_CHARS and "\ue000" not in sent
            assert [part for part in parts if part in sent] == []


@pytest.mark.parametrize("what", ["record fails", "recursion"])
def test_the_app_gets_its_own_error_when_its_step_cannot_be_recorded(client, monkeypatch, what):
    def deeper():
        with uncoil.span("step", client=client): deeper()

    if what == "recursion":
        # At the limit Python has no room left to take the innermost steps back, so they stay open in this context.
        with pytest.raises(RecursionError): contextvars.copy_context().run(deeper)
        return
    monkeypatch.setattr(client, "ingest", lambda **step: 1 / 0)
    with pytest.raises(KeyError):
        with uncoil.span("step", client=client): raise KeyError("own")


@pytest.mark.parametrize("redact", [None, {"fn": str.lower}])
def test_recording_and_the_guard_stay_on_after_an_error_of_a_signal_handler_in_our_masking(monkeypatch, redact):
    class TooLate(Exception): pass
    recorder, restore, late = Recorder(redact=redact), uncoil.restore, [True]

    def interrupted(var, *rest):
        # Where a time limit of the app can stop us: just before the mark for the redact function is taken back.
        if var is uncoil._own_work and late: raise late.pop() and TooLate()
        restore(var, *rest)

    monkeypatch.setattr(uncoil, "restore", interrupted)

    def job():
        try: recorder.ingest(spanType="tool", runId="r", input="x")
        except TooLate: pass
        recorder.sent.clear()
        with pytest.raises(uncoil.GuardStopError):
            with uncoil.span("job", client=recorder, root=True, guard=uncoil.GuardPolicy(max_steps=2)):
                for _ in range(5):
                    with uncoil.span("step", client=recorder): pass
    contextvars.copy_context().run(job)
    assert len([span for span in recorder.sent if span.get("toolName") == "step"]) >= 2


def test_steps_of_the_app_in_on_error_are_recorded_and_guarded():
    stopped = []

    def on_error(error):
        try:
            with uncoil.span("tell the team", client=recorder, root=True, guard=uncoil.GuardPolicy(max_steps=1)):
                for _ in range(3):
                    with uncoil.span("step", client=recorder): pass
        except uncoil.GuardStopError: stopped.append(error.code)

    recorder = Recorder(on_error=on_error)

    def sender():
        uncoil._own_work.set(True)
        recorder._report(uncoil.UncoilError("outage", "", ""))
    contextvars.copy_context().run(sender)
    assert stopped == ["outage"] and "step" in by_name(recorder.sent)


@pytest.mark.parametrize("how", ["pool", "later in a pool", "later on this thread", "gevent"])
def test_traced_code_that_redact_starts_elsewhere_is_not_recorded(how):
    """Recording it would call redact again, which would start it again, without end."""
    spawn = pytest.importorskip("gevent").spawn if how == "gevent" else None
    calls, later = [], []
    pool = ThreadPoolExecutor(4)

    def helper(text):
        with uncoil.span("look up names", client=recorder, input=text): return text

    def redact(text):
        calls.append(text)
        if len(calls) > 20: return text
        if spawn: return spawn(contextvars.copy_context().run, helper, text).get()
        work = functools.partial(contextvars.copy_context().run, helper, text)
        if how == "pool": return pool.submit(work).result(5)
        later.append(work)
        return text

    recorder = Recorder(redact={"fn": redact})
    recorder.ingest(spanType="tool", runId="r", input="x")
    for work in later: pool.submit(work).result(5) if how == "later in a pool" else work()
    pool.shutdown()
    assert len(recorder.sent) == 1 and len(calls) <= 4
