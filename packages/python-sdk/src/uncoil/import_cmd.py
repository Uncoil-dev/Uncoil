"""`uncoil import <file>`: sends each row of a gateway log export (the default) or a provider usage CSV to Uncoil as one run, so older requests and spend show up next to new traces."""

import argparse
import csv
import hashlib
import http.client
import io
import json
import math
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from typing import Any, Dict, Iterator, List, Optional, Tuple

from .doctor import REGION_HOSTS, _key_region
from .privacy import resolve_capture_content, strip_span_content

Row = Dict[str, Any]


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    """Keeps the API key from following a redirect to another host; a redirect counts as a failed row."""

    def redirect_request(self, *args: Any, **kwargs: Any) -> None:
        return None


_open = urllib.request.build_opener(_NoRedirect).open


def _parse_csv(text: str) -> List[Row]:
    """Reads CSV text with a header row into dicts; blank rows are ignored."""
    rows = [r for r in csv.reader(io.StringIO(text)) if any(cell != "" for cell in r)] or [[]]
    header = [name.strip() for name in rows[0]]
    return [{name: (cells[i] if i < len(cells) else "") for i, name in enumerate(header)} for cells in rows[1:]]


def parse_gateway_export(text: str) -> List[Row]:
    """Reads an export the same way as the TypeScript CLI: a JSON array, an object with a `data`, `rows`, `requests` or `runs` array, JSON lines, or CSV with a header row."""
    trimmed = text.lstrip("\ufeff").strip()
    if not trimmed:
        return []
    if trimmed[0] in "[{":
        try:
            parsed = json.loads(trimmed)
        except ValueError:
            return [json.loads(line) for line in trimmed.splitlines() if line.strip()]
        if isinstance(parsed, list):
            return parsed
        inner = next((parsed[k] for k in ("data", "rows", "requests", "runs") if isinstance(parsed, dict) and parsed.get(k) is not None), None)
        return inner if isinstance(inner, list) else [parsed]
    return _parse_csv(trimmed)


def _pick(row: Row, *keys: str) -> Any:
    for key in keys:
        if row.get(key) not in (None, ""):
            return row[key]
    return None


def _num(value: Any) -> Optional[float]:
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        value = str(value)
    if not isinstance(value, str):
        return None
    try:
        n = float("nan" if not value or "_" in value else value)
    except ValueError:
        return None
    return (int(n) if n.is_integer() else n) if math.isfinite(n) else None


_TIMESTAMP_TAIL = re.compile(r"^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2})?)(?:\.(\d+))?(Z|[+-]\d{2}(?::?\d{2})?)?$", re.I)


def _parse_when(value: str) -> datetime:
    """Parses an ISO timestamp on every supported Python: older versions of fromisoformat reject Z, +HHMM offsets and fractions that are not 3 or 6 digits, so those parts are rewritten first."""
    match = _TIMESTAMP_TAIL.match(value.strip())
    if not match:
        return datetime.fromisoformat(value.strip())
    head, fraction, offset = match.groups()
    if offset:
        offset = "+00:00" if offset.upper() == "Z" else offset[:3] + ":" + (offset[-2:] if len(offset) > 3 else "00")
    return datetime.fromisoformat(head + ("." + fraction[:6].ljust(6, "0") if fraction else "") + (offset or ""))


def _iso(value: Any) -> Optional[str]:
    if not value or not isinstance(value, str):
        return None
    try:
        when = _parse_when(value)
        when = when.replace(tzinfo=timezone.utc) if when.tzinfo is None else when.astimezone(timezone.utc)
    except (ValueError, OverflowError):
        return None
    return when.strftime("%Y-%m-%dT%H:%M:%S.") + f"{when.microsecond // 1000:03d}Z"


def map_usage_row(row: Row, index: int) -> Optional[Dict[str, Any]]:
    """Turns one usage row (timestamp, model, token counts, cost) into an Uncoil span, or None when it has no model. The id hashes the row and its position the same way as the TypeScript CLI, so re-importing a file does not create duplicates."""
    model = _text(_pick(row, "model", "model_id", "model_name"))
    if not model:
        return None
    digest = hashlib.sha1(json.dumps([index, list(row.values())], separators=(",", ":"), ensure_ascii=False).encode()).hexdigest()[:16]
    span: Dict[str, Any] = {
        "spanId": f"import_usage_{digest}",
        "runId": f"import_usage_{digest}",
        "spanType": "llm_call",
        "traceName": "Imported usage row",
        "modelId": model,
        "inputTokens": _num(_pick(row, "input_tokens", "prompt_tokens", "tokens_in")),
        "outputTokens": _num(_pick(row, "output_tokens", "completion_tokens", "tokens_out")),
        "costUsd": _num(_pick(row, "cost", "cost_usd", "total_cost")),
        "createdAt": _iso(_pick(row, "timestamp", "date", "time", "created_at", "start_time")),
        "tags": ["usage-import"],
        "metadata": {"source": "usage-csv"},
    }
    return {k: v for k, v in span.items() if v is not None}


def _text(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return value if isinstance(value, str) else json.dumps(value)


def _body(value: Any) -> Any:
    """Request and response bodies arrive as objects in JSON exports and as JSON text in CSV exports."""
    if not isinstance(value, str):
        return value
    try:
        return json.loads(value)
    except ValueError:
        return value


def _object(value: Any) -> Row:
    parsed = _body(value)
    return parsed if isinstance(parsed, dict) else {}


# Property names that hold a session id. Helicone stores its Helicone-Session-Id header under its own name.
SESSION_KEYS = ("Helicone-Session-Id", "Session-Id", "session_id")


def map_gateway_row(row: Row) -> Optional[Dict[str, Any]]:
    """Turns one gateway export row into an Uncoil span, or None when it has no request id. Custom properties become metadata; the session and user properties become sessionId and endUserId. Ids match the TypeScript CLI, so importing a file with either CLI does not duplicate runs."""
    # Helicone's CSV export has no request id column, so its response id stands in.
    request_id = _text(_pick(row, "request_id", "id", "response_id"))
    if not request_id:
        return None
    properties = _object(_pick(row, "properties", "custom_properties", "request_properties"))
    session = _pick(row, "session_id")
    if session is None:
        session = next((properties[k] for k in SESSION_KEYS if properties.get(k) not in (None, "")), None)
    request = _object(_pick(row, "request_body", "request"))
    status = _num(_pick(row, "status", "response_status", "status_code"))
    failed = status is not None and status >= 400
    model = _pick(row, "model", "request_model", "response_model")
    span: Dict[str, Any] = {
        "spanId": f"import_{request_id}",
        "runId": f"import_{request_id}",
        "spanType": "llm_call",
        "traceName": "Imported gateway request",
        "modelId": _text(model if model is not None else request.get("model")),
        "input": _body(_pick(row, "request_body", "request")),
        "output": _body(_pick(row, "response_body", "response")),
        "inputTokens": _num(_pick(row, "prompt_tokens", "input_tokens")),
        "outputTokens": _num(_pick(row, "completion_tokens", "output_tokens")),
        "latencyMs": _num(_pick(row, "latency", "latency_ms", "delay_ms")),
        "costUsd": _num(_pick(row, "cost", "cost_usd", "costUSD")),
        "endUserId": _text(_pick(row, "user_id", "request_user_id", "user")),
        "sessionId": _text(session),
        "createdAt": _iso(_text(_pick(row, "created_at", "request_created_at", "timestamp"))),
        "errorType": "http_error" if failed else None,
        "errorMessage": f"Request failed with status {_text(status)}" if failed else None,
        "tags": ["gateway-import"],
        "metadata": {**{k: v for k, v in properties.items() if k not in SESSION_KEYS}, "source": "gateway-import"},
    }
    return {k: v for k, v in span.items() if v is not None}


def map_portkey_row(row: Row) -> Optional[Dict[str, Any]]:
    """Turns one row of a Portkey log export into an Uncoil span, or None when it has no id. Portkey records cost in cents and has its own field names; logs that share a trace id become one run, and the `_user` metadata key becomes the end user. Ids match the TypeScript CLI."""
    log_id = _text(_pick(row, "id"))
    properties = dict(_object(row.get("metadata")))
    user = properties.pop("_user", None)
    provider = _pick(row, "ai_org", "ai_provider")
    if provider is not None:
        properties["provider"] = provider
    # Portkey costs are cents in cost_currency; only USD can be stored as costUsd.
    currency = _text(_pick(row, "cost_currency"))
    cents = None if currency and currency.upper() != "USD" else _num(row.get("cost"))
    span = map_gateway_row({
        "id": log_id, "created_at": row.get("created_at"), "request": row.get("request"), "response": row.get("response"),
        "model": row.get("ai_model"), "input_tokens": _pick(row, "req_units", "request_tokens"),
        "output_tokens": _pick(row, "res_units", "response_tokens"), "latency_ms": row.get("response_time"),
        "status_code": row.get("response_status_code"), "user_id": user,
        "cost_usd": None if cents is None else cents / 100, "properties": properties,
    })
    if span is None:
        return None
    trace = _text(_pick(row, "trace_id"))
    span.update({"spanId": f"import_portkey_{log_id}", "runId": f"import_portkey_{trace or log_id}", "traceName": "Imported Portkey request",
                 "tags": ["portkey-import"], "metadata": {**span["metadata"], "source": "portkey-import"}})
    return span


def _elapsed(start: Optional[str], end: Optional[str]) -> Optional[int]:
    if not start or not end:
        return None
    started, ended = (_parse_when(value) for value in (start, end))
    return max(0, round((ended - started).total_seconds() * 1000))


STEP_TYPES = {"generation": "llm_call", "llm": "llm_call", "tool": "tool_call", "retriever": "retrieval", "retrieval": "retrieval"}


def _step(source: str, row_id: str, trace: Optional[str], parent: Optional[str], kind: Any, name: Optional[str], start: Optional[str], end: Optional[str], **fields: Any) -> Dict[str, Any]:
    """Builds a span for one step of a trace export; steps keep their trace and parent so each trace imports as one run with the same tree."""
    span_type = STEP_TYPES.get(str(kind or "").lower(), "agent")
    span = {
        "spanId": f"import_{source}_{row_id}", "runId": f"import_{source}_{trace or row_id}",
        "parentSpanId": f"import_{source}_{parent}" if parent else None, "spanType": span_type,
        "toolName": name if span_type == "tool_call" else None, "createdAt": start, "latencyMs": _elapsed(start, end),
        "tags": [f"{source}-import"], **fields,
    }
    span["metadata"] = {**fields.get("metadata", {}), **({"step": name} if name else {}), "source": f"{source}-import"}
    return {k: v for k, v in span.items() if v is not None}


def _first(*values: Any) -> Any:
    return next((v for v in values if v not in (None, "")), None)


def map_langfuse_row(row: Row) -> Optional[Dict[str, Any]]:
    """Turns one observation of a Langfuse export (camelCase from the UI or API, snake_case from blob storage) into an Uncoil span, or None when it has no id. Ids match the TypeScript CLI."""
    obs_id = _text(_pick(row, "id"))
    if not obs_id:
        return None
    parent = _text(_pick(row, "parentObservationId", "parent_observation_id"))
    usage = _object(_pick(row, "usageDetails", "usage_details", "usage"))
    name = _text(row.get("name"))
    failed = str(row.get("level") or "").upper() == "ERROR"
    return _step(
        "langfuse", obs_id, _text(_pick(row, "traceId", "trace_id")), parent, row.get("type"), name,
        _iso(_text(_pick(row, "startTime", "start_time", "timestamp"))), _iso(_text(_pick(row, "endTime", "end_time"))),
        traceName=_text(_pick(row, "traceName", "trace_name")) or (None if parent else name),
        modelId=_text(_pick(row, "model", "providedModelName", "provided_model_name")),
        input=_body(row.get("input")), output=_body(row.get("output")),
        inputTokens=_num(_first(usage.get("input"), row.get("promptTokens"))),
        outputTokens=_num(_first(usage.get("output"), row.get("completionTokens"))),
        costUsd=_num(_first(_pick(row, "calculatedTotalCost", "totalCost", "total_cost"), _object(_pick(row, "costDetails", "cost_details")).get("total"))),
        endUserId=_text(_pick(row, "userId", "user_id")), sessionId=_text(_pick(row, "sessionId", "session_id")),
        errorType="imported_error" if failed else None,
        errorMessage=(_text(_pick(row, "statusMessage", "status_message")) or "Step failed") if failed else None,
        metadata=_object(row.get("metadata")),
    )


def map_langsmith_row(row: Row) -> Optional[Dict[str, Any]]:
    """Turns one run of a LangSmith export into an Uncoil span, or None when it has no id. The model, thread and user come from the run metadata; LangSmith's session_id is the tracing project, so it is not the session. Ids match the TypeScript CLI."""
    run_id = _text(_pick(row, "id"))
    if not run_id:
        return None
    extra = _object(row.get("extra"))
    meta = _object(extra.get("metadata"))
    params = _object(extra.get("invocation_params"))
    parent = _text(_pick(row, "parent_run_id"))
    name = _text(row.get("name"))
    error = _text(_pick(row, "error"))
    return _step(
        "langsmith", run_id, _text(_pick(row, "trace_id")), parent, row.get("run_type"), name,
        _iso(_text(row.get("start_time"))), _iso(_text(row.get("end_time"))),
        traceName=None if parent else name,
        modelId=_text(_first(meta.get("ls_model_name"), _pick(params, "model", "model_name"))),
        input=_body(row.get("inputs")), output=_body(row.get("outputs")),
        inputTokens=_num(row.get("prompt_tokens")), outputTokens=_num(row.get("completion_tokens")), costUsd=_num(row.get("total_cost")),
        endUserId=_text(_pick(meta, "user_id")), sessionId=_text(_pick(meta, "thread_id", "session_id", "conversation_id")),
        errorType="imported_error" if error else None, errorMessage=error,
        metadata={k: v for k, v in meta.items() if not k.startswith("ls_")},
    )


def _with_required_fields(span: Dict[str, Any]) -> Dict[str, Any]:
    """Ingest needs a timestamp, a latency and an input or output; usage rows have no body and may have no time."""
    filled = {"createdAt": _iso(datetime.now(timezone.utc).isoformat()), "latencyMs": 0, **span}
    if "input" not in filled and "output" not in filled:
        filled["input"] = ""
    return filled


def count_otlp(doc: Any) -> Tuple[int, int]:
    """Counts the spans and distinct trace ids in an OTLP/JSON traces export."""
    spans = [span for _, _, chunk in _otlp_groups(doc) for span in chunk]
    return len(spans), len({str(span.get("traceId", "")) if isinstance(span, dict) else "" for span in spans})


def _otlp_groups(doc: Any) -> Iterator[Tuple[Any, Any, List[Any]]]:
    for rs in (doc.get("resourceSpans") or [] if isinstance(doc, dict) else []):
        for ss in (rs.get("scopeSpans") or [] if isinstance(rs, dict) else []):
            if isinstance(ss, dict):
                yield rs.get("resource"), ss.get("scope"), list(ss.get("spans") or [])


def batch_otlp(doc: Any, size: int = 100) -> List[Dict[str, Any]]:
    """Splits an OTLP/JSON traces export into request bodies of at most `size` spans, keeping each span under its own resource and scope."""
    batches: List[Dict[str, Any]] = []
    current: List[Dict[str, Any]] = []
    count = 0
    for resource, scope, spans in _otlp_groups(doc):
        while spans:
            if count == size:
                batches.append({"resourceSpans": current})
                current, count = [], 0
            take, spans = spans[: size - count], spans[size - count:]
            current.append({"resource": resource, "scopeSpans": [{"scope": scope, "spans": take}]})
            count += len(take)
    if count:
        batches.append({"resourceSpans": current})
    return batches


def _key_and_host(api_key: Optional[str], region: Optional[str], host: Optional[str]) -> Tuple[str, str]:
    key = (api_key or os.environ.get("UNCOIL_API_KEY") or "").strip()
    if not key:
        raise ValueError("No API key was found. Set UNCOIL_API_KEY, run `uncoil login`, or pass --key. Use --dry-run to check the file without one.")
    return key, (host or os.environ.get("UNCOIL_HOST") or REGION_HOSTS[region or _key_region(key) or "eu"]).rstrip("/")


def _post(url: str, key: str, body: Any, timeout: int) -> int:
    """Posts JSON and returns the HTTP status, or 0 when the request never got an answer."""
    request = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST", headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        _open(request, timeout=timeout).close()
        return 200
    except urllib.error.HTTPError as error:
        error.close()
        return error.code
    except (OSError, http.client.HTTPException):
        return 0


def run_otlp_import(path: str, api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, dry_run: bool = False) -> Dict[str, Any]:
    """Reads an OTLP/JSON traces file and posts it to /api/otel in batches of 100 spans. Protobuf files are not supported."""
    # These files are sent as they are, and any attribute can hold a prompt or an answer.
    if not resolve_capture_content():
        raise ValueError("UNCOIL_CAPTURE_CONTENT is off, and an OTLP file cannot be sent without its text, so nothing was sent. To import it with its text, set UNCOIL_CAPTURE_CONTENT=true for this one command.")
    try:
        with open(path, encoding="utf-8-sig") as handle:
            doc = json.loads(handle.read())
    except (OSError, UnicodeDecodeError, ValueError) as error:
        raise ValueError(f"Could not read {path} as OTLP JSON (protobuf files are not supported): {error}")
    spans, traces = count_otlp(doc)
    summary = {"rows": spans, "sent": 0, "failed": 0, "skipped": 0, "dryRun": dry_run, "traces": traces}
    if dry_run:
        return summary
    key, target = _key_and_host(api_key, region, host)
    for batch in batch_otlp(doc):
        size = count_otlp(batch)[0]
        status = _post(f"{target}/api/otel", key, batch, 30)
        if 200 <= status < 300:
            summary["sent"] += size
            continue
        summary["failed"] += size
        if status in (401, 403):
            raise ValueError(f"Uncoil rejected the API key (HTTP {status}). Nothing more was sent.")
    return summary


def run_import(path: str, api_key: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, dry_run: bool = False, fmt: str = "gateway-json") -> Dict[str, Any]:
    """Reads a gateway export or usage CSV and posts each row to /api/ingest. Raises ValueError with a plain message when the file or key is unusable."""
    try:
        with open(path, encoding="utf-8-sig", newline="") as handle:
            rows = parse_gateway_export(handle.read())
    except (OSError, UnicodeDecodeError, csv.Error, ValueError) as error:
        raise ValueError(f"Could not read {path}: {error}")
    mapper = {"portkey-json": map_portkey_row, "langfuse-json": map_langfuse_row, "langsmith-json": map_langsmith_row}.get(fmt, map_gateway_row)
    mapped = (None if not isinstance(row, dict) else map_usage_row(row, i) if fmt == "usage-csv" else mapper(row) for i, row in enumerate(rows))
    spans = [s for s in mapped if s is not None]
    summary = {"rows": len(rows), "sent": 0, "failed": 0, "skipped": len(rows) - len(spans), "dryRun": dry_run}
    if dry_run:
        return summary
    key, target = _key_and_host(api_key, region, host)
    captures_content = resolve_capture_content()
    for span in spans:
        status = _post(f"{target}/api/ingest", key, _with_required_fields(span if captures_content else strip_span_content(span)), 15)
        if 200 <= status < 300:
            summary["sent"] += 1
            continue
        summary["failed"] += 1
        if status in (401, 403):
            raise ValueError(f"Uncoil rejected the API key (HTTP {status}). Nothing more was sent.")
        # Every rejected request counts toward pausing the key, so stop instead of sending the rest of the file.
        if status == 429:
            raise ValueError(f"Uncoil is rate limiting this key (HTTP 429). Stopped after {summary['sent']} rows; wait a minute and run the import again.")
    return summary


def format_summary(s: Dict[str, Any]) -> str:
    if "traces" in s:
        failed = f", {s['failed']} failed" if s["failed"] else ""
        return f"Dry run: {s['rows']} spans in {s['traces']} traces would be imported." if s["dryRun"] else f"Imported {s['sent']} of {s['rows']} spans ({s['traces']} traces){failed}."
    head = f"Dry run: {s['rows'] - s['skipped']} of {s['rows']} rows would be imported" if s["dryRun"] else f"Imported {s['sent']} of {s['rows']} rows"
    skipped = f", {s['skipped']} skipped (no request id or model)" if s["skipped"] else ""
    failed = f", {s['failed']} failed" if s["failed"] else ""
    return f"{head}{skipped}{failed}."


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil import", description="Imports a gateway log export or a provider usage CSV into Uncoil, one run per row, or an OTLP/JSON traces file as-is.")
    parser.add_argument("file")
    parser.add_argument("--format", default="gateway-json", help="gateway-json (default), portkey-json, langfuse-json, langsmith-json, usage-csv or otlp-json")
    parser.add_argument("--dry-run", action="store_true", help="Count and map rows without sending anything")
    parser.add_argument("--key", help="API key (default: UNCOIL_API_KEY)")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: from the key)")
    parser.add_argument("--host", help="Override the ingest host")
    parser.add_argument("--json", action="store_true", help="Print the summary as JSON")
    args = parser.parse_args(argv)
    if args.format not in ("gateway-json", "portkey-json", "langfuse-json", "langsmith-json", "usage-csv", "otlp-json"):
        print(f"--format {args.format} is not supported. Use gateway-json, portkey-json, langfuse-json, langsmith-json, usage-csv or otlp-json.", file=sys.stderr)
        return 2
    from . import load_uncoil_env
    load_uncoil_env(only_content_off=bool(args.key))
    try:
        if args.format == "otlp-json":
            summary = run_otlp_import(args.file, args.key, args.region, args.host, args.dry_run)
        else:
            summary = run_import(args.file, args.key, args.region, args.host, args.dry_run, args.format)
    except ValueError as error:
        print(error, file=sys.stderr)
        return 1
    print(json.dumps(summary) if args.json else format_summary(summary))
    return 1 if summary["failed"] else 0
