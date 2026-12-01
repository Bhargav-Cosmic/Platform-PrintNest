"""Entry point for PrintNest Method B (Automated Desktop UI Print Agent)."""

import argparse
import sys

from .client import VisualAgentRunner, load_saved_state, pair_visual_agent
from .config import ConfigurationError, load_config


def main(argv=None):
    parser = argparse.ArgumentParser(description="PrintNest Method B Automated Desktop UI Print Agent")
    parser.add_argument("--server", help="PrintNest server URL (e.g. https://printnest.example or http://localhost:5000)")
    parser.add_argument("--pair", help="6-digit Method B pairing code from the shop dashboard")
    parser.add_argument("--headless", action="store_true", help="Run in terminal mode without opening the setup GUI")
    parser.add_argument("--check-only", action="store_true", help="Validate configuration and exit")
    args = parser.parse_args(argv)

    if args.check_only:
        try:
            cfg = load_config()
            print(f"Configuration valid for {cfg.server_url}")
            return 0
        except ConfigurationError as exc:
            print(f"Configuration error: {exc}", file=sys.stderr)
            return 2

    if not args.pair and not args.headless:
        from .gui import run_gui
        run_gui()
        return 0

    state = load_saved_state()
    server_url = (args.server or state.get("server_url") or "").strip()
    token = (state.get("visual_agent_token") or "").strip()

    if args.pair:
        if not server_url:
            print("--server is required when pairing with --pair", file=sys.stderr)
            return 2
        state = pair_visual_agent(server_url, args.pair)
        server_url = state["server_url"]
        token = state["visual_agent_token"]
        print(f"Paired Method B agent for shop {state.get('shop_name') or state['shop_id']}.")

    if not server_url or not token:
        try:
            cfg = load_config()
            state = pair_visual_agent(cfg.server_url, cfg.pairing_code)
            server_url = state["server_url"]
            token = state["visual_agent_token"]
        except ConfigurationError:
            print(
                "Method B agent is not paired yet. Run without --headless for the setup window, or pass --server and --pair.",
                file=sys.stderr,
            )
            return 2

    runner = VisualAgentRunner(server_url, token, shop_id=state.get("shop_id", ""))
    runner.run_forever()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
