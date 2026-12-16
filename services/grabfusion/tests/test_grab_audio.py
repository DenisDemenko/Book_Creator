import httpx
from fastapi.testclient import TestClient
from grabfusion.app import create_app
from grabfusion.settings import Settings
from grabfusion.web import COOKIE


def test_audio_proxy(tmp_path):
    requests = []

    def studio(req):
        assert req.url.path == "/api/external/v1/photo-drafts/audio"
        assert req.headers["authorization"] == "Bearer test-secret"
        requests.append(req)
        return httpx.Response(200, json={"remaining": 19200000})

    app = create_app(Settings(session_db=str(tmp_path / "sessions.db")),
                     studio_transport=httpx.MockTransport(studio))
    with TestClient(app) as c:
        assert c.post("/api/audio", json={"action": "status"}).status_code == 401
        assert not requests
        c.cookies.set(COOKIE, app.state.deps.store.create("test-secret", "Test").sid)
        r = c.post("/api/audio", json={"action": "status"})
        assert r.status_code == 200 and r.json() == {"remaining": 19200000}
        assert len(requests) == 1
        assert "static/audio.js" in c.get("/").text
        assert "static/audio.js" in c.get("/sw.js").text


def test_voice_assets_update_together(tmp_path):
    import re
    from unittest.mock import patch

    for version in ("old", "current"):
        with patch("grabfusion.app.static_version", return_value=version):
            app = create_app(Settings(session_db=str(tmp_path / "sessions.db")))
        with TestClient(app) as c:
            html = c.get("/").text
            worker = c.get("/sw.js").text
            urls = re.findall(r'"(static/[^"]+\.(?:css|js)(?:\?[^"]*)?)"', html)
            assert len(urls) >= 6
            assert all(url.endswith("?v=" + version) and f'"{url}"' in worker for url in urls)
            assert urls.index(f"static/audio.js?v={version}") < urls.index(f"static/app.js?v={version}")
            script = c.get(f"/static/app.js?v={version}").text
            assert "Голосовий опис" in script
            assert "Надиктувати власний опис" in script and "Доповнити опис ШІ" in script


def test_drawing_text_roundtrip(tmp_path):
    import json
    digest = "a" * 64
    key = "12345678-1111-2222-3333-123456789abc"
    calls = []

    def studio(req):
        calls.append(req.method)
        assert req.headers["authorization"] == "Bearer test-secret"
        if req.method == "GET":
            assert req.url.params["digest"] == digest and req.url.params["textOnly"] == "1"
            return httpx.Response(200, json={"materials": [{"id": key, "sheet": 1, "text": "A", "image": "skip"}]})
        assert req.method == "PUT" and req.url.path.endswith("/materials/" + key)
        assert json.loads(req.content) == {"sheet": 1, "text": "A B", "expectedText": "A", "digest": digest}
        return httpx.Response(200, json={"id": key, "sheet": 1})

    app = create_app(Settings(session_db=str(tmp_path / "sessions.db")), studio_transport=httpx.MockTransport(studio))
    with TestClient(app) as c:
        url = "/api/drawing-materials/books/book1/materials"
        assert c.get(url, params={"digest": digest}).status_code == 401
        c.cookies.set(COOKIE, app.state.deps.store.create("test-secret", "Test").sid)
        assert c.get(url, params={"digest": digest}).json()["materials"] == [{"id": key, "sheet": 1, "text": "A"}]
        data = {"sheet": 1, "text": "A B", "expectedText": "A", "digest": digest, "clearImage": True}
        assert c.put(url + "/" + key, json=data).status_code == 200
        assert c.put(url + "/" + key, json={**data, "slot": 1, "text": "a" * 261}).status_code == 400
        assert calls == ["GET", "PUT"]


def test_drawing_pdf_preview(tmp_path):
    digest = "c" * 64
    def studio(req):
        assert req.url.path.endswith("/books/test/pdf")
        assert req.headers["authorization"] == "Bearer test-secret"
        assert req.url.params["digest"] == digest
        return httpx.Response(200, content=b"%PDF-preview", headers={"content-type": "application/pdf"})

    app = create_app(Settings(session_db=str(tmp_path / "sessions.db")), studio_transport=httpx.MockTransport(studio))
    with TestClient(app) as c:
        url = "/api/drawing-materials/books/test/pdf"
        assert c.get(url, params={"digest": digest}).status_code == 401
        c.cookies.set(COOKIE, app.state.deps.store.create("test-secret", "Test").sid)
        assert c.get(url, params={"digest": "bad"}).status_code == 400
        r = c.get(url, params={"digest": digest})
        assert r.content == b"%PDF-preview" and "no-store" in r.headers["cache-control"]
