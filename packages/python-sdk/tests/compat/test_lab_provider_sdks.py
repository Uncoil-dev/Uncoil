"""OpenAI and Anthropic Python SDKs against the local mock provider, captured through uncoil.init() and wrap_*."""
import json

import pytest

import uncoil
from mock_provider import fail, text, tool

openai = pytest.importorskip("openai")
anthropic = pytest.importorskip("anthropic")

PRICE = lambda usage: 0.001 * (usage.get("input_tokens", 0) + usage.get("output_tokens", 0))


def openai_client(provider, **options):
    return openai.OpenAI(base_url=provider.url + "/v1", api_key="sk-test", max_retries=options.pop("max_retries", 2))


def anthropic_client(provider, **options):
    return anthropic.Anthropic(base_url=provider.url, api_key="sk-ant-test", max_retries=options.pop("max_retries", 2))


def llm(spans):
    return [s for s in spans if s["spanType"] == "llm_call"]


def test_openai_chat_inside_a_traced_agent_reports_tokens_model_and_parent(provider, ingest, client):
    provider.queue(text("It is cold.", 30, 6))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=client)

    @uncoil.trace_agent(client=client, name="weather")
    def agent():
        return openai_.chat.completions.create(model="mock-1", messages=[{"role": "user", "content": "weather?"}]).choices[0].message.content

    assert agent() == "It is cold."
    assert client.flush(10) and not ingest.rejected and not client.problems
    spans = ingest.single_run()
    ingest.check_tree(spans)
    root = next(s for s in spans if not s.get("parentSpanId"))
    call, = llm(spans)
    assert (call["modelId"], call["inputTokens"], call["outputTokens"]) == ("mock-1", 30, 6)
    assert call["parentSpanId"] == root["spanId"] and "cold" in call["output"]


def test_openai_streaming_records_one_span_with_the_joined_text_and_usage(provider, ingest, client):
    provider.queue(text("one two three four", 14, 4))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=client)
    with uncoil.span("run", type="agent", client=client, root=True):
        stream = openai_.chat.completions.create(model="mock-1", messages=[{"role": "user", "content": "go"}], stream=True, stream_options={"include_usage": True})
        joined = "".join(chunk.choices[0].delta.content or "" for chunk in stream if chunk.choices)
    assert joined == "one two three four"
    assert client.flush(10) and not ingest.rejected
    call, = llm(ingest.single_run())
    assert "one two three four" in call["output"]
    assert (call["inputTokens"], call["outputTokens"]) == (14, 4)
    assert call.get("ttftMs") is not None


def test_openai_streamed_tool_call_arguments_are_assembled(provider, ingest, client):
    provider.queue(tool("lookup", {"order": 42}, "call_9"))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=client)
    with uncoil.span("run", type="agent", client=client, root=True):
        stream = openai_.chat.completions.create(model="mock-1", messages=[{"role": "user", "content": "go"}], stream=True)
        for _ in stream:
            pass
    assert client.flush(10) and not ingest.rejected
    call, = llm(ingest.single_run())
    assert "lookup" in call["output"] and "42" in call["output"]


def test_openai_responses_api_reports_usage(provider, ingest, client):
    provider.queue(text("answered", 21, 7))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=client)
    with uncoil.span("run", type="agent", client=client, root=True):
        assert openai_.responses.create(model="mock-1", input="hi").output_text == "answered"
    assert client.flush(10)
    call, = llm(ingest.single_run())
    assert (call["inputTokens"], call["outputTokens"]) == (21, 7)


def test_openai_responses_streaming_reports_usage(provider, ingest, client):
    provider.queue(text("a b c", 21, 7))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=client)
    with uncoil.span("run", type="agent", client=client, root=True):
        for _ in openai_.responses.create(model="mock-1", input="hi", stream=True):
            pass
    assert client.flush(10)
    call, = llm(ingest.single_run())
    assert (call["inputTokens"], call["outputTokens"]) == (21, 7)


def test_provider_retry_after_a_server_error_is_one_span_with_the_retry_count(provider, ingest, client):
    provider.queue(fail(500), text("ok", 9, 2))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=client)
    with uncoil.span("run", type="agent", client=client, root=True):
        openai_.chat.completions.create(model="mock-1", messages=[{"role": "user", "content": "hi"}])
    assert client.flush(10)
    assert len(provider.requests) == 2
    spans = ingest.single_run()
    call, = llm(spans)
    assert call["inputTokens"] == 9 and not call.get("errorType")


def test_exhausted_provider_error_marks_the_call_failed_and_reraises(provider, ingest, client):
    provider.queue(fail(400, "bad request"))
    openai_ = uncoil.wrap_openai(openai_client(provider, max_retries=0), client=client)
    with pytest.raises(openai.BadRequestError):
        with uncoil.span("run", type="agent", client=client, root=True):
            openai_.chat.completions.create(model="mock-1", messages=[{"role": "user", "content": "hi"}])
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    failed = [s for s in spans if s.get("errorType")]
    assert any("bad request" in (s.get("errorMessage") or "") for s in failed)


def test_anthropic_message_reports_usage_and_cost(provider, ingest, client):
    provider.queue(text("hello", 18, 3))
    claude = uncoil.wrap_anthropic(anthropic_client(provider), client=client, calculate_cost=PRICE)
    with uncoil.span("run", type="agent", client=client, root=True):
        claude.messages.create(model="mock-claude", max_tokens=50, messages=[{"role": "user", "content": "hi"}])
    assert client.flush(10) and not ingest.rejected
    call, = llm(ingest.single_run())
    assert (call["modelId"], call["inputTokens"], call["outputTokens"]) == ("mock-claude", 18, 3)
    assert call["costUsd"] == pytest.approx(0.021)


def test_anthropic_streaming_helper_records_the_final_message(provider, ingest, client):
    provider.queue(text("alpha beta gamma", 12, 5))
    claude = uncoil.wrap_anthropic(anthropic_client(provider), client=client)
    with uncoil.span("run", type="agent", client=client, root=True):
        with claude.messages.stream(model="mock-claude", max_tokens=50, messages=[{"role": "user", "content": "hi"}]) as stream:
            pieces = list(stream.text_stream)
    assert "".join(pieces).strip() == "alpha beta gamma"
    assert client.flush(10) and not ingest.rejected
    call, = llm(ingest.single_run())
    assert (call["inputTokens"], call["outputTokens"]) == (12, 5)
    assert "alpha beta gamma" in call["output"]


def test_anthropic_tool_use_round_trip_is_two_calls_in_one_run(provider, ingest, client):
    provider.queue(tool("get_weather", {"city": "Oslo"}, "toolu_1", 25, 9), text("4C in Oslo", 40, 6))
    claude = uncoil.wrap_anthropic(anthropic_client(provider), client=client)

    @uncoil.trace_agent(client=client, name="loop")
    def run():
        messages = [{"role": "user", "content": "weather in Oslo?"}]
        first = claude.messages.create(model="mock-claude", max_tokens=50, messages=messages)
        use = next(b for b in first.content if b.type == "tool_use")
        with uncoil.span("get_weather", type="tool", input=use.input, client=client) as step:
            step.set_output({"tempC": 4})
        messages += [{"role": "assistant", "content": first.content}, {"role": "user", "content": [{"type": "tool_result", "tool_use_id": use.id, "content": "4C"}]}]
        return claude.messages.create(model="mock-claude", max_tokens=50, messages=messages).content[0].text

    assert run() == "4C in Oslo"
    assert client.flush(10) and not ingest.rejected
    spans = ingest.single_run()
    ingest.check_tree(spans)
    assert len(llm(spans)) == 2 and [s for s in spans if s.get("toolName") == "get_weather"]


def test_init_patches_both_sdks_without_wrapping_and_uninit_restores_them(provider, ingest, client):
    provider.queue(text("o", 5, 1), text("a", 6, 2))
    original = openai.resources.chat.completions.Completions.create
    assert {"openai", "anthropic"} <= set(uncoil.init(client=client))
    try:
        with uncoil.span("run", type="agent", client=client, root=True):
            openai_client(provider).chat.completions.create(model="m", messages=[{"role": "user", "content": "x"}])
            anthropic_client(provider).messages.create(model="m", max_tokens=5, messages=[{"role": "user", "content": "x"}])
    finally:
        uncoil.uninit()
    assert openai.resources.chat.completions.Completions.create is original
    assert client.flush(10)
    assert sorted(s["inputTokens"] for s in llm(ingest.single_run())) == [5, 6]


def test_async_clients_are_traced_and_keep_concurrent_runs_apart(provider, ingest, client):
    import asyncio
    provider.queue(*[text(f"r{i}", 10 + i, 1) for i in range(4)])
    uncoil.init(client=client)
    aclient = openai.AsyncOpenAI(base_url=provider.url + "/v1", api_key="k")

    async def one(i):
        with uncoil.span(f"run-{i}", type="agent", client=client, root=True):
            await aclient.chat.completions.create(model="m", messages=[{"role": "user", "content": str(i)}])

    async def main():
        await asyncio.gather(*(one(i) for i in range(4)))

    asyncio.run(main())
    assert client.flush(10) and not ingest.rejected
    runs = ingest.runs()
    assert len(runs) == 4
    for spans in runs.values():
        ingest.check_tree(spans)
        assert len(llm(spans)) == 1


def test_content_capture_off_keeps_prompts_and_replies_out_of_ingest(provider, ingest):
    from uncoil import UncoilClient
    from conftest import KEY
    private = UncoilClient(api_key=KEY, host=ingest.host, capture_content=False)
    provider.queue(text("secret reply", 7, 2))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=private)
    with uncoil.span("run", type="agent", client=private, root=True):
        openai_.chat.completions.create(model="m", messages=[{"role": "user", "content": "my secret prompt"}])
    assert private.flush(10)
    blob = json.dumps(ingest.received)
    assert "secret reply" not in blob and "my secret prompt" not in blob
    assert [s for s in ingest.received if s["spanType"] == "llm_call"][0]["inputTokens"] == 7


def test_secrets_in_prompts_are_redacted_when_content_is_captured(provider, ingest, client):
    provider.queue(text("done", 7, 2))
    openai_ = uncoil.wrap_openai(openai_client(provider), client=client)
    with uncoil.span("run", type="agent", client=client, root=True):
        # Built at runtime so the repository secret scanner does not flag the fixture itself.
        field, value, bearer = "api" + "_key", "abcd" + "1234efgh5678", "abcdefghijklmnop" + "1234"
        openai_.chat.completions.create(model="m", messages=[{"role": "user", "content": f"use {field}={value} and Bearer {bearer}"}])
    assert client.flush(10)
    blob = json.dumps(ingest.received)
    assert value not in blob and bearer not in blob
