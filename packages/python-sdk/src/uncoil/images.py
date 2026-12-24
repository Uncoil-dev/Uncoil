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
        for key, mime_key in (("inlineData", "mimeType"), ("inline_data", "mime_type")):
            inline = node.get(key)
            if isinstance(inline, dict) and isinstance(inline.get("data"), str) and str(inline.get(mime_key) or "").lower().startswith("image/"):
                out[key] = {**inline, "data": add(_str(inline.get(mime_key)), inline["data"])}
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


def _str(value: Any) -> Optional[str]:
    return value if isinstance(value, str) else None
