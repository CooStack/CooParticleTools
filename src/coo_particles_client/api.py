from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import unquote

from .catalog import list_templates, list_tools
from .config import ClientConfig
from .exporter import build_kotlin_export
from .http_utils import HttpResult, json_result
from .optimizer import OptimizationService
from .plugin_manager import PluginManager
from .project_store import ProjectStore
from .social import BilibiliStatService


@dataclass(frozen=True)
class ApiRouter:
    config: ClientConfig
    projects: ProjectStore
    plugins: PluginManager
    social: BilibiliStatService
    optimizer: OptimizationService

    def dispatch(
        self,
        method: str,
        path: str,
        query: dict[str, list[str]],
        body: object,
        headers: dict[str, str],
    ) -> HttpResult:
        try:
            if method == "GET" and path == "/api/health":
                return json_result({"ok": True, "service": "coo-particles-client", "mode": "desktop"})

            if method == "GET" and path == "/api/catalog/tools":
                return json_result({"items": list_tools()})

            if method == "GET" and path == "/api/catalog/templates":
                return json_result({"items": list_templates(_first(query.get("tool")))})

            if method == "GET" and path == "/api/projects":
                filters = {"tool": _first(query.get("tool")), "q": _first(query.get("q"))}
                return json_result({"items": self.projects.list_projects(filters)})

            if method == "GET" and path == "/api/projects/recent/list":
                return json_result({"items": self.projects.recent_projects()})

            if method == "POST" and path == "/api/projects/save":
                return json_result(self.projects.save_project(body if isinstance(body, dict) else {}))

            project_match = _match_project_path(path)
            if project_match:
                tool, project_id = project_match
                if method == "GET":
                    item = self.projects.get_project(tool, project_id)
                    if not item:
                        return json_result({"message": "Project not found."}, status=404)
                    return json_result(item)
                if method == "DELETE":
                    return json_result(self.projects.delete_project(tool, project_id))

            if method == "POST" and path == "/api/export/kotlin":
                return json_result(build_kotlin_export(body if isinstance(body, dict) else {}))

            if method == "GET" and path == "/api/social/bilibili/stat":
                return json_result(self.social.fetch())

            if method == "GET" and path == "/api/plugins":
                return json_result({"items": self.plugins.list_plugins()})

            if method == "POST" and path == "/api/plugins/reload":
                return json_result({"items": self.plugins.reload()})

            plugin_match = _match_plugin_path(path)
            if plugin_match:
                plugin_id, plugin_path = plugin_match
                result = self.plugins.dispatch(method, plugin_id, plugin_path, query, body, headers)
                if result:
                    return result
                return json_result({"message": "Plugin route not found."}, status=404)

            if method == "GET" and path == "/api/local/status":
                return json_result(
                    {
                        "dataDir": str(self.config.data_dir),
                        "webRoot": str(self.config.web_root) if self.config.web_root else None,
                        "webDist": str(self.config.web_dist_dir),
                    }
                )

            if method == "GET" and path == "/api/optimize/status":
                return json_result(self.optimizer.status())

            if method == "POST" and path == "/api/optimize/prewarm":
                return json_result(self.optimizer.prewarm())

            return json_result({"message": "API route not found."}, status=404)
        except ValueError as exc:
            return json_result({"message": str(exc)}, status=400)
        except Exception as exc:
            return json_result({"message": str(exc)}, status=500)


def _first(values: list[str] | None) -> str:
    if not values:
        return ""
    return values[0]


def _match_project_path(path: str) -> tuple[str, str] | None:
    prefix = "/api/projects/"
    if not path.startswith(prefix):
        return None
    rest = path[len(prefix) :]
    if "/" not in rest or rest == "recent/list":
        return None
    tool, project_id = rest.split("/", 1)
    return unquote(tool), unquote(project_id)


def _match_plugin_path(path: str) -> tuple[str, str] | None:
    prefix = "/api/plugins/"
    if not path.startswith(prefix):
        return None
    rest = path[len(prefix) :]
    if not rest or "/" not in rest:
        return None
    plugin_id, plugin_path = rest.split("/", 1)
    return unquote(plugin_id), "/" + unquote(plugin_path)
