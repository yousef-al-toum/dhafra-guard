"""Serve Dhafra Guard locally with no-cache headers (standard library only).

Usage:  python scripts/serve.py [port]      (default port 8080)
Then open http://localhost:8080 (command centre) and /field.html (field app).
"""
import functools
import http.server
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".mjs": "text/javascript"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


class Server(http.server.ThreadingHTTPServer):
    # The default backlog of 5 drops bursts of ES module requests on Windows (net::ERR_FAILED).
    request_queue_size = 128
    daemon_threads = True


def main():
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8080
    handler = functools.partial(NoCacheHandler, directory=str(ROOT))
    with Server(("127.0.0.1", port), handler) as httpd:
        print(f"Dhafra Guard running at http://localhost:{port}  (field app: /field.html). Ctrl+C to stop.")
        httpd.serve_forever()


if __name__ == "__main__":
    main()
