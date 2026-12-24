"""Deterministic local model provider for the framework compatibility suites.

Speaks the OpenAI chat completions and responses wire formats and the Anthropic messages wire format,
as plain JSON or server-sent events, so the real provider SDKs (and the agent frameworks built on them)
run unchanged against it. Replies come from a script, one per request, so every run is repeatable.
"""
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def text(content, input_tokens=11, output_tokens=5):
    return {"kind": "text", "text": content, "in": input_tokens, "out": output_tokens}


def tool(name, arguments, call_id="call_1", input_tokens=20, output_tokens=8):
    return {"kind": "tool", "name": name, "arguments": arguments, "id": call_id, "in": input_tokens, "out": output_tokens}


def fail(status, message="mock failure", headers=None):
    return {"kind": "fail", "status": status, "message": message, "headers": headers or {}}


class MockProvider:
    def __init__(self, script=None, model="mock-model"):
        self.script = list(script or [])
        self.model = model
        self.requests = []
        self.lock = threading.Lock()
        provider = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
                with provider.lock:
                    provider.requests.append({"path": self.path, "body": body})
                    step = provider.script.pop(0) if provider.script else text("(script exhausted)")
                provider.reply(self, body, step)

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.server.daemon_threads = True
        self.url = f"http://127.0.0.1:{self.server.server_port}"
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)

    def __enter__(self):
        self.thread.start()
        return self

    def __exit__(self, *exc):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def queue(self, *steps):
        with self.lock:
            self.script.extend(steps)
        return self

    # --- wire formats -------------------------------------------------------------------------------------------
    def reply(self, handler, body, step):
        if step["kind"] == "fail":
            payload = json.dumps({"error": {"message": step["message"], "type": "server_error"}, "type": "error"}).encode()
            handler.send_response(step["status"])
            handler.send_header("Content-Type", "application/json")
            handler.send_header("Content-Length", str(len(payload)))
            for key, value in step["headers"].items():
                handler.send_header(key, value)
            handler.end_headers()
            handler.wfile.write(payload)
            return
        path = handler.path.split("?")[0]
        stream = bool(body.get("stream"))
        if path.endswith("/chat/completions"):
            self.chat(handler, body, step, stream)
        elif path.endswith("/responses"):
            self.responses(handler, body, step, stream)
        elif ":generateContent" in path or ":streamGenerateContent" in path:
            self.gemini(handler, body, step, ":streamGenerateContent" in path)
        elif path.endswith("/messages"):
            self.messages(handler, body, step, stream)
        else:
            handler.send_response(404)
            handler.send_header("Content-Length", "0")
            handler.end_headers()

    @staticmethod
    def send_json(handler, payload):
        data = json.dumps(payload).encode()
        handler.send_response(200)
        handler.send_header("Content-Type", "application/json")
        handler.send_header("Content-Length", str(len(data)))
        handler.end_headers()
        handler.wfile.write(data)

    @staticmethod
    def send_events(handler, events):
        handler.send_response(200)
        handler.send_header("Content-Type", "text/event-stream")
        handler.send_header("Connection", "close")
        handler.end_headers()
        for name, data in events:
            frame = (f"event: {name}\n" if name else "") + f"data: {data if isinstance(data, str) else json.dumps(data)}\n\n"
            handler.wfile.write(frame.encode())
            handler.wfile.flush()
        handler.close_connection = True

    def chat(self, handler, body, step, stream):
        model = body.get("model", self.model)
        usage = {"prompt_tokens": step["in"], "completion_tokens": step["out"], "total_tokens": step["in"] + step["out"]}
        if step["kind"] == "tool":
            message = {"role": "assistant", "content": None, "tool_calls": [{"id": step["id"], "type": "function", "function": {"name": step["name"], "arguments": json.dumps(step["arguments"])}}]}
            finish = "tool_calls"
        else:
            message = {"role": "assistant", "content": step["text"]}
            finish = "stop"
        if not stream:
            return self.send_json(handler, {"id": "chatcmpl-mock", "object": "chat.completion", "created": 1, "model": model, "choices": [{"index": 0, "message": message, "finish_reason": finish}], "usage": usage})
        base = {"id": "chatcmpl-mock", "object": "chat.completion.chunk", "created": 1, "model": model}
        events = [(None, {**base, "choices": [{"index": 0, "delta": {"role": "assistant"}, "finish_reason": None}]})]
        if step["kind"] == "tool":
            call = message["tool_calls"][0]
            arguments = call["function"]["arguments"]
            half = len(arguments) // 2
            events.append((None, {**base, "choices": [{"index": 0, "delta": {"tool_calls": [{"index": 0, "id": call["id"], "type": "function", "function": {"name": step["name"], "arguments": arguments[:half]}}]}, "finish_reason": None}]}))
            events.append((None, {**base, "choices": [{"index": 0, "delta": {"tool_calls": [{"index": 0, "function": {"arguments": arguments[half:]}}]}, "finish_reason": None}]}))
        else:
            words = step["text"].split(" ")
            for i, word in enumerate(words):
                events.append((None, {**base, "choices": [{"index": 0, "delta": {"content": word + (" " if i < len(words) - 1 else "")}, "finish_reason": None}]}))
        events.append((None, {**base, "choices": [{"index": 0, "delta": {}, "finish_reason": finish}]}))
        if (body.get("stream_options") or {}).get("include_usage"):
            events.append((None, {**base, "choices": [], "usage": usage}))
        events.append((None, "[DONE]"))
        self.send_events(handler, events)

    def responses(self, handler, body, step, stream):
        model = body.get("model", self.model)
        usage = {"input_tokens": step["in"], "output_tokens": step["out"], "total_tokens": step["in"] + step["out"], "input_tokens_details": {"cached_tokens": 0}, "output_tokens_details": {"reasoning_tokens": 0}}
        if step["kind"] == "tool":
            output = [{"type": "function_call", "id": "fc_1", "call_id": step["id"], "name": step["name"], "arguments": json.dumps(step["arguments"]), "status": "completed"}]
        else:
            output = [{"type": "message", "id": "msg_1", "role": "assistant", "status": "completed", "content": [{"type": "output_text", "text": step["text"], "annotations": []}]}]
        response = {"id": "resp_mock", "object": "response", "created_at": 1, "status": "completed", "model": model, "output": output, "usage": usage, "parallel_tool_calls": True, "tool_choice": "auto", "tools": [], "error": None, "incomplete_details": None, "instructions": None, "metadata": {}}
        if not stream:
            return self.send_json(handler, response)
        in_progress = {**response, "status": "in_progress", "output": [], "usage": None}
        events = [("response.created", {"type": "response.created", "sequence_number": 0, "response": in_progress}), ("response.in_progress", {"type": "response.in_progress", "sequence_number": 1, "response": in_progress})]
        seq = 2
        item = output[0]
        events.append(("response.output_item.added", {"type": "response.output_item.added", "sequence_number": seq, "output_index": 0, "item": {**item, "status": "in_progress", **({"content": []} if item["type"] == "message" else {"arguments": ""})}}))
        seq += 1
        if item["type"] == "message":
            events.append(("response.content_part.added", {"type": "response.content_part.added", "sequence_number": seq, "item_id": "msg_1", "output_index": 0, "content_index": 0, "part": {"type": "output_text", "text": "", "annotations": []}}))
            seq += 1
            for word in step["text"].split(" "):
                events.append(("response.output_text.delta", {"type": "response.output_text.delta", "sequence_number": seq, "item_id": "msg_1", "output_index": 0, "content_index": 0, "delta": word + " ", "logprobs": []}))
                seq += 1
            events.append(("response.output_text.done", {"type": "response.output_text.done", "sequence_number": seq, "item_id": "msg_1", "output_index": 0, "content_index": 0, "text": step["text"], "logprobs": []}))
            seq += 1
            events.append(("response.content_part.done", {"type": "response.content_part.done", "sequence_number": seq, "item_id": "msg_1", "output_index": 0, "content_index": 0, "part": item["content"][0]}))
            seq += 1
        else:
            events.append(("response.function_call_arguments.delta", {"type": "response.function_call_arguments.delta", "sequence_number": seq, "item_id": "fc_1", "output_index": 0, "delta": item["arguments"]}))
            seq += 1
            events.append(("response.function_call_arguments.done", {"type": "response.function_call_arguments.done", "sequence_number": seq, "item_id": "fc_1", "output_index": 0, "name": item["name"], "arguments": item["arguments"]}))
            seq += 1
        events.append(("response.output_item.done", {"type": "response.output_item.done", "sequence_number": seq, "output_index": 0, "item": item}))
        seq += 1
        events.append(("response.completed", {"type": "response.completed", "sequence_number": seq, "response": response}))
        self.send_events(handler, events)

    def gemini(self, handler, body, step, stream):
        if step["kind"] == "tool":
            parts = [{"functionCall": {"name": step["name"], "args": step["arguments"]}}]
        else:
            parts = [{"text": step["text"]}]
        usage = {"promptTokenCount": step["in"], "candidatesTokenCount": step["out"], "totalTokenCount": step["in"] + step["out"]}
        reply = {"candidates": [{"content": {"role": "model", "parts": parts}, "finishReason": "STOP", "index": 0}], "usageMetadata": usage, "modelVersion": self.model, "responseId": "resp_mock"}
        if not stream:
            return self.send_json(handler, reply)
        self.send_events(handler, [(None, reply)])

    def messages(self, handler, body, step, stream):
        model = body.get("model", self.model)
        if step["kind"] == "tool":
            content = [{"type": "tool_use", "id": step["id"], "name": step["name"], "input": step["arguments"]}]
            stop = "tool_use"
        else:
            content = [{"type": "text", "text": step["text"]}]
            stop = "end_turn"
        usage = {"input_tokens": step["in"], "output_tokens": step["out"], **step.get("usage", {})}
        if not stream:
            return self.send_json(handler, {"id": "msg_mock", "type": "message", "role": "assistant", "model": model, "content": content, "stop_reason": stop, "stop_sequence": None, "usage": usage})
        events = [("message_start", {"type": "message_start", "message": {"id": "msg_mock", "type": "message", "role": "assistant", "model": model, "content": [], "stop_reason": None, "stop_sequence": None, "usage": {**usage, "output_tokens": 1}}})]
        block = content[0]
        if block["type"] == "text":
            events.append(("content_block_start", {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}}))
            for word in step["text"].split(" "):
                events.append(("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": {"type": "text_delta", "text": word + " "}}))
        else:
            events.append(("content_block_start", {"type": "content_block_start", "index": 0, "content_block": {"type": "tool_use", "id": block["id"], "name": block["name"], "input": {}}}))
            events.append(("content_block_delta", {"type": "content_block_delta", "index": 0, "delta": {"type": "input_json_delta", "partial_json": json.dumps(block["input"])}}))
        events.append(("content_block_stop", {"type": "content_block_stop", "index": 0}))
        events.append(("message_delta", {"type": "message_delta", "delta": {"stop_reason": stop, "stop_sequence": None}, "usage": {key: value for key, value in usage.items() if key != "cache_creation"}}))
        events.append(("message_stop", {"type": "message_stop"}))
        self.send_events(handler, events)
