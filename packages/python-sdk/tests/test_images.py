import json
import pytest
import uncoil
from uncoil import UncoilClient
from uncoil.images import MAX_IMAGE_CHARS, MAX_IMAGES_PER_SPAN, extract_images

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


def test_span_carries_the_image_as_an_attachment(requests_sent):
    body = send(requests_sent, make(), MESSAGES)
    assert body["attachments"] == [{"kind": "image", "bytes": len(PNG), "mediaType": "image/png", "data": PNG}]
    assert PNG not in body["input"]


def test_capture_images_off_and_content_off_send_no_pixels(requests_sent):
    body = send(requests_sent, make(capture_images=False), MESSAGES)
    assert body["attachments"][0]["omitted"] == "disabled"
    assert PNG not in json.dumps(body)
    requests_sent.clear()
    body = send(requests_sent, make(capture_content=False), MESSAGES)
    assert "attachments" not in body
    assert PNG not in json.dumps(body)


def test_env_switch(requests_sent, monkeypatch):
    monkeypatch.setenv("UNCOIL_CAPTURE_IMAGES", "off")
    body = send(requests_sent, make(), MESSAGES)
    assert body["attachments"][0]["omitted"] == "disabled"
