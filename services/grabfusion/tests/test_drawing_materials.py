import base64
from io import BytesIO
import json

import httpx
from fastapi.testclient import TestClient
from PIL import Image

from grabfusion.app import create_app
from grabfusion.sessions import SessionStore
from grabfusion.settings import Settings

BASE = "/api/external/v1/photo-drafts/drawing-materials/books"
DIGEST = "a" * 64


def test_phone_selects_exact_sheet_and_forwards_text_and_compressed_jpeg():
    calls = []

    def studio(req):
        key = req.url.path
        if key.endswith("/pair"):
            return httpx.Response(201, json={"token": "nst_fixture", "record": {}, "user": {"name": "Автор"}})
        assert req.headers.get("authorization") == "Bearer nst_fixture"
        if req.method == "GET" and key == BASE:
            return httpx.Response(200, json={"books": [{"id":"BK-ENG-test", "title":"Креслення"}]})
        if req.method == "GET" and key == BASE+"/BK-ENG-test":
            return httpx.Response(200, json={"bookId":"BK-ENG-test", "digest":DIGEST,
                "sheets":[{"number":1,"format":"A3"},{"number":2,"format":"A3","slots":[{"number":1}]}]})
        calls.append((req.method,key,json.loads(req.content)))
        return httpx.Response(201, json={"id": "attached", "sheet":2})

    app=create_app(Settings(studio_url="http://studio/api/external/v1"),
                   store=SessionStore(":memory:"),studio_transport=httpx.MockTransport(studio))
    with TestClient(app) as client:
        assert client.get("/api/drawing-materials/books").status_code==401
        assert client.post("/api/pair",json={"code":"GF-OK"}).status_code==200
        assert client.get("/api/drawing-materials/books").json()["books"][0]["id"]=="BK-ENG-test"
        t=client.get("/api/drawing-materials/books/BK-ENG-test").json()
        buf=BytesIO()
        Image.new("RGB",(1800,900),"teal").save(buf,"JPEG")
        form={"digest":t["digest"],"sheet":"2","slot":"1","text":"Тяга і вісь."}
        result=client.post("/api/drawing-materials/books/BK-ENG-test/materials",data=form,files={"file":("capture.jpg",buf.getvalue(),"image/jpeg")})
        assert result.status_code==201,result.text
        method,path,body=calls.pop()
        assert (method,path)==("POST",BASE+"/BK-ENG-test/materials")
        assert body["sheet"]==2 and body["slot"]==1 and body["text"]=="Тяга і вісь." and body["digest"]==DIGEST
        assert max(Image.open(BytesIO(base64.b64decode(body["image"].split(",",1)[1]))).size)<=1600
        result=client.post("/api/drawing-materials/books/BK-ENG-test/materials",data={**form,"digest":"invalid"})
        assert result.status_code==400 and not calls


def test_saved_pdf_is_relayed_unchanged_only_through_paired_session():
    pdf = b"%PDF-1.7\nexample test bytes\n%%EOF"
    requested = []

    def studio(req):
        key = req.url.path
        if key.endswith("/pair"):
            return httpx.Response(201, json={"token": "nst_fixture", "record": {}, "user": {"name": "Автор"}})
        assert req.headers.get("authorization") == "Bearer nst_fixture"
        requested.append(key)
        if key == BASE + "/BK-ENG-test/pdf":
            return httpx.Response(200, headers={"content-type": "application/pdf"}, content=pdf)
        if key == BASE + "/other-owner/pdf":
            return httpx.Response(404, json={"kind": "drawing_material", "error": "Книгу не знайдено."})
        if key == BASE + "/html/pdf":
            return httpx.Response(200, headers={"content-type": "text/html"}, content=b"<html>login</html>")
        return httpx.Response(404, json={"error": "missing"})

    app = create_app(Settings(studio_url="http://studio/api/external/v1"),
                     store=SessionStore(":memory:"), studio_transport=httpx.MockTransport(studio))
    with TestClient(app) as client:
        prefix = "/api/drawing-materials/books/"
        assert client.get(prefix + "BK-ENG-test/pdf").status_code == 401 and not requested
        assert client.post("/api/pair", json={"code": "GF-OK"}).status_code == 200
        result = client.get(prefix + "BK-ENG-test/pdf")
        assert result.status_code == 200 and result.content == pdf
        assert result.headers["content-type"] == "application/pdf"
        assert result.headers["cache-control"] == "private, no-store"
        assert result.headers["content-disposition"].startswith("inline")
        assert result.headers["x-content-type-options"] == "nosniff"
        assert client.get(prefix + "other-owner/pdf").status_code == 404
        assert client.get(prefix + "html/pdf").status_code == 502
