import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock

from coo_particles_client.api import ApiRouter
from coo_particles_client.config import ClientConfig
from coo_particles_client.http_utils import HttpResult
from coo_particles_client.optimizer import OptimizationService
from coo_particles_client.plugin_manager import PluginManager
from coo_particles_client.project_store import ProjectStore
from coo_particles_client.social import BilibiliStatService


class ApiRouterTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        config = ClientConfig(
            root_dir=root,
            data_dir=root / "data",
            runtime_dir=root / "runtime",
            web_dist_dir=root / "web",
            web_root=None,
            plugin_dirs=(),
        )
        projects = ProjectStore(config.data_dir / "projects")
        plugins = PluginManager(config.plugin_dirs, config.data_dir, projects)
        self.api = ApiRouter(
            config=config,
            projects=projects,
            plugins=plugins,
            social=Mock(spec=BilibiliStatService),
            optimizer=Mock(spec=OptimizationService),
        )

    def test_project_paths_decode_once_and_reserve_recent_list(self):
        project = {"tool": "custom/tool", "id": "item%20a", "name": "Pulse"}
        saved = self.api.dispatch("POST", "/api/projects/save", {}, project, {})
        path = "/api/projects/custom%2Ftool/item%2520a"
        self.assertEqual(self.api.dispatch("GET", path, {}, {}, {}).body, saved.body)

        query = {"tool": ["custom/tool", "other"], "q": ["", "ignored"]}
        recent = self.api.dispatch("GET", "/api/projects/recent/list", {}, {}, {})
        self.assertEqual(recent.body["items"][0]["id"], project["id"])
        self.assertEqual(self.api.dispatch("GET", "/api/projects", query, {}, {}).body, recent.body)
        reserved = self.api.dispatch("DELETE", "/api/projects/recent/list", {}, {}, {})
        self.assertEqual((reserved.status, reserved.body), (404, {"message": "API route not found."}))

        self.assertEqual(self.api.dispatch("DELETE", path, {}, {}, {}).body, {"ok": True})
        missing = self.api.dispatch("GET", path, {}, {}, {})
        self.assertEqual((missing.status, missing.body), (404, {"message": "Project not found."}))

    def test_plugin_receives_decoded_path_and_unmodified_request_and_result(self):
        result = HttpResult(b"payload", 202, {"X-Plugin": "ok"}, "application/octet-stream")
        handler = Mock(return_value=result)
        self.api.plugins.add_route("demo", "POST", "/run/nested path", handler)
        path = "/api/plugins/%64emo/run/nested%20path"
        query = {"tag": ["", "one", "two"]}
        response = self.api.dispatch("POST", path, query, [0, False], {"X-Trace": "abc"})
        self.assertIs(response, result)
        request = handler.call_args.args[0]
        self.assertEqual(request.path, "/run/nested path")
        self.assertEqual(request.query, query)
        self.assertEqual(request.body, [0, False])
        self.assertEqual(request.headers, {"X-Trace": "abc"})
        missing = self.api.dispatch("GET", path, {}, {}, {})
        self.assertEqual((missing.status, missing.body), (404, {"message": "Plugin route not found."}))

    def test_validation_and_service_failures_keep_their_status_and_message(self):
        invalid = self.api.dispatch("POST", "/api/projects/save", {}, [], {})
        self.assertEqual((invalid.status, invalid.body), (400, {"message": "tool cannot be empty"}))
        self.api.optimizer.prewarm.side_effect = OSError("assets unavailable")
        failed = self.api.dispatch("POST", "/api/optimize/prewarm", {}, {}, {})
        self.assertEqual((failed.status, failed.body), (500, {"message": "assets unavailable"}))


class OptimizationServiceTests(unittest.TestCase):
    def test_prewarm_refreshes_indexes_and_assets_but_status_only_reads(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            web = root / "web"
            projects = Mock(spec=ProjectStore)
            projects.count.return_value = 3
            plugins = Mock(spec=PluginManager)
            plugins.list_plugins.return_value = [{"id": "demo"}]
            optimizer = OptimizationService(web_dist_dir=web, data_dir=root, projects=projects, plugins=plugins)

            before = optimizer.status()
            self.assertFalse(before["webDistReady"])
            self.assertIsNone(before["assetSnapshot"])
            self.assertEqual(before["dataDir"], str(root))
            self.assertEqual(before["webDist"], str(web))
            projects.list_projects.assert_not_called()
            plugins.reload.assert_not_called()

            web.mkdir()
            (web / "index.html").write_bytes(b"web")
            (root / "unrelated").write_bytes(b"data")
            warmed = optimizer.prewarm()
            self.assertEqual(warmed["projectCount"], 3)
            self.assertEqual(warmed["pluginCount"], 1)
            self.assertEqual(
                warmed["assetSnapshot"],
                {"files": 1, "bytes": 3, "largest": [{"path": "index.html", "bytes": 3}]},
            )

            (web / "app.js").write_bytes(b"code")
            projects.count.return_value = 4
            status = optimizer.status()
            self.assertTrue(status["webDistReady"])
            self.assertEqual(status["projectCount"], 4)
            self.assertEqual(status["plugins"], [{"id": "demo"}])
            self.assertEqual(status["assetSnapshot"], warmed["assetSnapshot"])
            projects.list_projects.assert_called_once_with({})
            plugins.reload.assert_called_once_with()
            self.assertEqual(optimizer.prewarm()["assetSnapshot"]["files"], 2)


if __name__ == "__main__":
    unittest.main()
