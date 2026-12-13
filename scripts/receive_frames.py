"""Dev tool: receives turntable frames from scripts/render-turntable.html and writes them to a folder.
Usage: python scripts/receive_frames.py OUT_DIR   (listens on 127.0.0.1:8097 only)."""
import re, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

OUT = Path(sys.argv[1]); OUT.mkdir(parents=True, exist_ok=True)

class H(BaseHTTPRequestHandler):
    def _cors(self):
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()
    def do_POST(self):
        name = self.path.strip('/')
        if not re.fullmatch(r'frame-\d{2}\.png', name):
            self.send_response(400); self._cors(); self.end_headers(); return
        data = self.rfile.read(int(self.headers.get('Content-Length', 0)))
        (OUT / name).write_bytes(data)
        self.send_response(204); self._cors(); self.end_headers()

HTTPServer(('127.0.0.1', 8097), H).serve_forever()
