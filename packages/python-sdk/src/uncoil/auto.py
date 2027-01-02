"""One-line setup: `uncoil.init()` traces OpenAI, Anthropic and LangChain/LangGraph without wrapping anything."""
import functools
import importlib
import sys
import warnings
from typing import Any, List

from . import _client
from .integrations import _inside_wrapped, _traced_call, _traced_stream_helper
from .privacy import resolve_capture_content, set_content_off_for_app
from .recent_runs import note_start

# (provider, module, class, methods) - the provider SDKs stay optional; missing ones are skipped.
_TARGETS = [
    ("openai", "openai.resources.chat.completions", ["Completions", "AsyncCompletions"], "chat.completions", ["create", "parse", "stream"]),
    # Before openai 1.92 the helpers lived under `client.beta`.
    ("openai", "openai.resources.beta.chat.completions", ["Completions", "AsyncCompletions"], "chat.completions", ["parse", "stream"]),
    ("openai", "openai.resources.responses", ["Responses", "AsyncResponses"], "responses", ["create", "parse", "stream"]),
    ("anthropic", "anthropic.resources.messages", ["Messages", "AsyncMessages"], "messages", ["create", "parse", "stream"]),
    ("anthropic", "anthropic.resources.beta.messages", ["Messages", "AsyncMessages"], "beta.messages", ["create", "parse", "stream"]),
]

# Calls that init() did not record before 0.9.0. Their text is only sent with capture_all_text.
_NEW_PATHS = {("openai.resources.beta.chat.completions", "parse"), ("anthropic.resources.messages", "parse"), ("anthropic.resources.beta.messages", "parse")}

# What the integrations read from the options of init().
_OPTIONS = {"client", "calculate_cost", "capture_content", "capture_input", "capture_output", "name"}

_undo: List[Any] = []
_langchain_handler = None


def _inside_langchain():
    """True when a LangChain model makes this call: LangChain's handler already records it. A call that the app makes itself,
    for example in a graph node, is not one of those, so this looks at who is calling."""
    if _langchain_handler is None or not _langchain_handler.enabled:
        return False
    from langchain_core.language_models import BaseLanguageModel
    frame = sys._getframe(1)
    while frame is not None:
        if issubclass(type(frame.f_locals.get("self")), BaseLanguageModel): return True
        frame = frame.f_back
    return False


def _agents_model_report(options):
    """When a model of the OpenAI Agents SDK makes this call and a processor of ours records it for the same client: the function
    that gives the processor what only the call shows. The run's guard hears of the call from us, because we know its input
    before it starts and can refuse it."""
    agents = sys.modules.get(f"{__package__}.openai_agents")
    return agents.report_for_this_model_call(_client(options.get("client"))) if agents else None


def _inside_langchain_run():
    """True in code that LangChain runs, such as a graph node. Before 0.9.0 the app's own model calls there were not recorded."""
    if _langchain_handler is None or not _langchain_handler.enabled:
        return False
    from langchain_core.runnables.config import var_child_runnable_config
    return var_child_runnable_config.get() is not None


def _patch(provider, module, cls, base, method, options):
    original = getattr(cls, method, None)
    if original is None or getattr(original, "_uncoil", False):
        return
    path = f"{base}.{method}"

    @functools.wraps(original)
    def patched(self, *args, **kwargs):
        if _inside_wrapped.get() or _inside_langchain():
            return original(self, *args, **kwargs)
        hold = (module, method) in _NEW_PATHS or _inside_langchain_run()
        report = _agents_model_report(options)
        if report:
            return _traced_call(provider, path, functools.partial(original, self), args, kwargs, options, resource=self, hold=hold, report=report)
        if provider == "openai" and method == "stream":
            return _traced_stream_helper(provider, path, self, original, args, kwargs, options, hold=hold)
        return _traced_call(provider, path, functools.partial(original, self), args, kwargs, options, resource=self, hold=hold)

    patched._uncoil = True
    patched._uncoil_recorded_before = lambda: (module, method) not in _NEW_PATHS and not _inside_langchain_run()
    setattr(cls, method, patched)
    _undo.append(lambda: setattr(cls, method, original))


def _hook_langchain(options):
    """Register one LangChain handler for the whole process; init()/uninit() only change its options and switch."""
    global _langchain_handler
    if _langchain_handler is None:
        import contextvars
        from langchain_core.tracers.context import register_configure_hook
        from .langgraph import UncoilCallbackHandler
        _langchain_handler = UncoilCallbackHandler(**options)
        _langchain_handler.automatic = True
        # A default (not .set) so threads and tasks started later get the handler too.
        register_configure_hook(contextvars.ContextVar("uncoil_langchain_handler", default=_langchain_handler), True)
    _langchain_handler.options = options
    _langchain_handler.enabled = True
    _undo.append(lambda: setattr(_langchain_handler, "enabled", False))


def init(**options: Any) -> List[str]:
    """Trace every OpenAI, Anthropic and LangChain/LangGraph call in the app. Call once at startup.

    Reads UNCOIL_API_KEY from the environment. Options (client=, calculate_cost=, ...) are the same as for
    wrap_openai. `capture_content=False` keeps message text out of everything the SDK sends, also from `trace_agent` and
    `observe`, until `init(capture_content=True)`. Libraries that are not installed are skipped. Returns the list of what was switched on.
    Call `uncoil.uninit()` to switch it off. For the Vercel AI SDK use the JavaScript SDK.
    """
    uninit()
    capture_content = options.get("capture_content")
    if capture_content is not None: set_content_off_for_app(not resolve_capture_content(capture_content))
    unused = sorted(set(options) - _OPTIONS)
    if unused:
        still_on = "Runs are still recorded: to stop that, set UNCOIL_DISABLED=true in the environment. " if options.get("enabled") is False else ""
        warnings.warn(
            f"uncoil.init() does not use {', '.join(unused)}. {still_on}Settings of UncoilClient go on a client, "
            "for init() and for trace_agent: uncoil.init(client=client), @uncoil.trace_agent(client=client).",
            stacklevel=2,
        )
    if not options.get("client"):
        note_start()  # a client passed in has noted it, unless its app turned notes on disk off
    active: List[str] = []
    try:
        _hook_langchain(options)
        active.append("langchain")
    except ImportError:
        pass
    for provider, module, names, base, methods in _TARGETS:
        try:
            mod = importlib.import_module(module)
        except ImportError:
            continue
        for name in names:
            cls = getattr(mod, name, None)
            for method in methods:
                if cls is not None:
                    _patch(provider, module, cls, base, method, options)
        if provider not in active:
            active.append(provider)
    if not active:
        warnings.warn(
            "uncoil.init() found no supported library to trace (openai, anthropic, langchain). "
            "Install one, or record calls yourself with uncoil.wrap_openai(), uncoil.wrap_anthropic(), "
            "or @uncoil.trace_agent with uncoil.span(): https://uncoil.dev/docs/python",
            stacklevel=2,
        )
    return active


def uninit() -> None:
    """Switch off everything `init()` switched on."""
    while _undo:
        _undo.pop()()
