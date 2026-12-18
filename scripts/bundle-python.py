"""Build the Windows interpreter's standard import zip without installing packages."""

import sys
from pathlib import Path
from zipfile import ZipFile, ZipInfo


library, destination = map(Path, sys.argv[1:3])
version = f"{sys.version_info.major}{sys.version_info.minor}"
with ZipFile(destination / f"python{version}.zip", "x") as archive:
    for package in sys.argv[3:]:
        root = library / package
        if not (root / "__init__.py").is_file():
            raise ValueError(f"Missing Python package: {package}")
        for file in sorted(root.rglob("*")):
            if file.is_symlink() or file.is_junction() or file.suffix.lower() in {".pyd", ".dll"}:
                raise ValueError(f"Python package requires native files: {file}")
            if file.is_file() and "__pycache__" not in file.parts:
                archive.writestr(ZipInfo(file.relative_to(root.parent).as_posix()), file.read_bytes())
