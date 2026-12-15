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
