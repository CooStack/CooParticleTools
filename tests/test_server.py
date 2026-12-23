import json
import tempfile
import unittest
import urllib.error
import urllib.request
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock

from coo_particles_client.config import ClientConfig
from coo_particles_client.http_utils import HttpResult
from coo_particles_client.runtime import ClientRuntime
from coo_particles_client.server import _cache_control_for, make_handler


class ServerTests(unittest.TestCase):
    def start_client(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        web = root / "web"
        web.mkdir()
        (web / "index.html").write_bytes(b"<html>ok</html>")
        config = ClientConfig(
            root_dir=root,
            data_dir=root / "data",
            runtime_dir=root / "runtime",
            web_dist_dir=web,
            web_root=None,
            plugin_dirs=(root / "plugins",),
            port=39800,
        )
        runtime = ClientRuntime(config)
        self.addCleanup(runtime.stop)
        return runtime.start().url.rstrip("/")

    def test_cancelled_editor_request_stops_writing_after_disconnect(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            (root / "index.html").write_text("editor", encoding="utf-8")
            handler = make_handler(root, Mock())
            for error in (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
                with self.subTest(error=error):
                    request = Mock()
                    request.makefile.return_value = BytesIO(b"GET / HTTP/1.1\r\n\r\n")
                    request.sendall.side_effect = [None, error()]
                    response = handler(request, ("127.0.0.1", 1), None)
                    self.assertTrue(response.close_connection)
                    self.assertEqual(request.sendall.call_count, 2)

    def test_local_asset_responses_are_revalidated(self):
        root = Path("C:/tmp/coo-particles-cache-test")
        for asset in (
            root / "assets" / "legacy" / "builder.js",
            root / "legacy" / "assets" / "composition_builder" / "js" / "main.js",
        ):
            self.assertEqual(_cache_control_for(asset, root), "no-cache")

    def test_transport_preserves_query_body_headers_and_binary_response(self):
        dispatch = Mock(return_value=HttpResult(b"\x00\xff", 201, {"X-Reply": "yes"}, "application/octet-stream"))
        request = Mock()
        request.makefile.return_value = BytesIO(
            b"POST /api/plugins/sample/a%2Fb?tag=&tag=a+b HTTP/1.1\r\n"
            b"Content-Length: 3\r\nX-Trace: abc\r\n\r\n[0]"
        )
        handler = make_handler(Path("unused"), dispatch)
        handler(request, ("127.0.0.1", 1), None)
        dispatch.assert_called_once_with(
            "POST", "/api/plugins/sample/a%2Fb", {"tag": ["", "a b"]}, [0], {"Content-Length": "3", "X-Trace": "abc"}
        )
        response = b"".join(call.args[0] for call in request.sendall.call_args_list)
        headers, body = response.split(b"\r\n\r\n", 1)
        self.assertIn(b"201 Created", headers)
        self.assertIn(b"X-Reply: yes", headers)
        self.assertIn(b"Content-Type: application/octet-stream", headers)
        self.assertIn(b"Content-Length: 2", headers)
        self.assertEqual(body, b"\x00\xff")

    def test_health_and_project_api(self):
        base = self.start_client()
        with urllib.request.urlopen(f"{base}/api/health", timeout=2) as response:
            health = json.loads(response.read().decode("utf-8"))
        self.assertTrue(health["ok"])

        payload = json.dumps({"tool": "generator", "name": "Pulse", "payload": {"count": 4}}).encode("utf-8")
        request = urllib.request.Request(
            f"{base}/api/projects/save",
            data=payload,
            method="POST",
            headers={"Content-Type": "application/json"},
        )
        with urllib.request.urlopen(request, timeout=2) as response:
            saved = json.loads(response.read().decode("utf-8"))
        self.assertEqual(saved["tool"], "generator")

        with urllib.request.urlopen(f"{base}/api/projects?tool=generator", timeout=2) as response:
            items = json.loads(response.read().decode("utf-8"))["items"]
        self.assertEqual(items[0]["id"], saved["id"])

        with urllib.request.urlopen(f"{base}/api/optimize/prewarm", data=b"{}", timeout=2) as response:
            warmed = json.load(response)
        with urllib.request.urlopen(f"{base}/api/optimize/status", timeout=2) as response:
            status = json.load(response)
        self.assertEqual(warmed["projectCount"], 1)
        self.assertEqual(status["assetSnapshot"], warmed["assetSnapshot"])

    def test_api_errors_do_not_fall_back_to_the_frontend(self):
        base = self.start_client()
        with self.assertRaises(urllib.error.HTTPError) as invalid:
            urllib.request.urlopen(f"{base}/api/projects/save", data=b"not json", timeout=2)
        with invalid.exception as response:
            self.assertEqual(response.code, 400)
            self.assertEqual(json.load(response), {"message": "tool cannot be empty"})

        with self.assertRaises(urllib.error.HTTPError) as missing:
            urllib.request.urlopen(f"{base}/api", timeout=2)
        with missing.exception as response:
            self.assertEqual(response.code, 404)
            self.assertEqual(json.load(response), {"message": "API route not found."})

    def test_static_fallback_head_and_revalidation(self):
        base = self.start_client()
        with urllib.request.urlopen(f"{base}/apiary", timeout=2) as response:
            self.assertEqual(response.read(), b"<html>ok</html>")
            self.assertEqual(response.headers["Cache-Control"], "no-cache")
            etag = response.headers["ETag"]
        with urllib.request.urlopen(urllib.request.Request(f"{base}/", method="HEAD"), timeout=2) as response:
            self.assertEqual(response.read(), b"")
            self.assertEqual(int(response.headers["Content-Length"]), len(b"<html>ok</html>"))
            self.assertEqual(response.headers["ETag"], etag)

        request = urllib.request.Request(f"{base}/", headers={"If-None-Match": etag})
        with self.assertRaises(urllib.error.HTTPError) as unchanged:
            urllib.request.urlopen(request, timeout=2)
        with unchanged.exception as response:
            self.assertEqual(response.code, 304)
            self.assertEqual(response.headers["ETag"], etag)
            self.assertEqual(response.read(), b"")


if __name__ == "__main__":
    unittest.main()
