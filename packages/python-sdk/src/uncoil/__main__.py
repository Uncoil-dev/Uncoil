import sys
from typing import List, Optional

from . import doctor, topics


def main(argv: Optional[List[str]] = None) -> int:
    """`uncoil topics` lists topics; `uncoil doctor`, `uncoil` and `python -m uncoil` run the setup checker."""
    args = sys.argv[1:] if argv is None else list(argv)
    if args[:1] == ["topics"]:
        return topics.main(args[1:])
    return doctor.main(args[1:] if args[:1] == ["doctor"] else args)


if __name__ == "__main__":
    sys.exit(main())
