import type { Sheet } from './utils/scoreParts';
import { aiDraftText } from '../shared/aiTextOrigin';
import { expressPlanToBook } from './utils/expressBookPlan';
import type { ExpressWizardPayload } from './components/ExpressWizardView';
import { guardedNavigation } from './utils/navigationGuard';
import { CreativeBible } from './components/CreativeBible';
import { CreativeWorkspace } from './components/CreativeWorkspace';
import { CreativeBriefPanel } from './components/CreativeBriefPanel';
import { parseCreativeBiblePath, parseCreativeAccessPath, parseCreativeWorkspacePath } from './utils/appRoutes';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { initialBookData } from './data/initialBook';
import { buildStarterBook, withoutDemoContent } from './utils/starterBook';
import { deletePrivateDoc, emitPrivateSync, putPrivateDoc, setActivePrivateMaterial, setPendingPrivateOpen, takePendingPrivateStore, type PrivateStoreInfo } from './utils/privateStore';
import { StorageMoveBar } from './components/StorageMoveBar';
import { loadActiveOntology } from './utils/ontologyClient';
import { Book, NavigationTab, AuditLogEntry, UserRole, BookVersionSnapshot, HeroArcState } from './types';
import { HeaderNav } from './components/HeaderNav';
import { SidebarNav } from './components/SidebarNav';
import { StartPageView } from './components/StartPageView';
import { ExpressStartView } from './components/ExpressStartView';
import type { ExpressTrackId } from './data/expressTracks';
import type { InstructionBookCreationPayload } from './components/InstructionBuilderView';
import { DiagnosticsView } from './components/DiagnosticsView';
import { EngineeringDocumentPanel } from './components/EngineeringDocumentPanel';
import { EditorView, type PromptConstructorRequest } from './components/EditorView';
import { MasteryFrameworkView } from './components/MasteryFrameworkView';
import { SunLightingProvider } from './context/SunLightingContext';
import { WriterBookProvider } from './context/WriterBookContext';
import { BlocksOpacityProvider } from './context/BlocksOpacityContext';
import { DraggableSun } from './components/mastery/DraggableSun';
import { SunAmbientOverlay } from './components/mastery/SunAmbientOverlay';
import { SunAuraManager } from './components/SunAuraManager';
import { StudioBackdrop } from './components/StudioBackdrop';
import { DashboardView } from './components/DashboardView';
import { KnowledgeView } from './components/KnowledgeView';
import { TrainersView } from './components/TrainersView';
import { BookStructureBuilder } from './components/BookStructureBuilder';
import { PortfolioView } from './components/PortfolioView';
import { PublishingHubView } from './components/PublishingHubView';
import { MarketIntelligenceWindow } from './components/MarketIntelligenceWindow';
import { TableOfContentsView } from './components/TableOfContentsView';
import { QRFootnotesView } from './components/QRFootnotesView';
import { ScenarioView } from './components/ScenarioView';
import { CharactersView } from './components/CharactersView';
import { MindBoardView } from './components/MindBoardView';
import { AIStudioView } from './components/AIStudioView';
import { IllustrationsView } from './components/IllustrationsView';
import { LayoutView } from './components/LayoutView';
import { BookPreviewView } from './components/BookPreviewView';
import { CoverDesignerView } from './components/CoverDesignerView';
import { ChangeLogView } from './components/ChangeLogView';
import { ExportView } from './components/ExportView';
import { MediaLibraryView } from './components/MediaLibraryView';
import { BookSettingsModal } from './components/BookSettingsModal';
import { QuickAiModal } from './components/QuickAiModal';
import type { ChatBatch } from './utils/chatBatch';
import { RoleManagementModal } from './components/RoleManagementModal';
import { VersionSnapshotModal } from './components/VersionSnapshotModal';
import { NotesImportModal } from './components/plugins/NotesImportModal';
import { CreateBookModal } from './components/CreateBookModal';
import { SupportChatWidget } from './components/SupportChatWidget';
import { HelpGuideView } from './components/HelpGuideView';
import { ImportBookModal } from './components/ImportBookModal';
import { ImportMaterialsWizardModal } from './components/ImportMaterialsWizardModal';
import { CollaborationDrawer } from './components/CollaborationDrawer';
import { InviteRoleChoiceModal } from './components/InviteRoleChoiceModal';
import { InviteLoginForm } from './components/InviteLoginForm';
import { CourseStudioView } from './components/CourseStudioView';
import { MySpaceView } from './components/roleStudio/MySpaceView';
import { fetchMyRole, ROLE_SPACE_EVENT } from './components/roleStudio/roleStudioApi';
import { workspaceById, workspaceTabs } from './utils/roleWorkspaces';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthScreen } from './components/AuthScreen';
import { RoleSurveyScreen } from './components/RoleSurveyScreen';
import { AdminOsView } from './components/adminOs/AdminOsView';
import { SubscriptionView } from './components/SubscriptionView';
import { ApiKeysView } from './components/ApiKeysView';
import { ManuscriptFormatterView } from './components/ManuscriptFormatterView';
import { CoursesView } from './components/CoursesView';
import { NarrationView } from './components/NarrationView';
import { PdfEditorView } from './components/PdfEditorView';
import { OnboardingTour } from './onboarding/OnboardingTour';
import { useAuth } from './hooks/useAuth';
import { useTheme } from './hooks/useTheme';
import { useRealtimeSync } from './hooks/useRealtimeSync';
import { estimatePageCount, calculateWordCount } from './utils/helpers';
import { buildBookFromInstructionPayload } from './utils/instructionBook';
import { appendTextToChapterEnd } from './utils/bookText';
import { canAccessTab, canOpenAdminPanel, getDefaultTabForRole, getRoleInfo, hasPermission } from './utils/rbac';
import { diffSectionChange, applySectionPatch, type SectionPatch } from './utils/bookDiff';
import { exportBookToBackupZip, BookBackupManifest } from './utils/bookBackup';
import {
  installAiErrorReporter,
  endpointLabel,
  AI_ERROR_EVENT,
  type AiErrorDetail,
} from './utils/aiClient';
import { migrateImageWrapDefaults } from './utils/wrapMigration';
import {
  loadBook,
  saveBook,
  syncBookToServerNow,
  forgetServerRevision,
  cacheBookFromServer,
  cacheBookLocally,
  fetchServerBook,
  loadMeta,
  saveMeta,
  saveSnapshotData,
  loadSnapshotData,
  migrateFromLocalStorage,
  deleteBook,
  listBooks,
  StorageError,
  META_CHANGELOG,
  META_COWORK_LOCK,
  META_ACTIVE_BOOK,
  type BookSummary,
} from './utils/storage';
import { parseAppPath, buildAppPath, isCorePageTab, type GraphStudioTab } from './utils/appRoutes';
import { GraphStudioPage } from './components/graphStudio/GraphStudioPage';
import {
  STUDIO_ENTRY_PARAMS,
  INITIAL_COURSE_LINK,
  INITIAL_EXPRESS_DRAFT,
  TECHNICAL_DRAFT_STORAGE_KEY,
  parseStudioEntry,
  parseProjectEntry,
  type ProjectEntry,
  type StudioEntryIntent,
} from './utils/studioEntry';
import { RoleOnboardingWizard, type WizardResult } from './components/onboarding/RoleOnboardingWizard';
import { fetchGate, onb } from './components/onboarding/onboardingApi';
import { API_BASE } from './utils/basePath';
import { CorePageView } from './components/CorePageView';
import { stampBookRevision, isNewerBook, describeRevisionGap } from './utils/bookVersion';
import { resolveBookAuthor } from './utils/bookAuthor';
import { otherSessionsOfSameUser } from './utils/deviceSession';
import { AlertTriangle, CheckCircle2, Radio, Loader2, HardDriveDownload, Mail, LogOut, UserCheck, XCircle, BookOpen } from 'lucide-react';
import { useLanguage } from './i18n/LanguageContext';

/** Пауза після останнього натискання клавіші перед автозбереженням. */
const LabyrinthReaderPage = React.lazy(() => import('./components/labyrinth/LabyrinthReader'));
const AUTOSAVE_DEBOUNCE_MS = 2000;

/** Скільки записів журналу тримати в сховищі (старіші відкидаємо). */
const MAX_LOG_ENTRIES = 500;

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

const INITIAL_LOG_ENTRIES: AuditLogEntry[] = [
  {
    id: 'log-seed-1',
    timestamp: new Date(Date.now() - 3600000 * 5).toISOString(),
    action: 'Ініціалізація та створення проекту',
    category: 'system',
    bookId: 'BK-2084-CYBER',
    bookVersion: 'v1.0.0',
    role: 'admin',
    details: 'Створено проект книги «Хроніки Скляного Світу: Архітектор Нео-Києва» [ID: BK-2084-CYBER, Версія: v1.0.0]. Завантажено базові параметри друку та стилі.',
    author: 'Ярослав Вороний (Адміністратор)',
  },
  {
    id: 'log-seed-2',
    timestamp: new Date(Date.now() - 3600000 * 4).toISOString(),
    action: 'Фіксація версії (Snapshot)',
    category: 'version',
    bookId: 'BK-2084-CYBER',
    bookVersion: 'v1.0.0',
    role: 'admin',
    details: 'Фіксація початкового релізу v1.0.0: початковий концепт кіберпанк-роману та перша глава.',
    author: 'Ярослав Вороний',
  },
  {
    id: 'log-seed-3',
    timestamp: new Date(Date.now() - 3600000 * 2).toISOString(),
    action: 'Створення персонажів',
    category: 'character',
    bookId: 'BK-2084-CYBER',
    bookVersion: 'v1.0.0',
    role: 'writer',
    details: 'Додано досьє персонажів: Марк Вербов (Головний герой), Сварог (AI-синтет), Доктор Олена Корнієнко.',
    author: 'Письменник',
  },
  {
    id: 'log-seed-4',
    timestamp: new Date(Date.now() - 1800000).toISOString(),
    action: 'Формування змісту та QR-тегів',
    category: 'structure',
    bookId: 'BK-2084-CYBER',
    bookVersion: 'v1.0.0',
    role: 'designer',
    details: 'Налаштовано автоматичний зміст з відліком сторінок та додано 2 інтерактивні сноски з QR-кодами.',
    author: 'Дизайнер верстки',
  }
];

const WardrobeBookEntry=React.lazy(()=>import('./components/pdf/WardrobeBookEntry').then(m=>({default:m.WardrobeBookEntry})));
/** Розділи, де вміст відкритої книги не показується й не надсилається: приватний охоронець у них не потрібен (журнал #549). */
const TABS_WITHOUT_OPEN_BOOK: ReadonlySet<string> = new Set(['dashboard', 'my-space', 'courses', 'course-studio', 'express', 'subscription', 'api-keys', 'changelog', 'admin']);

export default function App(){
  const initialEntry=useRef(parseAppPath(window.location.pathname,API_BASE)),route=initialEntry.current;
  if(route?.tab==='pdf-editor'&&/^(?:WD|BD)-[a-f0-9-]{36}$/i.test(route.projectId))return <React.Suspense fallback={<p>Завантажуємо документ…</p>}><WardrobeBookEntry documentId={route.projectId}/></React.Suspense>;
  return <StudioApp/>;
}
function StudioApp() {
  const creativeBibleRef = useRef(parseCreativeBiblePath(window.location.pathname, API_BASE));
  const creativeWorkspaceIdRef = useRef(parseCreativeWorkspacePath(window.location.pathname, API_BASE));
  const creativeAccessIdRef = useRef(parseCreativeAccessPath(window.location.pathname, API_BASE));
  const auth = useAuth();
  const { theme, toggleTheme } = useTheme();
  const { t, lang } = useLanguage();

  // Книга підвантажується з IndexedDB асинхронно — до завершення показуємо заставку.
  const [book, setBook] = useState<Book>(initialBookData);
  const [isHydrating, setIsHydrating] = useState<boolean>(true);

  // Audit changelog entries
  const [logEntries, setLogEntries] = useState<AuditLogEntry[]>(INITIAL_LOG_ENTRIES);

  const canManageSiteRoles = !auth.loading && !auth.isGuest && auth.user?.role === 'admin';
  const [isRoleModalOpen, setIsRoleModalOpen] = useState<boolean>(false);
  const [isVersionModalOpen, setIsVersionModalOpen] = useState<boolean>(false);
  const [isNotesImportOpen, setIsNotesImportOpen] = useState<boolean>(false);
  /** Сторінка довідки (кнопка у футері). Стан тут, бо футер — частина оболонки. */
  const [isHelpOpen, setIsHelpOpen] = useState<boolean>(false);
  /** Телефон: бічне меню студії відкрите як шухляда (кнопка ☰ у шапці). */
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const closeMobileNav = useCallback(() => setMobileNavOpen(false), []);
  const [isCreateBookModalOpen, setIsCreateBookModalOpen] = useState<boolean>(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [isImportBookModalOpen, setIsImportBookModalOpen] = useState<boolean>(false);
  const [isImportWizardModalOpen, setIsImportWizardModalOpen] = useState<boolean>(false);
  const [isCollabDrawerOpen, setIsCollabDrawerOpen] = useState<boolean>(false);

  // Cowork-режим: якщо роль зафіксована прийнятим запрошенням до конкретної
  // книги (bookId), перемикач ролей для цієї книги блокується — учасник
  // працює лише в межах ролі, яку йому надав письменник.
  const [coworkLock, setCoworkLock] = useState<{ bookId: string; role: UserRole; userId: string } | null>(null);
  const isRoleLocked = !auth.isGuest && !canManageSiteRoles && !!coworkLock
    && coworkLock.bookId === book.id && coworkLock.userId === auth.user?.id
    && coworkLock.role !== 'admin';
  const currentRole = auth.isGuest ? 'guest' : isRoleLocked ? coworkLock.role : auth.role;

  // Т6.3: опитувальник ролі (Role Onboarding) — хто відкрив, для якого проєкту.
  const [onboarding, setOnboarding] = useState<{ source: string; projectId?: string | null; projectType?: string | null; orderId?: string | null; projectTitle?: string | null; pending?: boolean } | null>(null);
  const [tourStartRequest, setTourStartRequest] = useState(0);
  /** Чи сервер показує майстер автоматично (ROLE_ONBOARDING ≠ off). */
  const [onboardingEnabled, setOnboardingEnabled] = useState(false);
  /** «Відкрити у Студії» конкретний проєкт (з маркетплейсу) — чекає входу. */
  const [projectEntry, setProjectEntry] = useState<ProjectEntry | null>(null);
  const onboardingGateChecked = useRef(false);
  /** Т6.3: спільні курси (за наданим доступом) — відкривають «Створити курс» і без ролі експерта. */
  const [sharedCourseIds, setSharedCourseIds] = useState<string[]>([]);
  const [initialCourseId, setInitialCourseId] = useState<string | null>(null);
  // Приватний курс із дашборда (журнал #549): сервер і курс, які студія курсів відкриває один раз.
  const [initialPrivateCourse, setInitialPrivateCourse] = useState<{ storeId: string; id: string } | null>(null);
  // A server-loaded engineering book may be read by its authenticated owner without
  // giving the account a global writer role or access to other editorial tools.
  const privateEngineeringView=Boolean(book.engineeringDocument&&!book.accessRestricted&&auth.user&&!auth.user.isGuest&&!canAccessTab(auth.user.role,'editor'));
  const extraTabs = useMemo<NavigationTab[]>(() => [...(sharedCourseIds.length ? ['course-studio' as const] : []),...(privateEngineeringView?['editor' as const]:[])], [sharedCourseIds,privateEngineeringView]);
  // Т6.4: простір ролі в цій книзі (учасник чужого проєкту — акцент у меню; власнику й адміну меню повне).
  const [roleSpace, setRoleSpace] = useState<{ projectId: string; workspace: string | null; participantOnly: boolean } | null>(null);
  const [roleSpaceTick, setRoleSpaceTick] = useState(0);
  const selectTabRef = useRef<((tab: NavigationTab) => void) | null>(null);

  // Стан прийняття cowork-запрошення за посиланням `?invite=<token>`.
  const [inviteToken, setInviteToken] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<{
    bookId: string;
    bookTitle: string;
    role: UserRole;
    inviteeEmail: string;
    status: 'pending' | 'accepted' | 'revoked';
  } | null>(null);
  const [inviteScreenStatus, setInviteScreenStatus] = useState<'idle' | 'loading' | 'ready' | 'error' | 'accepting' | 'done'>('idle');
  const [inviteScreenError, setInviteScreenError] = useState<string | null>(null);
  // Після прийняття запрошення — вікно вибору ролі входу перед студією.
  const [roleChoice, setRoleChoice] = useState<{ bookId: string; bookTitle: string; invitedRole: UserRole } | null>(null);

  const [labyrinthDirty, setLabyrinthDirty] = useState(false);
  const [requestedTab, setCurrentTabState] = useState<NavigationTab>('dashboard');
  const canOpenTab = (tab: NavigationTab) =>
    canAccessTab(currentRole, tab) || (!auth.isGuest && extraTabs.includes(tab));
  const currentTab = canOpenTab(requestedTab) ? requestedTab : getDefaultTabForRole(currentRole);
  const setCurrentTab: React.Dispatch<React.SetStateAction<NavigationTab>> = useCallback(
    (next) => guardedNavigation(() => setCurrentTabState(next)), []
  );
  /**
   * Адреса, з якою відкрили Студію (Т0.8, К3): /projects/<книга>/<сторінка>.
   * Читається один раз — далі адресу веде стан (вкладка й книга), а «назад»
   * повертає стан з адреси (popstate нижче).
   */
  const initialRouteRef = useRef(parseAppPath(window.location.pathname, API_BASE));
  const [scoreBridge,showScoreBridge]=useState(()=>new URLSearchParams(window.location.search).has('midiParts'));
  const entrySearch = useRef(new URLSearchParams(window.location.search)).current;
  const openImportedBook = entrySearch.get('from') === 'grabfusion' && initialRouteRef.current?.tab === 'editor';
  const grabfusionCharacterId = openImportedBook ? entrySearch.get('grabfusionCharacter') || undefined : undefined;
  const phoneInboxRef = useRef(entrySearch.get('tab') === 'inbox' &&
    window.location.pathname.replace(/\/$/, '').endsWith('/media'));
  const inboxBookId = phoneInboxRef.current ? entrySearch.get('bookId') : null;
  const initialBookId = initialRouteRef.current?.projectId;
  const isPassportEntry = initialRouteRef.current?.tab === 'editor' && /^STEAM-[a-f0-9]{32}$/.test(initialBookId ?? '');
  const routedBookId = openImportedBook || isPassportEntry ? initialBookId : inboxBookId;
  const [awaitingRoutedBook, setAwaitingRoutedBook] = useState(!!routedBookId);
  /** Герой відкритого профілю (сторінка «Профіль персонажа», /characters/:id). */
  const [coreCharacterId, setCoreCharacterId] = useState<string | undefined>(initialRouteRef.current?.characterId);
  // Т5.2: вкладка Graph Studio (/admin/graph-studio/<вкладка>).
  const [graphTab, setGraphTab] = useState<GraphStudioTab>(initialRouteRef.current?.graphTab ?? 'workflows');
  /** Адресу вже приведено до стану хоча б раз — далі кожна зміна вкладки йде в історію браузера. */
  const routeSyncedRef = useRef(false);
  const [activeChapterId, setActiveChapterId] = useState<string>(book.chapters[0]?.id || '');
  const [activeSectionId, setActiveSectionId] = useState<string>(book.chapters[0]?.sections[0]?.id || '');
  /** Діапазон символів для виділення в EditorView одразу після «Передати текст у книгу» з AI-чату. */
  const [pendingChatHighlight, setPendingChatHighlight] = useState<{
    sectionId: string;
    start: number;
    end: number;
    /** Сам вставлений текст: EditorView шукає його в документі — надійніше за арифметику маркерів (#224). */
    text?: string;
    /** Постійний номер абзацу (Т0.5): перехід зі сторінки «Пошук» (Т1.3) — виділити саме цей абзац. */
    pid?: string;
  } | null>(null);
  /**
   * Фрагмент книги, надісланий з редактора в чат на обговорення
   * (EditorView → «Обговорити фрагмент у чаті»). App — власник і книги, і
   * чату, тож саме тут живе передача між ними.
   */
  const [chatDiscussFragment, setChatDiscussFragment] = useState<{ text: string; where: string } | null>(null);
  /** Пачка абзаців із пошуку за тегом, що чекає, поки чат її прийме карткою. */
  const [chatDiscussBatch, setChatDiscussBatch] = useState<ChatBatch | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [isQuickAiOpen, setIsQuickAiOpen] = useState<boolean>(false);
  /**
   * «Редагувати промт →» з меню правого кліку по фото (EditorView.tsx):
   * контекст того зображення, з яким треба відкрити конструктор промтів.
   */
  const [promptContext, setPromptContext] = useState<PromptConstructorRequest | null>(null);
  /** Збільшується після «Зберегти й згенерувати» — редактор ловить це й догенеровує текст за тим самим фото. */
  const [promptGenerateTick, setPromptGenerateTick] = useState(0);
  /** Знімок кільця сили сонця (DraggableSun) — чекає прикріплення в чат AI. */
  const [pendingSunScreenshot, setPendingSunScreenshot] = useState<File | null>(null);
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const [syncToast, setSyncToast] = useState<string | null>(null);

  // Стан персистентності: показується в шапці замість зникомого тоста.
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  // Помилки AI-запитів: раніше вони просто писалися в консоль.
  const [aiError, setAiError] = useState<AiErrorDetail | null>(null);

  const autosaveTimerRef = useRef<NodeJS.Timeout | null>(null);
  // Прапорець гідратації: перший запис книги в стан не має вмикати автозбереження.
  const hydratedRef = useRef<boolean>(false);

  // Append entry to changelog
  const addLogEntry = useCallback((
    action: string, 
    details: string, 
    category: AuditLogEntry['category'] = 'text',
    customBookId?: string,
    customVersion?: string,
    customRole?: UserRole
  ): AuditLogEntry => {
    const roleToUse = customRole || currentRole;
    const roleInfo = getRoleInfo(roleToUse);
    const newEntry: AuditLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      action,
      category,
      bookId: customBookId || book.id || 'BK-2084-CYBER',
      bookVersion: customVersion || book.version || 'v1.0.0',
      role: roleToUse,
      details,
      author: book.author ? `${book.author} (${roleInfo.nameUk})` : roleInfo.nameUk,
    };
    setLogEntries(prev => [newEntry, ...prev]);
    return newEntry;
  }, [book.id, book.version, book.author, currentRole]);

  // Real-time synchronization hook for WebSockets / Multi-User Collaboration
  const {
    syncStatus,
    collaborators,
    chatMessages,
    myClientId,
    sendChatMessage,
    broadcastBookUpdate,
    broadcastSectionPatch,
    broadcastSnapshot,
    reconnect: reconnectWebSockets
  } = useRealtimeSync({
    book,
    currentRole,
    currentTab,
    disabled: !!book.privateStore,
    activeChapterId,
    activeSectionId,
    onRemoteBookUpdate: useCallback((remoteBook: Book, remoteLogEntry?: AuditLogEntry, opts?: { authoritative?: boolean }) => {
      // Друга лінія захисту від затирання. Перевірка є і в самому хуку, але
      // власником стану книги є саме App — а між надходженням повідомлення
      // й цим колбеком локальна копія могла піти вперед (автор саме набирав
      // текст). Функціональний setState бачить актуальний prev, тож рішення
      // ухвалюється на найсвіжіших даних.
      let applied = true;
      setBook((prev) => {
        // Т6.2: обмежений доступ — книга кімнати і є межа учасника, береться як є.
        if (!opts?.authoritative && !isNewerBook(remoteBook, prev)) {
          applied = false;
          return prev;
        }
        saveBook(remoteBook).catch((e) => console.warn('[storage] remote update', e));
        return remoteBook;
      });
      if (!applied) return;
      setHasUnsavedChanges(false);

      if (remoteLogEntry) {
        setLogEntries(prev => [remoteLogEntry, ...prev.filter(l => l.id !== remoteLogEntry.id)]);
      }

      setSyncToast(`Співавтор синхронізував зміни: «${remoteBook.title}»`);
      setTimeout(() => setSyncToast(null), 3000);
    }, []),
    // Точкова правка від співавтора: змінюємо лише потрібну секцію,
    // не підмінюючи все дерево книги.
    onRemoteSectionPatch: useCallback((patch: SectionPatch) => {
      setBook((prev) => {
        const next = applySectionPatch(prev, patch);
        if (next === prev) return prev;
        saveBook(next).catch((e) => console.warn('[storage] remote patch', e));
        return next;
      });
    }, []),
    /**
     * Прийшла старіша копія — ми лишились на своїй. Кажемо про це прямо:
     * мовчазне ігнорування виглядало б як «синхронізація не працює», а
     * мовчазне застосування (як було) з'їдало б текст.
     */
    onStaleRemoteRejected: useCallback((_staleBook: Book, gapLabel: string) => {
      setSyncToast(
        `Ця книга відкрита ще в одній сесії зі старішим станом (на ${gapLabel} позаду). ` +
          'Залишено вашу версію й надіслано її туди.'
      );
      setTimeout(() => setSyncToast(null), 7000);
    }, []),
    onRemoteVersionSnapshot: useCallback((snapshot: BookVersionSnapshot, remoteBook: Book) => {
      if (remoteBook) {
        setBook(remoteBook);
        saveBook(remoteBook).catch((e) => console.warn('[storage] remote snapshot', e));
      }
      setSyncToast(`Співавтор зафіксував нову версію: ${snapshot.versionNumber} («${snapshot.label}»)`);
      setTimeout(() => setSyncToast(null), 4000);
    }, [])
  });

  // Реєстр схем (Т5.1): після входу — активна версія онтології з сервера
  // (назви, кольори, нові й застарілі типи); далі — щоразу, коли вкладка
  // повертається у фокус, але не частіше, ніж раз на п'ять хвилин. Без мережі
  // лишається збережена копія чи вбудований реєстр.
  const authUserId = auth.user?.id ?? null;
  useEffect(() => {
    if (!authUserId) return;
    void loadActiveOntology();
    let last = Date.now();
    const onFocus = () => {
      if (Date.now() - last < 5 * 60_000) return;
      last = Date.now();
      void loadActiveOntology();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [authUserId]);

  // Повернення з LiqPay/PayPal після оплати завжди веде на сторінку
  // «Підписка», де SubscriptionView сам розбере параметри запиту.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('subscription')) {
      setCurrentTab('subscription');
    }
  }, []);

  // Вхід із головної маркетплейсу в конкретний розділ Студії: `?open=<слаг>`
  // та `?idea=<задум>` (розбір — utils/studioEntry.ts), а також давня адреса
  useEffect(()=>{if(!auth.loading&&!auth.isGuest&&auth.user&&hasPermission(currentRole,'canImportBook')&&entrySearch.has('engineering'))setIsImportBookModalOpen(true);},[auth.loading,auth.isGuest,auth.user?.id,currentRole]);

  // `?create=book` від кнопки «Створити книгу за 5 хвилин». Маркетплейс не
  // знає ні книги, ні вкладки — він передає намір, а рішення ухвалює Студія;
  // саме тому тут той самий механізм, що вже був для `?create=book`.
  //
  // Намір зберігається окремо від адреси й чекає на автентифікацію. Прямо
  // на монтуванні відкривати розділ марно: людина, яка прийшла з
  // маркетплейсу, найчастіше ще не увійшла, і за екраном входу перехід
  // просто згорів би, а параметр із адреси вже зник.
  const [pendingEntry, setPendingEntry] = useState<StudioEntryIntent | null>(null);
  /** Задум книги з маркетплейсу — стане полем «Зерно» в експрес-майстрі. */
  const [entryIdea, setEntryIdea] = useState<string | null>(null);
  /** Гілка майстра, обрана за людину на вході з маркетплейсу (див. нижче). */
  const [entryTrack, setEntryTrack] = useState<ExpressTrackId | null>(null);

  useEffect(() => {
    // Т6.3: проєкт і замовлення з «Відкрити у Студії» — до розбору розділу.
    const project = parseProjectEntry(window.location.search);
    if (project) setProjectEntry(project);
    // `/express/<id>` — посилання GrabFusion на надіслану інструкцію: відкриваємо майстер інструкцій із цією чернеткою.
    const intent =
      parseStudioEntry(window.location.search) ??
      (INITIAL_EXPRESS_DRAFT
        ? ({ tab: 'express', track: 'technical_instruction', draftId: INITIAL_EXPRESS_DRAFT.draftId } as StudioEntryIntent)
        : null) ??
      // `/courses/<id>` з GrabFusion: одразу на цей курс у «Створити курс», а не на дашборд книг.
      (INITIAL_COURSE_LINK ? ({ tab: 'course-studio', courseId: INITIAL_COURSE_LINK.courseId } as StudioEntryIntent) : null);
    if (!intent) {
      if (project) {
        const url = new URL(window.location.href);
        for (const key of STUDIO_ENTRY_PARAMS) url.searchParams.delete(key);
        window.history.replaceState({}, '', url.toString());
      }
      return;
    }
    setPendingEntry(intent);
    // Прибираємо з адреси одразу, як і `invite` нижче: інакше параметри
    // лишаться в історії, і кнопка «назад» відкриє те саме вдруге.
    const url = new URL(window.location.href);
    for (const key of STUDIO_ENTRY_PARAMS) url.searchParams.delete(key);
    if (intent.draftId) url.pathname = url.pathname.replace(/\/express\/[^/]+\/?$/, '/');
    // Курс відкрито — адресу чистимо так само: інакше «назад» відкриє той самий курс удруге,
    // а синхронізація маршруту все одно замінить шлях на сторінку книги.
    if (intent.courseId) url.pathname = url.pathname.replace(/\/courses\/[^/]+\/?$/, '/');
    window.history.replaceState({}, '', url.toString());
  }, []);

  useEffect(() => {
    if (!pendingEntry) return;
    if (auth.loading) return;
    // Розділ відкриваємо лише тому, кому він доступний. Майстер гостю
    // доступний (ТЗ §3.4.1: його проходять до реєстрації), решта розділів —
    // ні; тоді намір лишається в черзі й спрацьовує після входу. Це і є
    // «живий перехід у студію для зареєстрованих»: гостя він не викидає на
    // порожній екран, а чекає, поки той увійде.
    if (!canAccessTab(currentRole, pendingEntry.tab)) return;
    setCurrentTab(pendingEntry.tab);
    setEntryIdea(pendingEntry.idea ?? null);
    // Курс із GrabFusion: «Створити курс» відкривається одразу на ньому (CourseStudioView → initialCourseId).
    if (pendingEntry.courseId) setInitialCourseId(pendingEntry.courseId);
    // Чернетка з GrabFusion: майстер бере її зі сховища браузера (див. TECHNICAL_DRAFT_STORAGE_KEY).
    if (pendingEntry.draftId) {
      try {
        window.localStorage.setItem(TECHNICAL_DRAFT_STORAGE_KEY, pendingEntry.draftId);
      } catch {
        /* без сховища майстер відкриється порожнім — як і раніше */
      }
    }
    // Обидві кнопки блоку NOVA STUDIO обіцяють книгу («Створити книгу за
    // 5 хвилин» і «Створити план книги»), тож розвилку «що створюємо?»
    // проходимо за людину: вона вже сказала, що саме. Гілку все одно можна
    // змінити в майстрі — для цього в нього є «назад до вибору напряму».
    setEntryTrack(pendingEntry.tab === 'express' ? pendingEntry.track ?? 'book' : null);
    setPendingEntry(null);
  }, [pendingEntry, auth.loading, auth.user?.role, currentRole]);

  // Т6.3: шлюз входу (§4). Перший вхід кожного, незавершений опитувальник, а
  // для «Відкрити у Студії» проєкту — роль у ньому невідома чи запит чекає
  // рішення. Під час прийняття запрошення — чекаємо: там свій короткий шлях.
  useEffect(() => {
    if (auth.loading || auth.isGuest || !auth.user || inviteToken) return;
    if (onboardingGateChecked.current) return;
    onboardingGateChecked.current = true;
    (async () => {
      try {
        if (projectEntry) {
          const g = await fetchGate(projectEntry.projectId);
          setOnboardingEnabled(g.enabled);
          if (g.reason === 'pending_request') {
            setOnboarding((prev) => prev ?? { source: 'marketplace', projectId: projectEntry.projectId, pending: true });
            return;
          }
          if (g.required) {
            setOnboarding((prev) => prev ?? { source: projectEntry.orderId ? 'marketplace' : 'open_project', projectId: projectEntry.projectId, orderId: projectEntry.orderId ?? null });
            return;
          }
        }
        const g = await fetchGate();
        setOnboardingEnabled(g.enabled);
        setSharedCourseIds(g.sharedCourses ?? []);
        // «Відкрити у Студії» курс, до якого вже є доступ, — одразу в Студію курсів на ньому.
        const courseId = projectEntry?.projectId.startsWith('course-') ? projectEntry.projectId.slice('course-'.length) : null;
        if (courseId && (g.sharedCourses ?? []).includes(courseId)) {
          setInitialCourseId(courseId);
          setCurrentTab('course-studio');
        }
        if (g.required) setOnboarding((prev) => prev ?? { source: g.session?.source ?? 'first_login', projectId: g.session?.projectId ?? null });
      } catch {
        // Ядро недоступне — Студія працює як раніше, без майстра.
      }
    })();
  }, [auth.loading, auth.isGuest, auth.user, inviteToken, projectEntry]);

  /** Майстер закрито: перейти до Студії, створити книгу чи курс. */
  const handleOnboardingClose = (result: WizardResult) => {
    const launched = onboarding;
    setOnboarding(null);
    if (!result.completed) return;
    void onb('POST', '/api/core/onboarding/events', { event: 'studio_entered', projectId: launched?.projectId ?? null, tab: currentTab }).catch(() => {});
    // Т6.4: ролі змінились — перечитати простір; учасник чужої книги — одразу в «Мій простір».
    setRoleSpaceTick((x) => x + 1);
    if (launched?.projectId && launched.projectId === book.id && ['invitation', 'has_access', 'access_request'].includes(String(result.outcome?.kind))) setCurrentTab('my-space');
    if (result.next === 'create_book') setIsCreateBookModalOpen(true);
    if (result.next === 'create_course' && canAccessTab(auth.user?.role ?? currentRole, 'courses')) setCurrentTab('courses');
  };

  // Т6.3: «Пройти опитувальник ролі» з панелі «Доступ» (додати роль чи запросити доступ пізніше, №23).
  useEffect(() => {
    const onRequest = (e: Event) => {
      const projectId = (e as CustomEvent<{ projectId?: string }>).detail?.projectId;
      if (projectId) setOnboarding({ source: 'manual', projectId });
    };
    window.addEventListener('nova:role-onboarding', onRequest);
    return () => window.removeEventListener('nova:role-onboarding', onRequest);
  }, []);

  // Т6.4: «Мій простір» — простір ролі в поточній книзі (ядро недоступне чи книга локальна — меню як завжди).
  useEffect(() => {
    if (isHydrating || auth.loading || auth.isGuest || !auth.user || !book.id) {
      setRoleSpace(null);
      return;
    }
    let live = true;
    fetchMyRole(book.id)
      .then((v) => live && setRoleSpace({ projectId: v.projectId, workspace: v.activeWorkspace, participantOnly: !v.isOwner && !v.isAdmin && v.roles.length > 0 }))
      .catch(() => live && setRoleSpace(null));
    return () => {
      live = false;
    };
  }, [isHydrating, auth.loading, auth.isGuest, auth.user?.id, book.id, roleSpaceTick]);
  useEffect(() => {
    const onChanged = () => setRoleSpaceTick((x) => x + 1);
    const onOpenTab = (e: Event) => {
      const tab = (e as CustomEvent<{ tab?: NavigationTab }>).detail?.tab;
      if (tab) selectTabRef.current?.(tab);
    };
    window.addEventListener(ROLE_SPACE_EVENT, onChanged);
    window.addEventListener('nova:open-tab', onOpenTab);
    return () => {
      window.removeEventListener(ROLE_SPACE_EVENT, onChanged);
      window.removeEventListener('nova:open-tab', onOpenTab);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const sidebarFocus = useMemo(() => {
    if (!roleSpace?.participantOnly || roleSpace.projectId !== book.id) return null;
    const ws = workspaceById(roleSpace.workspace);
    const tabs = workspaceTabs(roleSpace.workspace, currentRole, extraTabs);
    return ws && tabs.length ? { title: ws.name[lang === 'en' ? 'en' : 'uk'], tabs } : null;
  }, [roleSpace, book.id, currentRole, extraTabs, lang]);

  /** Т6.3: точки запуску «створити / імпортувати проєкт» і «прийняти запрошення». */
  const launchOnboarding = (launch: { source: string; projectId: string; projectType?: string; projectTitle?: string }) => {
    if (!auth.user || auth.isGuest) return;
    void fetchGate(launch.projectId)
      .then((g) => {
        setOnboardingEnabled(g.enabled);
        if (g.enabled && !g.roles.length) setOnboarding({ ...launch, projectType: launch.projectType ?? null, projectTitle: launch.projectTitle ?? null });
      })
      .catch(() => {});
  };

  // Перехід за посиланням cowork-запрошення (?invite=<token>) — токен читаємо
  // один раз і одразу прибираємо з адресного рядка, щоб він не залишався в
  // історії браузера й не перепрацьовувався повторно при кожному рендері.
  useEffect(() => {
    const url = new URL(window.location.href);
    const token = url.searchParams.get('invite');
    if (!token) return;
    setInviteToken(token);
    url.searchParams.delete('invite');
    window.history.replaceState({}, '', url.toString());
  }, []);

  // Публічний перегляд запрошення (без входу) — щоб знати, куди й у якій
  // ролі кличуть, ще до того, як людина авторизується.
  useEffect(() => {
    if (!inviteToken) return;
    let cancelled = false;
    setInviteScreenStatus('loading');
    setInviteScreenError(null);
    (async () => {
      try {
        const res = await fetch(`/api/collaboration/invite/${encodeURIComponent(inviteToken)}`);
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setInviteScreenStatus('error');
          setInviteScreenError(data?.error || 'Запрошення не знайдено або воно недійсне.');
          return;
        }
        setInviteInfo({
          bookId: data.bookId,
          bookTitle: data.bookTitle,
          role: data.role as UserRole,
          inviteeEmail: data.inviteeEmail,
          status: data.status,
        });
        setInviteScreenStatus('ready');
      } catch {
        if (!cancelled) {
          setInviteScreenStatus('error');
          setInviteScreenError('Сервер недоступний. Спробуйте перейти за посиланням ще раз пізніше.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [inviteToken]);

  const handleAcceptInvite = async () => {
    if (!inviteToken || !inviteInfo) return;
    setInviteScreenStatus('accepting');
    setInviteScreenError(null);
    try {
      const res = await fetch(`/api/collaboration/invite/${encodeURIComponent(inviteToken)}/accept`, {
        method: 'POST',
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok) {
        setInviteScreenStatus('ready');
        setInviteScreenError(data?.error || 'Не вдалося прийняти запрошення.');
        return;
      }

      // Запрошення прийнято. Роль поки НЕ фіксуємо: спершу користувач має
      // обрати роль входу у вікні InviteRoleChoiceModal, і вона повинна
      // збігтися з роллю із листа-запрошення.
      setInviteScreenStatus('done');
      setRoleChoice({
        bookId: data.bookId as string,
        bookTitle: data.bookTitle || inviteInfo.bookTitle,
        invitedRole: data.role as UserRole,
      });
    } catch {
      setInviteScreenStatus('ready');
      setInviteScreenError('Сервер недоступний. Спробуйте ще раз.');
    }
  };

  /** Перейти до вікна вибору ролі входу (для вже прийнятих запрошень теж). */
  const startRoleChoice = (info: { bookId: string; bookTitle: string; invitedRole: UserRole }) => {
    setInviteScreenStatus('done');
    setRoleChoice(info);
  };

  /**
   * Підтвердження ролі входу. Роль фіксується як cowork-лок для цієї книги,
   * перемикач ролей блокується, і користувач потрапляє в студію в обраній
   * ролі (відповідність листу-запрошенню вже перевірено в модалці).
   */
  const confirmInviteRole = (role: UserRole) => {
    if (!roleChoice || !auth.user?.id || auth.isGuest || role !== roleChoice.invitedRole) return;
    const lock = { bookId: roleChoice.bookId, role, userId: auth.user.id };
    setCoworkLock(lock);
    saveMeta(META_COWORK_LOCK, lock).catch((e) => console.warn('[storage]', e));

    // Якщо ця книга ще не відкрита локально — створюємо мінімальну
    // заглушку з тим самим ID: реальний вміст прийде через WS-кімнату
    // спільної роботи (server.ts, room:sync), щойно письменник буде онлайн.
    // Демо-контент зразка з заглушки прибираємо: учасник не має бачити в
    // себе ні демо-персонажів, ні їхніх портретів у Медіатеці, поки книга
    // автора ще не прийшла (звернення власника 06.10.2026).
    if (book.id !== lock.bookId) {
      const stubBook: Book = withoutDemoContent({
        ...initialBookData,
        id: lock.bookId,
        title: roleChoice.bookTitle,
        chapters: [],
      });
      setBook(stubBook);
      setActiveChapterId('');
      setActiveSectionId('');
      persistBook(stubBook);
    }

    // Т6.3: коротке підтвердження ролі з запрошення (§24) — без повторного схвалення.
    launchOnboarding({ source: 'invitation', projectId: lock.bookId, projectTitle: roleChoice.bookTitle });
    setInviteToken(null);
    setInviteScreenStatus('idle');
    setRoleChoice(null);
    setCurrentTab(getDefaultTabForRole(role));
  };

  // Жодна невдала відповідь /api/ai/* не має зникнути мовчки.
  useEffect(() => {
    installAiErrorReporter();
    const handler = (event: Event) => {
      setAiError((event as CustomEvent<AiErrorDetail>).detail);
    };
    window.addEventListener(AI_ERROR_EVENT, handler);
    return () => window.removeEventListener(AI_ERROR_EVENT, handler);
  }, []);

  // Гідратація: міграція зі старого localStorage + читання з IndexedDB.
  useEffect(() => {
    let cancelled = false;

    (async () => {
      try {
        await migrateFromLocalStorage();

        const [activeBook, storedLog, storedCoworkLock] = await Promise.all([
          loadBook(),
          loadMeta<AuditLogEntry[]>(META_CHANGELOG),
          loadMeta<{ bookId: string; role: UserRole; userId: string }>(META_COWORK_LOCK),
        ]);

        if (cancelled) return;

        // Адреса з іншою книгою (закладка, посилання співавтора): відкриваємо
        // її, якщо вона є на цьому пристрої, і робимо активною.
        //
        // Крім ПЕРЕЗАВАНТАЖЕННЯ сторінки: так Студія перемикає книгу («Мої
        // книги» → інша книга: активна книга змінюється, сторінка
        // перезавантажується), і тоді в адресі ще стара книга — перемагати
        // має саме нова активна, а адреса підлаштується під неї.
        let storedBook = activeBook;
        const routeBookId = initialRouteRef.current?.projectId || inboxBookId;
        const navigation = (performance.getEntriesByType?.('navigation')?.[0] as PerformanceNavigationTiming | undefined)?.type;
        if (routeBookId && activeBook?.id !== routeBookId && (routedBookId === routeBookId || navigation !== 'reload')) {
          const routed = await loadBook(routeBookId).catch(() => undefined);
          if (cancelled) return;
          if (routed) {
            storedBook = routed;
            await saveMeta(META_ACTIVE_BOOK, routeBookId).catch(() => undefined);
          } else {
            console.warn(`[routes] книги ${routeBookId} з адреси немає на цьому пристрої — відкрито активну`);
          }
        }
        if (phoneInboxRef.current) setCurrentTab('media');
        else if (initialRouteRef.current) setCurrentTab(initialRouteRef.current.tab);

        if (storedBook) {
          setBook(storedBook);
          setActiveChapterId(storedBook.chapters[0]?.id || '');
          setActiveSectionId(storedBook.chapters[0]?.sections[0]?.id || '');
        }
        // Книги на цьому пристрої немає — у стані лишається демо-книга
        // (`initialBookData`, початковий стан). У сховище її НЕ пишемо: там
        // вона не відрізнялася б від книги автора, а гість, який потім
        // зареєструється, отримав би її собі — разом із портретами
        // демо-персонажів у медіатеці. Стартову книгу створює ефект нижче,
        // коли вже відомо, хто в Студії: гостю — цей самий зразок, а
        // зареєстрованому авторові — порожню.
        if (storedLog && storedLog.length) setLogEntries(storedLog);
        if (storedCoworkLock?.bookId && storedCoworkLock.userId) {
          setCoworkLock(storedCoworkLock);
        }
        if (storedBook) setLastSavedAt(new Date().toISOString());
      } catch (err) {
        if (!cancelled) {
          console.error('[storage] Не вдалося завантажити проект', err);
          setStorageError(
            err instanceof StorageError
              ? err.message
              : 'Не вдалося прочитати збережений проект. Показано початкові дані.'
          );
        }
      } finally {
        if (!cancelled) {
          setIsHydrating(false);
          // Даємо React застосувати стан перед тим, як дозволити автозбереження.
          requestAnimationFrame(() => {
            hydratedRef.current = true;
          });
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  // A freshly imported book can exist on the server before the phone has a local copy.
  useEffect(() => {
    if (!awaitingRoutedBook || !routedBookId || isHydrating) return;
    if (book.id === routedBookId && (!grabfusionCharacterId || book.characters?.some((entry) => entry.id === grabfusionCharacterId))) {
      setAwaitingRoutedBook(false);
      return;
    }
    if (auth.loading || !auth.user || auth.user.isGuest) return;
    const controller = new AbortController();
    (async () => {
      try {
        const { book: routed, revision } = await fetchServerBook(routedBookId, controller.signal);
        if (controller.signal.aborted) return;
        let selected = routed;
        if (grabfusionCharacterId) {
          const imported = routed.characters?.find((entry) => entry.id === grabfusionCharacterId);
          if (!imported) throw new Error('Imported character is absent from this book.');
          const local = await loadBook(routed.id);
          if (controller.signal.aborted) return;
          if (local) {
            // The destination browser may hold edits absent from the server snapshot.
            selected = { ...local, characters: [...(local.characters ?? []).filter((entry) => entry.id !== imported.id), imported] };
            await cacheBookLocally(selected);
          } else await cacheBookFromServer(routed, revision);
        } else await cacheBookFromServer(routed, revision);
        if (controller.signal.aborted) return;
        setBook(selected);
        setActiveChapterId(selected.chapters[0]?.id || '');
        setActiveSectionId(selected.chapters[0]?.sections[0]?.id || '');
        setCurrentTab(phoneInboxRef.current ? 'media' : 'editor');
      } catch {
        if (controller.signal.aborted) return;
        setCurrentTab('dashboard');
        if (isPassportEntry) {
          setStorageError(lang === 'en'
            ? 'Could not open the passport book. Sign in with the account that owns the project.'
            : 'Не вдалося відкрити книгу паспорта. Увійдіть під обліковим записом власника проєкту.');
        } else {
          setStorageError(lang === 'en'
            ? 'Could not open the linked book. Check that you are signed in with the account you use in GrabFusion.'
            : 'Не вдалося відкрити книгу. Перевірте, чи ви увійшли під тим самим обліковим записом, що й у GrabFusion.');
        }
      } finally {
        if (!controller.signal.aborted) setAwaitingRoutedBook(false);
      }
    })();
    return () => controller.abort();
  }, [awaitingRoutedBook, routedBookId, isHydrating, auth.loading, auth.user?.id, auth.user?.isGuest, book.id, lang, grabfusionCharacterId, isPassportEntry]);

  // Адреса ↔ вкладка (Т0.8, К3). Кожна вкладка — /projects/<книга>/<сторінка>:
  // перший раз адреса лише уточнюється (replaceState), далі кожен перехід —
  // запис в історії, тож «назад» у браузері повертає попередню вкладку.
  useEffect(() => {
    if (isHydrating || awaitingRoutedBook) return;
    if (creativeBibleRef.current || creativeAccessIdRef.current || creativeWorkspaceIdRef.current) return;
    const path = buildAppPath(
      { projectId: book.id, tab: currentTab, characterId: currentTab === 'core-character' ? coreCharacterId : undefined, graphTab },
      API_BASE
    );
    if (!path) return;
    const currentUrl = new URL(window.location.href);
    if (openImportedBook) {
      currentUrl.searchParams.delete('from');
      currentUrl.searchParams.delete('grabfusionCharacter');
    }
    if (phoneInboxRef.current) {
      currentUrl.searchParams.delete('tab');
      currentUrl.searchParams.delete('bookId');
    }
    const search = openImportedBook || phoneInboxRef.current ? currentUrl.search : window.location.search;
    const url = `${path}${search}${window.location.hash}`;
    if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) {
      if (routeSyncedRef.current) window.history.pushState({ tab: currentTab }, '', url);
      else window.history.replaceState({ tab: currentTab }, '', url);
    }
    routeSyncedRef.current = true;
  }, [isHydrating, awaitingRoutedBook, book.id, currentTab, coreCharacterId, graphTab, openImportedBook]);

  const bookIdRef = useRef(book.id);
  bookIdRef.current = book.id;
  useEffect(() => {
    const onPop = () => {
      const route = parseAppPath(window.location.pathname, API_BASE);
      if (!route) return;
      // Graph Studio — без книги: лише вкладка.
      if (route.tab === 'graph-studio') {
        setMarketOpen(false);
        setGraphTab(route.graphTab ?? 'workflows');
        setCurrentTab('graph-studio');
        return;
      }
      // Інша книга в історії — робимо її активною й перезавантажуємо: гідратація відкриє саме її.
      if (route.projectId !== bookIdRef.current) {
        saveMeta(META_ACTIVE_BOOK, route.projectId)
          .catch(() => undefined)
          .finally(() => window.location.reload());
        return;
      }
      setMarketOpen(false);
      setCoreCharacterId(route.characterId);
      setCurrentTab(route.tab);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Журнал змін: обрізаємо до MAX_LOG_ENTRIES, щоб він не ріс безмежно.
  useEffect(() => {
    if (!hydratedRef.current) return;
    const trimmed = logEntries.slice(0, MAX_LOG_ENTRIES);
    saveMeta(META_CHANGELOG, trimmed).catch((e) =>
      console.warn('[storage] Не вдалося зберегти журнал змін', e)
    );
  }, [logEntries]);

  // Compute total words
  const totalWords = useMemo(() => {
    return book.chapters.reduce(
      (acc, c) => acc + c.sections.reduce((sAcc, s) => sAcc + (s.wordCount || calculateWordCount(s.content)), 0),
      0
    );
  }, [book]);

  // Compute total pages based on physical layout format
  const totalPages = useMemo(() => {
    return estimatePageCount(
      totalWords,
      book.layoutConfig.formatPreset,
      book.layoutConfig.typography.fontSizePt,
      book.layoutConfig.typography.lineHeight
    );
  }, [totalWords, book.layoutConfig]);

  /**
   * Єдина точка запису книги у сховище.
   * Помилки не проковтуються: при переповненні сховища стан переходить
   * у 'error', а hasUnsavedChanges НЕ скидається — інакше інтерфейс
   * рапортував би про збереження, якого не було.
   */
  // Приватна книга (журнал #549): поки вона відкрита, запити зі вмістом до Studio блокує охоронець (utils/privateStore.ts).
  // Розділи, що вмісту відкритої книги не показують і не надсилають (дашборд, курси, інструкції…), охоронця не вмикають: інакше
  // «поточна» приватна книга забороняла б створювати хмарні курси чи інструкції в сусідніх розділах.
  useEffect(() => {
    const guarded = Boolean(book.privateStore) && !TABS_WITHOUT_OPEN_BOOK.has(currentTab);
    setActivePrivateMaterial('book', guarded ? book.id : null);
    return () => setActivePrivateMaterial('book', null);
  }, [book.id, book.privateStore?.storeId, currentTab]);

  /**
   * Перенесення відкритої книги хмара ↔ локальний сервер (журнал #598). Порядок важливий:
   *  - на сервер: спершу запис на локальний сервер, потім книга стає приватною (охоронець блокує подальші записи в хмару),
   *    і лише потім видаляється хмарна копія (DELETE вмісту не несе, охоронець його пропускає);
   *  - у хмару: охоронця знімаємо, книгу записуємо в хмару й переконуємося, що запис відбувся, і лише потім прибираємо копію
   *    на локальному сервері. Якщо будь-який крок упав — матеріал лишається там, де був, і жодна копія не губиться.
   */
  const moveBookToPrivate = async (store: PrivateStoreInfo) => {
    const at = new Date().toISOString();
    const priv: Book = { ...book, privateStore: { storeId: store.id }, updatedAt: at };
    await putPrivateDoc(store.id, {
      id: priv.id,
      kind: 'book',
      meta: { title: priv.title || 'Без назви', status: priv.status, chapters: priv.chapters?.length ?? 0, updatedAt: at },
      payload: priv as unknown as Record<string, unknown>,
    });
    await cacheBookLocally(priv);
    setActivePrivateMaterial('book', priv.id);
    setBook(priv);
    const res = await fetch(`/api/books/${encodeURIComponent(priv.id)}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
    forgetServerRevision(priv.id);
    if (!res || (!res.ok && res.status !== 404)) {
      throw new Error('Книгу перенесено на локальний сервер, але хмарну копію видалити не вдалося. Видаліть її на головній сторінці («Видалити з хмари»).');
    }
    // Смуга над редактором з’являється вже після запису: повідомляємо їй, що запис на сервер відбувся.
    window.setTimeout(() => emitPrivateSync({ storeId: store.id, id: priv.id, status: 'synced' }), 80);
    setSaveToast(`Книга тепер лише на сервері «${store.name}».`);
    setTimeout(() => setSaveToast(null), 4000);
  };
  const moveBookToCloud = async () => {
    const storeId = book.privateStore?.storeId;
    if (!storeId) return;
    const { privateStore: _drop, ...rest } = book;
    const cloud: Book = { ...rest, updatedAt: new Date().toISOString() };
    setActivePrivateMaterial('book', null);
    forgetServerRevision(cloud.id);
    const revision = await syncBookToServerNow(cloud);
    if (revision === null) {
      setActivePrivateMaterial('book', book.id);
      throw new Error('Хмара не прийняла книгу (немає звʼязку чи бракує місця). Книга лишилась на локальному сервері.');
    }
    await cacheBookLocally(cloud);
    setBook(cloud);
    try {
      await deletePrivateDoc(storeId, cloud.id);
    } catch {
      throw new Error('Книгу перенесено в хмару, але копію на локальному сервері видалити не вдалося — сервер недоступний. Видаліть її пізніше в «Приватні матеріали».');
    }
    setSaveToast('Книга тепер у хмарі Studio.');
    setTimeout(() => setSaveToast(null), 4000);
  };

  const persistBook = useCallback(async (bookToSave: Book): Promise<boolean> => {
    setSaveState('saving');
    try {
      await saveBook(bookToSave);
      setHasUnsavedChanges(false);
      setLastSavedAt(new Date().toISOString());
      setStorageError(null);
      setSaveState('saved');
      return true;
    } catch (err) {
      const message =
        err instanceof StorageError
          ? err.message
          : 'Не вдалося зберегти зміни у сховище браузера.';
      console.error('[storage] Помилка збереження', err);
      setStorageError(message);
      setSaveState('error');
      return false;
    }
  }, []);

  // Автозбереження через AUTOSAVE_DEBOUNCE_MS після останньої зміни.
  useEffect(() => {
    if (!hydratedRef.current || !hasUnsavedChanges) return;

    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    autosaveTimerRef.current = setTimeout(() => {
      persistBook(book);
    }, AUTOSAVE_DEBOUNCE_MS);

    return () => {
      if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    };
  }, [book, hasUnsavedChanges, persistBook]);

  /**
   * Стартова книга того, хто вже увійшов як зареєстрований автор.
   *
   * Демо-книга (`initialBookData`) — зразок контенту: у Студії вона лишається
   * тільки гостю. Щойно людина зареєстрована, а своєї книги на цьому пристрої
   * немає, Студія відкриває порожню. Без цього демо-книга ставала книгою
   * акаунта: у медіатеці нового автора лежали портрети демо-персонажів
   * (стокові фото сторонніх людей), а сама демо-книга їхала на сервер під
   * його обліковим записом — звернення власника 06.10.2026.
   *
   * Гостя, який уже щось написав у зразку, не чіпаємо: у нього зʼявився
   * власний текст, і порожня книга замість нього була б втратою роботи.
   * Ознака — незбережені зміни або вже збережена копія демо-книги.
   */
  const starterBookIdentityRef = useRef<string | null>(null);
  useEffect(() => {
    if (isHydrating || auth.loading || awaitingRoutedBook) return;
    const user = auth.user;
    if (!user || user.isGuest) return;

    const identity = String(user.id ?? user.email ?? 'user');
    if (starterBookIdentityRef.current === identity) return;
    starterBookIdentityRef.current = identity;

    // Відкрита книга — не демо-книга: своя книга вже є, стартову не чіпаємо.
    if (book.id !== initialBookData.id) return;
    if (hasUnsavedChanges) return;

    let cancelled = false;
    void (async () => {
      const touched = await loadBook(initialBookData.id).catch(() => undefined);
      if (cancelled || touched) return;

      const starter = buildStarterBook({
        bookId: `BK-${Date.now().toString(36).toUpperCase()}`,
        title: 'Нова книга',
        author: user.name?.trim() || 'Олександр Радченко',
        role: currentRole,
      });
      setBook(starter);
      setActiveChapterId(starter.chapters[0]?.id || '');
      setActiveSectionId(starter.chapters[0]?.sections[0]?.id || '');
      setHasUnsavedChanges(false);
      void persistBook(starter);
    })();

    return () => {
      cancelled = true;
    };
  }, [isHydrating, auth.loading, auth.user, book.id, hasUnsavedChanges, currentRole, persistBook, awaitingRoutedBook]);

  // --- Авторство книги: службове «Невідомий автор» не має лишатись у тексті ---
  //
  // Майстер перенесення .docx писав цей рядок у поле автора, коли в файлі
  // автора не було. Далі він потрапляв УСЮДИ одразу: у шапку студії, у
  // колонтитули PDF, на обкладинку, у картку товару в вітрині — тобто в усі
  // місця, де автор мусить бути справжнім.
  //
  // Тому таке значення замінюється, і рівно один раз на кожну його появу:
  // спершу беремо те, що вже стоїть на обкладинці книги (його автор вписував
  // сам), інакше — імʼя залогіненого користувача. Правка зберігається одразу,
  // бо інакше наступне завантаження повернуло б службовий рядок, а публікація
  // у вітрину пішла б із ним.
  //
  // Після заміни умова хибна, тож ефект на кожній наступній правці книги
  // виходить одразу — циклу немає.
  useEffect(() => {
    if (isHydrating || auth.loading || awaitingRoutedBook) return;
    const user = auth.user;
    if (!user || user.isGuest) return;

    const fixed = resolveBookAuthor(book, user.name);
    if (!fixed) return;

    const repaired: Book = { ...book, ...fixed };
    setBook(repaired);
    void persistBook(repaired);
  }, [book, isHydrating, auth.loading, auth.user, persistBook, awaitingRoutedBook]);

  // --- Одноразова міграція режиму обтікання зображень ---
  //
  // Книги, написані до появи режимів обтікання, зберігали маркер `[IMG: …]`
  // без `wrap=`, і такі фото відкривались блоком на всю ширину. За рішенням
  // автора вони мають стати обтічними ЗЛІВА, і режим фіксується в тексті
  // явно, а не лишається неявним дефолтом.
  //
  // Прохід переписує рукопис, тому перед ним кладемо ЗНІМОК ВЕРСІЇ — єдина
  // точка, у яку можна відкотитись, якщо нова верстка автора не влаштує.
  // У журнал змін іде ОДИН запис на всю міграцію, а не по одному на кожну
  // картинку, щоб не поховати під собою справжні авторські правки.
  const wrapMigrationDoneRef = useRef<string | null>(null);
  useEffect(() => {
    if (isHydrating || !hydratedRef.current) return;
    const bookId = book?.id;
    if (!bookId || wrapMigrationDoneRef.current === bookId) return;

    // Позначаємо ДО перевірки результату: інакше книга без старих маркерів
    // проганяла б міграцію на кожну свою зміну.
    wrapMigrationDoneRef.current = bookId;

    const { book: migrated, changed } = migrateImageWrapDefaults(book);
    if (!changed) return;

    // «1 зображення», «2 зображення», «5 зображень» — запис у журналі читає людина.
    const plural = (n: number) => {
      const mod10 = n % 10;
      const mod100 = n % 100;
      if (mod10 === 1 && mod100 !== 11) return 'зображення';
      if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'зображення';
      return 'зображень';
    };
    const countLabel = `${changed} ${plural(changed)}`;

    const roleInfo = getRoleInfo(currentRole);
    const authorName = book.author ? `${book.author} (${roleInfo.nameUk})` : roleInfo.nameUk;
    const snapshot: BookVersionSnapshot = {
      id: `snap-${Date.now()}-wrap`,
      bookId,
      versionNumber: book.version || '1.0.0',
      revisionNumber: book.revisionNumber || 1,
      timestamp: new Date().toISOString(),
      author: authorName,
      authorName,
      authorRole: currentRole,
      label: 'До переходу на обтікання зображень',
      note: `Автоматичний знімок перед тим, як ${countLabel} отримали режим обтікання «зліва».`,
      comment: '',
      tags: ['auto', 'migration'],
      wordCount: totalWords,
      chapterCount: book.chapters.length,
      pageCount: totalPages,
    };

    const withHistory: Book = {
      ...migrated,
      versionHistory: [...(book.versionHistory || []), snapshot],
    };

    saveSnapshotData(snapshot.id, bookId, {
      title: book.title,
      chapters: book.chapters,
      characters: book.characters,
      layoutConfig: book.layoutConfig,
    })
      .catch((err) => {
        // Знімок — страховка, а не умова. Якщо сховище його не взяло,
        // чесніше записати це в консоль і не робити міграцію взагалі,
        // ніж переписати рукопис без можливості відкоту.
        console.error('[wrap-migration] знімок версії не збережено, міграцію пропущено', err);
        throw err;
      })
      .then(() => {
        handleUpdateBook(
          withHistory,
          'Обтікання зображень',
          `${countLabel} зі старих розділів отримали режим обтікання «зліва». Знімок «${snapshot.label}» збережено для відкоту.`
        );
      })
      .catch(() => {
        /* повідомлення вже в консолі — книгу лишаємо недоторканою */
      });
  }, [book, isHydrating, currentRole, totalWords, totalPages]);

  // Нативне попередження браузера при спробі закрити вкладку з незбереженими змінами.
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

  // Central book update handler that tracks unsaved changes, records audit entries, and broadcasts over WebSockets
  /**
   * Переносить готовий план експрес-майстра (§3.4.5) у поточну книгу.
   *
   * Свідомо НЕ створює нову книгу, а наповнює наявну: у Nova книга — це
   * контейнер із версією, логом і налаштуваннями верстки, і плодити другий
   * означало б розірвати історію змін навпіл.
   *
   * Наявні глави й герої заміщуються, а не доповнюються: майстер дає цілісну
   * структуру, і змішування її з попереднім чернетковим вмістом дало б
   * книгу, де половина глав з одного задуму, а половина з іншого.
   */
  const applyExpressPlan = async (plan: ExpressWizardPayload) => {
    let target = book;
    if (plan.entryMode === 'series') {
      if (!(await persistBook(book))) throw new Error('Не вдалося зберегти вихідну книгу. Продовження поки не створено.');
      const id = 'BK-' + crypto.randomUUID();
      const title = 'Продовження: ' + book.title;
      target = withoutDemoContent({ ...initialBookData, id, title, author: auth.user?.name || book.author,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), versionHistory: [],
        visualBible: { ...initialBookData.visualBible, id: 'vb-' + id, bookId: id },
      }, { title, author: auth.user?.name || book.author });
      target.characters = book.characters;
    }
    const updated = expressPlanToBook(target, plan);
    if (plan.entryMode === 'series') {
      if (!(await persistBook(updated))) throw new Error('Не вдалося зберегти продовження; вихідна книга збережена.');
      setBook(updated);
      setActiveChapterId(updated.chapters[0]?.id || '');
      setActiveSectionId(updated.chapters[0]?.sections[0]?.id || '');
    } else {
      handleUpdateBook(updated, 'Експрес-майстер', 'План і канон перенесено в книгу.');
    }
  };

  const handleUpdateBook = (incomingBook: Book, logAction?: string, logDetails?: string) => {
    const previousBook = book;
    // Позначка версії ставиться ТУТ, у єдиній точці входу будь-якої правки.
    // Доти `updatedAt` оновлювався лише у двох місцях із десятків, тож поле
    // фактично зберігало дату створення книги — і перевірка «чия копія
    // новіша» під час синхронізації між пристроями порівнювала дві однакові
    // застарілі дати, тобто не працювала взагалі.
    const updatedBook = stampBookRevision(incomingBook);
    setBook(updatedBook);
    setHasUnsavedChanges(true);
    let logEntry: AuditLogEntry | undefined;
    if (logAction) {
      logEntry = addLogEntry(
        logAction,
        logDetails || `Оновлено дані книги «${updatedBook.title}»`,
        'text'
      );
    }

    // Якщо змінився лише текст однієї секції (звичайний набір у редакторі) —
    // шлемо компактний патч. Структурні зміни, як і раніше, йдуть книгою повністю.
    const patch = logEntry ? null : diffSectionChange(previousBook, updatedBook);
    if (patch) {
      broadcastSectionPatch(patch, updatedBook.id);
    } else {
      broadcastBookUpdate(updatedBook, logEntry);
    }
  };

  // Commit version snapshot handler
  const handleCommitVersion = (
    versionNumber: string,
    label: string,
    note?: string,
    tags?: string[]
  ) => {
    const authorRole = currentRole;
    const roleInfo = getRoleInfo(authorRole);
    const authorName = book.author ? `${book.author} (${roleInfo.nameUk})` : roleInfo.nameUk;
    const nextRevision = (book.revisionNumber || 1) + 1;
    
    const newSnapshot: BookVersionSnapshot = {
      id: `snap-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      bookId: book.id || 'BK-2084-CYBER',
      versionNumber,
      revisionNumber: nextRevision,
      timestamp: new Date().toISOString(),
      author: authorName,
      authorName,
      authorRole,
      label,
      note: note || '',
      comment: note || '',
      tags: tags || [],
      wordCount: totalWords,
      chapterCount: book.chapters.length,
      pageCount: totalPages,
    };

    // Важкий зліпок кладемо в окреме сховище, а не всередину книги:
    // саме він раніше роздував запис і вичерпував квоту на 4-му коміті.
    const snapshotPayload = {
      title: book.title,
      chapters: book.chapters,
      characters: book.characters,
      layoutConfig: book.layoutConfig,
    };

    const updatedHistory = [...(book.versionHistory || []), newSnapshot];

    const updatedBook: Book = {
      ...book,
      version: versionNumber,
      revisionNumber: nextRevision,
      versionHistory: updatedHistory,
    };

    setBook(updatedBook);

    saveSnapshotData(newSnapshot.id, book.id || 'default', snapshotPayload)
      .then(() => persistBook(updatedBook))
      .catch((err) => {
        console.error('[storage] Не вдалося зберегти зліпок версії', err);
        setStorageError(
          err instanceof StorageError
            ? err.message
            : 'Версію зафіксовано, але зліпок не вдалося зберегти.'
        );
        setSaveState('error');
      });

    // Audit log entry
    const logEntry = addLogEntry(
      `Фіксація версії [${versionNumber}]`,
      `Успішно зафіксовано віху: «${label}» (Ревізія #${nextRevision}, Слів: ${totalWords}). Роль: ${roleInfo.nameUk}.${note ? ` Коментар: ${note}` : ''}`,
      'version',
      book.id,
      versionNumber,
      authorRole
    );

    // Broadcast version snapshot to real-time room
    broadcastSnapshot(newSnapshot, updatedBook);

    setSaveToast(`Версію ${versionNumber} успішно зафіксовано в системі!`);
    setTimeout(() => setSaveToast(null), 3500);
  };

  // Restore previous snapshot handler
  const handleRestoreSnapshot = async (snapshot: BookVersionSnapshot) => {
    // Зліпок лежить в окремому сховищі; для старих записів лишається
    // підтримка вбудованого snapshotData.
    const payload = snapshot.snapshotData || (await loadSnapshotData(snapshot.id, book.id));

    if (!payload) {
      setStorageError(
        `Не знайдено дані зліпка ${snapshot.versionNumber}. Можливо, його було створено на іншому пристрої.`
      );
      return;
    }

    const updatedBook: Book = {
      ...book,
      title: payload.title || book.title,
      chapters: payload.chapters || book.chapters,
      characters: payload.characters || book.characters,
      layoutConfig: payload.layoutConfig || book.layoutConfig,
      version: snapshot.versionNumber,
    };
    setBook(updatedBook);
    await persistBook(updatedBook);

    const logEntry = addLogEntry(
      `Відновлення версії [${snapshot.versionNumber}]`,
      `Проект повернено до стану версії ${snapshot.versionNumber} («${snapshot.label}» від ${new Date(snapshot.timestamp).toLocaleString('uk-UA')}).`,
      'version',
      book.id,
      snapshot.versionNumber,
      currentRole
    );

    broadcastBookUpdate(updatedBook, logEntry);

    setSaveToast(`Проект успішно відновлено до версії ${snapshot.versionNumber}!`);
    setTimeout(() => setSaveToast(null), 3500);
  };

  // Create brand new book project
  const handleCreateNewBook = (
    title: string,
    author: string,
    genre: string,
    bookId: string,
    initialVersion: string,
    creatorRole: UserRole,
    initialNote?: string
  ) => {
    const roleInfo = getRoleInfo(creatorRole);
    const initialSnapshot: BookVersionSnapshot = {
      id: `snap-init-${Date.now()}`,
      bookId,
      versionNumber: initialVersion,
      revisionNumber: 1,
      timestamp: new Date().toISOString(),
      author,
      authorName: author,
      authorRole: creatorRole,
      label: 'Ініціалізація та старт проекту',
      comment: initialNote || 'Початкова фіксація новоствореного твору.',
      note: initialNote || 'Початкова фіксація новоствореного твору.',
      tags: ['Створення', 'Ініціалізація'],
      wordCount: 10,
      chapterCount: 1,
      pageCount: 1,
    };

    const newBook: Book = withoutDemoContent(
      {
        ...initialBookData,
        id: bookId,
        title,
        author,
        genre,
        version: initialVersion,
        revisionNumber: 1,
        createdAt: new Date().toISOString(),
        versionHistory: [initialSnapshot],
        chapters: [
          {
            id: `chap-${Date.now()}-1`,
            bookId,
            title: 'Глава 1: Новий початок',
            order: 1,
            sections: [
              {
                id: `sec-${Date.now()}-1`,
                chapterId: `chap-${Date.now()}-1`,
                title: 'Пролог',
                order: 1,
                content: 'Почніть писати перший розділ вашої нової книги тут...',
                wordCount: 10,
                lastModified: new Date().toISOString(),
              }
            ]
          }
        ]
      },
      { title, author }
    );
    const pendingPrivateStore = takePendingPrivateStore();
    if (pendingPrivateStore) newBook.privateStore = { storeId: pendingPrivateStore };

    setBook(newBook);
    setActiveChapterId(newBook.chapters[0]?.id || '');
    setActiveSectionId(newBook.chapters[0]?.sections[0]?.id || '');
    persistBook(newBook);
    // Т6.3: «Створити проєкт» — точка запуску опитувальника ролі (§3).
    launchOnboarding({ source: 'create_project', projectId: bookId, projectType: 'book', projectTitle: title });

    // Write primary creation audit log
    addLogEntry(
      'Створення нової книги',
      `Створено новий проект видання: «${title}» [ID: ${bookId}, Початкова версія: ${initialVersion}]. Автор: ${author}, Роль: ${roleInfo.nameUk}.${initialNote ? ` Нотатка: ${initialNote}` : ''}`,
      'system',
      bookId,
      initialVersion,
      creatorRole
    );

    setSaveToast(`Новий проект «${title}» [ID: ${bookId}] успішно створено!`);
    setTimeout(() => setSaveToast(null), 4000);
    setCurrentTab('start');
  };

  // Відкрити книгу з раніше збереженого ZIP («Резервна копія книги») —
  // доступно ролям з дозволом canImportBook (admin/writer/translator/
  // designer/publisher; читач і гість — ні, кнопка й модалка для них не
  // рендеряться, а ImportBookModal додатково перевіряє дозвіл сама).
  const handleImportBook = async (source: Book, manifest: BookBackupManifest | null, target?: 'pdf-editor'|'score') => {
    if (!hasPermission(currentRole, 'canImportBook') || source.accessRestricted) return false;
    if (hasUnsavedChanges && !(await persistBook(book))) return false;
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);
    const importedBook = stampBookRevision(source);
    // Store restored versions separately, using fresh keys so a ZIP cannot replace another project's snapshots.
    if (source.versionHistory?.length) {
      importedBook.versionHistory = await Promise.all(source.versionHistory.map(async version => {
        const { snapshotData, ...metadata } = version;
        if (!snapshotData) return metadata;
        const id = crypto.randomUUID();
        await saveSnapshotData(id, source.id, snapshotData);
        return { ...metadata, id, bookId: source.id };
      }));
    }
    if (!(await persistBook(importedBook))) return false;
    setBook(importedBook);
    const firstChapter = importedBook.chapters[0];
    setActiveChapterId(firstChapter?.id || '');
    setActiveSectionId(firstChapter?.sections[0]?.id || '');
    // Т6.3: «Імпортувати проєкт» — точка запуску опитувальника ролі (§3).
    if (!importedBook.engineeringDocument && !target) launchOnboarding({ source: 'import_project', projectId: importedBook.id, projectType: 'book', projectTitle: importedBook.title });

    addLogEntry(
      target==='score'?'Імпорт нот':'Імпорт книги з ZIP',
      target==='score'?`Створено нотну книгу «${importedBook.title}»`:`Книгу «${importedBook.title}» [ID: ${importedBook.id}] відкрито з резервної копії ZIP` +
        (manifest?.exportedAt ? ` (експортовано ${new Date(manifest.exportedAt).toLocaleString('uk-UA')})` : '') +
        `. Глав: ${importedBook.chapters.length}.`,
      'system',
      importedBook.id,
      importedBook.version
    );

    setSaveToast(target==='score'?'Нотну книгу створено.':importedBook.engineeringDocument ? `Документ «${importedBook.title}» відкрито для редагування.` : `Книгу «${importedBook.title}» успішно відкрито з ZIP!`);
    setTimeout(() => setSaveToast(null), 4000);
    const role = auth.user?.role ?? currentRole;
    if (target === 'pdf-editor' && importedBook.engineeringDocument) {
      setCurrentTab(canAccessTab(role, 'pdf-editor') ? 'pdf-editor' : getDefaultTabForRole(role));
    } else {
      setCurrentTab(importedBook.chapters.length > 0 ? 'editor' : 'start');
    }
    return true;
  };

  /**
   * Нова книга «з нульової планки» — порожній аркуш без героїв і сюжету.
   * На відміну від handleCreateNewBook (візард), тут НЕ наслідуються
   * персонажі, сценарій, синопсис та історія демо-книги: лише одна порожня
   * глава з одним порожнім розділом, і одразу відкривається «Книга & Текст».
   *
   * Рівень письменника (майстерність, XP у тренажерах і тестах) НЕ чіпаємо —
   * це навмисно: створення книги не має обнуляти прогрес письменника.
   */
  const handleCreateBlankBook = () => {
    const now = Date.now();
    const bookId = `BK-${now.toString(36).toUpperCase()}`;
    const title = 'Нова книга';
    // Раніше тут стояло жорстко вписане "Олександр Радченко" — ім'я
    // демо-автора з initialBook.ts — БЕЗ жодного звернення до auth.user:
    // книга «з нульової планки» ставала авторства демо-персонажа для
    // БУДЬ-ЯКОГО реального автора, хоч би хто був залогінений. Візард
    // (handleCreateNewBook, CreateBookModal.tsx) уже отримує ім'я з
    // auth.user?.name — тут те саме джерело правди й той самий, уже
    // усталений у проєкті, резервний варіант на випадок порожнього імені.
    const author = auth.user?.name?.trim() || 'Олександр Радченко';
    // Сам каркас порожньої книги — спільний (`utils/starterBook.ts`), щоб
    // «Нова книга» і стартова книга зареєстрованого автора були однією й тією
    // самою книгою: без демо-персонажів, демо-фото в медіатеці та підписів
    // обкладинки з демо-книги.
    const builtBook = buildStarterBook({ bookId, title, author, role: currentRole, now });
    // Галочка «Приватне збереження на локальному сервері» з вікна вибору способу створення (журнал #549).
    const privateStoreId = takePendingPrivateStore();
    const newBook: Book = privateStoreId ? { ...builtBook, privateStore: { storeId: privateStoreId } } : builtBook;

    setBook(newBook);
    setActiveChapterId(newBook.chapters[0]?.id || '');
    setActiveSectionId(newBook.chapters[0]?.sections[0]?.id || '');
    setHasUnsavedChanges(false);
    void persistBook(newBook);

    addLogEntry(
      'Створення нової книги (з нульової планки)',
      `Створено порожню книгу «${title}» [ID: ${bookId}]. Герої та сценарій обнулені.`,
      'system',
      bookId,
      'v1.0.0',
      currentRole
    );

    setSaveToast(`Порожню книгу [ID: ${bookId}] створено — відкрито в «Книга & Текст».`);
    setTimeout(() => setSaveToast(null), 4000);
    setCurrentTab('editor');
  };

  /**
   * Завершення напряму «Інструкція» експрес-майстра (InstructionBuilderView,
   * журнал #199): результат — ЗАВЖДИ нова книга (пряма відповідь власника
   * на уточнення при постановці задачі, ніколи не дописується в уже
   * відкриту), з однією главою і стільки Section, скільки змістовних
   * розділів у документі. Той самий каркас створення, що й
   * handleCreateBlankBook вище — те саме джерело автора (auth.user?.name)
   * і той самий перехід у «Книга & Текст». Текст поглиблень кроків від ШІ
   * (якщо вони були отримані — payload будує їх компонент) уже прийшов
   * обгорнутим у [AI-DRAFT], тому тут з ним нічого додатково робити не
   * треба — TipTap-редактор сам покаже їх як AI-чернетку.
   */
  /**
   * Дашборд «Мої роботи» → відкрити експрес-чернетку інструкції. Майстер бере чернетку зі сховища браузера
   * (див. TECHNICAL_DRAFT_STORAGE_KEY), так само, як при вході за посиланням `/express/<id>`.
   */
  const handleOpenExpressInstruction = (draftId: string) => {
    try {
      window.localStorage.setItem(TECHNICAL_DRAFT_STORAGE_KEY, draftId);
    } catch {
      /* без сховища майстер відкриється порожнім — як і при вході за посиланням */
    }
    setEntryIdea(null);
    setEntryTrack('technical_instruction');
    handleSelectTab('express');
  };

  /** Дашборд → інструкція, що лежить у цьому браузері: напрям «Інструкція» (конструктор) бере її з localStorage. */
  const handleOpenLocalInstruction = () => {
    setEntryIdea(null);
    setEntryTrack('instruction');
    handleSelectTab('express');
  };

  const handleOpenCourseFromDashboard = (courseId: string) => {
    setInitialCourseId(courseId);
    handleSelectTab('course-studio');
  };

  /** Дашборд → приватна інструкція з локального сервера: конструктор забирає адресу при монтуванні й відкриває її. */
  const handleOpenPrivateInstructionFromDashboard = (storeId: string, docId: string) => {
    setPendingPrivateOpen({ kind: 'instruction', storeId, id: docId });
    setEntryIdea(null);
    setEntryTrack('instruction');
    handleSelectTab('express');
  };

  const handleOpenPrivateCourseFromDashboard = (storeId: string, courseId: string) => {
    setInitialCourseId(null);
    setInitialPrivateCourse({ storeId, id: courseId });
    handleSelectTab('course-studio');
  };

  const handleInstructionBookCreated = (payload: InstructionBookCreationPayload) => {
    // Складання книги — спільна утиліта (instructionBook.ts): те саме потрібне PDF-верстці з конструктора.
    const author = auth.user?.name?.trim() || 'Олександр Радченко';
    const { book: newBook, chapterId, sections } = buildBookFromInstructionPayload(payload, {
      now: Date.now(),
      author,
      authorRole: currentRole,
      designThemeId: payload.designThemeId,
    });
    const bookId = newBook.id;
    const title = newBook.title;

    setBook(newBook);
    setActiveChapterId(chapterId);
    setActiveSectionId(sections[0]?.id || '');
    setHasUnsavedChanges(false);
    void persistBook(newBook);

    addLogEntry(
      'Створення нової книги (майстер «Інструкція»)',
      `Створено книгу «${title}» [ID: ${bookId}] з документа інструкції, з поглибленнями кроків від ШІ.`,
      'system',
      bookId,
      'v1.0.0',
      currentRole
    );

    setSaveToast(`Книгу «${title}» [ID: ${bookId}] створено — відкрито в «Книга & Текст».`);
    setTimeout(() => setSaveToast(null), 4000);
    setCurrentTab('editor');
  };

  /**
   * Видалення книги зі сховища. Якщо видалено активну книгу — перемикаємось
   * на першу з решти; якщо книг не лишилось — створюємо порожню.
   */
  /**
   * Видалення книги звідусіль, де вона лежить (журнал #552): локальний сервер (усередині `deleteBook`),
   * цей браузер і хмара Studio. Приватну книгу в хмару не шлемо взагалі — її там за задумом немає.
   * Хмару прибираємо ПІСЛЯ локального: якщо сервер відмовить, книга лишиться видимою хоч десь, а не зникне мовчки.
   */
  const handleDeleteBook = async (id: string, options: { cloud?: boolean } = {}) => {
    try {
      await deleteBook(id);
    } catch (err) {
      console.error('[storage] Помилка видалення книги', err);
      setSaveToast('Не вдалося видалити книгу. Спробуйте ще раз.');
      setTimeout(() => setSaveToast(null), 3500);
      return;
    }
    if (options.cloud) {
      try {
        const res = await fetch(`/api/books/${encodeURIComponent(id)}`, { method: 'DELETE', credentials: 'same-origin' });
        if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
      } catch (err) {
        console.error('[books] Помилка видалення книги з хмари', err);
        setSaveToast('З цього браузера книгу прибрано, а з хмари — ні. Спробуйте ще раз.');
        setTimeout(() => setSaveToast(null), 5000);
      }
    }

    if (id !== book.id) {
      setSaveToast('Книгу видалено.');
      setTimeout(() => setSaveToast(null), 3500);
      return;
    }

    const remaining = await listBooks().catch(() => [] as BookSummary[]);
    if (remaining.length > 0) {
      const next = await loadBook(remaining[0].id);
      if (next) {
        setBook(next);
        setActiveChapterId(next.chapters[0]?.id || '');
        setActiveSectionId(next.chapters[0]?.sections[0]?.id || '');
        setHasUnsavedChanges(false);
        setSaveToast(`Активну книгу перемкнено на «${next.title}».`);
        setTimeout(() => setSaveToast(null), 3500);
        return;
      }
    }

    handleCreateBlankBook();
  };

  // Зберегти повну резервну копію поточної книги (ZIP) — пара до
  // handleImportBook, та сама роль-перевірка canImportBook.
  const backupAllowed = hasPermission(currentRole, 'canImportBook') && !book.accessRestricted;
  const handleExportBackup = async (id: string = book.id) => {
    if (!backupAllowed || backupBusy) return;
    setBackupBusy(true);
    try {
      const selected = id === book.id ? book : await loadBook(id);
      if (!selected || selected.id !== id || selected.accessRestricted) throw new Error('Книга недоступна');
      const copy = { ...selected };
      if (selected.versionHistory?.length) {
        copy.versionHistory = await Promise.all(selected.versionHistory.map(async version => ({
          ...version, snapshotData: version.snapshotData ?? await loadSnapshotData(version.id, selected.id),
        })));
      }
      await exportBookToBackupZip(copy);
      addLogEntry(
        'Експорт резервної копії',
        `Створено повну резервну копію книги «${copy.title}» [ID: ${copy.id}, ${copy.version}] у форматі ZIP (book.json).`,
        'export'
      );
      setSaveToast('Резервну копію книги збережено (ZIP)!');
      setTimeout(() => setSaveToast(null), 3500);
    } catch (err) {
      console.error('[bookBackup] Не вдалося створити резервну копію', err);
      setSaveToast('Не вдалося створити резервну копію книги.');
      setTimeout(() => setSaveToast(null), 3500);
    } finally {
      setBackupBusy(false);
    }
  };

  const backupActions = backupAllowed ? (
    <div data-book-backup className="flex flex-wrap gap-1.5 items-center text-xs font-semibold">
      <button type="button" disabled={backupBusy} onClick={() => void handleExportBackup()}
        className="min-h-11 px-3 rounded-lg border border-current hover:underline disabled:opacity-50"
        title={lang === 'en' ? 'Save a complete book backup' : 'Зберегти повну резервну копію книги'}>
        {backupBusy ? 'ZIP…' : lang === 'en' ? 'Save ZIP' : 'Зберегти ZIP'}
      </button>
      <button type="button" disabled={backupBusy} onClick={() => setIsImportBookModalOpen(true)}
        className="min-h-11 px-3 rounded-lg border border-current hover:underline disabled:opacity-50"
        title={lang === 'en' ? 'Open a previously saved book' : 'Відкрити раніше збережену книгу з усіма блоками'}>
        {lang === 'en' ? 'Open ZIP' : 'Відкрити з ZIP'}
      </button>
    </div>
  ) : null;

  // Онбординг-візард («Перенесення книги з іншого сервісу») зі стартової
  // сторінки: письменник, який уже писав книгу деінде, приносить сирий
  // текст, зображення для «Альбому письменника» та (опційно) 3D-моделі
  // курсу. На виході — новий проект книги, наповнений цими матеріалами;
  // текст можна далі розкласти на розділи вручну в редакторі.
  const handleImportMaterials = (result: {
    title: string;
    author: string;
    chapters: Book['chapters'];
    illustrations: Book['illustrations'];
    courseMaterials: NonNullable<Book['course']>['materials'];
    hasCourse: boolean;
    docxImagesFailed?: number;
  }) => {
    const bookId = result.chapters[0]?.bookId || `BK-${Date.now().toString(36).toUpperCase()}`;
    const now = new Date().toISOString();

    // Демо-контент зразка прибираємо ПЕРШИМ, а вже потім кладемо матеріали
    // автора: інакше перенесені зображення зникли б разом із демо-портретами
    // (звернення власника 06.10.2026 — у новій книзі не має бути чужого).
    const base = withoutDemoContent(
      {
        ...initialBookData,
        id: bookId,
        title: result.title,
        author: result.author,
      },
      { title: result.title, author: result.author }
    );

    const newBook: Book = {
      ...base,
      version: 'v1.0.0',
      revisionNumber: 1,
      createdAt: now,
      updatedAt: now,
      versionHistory: [],
      chapters: result.chapters.length > 0 ? result.chapters : initialBookData.chapters,
      illustrations: result.illustrations,
      course: result.hasCourse
        ? {
            enabled: true,
            title: `${result.title} — курс`,
            tags: [],
            materials: result.courseMaterials || [],
          }
        : undefined,
    };

    setBook(newBook);
    setActiveChapterId(newBook.chapters[0]?.id || '');
    setActiveSectionId(newBook.chapters[0]?.sections[0]?.id || '');
    persistBook(newBook);

    const failed = result.docxImagesFailed || 0;
    addLogEntry(
      'Перенесення матеріалів з іншого сервісу',
      `Створено новий проект «${result.title}» з майстра перенесення: ` +
        `глав — ${newBook.chapters.length}, зображень в альбомі — ${(result.illustrations || []).length}, ` +
        `3D-моделей курсу — ${result.hasCourse ? (result.courseMaterials || []).length : 0}.` +
        (failed > 0 ? ` Зображень із .docx не вдалося покласти в медіатеку: ${failed} (ліміт сховища).` : ''),
      'system',
      bookId,
      'v1.0.0'
    );

    setSaveToast(
      failed > 0
        ? `Книгу «${result.title}» перенесено, але ${failed} зображень із .docx не вмістилося в ліміт сховища.`
        : `Книгу «${result.title}» успішно перенесено!`
    );
    setTimeout(() => setSaveToast(null), failed > 0 ? 7000 : 4000);
    setCurrentTab('editor');
  };

  // Відкриття вже збереженої книги з дашборда, зокрема з Railway.
  // Спочатку зберігаємо поточні правки, потім перемикаємо книгу.
  // Серверний знімок кешуємо без PUT: відкриття не повинно перезаписувати джерело.
  const handleOpenExistingBook = async (nextBook: Book, serverRevision?: number): Promise<void> => {
    if (hasUnsavedChanges && !(await persistBook(book))) {
      throw new Error('Поточна книга має незбережені зміни. Спочатку збережіть її.');
    }
    if (!nextBook.id || !Array.isArray(nextBook.chapters)) {
      throw new Error('Некоректний вміст збереженої книги.');
    }
    if (serverRevision !== undefined) {
      await cacheBookFromServer(nextBook, serverRevision);
    } else {
      await saveMeta(META_ACTIVE_BOOK, nextBook.id);
    }
    setBook(nextBook);
    setActiveChapterId(nextBook.chapters[0]?.id || '');
    setActiveSectionId(nextBook.chapters[0]?.sections[0]?.id || '');
    setHasUnsavedChanges(false);
    setCurrentTab(nextBook.wardrobeDocument?'pdf-editor':'editor');
  };

  // Manual save trigger
  const handleManualSave = async () => {
    // Скасовуємо заплановане автозбереження — зараз збережемо примусово.
    if (autosaveTimerRef.current) clearTimeout(autosaveTimerRef.current);

    setIsSaving(true);
    const ok = await persistBook(book);
    setIsSaving(false);

    if (ok) {
      addLogEntry(
        'Збереження проекту',
        `Усі поточні зміни книги «${book.title}» [ID: ${book.id || 'BK-2084-CYBER'}, ${book.version || 'v1.0.0'}] успішно збережено в сховище (Слів: ${totalWords}, Глави: ${book.chapters.length}).`,
        'system'
      );
      setSaveToast('Всі зміни книги успішно збережено!');
      setTimeout(() => setSaveToast(null), 2500);
    }
  };

  // Перемикання вкладок. Окремого попередження більше не потрібно:
  // зміни зберігаються автоматично, а стан видно в шапці постійно.
  /**
   * «Аналітика ринку Etsy» — не вкладка, а плаваюче вікно поверх студії
   * (`MarketIntelligenceWindow`). Пункт меню лишається на місці, але замість
   * заміни вмісту студії він відкриває вікно: аналітику дивляться, не
   * полишаючи роботи над книгою, і `currentTab` навмисно не змінюється —
   * саме тому позаду видно (розмито) той екран, з якого автор прийшов.
   */
  const [marketOpen, setMarketOpen] = useState(false);

  const handleSelectTab = (targetTab: NavigationTab) => {
    if (!canOpenTab(targetTab)) return;
    if (targetTab === 'market') {
      setMarketOpen(true);
      return;
    }
    // Перехід на будь-яку іншу вкладку закриває вікно: інакше воно висіло б
    // поверх екрана, до якого не має стосунку. Зокрема так спрацьовує
    // «Переглянути тарифи» зсередини самої аналітики.
    setMarketOpen(false);
    if (targetTab === currentTab) return;
    if (currentTab === 'structure' && labyrinthDirty && !window.confirm('Незбережені зміни карти буде втрачено. Продовжити?')) return;
    setLabyrinthDirty(false);
    setCurrentTab(targetTab);
  };
  selectTabRef.current = handleSelectTab;


  // Jump from Scenario/Dossier directly to section in Editor
  const handleNavigateToSection = (chapterId: string, sectionId: string) => {
    setActiveChapterId(chapterId);
    setActiveSectionId(sectionId);
    handleSelectTab('editor');
  };

  /**
   * «Передати текст у книгу» з AI-чату (QuickAiModal.tsx): дописує текст у
   * кінець ОСТАННЬОЇ секції обраного розділу, одразу відкриває редактор на
   * цій секції (handleNavigateToSection) і виділяє щойно вставлений
   * фрагмент (pendingChatHighlight → EditorView), щоб автор одразу бачив,
   * куди саме потрапив текст, і міг продовжити роботу над ним.
   */
  const handleSendChatTextToChapter = (chapterId: string, text: string, sectionId?: string) => {
    const chapter = book.chapters.find((c) => c.id === chapterId);
    const result = appendTextToChapterEnd(book.chapters, chapterId, aiDraftText(text), sectionId);
    if (!chapter || !result) return;

    const section = chapter.sections.find((sc) => sc.id === result.sectionId);
    handleUpdateBook(
      { ...book, chapters: result.chapters, updatedAt: new Date().toISOString() },
      'Текст з AI-чату додано до книги',
      [chapter.title, section?.title].filter(Boolean).join(' → ')
    );
    handleNavigateToSection(chapter.id, result.sectionId);
    setPendingChatHighlight({ sectionId: result.sectionId, start: result.start, end: result.end, text });
  };

  /**
   * «Передати текст у книгу» з медіатеки (`MediaLibraryView` → вікно опису,
   * задача #224). Книгу вже оновлено там (вставка описана в
   * `describeCharacterTransfer.insertDescriptionIntoBook`), тож тут
   * лишається рівно те, що належить App: перевести автора на потрібну
   * вкладку, відкрити вибрану главу й показати вставлене.
   *
   * Підсвічування — той самий механізм, що й у мості «чат → книга»
   * (`pendingChatHighlight` → `EditorView` прокручує й виділяє діапазон), і
   * це навмисно: два різні способи підсвітити «щойно додане» розійшлися б
   * поведінкою за першої ж правки редактора.
   */
  const handleRevealChapterText = (target: {
    chapterId: string;
    chapterTitle: string;
    sectionId: string;
    start: number;
    end: number;
    text: string;
  }) => {
    handleNavigateToSection(target.chapterId, target.sectionId);
    setPendingChatHighlight({ sectionId: target.sectionId, start: target.start, end: target.end, text: target.text });
    setSyncToast(`Відкрито главу «${target.chapterTitle}»: AI-чернетка в кінці — прийміть або відхиліть її.`);
    setTimeout(() => setSyncToast(null), 5000);
  };

  /**
   * «Відкрити в редакторі» зі сторінки «Розумний пошук» (Т1.3): глава й
   * розділ абзацу, потім виділення абзацу за постійним номером — тим самим
   * механізмом підсвічування, що й у мостах «чат → книга» і «медіатека →
   * книга».
   */
  const handleOpenCoreParagraph = (target: { chapterId: string; sectionId: string; editorPid: string; text: string }) => {
    handleNavigateToSection(target.chapterId, target.sectionId);
    setPendingChatHighlight({ sectionId: target.sectionId, start: 0, end: 0, text: target.text, pid: target.editorPid });
  };

  const handleClearLog = () => {
    setLogEntries([]);
    saveMeta(META_CHANGELOG, []).catch((e) => console.warn('[storage]', e));
  };

  const openRoleMatrix = canManageSiteRoles ? () => setIsRoleModalOpen(true) : undefined;

  // Перш ніж показувати робоче середовище — пропонуємо увійти.
  // Гостьовий режим доступний, але це має бути свідомий вибір.
  if (!auth.loading && auth.isGuest && !auth.dismissedLogin) {
    return (
      <AuthScreen
        onLogin={auth.login}
        onRegister={auth.register}
        onLoginWithGoogle={auth.loginWithGoogle}
        onRetryGoogle={auth.retryGoogle}
        onContinueAsGuest={auth.continueAsGuest}
        onClearError={auth.clearError}
        error={auth.error}
        firebaseEnabled={auth.firebaseEnabled}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (!auth.loading && auth.user?.roleSurveyRequired) {
    return <RoleSurveyScreen key={auth.user.id} onSubmit={auth.submitRoleSurvey} onLogout={auth.logout} />;
  }

  // Поки книга читається зі сховища — показуємо заставку, щоб користувач
  // не встиг почати правити початкові дані, які потім будуть перезаписані.
  if (isHydrating || auth.loading || (awaitingRoutedBook && !!auth.user && !auth.user.isGuest)) {
      return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-8 h-8 text-amber-400 animate-spin" />
        <div className="text-center">
          <div className="text-sm font-bold font-heading">FUSION LAB STUDIO</div>
          <div className="text-xs text-slate-400 mt-1">Завантаження проекту…</div>
        </div>
      </div>
    );
  }

  // Прийняття cowork-запрошення за посиланням — доки токен не оброблено
  // (прийнято або відхилено користувачем), робоче середовище не показуємо.
  if (inviteToken && inviteScreenStatus !== 'done') {
    const isGuestSession = !auth.user || auth.user.isGuest;
    const emailMismatch = !isGuestSession && inviteInfo && auth.user!.email && auth.user!.email.toLowerCase() !== inviteInfo.inviteeEmail.toLowerCase();
    const roleLabels: Record<string, string> = {
      designer: t('inviteAccept.roleDesigner'),
      publisher: t('inviteAccept.rolePublisher'),
      translator: t('inviteAccept.roleTranslator'),
      reader: t('inviteAccept.roleReader'),
    };

    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center gap-5 p-6">
        <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700 shadow-2xl p-6 space-y-5 text-center">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-300">
            <Mail className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-base font-bold text-white">{t('inviteAccept.heading')}</h2>
            <p className="text-xs text-slate-400 mt-1">{t('inviteAccept.subheading')}</p>
          </div>

          {inviteScreenStatus === 'loading' && (
            <div className="flex items-center justify-center gap-2 text-slate-400 text-xs py-4">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>{t('inviteAccept.loadingLabel')}</span>
            </div>
          )}

          {inviteScreenStatus === 'error' && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-rose-200 text-xs flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{inviteScreenError}</span>
            </div>
          )}

          {(inviteScreenStatus === 'ready' || inviteScreenStatus === 'accepting') && inviteInfo && (
            <>
              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-slate-800 text-left space-y-1.5">
                <div className="text-xs text-slate-400">{t('inviteAccept.bookLabel')}</div>
                <div className="text-sm font-bold text-slate-100">{inviteInfo.bookTitle}</div>
                <div className="text-xs text-slate-400 mt-2">{t('inviteAccept.roleLabel')}</div>
                <div className="text-sm font-bold text-amber-300">{roleLabels[inviteInfo.role] || inviteInfo.role}</div>
              </div>

              {inviteInfo.status === 'revoked' ? (
                <div className="p-3 rounded-xl bg-slate-800/60 border border-slate-700 text-slate-300 text-xs">
                  {t('inviteAccept.revoked')}
                </div>
              ) : inviteInfo.status === 'accepted' && !isGuestSession && !emailMismatch ? (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-slate-800/60 border border-slate-700 text-slate-300 text-xs">
                    {t('inviteAccept.alreadyAccepted')}
                  </div>
                  <button
                    onClick={() => startRoleChoice({ bookId: inviteInfo.bookId, bookTitle: inviteInfo.bookTitle, invitedRole: inviteInfo.role })}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs transition-all"
                  >
                    <UserCheck className="w-4 h-4" />
                    <span>{t('inviteAccept.roleChoiceConfirm')}</span>
                  </button>
                </div>
              ) : isGuestSession ? (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-300">
                    {t('inviteAccept.guestPrompt', { email: inviteInfo.inviteeEmail })}
                  </p>
                  <InviteLoginForm
                    firebaseEnabled={auth.firebaseEnabled}
                    error={auth.error}
                    onClearError={auth.clearError}
                    onLogin={auth.login}
                    onRegister={auth.register}
                    onLoginWithGoogle={auth.loginWithGoogle}
                  />
                </div>
              ) : emailMismatch ? (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 text-amber-200 text-xs">
                    {t('inviteAccept.emailMismatch', { invited: inviteInfo.inviteeEmail, current: auth.user?.email || '' })}
                  </div>
                  <button
                    onClick={() => auth.logout()}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-xs transition-all border border-slate-700"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>{t('inviteAccept.logoutBtn')}</span>
                  </button>
                </div>
              ) : (
                <button
                  onClick={handleAcceptInvite}
                  disabled={inviteScreenStatus === 'accepting'}
                  className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-60 text-slate-950 font-bold text-xs transition-all"
                >
                  {inviteScreenStatus === 'accepting' ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserCheck className="w-4 h-4" />}
                  <span>{inviteScreenStatus === 'accepting' ? t('inviteAccept.accepting') : t('inviteAccept.acceptBtn')}</span>
                </button>
              )}

              {inviteScreenError && (
                <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/40 text-rose-200 text-[11px]">
                  {inviteScreenError}
                </div>
              )}
            </>
          )}

          <button
            onClick={() => { setInviteToken(null); setInviteScreenStatus('idle'); }}
            className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors"
          >
            {t('inviteAccept.skipLink')}
          </button>
        </div>
      </div>
    );
  }

  if (creativeBibleRef.current) return <main className="min-h-screen bg-slate-950 text-slate-100 p-4">
    <a className="underline" href={API_BASE || '/'}>Повернутися до Студії</a>
    <CreativeBible key={auth.user?.id ?? 'guest'} bookId={creativeBibleRef.current.bookId} initialStyle={creativeBibleRef.current.style} />
  </main>;
  if (creativeWorkspaceIdRef.current) {
    return <main className="min-h-screen bg-slate-950 text-slate-100 p-4">
      <a className="underline" href={API_BASE || '/'}>Повернутися до Студії</a>
      <CreativeWorkspace key={auth.user?.id ?? 'guest'} creativeProjectId={creativeWorkspaceIdRef.current} />
    </main>;
  }
  if (creativeAccessIdRef.current) {
    return (
      <main className="min-h-screen bg-slate-950 text-slate-100 p-4">
        <a className="underline" href={API_BASE || '/'}>Повернутися до Студії</a>
        <CreativeBriefPanel creativeProjectId={creativeAccessIdRef.current} />
      </main>
    );
  }

  async function importScore(sheet:Sheet){
    const {scoreBook}=await import('./utils/scoreBook');
    const base=buildStarterBook({bookId:'BK-SCORE-'+crypto.randomUUID().toUpperCase(),title:sheet.title,author:auth.user?.name||'',role:currentRole});
    const result=await handleImportBook(await scoreBook(base,sheet),null,'score');
    if(result&&scoreBridge){showScoreBridge(false);sessionStorage.removeItem('fusion-score-v1')}
    return result;
  }
  return (
    <SunLightingProvider theme={theme}>
      <WriterBookProvider book={book}>
    <div className="app-shell-root min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-amber-400/20 selection:text-amber-200 relative">

      <BlocksOpacityProvider theme={theme}>
      {/* При непрозорих денних блоках не створюємо шари фото. */}
      <StudioBackdrop />
      {scoreBridge&&<div role="dialog" aria-label="Партії MIDI" className="fixed inset-0 z-[10000] overflow-auto bg-slate-950 text-white p-5"><div className="mx-auto max-w-3xl">
      <button onClick={()=>showScoreBridge(false)}>Закрити ×</button>
      <React.Suspense fallback="Ноти…"><ScoreImport bridge open={importScore}/></React.Suspense></div></div>}

      {/* Сонечко на сторінках студії: динамічне освітлення + перетягуване
          3D-сонце. У світлій темі дає тіні, у темній — сяйво
          (див. SunLightingContext).

          Ховається, поки відкритий майстер створення книги: там людина
          заповнює форму по кроках, і рухома підсвітка поверх полів — це
          відволікання рівно в той момент, коли потрібна зосередженість.
          Аура поверхонь (SunAuraManager) лишається — вона статична й
          нічого не перекриває. */}
      {!isCreateBookModalOpen && currentTab !== 'express' && (
        <>
          <SunAmbientOverlay />
          <DraggableSun
            onScreenshotForAi={(file) => {
              setPendingSunScreenshot(file);
              setIsQuickAiOpen(true);
            }}
          />
        </>
      )}
      <SunAuraManager />

      {/* Top Header Navigation */}
      <HeaderNav
        onStartSiteTour={() => setTourStartRequest((value) => value + 1)}
        saveState={saveState}
        lastSavedAt={lastSavedAt}
        authUser={auth.user}
        onLogout={auth.logout}
        onShowLogin={() => { auth.clearError(); localStorage.removeItem('nova_guest_dismissed_login'); window.location.reload(); }}
        theme={theme}
        onToggleTheme={toggleTheme}
        /* Поки вікно аналітики відкрите, пункт меню має лишатись
           підсвіченим — інакше видно вікно без жодної позначки, звідки воно
           взялось. Сам currentTab при цьому не змінюється: за вікном стоїть
           той екран, з якого автор прийшов. */
        currentTab={marketOpen ? 'market' : currentTab}
        onSelectTab={handleSelectTab}
        book={book}
        totalWords={totalWords}
        totalPages={totalPages}
        isSaving={isSaving}
        hasUnsavedChanges={hasUnsavedChanges}
        currentRole={currentRole}
        onOpenRoleModal={openRoleMatrix}
        roleLocked={isRoleLocked}
        onOpenVersionModal={() => setIsVersionModalOpen(true)}
        onOpenNotesImport={() => setIsNotesImportOpen(true)}
        onSave={handleManualSave}
        onOpenSettings={() => setIsSettingsOpen(true)}
        collaborators={collaborators}
        syncStatus={syncStatus}
        onOpenCollab={() => setIsCollabDrawerOpen(true)}
        unreadChatCount={chatMessages.length}
        onOpenMobileNav={() => setMobileNavOpen(true)}
      />

      {!TABS_WITHOUT_OPEN_BOOK.has(currentTab) && !book.accessRestricted && !(auth.user?.isGuest ?? true) && (
        <StorageMoveBar kind="book" privateStoreId={book.privateStore?.storeId} docId={book.id} onMoveToPrivate={moveBookToPrivate} onMoveToCloud={moveBookToCloud} />
      )}

      {/* Стійкий банер помилки сховища — не зникає сам, бо це втрата даних */}
      {storageError && (
        <div
          id="storage-error-banner"
          className="sticky top-0 z-50 w-full bg-rose-600 text-white px-4 py-2.5 flex flex-wrap items-center justify-center gap-3 text-xs font-semibold shadow-lg"
          role="alert"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 stroke-[2.5]" />
          <span>{storageError}</span>
          <button
            onClick={() => setCurrentTab('export')}
            className="px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 font-bold flex items-center gap-1.5 transition-colors"
          >
            <HardDriveDownload className="w-3.5 h-3.5" />
            Експортувати книгу у файл
          </button>
          <button
            onClick={() => handleManualSave()}
            className="px-2.5 py-1 rounded-md bg-white/20 hover:bg-white/30 font-bold transition-colors"
          >
            Спробувати ще раз
          </button>
          <button
            onClick={() => setStorageError(null)}
            className="px-2 py-1 rounded-md hover:bg-white/20 transition-colors"
            aria-label="Приховати повідомлення"
          >
            ✕
          </button>
        </div>
      )}

      {/* Помилка AI-запиту — видима, а не в консолі.
          Задача #208 (реальний баг, підтверджений живою сесією): раніше
          банер був fixed bottom-6 по центру ВСЬОГО viewport
          (left-1/2 -translate-x-1/2, w-[calc(100%-3rem)]) — на відміну від
          УСІХ інших fixed-тостів у цьому файлі (saveToast, syncToast,
          "відкрито в іншій сесії" — усі bottom-6 right-6/left-6,
          обмеженої ширини). Широкий центрований банер геометрично
          перекривав бічну панель «Генерація медіа» (список двигунів,
          overflow-y-auto, z-index:auto) і не мав pointer-events:none —
          клік по двигуну під банером «губився» в самому банері. Це і є
          причина скарги власника «важко переключатися між двигунами, не
          завжди спрацьовує клік мишкою» (#206) — знайдено й підтверджено
          тепер, живою сесією, а не здогадкою з коду.
          Bottom-right теж не підходить: там ПОСТІЙНО живе DraggableSun
          (fixed bottom-4 right-4 z-50), що вміє розгортатись у високу
          панель — новий банер там колізував би з НИМ. top-24 right-6 —
          вільний кут: нижче шапки (--app-header-h: 86px) і без інших
          fixed-елементів. */}
      {aiError && (
        <div
          id="ai-error-banner"
          className="fixed top-24 right-6 z-50 max-w-sm p-3.5 rounded-xl bg-rose-950/95 border border-rose-500/50 backdrop-blur-xl shadow-2xl flex items-start gap-3 animate-in fade-in slide-in-from-top-2"
          role="alert"
        >
          <AlertTriangle className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-bold text-rose-200">
              {aiError.kind === 'plan_required' ? 'Виберіть підписку для роботи з ШІ' : aiError.kind === 'no_project_access' ? 'Доступ до ШІ та книги' : `${endpointLabel(aiError.endpoint)} — не вдалося`}
            </div>
            <div className="text-xs text-rose-100/90 mt-0.5 leading-relaxed">{aiError.kind === 'no_project_access' ? 'Виберіть підписку та працюйте з доступними моделями ШІ на сторінці «Підписка». Для аналізу цієї книги спершу отримайте доступ від її власника.' : aiError.message}</div>
            {['quota', 'plan_required'].includes(aiError.kind) && !auth.isGuest && (
              <div className="text-xs text-rose-100/90 mt-2 leading-relaxed">
                Виберіть підписку для роботи з доступними моделями ШІ, зокрема DeepSeek, у межах лімітів тарифу.
              </div>
            )}
            {aiError.kind === 'guest_restricted' && (
              <button
                onClick={() => {
                  try { localStorage.removeItem('nova_guest_dismissed_login'); } catch { /* ignore */ }
                  window.location.reload();
                }}
                className="mt-2 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold transition-colors"
              >
                Зареєструватися
              </button>
            )}
            {['quota', 'plan_required', 'no_project_access'].includes(aiError.kind) && !auth.isGuest && (
              <button
                onClick={() => { setAiError(null); handleSelectTab('subscription'); }}
                className="mt-2 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-bold transition-colors"
              >
                Вибрати підписку
              </button>
            )}
          </div>
          <button
            onClick={() => setAiError(null)}
            className="px-1.5 rounded hover:bg-white/10 text-rose-200 shrink-0"
            aria-label="Приховати повідомлення"
          >
            ✕
          </button>
        </div>
      )}

      {/* Save Success Notification Toast */}
      {saveToast && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-2 rounded-lg bg-slate-900 text-slate-100 border border-slate-700 font-semibold text-xs shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <span>{saveToast}</span>
        </div>
      )}

      {/* Real-time Remote Sync Toast */}
      {/* Та сама книга відкрита автором ще десь. Показуємо це ПОСТІЙНО, поки
          друга сесія жива: саме розбіжність двох власних сесій і призводила
          до втрати тексту, і автор мав про неї знати до того, як почне
          писати, а не після. */}
      {(() => {
        const myUserId = auth.user?.id ?? '';
        const mine = otherSessionsOfSameUser(collaborators, myUserId, myClientId);
        if (mine.length === 0) return null;
        const where = mine.map((s) => s.deviceLabel || 'інший браузер').join(', ');
        return (
          <div className="fixed bottom-6 right-6 z-50 max-w-sm px-4 py-3 rounded-xl bg-slate-900 text-slate-100 border border-amber-500/60 shadow-xl text-xs flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span>
              Ця книга відкрита у вас ще в {mine.length === 1 ? 'одній сесії' : `${mine.length} сесіях`}: {where}.
              Правки синхронізуються, перемагає найсвіжіша версія — але надійніше працювати в одному місці.
            </span>
          </div>
        );
      })()}

      {/* Т6.2: учасник з обмеженим доступом бачить лише надані сцени — кажемо про це прямо. */}
      {book.accessRestricted && (
        <div data-access-restricted-banner className="fixed top-2 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-2rem)] px-3 py-1.5 rounded-full bg-slate-900/95 text-amber-200 border border-amber-500/50 text-[11px] shadow-lg truncate">
          {t('collaborationDrawer.accessRestrictedBanner')}
        </div>
      )}

      {syncToast && (
        <div className="fixed bottom-6 left-6 z-50 px-4 py-2 rounded-lg bg-slate-900 text-slate-100 border border-emerald-500/50 font-semibold text-xs shadow-xl flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
          <span>{syncToast}</span>
        </div>
      )}

      {/* Чат підтримки сайту — глобальний віджет, монтується ОДИН РАЗ тут
          (не всередині EditorView/DashboardView, щоб не дублювати стан).
          Показується лише зареєстрованим користувачам і лише в кабінеті/
          редакторі книги (уточнення користувача під час постановки задачі) —
          не на публічній сторінці, не на кожній вкладці сайту. */}
      {!auth.isGuest && (currentTab === 'dashboard' || currentTab === 'editor') && <SupportChatWidget />}

      {/* Робоча область: бічна вертикальна навігація зліва (SidebarNav,
          зі згортанням) + контент вкладки справа. */}
      {/* Без overflow-hidden: він робив цей контейнер скрол-областю, тому
          липкий сайдбар прокручувався разом зі сторінкою. */}
      <div className="flex-1 flex">
      <SidebarNav
        /* Та сама причина, що й у верхньому меню: поки вікно відкрите,
           пункт лишається активним, а сам currentTab не рухається. */
        currentTab={marketOpen ? 'market' : currentTab}
        extraTabs={extraTabs}
        focus={sidebarFocus}
        onSelectTab={handleSelectTab}
        book={book}
        logCount={logEntries.length}
        currentRole={currentRole}
        onQuickAi={() => setIsQuickAiOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        mobileOpen={mobileNavOpen}
        onCloseMobile={closeMobileNav}
      />

      {/* Внутрішня межа помилок: падіння одного модуля не забирає з собою
          шапку й навігацію. key={currentTab} скидає межу при переході
          на іншу вкладку, тож застосунок відновлюється сам. */}
      <ErrorBoundary key={currentTab}>
      {/* Адмінка прокручується всім документом, а `overflow-hidden` робить
          цю обгортку «контейнером прокрутки», і тоді жоден `sticky` усередині
          не тримається (інспектор вузла, липка шапка калькулятора цін).
          `overflow-x-clip` обрізає так само, але контейнером прокрутки не є.
          Лише для адмінки: інші вкладки покладаються на overflow-hidden,
          щоб внутрішні панелі мали власну прокрутку. */}
      <div className={`flex-1 flex flex-col ${currentTab === 'admin' ? 'overflow-x-clip' : 'overflow-hidden'}`}>        {/* Експрес-майстер (Wisart Book Crealiry.md §3.4). Прокручується
            власним контейнером, бо п'ять кроків не влазять у висоту
            вкладки, а зовнішній контейнер тут із overflow-hidden. */}
        {currentTab === 'express' && (
          <div className="flex-1 overflow-y-auto">
            <ExpressStartView
              onFinish={async (payload) => {
                // Готовий план переносимо в книгу й ведемо в редактор —
                // саме це «перенесення заготовки до студії» з постановки.
                await applyExpressPlan(payload);
                handleSelectTab('editor');
              }}
              onCourseCreated={() => handleSelectTab('course-studio')}
              onInstructionBookCreated={handleInstructionBookCreated}
              // Задум і гілка приїхали з маркетплейсу (`?idea=…`, `?open=express`):
              // вводити ідею вдруге й обирати «книгу» на розвилці — зайві кола.
              initialSeed={entryIdea ?? undefined}
              startTrack={entryTrack}
              currentBook={book}
            />
          </div>
        )}

        {/* Створити курс: самостійні навчальні курси (експерт/викладач/адмін) */}
        {currentTab === 'course-studio' && (
          <div className="flex-1 overflow-y-auto">
            <CourseStudioView onOpenWizard={() => handleSelectTab('express')} initialCourseId={initialCourseId} initialPrivateCourse={initialPrivateCourse} onInitialPrivateConsumed={() => setInitialPrivateCourse(null)} lang={lang === 'en' ? 'en' : 'uk'} />
          </div>
        )}

        {currentTab === 'diagn' && <DiagnosticsView book={book} />}

        {/* Т6.4: «Мій простір» — простір ролі, процес ШІ, «Моя роль у проєкті». */}
        {currentTab === 'my-space' && (
          <MySpaceView projectId={book.id} bookTitle={book.title} role={currentRole} lang={lang === 'en' ? 'en' : 'uk'} onNavigate={handleSelectTab} />
        )}

        {currentTab === 'start' && (
          <StartPageView
            book={book}
            onUpdateBook={handleUpdateBook}
            onStartWriting={() => handleSelectTab('editor')}
            onSaveBook={handleManualSave}
            currentRole={currentRole}
            onOpenRoleModal={openRoleMatrix}
            onOpenVersionModal={() => setIsVersionModalOpen(true)}
            onOpenCreateBookModal={() => setIsCreateBookModalOpen(true)}
            onOpenImportBookModal={() => setIsImportBookModalOpen(true)}
            onExportBackup={backupAllowed ? () => void handleExportBackup() : undefined}
            onNavigateToTab={handleSelectTab}
            onOpenImportWizardModal={() => setIsImportWizardModalOpen(true)}
          />
        )}

        {currentTab === 'editor' && privateEngineeringView && (
          <div className="flex-1 min-w-0 overflow-auto">
            <div className="m-3 rounded-xl border p-4"><h2 className="text-lg font-semibold">{book.title}</h2><p className="text-sm">Приватна інженерна книга · перегляд без права публікації.</p>
              {book.chapters.flatMap(c=>c.sections).map(section=><div className="mt-4 whitespace-pre-wrap text-sm" key={section.id}>{section.content}</div>)}
            </div>
            <EngineeringDocumentPanel book={book} onUpdate={()=>{}} canEditLayout={false}/>
          </div>
        )}
        {currentTab === 'editor' && !privateEngineeringView && (
          <div className={book.engineeringDocument?'flex-1 min-h-0 min-w-0 overflow-y-auto':'contents'}>
          <div className={book.engineeringDocument?'flex flex-col min-w-0 shrink-0':'contents'}>
          <React.Suspense fallback={null}><ScoreEdit key={activeSectionId} section={activeSectionId} book={book} update={handleUpdateBook}/></React.Suspense>
          <EditorView
            backupActions={backupActions}
            book={book}
            grabfusionCharacterId={book.id === routedBookId ? grabfusionCharacterId : undefined}
            onUpdateBook={handleUpdateBook}
            activeChapterId={activeChapterId}
            activeSectionId={activeSectionId}
            onSelectSection={(cId, sId) => {
              setActiveChapterId(cId);
              setActiveSectionId(sId);
            }}
            onSaveBook={handleManualSave}
            currentRole={currentRole}
            authUserId={auth.user?.id ?? null}
            authUser={auth.user}
            onGoToSubscription={() => handleSelectTab('subscription')}
            pendingHighlight={pendingChatHighlight}
            onHighlightApplied={() => setPendingChatHighlight(null)}
            onOpenPromptConstructor={(request) => {
              setPromptContext(request);
              setIsQuickAiOpen(true);
            }}
            promptGenerateTick={promptGenerateTick}
            onDiscussInChat={(text, where) => {
              setChatDiscussFragment({ text, where });
              setIsQuickAiOpen(true);
            }}
            onDiscussBatchInChat={(batch) => {
              setChatDiscussBatch(batch);
              setIsQuickAiOpen(true);
            }}
          />
          </div>
          <EngineeringDocumentPanel book={book} onUpdate={handleUpdateBook} canEditLayout={!book.accessRestricted && hasPermission(currentRole,'canEditLayout')} beforeOpenDrawing={async()=>!hasUnsavedChanges||await persistBook(book)} onOpenPdfEditor={!book.accessRestricted&&canAccessTab(currentRole,'pdf-editor')?()=>handleSelectTab('pdf-editor'):undefined}/>
          </div>
        )}

        {currentTab === 'dashboard' && (
          <DashboardView onScore={importScore}
            backupActions={backupActions}
            onBackupBook={backupAllowed ? handleExportBackup : undefined}
            backupBusy={backupBusy}
            book={book}
            authUser={auth.user}
            totalWords={totalWords}
            onNavigateToTab={handleSelectTab}
            onOpenCreateWizard={() => setIsCreateBookModalOpen(true)}
            onCreateBlankBook={handleCreateBlankBook}
            onOpenExistingBook={handleOpenExistingBook}
            onDeleteBook={handleDeleteBook}
            onOpenExpressInstruction={handleOpenExpressInstruction}
            onOpenLocalInstruction={handleOpenLocalInstruction}
            onOpenCourse={handleOpenCourseFromDashboard}
            onOpenPrivateCourse={handleOpenPrivateCourseFromDashboard}
            onOpenPrivateInstruction={handleOpenPrivateInstructionFromDashboard}
          />
        )}

        {currentTab === 'mastery' && (
          <MasteryFrameworkView
            book={book}
            onUpdateBook={handleUpdateBook}
            authUser={auth.user}
          />
        )}

        {currentTab === 'toc' && (
          <TableOfContentsView
            book={book}
            onUpdateBook={handleUpdateBook}
            onNavigateToSection={handleNavigateToSection}
            onSaveBook={handleManualSave}
          />
        )}

        {currentTab === 'qr-footnotes' && (
          <QRFootnotesView
            book={book}
            onUpdateBook={handleUpdateBook}
            onNavigateToSection={handleNavigateToSection}
            onSaveBook={handleManualSave}
          />
        )}

        {currentTab === 'scenario' && (
          <ScenarioView
            book={book}
            onUpdateBook={handleUpdateBook}
            onNavigateToSection={handleNavigateToSection}
            onSaveBook={handleManualSave}
          />
        )}

        {currentTab === 'characters' && (
          <CharactersView
            book={book}
            onUpdateBook={handleUpdateBook}
            onSaveBook={handleManualSave}
          />
        )}

        {currentTab === 'mindboard' && (
          <MindBoardView
            book={book}
            onUpdateBook={handleUpdateBook}
            currentRole={currentRole}
            onNavigateToTab={handleSelectTab}
          />
        )}

        {currentTab === 'ai-studio' && (
          <AIStudioView
            book={book}
            onUpdateBook={handleUpdateBook}
          />
        )}

        {currentTab === 'illustrations' && (
          <IllustrationsView
            book={book}
            onUpdateBook={handleUpdateBook}
          />
        )}

        {currentTab === 'layout' && (
          <LayoutView
            book={book}
            onUpdateBook={handleUpdateBook}
            totalWords={totalWords}
          />
        )}

        {currentTab === 'preview' && (
          <BookPreviewView
            book={book}
            totalWords={totalWords}
          />
        )}

        {currentTab === 'cover' && (
          <CoverDesignerView
            book={book}
            onUpdateBook={handleUpdateBook}
            totalWords={totalWords}
          />
        )}

        {currentTab === 'changelog' && (
          <ChangeLogView
            logEntries={logEntries}
            onClearLogs={handleClearLog}
            bookTitle={book.title}
            bookId={book.id}
            currentVersion={book.version}
          />
        )}

        {currentTab === 'export' && (
          <ExportView
            book={book}
            onUpdateBook={handleUpdateBook}
            totalWords={totalWords}
            authUser={auth.user}
            onGoToSubscription={() => handleSelectTab('subscription')}
          />
        )}

        {currentTab === 'media' && (
          <MediaLibraryView
            book={book}
            openPhoneInbox={phoneInboxRef.current}
            onUpdateBook={handleUpdateBook}
            authUser={auth.user}
            onRevealChapterText={handleRevealChapterText}
          />
        )}

        {currentTab === 'admin' && canOpenAdminPanel(auth.user?.role) && <AdminOsView authUser={auth.user} onOpenPage={() => handleSelectTab('graph-studio')} />}

        {currentTab === 'graph-studio' && (
          <GraphStudioPage tab={graphTab} onTabChange={setGraphTab} bookTitle={book.title} onOpenStoryGraph={() => handleSelectTab('core-story-graph')} />
        )}

        {currentTab === 'subscription' && <SubscriptionView authUser={auth.user} />}

        {currentTab === 'api-keys' && <ApiKeysView authUser={auth.user} />}

        {currentTab === 'kdp-format' && (
          <ManuscriptFormatterView authUser={auth.user} onGoToSubscription={() => handleSelectTab('subscription')} />
        )}

        {currentTab === 'courses' && (
          <CoursesView
            book={book}
            onUpdateBook={handleUpdateBook}
            onNavigateToSection={handleNavigateToSection}
            onSaveBook={handleManualSave}
            authUser={auth.user}
          />
        )}

        {currentTab === 'narration' && (
          <NarrationView
            book={book}
            authUser={auth.user}
            onGoToSubscription={() => handleSelectTab('subscription')}
          />
        )}

        {currentTab === 'pdf-editor' && (
          <PdfEditorView
            userId={auth.user?.id}
            book={book}
            onUpdateBook={handleUpdateBook}
            onSaveBook={handleManualSave}
          />
        )}

        {currentTab === 'knowledge' && (
          <KnowledgeView
            book={book}
            onUpdateBook={handleUpdateBook}
            authUser={auth.user}
            activeChapterId={activeChapterId}
            activeSectionId={activeSectionId}
            onSendToChat={(text, where) => {
              setChatDiscussFragment({ text, where });
              setIsQuickAiOpen(true);
            }}
          />
        )}

        {currentTab === 'trainers' && (
          <TrainersView
            book={book}
            onSendTextToChapter={handleSendChatTextToChapter}
            onUpdateBook={handleUpdateBook}
          />
        )}

        {currentTab === 'labyrinth-reader' && (
          <div className="flex-1 min-w-0 overflow-y-auto bg-slate-900 p-4 lg:p-6">
            <React.Suspense fallback={<p>Завантаження читача…</p>}>
              <LabyrinthReaderPage key={book.id} projectId={book.id} />
            </React.Suspense>
          </div>
        )}

        {currentTab === 'structure' && (
          <BookStructureBuilder
            book={book}
            onOpenSection={handleNavigateToSection}
            onLabyrinthDirtyChange={setLabyrinthDirty}
            onUpdateBook={handleUpdateBook}
            onNavigateToTab={handleSelectTab}
          />
        )}

        {isCorePageTab(currentTab) && (
          <CorePageView
            tab={currentTab}
            book={book}
            characterId={coreCharacterId}
            onOpenCharacter={setCoreCharacterId}
            onOpenParagraph={handleOpenCoreParagraph}
            onUpdateBook={handleUpdateBook}
            authUser={auth.user}
            onRevealChapterText={handleRevealChapterText}
          />
        )}

        {currentTab === 'portfolio' && (
          <PortfolioView
            book={book}
            authUser={auth.user}
            totalWords={totalWords}
            onNavigateToTab={handleSelectTab}
          />
        )}

        {currentTab === 'publishing' && (
          <PublishingHubView
            book={book}
            authUser={auth.user}
            totalWords={totalWords}
            onNavigateToTab={handleSelectTab}
          />
        )}

        {/* ── ФУТЕР — «в кінці всіх сторінок студії» (постановка власника
            23.09.2026). Стоїть саме тут, у оболонці, а не в кожній вкладці:
            тоді він є на кожному екрані за побудовою, і додати нову сторінку
            забути його неможливо. `shrink-0`, бо контейнер — flex-col: без
            цього смуга з'їхала б угору на екранах із власною прокруткою. */}
        <footer
          className="shrink-0 border-t border-slate-800 bg-slate-950/80 px-5 py-2 flex items-center justify-between gap-3 text-[11px]"
          data-help-footer
        >
          <span className="text-slate-500 min-w-0 truncate">
            Nova Studio · {book.title || ''}
          </span>
          <button
            onClick={() => setIsHelpOpen(true)}
            data-help-open
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-slate-300 font-bold hover:border-cyan-500/60 hover:text-cyan-200 transition-colors shrink-0"
          >
            <BookOpen className="w-3.5 h-3.5 text-cyan-400" />
            <span className="hidden sm:inline">{t('helpGuide.footerTitle')}:</span>
            {t('helpGuide.footerBtn')}
            <span className="hidden md:inline text-slate-500 font-normal">— {t('helpGuide.footerHint')}</span>
          </button>
        </footer>

      </div>
      </ErrorBoundary>
      </div>

      </BlocksOpacityProvider>

      {/* Аналітика ринку Etsy — плаваюче вікно поверх студії, а не вкладка.
          Стоїть поза перемикачем вкладок навмисно: за ним лишається видимим
          (розмито) той екран, з якого автор його відкрив. */}
      <MarketIntelligenceWindow
        open={marketOpen}
        onClose={() => setMarketOpen(false)}
        authUser={auth.user}
        onGoToSubscription={() => handleSelectTab('subscription')}
      />

      {/* Огляд запускається кнопкою в шапці та супроводжує переходи між вкладками. */}
      <OnboardingTour currentTab={currentTab} authUser={auth.user} startRequest={tourStartRequest} />

      {/* Сторінка довідки (кнопка в футері вище). Поверх студії, а не
          вкладкою: автор читає її, не втрачаючи місця, де працював. */}
      <HelpGuideView isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />

      {/* Панель командної співпраці (чат, учасники, cowork-запрошення) */}
      <CollaborationDrawer
        isOpen={isCollabDrawerOpen}
        onClose={() => setIsCollabDrawerOpen(false)}
        book={book}
        currentRole={currentRole}
        currentTab={currentTab}
        syncStatus={syncStatus}
        collaborators={collaborators}
        chatMessages={chatMessages}
        myClientId={myClientId}
        onSendMessage={sendChatMessage}
        onReconnect={reconnectWebSockets}
        onJumpToTab={(tab) => { handleSelectTab(tab); setIsCollabDrawerOpen(false); }}
        authUser={auth.user}
      />

      {/* Вибір ролі входу після cowork-запрошення — перед входом у студію */}
      {roleChoice && (
        <InviteRoleChoiceModal
          bookTitle={roleChoice.bookTitle}
          invitedRole={roleChoice.invitedRole}
          onConfirm={confirmInviteRole}
          onCancel={() => {
            setInviteToken(null);
            setInviteScreenStatus('idle');
            setRoleChoice(null);
          }}
        />
      )}

      {/* Version Control Snapshot & History Modal */}
      <VersionSnapshotModal
        isOpen={isVersionModalOpen}
        onClose={() => setIsVersionModalOpen(false)}
        book={book}
        currentRole={currentRole}
        totalWords={totalWords}
        totalPages={totalPages}
        onCommitVersion={handleCommitVersion}
        onRestoreVersion={handleRestoreSnapshot}
        onUpdateBookId={(newId) => handleUpdateBook({ ...book, id: newId }, 'Зміна ID книги', `Оновлено ідентифікатор книги на «${newId}».`)}
      />

      {/* Плагін «Імпорт нотаток iPhone» (запис #191, розширено запис #192) — розкривне меню «Плагіни» в шапці */}
      <NotesImportModal
        isOpen={isNotesImportOpen}
        onClose={() => setIsNotesImportOpen(false)}
        book={book}
        currentRole={currentRole}
        authUser={auth.user}
        onUpdateBook={handleUpdateBook}
      />

      {/* Т6.3: опитувальник ролі (Role Onboarding) */}
      {onboarding && (
        <RoleOnboardingWizard
          key={`${onboarding.source}:${onboarding.projectId ?? '*'}:${onboarding.pending ? 'p' : ''}`}
          lang={lang === 'en' ? 'en' : 'uk'}
          source={onboarding.source}
          projectId={onboarding.projectId ?? null}
          projectType={onboarding.projectType ?? null}
          orderId={onboarding.orderId ?? null}
          projectTitle={onboarding.projectTitle ?? null}
          pending={!!onboarding.pending}
          onClose={handleOnboardingClose}
        />
      )}

      {/* Create New Book Project Modal */}
      <CreateBookModal
        isOpen={isCreateBookModalOpen}
        onClose={() => setIsCreateBookModalOpen(false)}
        currentRole={currentRole}
        authorName={auth.user?.name}
        onCreateBook={handleCreateNewBook}
      />

      {/* Open Book from Backup ZIP Modal */}
      <ImportBookModal
        isOpen={isImportBookModalOpen}
        onClose={() => setIsImportBookModalOpen(false)}
        currentRole={currentRole}
        onImportBook={handleImportBook}
      />

      {/* Migrate Materials from Another Service Wizard */}
      <ImportMaterialsWizardModal
        isOpen={isImportWizardModalOpen}
        onClose={() => setIsImportWizardModalOpen(false)}
        currentRole={currentRole}
        authUser={auth.user}
        onComplete={handleImportMaterials}
      />

      {/* Book Settings Modal */}
      <BookSettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        book={book}
        onUpdateBook={handleUpdateBook}
      />

      {/* Quick AI Consultant Chat Modal */}
      <QuickAiModal
        isOpen={isQuickAiOpen}
        onClose={() => {
          setIsQuickAiOpen(false);
          setPromptContext(null);
        }}
        book={book}
        authUser={auth.user}
        activeChapterId={activeChapterId}
        activeSectionId={activeSectionId}
        onSendTextToChapter={handleSendChatTextToChapter}
        discussFragment={chatDiscussFragment}
        onDiscussFragmentConsumed={() => setChatDiscussFragment(null)}
        discussBatch={chatDiscussBatch}
        onDiscussBatchConsumed={() => setChatDiscussBatch(null)}
        pendingAttachmentFile={pendingSunScreenshot}
        onAttachmentConsumed={() => setPendingSunScreenshot(null)}
        onUpdateBook={handleUpdateBook}
        promptContext={promptContext}
        onPromptSavedAndGenerate={() => {
          setIsQuickAiOpen(false);
          setPromptContext(null);
          setPromptGenerateTick((n) => n + 1);
        }}
      />

      {/* Role Management & Access Control Modal */}
      {canManageSiteRoles && isRoleModalOpen && (
        <RoleManagementModal onClose={() => setIsRoleModalOpen(false)} currentRole={currentRole} />
      )}

    </div>
      </WriterBookProvider>
    </SunLightingProvider>
  );
}

const ScoreImport=React.lazy(()=>import('./components/ScorePanel'));
const ScoreEdit=React.lazy(()=>import('./components/ScorePanel').then(m=>({default:m.EditScore})));
