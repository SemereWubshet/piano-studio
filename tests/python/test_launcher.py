import threading
import urllib.error
import urllib.request

import pytest

import launcher


@pytest.fixture()
def isolated_server(tmp_path, monkeypatch):
    scores_dir = tmp_path / "scores"
    scores_dir.mkdir()
    sample = scores_dir / "sample.abc"
    sample.write_text("X:1\nT:Sample\nK:C\nC D E F |]\n", encoding="utf-8")

    monkeypatch.setattr(launcher, "SCORES_DIR", str(scores_dir))
    server = launcher.ReusableServer(("127.0.0.1", 0), launcher.PianoHandler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{port}", scores_dir
    finally:
        server.shutdown()
        server.server_close()


_NO_PROXY_OPENER = urllib.request.build_opener(urllib.request.ProxyHandler({}))


def _request(url, method="GET", data=None):
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Length", str(len(data)))
    try:
        with _NO_PROXY_OPENER.open(req, timeout=5) as resp:
            return resp.status, resp.read().decode("utf-8")
    except urllib.error.HTTPError as exc:
        return exc.code, exc.read().decode("utf-8")


def test_get_latest_mtime(tmp_path, monkeypatch):
    missing_dir = tmp_path / "does_not_exist"
    monkeypatch.setattr(launcher, "SCORES_DIR", str(missing_dir))
    assert launcher.get_latest_mtime() == 0

    scores_dir = tmp_path / "scores"
    scores_dir.mkdir()
    monkeypatch.setattr(launcher, "SCORES_DIR", str(scores_dir))
    assert launcher.get_latest_mtime() > 0

    abc_file = scores_dir / "piece.abc"
    abc_file.write_text("X:1\nT:Piece\nK:C\nC |]\n", encoding="utf-8")
    assert launcher.get_latest_mtime() >= abc_file.stat().st_mtime


def test_heartbeat_returns_mtime(isolated_server):
    base_url, _ = isolated_server
    status, body = _request(f"{base_url}/heartbeat")
    assert status == 200
    assert float(body) > 0


def test_save_and_delete_score_lifecycle(isolated_server):
    base_url, scores_dir = isolated_server
    content = "X:1\nT:Test Etude\nK:C\nC D E F |]\n"

    status, body = _request(
        f"{base_url}/save/test_etude.abc",
        method="POST",
        data=content.encode("utf-8"),
    )
    assert status == 200
    assert "Saved" in body
    saved_file = scores_dir / "test_etude.abc"
    assert saved_file.read_text(encoding="utf-8") == content

    status, body = _request(f"{base_url}/delete/test_etude.abc", method="POST", data=b"")
    assert status == 200
    assert "Deleted" in body
    assert not saved_file.exists()


def test_save_and_delete_reject_invalid_and_protected_filenames(isolated_server, tmp_path):
    base_url, _ = isolated_server

    for bad_path in ["/save/..%2Fescape.abc", "/save/sub%2Ffile.abc", "/save/not_abc.txt"]:
        status, _ = _request(f"{base_url}{bad_path}", method="POST", data=b"X:1\n")
        assert status == 400
    assert not (tmp_path / "escape.abc").exists()

    for bad_del in ["/delete/sample.abc", "/delete/..%2Fescape.abc", "/delete/bad.txt"]:
        status, _ = _request(f"{base_url}{bad_del}", method="POST", data=b"")
        assert status == 400
