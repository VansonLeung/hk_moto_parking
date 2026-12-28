"""Local web server with independent, atomic snapshots for each feed."""
import gzip
import json
import os
import threading
import time
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

from parking import CREDIT, read_streets, read_parks

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "cache"
WEB = ROOT.parent / "frontend/pwa_web/dist"
FEEDS = {"/v1/parking.geojson": (read_streets, 86400), "/v1/availability.json": (read_parks, 120)}


def refresh(path, load, interval):
    while True:
        try:
            snapshot = load()
            snapshot.update(fetchedAt=datetime.now(timezone.utc).isoformat(), attribution=CREDIT)
            if path.exists() and interval == 86400:
                previous = json.loads(gzip.decompress(path.read_bytes()))
                if len(snapshot["features"]) < len(previous["features"]) * 0.8:
                    raise ValueError("Unexpected street count drop, keeping previous snapshot")
            tmp = path.with_suffix(".tmp")
            tmp.write_bytes(gzip.compress(json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")).encode()))
            tmp.replace(path)
            print(path.name, len(snapshot["features"]), "locations", flush=True)
            time.sleep(interval)
        except Exception as error:
            print(path.name, "refresh failed", error, flush=True)
            time.sleep(60)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(WEB))

    def do_GET(self):
        url = urlsplit(self.path).path
        if url not in FEEDS:
            return super().do_GET()
        path = CACHE / Path(url).name
        if not path.exists():
            self.send_error(503, "Waiting for initial import")
            return
        tag = str(path.stat().st_mtime_ns)
        if self.headers.get("If-None-Match") == '"' + tag + '"':
            self.send_response(304)
            self.end_headers()
            return
        raw = path.read_bytes()
        self.send_response(200)
        if "gzip" in self.headers.get("Accept-Encoding", ""):
            self.send_header("Content-Encoding", "gzip")
        else:
            raw = gzip.decompress(raw)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("ETag", '"' + tag + '"')
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", int(os.environ.get("PORT", "8765"))), Handler)
    for url, (load, interval) in FEEDS.items():
        path = CACHE / Path(url).name
        wait = max(0, path.stat().st_mtime + interval - time.time()) if path.exists() else 0
        worker = threading.Timer(wait, refresh, (path, load, interval))
        worker.daemon = True
        worker.start()
    print(f"Listening at http://127.0.0.1:{server.server_port}", flush=True)
    server.serve_forever()
