"""Materialize only the installed offline navigation payload, before importing it."""

import hashlib
import json
import os
from pathlib import Path
import stat
import tempfile
from zipfile import ZipFile


def _matches(directory, archive, names):
    # The cache is user-writable. Reject extra importable files as well as
    # changes to known files. Never use an unverified .pth or native module.
    if directory.is_symlink() or directory.is_junction() or not directory.is_dir():
        return False
    expected = set(names)
    folders = set()
    for name in names:
        parent = name.rpartition("/")[0]
        while parent and parent not in folders:
            folders.add(parent)
            parent = parent.rpartition("/")[0]
    # Windows directory enumeration already carries attributes and size.
    # Reuse these facts rather than stat'ing every file several times.
    pending = [(directory, "")]
    while pending:
        root, prefix = pending.pop()
        with os.scandir(root) as entries:
            for entry in entries:
                relative = prefix + entry.name
                info = entry.stat(follow_symlinks=False)
                if getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
                    return False
                if stat.S_ISDIR(info.st_mode):
                    if relative not in folders:
                        return False
                    pending.append((entry.path, relative + "/"))
                    continue
                if (relative not in expected or not stat.S_ISREG(info.st_mode)
                        or info.st_size != archive.getinfo(relative).file_size):
                    return False
                with open(entry.path, "rb") as file:
                    if file.read() != archive.read(relative):
                        return False
                expected.remove(relative)
    return not expected


def navigation_payload(assets, workspace):
    bundle = assets / "navigation.zip"
    if not bundle.exists():
        return assets
    manifest = json.loads((assets.parent.parent / "manifest.json").read_bytes())
    hashes = [item["sha256"] for item in manifest["files"]
              if item["path"] == "runtime/assets/navigation.zip"]
    with bundle.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if hashes != [digest]:
            raise ValueError("Code navigation archive integrity check failed")
        stream.seek(0)
        with ZipFile(stream) as archive:
            names = archive.namelist()
            seen = set()
            for name in names:
                parts = name.split("/")
                if (len(parts) < 2 or parts[0] not in {"serena", "pyright"}
                        or "\\" in name or ":" in name or name.casefold() in seen
                        or any(not part or part.endswith((".", " ")) for part in parts)):
                    raise ValueError("Invalid code navigation archive path")
                seen.add(name.casefold())
            if not {"serena/serena/cli.py", "serena/mcp/__init__.py",
                    "pyright/dist/pyright-langserver.js"}.issubset(names):
                raise ValueError("Incomplete code navigation archive")
            home = os.environ.get("CODEBUDDY_HOME")
            parent = Path(home) / "cache" if home else Path(tempfile.gettempdir())
            cache = parent.resolve() / "CodeBuddy-navigation"
            if cache.is_symlink() or cache.is_junction() or cache.resolve().is_relative_to(workspace):
                raise ValueError("Navigation cache must be outside the workspace")
            cache.mkdir(parents=True, exist_ok=True)
            target = cache / digest[:24]
            if target.exists():
                if _matches(target, archive, names):
                    return target
                raise ValueError(f"Invalid navigation cache. Move this directory aside and retry: {target}")
            # A crash or concurrent first use must never publish half a tree.
            with tempfile.TemporaryDirectory(dir=cache) as temp:
                stage = Path(temp) / "payload"
                archive.extractall(stage)
                try:
                    stage.rename(target)
                except FileExistsError:
                    if not _matches(target, archive, names):
                        raise
            return target
