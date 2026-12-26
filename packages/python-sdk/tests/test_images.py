import base64
import json
import random
import pytest
import uncoil
from uncoil import UncoilClient
from uncoil.images import MAX_IMAGE_CHARS, MAX_IMAGES_PER_SPAN, extract_images, hide_image_data

KEY = "uncoil_sk_live_eu_abcdefghijklmnop"
PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="


@pytest.fixture
def requests_sent(monkeypatch):
    sent = []
    monkeypatch.setattr("uncoil._requests_fallback.post", lambda url, **kw: sent.append((url, kw["json"])))
    monkeypatch.delenv("UNCOIL_CAPTURE_CONTENT", raising=False)
    monkeypatch.delenv("UNCOIL_CAPTURE_IMAGES", raising=False)
    return sent


def make(**options):
    client = UncoilClient(api_key=KEY, project_id="proj_1", **options)
    client._http = None
    return client


def send(sent, client, data):
    with uncoil.span("look", input=data, client=client):
        pass
    assert client.flush(30)
    return [body for url, body in sent if url.endswith("/api/ingest")][0]


MESSAGES = [{"role": "user", "content": [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": PNG}}]}]


def test_extracts_anthropic_openai_and_gemini_images_without_touching_the_original():
    data = [
        {"role": "user", "content": [
            {"type": "text", "text": "what is this?"},
            {"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": PNG}},
            {"type": "image_url", "image_url": {"url": f"data:image/jpeg;base64,{PNG}"}},
            {"type": "image_url", "image_url": "https://example.com/cat.png"},
        ]},
        {"role": "user", "parts": [{"inlineData": {"mimeType": "image/webp", "data": PNG}}]},
    ]
    value, images = extract_images(data)
    assert [i["mediaType"] for i in images] == ["image/png", "image/jpeg", "image/webp"]
    text = json.dumps(value)
    assert PNG not in text and "uncoil-image:0" in text and "uncoil-image:2" in text
    assert "https://example.com/cat.png" in text
    assert PNG in json.dumps(data)


def test_extracts_gemini_python_spelling_without_touching_the_original():
    data = [{"role": "user", "parts": [{"inline_data": {"mime_type": "image/png", "data": PNG}}]}]
    value, images = extract_images(data)
    assert images == [{"kind": "image", "bytes": len(PNG), "mediaType": "image/png", "data": PNG}]
    assert value == [{"role": "user", "parts": [{"inline_data": {"mime_type": "image/png", "data": "uncoil-image:0"}}]}]
    assert data[0]["parts"][0]["inline_data"]["data"] == PNG


def test_oversized_images_send_only_their_size_and_the_count_is_capped():
    big = "A" * (MAX_IMAGE_CHARS + 1)
    parts = [{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": PNG}}] * (MAX_IMAGES_PER_SPAN + 2)
    _, images = extract_images([{"type": "image", "source": {"type": "base64", "media_type": "image/png", "data": big}}, *parts])
    assert images[0]["omitted"] == "too_large" and images[0]["bytes"] == len(big) and "data" not in images[0]
    assert len([i for i in images if "data" in i]) == MAX_IMAGES_PER_SPAN
    assert images[-1]["omitted"] == "too_many"


def test_span_carries_the_image_as_an_attachment_when_image_capture_is_on(requests_sent):
    body = send(requests_sent, make(capture_images=True), MESSAGES)
    assert body["attachments"] == [{"kind": "image", "bytes": len(PNG), "mediaType": "image/png", "data": PNG}]
    assert PNG not in body["input"]


def test_by_default_and_with_content_off_no_pixels_are_sent(requests_sent):
    body = send(requests_sent, make(), MESSAGES)
    assert body["attachments"][0]["omitted"] == "disabled"
    assert PNG not in json.dumps(body)
    requests_sent.clear()
    body = send(requests_sent, make(capture_content=False), MESSAGES)
    assert "attachments" not in body
    assert PNG not in json.dumps(body)


@pytest.mark.parametrize("value, omitted", [("true", None), ("1", None), ("off", "disabled"), ("maybe", "disabled")])
def test_env_switch(requests_sent, monkeypatch, value, omitted):
    monkeypatch.setenv("UNCOIL_CAPTURE_IMAGES", value)
    body = send(requests_sent, make(), MESSAGES)
    assert body["attachments"][0].get("omitted") == omitted


class Part:
    def __init__(self, blob):
        self.blob = blob

    def __repr__(self):
        return f"Part(blob={self.blob!r})"


@pytest.mark.parametrize("value", [
    {"type": "image", "source_type": "base64", "mime_type": "image/png", "data": PNG},
    {"content": [{"type": "image", "mimeType": "image/png", "data": PNG}]},
    {"inline_data": {"mime_type": "image/png", "data": base64.b64decode(PNG)}},
    base64.b64decode(PNG),
    list(base64.b64decode(PNG)),
    Part(PNG),
    Part(base64.b64decode(PNG)),
    json.dumps([{"image": PNG}, {"image": f"data:image/png;base64,{PNG}"}]),
    f"![chart](data:image/png;base64,{PNG}) is up 4%",
], ids=["langchain", "mcp", "gemini bytes", "bytes", "byte list", "object", "object with bytes", "json text", "image in a text"])
def test_no_image_data_in_input_or_output_by_default(requests_sent, value):
    client = make()
    with uncoil.span("look", input={"note": "kept", "value": value}, client=client) as step:
        step.set_output(value) if hasattr(step, "set_output") else step.update(output=value)
    assert client.flush(30)
    body = requests_sent[0][1]
    for text in (body["input"], body["output"]):
        assert "[image not sent]" in text
        assert PNG[:24] not in text and "x89PNG" not in text and "IHDR" not in text and "137, 80" not in text
    assert "kept" in body["input"]


def test_common_image_files_are_recognised_and_other_text_is_left_alone():
    def file(head):
        return base64.b64encode(head + bytes((i * 37) % 251 for i in range(90))).decode()
    for head in (b"\xff\xd8\xff\xe0", b"GIF89a", b"RIFF\t\x08\x07\x06WEBPVP8 ", b"\0\0\0 ftypavif", b"\0\0\0\x18ftypheic", b"II*\0", b"BM\t\x08\x07\0\0\0\0\0"):
        assert hide_image_data(f'"{file(head)}"') == '"[image not sent]"'
    wrapped = base64.encodebytes(b"\xff\xd8\xff\xe0" + bytes(range(150))).decode()
    assert wrapped[:40] not in hide_image_data(json.dumps(wrapped))
    for text in ("see /9j/ and https://example.com/a.png", '{"ids": [137, 80, 12]}', file(b"%PDF-1.7"), "x" * 5000):
        assert hide_image_data(text) == text


def picture(size, head=b"\x89PNG\r\n\x1a\n"):
    return head + random.Random(size).randbytes(size) if hasattr(random.Random, "randbytes") else head + bytes(random.Random(size).choices(range(256), k=size))


def left_over(text, raw):
    """Whether a piece of the image is still in the text, in any of the ways it can be written."""
    encoded = base64.b64encode(raw).decode()
    ways = (encoded, encoded.replace("/", "\\/"), raw.hex(), ", ".join(map(str, raw)), repr(raw), json.dumps(repr(raw)), json.dumps(encoded.replace("/", "\\/")))
    return [way[at:at + 24] for way in ways for at in range(24, min(len(way), 9000) - 24, 24) if way[at:at + 24] in text]


@pytest.mark.parametrize("size", [100, 3000, 20000])
@pytest.mark.parametrize("wrap", [
    lambda raw: raw,
    lambda raw: bytearray(raw),
    lambda raw: {"inline_data": {"mime_type": "image/png", "data": raw}},
    lambda raw: Part(raw),
    lambda raw: json.dumps({"part": repr(raw)}),
    lambda raw: "data:image/png;base64," + base64.encodebytes(raw).decode(),
    lambda raw: json.dumps({"url": "data:image/png;base64," + base64.encodebytes(raw).decode()}),
    lambda raw: json.dumps(base64.b64encode(raw).decode()).replace("/", "\\/"),
    lambda raw: json.dumps(list(raw), indent=2),
    lambda raw: [base64.b64encode(raw).decode()[at:at + 76] for at in range(0, len(raw), 76)],
    lambda raw: raw.hex(),
    lambda raw: {"type": "image", "mime_type": "image/x-icon", "data": base64.b64encode(b"\0\0\1\0" + raw).decode()},
    lambda raw: b"\x07" + raw,
], ids=["bytes", "bytearray", "gemini", "object", "json with bytes text", "wrapped data uri", "json wrapped data uri", "escaped slashes", "pretty byte list", "pieces", "hex", "unknown file type", "unknown bytes"])
def test_no_piece_of_a_real_image_is_left(requests_sent, request, wrap, size):
    raw = picture(size)
    client = make()
    client.ingest(spanType="tool", toolName="look", runId="run_1", input={"value": wrap(raw), "note": "kept"}, output=wrap(raw),
                  errorMessage=f"400 bad image {wrap(raw)}", metadata={"seen": wrap(raw), "count": 3}, attachments=[{"kind": "image", "bytes": 4, "data": "AAAA"}])
    assert client.flush(30)
    body = requests_sent[0][1]
    assert json.loads(body["input"])["note"] == "kept"
    assert body["metadata"]["count"] == 3
    assert body["attachments"] == [{"kind": "image", "bytes": 4, "omitted": "disabled"}]
    # In a plain sentence nothing shows that bytes of an unknown type are an image.
    for name in ("input", "output") if "unknown" in request.node.name else ("input", "output", "errorMessage"):
        assert "not sent]" in body[name] and left_over(body[name], raw) == []
    assert left_over(json.dumps(body["metadata"]), raw) == []


def test_svg_and_url_encoded_images_are_left_out():
    svg = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width=\"9\"><path d='M0 0h9'/></svg>"
    assert hide_image_data(f"see {svg} now") == "see [image not sent] now"
    assert hide_image_data(f"url=data%3Aimage%2Fpng%3Bbase64%2C{PNG.replace('/', '%2F')}&x=1") == "url=[image not sent]&x=1"


def test_text_and_data_around_images_stay_as_they_are(requests_sent):
    code = 'Review:\nif data.startswith(b"GIF89a") or data[:4] == b\'\\x89PNG\':\n    pass\nIMPORTANT: also fix the login bug.'
    value = {"messages": [{"role": "user", "content": code}, {"role": "tool", "content": "fine", "mime_type": "image/png", "data": "s3://bucket/" + "a" * 120}],
             "vector": [0.25] * 60, "ids": list(range(137, 200)), "raw": b"plain text", "deep": {"a": [1, None, True, ("x", 2)]}}
    client = make()
    client.ingest(spanType="tool", toolName="look", runId="run_1", input=value, output=code, metadata={"value": value["deep"], "text": code})
    assert client.flush(30)
    body = requests_sent[0][1]
    assert json.loads(body["input"]) == json.loads(json.dumps(value, default=str))
    assert body["output"] == code
    assert body["metadata"]["text"] == code and json.loads(json.dumps(body["metadata"]["value"])) == {"a": [1, None, True, ["x", 2]]}


def test_a_circular_value_with_two_ways_round_is_still_quick(requests_sent):
    value = {"image": PNG}
    value["a"] = value["b"] = value
    body = send(requests_sent, make(), value)
    assert "[image not sent]" in body["input"] and PNG[:24] not in body["input"]


def test_json_text_stays_valid_when_a_byte_list_in_it_is_left_out():
    raw = list(picture(300))
    for indent in (None, 2):
        inner = json.dumps({"b": raw, "after": 1}, indent=indent)
        assert json.loads(hide_image_data(inner)) == {"b": ["[image not sent]"], "after": 1}
        twice = json.loads(hide_image_data(json.dumps({"text": inner, "list": json.dumps(raw)})))
        assert json.loads(twice["text"])["after"] == 1 and json.loads(twice["list"]) == ["[image not sent]"]


def test_metadata_with_an_object_that_cannot_be_printed_does_not_break_the_call(requests_sent):
    class Detached:
        def __repr__(self):
            raise RuntimeError("not bound to a session")

    client = make(metadata={"team": Detached()})
    with uncoil.span("look", metadata={"user": Detached(), "nested": {"user": Detached()}, "count": 3}, client=client):
        result = "app result"
    assert result == "app result" and client.flush(30)
    assert requests_sent[0][1]["metadata"]["count"] == 3
    assert requests_sent[0][1]["metadata"]["user"] == "[Detached could not be read]"
