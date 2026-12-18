"""Store the verified Windows language services together for Inno's outer compression."""

import re
import sys
from pathlib import Path
from zipfile import ZipFile, ZipInfo


def bundle(assets, target):
    with ZipFile(target, "x") as archive:
        for name in ("pyright", "serena"):
            for source in sorted((assets / name).rglob("*")):
                relative = source.relative_to(assets)
                if source.is_symlink() or source.is_junction():
                    raise ValueError(f"Unexpected navigation link: {relative}")
                if not source.is_file() or {".bin", ".cache", ".DS_Store"}.intersection(relative.parts):
                    continue
                if source.parent.name == "__pycache__":
                    match = re.fullmatch(r"(.+)\.cpython-\d+(?:\.opt-\d+)?\.pyc", source.name)
                    if match and (source.parent.parent / (match[1] + ".py")).is_file():
                        continue
                # Stable timestamps keep identical payloads reusable across builds.
                archive.writestr(ZipInfo(relative.as_posix()), source.read_bytes())


if __name__ == "__main__":
    bundle(Path(sys.argv[1]), Path(sys.argv[2]))
