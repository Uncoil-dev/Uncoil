"""Optional Claude Agent SDK integration: tool hooks plus the message stream."""
import uuid
try:
    from claude_agent_sdk import AssistantMessage, HookMatcher, ResultMessage, TextBlock, ToolUseBlock
except ImportError as error:
    raise ImportError("Install uncoil-sdk[claude-agent] to use Claude Agent SDK tracing") from error
from .integrations import Observation


class UncoilClaudeAgent:
    """Traces one agent run. Pass `hooks()` to ClaudeAgentOptions and wrap the message stream with `watch()`."""
    def __init__(self, **options):
        self.options = options
        self.run_id, self.root_id = str(uuid.uuid4()), str(uuid.uuid4())
        self.root = None
        self.tools = {}
        self.turn = None  # the latest model call
        self.turn_sent = False
        self.watching = False

    def _root(self, prompt=None):
        if self.root is None:
            scope = dict(run_id=self.run_id, span_id=self.root_id, root=True, type="agent", name=self.options.get("name") or "claude-agent-sdk")
            self.root = Observation("claude-agent-sdk", "", prompt if prompt is not None else "", self.options, scope)
        return self.root

    def hooks(self):
        """The `hooks` mapping for ClaudeAgentOptions."""
        return {"PreToolUse": [HookMatcher(hooks=[self._pre])], "PostToolUse": [HookMatcher(hooks=[self._post])],
                "PostToolUseFailure": [HookMatcher(hooks=[self._failed])], "Stop": [HookMatcher(hooks=[self._stop])]}

    async def _pre(self, data, tool_use_id, context):
        self._root()
        key = tool_use_id or data.get("tool_use_id")
        self.tools[key] = Observation("claude-agent-sdk", "", data.get("tool_input"), self.options, dict(run_id=self.run_id, span_id=str(key), parent_span_id=self.root_id, type="tool_call", name=data.get("tool_name")))
        return {}

    async def _post(self, data, tool_use_id, context):
        step = self.tools.pop(tool_use_id or data.get("tool_use_id"), None)
        if step: step.finish(data.get("tool_response"))
        return {}

    async def _failed(self, data, tool_use_id, context):
        step = self.tools.pop(tool_use_id or data.get("tool_use_id"), None)
        if step:
            # An interrupt is the user stopping the tool, not the tool failing.
            if data.get("is_interrupt"): step.finish(cancelled=True)
            else: step.finish(error=RuntimeError(data.get("error") or "Tool failed"))
        return {}

    async def _stop(self, data, tool_use_id, context):
        if not self.watching and self.root: self.root.finish("")
        return {}

    async def watch(self, messages, prompt=None):
        """Yield every message unchanged, recording each assistant turn as a model call and the result as the run."""
        self.watching = True
        root = self._root(prompt)
        failure = None
        try:
            async for message in messages:
                if isinstance(message, AssistantMessage) and message.parent_tool_use_id is None: self._turn(message)
                elif isinstance(message, ResultMessage): self._result(message)
                yield message
        except GeneratorExit: raise
        except BaseException as error:
            failure = error
            raise
        finally:
            for step in self.tools.values(): step.finish(cancelled=True)
            self.tools.clear()
            self._send_turn()
            if not root.ended: root.finish(error=failure) if failure else root.finish(cancelled=True)

    def _turn(self, message):
        """Record one model call. Its price counts right away, and ingest takes it off the total the run reports at the end."""
        text = "".join(block.text for block in message.content if isinstance(block, TextBlock))
        step = self.turn
        calls_tool = any(isinstance(block, ToolUseBlock) for block in message.content)
        if step and step.data["spanId"] == message.message_id:
            # The Agent SDK sends one message per content block, all with the id and usage of the same model call.
            if self.turn_sent: return
            if self.options.get("capture_output") is not False: step.data["output"] += text
            if message.stop_reason: step.data["metadata"]["finishReason"] = message.stop_reason
            if calls_tool: self._send_turn()
            return
        self._send_turn()
        step = Observation("claude-agent-sdk", message.model, "", self.options, dict(run_id=self.run_id, span_id=message.message_id or str(uuid.uuid4()), parent_span_id=self.root_id, type="llm_call", name=message.model, hold=True))
        step.data["metadata"]["costInRunTotal"] = True
        self.turn, self.turn_sent = step, False
        if message.usage: step.usage(message.usage, message.model)
        if message.stop_reason: step.data["metadata"]["finishReason"] = message.stop_reason
        step.finish(text, error=RuntimeError(str(message.error)) if message.error else None)
        if calls_tool: self._send_turn()

    def _send_turn(self):
        """Send the latest model call once it is complete: when it calls a tool (its text comes first), the next call starts or the run ends."""
        if self.turn and not self.turn_sent: self.turn.send()
        self.turn_sent = True

    def _result(self, message):
        root = self._root()
        self._send_turn()
        if message.total_cost_usd is not None:
            root.data["costUsd"] = float(message.total_cost_usd)
            # The total includes the model calls already sent, so ingest stores only the rest of it on this step.
            root.data["metadata"].update(costKnown=True, costIncludesSteps=True, reportedCostUsd=float(message.total_cost_usd))
        root.data["metadata"].update(numTurns=message.num_turns, sessionId=message.session_id, subtype=message.subtype)
        if message.is_error: root.finish(error=RuntimeError("; ".join(message.errors or []) or message.subtype))
        else: root.finish(message.result or "")
