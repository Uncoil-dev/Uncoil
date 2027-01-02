"""Which certificates a connection to Uncoil trusts."""
import os
from typing import Any


def trusted() -> Any:
    """httpx's `verify`: its own list plus the system's, where a company that inspects its traffic keeps its certificate.

    SSL_CERT_FILE and SSL_CERT_DIR name the whole list, so with one of them set nothing is added.
    """
    if os.environ.get("SSL_CERT_FILE") or os.environ.get("SSL_CERT_DIR"):
        return True
    try:
        import httpx
        context = httpx.create_ssl_context()
        context.load_default_certs()
        return context
    except Exception:
        return True
