# API «чернеток за фото» (Studio ↔ GrabFusion), контракт 1.7.0

Крок A0 плану `docs/proposals/GRABFUSION_PHOTO_COURSE_APP_2026-10-28.md`. Цей опис, типи
`shared/photoDraftContract.ts`, схема `docs/photo-drafts-api/schema.json` (JSON Schema draft-07) і
фікстури `docs/photo-drafts-api/fixtures/*.json` — **єдине джерело стику** частин A (сервер Studio) і
B (Python-сервіс GrabFusion). Їхню узгодженість перевіряє `npm run test:photo-draft-contract`.

Стан: **усі маршрути реалізовано** — етап 1 (A1), етап 3 (A2: `structure`, `generate`, `submit`) і
етап 6 (A5: рукопис, `PUT …/text`), 28.10.2026, `server/external/photoDraftRoutes.ts`. Справжні відповіді сервера перевіряються цією ж
схемою в `npm run test:photo-drafts` і `npm run test:photo-drafts-a2`.

## 1. Загальне

- **Адреса:** `https://<studio>/api/external/v1`. Усі шляхи нижче — відносно неї.
- **Автентифікація:** лише `Authorization: Bearer nst_…`. Cookie-сесія Studio тут не приймається.
  Токен тримає сервер GrabFusion; у браузер викладача він не потрапляє.
- **Підключення:** викладач у Studio (Медіатека → Скани з телефону → Підключення застосунку) натискає
  «Код підключення GrabFusion» і бачить одноразовий код (5 хвилин). Під капотом — наявний
  `POST /api/external-tokens/pairing-code` з `{ "scope": "photo-drafts" }`. GrabFusion обмінює його на токен наявним маршрутом `POST /pair`
  (`{ "code": "…" }` → `201 { token, record, user }`). Токен, виданий для GrabFusion, має область
  `photo-drafts` (зʼявляється в A1): з нею відкриті лише маршрути цього опису та `GET /me`;
  до книг автора такий токен доступу не має (`403 scope_denied`).
- **Формат:** JSON у UTF-8. Дати — ISO 8601 в UTC (`2026-10-28T10:00:00.000Z`).
- **Помилки:** завжди `{ "error": "<текст для людини, українською>", "kind": "<код>" }`. Застосунок
  розгалужується **лише за `kind`**; текст можна показати викладачу як є. Це той самий формат, що
  в решті зовнішнього API Studio (скани WriterScan).
- **Сумісність:** нові поля можуть зʼявлятися будь-коли — клієнт мусить ігнорувати невідомі поля.
  Схема дозволяє додаткові властивості саме тому.

## 2. Межі

`GET /photo-drafts/limits` → `200` (фікстура `limits.json`). Застосунок бере межі звідси, а не тримає
власну копію.

| Межа | Значення | Що означає |
|---|---|---|
| `maxNoteChars` | 500 | Опис кадру або серії, у символах Unicode |
| `maxImageBytes` | 10 МБ | Одне фото після декодування base64 |
| `recommendedMaxSidePx` | 2048 | До цього застосунок стискає фото (Pillow) і прибирає EXIF/GPS |
| `maxPhotosPerDraft` | 300 | Кадрів в одній чернетці |
| `photosPerHour` | 120 | Нових фото на годину на автора |
| `maxOpenDrafts` | 20 | Чернеток, ще не відправлених і не відкинутих |
| `maxTitleChars` / `maxShortFieldChars` | 160 / 200 | Назва; ремесло й аудиторія |
| `maxLessonBodyChars` | 20 000 | Текст уроку |
| `pollIntervalMs` | 2000 | Як часто опитувати під час фонових робіт |
| `maxManuscriptPages` | 120 | Сторінок в одній чернетці-рукописі (окремо від `maxPhotosPerDraft`; з 1.3.0) |
| `manuscriptPagesPerHour` | 200 | Нових сторінок рукопису на годину на автора (окремо від `photosPerHour`; з 1.3.0) |
| `maxPageTextChars` | 20 000 | Текст однієї сторінки рукопису |
| `maxLessonSuggestionChars` | 500 | Пропозиція ШІ до тексту одного уроку (прохід `lesson`; з 1.7.0) |

**Як рахувати символи.** Кодові точки Unicode: у TypeScript `[...text].length`
(`countNoteChars` у контракті), у Python — `len(text)`. «👍» — один символ. Лічильник у застосунку й
перевірка сервера мусять збігатися; рівно 500 символів — дозволено, 501 — `400 note_too_long`.

## 3. Чернетка

Обʼєкт `draft` (`definitions/Draft` у схемі) повертають майже всі маршрути. Головне:

- `kind`: `course` → курс у статусі draft; `instruction` → експрес-чернетка інструкції;
  `book` → глава у «Вхідних» книги (потрібен `bookId`); `manuscript` (з 1.3.0) → набір сторінок
  рукопису у «Вхідних» одним пакетом (див. нижче).
- `courseSource` (лише `kind: course`, з 1.6.0): `photos` (за замовчуванням, як було) — кадри майстер-класу, ШІ
  описує, що видно; `document` — скан чи фото документа з друкованим або рукописним текстом: кожна сторінка
  розпізнається дослівно в `photo.text` (як у рукописі: `textEdited`, `PUT …/photos/:photoId/text`, ліміти
  сторінок і блокер `empty_page`), а проходи «Розкласти» й «Написати» будують модулі й уроки з цього тексту без
  вигадок. Задається при `POST` створення й далі не змінюється. Прохід «Розкласти» курсу (обох джерел) повертає ще
  `structure.summary` (про що курс) і `structure.outcomes` (2–5 результатів): у Studio це поля курсу `summary` і
  `outcomes`. Курс зі скану документа не бере сторінки ні в обкладинку, ні в уроки Studio (вони лишаються в
  медіатеці автора). Фікстура — `get-draft-course-document`.
- `status`: `collecting` → `structured` → `written` → `submitted`; будь-який, крім `submitted`,
  може стати `discarded`. Повернення назад дозволене: нові фото в `structured` повертають
  чернетку в `collecting`; нова структура в `written` — у `structured`.
- `revision` — збільшується з кожною дією викладача (з будь-якого пристрою). `PATCH` надсилає
  `ifRevision`. Фонові результати ШІ (опис кадру, завершення проходу) ревізію **не** змінюють, тож
  правка під час опису кадрів не конфліктує.
- `photos[]` — кадри з `status` `processing` → `described` | `failed`, порядком `order` (з 1),
  описом проходу 1 `description` і мітками `tags`. У рукописі (`kind: manuscript`) кадр — це сторінка:
  замість опису в ній `text` (дослівно розпізнаний текст, `null` до розпізнавання) і `textEdited`.
- `notes[]` — описи викладача: `{ noteId, photoIds, text }`; один кадр або серія.
- `structure` — модулі й уроки після проходу 2 (`null` до того); у уроках — `body` після проходу 3.
  `aiFields` перелічує поля, які написав ШІ й викладач ще не правив. З 1.7.0 урок може нести
  `suggestion` — непідтверджену пропозицію ШІ до `body` (`{ text, createdAt, modelId }`): вона лежить
  ПОРУЧ із `body` і не чіпає його, доки викладач не прийме її.
- `assumptions[]` — що ШІ припустило й викладач має підтвердити (`open` / `confirmed` / `rejected`).
- `job` — фонова робота (`structure`, `generate` або `suggest`), `running` або `failed` з причиною;
  `null`, коли нічого не виконується. Для `suggest` (з 1.7.0) є ще `lessonId` — урок, до якого пишеться
  пропозиція.
- `submitted` — куди лягла чернетка після відправки (`course` / `express` / `inbox` / `book`, `id`,
  `studioUrl`). `studioUrl` — відносний шлях у Studio, застосунок лише відкриває його як посилання;
  точні шляхи фіксує етап 3.

## 4. Маршрути

| Маршрут | Етап | Успіх | Фікстура |
|---|---|---|---|
| `GET /photo-drafts/limits` | 1 | 200 | `limits` |
| `GET /photo-drafts` | 1 | 200 | `list-drafts` |
| `POST /photo-drafts` | 1 | 201 | `create-draft` |
| `GET /photo-drafts/:draftId` | 1 | 200 | `get-draft-collecting`, `get-draft-structured`, `get-draft-written`, `get-draft-job-failed`, `get-draft-manuscript` |
| `PATCH /photo-drafts/:draftId` | 1 | 200 | `patch-draft` |
| `DELETE /photo-drafts/:draftId` | 1 | 200 | `discard-draft` |
| `POST /photo-drafts/:draftId/photos` | 1 | 202 | `add-photo` |
| `GET /photo-drafts/:draftId/photos/:photoId/image` | 1 | 200 | байти зображення |
| `POST /photo-drafts/:draftId/photos/:photoId/retry` | 1 | 202 | `retry-photo` |
| `DELETE /photo-drafts/:draftId/photos/:photoId` | 1 | 200 | `delete-photo` |
| `PUT /photo-drafts/:draftId/notes/:noteId` | 1 | 200 | `put-note` |
| `DELETE /photo-drafts/:draftId/notes/:noteId` | 1 | 200 | `delete-note` |
| `PUT /photo-drafts/:draftId/photos/:photoId/text` | 5 | 200 | `put-photo-text` |
| `POST /photo-drafts/:draftId/structure` | 3 | 202 | `structure-running` |
| `POST /photo-drafts/:draftId/modules/:moduleId/generate` | 3 | 202 | `generate-running` |
| `POST /photo-drafts/:draftId/lessons/:lessonId/suggest` | 3 | 202 | `suggest-running` |
| `POST /photo-drafts/:draftId/lessons/:lessonId/suggestion` | 3 | 200 | `suggestion-accepted` |
| `POST /photo-drafts/:draftId/book-ideas` | 3 | 202 | `book-idea-running` |
| `PATCH /photo-drafts/:draftId/book-ideas/:ideaId` | 3 | 200 | `book-idea-accepted` |
| `GET /photo-drafts/:draftId/ai-options` | 3 | 200 | `ai-options` |
| `POST /photo-drafts/:draftId/submit` | 3 | 201 | `submit-course`, `submit-instruction`, `submit-book`, `submit-manuscript`, `submit-manuscript-existing-book` |

Подробиці:

- **`POST /photo-drafts`** — тіло `{ kind, title?, craft?, audience?, level?, bookId?, newBookTitle?, instructionMode?, modelCode? }`.
  `instructionMode` (`assembly` — складання, `operation` — користування, `manufacturing` — виробництво; без нього `assembly`) і `modelCode`
  (код або модель виробу) — для `kind: instruction`; режим у курсу чи книги → `400 bad_input`.
  Для `book` передайте `bookId` власної книги (`404 book_not_found`) або `newBookTitle` для нової книги з фото й нотаток.
  Для `manuscript` ці поля визначають книгу для набраного рукопису. Передавання обох полів разом і використання `newBookTitle` для інших видів → `400 bad_input`. Понад
  `maxOpenDrafts` → `409 too_many_drafts`.
- **Книга з фото (`book` із `newBookTitle`).** Фото отримують описи, авторські нотатки зберігаються окремо. Проходи структури й генерації складають глави та сцени. Після перевірки `submit` створює нову книгу з чернетками глав, додає фото в медіатеку й повертає `target.kind: book`.
- **`GET /photo-drafts`** — перелік власних чернеток (`drafts[]`, коротко), новіші перші; відкинуті
  (`discarded`) не показуються.
- **`PATCH /photo-drafts/:draftId`** — тіло `{ ifRevision, title?, craft?, audience?, level?,
  instructionMode?, modelCode?, bookId?, newBookTitle?, photoOrder?, structure?, lessons?, assumptions? }`
  (`bookId` і `newBookTitle` — лише в рукописі; `structure`/`lessons`/`assumptions` у рукописі → `409 wrong_status`). `photoOrder` — усі `photoId` у новому порядку
  (інший набір → `400 bad_input`). `structure` замінює структуру повністю; `lessons` правлять окремі
  уроки (`{ lessonId, title?, goal?, body?, topics? }`); поле, яке викладач змінив, зникає з
  `aiFields`. `assumptions` — `[{ assumptionId, status }]`. Ревізія на сервері інша →
  `409 revision_conflict`: застосунок перечитує чернетку й показує викладачу, що змінилось.
- **`DELETE /photo-drafts/:draftId`** — відкинути (`status: discarded`), зі списку зникає. З 10.11.2026 (журнал #541, запит власника) так можна прибрати й ВІДПРАВЛЕНУ чернетку: результат у Studio (книга, курс, інструкція, «Вхідні») і фото в медіатеці лишаються.
- **`POST /photo-drafts/:draftId/photos`** — тіло `{ clientId, image, mimeType?, takenAt?, note? }`;
  `note` (з 1.3.0, ≤ `maxNoteChars`, інакше `400 note_too_long`) — підказка до цього кадру: лягає нотаткою
  `n-<photoId>` ще до фонового проходу 1, тож окремий `PUT …/notes/…` не потрібен;
  `image` — `data:image/jpeg;base64,…` або голий base64 разом із `mimeType`; JPEG, PNG, WEBP
  (інакше `400 bad_image`; понад межу — `413 image_too_large`). **Ідемпотентно за `clientId`**:
  повтор після обриву звʼязку повертає те саме фото з `duplicate: true` і не створює дубля — саме на
  цьому стоїть черга без звʼязку. Відповідь `202 { photo, revision, duplicate }`, фото в стані
  `processing`; опис (прохід 1) іде у фоні, застосунок опитує `GET /photo-drafts/:draftId`. Понад
  `maxPhotosPerDraft` → `409 too_many_photos`; понад `photosPerHour` → `429 rate_limited`; вичерпано
  сховище тарифу → `402 quota_exceeded`; вичерпано ліміт ШІ-витрат →
  `402 ai_budget_exceeded` (перевіряється ДО збереження фото). Опис кадру й розпізнавання сторінки
  (прохід 1) оплачуються тими самими БАЛАМИ, що й проходи 2–3 (журнал #538, без зміни версії
  контракту): балансу замало на один прохід → `402 ai_budget_exceeded` зі словами про бали, а
  грошовий ліміт тексту тоді не питається. Бали резервуються у фоні перед викликом моделі й
  списуються за фактом — ≥ 1 бала на кадр; якщо до запуску бали скінчились, кадр стає `failed` із
  поясненням, а `…/retry` поверне його в роботу після поповнення. Де бали не діють (адміністратор,
  облік вимкнено) — як раніше, грошовий ліміт. Роль без дозволу на ШІ → `403 forbidden`.
- **`GET …/photos/:photoId/image`** — байти фото з тим самим токеном (у застосунку немає cookie).
- **`POST …/photos/:photoId/retry`** — повторити опис після `failed` (інший стан → `409 wrong_status`).
- **`PUT …/photos/:photoId/text`** (з 1.3.0, лише `manuscript`) — тіло `{ text }`: викладач виправив або ввів
  вручну текст сторінки (порожній рядок — «тексту немає»). Відповідь `{ photo, revision, duplicate: false }`,
  `textEdited: true`; сторінка, що ще розпізнається, → `409 wrong_status`; понад `maxPageTextChars` або не
  рядок → `400 bad_input`; не рукопис → `409 wrong_status`; невдала сторінка після правки стає `described`.
- **`DELETE …/photos/:photoId`** — прибрати кадр; він зникає також з описів і уроків.
- **`PUT …/notes/:noteId`** — тіло `{ photoIds, text }`. `noteId` задає застосунок, тож повтор
  безпечний. Текст понад 500 символів → `400 note_too_long`; невідомий кадр → `404 photo_not_found`.
  Відповідь `{ note, revision }`. Опис, змінений після проходу 1, сервер враховує в наступних проходах.
- **`DELETE …/notes/:noteId`** — прибрати опис (`404 note_not_found`, якщо немає).
- **`POST …/structure`** (прохід 2) — розкласти кадри на модулі й уроки. Тіло необовʼязкове:
  `{ "replace": true }`. Відповідь `202 { draft }` з `job: { kind: "structure", status: "running" }`;
  після завершення `job` стає `null`, а `status` — `structured`. Поки триває робота, інші довгі
  запити → `409 job_running`. Модель — `{ "modelId": "…" }` із `GET …/ai-options` (з 1.4.0; без неї —
  `defaultModelId`; недоступна → `400 bad_input`). Бали за прохід резервуються ДО запуску: не вистачає
  → `402 ai_budget_exceeded`; списується фактична вартість, збій повертає резерв.
  Кадри ще описуються або їх немає → `409 wrong_status`. Структура вже
  є → `409 wrong_status`, доки не передано `replace: true` (тоді її й припущення буде замінено, а
  правки викладача в ній втрачено). ШІ повертає й `assumptions` (усі `open`); якщо в чернетки не
  було назви, ШІ пропонує її. Кадр, якого модель не розмістила, сервер кладе до уроку попереднього
  за порядком кадру: кожен кадр завжди в рівно одному уроці. Кадри, додані чи прибрані під час
  роботи, враховуються при її завершенні.
- **`POST …/modules/:moduleId/generate`** (прохід 3) — написати текст одного модуля (`404
  module_not_found`; без структури `409 wrong_status`). Тіло необовʼязкове: `{ "modelId": "…" }`, правила
  й оплата ті самі, що для `structure` (з 1.4.0). ШІ пише `body`, а за потреби й `goal` та
  `topics` лише в тих полях, які викладач не правив (поле, яке він змінив, лишається його, а `aiFields`
  показує, що саме від ШІ). Може додати нові `open`-припущення. Коли написано всі модулі, `status`
  стає `written`; стерти текст уроку через PATCH — значить повернути модуль у «не написано».
- **`POST …/lessons/:lessonId/suggest`** (прохід «підказати», з 1.7.0) — коротка пропозиція до тексту
  ОДНОГО уроку за його кадрами й уже вписаною метою. Тіло необовʼязкове: `{ "modelId": "…" }`, правила
  вибору моделі й оплата ті самі, що в проходів 2–3 (ціна — `?pass=lesson&lessonId=…`). Відповідь — `202`
  з чернеткою, де `job` = `{ kind: "suggest", moduleId, lessonId, status: "running" }`; результат
  забирається опитуванням, як і в решти проходів. Урок, якого немає в структурі → `404 lesson_not_found`;
  без структури → `409 wrong_status`; інша робота вже йде → `409 job_running`.
  Готова пропозиція лягає в `lesson.suggestion` і **не чіпає `body`**: доки викладач не вирішив, текст
  уроку лишається тим, що був. Нова пропозиція заміщає попередню непідтверджену.
- **`POST …/lessons/:lessonId/suggestion`** (з 1.7.0) — що зробити з пропозицією: тіло
  `{ action: "accept" | "reject", text? }`. `accept` кладе в `body` текст пропозиції або `text`
  (виправлений викладачем варіант, ≤ `maxLessonBodyChars`) і позначає `body` в `aiFields`; `reject`
  лише прибирає пропозицію, `body` лишається як був. Обидва прибирають `suggestion`, тож повторне
  натискання безпечне; пропозиції вже немає → `409 wrong_status`. Відповідь — `200` з чернеткою;
  ревізія зростає (це дія викладача).
- **`POST …/book-ideas`** — пропозиція для нової книги з фото.
  Тіло `{ kind: "character" | "scene", photoIds: string[], ifRevision, modelId? }`. Від одного до восьми фото,
  щонайменше з однією авторською нотаткою. Повертає `202 { draft }` з `job.bookIdeaKind`.
  Після опитування картку можна переглянути в `draft.bookIdeas`.
- **`PATCH …/book-ideas/:ideaId`** — `{ ifRevision, action: "accept" | "remove", title?, text?, location?, timeOfDay? }`.
  Схвалені картки використовуються в плані й переносяться до книги в Studio. Якщо картка сцени відповідає
  сцені плану за назвою й спільним фото або за набором фото, Studio переносить її опис, місце й час до цієї сцени.
  Інші схвалені сцени додаються до глави з найбільшим збігом фото. Усі згенеровані сцени зберігають текст і
  порядок у змісті. Паспорт фото в медіатеці показує опис ШІ, нотатки автора, мітки та дату знімання.
- Оцінка вартості для пропозиції — `GET …/ai-options?pass=book-idea&kind=scene&photoIds=id1,id2`.
- **`GET …/ai-options`** (з 1.4.0) — які моделі можна обрати для проходів 2–3 і скільки це коштуватиме в
  балах. Запит `?pass=structure` (типово), `?pass=generate&moduleId=…` (`404 module_not_found`,
  якщо модуля немає) або `?pass=lesson&lessonId=…` (з 1.7.0; `404 lesson_not_found`). Відповідь
  `{ pass, moduleId, lessonId, defaultModelId, models[], balance, unlimited, checkedAt }`. Кожна модель — `{ modelId, label, provider, status, usable, note, credits }`: Studio
  звіряє ключі, які адміністратор ввів у «Ключах API» (або змінну оточення), і одним дешевим запитом
  перевіряє, що ключ дійсний і на ньому є кошти (результат у кеші 5 хв, `checkedAt` — коли). `usable`
  — модель можна обрати (`ok` або `busy`: перевантажена зараз, Studio спробує запасну); `note` — пояснення,
  чому не `ok` (`no_key`, `key_rejected`, `no_funds`, `model_missing`, `price_unknown`). `credits` —
  `{ expected, max }`: очікувані бали й верхня межа резерву, порахована за тарифом моделі з
  адмінки та розміром цієї чернетки; `null` — ціну моделі не звірено. `balance` — доступні бали
  автора; `unlimited: true` (`balance: null`) — бали не списуються (адміністратор, облік вимкнено).
  Дані не змінюються, роль без дозволу на ШІ → `403 forbidden`.
- **`POST …/submit`** — перевірка якості, потім створення результату. Відповідь
  `201 { draft, target }`. Якщо щось заважає — `400 submit_blocked` з переліком `blockers[]`
  (`no_photos`, `photos_processing`, `photos_failed`, `no_structure`, `module_not_written`,
  `open_assumptions`, `empty_lesson`, `title_missing`, `book_missing`, `empty_page`), кожен із `message` і, де
  доречно, `moduleId` / `lessonId` / `photoId` / `assumptionId`. Нові кадри після структури
  (`status: collecting`) — теж `no_structure`: розкладіть заново. Повторний submit відправленої
  чернетки → `409 wrong_status`; два одночасні submit створюють один результат. Що виходить:
  - `course` → чернетка курсу в Studio (`/courses/<id>`), лише `draft`: модулі, уроки (текст — в
    описі уроку), фото уроків із медіатеки автора, перший кадр як обкладинка. Ціну, категорію й
    відео автор додає в Studio.
  - `instruction` → експрес-чернетка майстра «Інструкція з фото й техдокументації» Studio
    (`/express/<id>`), у ній уже **готова пропозиція кроків**: кожен крок — на власному
    підтвердженому джерелі з кадром (не більше 20 кроків-джерел; зайві дописуються до останнього),
    режим і код виробу — з чернетки. Рядки тексту кроку «**Деталі:** …», «**Інструменти:** …»,
    «**Увага:** …», «**Результат кроку:** …» стають полями кроку; крок, текст якого написав ШІ й
    викладач не правив, у майстрі позначено «потребує перевірки». Експрес-чернетки живуть 24 години —
    застосунок має сказати викладачу відкрити її в Studio протягом доби.
  - `manuscript` з `bookId` → «Вхідні» цієї книги одним пакетом (див. «Рукопис» нижче); `target.id` — перша сторінка пакета.
  - `manuscript` БЕЗ `bookId` (з 1.5.0, журнал #540) → Studio САМА створює книгу (`target.kind: "book"`, `target.id` — id книги, `studioUrl: "/"` — дашборд): назва з
    `newBookTitle`, одна глава з розпізнаним текстом (приїздить AI-чернеткою, автор приймає чи виправляє в «Книга & Текст»), фото сторінок привʼязані до медіатеки цієї книги, записи пакета
    у «Вхідних» лишаються історією зі станом `inserted` і повторної вставки не просять. Збій створення чи порожній текст — пакет іде у «Вхідні», як до 1.5.0 (`target.kind: "inbox"`).
  - `book` → «Вхідні» книги (`/media?tab=inbox&bookId=<id>`): по запису на урок (текст уроку, назва
    модуля як глава, назва уроку як розділ); `target.id` — перший із записів.

**Рукопис (`kind: manuscript`, з 1.3.0, «Набір книги»).** Для швидкого набору книги з фото сторінок: ШІ
**не структурує й не переписує** — прохід 1 це дослівне розпізнавання (OCR) сторінки, а не опис сцени.
Підказка викладача (`note` при додаванні фото) іде в розпізнавання як дані: імена героїв, мова, почерк.
Прохідів 2–3 немає: `structure` / `generate` / PATCH структури → `409 wrong_status`, статус лишається
`collecting` до `submit`. Сторінки (`photos[]`, порядок `photoOrder`) мають `text`; викладач правитиме їх
через `PUT …/text`. Ліміти окремі: `maxManuscriptPages`, `manuscriptPagesPerHour` (сторінки не рахуються в
`photosPerHour`). `submit` потребує: хоч однієї сторінки, усі розпізнані (`photos_processing` /
`photos_failed`), у кожної є текст (`empty_page` — введіть вручну або приберіть сторінку), назву глави
(`title_missing`) і книгу або назву нової (`book_missing`). Результат — по запису у «Вхідних» на сторінку, з
однаковим `batchId` (= `draftId`) і `batchOrder` (з 1, за порядком сторінок); `chapterTitle` — назва чернетки,
підпис — «Сторінка N». З `bookId` запис належить книзі (`studioUrl` = `/media?tab=inbox&bookId=…`); з
`newBookTitle` (до 1.5.0) книги на сервері не було, тож записи йшли без книги з `batchBookTitle`, а автор створював
книгу сам і вставляв главу кнопкою «Вставити главу» (текст приїздить AI-чернеткою). З 1.5.0 книгу створює Studio
(див. `target.kind: "book"` вище); цей шлях лишився запасним — на збій створення. Скани у «Вхідних» (`GET /api/scans/inbox`, лише сесія Studio) мають нові необовʼязкові поля
`batchId`, `batchOrder`, `batchBookTitle`.

**Опитування.** Поки є фото в `processing` або `job.status = running`, застосунок раз на
`pollIntervalMs` читає `GET /photo-drafts/:draftId`. Довгі роботи навмисно не тримають запит:
проксі хостингу обриває запити довше ~90 секунд (502).

**Завислі роботи.** Робота ШІ, що «біжить» понад 10 хвилин (сервер міг перезапуститись), у відповідях
вже `job.status = failed` з поясненням — її можна запустити знову, повторюючи те саме `POST`.

## 5. Коди помилок

| `kind` | HTTP | Коли |
|---|---|---|
| `unauthenticated` | 401 | Немає заголовка `Authorization: Bearer` |
| `invalid_token` | 401 | Токен недійсний, відкликаний або акаунт недоступний |
| `scope_denied` | 403 | Токен не має області `photo-drafts` (або навпаки — токен GrabFusion пробує інші маршрути) |
| `forbidden` | 403 | Роль автора не має дозволу на функції ШІ (визначає адміністратор Studio) |
| `bad_input` | 400 | Невалідне тіло запиту |
| `bad_image` | 400 | Не JPEG/PNG/WEBP або дані не є зображенням |
| `image_too_large` | 413 | Фото понад `maxImageBytes` |
| `note_too_long` | 400 | Опис понад 500 символів |
| `too_many_photos` | 409 | Понад `maxPhotosPerDraft` |
| `too_many_drafts` | 409 | Понад `maxOpenDrafts` |
| `rate_limited` | 429 | Понад `photosPerHour` |
| `quota_exceeded` | 402 | Вичерпано сховище тарифу |
| `ai_budget_exceeded` | 402 | Вичерпано ліміт ШІ-витрат тарифу викладача або (з 1.4.0 проходи 2–3, з #538 і прохід 1) бракує балів для проходу |
| `draft_not_found` | 404 | Чернетки немає або вона чужа |
| `photo_not_found` | 404 | Кадру немає в цій чернетці |
| `note_not_found` | 404 | Опису немає |
| `module_not_found` | 404 | Модуля немає в структурі |
| `lesson_not_found` | 404 | Уроку немає в структурі (з 1.7.0) |
| `book_not_found` | 404 | Книги немає або вона чужа |
| `wrong_status` | 409 | Дія недоступна в поточному стані чернетки чи фото |
| `job_running` | 409 | Уже виконується фонова робота |
| `revision_conflict` | 409 | `ifRevision` не збігається з ревізією на сервері |
| `submit_blocked` | 400 | Відправка неможлива; деталі в `blockers[]` |
| `server_error` | 500 | Внутрішня помилка; можна повторити пізніше |

Чуже — завжди `404`, а не `403`: застосунок не дізнається, що чужа чернетка існує.

## 6. Маркетплейс (лише читання)

GrabFusion читає **публічні** маршрути каталогу маркетплейсу без ключа мосту (наприклад, сторінку
курсу за slug). Писати у вітрину може лише Studio. Якщо потрібного публічного маршруту немає —
B просить A коментарем у документі плану.

## 7. Для частини B

- Мок-сервер віддає фікстури з `docs/photo-drafts-api/fixtures/` за таблицею розділу 4; помилки —
  фікстури `error-*.json`.
- Перевіряйте власні моделі даних проти `schema.json` (наприклад, бібліотекою `jsonschema`).
- Запит на зміну контракту — коментарем у документі плану; A відповідає, додає фікстуру й запис у
  журнал змін нижче.

## 8. Журнал змін контракту

| Версія | Дата | Зміна |
|---|---|---|
| 1.7.0 | 2026-11-13 | Прохід «підказати» для одного уроку: `POST …/lessons/:lessonId/suggest` (202) і `POST …/lessons/:lessonId/suggestion` (`accept` / `reject`), нова межа `maxLessonSuggestionChars` (500), `lesson.suggestion`, `job.kind: suggest` з `job.lessonId`, `pass: lesson` в `ai-options`. Пропозиція не чіпає `body`, доки її не прийняли. Лише додавання; фікстури `suggest-running`, `get-draft-suggestion`, `suggestion-accepted` |
| 1.6.0 | 2026-11-11 | «Курс зі скану документа»: `courseSource` (`photos` / `document`) у `POST` створення, у чернетці й у переліку; для `document` сторінки розпізнаються дослівно (`photo.text` — тепер і в курсів), `PUT …/photos/:photoId/text` і блокер `empty_page` діють і для них; прохід «Розкласти» курсу додає `structure.summary` і `structure.outcomes` (поля курсу в Studio). Лише додавання; фікстура `get-draft-course-document` |
| 1.5.0 | 2026-11-10 | «Набір книги» без наявної книги: `submit` сам створює книгу в Studio — новий вид цілі `book` (адитивно: решта цілей без змін), фікстури `submit-manuscript` (книга) і `submit-manuscript-existing-book` (`inbox`). |
| 1.4.0 | 2026-11-09 | Вибір моделі й бали за проходи 2–3: новий `GET …/ai-options`, необовʼязкове `modelId` у `POST …/structure` і `…/generate` (нове необовʼязкове тіло), бали резервуються до запуску й списуються за фактичною вартістю; нових `kind` помилок немає (недоступна модель → `bad_input`, бракує балів → `ai_budget_exceeded`) |
| 1.3.0 | 2026-10-28 | A5: `kind: manuscript` («Набір книги»): сторінки розпізнаються дослівно (`photo.text`, `textEdited`), нові `newBookTitle`, `PUT …/photos/:photoId/text`, `note` у тілі додавання фото, `bookId` у PATCH рукопису, межі `maxManuscriptPages` / `manuscriptPagesPerHour` / `maxPageTextChars`, блокер `empty_page`; відправка — пакетом у «Вхідні» (`batchId` / `batchOrder` / `batchBookTitle`). Лише додавання |
| 1.2.0 | 2026-10-28 | A4: для `kind: instruction` — `instructionMode` (`assembly` / `operation`) і `modelCode` у чернетці, при створенні й у PATCH; відправка інструкції дає готову пропозицію кроків у майстрі технічних інструкцій. Лише додавання |
| 1.1.0 | 2026-10-28 | A2: `POST …/structure` приймає необовʼязкове `{ replace }`; описано поведінку проходів 2–3, відправки (курс / експрес-чернетка / «Вхідні»), завислих робіт. Лише додавання |
| 1.0.0 | 2026-10-28 | Перша версія (A0): чернетки, фото, описи, проходи 2–3, відправка, межі, коди помилок; до G1 додано `forbidden`, `ai_budget_exceeded` і правило ревізії для фонових результатів |

Без зміни версії: **журнал #538 (10.11.2026)** — прохід 1 (опис кадру, розпізнавання сторінки рукопису) переведено на бали
(`server/external/visionBilling.ts`); форма запитів і відповідей не змінилась. Запобіжник на сервері —
`PHOTO_DRAFT_PASS1_CREDITS=off` повертає прохід 1 на грошовий ліміт тексту. Скани WriterScan (без чернетки) не змінювались.

Без зміни версії: **журнал #541 (10.11.2026)** — (1) `DELETE` приймає й відправлену чернетку (раніше `409 wrong_status`); (2) поза схемою photo-drafts, поряд із `POST /api/external/v1/pair`: `POST /api/external/v1/pair/email {email}`
— код підключення на пошту облікового запису для автора не біля комп'ютера. Без входу; відповідь `202 {ok, message}` ОДНАКОВА, чи є такий обліковий запис; коди помилок `bad_input` 400, `too_many_attempts` 429,
`mail_unavailable` 503 (SMTP не налаштовано). Код той самий одноразовий, що й зі Студії (токен лише `photo-drafts`), але живе 15 хв і НЕ скасовує код, який автор бачить на екрані Студії; у листі є посилання
`<адреса GrabFusion>#pair=КОД`. Ліміти: 8 запитів з адреси / 10 хв, 3 листи на пошту / 30 хв, 100 листів на годину; адреса телефона передається в `X-Forwarded-For`.
