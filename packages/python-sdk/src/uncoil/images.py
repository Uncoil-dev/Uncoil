"""Pulls inline images out of a prompt so the trace viewer can show them.

Image data moves into span attachments and the prompt keeps a short ``uncoil-image:<n>`` reference, so the input text stays readable and small.
Images over the size limits are replaced by a note with their size and are never sent.
"""
import re
from typing import Any, Dict, List, Optional, Tuple

MAX_IMAGE_CHARS = 150_000
MAX_IMAGES_PER_SPAN = 4
MAX_IMAGE_TOTAL_CHARS = 400_000
IMAGE_REF_PREFIX = "uncoil-image:"
_MAX_DEPTH = 8
IMAGE_NOTE = "[image not sent]"
_MIN_TEXT = 24

_GAP = r"(?:\s|\\{1,4}[nrt]){0,40}"


def _list(*numbers: int) -> str:
    return f"{_GAP},{_GAP}".join(str(number) for number in numbers)


# How image data starts in a text, what it goes on with, what closes it and how long it must be to count.
_BASE64_RUN = re.compile(r"(?:[\w+/=%-]|\\{1,4}/)+", re.ASCII)
# The next line of wrapped base64, or the next text in a list of base64 pieces.
_BASE64_NEXT = re.compile(r"""(?:\\{1,4}[nr]|[\r\n])(?:\\{1,4}[nrt]|\s){0,200}(?=[\w+/=%-]{20})|\\{0,4}["']\s{0,20},\s{0,20}\\{0,4}["'](?=[\w+/=-]{60})""", re.ASCII)
_SHAPES = (
    (re.compile(r"data(?::|%3a)image(?:\\{0,4}/|%2f)[\w.+-]{1,40}(?:%2b[\w.+-]{1,40})?(?:(?:;|%3b)(?:[\w.+-]|=|%3d){1,60}?){0,4}(?:,|%2c)", re.IGNORECASE | re.ASCII), _BASE64_RUN, _BASE64_NEXT, "", 1),
    # PNG, JPEG, GIF, WebP, AVIF and HEIC, TIFF, BMP
    (re.compile(r"iVBORw0KGg|(?:\\{0,4}/|_)9j(?:\\{0,4}/|_)|R0lGOD|UklGR[\w+/-]{6}XRUJQ|AAAA[\w+/-]GZ0eXB[\w+/-]{4}|SUkqA|TU0AK|Qk[\w+/-]{6}AAAA", re.ASCII), _BASE64_RUN, _BASE64_NEXT, "", 40),
    (re.compile(r"\[" + _GAP + "(?:" + "|".join((_list(137, 80, 78, 71), _list(255, 216, 255), _list(71, 73, 70, 56), _list(82, 73, 70, 70))) + r")(?=\D)", re.ASCII), re.compile(r"(?:[\d,\s]|\\{1,4}[nrt])+", re.ASCII), None, "]", 40),
    (re.compile("89504e470d0a1a0a|ffd8ff[cde][0-9a-f]|474946383[79]61|52494646[0-9a-f]{8}57454250", re.IGNORECASE), re.compile("[0-9a-f]+", re.IGNORECASE), None, "", 100),
)
_LAST_QUOTE = re.compile(r'(?<!\\)(\\{0,16})"([^"\\]*)$')
_SVG_START = re.compile(r"\s*(?:<|%3c)", re.IGNORECASE)
_SVG_END = re.compile(r"<\\{0,4}/svg>|%3c(?:/|%2f)svg(?:>|%3e)", re.IGNORECASE)
_BYTES_TEXT = re.compile(r"""b(\\{0,8})(['"])(?=\\{1,8}x89PNG|\\{1,8}xff\\{1,8}xd8\\{1,8}xff|GIF8|RIFF)""")
_FIRST_ESCAPE = re.compile(r"(\\{1,8})x[0-9a-f]{2}")
_QUOTE = re.compile("['\"]")
_DATA_KEYS = ("data", "image", "blob", "base64", "b64_json", "bytes", "file_data")
_MIME_KEYS = ("mimeType", "mime_type", "mediaType", "media_type", "contentType", "content_type")
_ADDRESS = re.compile(r"[a-z][\w+.-]{1,20}://|uncoil-image:", re.IGNORECASE)
_PIECE = re.compile(r"[\w+/=-]{20}[\w+/=\s-]*", re.ASCII)
_DATA_URI = re.compile(r"^data:(image/[a-z0-9.+-]+);base64,(.*)$", re.IGNORECASE | re.DOTALL)


def extract_images(value: Any, keep: bool = True) -> Tuple[Any, List[Dict[str, Any]]]:
    """Return a copy of ``value`` with inline image data replaced by references, and the matching attachments."""
    images: List[Dict[str, Any]] = []
    state = {"total": 0, "kept": 0}

    def add(media_type: Optional[str], data: str) -> str:
        size = len(data)
        index = len(images)
        omitted = None
        if not keep:
            omitted = "disabled"
        elif size > MAX_IMAGE_CHARS:
            omitted = "too_large"
        elif state["kept"] >= MAX_IMAGES_PER_SPAN or state["total"] + size > MAX_IMAGE_TOTAL_CHARS:
            omitted = "too_many"
        item: Dict[str, Any] = {"kind": "image", "bytes": size}
        if media_type:
            item["mediaType"] = media_type
        if omitted:
            item["omitted"] = omitted
        else:
            item["data"] = data
            state["total"] += size
            state["kept"] += 1
        images.append(item)
        return f"{IMAGE_REF_PREFIX}{index}"

    def walk(node: Any, depth: int, seen: set) -> Any:
        if depth > _MAX_DEPTH:
            return node
        if isinstance(node, (list, tuple)):
            if id(node) in seen:
                return node
            seen = seen | {id(node)}
            return [walk(item, depth + 1, seen) for item in node]
        if not isinstance(node, dict) or id(node) in seen:
            return node
        seen = seen | {id(node)}
        out = dict(node)
        source = node.get("source")
        if _is(node.get("type"), "image") and isinstance(source, dict) and source.get("type") == "base64" and isinstance(source.get("data"), str):
            out["source"] = {**source, "data": add(_str(source.get("media_type")), source["data"])}
            return out
        for key, mime_key in (("inlineData", "mimeType"), ("inline_data", "mime_type")):
            inline = node.get(key)
            if isinstance(inline, dict) and isinstance(inline.get("data"), str) and (_str(inline.get(mime_key)) or "").lower().startswith("image/"):
                out[key] = {**inline, "data": add(_str(inline.get(mime_key)), inline["data"])}
                return out
        if _is(node.get("type"), "image_url", "input_image"):
            field = node.get("image_url")
            if isinstance(field, str):
                match = _DATA_URI.match(field)
                if match:
                    out["image_url"] = add(match.group(1), match.group(2))
                return out
            if isinstance(field, dict) and isinstance(field.get("url"), str):
                match = _DATA_URI.match(field["url"])
                if match:
                    out["image_url"] = {**field, "url": add(match.group(1), match.group(2))}
                return out
        return {key: walk(child, depth + 1, seen) for key, child in node.items()}

    return walk(value, 0, set()), images


def hide_image_data(text: str) -> str:
    """Replace image data inside a text with a short note. Known file types are recognised by how they start."""
    if len(text) < _MIN_TEXT:
        return text
    for head, run, following, close, shortest in _SHAPES:
        parts: List[str] = []
        last = position = 0
        svg_ends = True
        while True:
            match = head.search(text, position)
            if not match:
                break
            start = position = end = match.end()
            if svg_ends and "svg" in match.group().lower() and _SVG_START.match(text, start, start + 20):
                closing = _SVG_END.search(text, start)
                svg_ends = closing is not None
                end = closing.end() if closing else end
            while True:
                more = run.match(text, end) or (following.match(text, end) if following else None)
                if not more:
                    break
                end = more.end()
            if end - start < shortest:
                continue
            note = IMAGE_NOTE
            if close:
                # Keep the brackets and quote the note like the text around it, so JSON stays valid.
                quote = _json_quote(text, match.start())
                note = match.group()[0] + quote + IMAGE_NOTE + quote
            parts += (text[last:match.start()], note)
            last = position = end
        if parts:
            text = "".join(parts) + text[last:]
    return _hide_bytes_text(text)


def _json_quote(text: str, at: int) -> str:
    """The quote mark that JSON uses at this place, with the backslashes it has when the JSON is inside other JSON."""
    before = _LAST_QUOTE.search(text[max(0, at - 200):at])
    if not before:
        return '"'
    level = len(before.group(1))
    # Right after an opening quote the list is the start of a text, so its own quotes are one level deeper.
    return "\\" * (level * 2 + 1 if not before.group(2).strip() else level) + '"'


def _hide_bytes_text(text: str) -> str:
    """Replace the text of a bytes value that holds an image, such as ``b'\\x89PNG...'`` in the repr of an object."""
    parts: List[str] = []
    last = position = 0
    while True:
        match = _BYTES_TEXT.search(text, position)
        if not match:
            break
        position = match.end()
        end = _bytes_text_end(text, match)
        if end - match.start() < 40:
            continue
        parts += (text[last:match.start()], IMAGE_NOTE)
        last = position = end
    return "".join(parts) + text[last:] if parts else text


def _bytes_text_end(text: str, opening: "re.Match[str]") -> int:
    outer, quote = len(opening.group(1)), opening.group(2)
    escape = _FIRST_ESCAPE.search(text, opening.end(), opening.end() + 200)
    level = len(escape.group(1)) if escape else 1  # backslashes that stand for one: 1 in plain text, 2 inside JSON
    for match in _QUOTE.finditer(text, opening.end()):
        at = match.start()
        before = 0
        while before < 64 and text[at - 1 - before] == "\\":
            before += 1
        if match.group() != quote:
            if quote == "'" and level > 1 and before % 2 == 0:
                return at  # the JSON text around it ends here
        elif quote == "'":
            if (before // level) % 2 == 0:
                return at + 1
        else:
            return at if before < outer else at + 1
    return len(text)


def _is_image_start(data: Any) -> bool:
    first = list(data[:9])
    return first[:4] in ([137, 80, 78, 71], [71, 73, 70, 56]) or first[:3] == [255, 216, 255] or (first[:4] == [82, 73, 70, 70] and first[8:] == [87])


def is_image_list(value: Any) -> bool:
    """Whether the value is the bytes of a picture, as a list of numbers."""
    return isinstance(value, (list, tuple)) and len(value) >= 40 and all(type(item) in (int, float) for item in value[:9]) and _is_image_start(value)


def _bytes_note(data: Any) -> str:
    data = bytes(data)
    if _is_image_start(data):
        return IMAGE_NOTE
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return f"[{len(data)} bytes not sent]"
    return str(data)


# LlamaIndex's replies that can still hold the stream of their answer.
_STREAMED_REPLIES = ("StreamingResponse", "AsyncStreamingResponse", "StreamingAgentChatResponse")


def streamed_reply(value: Any) -> Optional[str]:
    """The text a LlamaIndex streaming reply has collected, or a note, and None for any other value. Such a reply must not meet
    ``str()``: that reads the stream, and then the caller gets none of its pieces and none of its errors."""
    if not any(kind.__name__ in _STREAMED_REPLIES and kind.__module__.startswith("llama_index.") for kind in type(value).__mro__):
        return None
    return getattr(value, "response_txt", None) or getattr(value, "response", None) or "[streamed answer not read]"


def without_images(value: Any, inside_of: Tuple[int, ...] = ()) -> Any:
    """Return ``value`` ready for ``json.dumps`` with image data left out, whatever object it came in."""
    if isinstance(value, str):
        return hide_image_data(value)
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, (bytes, bytearray, memoryview)):
        return hide_image_data(_bytes_note(value))
    if not isinstance(value, (dict, list, tuple)):
        reply = streamed_reply(value)
        return hide_image_data(str(value) if reply is None else reply)
    if id(value) in inside_of:
        raise ValueError("circular reference")
    inside_of += (id(value),)
    if isinstance(value, dict):
        is_image = _is(value.get("type"), "image") or any(isinstance(value.get(name), str) and value[name].lower().startswith("image/") for name in _MIME_KEYS)
        return {key: IMAGE_NOTE if is_image and key in _DATA_KEYS and isinstance(child, str) and len(child) >= 100 and not _ADDRESS.match(child) else without_images(child, inside_of) for key, child in value.items()}
    if value and type(value[0]) in (int, float) and all(type(item) in (int, float) for item in value):
        return IMAGE_NOTE if len(value) >= 40 and _is_image_start(value) else value
    out = []
    in_pieces = False  # an image cut into a list of base64 pieces: only the first piece shows what it is
    for item in value:
        if isinstance(item, str):
            clean = IMAGE_NOTE if in_pieces and _PIECE.fullmatch(item) else hide_image_data(item)
            in_pieces = clean != item and clean.endswith(IMAGE_NOTE)
        else:
            clean, in_pieces = without_images(item, inside_of), False
        out.append(clean)
    return out


def _is(value: Any, *names: str) -> bool:
    """Only compares text: comparing an array of numpy or pandas gives no yes or no."""
    return isinstance(value, str) and value in names


def _str(value: Any) -> Optional[str]:
    return value if isinstance(value, str) else None


def without_image_data(attachments: Any) -> List[Any]:
    """The attachments with their pictures left out, for when capture_images is off."""
    return [{**{k: v for k, v in item.items() if k != "data"}, "omitted": "disabled"} if isinstance(item, dict) and "data" in item else item for item in attachments]
