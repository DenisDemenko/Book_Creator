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
