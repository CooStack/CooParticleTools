from __future__ import annotations

import mimetypes
import socket
import threading
from collections.abc import Callable
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse

from .http_utils import HttpResult, json_result

ApiDispatch = Callable[[str, str, dict[str, list[str]], object, dict[str, str]], HttpResult]


class LocalServer:
    def __init__(self, web_dist_dir: Path, dispatch: ApiDispatch):
        self.web_dist_dir = web_dist_dir
        self.dispatch = dispatch
        self.httpd: ThreadingHTTPServer | None = None
        self.thread: threading.Thread | None = None

    def start(self, host: str, preferred_port: int) -> tuple[str, int]:
        port = find_free_port(host, preferred_port)
        handler = make_handler(self.web_dist_dir, self.dispatch)
        self.httpd = ThreadingHTTPServer((host, port), handler)
        self.thread = threading.Thread(target=self.httpd.serve_forever, name="coo-particles-client-http", daemon=True)
        self.thread.start()
        return host, port

    def stop(self) -> None:
        if self.httpd:
            self.httpd.shutdown()
            self.httpd.server_close()
        if self.thread and self.thread.is_alive():
            self.thread.join(timeout=2)


def find_free_port(host: str, preferred_port: int) -> int:
    for port in range(preferred_port, preferred_port + 50):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                probe.bind((host, port))
            except OSError:
                continue
            return port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind((host, 0))
        return int(probe.getsockname()[1])


def make_handler(web_dist_dir: Path, dispatch: ApiDispatch) -> type[BaseHTTPRequestHandler]:
    class CooToolsRequestHandler(BaseHTTPRequestHandler):
        server_version = "CooParticlesToolsClient/0.1"

        def handle_one_request(self):
            try:
                super().handle_one_request()
            except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                self.close_connection = True

        def do_OPTIONS(self):
            self.send_response(HTTPStatus.NO_CONTENT)
            self._send_common_headers()
            self.send_header("Access-Control-Allow-Methods", "GET,POST,DELETE,OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.end_headers()

        def do_HEAD(self):
            self._handle(send_body=False)

        def do_GET(self):
            self._handle()

        def do_POST(self):
            self._handle()

        def do_DELETE(self):
            self._handle()

        def log_message(self, format, *args):  # noqa: A002 - stdlib signature.
            return

        def _handle(self, send_body: bool = True):
            parsed = urlparse(self.path)
            if parsed.path == "/api" or parsed.path.startswith("/api/"):
                query = parse_qs(parsed.query, keep_blank_values=True)
                result = dispatch(self.command.upper(), parsed.path, query, self._read_json_body(), dict(self.headers))
                self._send_result(result, send_body=send_body)
                return
            self._send_static(parsed.path, send_body=send_body)

        def _read_json_body(self):
            length = int(self.headers.get("Content-Length") or "0")
            if length <= 0:
                return {}
            raw = self.rfile.read(length)
            if not raw:
                return {}
            import json

            try:
                return json.loads(raw.decode("utf-8"))
            except Exception:
                return {}

        def _send_result(self, result: HttpResult, send_body: bool = True) -> None:
            data = result.to_bytes()
            self.send_response(result.status)
            self._send_common_headers()
            self.send_header("Content-Type", result.content_type)
            for key, value in result.headers.items():
                self.send_header(key, value)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            if send_body:
                self.wfile.write(data)

        def _send_static(self, request_path: str, send_body: bool = True) -> None:
            root = web_dist_dir.resolve()
            relative = unquote(request_path).lstrip("/")
            target = (root / relative).resolve() if relative else root / "index.html"

            if not _is_inside(target, root):
                self._send_result(json_result({"message": "Forbidden."}, status=403), send_body=send_body)
                return

            if target.is_dir():
                target = target / "index.html"
            if not target.exists() or not target.is_file():
                target = root / "index.html"
            if not target.exists():
                self._send_result(json_result({"message": "Frontend build is missing."}, status=503), send_body=send_body)
                return

            stat = target.stat()
            etag = f'W/"{stat.st_mtime_ns:x}-{stat.st_size:x}"'
            if self.headers.get("If-None-Match") == etag:
                self.send_response(HTTPStatus.NOT_MODIFIED)
                self._send_common_headers()
                self.send_header("ETag", etag)
                self.end_headers()
                return

            content_type = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            data = target.read_bytes() if send_body else b""
            self.send_response(HTTPStatus.OK)
            self._send_common_headers()
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(stat.st_size))
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", _cache_control_for(target, root))
            self.end_headers()
            if send_body:
                self.wfile.write(data)

        def _send_common_headers(self):
            self.send_header("Access-Control-Allow-Origin", "*")
            self.send_header("Cross-Origin-Opener-Policy", "same-origin-allow-popups")

    return CooToolsRequestHandler


def _is_inside(path: Path, root: Path) -> bool:
    try:
        path.relative_to(root)
        return True
    except ValueError:
        return False


def _cache_control_for(path: Path, root: Path) -> str:
    try:
        relative = path.relative_to(root).as_posix()
    except ValueError:
        return "no-store"
    if relative == "index.html" or relative.endswith(".html"):
        return "no-cache"
    # The desktop client serves the frontend from a local runtime directory.
    # Legacy builder modules keep explicit query versions, but source edits can
    # happen without changing every nested import's version.  Immutable caching
    # then makes Electron keep the previous builder indefinitely, which looks
    # like the feature did not load at all.  Revalidate local assets so a
    # restarted/reloaded client always sees the current frontend build.
    if relative.startswith(("assets/", "editors/assets/", "legacy/assets/")):
        return "no-cache"
    return "public, max-age=600"
