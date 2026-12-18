from __future__ import annotations

import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from coo_particles_client.frontend import FrontendManager


class FrontendManagerTests(unittest.TestCase):
    def test_failed_build_does_not_cache_or_copy_an_older_dist(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web = root / "web"
            (web / "dist").mkdir(parents=True)
            (web / "dist/index.html").write_text("old source dist", encoding="utf-8")
            target = root / "target"
            target.mkdir()
            (target / "index.html").write_text("last working build", encoding="utf-8")
            manager = FrontendManager(web, target, root / "runtime")
            with patch.object(manager, "_build_with_vite", side_effect=RuntimeError("compile failed")):
                with self.assertRaisesRegex(RuntimeError, "will not load an older build"):
                    manager.ensure_ready()
            self.assertEqual((target / "index.html").read_text(encoding="utf-8"), "last working build")
            self.assertFalse(manager.cache_file.exists())

    def test_prebuilt_cache_cannot_hide_changed_sources_on_normal_startup(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web = root / "web"
            (web / "dist").mkdir(parents=True)
            (web / "dist/index.html").write_text("old build", encoding="utf-8")
            manager = FrontendManager(web, root / "target", root / "runtime")
            manager.ensure_ready(skip_build=True)
            self.assertEqual(manager.ensure_ready(skip_build=True).source, "cache")
            def build():
                (manager.target_dist / "index.html").write_text("current build", encoding="utf-8")
            with patch.object(manager, "_build_with_vite", side_effect=build) as compile_frontend:
                self.assertEqual(manager.ensure_ready().source, "vite")
                compile_frontend.assert_called_once()
            self.assertEqual((manager.target_dist / "index.html").read_text(encoding="utf-8"), "current build")
            self.assertEqual(manager.ensure_ready().source, "cache")

    def test_failed_vite_compile_uses_staging_and_preserves_last_build(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web = root / "web"
            web.mkdir()
            (web / "package.json").write_text("{}", encoding="utf-8")
            target = root / "target"
            target.mkdir()
            (target / "index.html").write_text("last working build", encoding="utf-8")
            manager = FrontendManager(web, target, root / "runtime")
            with patch.object(manager, "_resolve_node", return_value="node"), \
                 patch.object(manager, "_find_vite_bin", return_value=web / "vite.js"), \
                 patch("coo_particles_client.frontend.subprocess.run", side_effect=RuntimeError("compile failed")) as run:
                with self.assertRaisesRegex(RuntimeError, "will not load an older build"):
                    manager.ensure_ready()
                command = run.call_args.args[0]
                self.assertNotEqual(Path(command[command.index("--outDir") + 1]), target)
            self.assertEqual((target / "index.html").read_text(encoding="utf-8"), "last working build")
            self.assertEqual(list(manager.runtime_dir.glob("frontend-build-*")), [])

    def test_public_sync_preserves_generated_vue_documents_and_repairs_missing_entries(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web = root / "web"
            entry = Path("editors/assets/composition_builder/bezier_tool.html")
            for base in [web, web / "dist"]:
                (base / entry).parent.mkdir(parents=True)
                (base / entry).write_text("<body>Vue entry</body>", encoding="utf-8")
            (web / "dist/index.html").write_text("app", encoding="utf-8")
            public = web / "public/editors/assets/composition_builder"
            public.mkdir(parents=True)
            (public / "style.css").write_text("body {}", encoding="utf-8")
            manager = FrontendManager(web, root / "target", root / "runtime")
            manager.ensure_ready(skip_build=True)
            self.assertTrue((manager.target_dist / entry).is_file())
            (manager.target_dist / entry).unlink()
            result = manager.ensure_ready(skip_build=True)
            self.assertEqual(result.source, "source-dist")
            self.assertTrue((manager.target_dist / entry).is_file())
            self.assertEqual(manager.ensure_ready(skip_build=True).source, "cache")
            self.assertTrue((manager.target_dist / entry).is_file())

    def test_source_signature_tracks_entry_html(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web_root = root / "web"
            web_root.mkdir()
            entry = web_root / "index.html"
            entry.write_text("<title>before</title>", encoding="utf-8")
            manager = FrontendManager(web_root, root / "dist", root / "runtime")

            before = manager._source_signature()
            entry.write_text("<title>after</title>", encoding="utf-8")
            after = manager._source_signature()

            self.assertNotEqual(before["hash"], after["hash"])

    def test_cache_hit_refreshes_public_assets(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            web_root = root / "web"
            public_legacy = web_root / "public" / "legacy" / "nested"
            public_legacy.mkdir(parents=True)
            (web_root / "index.html").write_text("<title>app</title>", encoding="utf-8")
            source_file = public_legacy / "preview.js"
            source_file.write_text("new", encoding="utf-8")
            (public_legacy.parent / "conflict").mkdir()
            (public_legacy.parent / "conflict" / "next.js").write_text("next", encoding="utf-8")

            target = root / "dist"
            target.mkdir()
            (target / "index.html").write_text("<title>app</title>", encoding="utf-8")
            target_file = target / "legacy" / "nested" / "preview.js"
            target_file.parent.mkdir(parents=True)
            target_file.write_text("old", encoding="utf-8")
            (target / "legacy" / "stale.js").write_text("stale", encoding="utf-8")
            (target / "legacy" / "conflict").write_text("old conflict", encoding="utf-8")
            public_assets = web_root / "public" / "assets"
            public_assets.mkdir()
            (public_assets / "icon.svg").write_text("new icon", encoding="utf-8")
            bundle = target / "assets" / "app-hash.js"
            bundle.parent.mkdir()
            bundle.write_text("built", encoding="utf-8")

            manager = FrontendManager(web_root, target, root / "runtime")
            manager.runtime_dir.mkdir()
            signature = manager._source_signature()
            manager._write_cache(signature, source="source-dist")

            result = manager.ensure_ready(skip_build=True)

            self.assertEqual(result.source, "cache")
            self.assertEqual(target_file.read_text(encoding="utf-8"), "new")
            self.assertFalse((target / "legacy" / "stale.js").exists())
            self.assertEqual(bundle.read_text(encoding="utf-8"), "built")
            self.assertEqual((bundle.parent / "icon.svg").read_text(encoding="utf-8"), "new icon")
            self.assertEqual(
                (target / "legacy" / "conflict" / "next.js").read_text(encoding="utf-8"),
                "next",
            )

            manager.cache_file.write_text("{}", encoding="utf-8")
            result = manager.ensure_ready(skip_build=True)
            self.assertEqual(result.source, "existing-target")


if __name__ == "__main__":
    unittest.main()
