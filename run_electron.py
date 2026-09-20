"""Compatibility entry point for launching the Electron development shell."""

from __future__ import annotations

import runpy
from pathlib import Path


if __name__ == "__main__":
    runpy.run_path(str(Path(__file__).resolve().parent / "scripts" / "run_electron.py"), run_name="__main__")
