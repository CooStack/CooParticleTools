from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path

from .plugin_manager import PluginManager
from .project_store import ProjectStore


class OptimizationService:
    def __init__(self, *, web_dist_dir: Path, data_dir: Path, projects: ProjectStore, plugins: PluginManager):
        self.web_dist_dir = web_dist_dir
        self.data_dir = data_dir
        self.projects = projects
        self.plugins = plugins
        self._asset_snapshot = None

    def status(self) -> dict:
        return {
            "webDistReady": (self.web_dist_dir / "index.html").exists(),
            "webDist": str(self.web_dist_dir),
            "dataDir": str(self.data_dir),
            "projectCount": self.projects.count(),
            "plugins": self.plugins.list_plugins(),
            "assetSnapshot": self._asset_snapshot,
            "generatedAt": _now_iso(),
        }

    def prewarm(self) -> dict:
        self.projects.list_projects({})
        self.plugins.reload()
        self._asset_snapshot = self._scan_assets(self.web_dist_dir)
        return {
            "ok": True,
            "projectCount": self.projects.count(),
            "pluginCount": len(self.plugins.list_plugins()),
            "assetSnapshot": self._asset_snapshot,
            "generatedAt": _now_iso(),
        }

    @staticmethod
    def _scan_assets(root: Path) -> dict:
        count = 0
        total_size = 0
        largest = []
        if root.exists():
            for path in root.rglob("*"):
                if not path.is_file():
                    continue
                try:
                    size = path.stat().st_size
                except OSError:
                    continue
                count += 1
                total_size += size
                largest.append({"path": path.relative_to(root).as_posix(), "bytes": size})
        largest.sort(key=lambda item: item["bytes"], reverse=True)
        return {"files": count, "bytes": total_size, "largest": largest[:8]}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
