"""Which Uncoil region an address belongs to."""
from typing import Dict, Optional
from urllib.parse import urlsplit


def _name(url: str) -> Optional[str]:
    try:
        name = urlsplit(url).hostname
    except ValueError:
        return None
    return name.rstrip(".") if name else None


def region_of_host(host: str, region_hosts: Dict[str, str]) -> Optional[str]:
    """The region whose address this is, however it is spelled (capitals, port, path, http, trailing dot), or None for a custom host."""
    wanted = _name(host)
    return next((region for region, url in region_hosts.items() if wanted and _name(url) == wanted), None)
