import React, { useEffect, useMemo, useState } from 'react';
import {
  LayoutDashboard,
  Flame,
  Sparkles,
  PenSquare,
  BarChart3,
  BookOpen,
  GraduationCap,
  Wand2,
  Trophy,
  Users,
  ArrowRight,
  CheckCircle2,
  FileWarning,
  Loader2,
  Library,
  Coins,
  Plus,
  Trash2,
  BookPlus,
  X,
  FileText,
  Smartphone,
} from 'lucide-react';
import type { AuthUser, Book, NavigationTab, WriterMasteryState, SkillCategory } from '../types';
import { SKILL_CATEGORIES, SKILL_TASKS, INITIAL_MASTERY_STATE } from '../data/skillsData';
import { useLanguage } from '../i18n/LanguageContext';
import { CoursesBlock, InstructionsBlock, PhoneDraftsBlock, useMyWorks } from './MyWorksBlocks';
import { GrabfusionConnectModal } from './GrabfusionConnectModal';
import { loadInstructionDraft } from '../utils/instructionDraft';
import { apiPath } from '../utils/basePath';
import { cacheBookLocally, fetchServerBook, listBooks, loadBook, saveMeta, META_ACTIVE_BOOK, type BookSummary } from '../utils/storage';
import { getPrivateDoc, setPendingPrivateStore, usablePrivateStores, type PrivateDocSummary, type PrivateStoreInfo } from '../utils/privateStore';
import { PrivateMaterialsSection } from './PrivateMaterialsSection';
import { PrivateScanReview } from './PrivateScanReview';
import {StudioBookDocuments} from './StudioBookDocuments';
import { AuthorMcpPanel } from './AuthorMcpPanel';

interface DashboardViewProps {
  book: Book;
  authUser: AuthUser | null;
  totalWords: number;
  onNavigateToTab: (tab: NavigationTab) => void;
  /** Відкрити майстер створення книги (CreateBookModal у власника, App.tsx). */
  onOpenCreateWizard: () => void;
  /** Створити порожню книгу «з нульової планки» й одразу відкрити редактор. */
  onScore:(s:import('../utils/scoreParts').Sheet)=>Promise<boolean>;
  onCreateBlankBook: () => void;
  /** Відкрити книгу, знайдену локально або отриману з сервера без перезапису. */
  backupActions?: React.ReactNode;
  onBackupBook?: (id: string) => Promise<void>;
  backupBusy?: boolean;
  onOpenExistingBook: (book: Book, serverRevision?: number) => Promise<void>;
  /** Видалити книгу за id (власник обробляє перемикання активної книги). */
  onDeleteBook: (id: string, options?: { cloud?: boolean }) => void | Promise<void>;
  /** «Мої роботи»: відкрити експрес-чернетку інструкції (майстер інструкцій із цією чернеткою). */
  onOpenExpressInstruction?: (draftId: string) => void;
  /** «Мої роботи»: відкрити інструкцію, що лежить у цьому браузері (конструктор). */
  onOpenLocalInstruction?: () => void;
  /** «Мої роботи»: відкрити курс у «Створити курс». */
  onOpenCourse?: (courseId: string) => void;
  /** «Приватні матеріали»: відкрити курс із локального сервера в «Створити курс». */
  onOpenPrivateCourse?: (storeId: string, courseId: string) => void;
  /** «Приватні матеріали»: відкрити інструкцію з локального сервера в конструкторі інструкцій. */
  onOpenPrivateInstruction?: (storeId: string, docId: string) => void;
}

interface ServerBookSummary {
  ownerId?:string|null;
  id: string;
  title: string;
  updatedAt: string;
  revision: number;
}

interface StyleStatus {
  loading: boolean;
  exists: boolean;
  updatedAt?: string;
}

interface LastAiAnalysis {
  readabilityScore: number;
  issuesCount: number;
  checkedAt: string;
  sectionTitle?: string;
}

/** Той самий орієнтир «повноцінного роману», що і в бейджі «100 000 слів» (skillsData.ts). */
const BOOK_WORDS_MILESTONE = 100_000;

/** Той самий localStorage-місток, яким AIStudioView повідомляє MasteryView про використання AI-редактора (Фаза 0, 0.5). */
const LAST_AI_ANALYSIS_KEY = 'nova_last_ai_analysis';

export const DashboardView: React.FC<DashboardViewProps> = ({
  book,
  authUser,
  totalWords,
  onNavigateToTab,
  onOpenCreateWizard,
  onScore,onCreateBlankBook,
  backupActions, onBackupBook, backupBusy,
  onOpenExistingBook,
  onDeleteBook,
  onOpenExpressInstruction,
  onOpenLocalInstruction,
  onOpenCourse,
  onOpenPrivateCourse,
  onOpenPrivateInstruction,
}) => {
  const { t, lang } = useLanguage();

  // «Мої роботи»: інструкції, курси й чернетки з телефона поряд із книгами.
  const myWorks = useMyWorks(authUser?.id);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const localInstruction = useMemo(() => {
    const doc = loadInstructionDraft();
    const title = doc?.title?.trim();
    return doc && (title || doc.steps?.some((st) => st.title?.trim() || st.description?.trim())) ? title || 'Інструкція без назви' : null;
  }, [book.id, book.updatedAt]);
  const handleRestoreInstruction = async (phoneDraftId: string) => {
    if (restoringId) return;
    setRestoringId(phoneDraftId);
    setRestoreError(null);
    try {
      const res = await fetch(apiPath(`/api/my-works/phone-drafts/${encodeURIComponent(phoneDraftId)}/reopen-instruction`), {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || typeof data?.draftId !== 'string') throw new Error(data?.error || 'Не вдалося відновити інструкцію.');
      onOpenExpressInstruction?.(data.draftId);
    } catch (e) {
      setRestoreError(e instanceof Error ? e.message : 'Не вдалося відновити інструкцію.');
    } finally {
      setRestoringId(null);
    }
  };

  // Стан майстерності живе лише в MasteryView (localStorage) — тут лише
  // читаємо той самий ключ, як і AIStudioView/MasteryView уже роблять одне
  // з одним (Фаза 0), щоб не вигадувати нову архітектуру підняття стану.
  const mastery: WriterMasteryState = useMemo(() => {
    try {
      const saved = localStorage.getItem('nova_writer_mastery_state');
      if (saved) return JSON.parse(saved);
    } catch {
      /* фолбек нижче */
    }
    return INITIAL_MASTERY_STATE;
  }, []);

  const [styleStatus, setStyleStatus] = useState<StyleStatus>({ loading: !!authUser?.id, exists: false });
  const [lastAnalysis, setLastAnalysis] = useState<LastAiAnalysis | null>(null);

  useEffect(() => {
    if (!authUser?.id) {
      setStyleStatus({ loading: false, exists: false });
      return;
    }
    let cancelled = false;
    setStyleStatus({ loading: true, exists: false });
    fetch(`/api/style/${authUser.id}`, { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return;
        if (data?.contentMd) {
          setStyleStatus({ loading: false, exists: true, updatedAt: data.updatedAt });
        } else {
          setStyleStatus({ loading: false, exists: false });
        }
      })
      .catch(() => {
        if (!cancelled) setStyleStatus({ loading: false, exists: false });
      });
    return () => {
      cancelled = true;
    };
  }, [authUser?.id]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(LAST_AI_ANALYSIS_KEY);
      if (raw) setLastAnalysis(JSON.parse(raw));
    } catch {
      /* немає збереженого аналізу — це нормальний стан */
    }
  }, []);

  // "Де мені це подивитися" — список УСІХ книг письменника. Раніше такого
  // списку не було в жодному екрані застосунку: письменник бачив лише
  // активну книгу (utils/storage.ts → META_ACTIVE_BOOK).
  /** Зростає після видалення книги: обидва переліки (локальний і зі Studio) мають перечитатися. */
  const [booksRefresh, setBooksRefresh] = useState(0);
  const [myBooks, setMyBooks] = useState<BookSummary[]>([]);
  useEffect(() => {
    let cancelled = false;
    listBooks()
      .then((books) => {
        if (!cancelled) setMyBooks(books);
      })
      .catch(() => {
        /* немає книг або сховище недоступне — порожній список ок */
      });
    return () => {
      cancelled = true;
    };
  }, [book.id, book.updatedAt, booksRefresh]);

  const handleSwitchBook = async (id: string) => {
    if (id === book.id) return;
    await saveMeta(META_ACTIVE_BOOK, id);
    window.location.reload();
  };

  // Серверні книги належать лише поточному акаунту (GET /api/books).
  // Локальний listBooks читає IndexedDB цього пристрою і НЕ є повним переліком.
  const [serverBooks, setServerBooks] = useState<ServerBookSummary[]>([]);
  const [serverBooksLoading, setServerBooksLoading] = useState(false);
  const [serverBooksError, setServerBooksError] = useState<string | null>(null);
  const [openingBookId, setOpeningBookId] = useState<string | null>(null);
  const [openBookError, setOpenBookError] = useState<string | null>(null);

  useEffect(() => {
    if (!authUser?.id) {
      setServerBooks([]);
      setServerBooksError(null);
      setServerBooksLoading(false);
      return;
    }
    let cancelled = false;
    setServerBooksLoading(true);
    setServerBooksError(null);
    fetch('/api/books', { credentials: 'same-origin' })
      .then(async (res) => {
        if (!res.ok) throw new Error('Сервер не повернув перелік ваших книг.');
        const data = await res.json();
        return (Array.isArray(data?.books) ? data.books : [])
          .filter((entry: unknown): entry is ServerBookSummary =>
            !!entry && typeof entry === 'object' &&
            typeof (entry as ServerBookSummary).id === 'string' &&
            typeof (entry as ServerBookSummary).revision === 'number');
      })
      .then((books) => { if (!cancelled) setServerBooks(books); })
      .catch((error: unknown) => {
        if (!cancelled) setServerBooksError(error instanceof Error ? error.message : 'Не вдалося отримати список книг.');
      })
      .finally(() => { if (!cancelled) setServerBooksLoading(false); });
    return () => { cancelled = true; };
  }, [authUser?.id, book.id, booksRefresh]);

  const handleOpenCloudBook = async (bookId: string) => {
    if (!authUser?.id || openingBookId) return;
    setOpeningBookId(bookId);
    setOpenBookError(null);
    try {
      // Якщо на пристрої вже є своя копія — ніколи не замінюємо її мовчки.
      const local = await loadBook(bookId);
      if (local && (!local.wardrobeDocument||local.wardrobeDocument.dirty) && !window.confirm(
        'На цьому пристрої вже збережена копія цієї книги. Завантажити серверну версію замість локальної? Якщо маєте незбережені локальні правки, натисніть «Скасувати».'
      )) return;

      const { book: restored, revision } = await fetchServerBook(bookId);
      await onOpenExistingBook(restored, revision);
    } catch (error) {
      setOpenBookError(error instanceof Error ? error.message : 'Не вдалося відкрити книгу.');
    } finally {
      setOpeningBookId(null);
    }
  };

  // Модалка вибору способу створення (візард / з нульової планки) і
  // підтвердження видалення книги.
  const [createChooserOpen, setCreateChooserOpen] = useState(false);
  // Приватне збереження на локальному сервері (журнал #549): галочка з'являється лише якщо автору призначено сервер, який у мережі й
  // досяжний із цього браузера. Хмара лишається типовим варіантом.
  const [privateStores, setPrivateStores] = useState<PrivateStoreInfo[]>([]);
  const [privateChecked, setPrivateChecked] = useState(false);
  const [privateStoreId, setPrivateStoreId] = useState('');
  const [privateRefresh, setPrivateRefresh] = useState(0);
  // «Вхідні з телефона» (журнал #550): чернетка зі знімків, що лежить на локальному сервері, відкривається поверх дашборда.
  const [scanReview, setScanReview] = useState<{ store: PrivateStoreInfo; docId: string } | null>(null);
  useEffect(() => {
    if (!createChooserOpen) {
      setPrivateChecked(false);
      // Вибору «приватно» тут НЕ скидаємо: вікно закриває той самий клік, що запускає створення книги,
      // і цей ефект виконується вже після нього. Скидання тут робило галочку недійсною — книга мовчки
      // йшла в хмару (знайдено живим прогоном у проді 12.11.2026, журнал #551).
      return;
    }
    setPendingPrivateStore(null); // нове вікно — попередній, незабраний вибір не діє
    let cancelled = false;
    void usablePrivateStores('book').then((list) => {
      if (cancelled) return;
      const ok = list.filter((s) => s.reachable);
      setPrivateStores(ok);
      setPrivateStoreId(ok[0]?.id ?? '');
    });
    return () => {
      cancelled = true;
    };
  }, [createChooserOpen]);
  const choosePrivate = () => setPendingPrivateStore(privateChecked && privateStoreId ? privateStoreId : null);

  const handleOpenPrivateMaterial = async (store: PrivateStoreInfo, doc: PrivateDocSummary) => {
    if (doc.kind === 'scan') {
      setScanReview({ store, docId: doc.id });
      return;
    }
    if (doc.kind === 'course') {
      if (!onOpenPrivateCourse) throw new Error('Приватні курси відкриваються у розділі «Створити курс».');
      onOpenPrivateCourse(store.id, doc.id);
      return;
    }
    if (doc.kind === 'instruction') {
      if (!onOpenPrivateInstruction) throw new Error('Приватні інструкції відкриваються у розділі «Інструкція».');
      onOpenPrivateInstruction(store.id, doc.id);
      return;
    }
    const full = await getPrivateDoc(store.id, doc.id);
    const restored = full.payload as unknown as Book;
    if (!restored || restored.id !== doc.id || !Array.isArray(restored.chapters)) throw new Error('Локальний сервер повернув неповні дані книги. Відкриття скасовано.');
    const local = await loadBook(doc.id);
    if (local && !window.confirm('На цьому пристрої вже збережена копія цієї книги. Завантажити версію з локального сервера замість неї?')) return;
    const privateBook: Book = { ...restored, privateStore: { storeId: store.id } };
    await cacheBookLocally(privateBook);
    await onOpenExistingBook(privateBook);
    setPrivateRefresh((v) => v + 1);
  };
  const [grabfusionOpen, setGrabfusionOpen] = useState(false);
  /** Книга, яку просять видалити: мінімум, спільний для локального переліку й переліку зі Studio. */
  const [bookToDelete, setBookToDelete] = useState<{ id: string; title: string; privateStore?: { storeId: string } } | null>(null);
  /**
   * Де саме лежить книга — вікно видалення мусить назвати це прямо (журнал #552): раніше воно просто питало
   * «точно видалити?», а книга при цьому зникала лише з браузера й поверталася зі Studio наступного разу.
   */
  // Будь-яка НЕ приватна книга могла потрапити в хмару (збереження дзеркалить її туди), тож видаляємо й звідти.
  // Свідомо не питаємо про це перелік `serverBooks`: він буває ще не завантажений, і тоді копія в хмарі лишилася б
  // мовчки. Якщо книги там немає, сервер відповідає 404, і це нормальний результат.
  const inCloud = (b: { privateStore?: { storeId: string } }) => !b.privateStore;
  const privateStoreName = (b: { privateStore?: { storeId: string } }) =>
    privateStores.find((st) => st.id === b.privateStore?.storeId)?.name || t('dashboard.deleteBookLocalServerFallback');
  const deletePlaces = (b: { privateStore?: { storeId: string } }) => {
    const places: Array<{ key: string; text: string; tone: string }> = [];
    if (b.privateStore) places.push({ key: 'local', tone: 'text-emerald-300', text: t('dashboard.deleteBookWhereLocal', { name: privateStoreName(b) }) });
    if (inCloud(b)) places.push({ key: 'cloud', tone: 'text-sky-300', text: t('dashboard.deleteBookWhereCloud') });
    places.push({ key: 'browser', tone: 'text-slate-400', text: t('dashboard.deleteBookWhereBrowser') });
    return places;
  };
  // Чи є книга у вітрині, Studio локально не знає (публікація живе в маркетплейсі), тож для хмарної книги
  // показуємо застереження завжди — воно сформульоване як умова («якщо книга є у вітрині»).
  const deleteStorefrontNote = (b: { privateStore?: { storeId: string } }) => inCloud(b);

  // Персональний облік витрат токенів (Завдання 2 grill-me сесії) — та сама
  // усage_log-агрегація, що й адмінська панель, але відфільтрована сервером
  // (server/usageRoutes.ts → GET /api/usage/me) лише під цього користувача.
  interface MyUsage {
    totals: { totalUsd: number; todayUsd: number; generations: number };
    byModel: { key: string; count: number; costUsd: number }[];
  }
  const [myUsage, setMyUsage] = useState<MyUsage | null>(null);
  useEffect(() => {
    if (!authUser?.id) {
      setMyUsage(null);
      return;
    }
    let cancelled = false;
    fetch('/api/usage/me?days=30', { credentials: 'same-origin' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data) setMyUsage(data);
      })
      .catch(() => {
        /* тихо: віджет просто не покажеться */
      });
    return () => {
      cancelled = true;
    };
  }, [authUser?.id]);

  const weakestCategories = useMemo(() => {
    const scores = mastery.diagnostic?.categoryScores;
    if (!scores) return [];
    return (Object.entries(scores) as [SkillCategory, number][])
      .sort((a, b) => a[1] - b[1])
      .slice(0, 5)
      .map(([id, score]) => {
        const info = SKILL_CATEGORIES.find((c) => c.id === id);
        return { id, score, titleUk: info?.titleUk || id, titleEn: info?.titleEn || id };
      });
  }, [mastery.diagnostic]);

  const todayTask = useMemo(
    () => SKILL_TASKS.find((task) => task.id === mastery.todayTaskId),
    [mastery.todayTaskId]
  );

  const bookProgressPct = Math.min(100, Math.round((totalWords / BOOK_WORDS_MILESTONE) * 100));

  const quickLinks: { tab: NavigationTab; icon: React.ComponentType<{ className?: string }>; labelKey: string }[] = [
    { tab: book.wardrobeDocument?'pdf-editor':'editor', icon: BookOpen, labelKey: 'dashboard.quickBook' },
    { tab: 'courses', icon: GraduationCap, labelKey: 'dashboard.quickCourses' },
    { tab: 'mastery', icon: Trophy, labelKey: 'dashboard.quickMastery' },
    { tab: 'ai-studio', icon: Wand2, labelKey: 'dashboard.quickAi' },
    { tab: 'characters', icon: Users, labelKey: 'dashboard.quickCharacters' },
  ];

  return (
    <div className="flex-1 p-4 lg:p-6 overflow-y-auto bg-slate-900 text-slate-100 space-y-6">
      {/* Header */}
      <div className="nova-glass-dark rounded-2xl p-6 border border-slate-800 flex items-center gap-3">
        <div className="w-11 h-11 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
          <LayoutDashboard className="w-6 h-6" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-100">{t('dashboard.title')}</h1>
          <p className="text-sm text-slate-400">{t('dashboard.subtitle', { name: authUser?.name || t('dashboard.guestName') })}</p>
        </div>
      </div>

      {authUser?.id && !authUser.isGuest && <AuthorMcpPanel
        key={authUser.id}
        userId={authUser.id}
        onOpenBook={handleOpenCloudBook}
        onOpenCourse={onOpenCourse}
        onCreated={course => course ? myWorks.reload() : setBooksRefresh(n => n + 1)}
      />}
      <StudioBookDocuments onScore={onScore} books={serverBooks.filter(b=>b.ownerId===authUser?.id)} userId={authUser?.id??null} opening={openingBookId} onOpen={id=>void handleOpenCloudBook(id)} onDelete={b=>setBookToDelete(b)} onCreate={()=>setCreateChooserOpen(true)}/>
      {/* Швидке повернення до книги з іншого пристрою. Чужі книги сервер не віддає. */}
      <section data-testid="existing-book-entry" className="nova-glass-dark rounded-2xl p-5 border border-cyan-500/30">
        <div className="flex items-center gap-2 mb-2">
          <BookOpen className="w-5 h-5 text-cyan-300" />
          <h2 className="text-base font-bold text-slate-100">{t('dashboard.openExistingHeading')}</h2>
        </div>
        <p className="text-xs text-slate-400 mb-4">{t('dashboard.openExistingDesc')}</p>
        <div className="rounded-xl bg-slate-950/50 border border-cyan-500/20 p-3 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-white truncate">
              {serverBooks.find((entry) => entry.id === 'BK-2084-CYBER')?.title || 'BK-2084-CYBER'}
            </div>
            <div className="text-xs text-slate-400 font-mono">BK-2084-CYBER</div>
          </div>
          <button
            type="button"
            onClick={() => void handleOpenCloudBook('BK-2084-CYBER')}
            disabled={!authUser?.id || openingBookId !== null}
            className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-slate-950 font-bold text-sm"
          >
            {openingBookId === 'BK-2084-CYBER' ? <Loader2 className="w-4 h-4 animate-spin" /> : <BookOpen className="w-4 h-4" />}
            {t('dashboard.openCyberBook')}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
        {serverBooksLoading && (
          <p className="mt-3 text-xs text-slate-400 flex items-center gap-2"><Loader2 className="w-3.5 h-3.5 animate-spin" />{t('dashboard.loadingCloudBooks')}</p>
        )}
        {serverBooks.filter((entry) => entry.id !== 'BK-2084-CYBER').length > 0 && (
          <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
            {serverBooks.filter((entry) => entry.id !== 'BK-2084-CYBER').slice(0, 6).map((entry) => (
              <button
                type="button"
                key={entry.id}
                onClick={() => void handleOpenCloudBook(entry.id)}
                disabled={openingBookId !== null}
                className="flex items-center justify-between text-left gap-2 rounded-lg border border-slate-700/70 p-3 bg-slate-900/50 hover:bg-slate-800 disabled:opacity-50"
              >
                <span className="min-w-0">
                  <span className="block font-semibold text-sm text-slate-100 truncate">{entry.title || entry.id}</span>
                  <span className="block text-xs text-slate-500 truncate">{entry.id}</span>
                </span>
                {openingBookId === entry.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowRight className="w-4 h-4 shrink-0 text-cyan-300" />}
              </button>
            ))}
          </div>
        )}
        {serverBooksError && <p role="alert" className="mt-3 text-xs text-amber-300">{serverBooksError}</p>}
        {openBookError && <p role="alert" className="mt-3 text-xs text-rose-300">{openBookError}</p>}
      </section>

      <PrivateMaterialsSection userId={authUser?.id ?? null} onOpen={handleOpenPrivateMaterial} refreshKey={privateRefresh} />
      {scanReview && (
        <PrivateScanReview
          store={scanReview.store}
          docId={scanReview.docId}
          onClose={() => {
            setScanReview(null);
            setPrivateRefresh((v) => v + 1);
          }}
          onCreated={async (kind, id) => {
            const store = scanReview.store;
            setScanReview(null);
            setPrivateRefresh((v) => v + 1);
            await handleOpenPrivateMaterial(store, { id, kind, revision: 1, createdAt: '', updatedAt: '', size: 0, meta: {} });
          }}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* 1. Профіль + XP + Рівень */}
        <div className="lg:col-span-1 nova-glass-dark rounded-2xl p-5 border border-slate-800">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-12 h-12 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-sm shrink-0">
              Lvl {mastery.level}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-100 truncate">{mastery.levelTitle}</div>
              <div className="flex items-center gap-1.5 text-[11px] text-orange-400 font-semibold">
                <Flame className="w-3.5 h-3.5" />
                <span>{t('dashboard.streak', { n: String(mastery.dailyStreak) })}</span>
              </div>
            </div>
          </div>
          <div className="text-[11px] text-slate-400 mb-1 flex justify-between">
            <span>{t('dashboard.xpLabel')}</span>
            <span className="font-mono text-slate-300">{mastery.xp} XP</span>
          </div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-500 to-orange-400"
              style={{ width: `${Math.min(100, mastery.xp % 100)}%` }}
            />
          </div>
          <button
            onClick={() => onNavigateToTab('mastery')}
            className="mt-4 w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-800 text-slate-300 text-xs font-semibold transition-colors"
          >
            <span>{t('dashboard.goToMastery')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 2. Мій стиль */}
        <div className="lg:col-span-1 nova-glass-dark rounded-2xl p-5 border border-slate-800 flex flex-col">
          <div className="flex items-center gap-2 mb-3">
            <Sparkles className="w-4 h-4 text-cyan-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('dashboard.styleHeading')}</h3>
          </div>
          {styleStatus.loading ? (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('dashboard.styleLoading')}</span>
            </div>
          ) : styleStatus.exists ? (
            <div className="flex items-center gap-2 text-sm text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {t('dashboard.styleReady', {
                  date: styleStatus.updatedAt ? new Date(styleStatus.updatedAt).toLocaleDateString() : '',
                })}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-sm text-slate-400">
              <FileWarning className="w-4 h-4 shrink-0" />
              <span>{authUser?.id ? t('dashboard.styleNotReady') : t('dashboard.styleNeedsLogin')}</span>
            </div>
          )}
          <button
            onClick={() => onNavigateToTab('mastery')}
            className="mt-auto pt-4 w-full flex items-center justify-center gap-1.5 py-2 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/30 text-cyan-300 text-xs font-bold transition-colors"
          >
            <span>{t('dashboard.goToStyle')}</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* 4. Поточний проєкт */}
        <div className="lg:col-span-1 nova-glass-dark rounded-2xl p-5 border border-slate-800">
          <div className="flex items-center gap-2 mb-3">
            <BookOpen className="w-4 h-4 text-indigo-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('dashboard.projectHeading')}</h3>
          </div>
          <div className="text-sm font-bold text-slate-100 truncate mb-0.5">{book.title || t('dashboard.untitled')}</div>
          <div className="text-[11px] text-slate-500 mb-3">{book.genre}</div>
          <div className="text-[11px] text-slate-400 mb-1 flex justify-between">
            <span>{t('dashboard.wordsProgress', { n: totalWords.toLocaleString() })}</span>
            <span className="font-mono text-slate-300">{bookProgressPct}%</span>
          </div>
          <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-indigo-500 to-blue-400" style={{ width: `${bookProgressPct}%` }} />
          </div>
          <p className="mt-2 text-[10px] text-slate-500">{t('dashboard.wordsProgressHint')}</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* 3. Найслабші навички */}
        <div className="nova-glass-dark rounded-2xl p-5 border border-slate-800">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="w-4 h-4 text-rose-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('dashboard.weakestHeading')}</h3>
          </div>
          {weakestCategories.length === 0 ? (
            <p className="text-sm text-slate-500">{t('dashboard.weakestEmpty')}</p>
          ) : (
            <div className="space-y-2.5">
              {weakestCategories.map((cat) => (
                <div key={cat.id}>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>{cat.titleUk}</span>
                    <span className="font-mono">{cat.score}%</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                    <div className="h-full bg-gradient-to-r from-rose-500 to-orange-400" style={{ width: `${cat.score}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 5 + 6: Сьогоднішня вправа та останній AI-аналіз */}
        <div className="space-y-4">
          <div className="nova-glass-dark rounded-2xl p-5 border border-amber-500/20">
            <div className="flex items-center gap-2 mb-2">
              <Flame className="w-4 h-4 text-amber-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('dashboard.todayTaskHeading')}</h3>
            </div>
            {todayTask ? (
              <>
                <div className="text-sm font-bold text-slate-100 mb-1">{todayTask.title}</div>
                <p className="text-[11px] text-slate-500 mb-3 line-clamp-2">{todayTask.goal}</p>
                <button
                  onClick={() => onNavigateToTab('mastery')}
                  className="flex items-center gap-1.5 text-xs font-bold text-amber-400 hover:text-amber-300"
                >
                  <span>{mastery.todayTaskCompleted ? t('dashboard.taskDoneToday') : t('dashboard.startTask')}</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <p className="text-sm text-slate-500">{t('dashboard.noTaskToday')}</p>
            )}
          </div>

          <div className="nova-glass-dark rounded-2xl p-5 border border-slate-800">
            <div className="flex items-center gap-2 mb-2">
              <PenSquare className="w-4 h-4 text-cyan-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('dashboard.lastAnalysisHeading')}</h3>
            </div>
            {lastAnalysis ? (
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-bold text-slate-100">
                    {t('dashboard.readabilityScore', { score: String(lastAnalysis.readabilityScore) })}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {t('dashboard.issuesFound', { n: String(lastAnalysis.issuesCount) })} ·{' '}
                    {new Date(lastAnalysis.checkedAt).toLocaleDateString()}
                  </div>
                </div>
                <button
                  onClick={() => onNavigateToTab('ai-studio')}
                  className="text-xs font-bold text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
                >
                  {t('dashboard.recheck')} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <p className="text-sm text-slate-500">{t('dashboard.lastAnalysisEmpty')}</p>
            )}
          </div>
        </div>
      </div>

      {/* Мої роботи: книги, інструкції й курси — усе, що автор створив, в одному ряду. */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4" data-my-works>
        {/* Мої книги — де мені це подивитися */}
        <div className="nova-glass-dark rounded-2xl p-5 border border-slate-800">
          <div className="flex items-center gap-2 mb-4">
            <Library className="w-4 h-4 text-amber-400" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('dashboard.myBooksHeading')}</h3>
          </div>

          {backupActions && (
            <div className="mb-3">
              <div className="text-sm mb-2 break-words">{book.title}</div>
              {backupActions}
            </div>
          )}
          {/* Велика кнопка створення нової книги */}
          <button
            onClick={() => setCreateChooserOpen(true)}
            className="w-full mb-3 flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm shadow-md shadow-amber-500/20 transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>{t('dashboard.createBook')}</span>
          </button>

          {myBooks.length === 0 ? (
            <p className="text-sm text-slate-500">{t('dashboard.myBooksEmpty')}</p>
          ) : (
            <div className="space-y-1.5 max-h-64 overflow-y-auto">
              {myBooks.map((b) => (
                <div
                  key={b.id}
                  className={`flex items-center gap-1.5 p-2.5 rounded-lg border ${
                    b.id === book.id
                      ? 'bg-amber-500/10 border-amber-500/30'
                      : 'bg-slate-900/60 border-slate-800'
                  }`}
                >
                  <button
                    onClick={() => handleSwitchBook(b.id)}
                    disabled={b.id === book.id}
                    className="flex-1 flex items-center justify-between gap-2 text-left min-w-0 disabled:cursor-default"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-100 truncate">{b.title}</div>
                      <div className="text-[10px] text-slate-500">
                        {b.status} · {b.updatedAt ? new Date(b.updatedAt).toLocaleDateString() : ''}
                      </div>
                    </div>
                    {b.id === book.id ? (
                      <span className="text-[10px] font-bold text-amber-400 shrink-0">{t('dashboard.myBooksActive')}</span>
                    ) : (
                      <ArrowRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    )}
                  </button>
                  {onBackupBook && b.id !== book.id && (
                    <button type="button" disabled={backupBusy}
                      onClick={() => void onBackupBook(b.id)}
                      className="min-h-11 min-w-11 rounded-md text-xs font-bold border border-current disabled:opacity-50"
                      aria-label={`${lang === 'en' ? 'Save ZIP' : 'Зберегти ZIP'} · ${b.title}`}>
                      ZIP
                    </button>
                  )}
                  <button
                    onClick={() => setBookToDelete(b)}
                    data-delete-book={b.id}
                    className="flex items-center gap-1 px-2 py-1.5 rounded-md text-[10px] font-bold text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 border border-slate-700 hover:border-rose-500/40 transition-colors shrink-0"
                    title={t('dashboard.deleteBook')}
                    aria-label={`${t('dashboard.deleteBook')}: ${b.title}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{t('dashboard.deleteBook')}</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <InstructionsBlock
          state={myWorks}
          localTitle={localInstruction}
          restoringId={restoringId}
          error={restoreError}
          onOpenExpress={(id) => onOpenExpressInstruction?.(id)}
          onRestore={(id) => void handleRestoreInstruction(id)}
          onOpenLocal={() => onOpenLocalInstruction?.()}
        />
        <CoursesBlock state={myWorks} onOpenCourse={(id) => onOpenCourse?.(id)} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Мій облік витрат токенів */}
        {authUser?.id && (
          <div className="nova-glass-dark rounded-2xl p-5 border border-slate-800">
            <div className="flex items-center gap-2 mb-4">
              <Coins className="w-4 h-4 text-emerald-400" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">{t('dashboard.myUsageHeading')}</h3>
            </div>
            {!myUsage ? (
              <p className="text-sm text-slate-500">{t('dashboard.myUsageLoading')}</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3 mb-3">
                  <div>
                    <div className="text-[10px] text-slate-500 uppercase">{t('dashboard.myUsageToday')}</div>
                    <div className="text-lg font-bold font-mono text-emerald-300">${myUsage.totals.todayUsd.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-500 uppercase">{t('dashboard.myUsage30d')}</div>
                    <div className="text-lg font-bold font-mono text-slate-200">${myUsage.totals.totalUsd.toFixed(2)}</div>
                  </div>
                </div>
                {myUsage.byModel.length > 0 && (
                  <div className="space-y-1.5">
                    {myUsage.byModel.slice(0, 5).map((row) => (
                      <div key={row.key} className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-400 truncate">{row.key}</span>
                        <span className="font-mono text-slate-300 shrink-0 ml-2">
                          ${row.costUsd.toFixed(3)} · {row.count}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}
        <PhoneDraftsBlock state={myWorks} />
      </div>

      {/* 7. Швидкий доступ */}
      <div className="nova-glass-dark rounded-2xl p-5 border border-slate-800">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-4">{t('dashboard.quickAccessHeading')}</h3>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {quickLinks.map((link) => {
            const Icon = link.icon;
            return (
              <button
                key={link.tab}
                onClick={() => onNavigateToTab(link.tab)}
                className="flex flex-col items-center justify-center gap-2 p-4 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 transition-colors"
              >
                <Icon className="w-5 h-5 text-slate-300" />
                <span className="text-[11px] font-semibold text-slate-300 text-center">{t(link.labelKey)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Модалка вибору способу створення нової книги */}
      {createChooserOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
          onClick={() => setCreateChooserOpen(false)}
        >
          <div
            className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-lg bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-300">
                  <BookPlus className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-white">{t('dashboard.createBookChooserTitle')}</h3>
                  <p className="text-xs text-slate-400">{t('dashboard.createBookChooserDesc')}</p>
                </div>
              </div>
              <button
                onClick={() => setCreateChooserOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              {privateStores.length > 0 && (
                <label data-private-checkbox className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 cursor-pointer">
                  <input type="checkbox" className="mt-0.5" checked={privateChecked} onChange={(e) => setPrivateChecked(e.target.checked)} />
                  <span className="text-xs text-emerald-100 min-w-0">
                    <b>Приватне збереження на локальному сервері</b>
                    <span className="block text-emerald-200/80 mt-0.5">
                      Книга лежатиме лише на вашому сервері, без копії в хмарі. ШІ, PDF-експорт, медіатека, публікація й співавтори для неї недоступні. Без галочки книга зберігається в хмарі, як завжди.
                    </span>
                    {privateStores.length > 1 && (
                      <select className="mt-1.5 bg-slate-900 border border-slate-700 rounded px-2 py-1 text-xs" value={privateStoreId} onChange={(e) => setPrivateStoreId(e.target.value)}>
                        {privateStores.map((st) => (
                          <option key={st.id} value={st.id}>{st.name}</option>
                        ))}
                      </select>
                    )}
                    {privateStores.length === 1 && <span className="block mt-1 text-emerald-300">Сервер: {privateStores[0].name}</span>}
                  </span>
                </label>
              )}
              <button
                onClick={() => {
                  choosePrivate();
                  setCreateChooserOpen(false);
                  onOpenCreateWizard();
                }}
                className="w-full text-left p-4 rounded-xl bg-slate-800/60 border border-slate-700 hover:border-amber-500/40 transition-colors"
              >
                <div className="flex items-center gap-2 text-amber-300 font-bold text-sm">
                  <Wand2 className="w-4 h-4" />
                  <span>{t('dashboard.createBookWizard')}</span>
                </div>
                <p className="text-xs text-slate-400 mt-1">{t('dashboard.createBookWizardDesc')}</p>
              </button>
              <button
                onClick={() => {
                  choosePrivate();
                  setCreateChooserOpen(false);
                  onCreateBlankBook();
                }}
                className="w-full text-left p-4 rounded-xl bg-slate-800/60 border border-slate-700 hover:border-cyan-500/40 transition-colors"
              >
                <div className="flex items-center gap-2 text-cyan-300 font-bold text-sm">
                  <FileText className="w-4 h-4" />
                  <span>{t('dashboard.createBookBlank')}</span>
                </div>
                <p className="text-xs text-slate-400 mt-1">{t('dashboard.createBookBlankDesc')}</p>
              </button>
              <button
                onClick={() => {
                  setCreateChooserOpen(false);
                  setGrabfusionOpen(true);
                }}
                data-create-book-grabfusion
                disabled={privateChecked}
                title={privateChecked ? 'Розпізнавання з телефона потребує хмари, тому для приватного збереження воно недоступне.' : undefined}
                className="w-full text-left p-4 rounded-xl bg-slate-800/60 border border-slate-700 hover:border-violet-500/40 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <div className="flex items-center gap-2 text-violet-300 font-bold text-sm">
                  <Smartphone className="w-4 h-4" />
                  <span>{t('dashboard.createBookGrabfusion')}</span>
                </div>
                <p className="text-xs text-slate-400 mt-1">{t('dashboard.createBookGrabfusionDesc')}</p>
              </button>
            </div>
          </div>
        </div>
      )}

      {grabfusionOpen && <GrabfusionConnectModal onClose={() => setGrabfusionOpen(false)} />}

      {/* Модалка підтвердження видалення книги */}
      {bookToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
          onClick={() => setBookToDelete(null)}
        >
          <div
            className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5">
              <div className="flex items-center gap-2.5 mb-3">
                <div className="w-9 h-9 rounded-lg bg-rose-500/20 border border-rose-500/30 flex items-center justify-center text-rose-300">
                  <Trash2 className="w-5 h-5" />
                </div>
                <h3 className="text-base font-bold text-white">{t('dashboard.deleteBookConfirmTitle')}</h3>
              </div>
              <p className="text-sm text-slate-300">
                {t('dashboard.deleteBookConfirm')} <b className="text-slate-100">«{bookToDelete.title || bookToDelete.id}»</b>
              </p>
              <p className="text-xs text-slate-400 mt-3">{t('dashboard.deleteBookWhereTitle')}</p>
              <ul className="mt-1.5 space-y-1 text-xs" data-delete-book-places>
                {deletePlaces(bookToDelete).map((place) => (
                  <li key={place.key} className="flex items-start gap-1.5 text-slate-300">
                    <span className={place.tone}>•</span>
                    <span>{place.text}</span>
                  </li>
                ))}
              </ul>
              <p className="text-xs text-rose-300 mt-3">{t('dashboard.deleteBookConfirmHint')}</p>
              {deleteStorefrontNote(bookToDelete) && (
                <p className="text-xs text-slate-500 mt-1.5">{t('dashboard.deleteBookStorefrontNote')}</p>
              )}
              <div className="flex gap-2 mt-5">
                <button
                  onClick={() => setBookToDelete(null)}
                  className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold transition-colors"
                >
                  {t('dashboard.cancel')}
                </button>
                <button
                  data-delete-book-confirm
                  onClick={() => {
                    void Promise.resolve(onDeleteBook(bookToDelete.id, { cloud: inCloud(bookToDelete) })).finally(() => {
                      setPrivateRefresh((v) => v + 1);
                      setBooksRefresh((v) => v + 1);
                    });
                    setBookToDelete(null);
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition-colors"
                >
                  {t('dashboard.confirmDelete')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
