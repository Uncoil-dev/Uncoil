import sys
from typing import List, Optional

from . import doctor, status, topics
from .version import __version__


def main(argv: Optional[List[str]] = None) -> int:
    """`uncoil --version` prints the SDK version; `uncoil topics` lists topics; `uncoil status` shows the key, host and whether the host accepts it; `uncoil doctor`, `uncoil` and `python -m uncoil` run the setup checker."""
    args = sys.argv[1:] if argv is None else list(argv)
    if args[:1] in (["--version"], ["-V"]):
        print(__version__)
        return 0
    if args[:1] == ["topics"]:
        return topics.main(args[1:])
    if args[:1] == ["status"]:
        return status.main(args[1:])
    return doctor.main(args[1:] if args[:1] == ["doctor"] else args)


if __name__ == "__main__":
    sys.exit(main())
