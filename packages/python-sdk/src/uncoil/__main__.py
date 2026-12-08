import sys
from typing import List, Optional

from . import doctor, guard_simulate, import_cmd, init_cmd, login, open_command, report, runs, status, tail, test_trace, topics
from .version import __version__


def main(argv: Optional[List[str]] = None) -> int:
    """`uncoil --version` prints the SDK version; `uncoil topics` lists topics; `uncoil runs` lists recent or failed runs; `uncoil report <run_id>` prints a Markdown postmortem of one run; `uncoil tail` streams new runs; `uncoil guard simulate` replays recent runs against a cost cap or step limit; `uncoil open` opens the dashboard; `uncoil status` shows the key, host and whether the host accepts it; `uncoil test-trace` sends one sample run and prints its link; `uncoil login` signs in with the browser; `uncoil import <file> --format usage-csv` imports a usage CSV; `uncoil doctor`, `uncoil` and `python -m uncoil` run the setup checker."""
    args = sys.argv[1:] if argv is None else list(argv)
    if args[:1] in (["--version"], ["-V"]):
        print(__version__)
        return 0
    if args[:1] == ["topics"]:
        return topics.main(args[1:])
    if args[:1] == ["open"]:
        return open_command.main(args[1:])
    if args[:1] == ["status"]:
        return status.main(args[1:])
    if args[:1] == ["test-trace"]:
        return test_trace.main(args[1:])
    if args[:1] == ["runs"]:
        return runs.main(args[1:])
    if args[:1] == ["report"]:
        return report.main(args[1:])
    if args[:1] == ["tail"]:
        return tail.main(args[1:])
    if args[:2] == ["guard", "simulate"]:
        return guard_simulate.main(args[2:])
    if args[:1] == ["guard"]:
        print("Usage: uncoil guard simulate --max-cost <usd> [--max-steps <n>] [--last <n>]", file=sys.stderr)
        return 2
    if args[:1] == ["import"]:
        return import_cmd.main(args[1:])
    if args[:1] == ["init"]:
        return init_cmd.main(args[1:])
    if args[:1] == ["login"]:
        return login.main(args[1:])
    return doctor.main(args[1:] if args[:1] == ["doctor"] else args)


if __name__ == "__main__":
    sys.exit(main())
