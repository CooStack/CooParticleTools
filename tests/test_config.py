from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest.mock import patch

from coo_particles_client.config import project_root


class ProjectRootTests(unittest.TestCase):
    def test_frozen_runtime_uses_executable_directory(self) -> None:
        executable = Path("C:/Program Files/CooParticlesAPI Tools/resources/backend/coo-particles-backend.exe")
        with patch.object(sys, "frozen", True, create=True), patch.object(sys, "executable", str(executable)):
            self.assertEqual(project_root(), executable.parent)


if __name__ == "__main__":
    unittest.main()
