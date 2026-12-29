import sys
from typing import Callable, List, Optional, Tuple

from ._cli import print_any_text
from . import check, cost, doctor, fix, guard_simulate, import_cmd, init_cmd, login, open_command, report, rerun, runs, status, tail, test_trace, topics
from .version import __version__


def _guard(args: List[str]) -> int:
    if args[:1] == ["simulate"]:
        return guard_simulate.main(args[1:])
    print("Usage: uncoil guard simulate --max-cost <usd> [--max-steps <n>] [--last <n>]", file=sys.stderr)
    return 2


# One entry per command: (name, one-line help, handler). `uncoil --help` is built from this table.
COMMANDS: Tuple[Tuple[str, str, Callable[[List[str]], int]], ...] = (
    ("login", "Sign in through your browser and save the API key for this folder.", lambda a: login.main(a)),
    ("doctor", "Check your key and connection, then look for a run from your own agent.", lambda a: doctor.main(a)),
    ("status", "Show the key, host in use, and whether the host accepts the key.", lambda a: status.main(a)),
    ("test-trace", "Send one small sample run and print its dashboard link.", lambda a: test_trace.main(a)),
    ("open", "Open your dashboard in the browser.", lambda a: open_command.main(a)),
    ("tail", "Print recent runs, then each new run as it arrives. Ctrl+C stops.", lambda a: tail.main(a)),
    ("runs", "List recent runs, or only failed ones with --failed.", lambda a: runs.main(a)),
    ("topics", "List what your traces are about: topic names, counts and sample ids.", lambda a: topics.main(a)),
    ("cost", "Show what each step of one run cost: uncoil cost <run_id>.", lambda a: cost.main(a)),
    ("rerun", "Run your agent again with a failed run's request: uncoil rerun <run_id> agent.py:function.", lambda a: rerun.main(a)),
    ("fix", 'Save a note on what fixed a failed run: uncoil fix <run_id> "note".', lambda a: fix.main(a)),
    ("report", "Print a Markdown postmortem of one run: uncoil report <run_id>.", lambda a: report.main(a)),
    ("check", "Pass or fail a release against limits on fail rate, p95 latency and cost.", lambda a: check.main(a)),
    ("import", "Send a gateway export, usage CSV or OTLP/JSON traces file to Uncoil as runs: uncoil import <file>.", lambda a: import_cmd.main(a)),
    ("init", "Look at this project and say where tracing goes. Changes no files.", lambda a: init_cmd.main(a)),
    ("guard", "guard simulate: replay recent runs against a cost cap or step limit.", _guard),
)


def _help() -> str:
    width = max(len(name) for name, _, _ in COMMANDS)
    lines = [f"  {name.ljust(width)} {text}" for name, text, _ in COMMANDS]
    return "\n".join([
        "Usage: uncoil <command> [options]",
        "       uncoil --version",
        "",
        "Commands:",
        *lines,
        "",
        "With no command, uncoil runs doctor. Use uncoil <command> --help for its options.",
    ])


def main(argv: Optional[List[str]] = None) -> int:
    """Dispatch `uncoil <command>`; `--help` lists the commands, and no command (or only options) runs the setup checker."""
    print_any_text()
    args = sys.argv[1:] if argv is None else list(argv)
    if args[:1] in (["--version"], ["-V"]):
        print(__version__)
        return 0
    if args[:1] in (["--help"], ["-h"]):
        print(_help())
        return 0
    if not args or args[0].startswith("-"):
        return doctor.main(args)
    for name, _, handler in COMMANDS:
        if args[0] == name:
            return handler(args[1:])
    print(f'Unknown command "{args[0]}". Use uncoil --help to see the commands.', file=sys.stderr)
    return 2

if __name__ == "__main__":
    sys.exit(main())
