"""Веб-API для сторінки викладача (той самий домен, cookie-сесія) → проксі до Studio.

Браузер токена не бачить: він лежить у SessionStore. Помилки віддаються у форматі Studio
`{error, kind}` з тим самим HTTP-кодом, розгалужуватись у сторінці слід за `kind`.
"""
from __future__ import annotations

import hashlib
import base64
import re
import time
from dataclasses import asdict
from typing import Any, Callable

import httpx
from fastapi import APIRouter, Depends, File, Form, Query, Request, Response, UploadFile
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from . import contract
from .errors import StudioError
from .imaging import prepare_photo
from .models import Limits
from .sessions import Session, SessionStore
from .settings import Settings
from .studio_client import StudioClient, pair_with_code, request_pair_email

COOKIE = "gf_session"


def client_ip(request: Request) -> str | None:
    """Адреса телефона: перша в X-Forwarded-For (за проксі маркетплейсу), інакше пряме з'єднання."""
    forwarded = request.headers.get("x-forwarded-for", "").split(",")[0].strip()
    return forwarded or (request.client.host if request.client else None)
LIMITS_TTL = 600.0
MAX_UPLOAD_BYTES = 40 * 1024 * 1024  # сире фото з телефона до стиснення


class Deps:
    def __init__(self, settings: Settings, store: SessionStore,
                 transport: httpx.BaseTransport | None = None):
        self.settings = settings
        self.store = store
        self.transport = transport
        self._limits: tuple[float, Limits] | None = None

    def client(self, session: Session) -> StudioClient:
        return StudioClient(self.settings.studio_url, session.token, transport=self.transport,
                            limits=self.limits_cached())

    def limits_cached(self) -> Limits:
        if self._limits and time.monotonic() - self._limits[0] < LIMITS_TTL:
            return self._limits[1]
        return Limits.from_dict(contract.default_limits())

    def remember_limits(self, limits: Limits) -> None:
        self._limits = (time.monotonic(), limits)


def error_response(e: StudioError) -> JSONResponse:
    body: dict[str, Any] = {"error": e.message, "kind": e.kind}
    if e.blockers:
        body["blockers"] = e.blockers
    return JSONResponse(body, status_code=e.status)


_STORE_ID = re.compile(r"[A-Za-z0-9_-]{6,80}")
_ITEM_ID = re.compile(r"[A-Za-z0-9_-]{16,64}")
MAX_SEALED_BYTES = 12 * 1024 * 1024 + 1024  # знімок до 10 МБ + заголовок і службові байти конверта


def build_router(deps: Deps) -> APIRouter:
    router = APIRouter(prefix="/api")

    def current(request: Request) -> Session:
        s = deps.store.get(request.cookies.get(COOKIE))
        if s is None:
            raise StudioError("unauthenticated", "Підключіть застосунок кодом зі Studio.")
        return s

    def call(session: Session, fn: Callable[[StudioClient], Any]) -> Any:
        """Виконує виклик до Studio; недійсний токен → сесію закриваємо, сторінка покаже підключення."""
        c = deps.client(session)
        try:
            return fn(c)
        except StudioError as e:
            if e.kind in {"invalid_token", "unauthenticated"}:
                deps.store.delete(session.sid)
            raise
        except httpx.TransportError:
            raise StudioError("server_error", "Studio зараз недоступна. Спробуйте за хвилину.", 502) from None
        finally:
            c.close()

    @router.get("/session")
    def get_session(request: Request) -> dict[str, Any]:
        s = deps.store.get(request.cookies.get(COOKIE))
        return {"paired": s is not None, "user": {"name": s.user_name} if s else None,
                "contractVersion": contract.contract_version()}

    @router.post("/pair")
    async def pair(request: Request, response: Response) -> dict[str, Any]:
        try:
            body = await request.json()
        except ValueError:
            body = None
        code = str(body.get("code", "")).strip() if isinstance(body, dict) else ""
        if not code:
            raise StudioError("bad_input", "Введіть код підключення зі Studio.")
        try:
            res = pair_with_code(deps.settings.studio_url, code, transport=deps.transport, client_ip=client_ip(request))
        except httpx.TransportError:
            raise StudioError("server_error", "Studio зараз недоступна. Спробуйте за хвилину.", 502) from None
        user = res.get("user") if isinstance(res.get("user"), dict) else {}
        old = request.cookies.get(COOKIE)
        deps.store.delete(old)
        s = deps.store.create(res["token"], str(user.get("name") or user.get("email") or ""))
        response.set_cookie(COOKIE, s.sid, httponly=True, samesite="strict", secure=deps.settings.cookie_secure,
                            max_age=60 * 60 * 24 * 90, path=deps.settings.base_path or "/")
        return {"paired": True, "user": {"name": s.user_name}}

    @router.post("/pair/email")
    async def pair_email(request: Request) -> dict[str, Any]:
        """Код підключення на пошту — для автора, який не біля комп'ютера. Відповідь однакова, чи є обліковий запис."""
        try:
            body = await request.json()
        except ValueError:
            body = None
        email = str(body.get("email", "")).strip() if isinstance(body, dict) else ""
        if not email or "@" not in email or len(email) > 254:
            raise StudioError("bad_input", "Введіть електронну пошту свого облікового запису в Studio.")
        try:
            res = request_pair_email(deps.settings.studio_url, email, transport=deps.transport, client_ip=client_ip(request))
        except httpx.TransportError:
            raise StudioError("server_error", "Studio зараз недоступна. Спробуйте за хвилину.", 502) from None
        return {"ok": True, "message": str(res.get("message") or "Якщо для цієї пошти є обліковий запис, ми надіслали лист із кодом.")}

    @router.post("/logout")
    def logout(request: Request, response: Response) -> dict[str, bool]:
        deps.store.delete(request.cookies.get(COOKIE))
        response.delete_cookie(COOKIE, path=deps.settings.base_path or "/")
        return {"paired": False}

    @router.post("/audio")
    def audio(request: Request, payload: dict[str, Any], s: Session = Depends(current)) -> Any:
        if request.headers.get("content-type", "").split(";")[0] != "application/json":
            raise StudioError("invalid_audio", "Очікується JSON.", 415)
        return call(s, lambda c: c.audio(payload))

    @router.get("/limits")
    def limits(s: Session = Depends(current)) -> Any:
        data = call(s, lambda c: c.raw("GET", "/photo-drafts/limits"))
        deps.remember_limits(Limits.from_dict(data["limits"]))
        return data

    @router.get("/private-stores")
    def private_stores(s: Session = Depends(current)) -> Any:
        """Стан локальних серверів приватного сховища автора (журнал #549): лише для показу в застосунку.
        Старша Studio без цього маршруту (404) — не помилка: просто немає що показувати."""
        try:
            return call(s, lambda c: c.raw("GET", "/photo-drafts/private-stores"))
        except StudioError as e:
            if e.status == 404:
                return {"stores": []}
            raise

    # Приватний шлях «на мій сервер» (журнал #550): телефон шифрує знімок ключем сервера автора, цей сервіс лише передає
    # шифротекст до черги Studio. Він його не читає (ключа немає), не зберігає й не пише в лог.
    @router.put("/private-inbox/{store_id}/{item_id}", status_code=201)
    async def put_private_item(store_id: str, item_id: str, request: Request, s: Session = Depends(current)) -> Any:
        if not _STORE_ID.fullmatch(store_id) or not _ITEM_ID.fullmatch(item_id):
            raise StudioError("bad_input", "Некоректний номер сервера чи елемента.", 400)
        declared = request.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > MAX_SEALED_BYTES:
            raise StudioError("too_large", "Знімок завеликий.", 413)
        body = await request.body()
        if len(body) > MAX_SEALED_BYTES:
            raise StudioError("too_large", "Знімок завеликий.", 413)
        return call(s, lambda c: c.raw_bytes("PUT", f"/photo-drafts/private-inbox/{store_id}/{item_id}", content=body))

    @router.get("/private-inbox/{store_id}/{item_id}")
    def private_item_state(store_id: str, item_id: str, s: Session = Depends(current)) -> Any:
        if not _STORE_ID.fullmatch(store_id) or not _ITEM_ID.fullmatch(item_id):
            raise StudioError("bad_input", "Некоректний номер сервера чи елемента.", 400)
        return call(s, lambda c: c.raw("GET", f"/photo-drafts/private-inbox/{store_id}/{item_id}"))

    @router.get("/drawing-materials/books")
    def drawing_books(s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("GET", "/photo-drafts/drawing-materials/books"))

    def drawing_book_path(book_id: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,199}", book_id):
            raise StudioError("bad_input", "Некоректний номер книги.")
        return f"/photo-drafts/drawing-materials/books/{book_id}"

    @router.get("/drawing-materials/books/{book_id}")
    def drawing_sheets(book_id: str, s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("GET", drawing_book_path(book_id)))

    @router.get("/drawing-materials/books/{book_id}/pdf")
    def drawing_pdf(book_id: str, digest: str | None = None, s: Session = Depends(current)) -> Response:
        path = drawing_book_path(book_id) + "/pdf"
        if digest is not None:
            if not re.fullmatch(r"[a-f0-9]{64}", digest):
                raise StudioError("bad_input", "Перевірте версію креслення.")
            path += "?digest=" + digest
        pdf = call(s, lambda c: c.drawing_pdf(path))
        return Response(pdf, media_type="application/pdf", headers={
            "Content-Disposition": 'inline; filename="FusionLab-DSTU.pdf"',
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; object-src 'none'",
        })

    @router.get("/drawing-materials/books/{book_id}/materials")
    def drawing_texts(book_id: str, digest: str, response: Response, s: Session = Depends(current)) -> Any:
        if not re.fullmatch(r"[a-f0-9]{64}", digest):
            raise StudioError("bad_input", "Перевірте версію креслення.")
        response.headers["Cache-Control"] = "private, no-store"
        path = drawing_book_path(book_id) + "/materials"
        data = call(s, lambda c: c.raw("GET", path, params={"digest": digest, "textOnly": "1"}))
        return {"materials": [{k: m[k] for k in ("id", "sheet", "slot", "text") if k in m}
                              for m in data["materials"]]}

    @router.put("/drawing-materials/books/{book_id}/materials/{material_id}")
    def edit_drawing_text(book_id: str, material_id: str, data: dict[str, Any], s: Session = Depends(current)) -> Any:
        slot, sheet = data.get("slot"), data.get("sheet")
        if (not re.fullmatch(r"[a-f0-9-]{36}", material_id)
                or not re.fullmatch(r"[a-f0-9]{64}", str(data.get("digest")))
                or type(sheet) is not int or not 1 <= sheet <= 30
                or (slot is not None and (type(slot) is not int or slot not in (1, 2)))
                or not isinstance(data.get("expectedText"), str) or not isinstance(data.get("text"), str)
                or not data["text"].strip() or len(data["text"]) > (260 if slot else 1200)):
            raise StudioError("bad_input", "Перевірте аркуш і довжину тексту.")
        path = drawing_book_path(book_id) + "/materials/" + material_id
        payload = {k: data[k] for k in ("digest", "sheet", "text", "expectedText")}
        if slot is not None:
            payload["slot"] = slot
        return call(s, lambda c: c.raw("PUT", path, json=payload))

    @router.post("/drawing-materials/books/{book_id}/materials", status_code=201)
    async def drawing_material(book_id: str, digest: str = Form(...), sheet: int = Form(...),
                               text: str = Form(""), slot: int | None = Form(None), file: UploadFile | None = File(None),
                               s: Session = Depends(current)) -> Any:
        path = drawing_book_path(book_id) + "/materials"
        if not re.fullmatch(r"[a-f0-9]{64}", digest) or not 1 <= sheet <= 30 or (slot is not None and not 1 <= slot <= 2) or len(text) > (260 if slot is not None else 1200):
            raise StudioError("bad_input", "Перевірте номер аркуша або довжину тексту.")
        payload: dict[str, object] = {"digest": digest, "sheet": sheet, "text": text}
        if slot is not None:
            payload["slot"] = slot
        if file is not None:
            raw = await file.read(MAX_UPLOAD_BYTES + 1)
            if len(raw) > MAX_UPLOAD_BYTES:
                raise StudioError("image_too_large", "Файл завеликий.")
            jpeg = await run_in_threadpool(prepare_photo, raw, max_side=1600, max_bytes=1536*1024)
            payload["image"] = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode("ascii")
        return await run_in_threadpool(call, s, lambda c: c.raw("POST", path, json=payload))

    @router.get("/drafts")
    def list_drafts(s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("GET", "/photo-drafts"))

    @router.post("/drafts", status_code=201)
    async def create_draft(request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request)
        return call(s, lambda c: c.raw("POST", "/photo-drafts", json=body))

    @router.get("/drafts/{draft_id}")
    def get_draft(draft_id: str, s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("GET", f"/photo-drafts/{draft_id}"))

    @router.patch("/drafts/{draft_id}")
    async def patch_draft(draft_id: str, request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request)
        return call(s, lambda c: c.raw("PATCH", f"/photo-drafts/{draft_id}", json=body))

    @router.delete("/drafts/{draft_id}")
    def discard_draft(draft_id: str, s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("DELETE", f"/photo-drafts/{draft_id}"))

    @router.get("/character-prototypes/books")
    def prototype_books(s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("GET", "/photo-drafts/character-prototypes/books"))

    def prototype_book_path(book_id: str) -> str:
        if not re.fullmatch(r"[A-Za-z0-9._-]{1,200}", book_id) or book_id in {".", ".."}:
            raise StudioError("book_not_found", "Книгу не знайдено.")
        return f"/photo-drafts/character-prototypes/books/{book_id}"

    @router.get("/character-prototypes/books/{book_id}/photos")
    def prototype_library(book_id: str, s: Session = Depends(current)) -> Any:
        path = prototype_book_path(book_id) + "/photos"
        return call(s, lambda c: c.raw("GET", path))

    @router.get("/character-prototypes/books/{book_id}/photos/{asset_id}")
    def prototype_thumbnail(book_id: str, asset_id: str, s: Session = Depends(current)) -> Response:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", asset_id):
            raise StudioError("photo_not_found", "Фото не знайдено.")
        path = prototype_book_path(book_id) + f"/photos/{asset_id}"
        data = call(s, lambda c: c.raw("GET", path))["image"]
        raw = base64.b64decode(data.split(",", 1)[1], validate=True)
        return Response(prepare_photo(raw, max_side=960, max_bytes=1024 * 1024),
                        media_type="image/jpeg", headers={"Cache-Control": "private, no-store"})

    async def prototype_source(file: UploadFile | None, asset_id: str | None) -> dict[str, str]:
        if asset_id and not file:
            return {"assetId": asset_id}
        if file is None or asset_id:
            raise StudioError("bad_image", "Виберіть одне фото.")
        lim = deps.limits_cached()
        raw = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(raw) > MAX_UPLOAD_BYTES:
            raise StudioError("image_too_large", "Файл завеликий.")
        jpeg = await run_in_threadpool(prepare_photo, raw, max_side=lim.recommendedMaxSidePx,
                                       max_bytes=lim.maxImageBytes)
        return {"image": "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()}

    @router.post("/character-prototypes/books/{book_id}/describe", status_code=202)
    async def describe_prototype(book_id: str, file: UploadFile | None = File(None),
                                 assetId: str | None = Form(None), note: str = Form(""),
                                 language: str = Form("uk"), s: Session = Depends(current)) -> Any:
        path = prototype_book_path(book_id) + "/describe"
        body = await prototype_source(file, assetId)
        body.update(note=note, language=language)
        return await run_in_threadpool(call, s, lambda c: c.raw("POST", path, json=body))

    @router.get("/character-prototypes/jobs/{job_id}")
    def prototype_job(job_id: str, s: Session = Depends(current)) -> Any:
        if not re.fullmatch(r"[a-f0-9-]{36}", job_id):
            raise StudioError("draft_not_found", "Опис більше недоступний.")
        return call(s, lambda c: c.raw("GET", f"/photo-drafts/character-prototypes/jobs/{job_id}"))

    @router.post("/character-prototypes/books/{book_id}/save")
    async def save_prototype(book_id: str, jobId: str = Form(...), name: str = Form(...),
                             visible: str = Form(...), fiction: str = Form(...),
                             file: UploadFile | None = File(None), assetId: str | None = Form(None),
                             s: Session = Depends(current)) -> Any:
        path = prototype_book_path(book_id) + "/save"
        body = await prototype_source(file, assetId)
        body.update(jobId=jobId, name=name, visible=visible, fiction=fiction)
        return await run_in_threadpool(call, s, lambda c: c.raw("POST", path, json=body))

    @router.post("/drafts/{draft_id}/photos", status_code=202)
    async def add_photo(draft_id: str, clientId: str = Form(...), file: UploadFile = File(...),
                        note: str | None = Form(None), takenAt: str | None = Form(None),
                        s: Session = Depends(current)) -> Any:
        lim = deps.limits_cached()
        if note is not None and contract.count_note_chars(note) > lim.maxNoteChars:
            raise StudioError("note_too_long", f"Опис понад {lim.maxNoteChars} символів.")
        raw = await file.read(MAX_UPLOAD_BYTES + 1)
        if len(raw) > MAX_UPLOAD_BYTES:
            raise StudioError("image_too_large", "Файл завеликий.")
        jpeg = prepare_photo(raw, max_side=lim.recommendedMaxSidePx, max_bytes=lim.maxImageBytes)
        data = "data:image/jpeg;base64," + base64.b64encode(jpeg).decode()
        res = call(s, lambda c: c.add_photo(draft_id, clientId, data, taken_at=takenAt or None,
                                            note=note or None))
        return {"photo": asdict(res.photo), "revision": res.revision, "duplicate": res.duplicate}

    @router.post("/drafts/{draft_id}/structure", status_code=202)
    async def structure(draft_id: str, request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request, optional=True)
        return call(s, lambda c: c.raw("POST", f"/photo-drafts/{draft_id}/structure", json=body or None))

    @router.get("/drafts/{draft_id}/ai-options")
    def ai_options(draft_id: str, pass_name: str = Query("structure", alias="pass"),
                   moduleId: str | None = Query(None), lessonId: str | None = Query(None),
                   kind: str | None = Query(None), photoIds: str | None = Query(None),
                   s: Session = Depends(current)) -> Any:
        params = {"pass": pass_name, **({"moduleId": moduleId} if moduleId else {}),
                  **({"lessonId": lessonId} if lessonId else {}),
                  **({"kind": kind, "photoIds": photoIds} if kind and photoIds else {})}
        return call(s, lambda c: c.raw("GET", f"/photo-drafts/{draft_id}/ai-options", params=params))

    @router.post("/drafts/{draft_id}/modules/{module_id}/generate", status_code=202)
    async def generate(draft_id: str, module_id: str, request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request, optional=True)
        return call(s, lambda c: c.raw("POST", f"/photo-drafts/{draft_id}/modules/{module_id}/generate",
                                       json=body or None))

    @router.post("/drafts/{draft_id}/lessons/{lesson_id}/suggest", status_code=202)
    async def suggest_lesson(draft_id: str, lesson_id: str, request: Request, s: Session = Depends(current)) -> Any:
        """Прохід «підказати» (1.7.0): пропозиція до тексту одного уроку. Тіло — лише `modelId`."""
        body = await _json_body(request, optional=True)
        return call(s, lambda c: c.raw("POST", f"/photo-drafts/{draft_id}/lessons/{lesson_id}/suggest",
                                       json=body or None))

    @router.post("/drafts/{draft_id}/lessons/{lesson_id}/suggestion")
    async def resolve_suggestion(draft_id: str, lesson_id: str, request: Request, s: Session = Depends(current)) -> Any:
        """Рішення викладача: `{action: accept|reject, text?}`."""
        body = await _json_body(request)
        return call(s, lambda c: c.raw("POST", f"/photo-drafts/{draft_id}/lessons/{lesson_id}/suggestion",
                                       json=body))

    @router.post("/drafts/{draft_id}/book-ideas", status_code=202)
    async def propose_book_idea(draft_id: str, request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request)
        return call(s, lambda c: c.raw("POST", f"/photo-drafts/{draft_id}/book-ideas", json=body))

    @router.patch("/drafts/{draft_id}/book-ideas/{idea_id}")
    async def review_book_idea(draft_id: str, idea_id: str, request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request)
        return call(s, lambda c: c.raw("PATCH", f"/photo-drafts/{draft_id}/book-ideas/{idea_id}", json=body))

    @router.post("/drafts/{draft_id}/submit", status_code=201)
    def submit(draft_id: str, s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("POST", f"/photo-drafts/{draft_id}/submit"))

    @router.get("/drafts/{draft_id}/photos/{photo_id}/image")
    def photo_image(draft_id: str, photo_id: str, request: Request, s: Session = Depends(current)) -> Response:
        img = call(s, lambda c: c.photo_image(draft_id, photo_id))
        # no-cache + ETag: браузер щоразу перевіряє, що це та сама картинка (id можуть повторитись
        # між перезапусками моку/Studio), а не показує застарілу з кешу
        etag = '"' + hashlib.sha1(img).hexdigest() + '"'
        headers = {"Cache-Control": "private, no-cache", "ETag": etag}
        if request.headers.get("if-none-match") == etag:
            return Response(status_code=304, headers=headers)
        return Response(img, media_type="image/jpeg", headers=headers)

    @router.post("/drafts/{draft_id}/photos/{photo_id}/retry", status_code=202)
    def retry_photo(draft_id: str, photo_id: str, s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("POST", f"/photo-drafts/{draft_id}/photos/{photo_id}/retry"))

    @router.put("/drafts/{draft_id}/photos/{photo_id}/text")
    async def put_photo_text(draft_id: str, photo_id: str, request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request)
        text = body.get("text")
        if isinstance(text, str) and len(text) > deps.limits_cached().maxPageTextChars:
            raise StudioError("bad_input", f"Текст сторінки понад {deps.limits_cached().maxPageTextChars} символів.")
        return call(s, lambda c: c.raw("PUT", f"/photo-drafts/{draft_id}/photos/{photo_id}/text", json=body))

    @router.delete("/drafts/{draft_id}/photos/{photo_id}")
    def delete_photo(draft_id: str, photo_id: str, s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("DELETE", f"/photo-drafts/{draft_id}/photos/{photo_id}"))

    @router.put("/drafts/{draft_id}/notes/{note_id}")
    async def put_note(draft_id: str, note_id: str, request: Request, s: Session = Depends(current)) -> Any:
        body = await _json_body(request)
        text = body.get("text")
        if isinstance(text, str) and contract.count_note_chars(text) > deps.limits_cached().maxNoteChars:
            raise StudioError("note_too_long", f"Опис понад {deps.limits_cached().maxNoteChars} символів.")
        return call(s, lambda c: c.raw("PUT", f"/photo-drafts/{draft_id}/notes/{note_id}", json=body))

    @router.delete("/drafts/{draft_id}/notes/{note_id}")
    def delete_note(draft_id: str, note_id: str, s: Session = Depends(current)) -> Any:
        return call(s, lambda c: c.raw("DELETE", f"/photo-drafts/{draft_id}/notes/{note_id}"))

    return router


async def _json_body(request: Request, *, optional: bool = False) -> dict[str, Any]:
    raw = await request.body()
    if optional and not raw:
        return {}
    try:
        body = await request.json()
    except ValueError:
        body = None
    if not isinstance(body, dict):
        raise StudioError("bad_input", "Тіло запиту має бути JSON-обʼєктом.")
    return body

