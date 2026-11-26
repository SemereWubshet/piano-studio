import builtins

import sync


def test_load_env_local_parses_comments_and_quotes(tmp_path, monkeypatch):
    env_file = tmp_path / ".env.local"
    monkeypatch.setattr(sync, "ENV_FILE", str(env_file))

    assert sync.load_env_local() == {}

    env_file.write_text(
        '# Comment line\n\nPIANO_STUDIO_URL="https://piano.example.com"\nOWNER_PASSPHRASE=\'my-secret\'\n',
        encoding="utf-8",
    )
    assert sync.load_env_local() == {
        "PIANO_STUDIO_URL": "https://piano.example.com",
        "OWNER_PASSPHRASE": "my-secret",
    }


def test_push_local_scores_excludes_sample_abc(tmp_path, monkeypatch):
    scores_dir = tmp_path / "scores"
    scores_dir.mkdir()
    (scores_dir / "sample.abc").write_text("X:1\nT:Sample\n", encoding="utf-8")
    (scores_dir / "etude.abc").write_text("X:1\nT:Etude\n", encoding="utf-8")
    (scores_dir / "notes.txt").write_text("ignored", encoding="utf-8")

    monkeypatch.setattr(sync, "SCORES_DIR", str(scores_dir))

    captured = {}

    def fake_api_request(base_url, path, passphrase, method="GET", payload=None):
        captured["path"] = path
        captured["method"] = method
        captured["payload"] = payload
        return {"ok": True, "count": len(payload["scores"])}

    monkeypatch.setattr(sync, "api_request", fake_api_request)
    sync.push_local_scores("https://piano.example.com", "secret")

    assert captured["path"] == "/api/save?action=push-scores"
    assert captured["method"] == "POST"
    assert list(captured["payload"]["scores"].keys()) == ["etude.abc"]


def test_review_pending_edits_handles_accept_keep_skip_and_identical(tmp_path, monkeypatch):
    scores_dir = tmp_path / "scores"
    scores_dir.mkdir()
    (scores_dir / "same.abc").write_text("same content", encoding="utf-8")
    (scores_dir / "accept_me.abc").write_text("old local", encoding="utf-8")
    (scores_dir / "keep_me.abc").write_text("keep local", encoding="utf-8")
    (scores_dir / "skip_me.abc").write_text("skip local", encoding="utf-8")

    monkeypatch.setattr(sync, "SCORES_DIR", str(scores_dir))

    pending_payload = {
        "pending": {
            "same.abc": {"content": "same content", "updatedAt": "2026-01-01"},
            "accept_me.abc": {"content": "new online", "updatedAt": "2026-01-02"},
            "keep_me.abc": {"content": "online discard", "updatedAt": "2026-01-03"},
            "skip_me.abc": {"content": "online skip", "updatedAt": "2026-01-04"},
        }
    }

    calls = []

    def fake_api_request(base_url, path, passphrase, method="GET", payload=None):
        calls.append((method, path, payload))
        if method == "GET":
            return pending_payload
        return {"ok": True}

    answers = iter(["a", "k", "s"])
    monkeypatch.setattr(sync, "api_request", fake_api_request)
    monkeypatch.setattr(builtins, "input", lambda _prompt="": next(answers))

    sync.review_pending_edits("https://piano.example.com", "secret")

    assert (scores_dir / "accept_me.abc").read_text(encoding="utf-8") == "new online"
    assert (scores_dir / "keep_me.abc").read_text(encoding="utf-8") == "keep local"
    assert (scores_dir / "skip_me.abc").read_text(encoding="utf-8") == "skip local"

    clear_calls = [c for c in calls if c[0] == "POST" and "clear-pending" in c[1]]
    assert len(clear_calls) == 1
    assert clear_calls[0][2]["filenames"] == ["same.abc", "accept_me.abc", "keep_me.abc"]
