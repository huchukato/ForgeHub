import base64
from pathlib import Path

import pytest

from forgehub_backend.config import SETTINGS
from forgehub_backend.files import read_output_file


def test_read_output_file_reads_output(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    (tmp_path / "outputs").mkdir()
    (tmp_path / "outputs" / "out.png").write_bytes(b"pngdata")
    assert read_output_file("out.png") == b"pngdata"


def test_read_output_file_reads_input_type(tmp_path: Path, monkeypatch):
    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    (tmp_path / "uploads").mkdir()
    (tmp_path / "uploads" / "in.png").write_bytes(b"indata")
    assert read_output_file("in.png", "", "input") == b"indata"


def test_read_output_file_rejects_traversal(tmp_path: Path, monkeypatch):
    base = tmp_path / "outputs"
    base.mkdir()
    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    secret = tmp_path / "secret.txt"
    secret.write_bytes(b"secret")
    with pytest.raises(FileNotFoundError):
        read_output_file("../secret.txt")
    with pytest.raises(FileNotFoundError):
        read_output_file("secret.txt", "..")


def test_resolve_chat_images_converts_filename(tmp_path: Path, monkeypatch):
    from fastapi import HTTPException

    from forgehub_backend.main import _resolve_chat_images

    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    (tmp_path / "uploads").mkdir()
    (tmp_path / "uploads" / "forgehub_test.jpg").write_bytes(b"jpegdata")

    out = _resolve_chat_images(["forgehub_test.jpg"])
    assert out == [base64.b64encode(b"jpegdata").decode("ascii")]

    # data: URIs pass through untouched
    uri = "data:image/png;base64,aGVsbG8="
    assert _resolve_chat_images([uri]) == [uri]

    with pytest.raises(HTTPException) as exc:
        _resolve_chat_images(["missing_file.png"])
    assert exc.value.status_code == 400


def test_list_outputs_endpoint(tmp_path: Path, monkeypatch):
    from fastapi.testclient import TestClient

    from forgehub_backend.main import app

    outputs = tmp_path / "outputs"
    outputs.mkdir()
    (outputs / "a.mp4").write_bytes(b"vid")
    (outputs / "b.png").write_bytes(b"img")
    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)

    client = TestClient(app)  # no `with`: lifespan can only start once per process (MCP session manager)
    resp = client.get("/outputs")
    assert resp.status_code == 200
    names = {o["filename"] for o in resp.json()["outputs"]}
    assert names == {"a.mp4", "b.png"}


def test_list_outputs_empty_dir(tmp_path: Path, monkeypatch):
    from fastapi.testclient import TestClient

    from forgehub_backend.main import app

    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    client = TestClient(app)  # no `with`: lifespan can only start once per process (MCP session manager)
    resp = client.get("/outputs")
    assert resp.status_code == 200
    assert resp.json()["outputs"] == []


def test_thumbnail_path_image_and_concurrent(tmp_path: Path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    from PIL import Image
    from forgehub_backend.files import thumbnail_path

    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    outputs = tmp_path / "outputs"
    outputs.mkdir()
    img_path = outputs / "sample.png"
    Image.new("RGB", (640, 360), color=(120, 80, 200)).save(img_path)

    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: thumbnail_path("sample.png"), range(4)))
    assert all(p is not None and p.is_file() and p.stat().st_size > 0 for p in results)
    assert len({p.resolve() for p in results if p}) == 1


def test_thumbnail_path_short_video_retries_at_zero(tmp_path: Path, monkeypatch):
    import subprocess
    from forgehub_backend import files

    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    outputs = tmp_path / "outputs"
    outputs.mkdir()
    (outputs / "short.webm").write_bytes(b"fake")

    seen_seeks = []

    def fake_run(cmd, **kwargs):
        seek = cmd[cmd.index("-ss") + 1]
        seen_seeks.append(seek)
        out = Path(cmd[-1])
        if seek == "0":
            out.write_bytes(b"\xff\xd8\xff\xe0fakejpeg")
        return subprocess.CompletedProcess(cmd, 0, b"", b"")

    monkeypatch.setattr(files.subprocess, "run", fake_run)
    thumb = files.thumbnail_path("short.webm")
    assert seen_seeks == ["0.5", "0"]
    assert thumb is not None and thumb.is_file()
    assert thumb.read_bytes() == b"\xff\xd8\xff\xe0fakejpeg"


def test_list_outputs_pagination_and_kind_filter(tmp_path: Path, monkeypatch):
    import os
    from fastapi.testclient import TestClient
    from forgehub_backend.main import app

    monkeypatch.setattr(SETTINGS, "storage_dir", tmp_path)
    out = tmp_path / "outputs"
    out.mkdir()

    # Create 6 files with deterministic mtimes: 1 oldest video, 4 images, 1 newest audio.
    specs = [
        ("old_vid.mp4", 1000),
        ("img_1.png", 1001),
        ("img_2.png", 1002),
        ("img_3.png", 1003),
        ("img_4.png", 1004),
        ("track.mp3", 1005),
    ]
    for name, ts in specs:
        p = out / name
        p.write_bytes(b"data")
        os.utime(p, (ts, ts))

    client = TestClient(app)  # no `with`: lifespan can only start once per process (MCP session manager)
    # Page 1 (limit=2, offset=0)
    r1 = client.get("/outputs?limit=2&offset=0").json()
    assert r1["total"] == 6
    assert r1["has_more"] is True
    assert [o["filename"] for o in r1["outputs"]] == ["track.mp3", "img_4.png"]

    # Page 2 (limit=2, offset=2)
    r2 = client.get("/outputs?limit=2&offset=2").json()
    assert r2["total"] == 6
    assert r2["has_more"] is True
    assert [o["filename"] for o in r2["outputs"]] == ["img_3.png", "img_2.png"]

    # Page 3 (limit=2, offset=4)
    r3 = client.get("/outputs?limit=2&offset=4").json()
    assert r3["total"] == 6
    assert r3["has_more"] is False
    assert [o["filename"] for o in r3["outputs"]] == ["img_1.png", "old_vid.mp4"]

    # Server-side kind filter finds old video even with limit=1
    rv = client.get("/outputs?kind=video&limit=1&offset=0").json()
    assert rv["total"] == 1
    assert rv["has_more"] is False
    assert [o["filename"] for o in rv["outputs"]] == ["old_vid.mp4"]

    # Image filter paginates strictly over images
    ri = client.get("/outputs?kind=image&limit=2&offset=2").json()
    assert ri["total"] == 4
    assert ri["has_more"] is False
    assert [o["filename"] for o in ri["outputs"]] == ["img_2.png", "img_1.png"]

    # Audio filter
    ra = client.get("/outputs?kind=audio").json()
    assert ra["total"] == 1
    assert [o["filename"] for o in ra["outputs"]] == ["track.mp3"]
