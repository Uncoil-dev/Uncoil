"""The installed uncoil-sdk version, read from package metadata so it always matches pyproject.toml."""
from importlib.metadata import PackageNotFoundError, version as _distribution_version

try:
    __version__ = _distribution_version("uncoil-sdk")
except PackageNotFoundError:
    __version__ = "unknown"
