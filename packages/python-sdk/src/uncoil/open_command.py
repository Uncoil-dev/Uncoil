"""`uncoil open`: opens the dashboard, or one run in the trace viewer, in the default browser."""

import argparse
import os
import webbrowser
from typing import Dict, List, Mapping, Optional
from urllib.parse import quote

from .doctor import REGION_HOSTS


def dashboard_url(run_id: Optional[str] = None, region: Optional[str] = None, host: Optional[str] = None, project_id: Optional[str] = None, env: Optional[Dict[str, str]] = None) -> str:
    """The run's address, the project's runs list, or the dashboard root when no project is known."""
    env_map: Mapping[str, str] = os.environ if env is None else env
    env_region = (env_map.get("UNCOIL_REGION") or env_map.get("TRACIFY_REGION") or "").strip().lower()
    chosen = region or (env_region if env_region in REGION_HOSTS else "eu")
    base_host = (host or env_map.get("UNCOIL_HOST") or env_map.get("TRACIFY_HOST") or REGION_HOSTS[chosen]).rstrip("/")
    project = (project_id if project_id is not None else env_map.get("UNCOIL_PROJECT_ID", "")).strip()
    if not project:
        return f"{base_host}/dashboard"
    runs = f"{base_host}/dashboard/{quote(project, safe='')}/runs"
    return f"{runs}/{quote(run_id, safe='')}" if run_id else runs


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="uncoil open", description="Opens your dashboard, or one run, in the browser.")
    parser.add_argument("run_id", nargs="?", help="Run id to open in the trace viewer (default: the runs list)")
    parser.add_argument("--print", dest="print_only", action="store_true", help="Print the address instead of opening a browser")
    parser.add_argument("--region", choices=["eu", "us"], help="Data region (default: UNCOIL_REGION, else eu)")
    parser.add_argument("--host", help="Custom host (default: UNCOIL_HOST)")
    args = parser.parse_args(argv)
    from . import load_uncoil_env
    load_uncoil_env()
    url = dashboard_url(args.run_id, args.region, args.host)
    if not args.print_only:
        try:
            webbrowser.open(url)
        except Exception:
            pass
    print(url)
    return 0
