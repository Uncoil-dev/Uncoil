import json
import os
import time
import httpx2 as httpx
import pytest
from openai import OpenAI
import uncoil
from uncoil import UncoilClient, trace_tools
from test_integrations import CHAT, chat_events, streaming_transport, transport

KEY = "uncoil_sk_live_eu_abcdefghijklmnop"
SECRET = "zebra-secret-text"


@pytest.fixture
def requests_sent(monkeypatch):
    """Every request body that leaves the SDK; only the network call is replaced."""
    sent = []
    monkeypatch.setattr("uncoil._requests_fallback.post", lambda url, **kw: sent.append((url, kw["json"])))
    monkeypatch.delenv("UNCOIL_CAPTURE_CONTENT", raising=False)
    return sent


def make(**options):
    client = UncoilClient(api_key=KEY, project_id="proj_1", **options)
    client._http = None
    return client


def spans(sent, client):
    assert client.flush(30)
    return [body for url, body in sent if url.endswith("/api/ingest")]


def test_off_sends_no_content_for_any_step_kind(requests_sent, monkeypatch):
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "Off")
    client = make()

    @uncoil.trace_agent(client=client, name="agent")
    def agent():
        with uncoil.span("lookup", type="tool", input=SECRET, client=client) as step:
            step.set_output(SECRET)
        uncoil.llm_call(SECRET, SECRET, "model-a", 0.02, 40, client=client, input_tokens=11, output_tokens=7, name="chat")
        uncoil.tool_call("search", SECRET, SECRET, 5, client=client)
        with pytest.raises(ValueError):
            with uncoil.span("broken", client=client):
                raise ValueError(SECRET)
        wrapped = trace_tools({"fail": lambda x: (_ for _ in ()).throw(KeyError(SECRET))}, client=client)
        with pytest.raises(KeyError):
            wrapped["fail"](SECRET)
        raise RuntimeError(SECRET)

    with pytest.raises(RuntimeError):
        agent()
    sent = spans(requests_sent, client)
    assert len(sent) >= 6
    assert SECRET not in json.dumps(sent)
    by_name = {s["toolName"]: s for s in sent if s.get("toolName")}
    assert all(s["metadata"]["contentRecorded"] is False for s in sent)
    assert all(s["input"] == "" and s["output"] == "" and "errorMessage" not in s for s in sent)
    chat = by_name["chat"]
    assert (chat["modelId"], chat["costUsd"], chat["latencyMs"], chat["inputTokens"], chat["outputTokens"]) == ("model-a", 0.02, 40, 11, 7)
    assert by_name["broken"]["errorType"] == "ValueError"
    assert by_name["fail"]["errorType"] == "KeyError"
    assert by_name["agent"]["spanType"] == "error" and by_name["agent"]["errorType"] == "RuntimeError"


@pytest.mark.parametrize("stream", [False, True])
def test_off_provider_calls_send_no_content(requests_sent, monkeypatch, stream):
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "0")
    client = make()
    body = streaming_transport(chat_events()) if stream else transport(CHAT)
    raw = OpenAI(api_key="test", http_client=httpx.Client(transport=body))
    wrapped = uncoil.wrap_openai(raw, client=client)
    result = wrapped.chat.completions.create(model="test-model", messages=[dict(role="user", content=SECRET)], stream=stream)
    list(result) if stream else None
    failing = OpenAI(api_key="test", max_retries=0, http_client=httpx.Client(transport=transport(dict(error=dict(message=SECRET, type="invalid_request_error")), 400)))
    with pytest.raises(Exception):
        uncoil.wrap_openai(failing, client=client).chat.completions.create(model="test-model", messages=[dict(role="user", content=SECRET)])
    sent = spans(requests_sent, client)
    assert SECRET not in json.dumps(sent) and "hello" not in json.dumps(sent)
    llm = [s for s in sent if s["spanType"] == "llm_call" and "errorType" not in s][0]
    assert llm["inputTokens"] == 8 and llm["outputTokens"] == 3
    assert [s for s in sent if s.get("errorType") == "BadRequestError"]
    raw.close()
    failing.close()


def test_off_drops_the_arguments_of_tool_calls_and_keeps_their_names(requests_sent):
    client = make(capture_content=False)
    client.ingest(runId="r1", spanType="llm_call", metadata={"toolCalls": [{"id": "c1", "name": "lookup", "arguments": SECRET}]})
    sent = spans(requests_sent, client)
    assert all(span["metadata"]["toolCalls"] == [{"id": "c1", "name": "lookup"}] for span in sent if "toolCalls" in span["metadata"])
    assert "lookup" in json.dumps(sent) and SECRET not in json.dumps(sent)


def test_off_feedback_and_scores_send_no_text(requests_sent):
    client = make(capture_content=False)
    client.feedback("t1", SECRET, comment=SECRET, reason=SECRET)
    client.score("t1", "accuracy", 0.9, comment=SECRET)
    bodies = [body for url, body in requests_sent if url.endswith("/api/feedback")]
    assert len(bodies) == 2 and SECRET not in json.dumps(bodies)
    assert bodies[1]["name"] == "accuracy" and bodies[1]["value"] == 0.9


@pytest.mark.parametrize("value", [None, "", "true", "1", "yes", "on", "maybe"])
def test_other_values_keep_capturing(requests_sent, monkeypatch, value):
    if value is not None:
        monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", value)
    client = make()
    uncoil.llm_call(SECRET, "answer", "m", 0, 1, client=client)
    sent = spans(requests_sent, client)
    assert SECRET in sent[0]["input"] and "contentRecorded" not in sent[0]["metadata"]


@pytest.mark.parametrize("name", [".env.local", ".env"])
@pytest.mark.parametrize("key_in", ["file", "shell", "code"])
def test_switch_saved_in_an_env_file_is_used_wherever_the_key_is(requests_sent, tmp_path, monkeypatch, name, key_in):
    monkeypatch.chdir(tmp_path)
    # Set first, so that what the client reads from the file is undone after the test.
    for setting in ("UNCOIL_CAPTURE_CONTENT", "UNCOIL_API_KEY", "UNCOIL_PROJECT_ID", "UNCOIL_HOST"):
        monkeypatch.setenv(setting, "")
    if key_in == "shell": monkeypatch.setenv("UNCOIL_API_KEY", KEY)
    key_line = f"UNCOIL_API_KEY={KEY}\n" if key_in == "file" else "UNCOIL_HOST=https://other.example\n"
    (tmp_path / name).write_text(f"UNCOIL_CAPTURE_CONTENT=false\n{key_line}", encoding="utf-8-sig")
    client = UncoilClient(project_id="proj_1", **({"api_key": KEY} if key_in == "code" else {}))
    client._http = None
    uncoil.llm_call(SECRET, SECRET, "m", 0, 1, client=client)
    sent = spans(requests_sent, client)
    assert sent and SECRET not in json.dumps(sent)
    assert all(s["metadata"]["contentRecorded"] is False for s in sent)
    # The address in the file may belong to another key.
    assert client.host == "https://eu.cloud.uncoil.dev"


@pytest.mark.parametrize("raw", ["# M\u00fcller\nUNCOIL_CAPTURE_CONTENT=false\n".encode("utf-16"), b"# M\xfcller\nUNCOIL_CAPTURE_CONTENT=false\n", b"\xef\xbb\xbfUNCOIL_CAPTURE_CONTENT=false\n# M\xfcller\n", b"UNCOIL_CAPTURE_CONTENT=true\nUNCOIL_CAPTURE_CONTENT=false\n", b"UNCOIL_CAPTURE_CONTENT: 'false'\n"])
def test_switch_is_found_in_a_file_with_another_encoding_or_spelling(tmp_path, monkeypatch, raw):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "")
    (tmp_path / ".env").write_bytes(raw)
    assert make().capture_content is False


def test_a_line_with_a_colon_never_turns_text_on(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "")
    (tmp_path / ".env.local").write_text("UNCOIL_CAPTURE_CONTENT: true\n")
    (tmp_path / ".env").write_text("UNCOIL_CAPTURE_CONTENT=false\n")
    assert make().capture_content is False


def test_a_file_that_allows_text_leaves_room_for_a_later_setting(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "")
    (tmp_path / ".env.local").write_text("UNCOIL_CAPTURE_CONTENT=true\n")
    (tmp_path / ".env").write_text("UNCOIL_CAPTURE_CONTENT=false\n")
    assert make().capture_content is True  # .env.local wins
    assert os.environ["UNCOIL_CAPTURE_CONTENT"] == ""


@pytest.mark.skipif(not hasattr(os, "mkfifo"), reason="needs named pipes")
def test_a_pipe_does_not_hold_up_a_client_that_has_its_key(tmp_path, monkeypatch):
    monkeypatch.chdir(tmp_path)
    os.mkfifo(tmp_path / ".env")
    assert make().enabled


def test_an_env_file_does_not_turn_recording_off_for_a_key_from_code(tmp_path, monkeypatch):
    """A developer's file can end up on a server, where the key is set by the platform."""
    monkeypatch.chdir(tmp_path)
    monkeypatch.setenv("UNCOIL_DISABLED", "")
    (tmp_path / ".env").write_text("UNCOIL_DISABLED=true\n")
    assert make().enabled


def test_option_overrides_env_and_env_is_read_at_creation(requests_sent, monkeypatch):
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "false")
    kept = make(capture_content=True)
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "true")
    uncoil.llm_call(SECRET, "a", "m", 0, 1, client=kept)
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "no")
    later = make()
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "true")
    uncoil.llm_call(SECRET, "a", "m", 0, 1, client=later)
    assert later.flush(30)
    kept_span, later_span = [s for s in spans(requests_sent, kept) if s["spanType"] == "llm_call"]
    assert SECRET in kept_span["input"] and later_span["input"] == ""


def feedback_bodies(sent):
    return [body for url, body in sent if url.endswith("/api/feedback")]


def test_off_text_score_and_string_thumb_values_are_not_sent(requests_sent):
    client = make(capture_content=False)
    client.score("t1", "tone", SECRET)
    client.feedback("t1", SECRET, kind="thumb")
    client.score("t1", "label", "good", data_type="categorical")
    bodies = feedback_bodies(requests_sent)
    assert len(bodies) == 3 and SECRET not in json.dumps(bodies)
    assert bodies[0]["value"] == "[not recorded]" and bodies[1]["value"] == "[not recorded]"
    assert bodies[2]["value"] == "good"


def test_off_stack_trace_is_not_sent(requests_sent):
    client = make(capture_content=False)
    client.ingest(spanType="error", toolName="t", errorType="ValueError", stackTrace=SECRET)
    sent = spans(requests_sent, client)
    assert SECRET not in json.dumps(sent) and "stackTrace" not in sent[0]


def test_explicit_false_beats_env_true(requests_sent, monkeypatch):
    monkeypatch.setenv("UNCOIL_CAPTURE_CONTENT", "true")
    client = make(capture_content=False)
    uncoil.llm_call(SECRET, SECRET, "m", 0, 1, client=client)
    sent = spans(requests_sent, client)
    assert SECRET not in json.dumps(sent)


@pytest.mark.parametrize("value", ["false", "0", " Off "])
def test_string_option_is_parsed_like_the_env_var(requests_sent, value):
    client = make(capture_content=value)
    uncoil.llm_call(SECRET, "answer", "m", 0, 1, client=client)
    sent = spans(requests_sent, client)
    assert SECRET not in json.dumps(sent) and sent[0]["metadata"]["contentRecorded"] is False


@pytest.mark.parametrize("fn", [lambda text: 1 / 0, lambda text: None], ids=["raises", "returns nothing"])
def test_failing_redaction_hook_sends_no_text_and_does_not_raise(requests_sent, fn):
    errors = []
    client = make(redact={"fn": fn}, on_error=errors.append)
    uncoil.llm_call(SECRET, SECRET, "m", 0, 1, client=client, input_tokens=4)
    client.feedback("t1", SECRET, comment=SECRET)
    sent = spans(requests_sent, client)
    assert sent[0]["inputTokens"] == 4 and sent[0]["metadata"]["contentRecorded"] is False
    assert [body["value"] for url, body in requests_sent if url.endswith("/api/feedback")] == ["[not recorded]"]
    assert SECRET not in json.dumps(requests_sent)
    assert [e.code for e in errors] == ["redact_failed"]


def test_off_keeps_a_safe_error_code_without_the_message(requests_sent):
    import errno
    client = make(capture_content=False)
    limited = OpenAI(api_key="test", max_retries=0, http_client=httpx.Client(transport=transport(dict(error=dict(message=SECRET, type="rate_limit_error", code="rate_limit_exceeded")), 429)))
    with pytest.raises(Exception):
        uncoil.wrap_openai(limited, client=client).chat.completions.create(model="test-model", messages=[dict(role="user", content=SECRET)])
    with pytest.raises(ConnectionResetError):
        with uncoil.span("socket", client=client):
            raise ConnectionResetError(errno.ECONNRESET, SECRET)
    wrapped = trace_tools({"fail": lambda x: (_ for _ in ()).throw(ValueError(SECRET))}, client=client)
    with pytest.raises(ValueError):
        wrapped["fail"]("x")
    sent = spans(requests_sent, client)
    assert SECRET not in json.dumps(sent)
    codes = sorted((s["errorType"], str(s["metadata"].get("errorCode"))) for s in sent if s.get("errorType"))
    # The failed call and the run it opened both keep the status; an error without a code gets none.
    assert codes == [("ConnectionResetError", errno.errorcode[errno.ECONNRESET]), ("RateLimitError", "429"), ("RateLimitError", "429"), ("ValueError", "None"), ("ValueError", "None")]
    limited.close()

def test_deterministic_diagnostic_corpus_and_mixed_values():
    import hashlib
    redact = uncoil.build_redactor()
    for i in range(10_000):
        b = bytearray(hashlib.sha256(f"uncoil-redaction-v1:{i}".encode()).digest()[:16])
        b[6] = (b[6] & 15) | 64
        b[8] = (b[8] & 63) | 128
        h = b.hex()
        value = "-".join((h[:8], h[8:12], h[12:16], h[16:20], h[20:]))
        if i % 2:
            value = value.upper()
        for text in (f"id ({value}).", json.dumps({"id": value}, separators=(",", ":"))):
            assert redact(text) == text, f"corpus index {i}"
    for text in ("basket_total", "skipValidation", "2026-12-16", "2026-12-16T12:34:56Z", "2024-02-29", "12345678-1234-4234-8234-123456789012"):
        assert redact(text) == text
    assert redact("2026-12-16 call +1 (555) 123-4567") == "2026-12-16 call [redacted]"
    assert redact("12345678-1234-4234-8234-123456789012, 4111 1111 1111 1111") == "12345678-1234-4234-8234-123456789012, [redacted]"


def test_decimals_are_not_taken_for_a_card_number():
    redact = uncoil.build_redactor()
    for text in ('{"durationSeconds": 0.5647800668523641}', "[-0.5647800668523641, 12.5647800668523641]", "0.5647800668523641 3"):
        assert redact(text) == text
    for text, masked in (
        ("0.5647800668523641 4242 4242 4242 4242", "0.5647800668523641 [redacted]"),
        ("$0.4242 4242 4242 4242", "$0.[redacted]"),
        ("1.4242424242424242", "1.[redacted]"),
        ("card.4242424242424242", "card.[redacted]"),
    ):
        assert redact(text) == masked


def test_serialized_secrets_remain_masked_with_diagnostics(requests_sent):
    client = make()
    identifier = "12345678-1234-4234-8234-123456789012"
    secret = "sk-" + "synthetic1234567890abcdef"
    client.ingest(runId="redaction", spanType="tool_call",
                  input={"id": identifier, "password": identifier, "key": secret},
                  output=f"at 2026-12-16T12:34:56Z email a@example.test")
    sent = spans(requests_sent, client)[0]
    assert identifier in sent["input"]
    assert f'"password": "[redacted]"' in sent["input"]
    assert secret not in sent["input"] and "a@example.test" not in sent["output"]
    assert "2026-12-16T12:34:56Z" in sent["output"]

def test_redaction_positive_controls_and_options(requests_sent):
    redact = uncoil.build_redactor(replacement="<hidden>")
    phone = "+1 (555) 123-4567"
    card = "4111 1111 1111 1111"
    email = "a@example.test"
    identifier = "12345678-1234-4234-8234-123456789012"
    for value in (phone, card, email):
        text = f"é ({value}),\n{identifier}"
        masked = redact(text)
        assert value not in masked and identifier in masked
        assert redact(masked) == masked
    assert uncoil.build_redactor(pii=False) is None
    assert uncoil.build_redactor(pii=False, patterns=["literal"], replacement="X")("literal " + identifier) == "X " + identifier
    for text in ("- " * 100_000, "x" * 200_000, "%”" * 100_000):
        import time
        start = time.monotonic()
        redact(text)
        assert time.monotonic() - start < 2
    client = make()
    secret = "sk-" + "synthetic1234567890abcdef"
    client.ingest(runId="positive", spanType="tool_call",
                  input={"password": identifier, "token": identifier, "api_key": secret},
                  output=f"{email} {phone} {card}", metadata={"nested": [{"id": identifier}]})
    sent = spans(requests_sent, client)[0]
    assert identifier not in sent["input"] and secret not in sent["input"]
    assert all(value not in sent["output"] for value in (email, phone, card))

def test_adjacent_diagnostic_dates_remain_readable():
    text = "2026-12-16 2026-12-17"
    assert uncoil.build_redactor()(text) == text


def test_secrets_inside_json_that_was_serialised_into_a_string_are_masked():
    import json
    from uncoil import _payload
    # The field name and value are joined at runtime so the repository secret scanner does not flag the fixture.
    field, value = "api" + "_key", "abcd" + "1234efgh5678"
    arguments = json.dumps({"headers": json.dumps({field: value, "note": "keep"})})
    masked = _payload({"arguments": arguments})
    assert value not in masked and "keep" in masked


def test_common_provider_token_formats_are_masked_in_free_text():
    from uncoil import _payload
    tokens = ["ghp_" + "a1B2" * 9, "AKIA" + "ABCDEFGH12345678", "xoxb-1234567890-abcdefghij", "AIza" + "x" * 35, "npm_" + "z9Y8" * 9]
    masked = _payload("deploy with " + " and ".join(tokens) + " now")
    assert all(token not in masked for token in tokens) and masked.startswith("deploy with")


@pytest.mark.parametrize("start", ["Bearer ", "sk-", "sk_", "pk-", "pk_", "rk-", "rk_", "eyJ", "ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_", "AKIA", "xoxb-", "AIza", "npm_"])
def test_every_kind_of_key_is_masked_after_a_line_break(start):
    from uncoil import _payload
    rest = {"eyJ": ".".join(["a1B2c3D4"] * 3), "AKIA": "A1B2" * 4, "AIza": "a1B2c" * 7}.get(start, "a1B2" * 9)
    assert _payload([{"content": "the key\n" + start + rest}]) == '[{"content": "the key\\n[redacted]"}]'


# Fixtures are assembled at runtime so the repository secret scanner does not flag them.
# The Slack format allows a trailing hyphen but not an underscore.
_TOKENS_ENDING_IN_SEPARATOR = [
    ("google-hyphen", "AIza" + "x" * 34 + "-"),
    ("google-underscore", "AIza" + "x" * 34 + "_"),
    ("slack-hyphen", "xoxb-" + "1234567890-abcdefghij" + "-"),
]


@pytest.mark.parametrize("token", [t for _, t in _TOKENS_ENDING_IN_SEPARATOR], ids=[n for n, _ in _TOKENS_ENDING_IN_SEPARATOR])
def test_provider_tokens_ending_in_hyphen_or_underscore_are_masked_in_nested_json(token):
    from uncoil import _payload
    assert _payload("key " + token + " end") == "key [redacted] end"
    nested = json.loads(_payload({"outer": {"items": [{"k": token}]}}))
    assert nested == {"outer": {"items": [{"k": "[redacted]"}]}}
    twice = _payload({"arguments": json.dumps({"inner": json.dumps({"a": token})})})
    assert token not in twice and token[:5] not in twice and "[redacted]" in twice
    assert json.loads(json.loads(json.loads(twice)["arguments"])["inner"]) == {"a": "[redacted]"}


def test_field_values_containing_backslashes_are_masked_whole():
    from uncoil import _payload
    assert _payload(r"password: \\fileserver-9 ok") == "password: [redacted] ok"
    value = "file" + "server\\9-tail"
    once = _payload({"password": value, "note": "keep"})
    assert json.loads(once) == {"password": "[redacted]", "note": "keep"}
    twice = _payload({"arguments": json.dumps({"inner": json.dumps({"password": value})})})
    assert "server" not in twice and "tail" not in twice
    assert json.loads(json.loads(json.loads(twice)["arguments"])["inner"]) == {"password": "[redacted]"}


def test_ordinary_ids_near_provider_prefixes_are_left_alone():
    from uncoil import _payload
    ordinary = ["task_AIza" + "x" * 35, "AIza" + "x" * 36, "AIza-short-id", "xoxb-short", "npm_" + "z9Y8" * 10]
    text = json.dumps({"ids": ordinary})
    assert _payload(text) == text


@pytest.mark.parametrize("text, masked", [
    ("call +47 912 34 567 now", "call [redacted] now"),
    ('{"to": "+4791234567"}', '{"to": "[redacted]"}'),
    ("+44 20 7946 0958 or (+47) 91 23 45 67", "[redacted] or ([redacted]"),
    ("+1 (415) 555-0100", "[redacted]"),
    ("order 912 34 567, ref 4791234567, ORD-2026-0012345", "order 912 34 567, ref 4791234567, ORD-2026-0012345"),
    ("balance +1234567.50, change +12 345, id a+4791234567", "balance +1234567.50, change +12 345, id a+4791234567"),
])
def test_a_number_with_a_country_code_is_masked_however_it_is_grouped(text, masked):
    assert uncoil.build_redactor()(text) == masked


def test_off_keeps_only_the_names_of_tool_calls_from_any_source(requests_sent):
    client = make(capture_content=False, metadata={"toolCalls": [{"name": "lookup", "arguments": SECRET}], "team": "a"})
    client.ingest(runId="r1", spanType="llm_call")
    client.ingest(runId="r1", spanType="llm_call", metadata={"toolCalls": [{"id": "c1", "type": "function", "function": {"name": "f", "arguments": SECRET}}, {"name": "g", "args": {"q": SECRET}}, [SECRET]]})
    client.ingest(runId="r1", spanType="error", errorType=f"{SECRET} was not found")
    sent = spans(requests_sent, client)
    assert SECRET not in json.dumps(sent)
    assert [span["metadata"]["toolCalls"] for span in sent] == [[{"name": "lookup"}], [{"id": "c1", "type": "function"}, {"name": "g"}], [{"name": "lookup"}]]
    assert sent[0]["metadata"]["team"] == "a" and sent[2]["errorType"] == "Error"


def test_off_sends_no_feedback_value_that_can_hold_text(requests_sent):
    client = make(capture_content=False)
    client.feedback("t1", {"text": SECRET})
    client.feedback("t1", True)
    assert client.flush(30)
    assert [body["value"] for body in feedback_bodies(requests_sent)] == ["[not recorded]", True]


@pytest.mark.parametrize("content", [True, False])
def test_metadata_that_is_not_an_object_does_not_reach_the_caller_as_an_error(requests_sent, content):
    client = make(capture_content=content)
    uncoil.tool_call("t", "a", "b", 1, client=client, metadata="batch-7")
    uncoil.llm_call("a", "b", "m", 0, 1, client=client, metadata=["x"])
    sent = [span for span in spans(requests_sent, client) if span["spanType"] in ("tool_call", "llm_call")]
    assert len(sent) == 2 and all("a" == span["input"] for span in sent) is content


def test_redaction_rules_match_letters_outside_ascii_in_structured_text(requests_sent):
    client = make(redact={"patterns": ["Müller", "東京"]})
    client.ingest(runId="r1", spanType="llm_call", input=[{"role": "user", "content": "Müller in 東京 \ud83d"}], metadata={"toolCalls": [{"name": "f", "arguments": {"who": "Müller"}}]})
    span = spans(requests_sent, client)[0]
    assert span["input"] == '[{"role": "user", "content": "[redacted] in [redacted] \\ud83d"}]'
    assert span["metadata"]["toolCalls"] == [{"name": "f", "arguments": '{"who": "[redacted]"}'}]


def test_masking_long_unbroken_text_is_quick():
    import time
    redact = uncoil.build_redactor()
    started = time.perf_counter()
    for _ in range(20):
        redact("A" * 10_000)
    assert time.perf_counter() - started < 0.5  # over a second when the time grows with the square of the length


@pytest.mark.parametrize(
    "text, hidden",
    [
        ("제 번호 010 1234 5678로 전화 주세요", "5678"),
        ("カード4242 4242 4242 4242です", "4242"),
        ("to=alice@example.com+bob@example.org", "bob"),
        ("mail josé@example.com", "example.com"),
        ("card:\n4242 4242 4242 4242", "4242"),
        ("phone:\n+1 415 555 1234", "415"),
        ("my key\nsk-proj-abcdefghijklmnop1234", "abcdefgh"),
        ("header\nBearer abcdefghijklmnop1234", "abcdefgh"),
        ("id card\n12 4242424242424242", "4242424"),
        ("Payments:\n1 4242 4242 4242 4242", "4242"),
        ("Order\n1234 415 555 1234", "555"),
        ("card 4242 4242 4242 4242 12/27", "4242"),
        ("항목12 4242424242424242", "4242424"),
        ("Row\n7 378282246310005입니다", "378282"),
    ],
)
@pytest.mark.parametrize("wrap", ids=["text", "messages", "tool arguments"], argvalues=[lambda t: t, lambda t: [{"role": "user", "content": t}], lambda t: [{"arguments": json.dumps({"q": t})}]])
def test_masking_does_not_depend_on_what_stands_next_to_the_value(requests_sent, text, hidden, wrap):
    client = make()
    client.ingest(span_type="llm_call", input=wrap(text), latency_ms=1)
    sent = "".join(span.get("input") or "" for span in spans(requests_sent, client))
    assert "[redacted]" in sent
    assert hidden not in sent


def test_a_short_password_with_letters_outside_ascii_is_masked_in_structured_text(requests_sent):
    client = make()
    client.ingest(span_type="llm_call", input={"password": "비밀번호"}, latency_ms=1)
    (span,) = spans(requests_sent, client)[:1]
    assert json.loads(span["input"]) == {"password": "[redacted]"}


def test_a_password_in_tool_arguments_inside_a_message_list_is_masked(requests_sent):
    client = make()
    client.ingest(span_type="llm_call", input=[{"tool_calls": [{"arguments": json.dumps({"password": "hunter2222"})}]}], latency_ms=1)
    assert "hunter" not in spans(requests_sent, client)[0]["input"]


def test_own_rules_and_functions_see_each_text_once_and_in_the_form_they_were_written_for():
    escaped = json.dumps([{"content": "Herr Müller"}])
    assert "M" not in uncoil.build_redactor(fn=lambda text: text.replace("M\\u00fcller", "X"))(escaped)
    assert "M" not in uncoil.build_redactor(fn=lambda text: text.replace("Müller", "X"))(escaped)
    assert uncoil.build_redactor(patterns=["red"])("red car") == "[redacted] car"


def test_the_key_rules_stay_quick_on_a_long_text():
    text = "-eyJ" * 50_000
    start = time.monotonic()
    assert uncoil._redact(text) == text
    assert time.monotonic() - start < 2


@pytest.fixture
def app_switch(monkeypatch):
    """A key in the environment for the clients the SDK makes itself, and the setting of init() put back afterwards."""
    monkeypatch.setenv("UNCOIL_API_KEY", KEY)
    monkeypatch.setattr(uncoil, "_default_client", None)
    monkeypatch.setattr(uncoil, "_HAS_HTTPX", False)
    yield
    uncoil.uninit()
    uncoil.init(capture_content=True)
    uncoil.uninit()


def use_everything(older, made_before):
    """Text on every way out: both kinds of client, hand-written steps, tools, model calls, LangChain, errors, feedback, scores."""
    from langchain_core.runnables import RunnableLambda
    ask = dict(model="test-model", messages=[dict(role="user", content=SECRET)])
    model = OpenAI(api_key="test", http_client=httpx.Client(transport=transport(CHAT)))
    streaming = OpenAI(api_key="test", http_client=httpx.Client(transport=streaming_transport(chat_events())))
    failing = OpenAI(api_key="test", max_retries=0, http_client=httpx.Client(transport=transport(dict(error=dict(message=SECRET)), 400)))

    @uncoil.observe(type="tool")
    def search(query): return query

    @uncoil.trace_agent(name="made-after")
    def agent(question):
        with uncoil.span("lookup", type="tool", input=SECRET) as step: step.set_output(SECRET)
        uncoil.llm_call(SECRET, SECRET, "m", 0, 1)
        uncoil.tool_call("t", SECRET, SECRET, 1)
        search(SECRET)
        trace_tools({"find": lambda q: q})["find"](SECRET)
        model.chat.completions.create(**ask)
        list(streaming.chat.completions.create(stream=True, **ask))
        with pytest.raises(Exception): failing.chat.completions.create(**ask)
        RunnableLambda(lambda q: q).invoke(SECRET)
        return question

    @uncoil.trace_agent(name="failing")
    def broken(): raise ValueError(SECRET)

    made_before(SECRET)
    agent(SECRET)
    with pytest.raises(ValueError): broken()
    older.feedback("t1", SECRET, comment=SECRET)
    older.score("t1", "accuracy", 0.9, comment=SECRET)
    older.ingest(runId="r1", spanType="llm_call", input=SECRET, output=SECRET, metadata={"toolCalls": [{"name": "f", "arguments": SECRET}]})
    uncoil.flush()
    assert older.flush(30)


@pytest.mark.parametrize("options", [dict(capture_content=False), dict(capture_content="false"), {}])
def test_capture_content_in_init_covers_everything_the_sdk_sends(requests_sent, app_switch, options):
    older = make(capture_all_text=True)

    @uncoil.trace_agent(client=make(capture_all_text=True), name="made-before")
    def made_before(question): return question

    uncoil.init(**options)
    use_everything(older, made_before)
    steps = [body for url, body in requests_sent if url.endswith("/api/ingest")]
    with_text = [body for _, body in requests_sent if SECRET in json.dumps(body, default=str)]
    assert {"made-before", "made-after", "failing", "lookup", "search", "find"} <= {s.get("toolName") for s in steps}
    if options:
        assert not with_text
        assert all(s["metadata"]["contentRecorded"] is False for s in steps)
    else:
        assert len(with_text) > 10  # the same calls do send text without the setting


def test_content_stays_off_after_uninit_and_a_later_init(requests_sent, app_switch):
    client = make()

    def sends_text():
        requests_sent.clear()
        client.ingest(runId="r1", spanType="llm_call", input=SECRET)
        return SECRET in json.dumps(spans(requests_sent, client))

    uncoil.init(capture_content=False)
    assert not sends_text()
    uncoil.uninit()
    uncoil.init()
    assert not sends_text()
    uncoil.init(capture_content=True)
    assert sends_text()


@pytest.mark.parametrize("off", [False, "false"])
def test_capture_content_on_one_wrapped_client_covers_its_calls(requests_sent, off):
    client = make()
    raw = OpenAI(api_key="test", http_client=httpx.Client(transport=transport(CHAT)))
    uncoil.wrap_openai(raw, client=client, capture_content=off).chat.completions.create(model="test-model", messages=[dict(role="user", content=SECRET)])
    sent = json.dumps(spans(requests_sent, client))
    assert "test-model" in sent and SECRET not in sent and "hello" not in sent


@pytest.mark.parametrize("value, masked", [
    ("Ask\nbob@example.test or call\n+1 (555) 123-4567", "Ask\n[redacted] or call\n[redacted]"),
    ("caf\u00e9@example.test, \u8054\u7cfbbob@example.test", "[redacted], \u8054\u7cfb[redacted]"),
    ("C:\\bob@example.test", "C:\\[redacted]"),
    ("\u0438\u0432\u0430\u043d@example.test", "[redacted]"),
    (4111111111111111, "[redacted]"),
    # Two lines of a table, which are no phone number together.
    ("10 200\n300 4000\t5000", "10 200\n300 4000\t5000"),
])
def test_json_stays_json_when_a_value_in_it_is_masked(value, masked):
    redact = uncoil.build_redactor()
    assert json.loads(redact(json.dumps({"a": value, "\u00e9": [value]}))) == {"a": masked, "\u00e9": [masked]}
    # The arguments of a model's tool call are JSON in JSON.
    nested = json.loads(redact(json.dumps({"arguments": json.dumps({"a": value})})))
    assert json.loads(nested["arguments"]) == {"a": masked}


def test_json_stays_json_when_a_secret_is_a_number():
    from uncoil import _payload
    value = {"token": 12345678, "secret": [12345678], "arguments": json.dumps({"password": 12345678}), "n": 1}
    masked = json.loads(_payload(value))
    assert json.loads(masked.pop("arguments")) == {"password": "[redacted]"}
    assert masked == {"token": "[redacted]", "secret": ["[redacted]"], "n": 1}


@pytest.mark.parametrize("indent", [None, 2, "\t"])
@pytest.mark.parametrize("secret", [12345678, None, True, [12345678], [[[[[[]]]]]], {"a": 1}])
def test_indented_json_in_json_stays_json(secret, indent):
    from uncoil import _payload
    text = _payload({"arguments": json.dumps({"user": "a", "password": secret}, indent=indent)})
    assert json.loads(json.loads(text)["arguments"])["user"] == "a"
    assert isinstance(secret, list) or "12345678" not in text


def test_values_that_are_not_masked_keep_their_exact_text():
    text = '{ "id": 12345678901234567890, "n": 1.50e3, "s": "a\\/\\u00e9 1", "e": "a@example.test" }'
    assert uncoil.build_redactor()(text) == text.replace("a@example.test", "[redacted]")


def test_masking_does_not_make_text_longer_by_escaping_its_letters():
    redact = uncoil.build_redactor()
    text = json.dumps({"text": "\u5ba2\u6237 a@example.test"}, ensure_ascii=False)
    assert redact(text) == text.replace("a@example.test", "[redacted]")
    half = '{"text": "\u5ba2 \\ud800 a@example.test"}'
    assert redact(half) == half.replace("a@example.test", "[redacted]")


def test_an_email_with_a_name_in_other_letters_is_masked_and_hides_no_phone():
    redact = uncoil.build_redactor(replacement="HIDDEN")
    assert redact("\u8bf7\uff0c\u7528\u6237@example.test ok") == "\u8bf7\uff0cHIDDEN ok"
    assert "5551234567" not in redact("\u6253+15551234567\u6216\u7528\u6237@example.test")


@pytest.mark.parametrize("name", ["cookie", "authorization", "credential"])
def test_an_id_behind_a_secret_name_in_json_is_masked_as_in_text(name):
    identifier = "12345678-1234-4234-8234-123456789012"
    redact = uncoil.build_redactor()
    assert identifier not in redact(f"{name}: {identifier}")
    for text in (json.dumps({name: identifier}), json.dumps({"arguments": json.dumps({name: identifier})})):
        assert identifier not in redact(text)
    assert identifier in redact(json.dumps({"id": identifier}))
