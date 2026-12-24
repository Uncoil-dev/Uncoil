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
_LINE_BREAK = r"(?:\\{1,4}[nr]|\s)"
# Image data in serialised text, whatever object it came in. Known file types are recognised by how they start, as base64 or as bytes.
_IMAGE_TEXT = (
    re.compile(r"""data:image/[\w.+-]{1,40}(?:;[\w=.+-]{1,60}){0,4},[^\s"'\\<>]+""", re.IGNORECASE | re.ASCII),
    # PNG, JPEG, GIF, WebP, AVIF and HEIC, TIFF, BMP
    re.compile(r"(?:iVBORw0KGgo|[/_]9j[/_]|R0lGOD|UklGR[\w+/-]{6}XRUJQ|AAAA[\w+/-]GZ0eXB[\w+/-]{4}|SUkqA|TU0AK|Qk[\w+/-]{6}AAAA)[\w+/=-]{40,}(?:" + _LINE_BREAK + r"+[\w+/=-]{20,})*", re.ASCII),
    # The text of a bytes value, up to its closing quote.
    re.compile(r"""b\\*(['"])(?:\\+x89PNG|\\+xff\\+xd8\\+xff|GIF8|RIFF.{4,16}WEBP)(?:\\.|(?!\1)[^\\])*(?:\1|$)""", re.DOTALL),
    re.compile(r"\[(?:137, ?80, ?78, ?71|255, ?216, ?255|71, ?73, ?70, ?56|82, ?73, ?70, ?70, ?\d+, ?\d+, ?\d+, ?\d+, ?87, ?69, ?66, ?80),[\d, ]+\]?"),
)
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
        if node.get("type") == "image" and isinstance(source, dict) and source.get("type") == "base64" and isinstance(source.get("data"), str):
            out["source"] = {**source, "data": add(_str(source.get("media_type")), source["data"])}
            return out
        inline = node.get("inlineData")
        if isinstance(inline, dict) and isinstance(inline.get("data"), str) and str(inline.get("mimeType") or "").lower().startswith("image/"):
            out["inlineData"] = {**inline, "data": add(_str(inline.get("mimeType")), inline["data"])}
            return out
        if node.get("type") in ("image_url", "input_image"):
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
    """Replace the image data in a serialised input or output, for when image capture is off."""
    for pattern in _IMAGE_TEXT:
        text = pattern.sub("[image not sent]", text)
    return text


def _str(value: Any) -> Optional[str]:
    return value if isinstance(value, str) else None
