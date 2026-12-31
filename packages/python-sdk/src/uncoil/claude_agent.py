"""Optional Claude Agent SDK integration: tool hooks plus the message stream."""
import json
import time
import uuid
try:
    import anyio  # the Agent SDK depends on it
    from claude_agent_sdk import AssistantMessage, HookMatcher, ResultMessage, TextBlock, ToolUseBlock, UserMessage
except ImportError as error:
    raise ImportError("Install uncoil-sdk[claude-agent] to use Claude Agent SDK tracing") from error
from .guard import GuardStep, GuardStopError, _current as _current_guard
from ._unfinished import step_closed
from .cut import MAX_STREAM_CHARS
from .integrations import Observation


class _Turn:
    """One model turn. The SDK sends a message per content block, all with the same id."""
    def __init__(self, step):
        self.step, self.text, self.error, self.usage, self.cost, self.tokens = step, "", None, {}, 0.0, 0
        self.closed = False
        self.last_at = 0.0  # when its latest message came in


class UncoilClaudeAgent:
    """Traces one agent run. Pass `hooks()` to ClaudeAgentOptions and wrap the message stream with `watch()`.

    Inside a guarded run the hooks also enforce the Spend Guard: once a limit is reached, the next tool call is denied
    or the next model turn is not started, and the Agent SDK ends the query. After a failed tool the Agent SDK always
    starts one more model turn, so the query then ends at the tool call after it."""
    def __init__(self, **options):
        self.options = options
        self.run_id, self.root_id = str(uuid.uuid4()), str(uuid.uuid4())
        self.root = None
        self.tools = {}
        self.watching = False
        self.guard = None  # the guard of the run the query was made in: the SDK may call the hooks outside it
        self.hooked = False
        self.refused = False  # a limit was reached and the Agent SDK was told to stop
        self.unheard = False  # a limit was reached, but there are no hooks to tell the Agent SDK
        self.turns = {}
        self.open = None
        self.asked_at = 0.0  # when Claude last had everything it waited for: the prompt, or the last tool result
        self.tool_at = 0.0  # when the first tool after that started
        self.streaming = {}  # the message being streamed, per subagent, when partial messages are on

    def _root(self, prompt=None):
        if self.root is None:
            scope = dict(run_id=self.run_id, span_id=self.root_id, root=True, type="agent", name=self.options.get("name") or "claude-agent-sdk")
            self.root = Observation("claude-agent-sdk", "", prompt if prompt is not None else "", self.options, scope)
        return self.root

    def hooks(self):
        """The `hooks` mapping for ClaudeAgentOptions."""
        self.guard = self.guard or _current_guard.get()
        self.hooked = True
        return {"UserPromptSubmit": [HookMatcher(hooks=[self._prompt])],
                "PreToolUse": [HookMatcher(hooks=[self._pre])], "PostToolUse": [HookMatcher(hooks=[self._post])],
                "PostToolUseFailure": [HookMatcher(hooks=[self._failed])], "Stop": [HookMatcher(hooks=[self._stop])]}

    async def _settle(self):
        """Lets watch() take in the turn that made this call, so its cost counts before the check."""
        if self.guard: await anyio.sleep(0.001)

    def _check_next_turn(self):
        # Turns repeat with an empty input, so each gets its own: only its tool calls can show a loop.
        if self.guard: self.guard.check(GuardStep("claude-agent-sdk", "llm", "turn %d" % (len(self.turns) + 1)))

    def _refuse(self, data):
        # In a subagent this only ends the subagent: the main agent is stopped at its own next hook.
        if data.get("agent_id"): return
        self.refused = True
        self.guard.note_obeyed()

    def _next_turn(self, data):
        """The hook output that lets the next model turn start, or ends the query."""
        try: self._check_next_turn()
        except GuardStopError as stop:
            self._refuse(data)
            return {"continue_": False, "stopReason": str(stop)}
        return {}

    def _tool_done(self, data):
        if not data.get("agent_id") and not self.tools: self.asked_at = time.time()

    async def _prompt(self, data, tool_use_id, context):
        self.asked_at = time.time()
        return self._next_turn(data)

    async def _pre(self, data, tool_use_id, context):
        if not data.get("agent_id") and self.tool_at < self.asked_at: self.tool_at = time.time()
        await self._settle()
        self._root()
        key = tool_use_id or data.get("tool_use_id")
        try:
            self.tools[key] = Observation("claude-agent-sdk", "", data.get("tool_input"), self.options, dict(run_id=self.run_id, span_id=str(key), parent_span_id=self.root_id, type="tool_call", name=data.get("tool_name"), guard=self.guard))
        except GuardStopError as stop:
            self._refuse(data)
            # `continue_: False` ends the query, but a tool about to run is only skipped when it is denied as well.
            deny = {"hookEventName": "PreToolUse", "permissionDecision": "deny", "permissionDecisionReason": str(stop)}
            return {"continue_": False, "stopReason": str(stop), "hookSpecificOutput": deny}
        return {}

    async def _post(self, data, tool_use_id, context):
        await self._settle()
        step = self.tools.pop(tool_use_id or data.get("tool_use_id"), None)
        if step: step.finish(data.get("tool_response"))
        self._tool_done(data)
        return self._next_turn(data)

    async def _failed(self, data, tool_use_id, context):
        await self._settle()
        step = self.tools.pop(tool_use_id or data.get("tool_use_id"), None)
        if step:
            # Many failures read the same whatever the cause ("Exit code 1", "File does not exist"), so only the same call
            # failing again counts as a repeat. An interrupt is the user stopping the tool, not the tool failing.
            if data.get("is_interrupt"): step.finish(cancelled=True)
            else: step.finish(error=RuntimeError(data.get("error") or "Tool failed"), vague_error=True)
        self._tool_done(data)
        # Nothing is checked here: the Agent SDK ignores `continue_: False` after a failure. The next tool call is checked.
        return {}

    async def _stop(self, data, tool_use_id, context):
        if not self.watching and self.root: self.root.finish("")
        return {}

    async def watch(self, messages, prompt=None):
        """Yield every message unchanged, recording each assistant turn as a model call and the result as the run."""
        self.watching = True
        self.asked_at = time.time()
        self.guard = self.guard or _current_guard.get()
        root = self._root(prompt)
        failure = None
        try:
            async for message in messages:
                if isinstance(message, AssistantMessage): self._turn(message)
                elif isinstance(message, ResultMessage): self._result(message)
                elif isinstance(getattr(message, "event", None), dict): self._partial(message)
                # Without hooks() nothing can stop the query. The limit is still noted, and the next turn prints a warning.
                elif not self.hooked and isinstance(message, UserMessage) and message.parent_tool_use_id is None:
                    self.asked_at = time.time()  # a tool result, which hooks() would have told
                    try: self._check_next_turn()
                    except GuardStopError: self.unheard = True
                yield message
        except GeneratorExit: raise
        except BaseException as error:
            failure = error
            raise
        finally:
            self._close_turn()
            for step in self.tools.values(): step.finish(cancelled=True)
            self.tools.clear()
            if not root.ended: root.finish(error=failure) if failure else root.finish(cancelled=True)

    def _turn(self, message):
        key = message.message_id or str(uuid.uuid4())
        turn = self.turns.get(key)
        new = turn is None
        if new:
            turn = _Turn(Observation("claude-agent-sdk", message.model, "", self.options, dict(run_id=self.run_id, span_id=key, parent_span_id=self.root_id, type="llm_call", name=message.model, own_guard=True)))
            self.turns[key] = turn
            # A subagent's turns count toward the limits, but only the main agent's turns are recorded as steps.
            if message.parent_tool_use_id is None:
                turn.step.data["metadata"]["costInRunTotal"] = True
                self._close_turn()
                self.open = turn
                turn.step.began(min(self.asked_at or turn.step.started, turn.step.started))
                if self.unheard and self.guard: self.guard.note_outran("Pass hooks=tracer.hooks() in ClaudeAgentOptions, so the Claude agent can be stopped.")
            else: step_closed(turn.step.data["spanId"])  # never sent, so never noted as unfinished
        # Already sent. The rest of its messages only repeat the same usage.
        if turn.closed: return
        turn.last_at = time.time()
        for block in message.content:
            if isinstance(block, ToolUseBlock): turn.step.data["metadata"].setdefault("toolCalls", []).append(self._call(block, turn.step))
        turn.text += "".join(block.text for block in message.content if isinstance(block, TextBlock))
        if message.error: turn.error = RuntimeError(str(message.error))
        self._add_usage(turn, message.usage, message.model, message.stop_reason, new)
        # Sent now, so a run killed inside a slow tool still shows the call that asked for it. Text comes before tool calls,
        # but partial messages bring the final token counts later: then the turn is sent at its message_stop.
        calls_tool = any(isinstance(block, ToolUseBlock) for block in message.content)
        if calls_tool and turn is self.open and self.streaming.get(None) != key: self._close_turn()

    def _call(self, block, step):
        call = dict(id=block.id, name=block.name)
        # The hooks record what each tool is called with. Without them older versions sent none of it.
        if (self.hooked or step.all_text) and self.options.get("capture_input") is not False: call["arguments"] = json.dumps(block.input, default=str)[:MAX_STREAM_CHARS]
        return call

    def _partial(self, message):
        """With partial messages on, the final token counts arrive after the message itself."""
        event, agent = message.event, message.parent_tool_use_id
        if event.get("type") == "message_start": self.streaming[agent] = (event.get("message") or {}).get("id")
        turn = self.turns.get(self.streaming.get(agent))
        if turn is None or turn.closed: return
        if event.get("type") == "message_stop" and turn is self.open: self._close_turn()
        if event.get("type") == "message_delta":
            self._add_usage(turn, event.get("usage"), turn.step.data["modelId"], (event.get("delta") or {}).get("stop_reason"))

    def _add_usage(self, turn, usage, model, stop_reason, new=False):
        data = turn.step.data
        if usage:
            turn.usage = {**turn.usage, **{key: value for key, value in usage.items() if value is not None}}
            turn.step.usage(turn.usage, model)
        if stop_reason: data["metadata"]["finishReason"] = stop_reason
        cost = data.get("costUsd") or 0.0
        tokens = data.get("inputTokens", 0) + data.get("outputTokens", 0)
        if self.guard:
            if new: self.guard.record(GuardStep("claude-agent-sdk", "llm", "turn %d" % len(self.turns)), dict(cost_usd=data.get("costUsd"), input_tokens=tokens, error=turn.error))
            else: self.guard.add_spend(cost - turn.cost, tokens - turn.tokens, cost)
        turn.cost, turn.tokens = cost, tokens

    def _close_turn(self):
        """Send the open turn. It ends at its last message, or where its first tool started when that was earlier."""
        turn, self.open = self.open, None
        if turn is None: return
        turn.closed = True
        ended_at = min(turn.last_at, self.tool_at) if self.tool_at > turn.step.started else turn.last_at
        self.asked_at = max(self.asked_at, ended_at)
        # A server that does not know costInRunTotal would add the turn's cost to the run's total. A known zero stops that.
        # A server that knows the mark uses turnCostUsd, or prices the turn, and takes it off the total.
        data = turn.step.data
        if "costUsd" in data: data["metadata"]["turnCostUsd"] = data["costUsd"]
        data["costUsd"] = 0
        data["metadata"]["costKnown"] = True
        turn.step.finish(turn.text, error=turn.error, ended_at=ended_at)

    def _reason(self, message):
        """Why the query failed. A failed API call comes with the subtype "success" and its reason in the result text."""
        if message.errors: return "; ".join(message.errors)
        if message.subtype != "success": return message.subtype
        return (self._root().all_text and self.options.get("capture_output") is not False and message.result) or "Claude API error"

    def _result(self, message):
        self._close_turn()
        root = self._root()
        # The total includes the turns already sent, so ingest stores only the rest of it on this step.
        if message.total_cost_usd is not None:
            root.data["costUsd"] = float(message.total_cost_usd)
            root.data["metadata"].update(costKnown=True, costIncludesSteps=True, reportedCostUsd=float(message.total_cost_usd))
        root.data["metadata"].update(numTurns=message.num_turns, sessionId=message.session_id, subtype=message.subtype)
        stopped = self.guard.stopped if self.guard else None
        # A limit that passed while the last turn was finishing (the time limit) refused nothing, so the answer stands.
        if stopped and not self.refused and not message.is_error: self.guard.note_outran(None)
        if stopped and self.refused: root.finish(error=GuardStopError(stopped))
        elif message.is_error: root.finish(error=RuntimeError(self._reason(message)))
        else: root.finish(message.result or "")
