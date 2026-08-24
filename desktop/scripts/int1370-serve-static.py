#!/usr/bin/env python3
"""Serve one static HTML file on 127.0.0.1 for INT-1370 demo origins."""
from __future__ import annotations

import http.server
import pathlib
import sys


def main() -> None:
    if len(sys.argv) != 3:
        print(f"usage: {sys.argv[0]} <port> <html-file>", file=sys.stderr)
        raise SystemExit(2)
    port = int(sys.argv[1])
    page = pathlib.Path(sys.argv[2]).read_text(encoding="utf-8")

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self) -> None:  # noqa: N802
            body = page.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def log_message(self, fmt: str, *args: object) -> None:
            return

    with http.server.HTTPServer(("127.0.0.1", port), Handler) as server:
        print(f"serving {sys.argv[2]} at http://127.0.0.1:{port}/", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    main()
